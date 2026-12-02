/**
 * Catálogo Central de Capacidades dos Módulos (Bíblias e Dicionários)
 * e roteamento de Dicionários Principais / Secundários por categoria.
 */

import { classifyCompanionDictionary } from '../formats/companion-dicts.js';

const CAPS_STORAGE_KEY = 'estudo_biblico_module_caps_v2';
const LEGACY_CAPS_KEY = 'estudo_biblico_module_caps_v1';

export const CONTENT_LANGUAGES = Object.freeze([
  { id: 'pt', label: 'Português', shortLabel: 'PT-BR' },
  { id: 'en', label: 'Inglês', shortLabel: 'EN' },
  { id: 'es', label: 'Espanhol', shortLabel: 'ES' },
  { id: 'el', label: 'Grego', shortLabel: 'GR' },
  { id: 'he', label: 'Hebraico / Aramaico', shortLabel: 'HB' },
  { id: 'la', label: 'Latim', shortLabel: 'LA' },
  { id: 'other', label: 'Outro idioma', shortLabel: 'Outro' }
]);

export const ORIGINAL_LANGUAGES = Object.freeze([
  { id: 'hebrew', label: 'Hebraico' },
  { id: 'greek', label: 'Grego' },
  { id: 'aramaic', label: 'Aramaico' },
  { id: 'syriac', label: 'Siríaco' }
]);

export const DICT_PROFILES = Object.freeze([
  { id: 'lexicon', label: 'Léxico' },
  { id: 'bible_dict', label: 'Dicionário Bíblico' },
  { id: 'morphological', label: 'Morfológico' },
  { id: 'encyclopedia', label: 'Enciclopédia' },
  { id: 'dictionary', label: 'Dicionário' }
]);

export const BIBLE_PROFILES = Object.freeze([
  { id: 'bible_text', label: 'Texto Bíblico' },
  { id: 'interlinear', label: 'Interlinear' },
  { id: 'grammar', label: 'Gramática' },
  { id: 'study', label: 'Estudo / Referências' }
]);

export const DICT_KEYS = Object.freeze([
  // Idioma do lema (aparece em 2º lugar nas etiquetas)
  { id: 'hebrew', label: 'Hebraico', group: 'orig' },
  { id: 'greek', label: 'Grego', group: 'orig' },
  { id: 'aramaic', label: 'Aramaico', group: 'orig' },
  { id: 'syriac', label: 'Siríaco', group: 'orig' },

  // Sistemas de catalogação
  { id: 'strong', label: 'Strong', group: 'code' },
  { id: 'morph', label: 'Morfologia', group: 'code' },
  { id: 'louw_nida', label: 'Louw-Nida', group: 'code' },
  { id: 'twot', label: 'TWOT', group: 'code' },
  { id: 'bdb', label: 'BDB', group: 'code' },
  { id: 'gk', label: 'GK/HGK', group: 'code' },
  { id: 'fs', label: 'Figuras FS', group: 'code' },

  // Idiomas modernos de chave (abreviações; PT-BR omitido quando o texto principal já é Português)
  { id: 'word_pt', label: 'PT-BR', group: 'lang' },
  { id: 'word_en', label: 'EN', group: 'lang' },
  { id: 'word_es', label: 'ES', group: 'lang' },
  { id: 'word_other', label: 'Outro', group: 'lang' }
]);

export const BIBLE_SCOPES = Object.freeze([
  { id: 'at_nt', label: 'AT+NT' },
  { id: 'at', label: 'AT' },
  { id: 'nt', label: 'NT' }
]);

export const BIBLE_FEATURES = Object.freeze([
  // Idioma original embutido (aparece em 2º lugar nas etiquetas)
  { id: 'hebrew', label: 'Hebraico', group: 'orig' },
  { id: 'greek', label: 'Grego', group: 'orig' },
  { id: 'aramaic', label: 'Aramaico', group: 'orig' },
  { id: 'syriac', label: 'Siríaco', group: 'orig' },

  // Recursos embutidos por palavra
  { id: 'strong', label: 'Strong', group: 'code' },
  { id: 'morph', label: 'Morfologia', group: 'code' },
  { id: 'interlinear', label: 'Interlinear', group: 'code' },
  { id: 'louw_nida', label: 'Louw-Nida', group: 'code' },
  { id: 'twot', label: 'TWOT', group: 'code' },
  { id: 'bdb', label: 'BDB', group: 'code' },
  { id: 'gk', label: 'GK/HGK', group: 'code' },
  { id: 'fs', label: 'Figuras FS', group: 'code' },
  { id: 'shebanq', label: 'SHEBANQ', group: 'code' }
]);

/**
 * Categorias configuráveis nas Configurações Gerais (Principal e Secundário)
 * para direcionar cliques feitos na Bíblia.
 */
export const ROUTING_CATEGORIES = Object.freeze([
  {
    id: 'dictionary',
    label: 'Dicionário',
    description: 'Palavras comuns clicadas no texto bíblico',
    matchProfiles: ['dictionary'],
    matchKeys: ['word_pt', 'word_en', 'word_es', 'word_other']
  },
  {
    id: 'bible_dict',
    label: 'Dicionário Bíblico',
    description: 'Termos bíblicos, teológicos, nomes e lugares',
    matchProfiles: ['bible_dict'],
    matchKeys: ['word_pt', 'word_en', 'word_es']
  },
  {
    id: 'encyclopedia',
    label: 'Enciclopédia',
    description: 'Artigos enciclopédicos e temas aprofundados',
    matchProfiles: ['encyclopedia'],
    matchKeys: ['word_pt', 'word_en', 'word_es']
  },
  {
    id: 'lexicon',
    label: 'Léxico (Strong / Originais)',
    description: 'Códigos Strong e lemas em Hebraico, Grego, Aramaico ou Siríaco',
    matchProfiles: ['lexicon'],
    matchKeys: ['strong', 'hebrew', 'greek', 'aramaic', 'syriac']
  },
  {
    id: 'morphological',
    label: 'Morfológico',
    description: 'Códigos morfológicos e análise gramatical',
    matchProfiles: ['morphological'],
    matchKeys: ['morph']
  },
  {
    id: 'louw_nida',
    label: 'Louw-Nida',
    description: 'Códigos de domínio semântico Louw-Nida (LN)',
    matchProfiles: ['lexicon'],
    matchKeys: ['louw_nida']
  },
  {
    id: 'twot',
    label: 'TWOT',
    description: 'Códigos numéricos do Theological Wordbook of the OT',
    matchProfiles: ['bible_dict', 'lexicon'],
    matchKeys: ['twot']
  },
  {
    id: 'bdb',
    label: 'BDB',
    description: 'Códigos Brown-Driver-Briggs',
    matchProfiles: ['lexicon'],
    matchKeys: ['bdb']
  },
  {
    id: 'gk',
    label: 'GK / HGK',
    description: 'Códigos Goodrick-Kohlenberger',
    matchProfiles: ['lexicon'],
    matchKeys: ['gk']
  },
  {
    id: 'fs',
    label: 'Figuras de Linguagem (FS)',
    description: 'Códigos FS / Bullinger embutidos no texto',
    matchProfiles: ['bible_dict', 'dictionary', 'lexicon'],
    matchKeys: ['fs']
  }
]);

const VALID_LANG_IDS = new Set(CONTENT_LANGUAGES.map((l) => l.id));
const VALID_ORIG_IDS = new Set(ORIGINAL_LANGUAGES.map((o) => o.id));
const VALID_BIBLE_PROFILE_IDS = new Set(BIBLE_PROFILES.map((p) => p.id));
const VALID_BIBLE_FEAT_IDS = new Set(BIBLE_FEATURES.map((f) => f.id));
const VALID_BIBLE_SCOPE_IDS = new Set(BIBLE_SCOPES.map((s) => s.id));
const VALID_DICT_KEY_IDS = new Set(DICT_KEYS.map((k) => k.id));
const VALID_DICT_PROFILE_IDS = new Set(DICT_PROFILES.map((p) => p.id));
const VALID_ROUTING_IDS = new Set(ROUTING_CATEGORIES.map((r) => r.id));

const RE_GREEK = /[\u0370-\u03FF\u1F00-\u1FFF]/;
const RE_HEBREW = /[\u0590-\u05FF\uFB1D-\uFB4F]/;
const RE_SYRIAC = /[\u0700-\u074F]/;

let memoryStore = null;
const changeListeners = new Set();

function createEmptyStore() {
  return {
    version: 2,
    profiles: {}, // modulePath -> normalized profile
    routing: {}   // routingCategoryId -> { primary: '', secondary: '' }
  };
}

function normText(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

function migrateDictProfile(rawProfile, keysSet) {
  if (VALID_DICT_PROFILE_IDS.has(rawProfile)) return rawProfile;
  if (rawProfile === 'theological') return 'bible_dict';
  if (rawProfile === 'grammar') return 'morphological';
  if (rawProfile === 'language_dict' || rawProfile === 'illustrated') return 'dictionary';
  if (rawProfile === 'internal') {
    if (keysSet.has('morph')) return 'morphological';
    if (keysSet.has('strong') || keysSet.has('hebrew') || keysSet.has('greek')) return 'lexicon';
    return 'bible_dict';
  }
  return 'bible_dict';
}

function migrateBibleProfile(rawProfile, featuresSet, pathHint = '') {
  if (VALID_BIBLE_PROFILE_IDS.has(rawProfile)) return rawProfile;
  const nPath = normText(pathHint);
  if (/\b(aso|opentext|sintax|synta[xt]|gramat|grammar)\b|\(aso\)/i.test(nPath)) {
    return 'grammar';
  }
  if (/\b(ucrt|revelada[\s_-]*omega|estudo|study)\b/.test(nPath)) {
    return 'study';
  }
  if (featuresSet && (featuresSet.has('interlinear') || featuresSet.has('shebanq'))) {
    return 'interlinear';
  }
  return 'bible_text';
}

function migrateDictKeys(rawKeys, language) {
  const out = new Set();
  for (const k of Array.isArray(rawKeys) ? rawKeys : []) {
    if (k === 'strong_h' || k === 'strong_g' || k === 'strong') out.add('strong');
    else if (k === 'morph_grk' || k === 'morph_heb' || k === 'morph') out.add('morph');
    else if (k === 'lemma_heb' || k === 'hebrew') out.add('hebrew');
    else if (k === 'lemma_grk' || k === 'greek') out.add('greek');
    else if (VALID_DICT_KEY_IDS.has(k)) out.add(k);
  }
  if (language === 'pt') {
    out.delete('word_pt');
  }
  return Array.from(out);
}

function migrateBibleScope(rawScope) {
  if (rawScope === 'at' || rawScope === 'ot') return 'at';
  if (rawScope === 'nt') return 'nt';
  return 'at_nt';
}

function migrateBibleFeatures(rawFeatures) {
  const out = new Set();
  for (const f of Array.isArray(rawFeatures) ? rawFeatures : []) {
    if (f === 'strong_h' || f === 'strong_g' || f === 'strong') out.add('strong');
    else if (f === 'morph') out.add('morph');
    else if (VALID_BIBLE_FEAT_IDS.has(f)) out.add(f);
  }
  return Array.from(out);
}

function normalizeStoredProfile(rec) {
  if (!rec || typeof rec !== 'object' || !rec.path) return null;
  const cleanLang = VALID_LANG_IDS.has(rec.language) ? rec.language : '';
  const isDict = rec.kind === 'dictionary';

  if (isDict) {
    const keys = migrateDictKeys(rec.keys, cleanLang);
    const keysSet = new Set(keys);
    return {
      kind: 'dictionary',
      path: rec.path,
      language: cleanLang,
      profile: migrateDictProfile(rec.profile, keysSet),
      keys,
      source: rec.manual ? 'manual' : (rec.source || 'auto'),
      manual: Boolean(rec.manual),
      samples: Array.isArray(rec.samples) ? rec.samples.slice(0, 8) : [],
      scannedAt: Number(rec.scannedAt) || 0,
      updatedAt: Number(rec.updatedAt) || 0
    };
  }

  const features = migrateBibleFeatures(rec.features);
  const featuresSet = new Set(features);
  return {
    kind: 'bible',
    path: rec.path,
    language: cleanLang,
    profile: migrateBibleProfile(rec.profile, featuresSet, rec.path),
    scope: migrateBibleScope(rec.scope),
    features,
    source: rec.manual ? 'manual' : (rec.source || 'auto'),
    manual: Boolean(rec.manual),
    samples: Array.isArray(rec.samples) ? rec.samples.slice(0, 8) : [],
    scannedAt: Number(rec.scannedAt) || 0,
    updatedAt: Number(rec.updatedAt) || 0
  };
}

function migrateLegacyV1(legacyObj) {
  const next = createEmptyStore();
  if (!legacyObj || typeof legacyObj !== 'object') return next;

  if (legacyObj.profiles && typeof legacyObj.profiles === 'object') {
    for (const [path, rec] of Object.entries(legacyObj.profiles)) {
      const normalized = normalizeStoredProfile({ ...rec, path });
      if (normalized) next.profiles[path] = normalized;
    }
  }

  if (legacyObj.priorities && typeof legacyObj.priorities === 'object') {
    const mapOldPrio = (oldKeys, targetCat) => {
      const merged = [];
      for (const ok of oldKeys) {
        const list = legacyObj.priorities[ok];
        if (!Array.isArray(list)) continue;
        for (const p of list) {
          if (p && !merged.includes(p)) merged.push(p);
        }
      }
      if (merged.length) {
        next.routing[targetCat] = {
          primary: merged[0] || '',
          secondary: merged[1] || ''
        };
      }
    };
    mapOldPrio(['word_pt', 'word_en', 'word_es'], 'dictionary');
    mapOldPrio(['strong_h', 'strong_g', 'lemma_heb', 'lemma_grk'], 'lexicon');
    mapOldPrio(['morph_grk', 'morph_heb'], 'morphological');
    mapOldPrio(['louw_nida'], 'louw_nida');
    mapOldPrio(['twot'], 'twot');
    mapOldPrio(['bdb'], 'bdb');
    mapOldPrio(['gk'], 'gk');
    mapOldPrio(['fs'], 'fs');
  }

  return next;
}

function loadStore() {
  if (memoryStore) return memoryStore;
  try {
    const rawV2 = window.localStorage.getItem(CAPS_STORAGE_KEY);
    if (rawV2) {
      const parsed = JSON.parse(rawV2);
      const st = createEmptyStore();
      if (parsed && parsed.profiles && typeof parsed.profiles === 'object') {
        for (const [path, rec] of Object.entries(parsed.profiles)) {
          const norm = normalizeStoredProfile({ ...rec, path });
          if (norm) st.profiles[path] = norm;
        }
      }
      if (parsed && parsed.routing && typeof parsed.routing === 'object') {
        for (const [catId, pair] of Object.entries(parsed.routing)) {
          if (!VALID_ROUTING_IDS.has(catId) || !pair || typeof pair !== 'object') continue;
          st.routing[catId] = {
            primary: typeof pair.primary === 'string' ? pair.primary : '',
            secondary: typeof pair.secondary === 'string' ? pair.secondary : ''
          };
        }
      }
      memoryStore = st;
      return memoryStore;
    }

    const rawV1 = window.localStorage.getItem(LEGACY_CAPS_KEY);
    if (rawV1) {
      memoryStore = migrateLegacyV1(JSON.parse(rawV1));
      saveStore();
      return memoryStore;
    }
  } catch (err) {
    // Segue para store vazio
  }

  memoryStore = createEmptyStore();
  return memoryStore;
}

function saveStore() {
  const st = loadStore();
  try {
    window.localStorage.setItem(CAPS_STORAGE_KEY, JSON.stringify(st));
  } catch (err) {
    // Ignora se localStorage estiver indisponível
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

export function normalizeLangCode(rawLang, fallbackHaystack = '') {
  const raw = normText(rawLang).trim();
  if (/^(pt|por|portug|bra)/.test(raw)) return 'pt';
  if (/^(en|eng|ingl)/.test(raw)) return 'en';
  if (/^(es|spa|esp)/.test(raw)) return 'es';
  if (/^(el|gr|gre|grc|grec)/.test(raw)) return 'el';
  if (/^(he|heb|iw|arc|aram)/.test(raw)) return 'he';
  if (/^(la|lat)/.test(raw)) return 'la';

  const hay = normText(fallbackHaystack);
  if (/\b(pt|pt-br|portugues|almeida|ara|arc|acf|nvi|ntlh|naa|nvt|kjf|blt|tb|vfl|champlin|priberam|aurelio|houaiss|dicionario|enciclopedia)\b|_br\b/.test(hay)) {
    return 'pt';
  }
  if (/\b(esp|rvr|rv60|rv1960|nbla|lbla|dhh|nvi-es|espanol|diccionario|enciclopedia)\b/.test(hay)) {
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
    if (mod.hasStrongs || /\b(strong|str|\+s|\+str)\b|\(s\)/.test(nHay)) features.add('strong');
    if (/\b(morph|morf|rmac|robinson|etcbc|shebanq|ugnt|bhs|wlc|mso|ims|totht)\b/.test(nHay)) features.add('morph');
    if (/\b(interlinear|int|etcbc|shebanq|trsimso|ims|vims|ognt|totht)\b/.test(nHay)) features.add('interlinear');
    if (/\b(shebanq|etcbc)\b/.test(nHay)) features.add('shebanq');
    if (/\b(louw|nida)\b/.test(nHay)) features.add('louw_nida');
    if (/\btwot\b/.test(nHay)) features.add('twot');
    if (/\bbdb\b/.test(nHay)) features.add('bdb');
    if (/\b(gk|hgk)\b/.test(nHay)) features.add('gk');
    if (/\b(fs|bullinger|figuras)\b/.test(nHay)) features.add('fs');

    if (/\b(bhs|wlc|wtt|oshb|tanakh|hebrew|hebraico|etcbc|shebanq)\b/.test(nHay)) features.add('hebrew');
    if (/\b(ugnt|sblgnt|na28|na27|ubs[45]|byz|tr|lxx|septuagint|greek|grego)\b/.test(nHay)) features.add('greek');
    if (/\b(aramaic|aramaico|targum)\b/.test(nHay)) features.add('aramaic');
    if (/\b(peshitta|syriac|siriaco)\b/.test(nHay)) features.add('syriac');

    let scope = 'at_nt';
    if (/\b(nt|ugnt|sblgnt|na28|na27|ubs[45]|byz|textus|novo testamento|new testament)\b/.test(nHay) && !/\b(at|ot|antigo)\b/.test(nHay)) {
      scope = 'nt';
    } else if (/\b(at|ot|bhs|wlc|wtt|oshb|lxx|septuagint|antigo testamento|old testament)\b/.test(nHay) && !/\b(nt|novo)\b/.test(nHay)) {
      scope = 'at';
    }

    let profile = 'bible_text';
    if (/\b(aso|opentext|sintax|synta[xt]|gramat|grammar|clause|orac[ao])\b|\(aso\)/.test(nHay)) {
      profile = 'grammar';
    } else if (/\b(ucrt|revelada[\s_-]*omega|estudo|study|paralel)\b/.test(nHay)) {
      profile = 'study';
    } else if (features.has('interlinear') || features.has('shebanq')) {
      profile = 'interlinear';
    }

    return {
      kind: 'bible',
      path: mod.path,
      language: lang,
      profile,
      scope,
      features: Array.from(features),
      source: 'heuristic',
      manual: false,
      samples: [],
      scannedAt: 0,
      updatedAt: 0
    };
  }

  // Heurística para Dicionários (5 perfis oficiais)
  const keys = new Set();
  let profile = 'bible_dict';

  const compCat = classifyCompanionDictionary(mod);
  if (compCat || /\b(priberam|aurelio|houaiss|michaelis|dicio|webster|oxford|merriam|rae)\b/.test(nHay)) {
    profile = 'dictionary';
  } else if (/\b(encicloped|encycloped|isbe|champlin)\b/.test(nHay)) {
    profile = 'encyclopedia';
  }

  if (/\b(morph|morf|rmac|robinson|gramat|grammar)\b/.test(nHay)) {
    keys.add('morph');
    profile = 'morphological';
  }

  if (mod.hasStrongs || /\b(strongs?|sec)\b/.test(nHay)) {
    keys.add('strong');
    profile = 'lexicon';
  }
  if (/\btwot\b/.test(nHay)) {
    keys.add('twot');
    keys.add('hebrew');
    profile = 'lexicon';
  }
  if (/\bbdb\b/.test(nHay)) {
    keys.add('bdb');
    keys.add('hebrew');
    profile = 'lexicon';
  }
  if (/\b(louw|nida)\b/.test(nHay)) {
    keys.add('louw_nida');
    keys.add('greek');
    profile = 'lexicon';
  }
  if (/\b(thayer|bdag|abbott|mounce|friberg|gingrich|lsj|liddell|greek|grego|rusconi|vine)\b/.test(nHay)) {
    keys.add('greek');
    profile = 'lexicon';
  }
  if (/\b(gesenius|halot|hebrew|hebraico|kirst)\b/.test(nHay)) {
    keys.add('hebrew');
    profile = 'lexicon';
  }
  if (/\b(aramaic|aramaico)\b/.test(nHay)) {
    keys.add('aramaic');
    profile = 'lexicon';
  }
  if (/\b(syriac|siriaco|peshitta)\b/.test(nHay)) {
    keys.add('syriac');
    profile = 'lexicon';
  }
  if (/\b(gk|hgk|goodrick|kohlenberger)\b/.test(nHay)) {
    keys.add('gk');
    profile = 'lexicon';
  }
  if (/\b(fs|bullinger|figuras)\b/.test(nHay)) {
    keys.add('fs');
  }

  // Chaves de idioma moderno: se o texto já é PT, não marca PT-BR
  if (!keys.size) {
    if (lang === 'en') keys.add('word_en');
    else if (lang === 'es') keys.add('word_es');
    else if (lang && lang !== 'pt') keys.add('word_other');
  }

  return {
    kind: 'dictionary',
    path: mod.path,
    language: lang,
    profile,
    keys: migrateDictKeys(Array.from(keys), lang),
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
    st.profiles[modulePath] = {
      ...existing,
      samples: Array.isArray(detected.samples) && detected.samples.length ? detected.samples.slice(0, 8) : (existing.samples || []),
      scannedAt: Date.now()
    };
    saveStore();
    return st.profiles[modulePath];
  }

  const normalized = normalizeStoredProfile({
    ...detected,
    path: modulePath,
    source: 'auto',
    manual: false,
    scannedAt: Date.now(),
    updatedAt: Date.now()
  });

  if (normalized) {
    st.profiles[modulePath] = normalized;
    saveStore();
  }
  return normalized;
}

export function saveManualModuleProfile(mod, patch = {}) {
  if (!mod || !mod.path) return null;
  const st = loadStore();
  const current = getModuleProfile(mod) || inferQuickProfile(mod);
  const nextLang = patch.language === '' ? '' : (VALID_LANG_IDS.has(patch.language) ? patch.language : current.language);

  const normalized = normalizeStoredProfile({
    ...current,
    ...patch,
    path: mod.path,
    language: nextLang,
    source: 'manual',
    manual: true,
    updatedAt: Date.now()
  });

  if (normalized) {
    st.profiles[mod.path] = normalized;
    saveStore();
  }
  return normalized;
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
// ORDEM PADRÃO DAS ETIQUETAS (COR ÚNICA):
// 1º Idioma principal -> 2º Idioma do lema/original -> 3º Perfil da obra -> demais
// ============================================================================

export function buildOrderedModuleTagLabels(prof) {
  if (!prof) return [];
  const tags = [];
  const pushUniqueTag = (label) => {
    if (label && !tags.includes(label)) tags.push(label);
  };

  // 1º: Idioma principal do texto
  const langMeta = getLanguageMeta(prof.language);
  pushUniqueTag(prof.language ? langMeta.label : 'Sem idioma');

  if (prof.kind === 'dictionary') {
    const keys = Array.isArray(prof.keys) ? prof.keys : [];
    // 2º: Idioma(s) do lema (sem o termo "lema")
    for (const orig of ORIGINAL_LANGUAGES) {
      if (keys.includes(orig.id)) pushUniqueTag(orig.label);
    }
    // 3º: Perfil da obra
    if (prof.profile) {
      pushUniqueTag(getDictProfileMeta(prof.profile).label);
    }
    // 4º: Demais chaves e catalogações (omitindo PT-BR quando idioma principal já é Português)
    for (const kDef of DICT_KEYS) {
      if (VALID_ORIG_IDS.has(kDef.id)) continue;
      if (kDef.id === 'word_pt' && prof.language === 'pt') continue;
      if (keys.includes(kDef.id)) pushUniqueTag(kDef.label);
    }
  } else {
    const feats = Array.isArray(prof.features) ? prof.features : [];
    // 2º: Idioma(s) original(is) embutido(s)
    for (const orig of ORIGINAL_LANGUAGES) {
      if (feats.includes(orig.id)) pushUniqueTag(orig.label);
    }
    // 3º: Perfil da obra da Bíblia (Texto Bíblico, Interlinear, Gramática, Estudo / Referências)
    if (prof.profile) {
      pushUniqueTag(getBibleProfileMeta(prof.profile).label);
    }
    // 4º: Escopo (AT+NT, AT, NT)
    pushUniqueTag(getBibleScopeMeta(prof.scope).label);
    // 5º: Demais recursos embutidos
    for (const fDef of BIBLE_FEATURES) {
      if (VALID_ORIG_IDS.has(fDef.id)) continue;
      if (feats.includes(fDef.id)) pushUniqueTag(fDef.label);
    }
  }

  if (prof.manual) {
    pushUniqueTag('Manual');
  }

  return tags;
}

// ============================================================================
// DICIONÁRIOS PRINCIPAIS E SECUNDÁRIOS POR TIPO (CONFIGURAÇÕES GERAIS)
// ============================================================================

export function getAllRoutingPreferences() {
  const st = loadStore();
  const out = {};
  for (const cat of ROUTING_CATEGORIES) {
    const rec = st.routing[cat.id];
    out[cat.id] = {
      primary: rec && typeof rec.primary === 'string' ? rec.primary : '',
      secondary: rec && typeof rec.secondary === 'string' ? rec.secondary : ''
    };
  }
  return out;
}

export function getRoutingPreference(categoryId) {
  const st = loadStore();
  const rec = st.routing[categoryId];
  return {
    primary: rec && typeof rec.primary === 'string' ? rec.primary : '',
    secondary: rec && typeof rec.secondary === 'string' ? rec.secondary : ''
  };
}

export function setRoutingPreference(categoryId, { primary, secondary } = {}) {
  if (!VALID_ROUTING_IDS.has(categoryId)) return;
  const st = loadStore();
  const prev = getRoutingPreference(categoryId);
  const nextPrimary = typeof primary === 'string' ? primary : prev.primary;
  let nextSecondary = typeof secondary === 'string' ? secondary : prev.secondary;
  if (nextSecondary && nextSecondary === nextPrimary) {
    nextSecondary = '';
  }
  st.routing[categoryId] = {
    primary: nextPrimary,
    secondary: nextSecondary
  };
  saveStore();
}

export function doesDictionaryMatchRoutingCategory(mod, categoryId) {
  const cat = ROUTING_CATEGORIES.find((c) => c.id === categoryId);
  if (!cat || !mod) return false;
  const prof = getModuleProfile(mod);
  if (!prof) return false;

  if (Array.isArray(cat.matchKeys) && Array.isArray(prof.keys)) {
    if (cat.matchKeys.some((k) => prof.keys.includes(k))) {
      if (['louw_nida', 'twot', 'bdb', 'gk', 'fs'].includes(categoryId)) return true;
      if (categoryId === 'morphological' && prof.keys.includes('morph')) return true;
      if (categoryId === 'lexicon') return true;
    }
  }
  if (['louw_nida', 'twot', 'bdb', 'gk', 'fs'].includes(categoryId)) {
    return false;
  }
  return Array.isArray(cat.matchProfiles) && cat.matchProfiles.includes(prof.profile);
}

/**
 * Determina a cadeia de categorias de roteamento para um termo clicado na Bíblia.
 */
export function resolveRoutingChainForTerm(rawTerm, { moduleHint = '' } = {}) {
  const term = String(rawTerm || '').trim();
  const hint = String(moduleHint || '').trim().toLowerCase();

  if (hint === 'fs' || /^FS\d+/i.test(term)) return ['fs', 'bible_dict', 'dictionary'];
  if (hint === 'morph') return ['morphological', 'lexicon'];
  if (hint === 'louw' || /^\d{1,3}\.\d{1,3}[a-z]?$/i.test(term)) return ['louw_nida', 'lexicon'];
  if (hint === 'twot') return ['twot', 'lexicon', 'bible_dict'];
  if (hint === 'bdb') return ['bdb', 'lexicon'];
  if (hint === 'gk') return ['gk', 'lexicon'];
  if (hint === 'strong' || /^[GH]\s*0*\d+[a-z]?$/i.test(term)) return ['lexicon'];
  if (RE_HEBREW.test(term) || RE_GREEK.test(term) || RE_SYRIAC.test(term)) return ['lexicon'];
  if (hint === 'person' || hint === 'bible_dict') return ['bible_dict', 'encyclopedia', 'dictionary'];
  if (hint === 'encyclopedia') return ['encyclopedia', 'bible_dict', 'dictionary'];

  return ['dictionary', 'bible_dict', 'encyclopedia', 'lexicon'];
}

/**
 * Retorna a lista ordenada de caminhos prioritários (Principal -> Secundário)
 * para tentar antes do fallback geral em qualquer dicionário que possuir o termo.
 */
export function getPreferredDictionaryPathsForLookup(dictionaries, rawTerm, { moduleHint = '' } = {}) {
  const mods = Array.isArray(dictionaries) ? dictionaries : [];
  if (!mods.length) return [];

  const validPaths = new Set(mods.map((m) => m && m.path).filter(Boolean));
  const chain = resolveRoutingChainForTerm(rawTerm, { moduleHint });
  const ordered = [];
  const seen = new Set();

  const pushIfValid = (p) => {
    if (!p || seen.has(p) || !validPaths.has(p)) return;
    seen.add(p);
    ordered.push(p);
  };

  for (const catId of chain) {
    const pref = getRoutingPreference(catId);
    pushIfValid(pref.primary);
    pushIfValid(pref.secondary);
  }

  return ordered;
}

// ============================================================================
// METADADOS AUXILIARES
// ============================================================================

export function getLanguageMeta(langId) {
  return CONTENT_LANGUAGES.find((l) => l.id === langId) || { id: '', label: 'Não definido', shortLabel: '?' };
}

export function getBibleProfileMeta(profileId) {
  return BIBLE_PROFILES.find((p) => p.id === profileId) || BIBLE_PROFILES[0];
}

export function getBibleFeatureMeta(featId) {
  return BIBLE_FEATURES.find((f) => f.id === featId) || { id: featId, label: featId };
}

export function getDictKeyMeta(keyId) {
  return DICT_KEYS.find((k) => k.id === keyId) || { id: keyId, label: keyId };
}

export function getDictProfileMeta(profileId) {
  return DICT_PROFILES.find((p) => p.id === profileId) || { id: profileId, label: 'Dicionário' };
}

export function getBibleScopeMeta(scopeId) {
  return BIBLE_SCOPES.find((s) => s.id === scopeId) || BIBLE_SCOPES[0];
}

import { store } from '../core/store.js';
import { formatReference } from '../core/canon.js';
import { appLogger } from '../core/logger.js';
import { callGeminiGenerateContent } from './gemini-client.js';
import { getGeminiConfig, hasGeminiApiKey } from './gemini-config.js';
import { resolveGeminiRoute } from './gemini-router.js';
import { checkGoogleCloudServiceQuota } from './google-cloud-auth.js';
import { translateTextsWithCloudTranslation } from './google-cloud-services.js';

const IDB_NAME = 'estudo_biblico_ai_translations_v1';
const IDB_STORE = 'translations';
const LS_FALLBACK_KEY = 'estudo_biblico_ai_tr_fallback_v1';
const LANG_PREF_KEY = 'estudo_biblico_ai_tr_lang_v1';

export const SOURCE_LANGUAGES = Object.freeze([
  { id: 'auto', label: 'Detectar automaticamente' },
  { id: 'en', label: 'Inglês' },
  { id: 'es', label: 'Espanhol' },
  { id: 'fr', label: 'Francês' },
  { id: 'de', label: 'Alemão' },
  { id: 'la', label: 'Latim' },
  { id: 'it', label: 'Italiano' },
  { id: 'nl', label: 'Holandês' },
  { id: 'pt-old', label: 'Português arcaico / europeu' },
  { id: 'other', label: 'Outro idioma...' }
]);

// Elementos cujo texto nunca deve ser traduzido (originais, Strong, morfologia, badges e barras de UI)
const SKIP_SELECTOR = [
  'script', 'style', 'noscript', 'svg', 'canvas', 'iframe',
  'input', 'textarea', 'select', 'option', 'code', 'pre',
  '[data-ai-no-translate="1"]',
  '.ai-qa-overlay', '.ai-tr-floatbar', '.ai-tr-badge-bar', '.ai-tr-avail-badge',
  '.cmt-context-bar', '.cmt-sections-strip', '.cmt-entry-head', '.cmt-scope-badge',
  '.dct-toolbar', '.dct-opts-panel', '.dct-filter-pill', '.dict-entry-mod', '.dct-entry-source',
  '.chapter-header',
  '.v-strong', '.ws-strong-tag', '.il-rev-strong',
  '.v-morph', '.ws-morph-tag', '.il-rev-morph',
  '.ws-lemma-tag', '.il-lemma-line',
  '.il-orig', '.il-rev-orig', '.il-header-orig',
  '.il-translit', '.il-translit-2',
  '.v-rtl', '[dir="rtl"]', 'heb', 'grk',
  '.verse-num', '.il-vnum', '.mv-vnum',
  '.mv-badge', '.il-multi-badge', '.v-ref-tag', '.v-fn-btn',
  '.verse-xref-btn', '.verse-people-btn', '.verse-event-btn',
  '.v-map-pin-btn', '.v-companion-btn'
].join(', ');

// Execução contígua de scripts bíblicos/antigos (Hebraico, Siríaco, Grego, Árabe) ou códigos Strong
const RE_PROTECTED_RUN = /(?:[\u0590-\u05FF\u0700-\u074F\u0370-\u03FF\u1F00-\u1FFF\u0600-\u06FF]+(?:[\s\u05BE\u05F3\u05F4\u0387\u00B7\-’']*[\u0590-\u05FF\u0700-\u074F\u0370-\u03FF\u1F00-\u1FFF\u0600-\u06FF]+)*)|\b[HG]\d{1,5}[a-z]?\b/g;

const RE_HAS_LATIN = /[A-Za-z\u00C0-\u024F]/;
const RE_ONLY_REF_OR_NUM = /^(?:[123]\s*)?(?:[A-Za-zÀ-ÿ]{1,4}[._]?\s*)?\d+(?:[:.,\-–—]\d+)*%?$/;
const RE_STRONG_ONLY = /^[HG]\d{1,5}[a-z]?$/i;

let dbPromise = null;
let activeSession = null;
const sessionListeners = new Set();

// Índice rápido em memória das traduções salvas para exibir etiquetas sem atraso
let savedIndexMap = new Map();
let savedIndexLoaded = false;
let savedIndexLoadPromise = null;
const savedIndexListeners = new Set();

function notifySessionListeners() {
  for (const fn of sessionListeners) {
    try { fn(activeSession); } catch (err) { /* noop */ }
  }
}

function notifySavedIndexListeners() {
  for (const fn of savedIndexListeners) {
    try { fn(savedIndexMap); } catch (err) { /* noop */ }
  }
}

export function subscribeTranslationSession(fn) {
  if (typeof fn !== 'function') return () => {};
  sessionListeners.add(fn);
  return () => sessionListeners.delete(fn);
}

export function subscribeSavedTranslationsIndex(fn) {
  if (typeof fn !== 'function') return () => {};
  savedIndexListeners.add(fn);
  return () => savedIndexListeners.delete(fn);
}

export function getActiveTranslationSession() {
  if (activeSession && activeSession.rootEl && !activeSession.rootEl.isConnected) {
    activeSession = null;
  }
  return activeSession;
}

export function getSavedSourceLangPref() {
  try {
    const raw = window.localStorage.getItem(LANG_PREF_KEY);
    if (!raw) return { langId: 'auto', customLang: '' };
    const parsed = JSON.parse(raw);
    return {
      langId: typeof parsed.langId === 'string' ? parsed.langId : 'auto',
      customLang: typeof parsed.customLang === 'string' ? parsed.customLang : ''
    };
  } catch (err) {
    return { langId: 'auto', customLang: '' };
  }
}

export function saveSourceLangPref(langId, customLang = '') {
  try {
    window.localStorage.setItem(LANG_PREF_KEY, JSON.stringify({
      langId: String(langId || 'auto'),
      customLang: String(customLang || '').trim()
    }));
  } catch (err) { /* noop */ }
}

export function getSourceLanguageLabel(langId, customLang = '') {
  if (langId === 'other') {
    const clean = String(customLang || '').trim();
    return clean || 'Outro idioma';
  }
  const found = SOURCE_LANGUAGES.find((l) => l.id === langId);
  return found ? found.label : 'Detectar automaticamente';
}

function normalizeMatchWord(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function hashStringDual(str) {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  const s = String(str || '');
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    h1 ^= c;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= c + i;
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  return `${(h1 >>> 0).toString(36)}_${(h2 >>> 0).toString(36)}`;
}

function extractRecordSummary(rec) {
  if (!rec || !rec.key) return null;
  let screenId = String(rec.screenId || '');
  let modulePath = String(rec.modulePath || '');
  let book = Number(rec.book) || 0;
  let chapter = Number(rec.chapter) || 0;
  let verse = Number(rec.verse) || 0;
  let entryWord = String(rec.entryWord || '').trim();

  // Compatibilidade com traduções salvas antes dos metadados explícitos
  const keyParts = String(rec.key).split('::');
  if (!screenId && keyParts.length >= 1) {
    screenId = keyParts[0];
  }
  if (!modulePath && (screenId === 'bible' || screenId === 'commentary' || screenId === 'dictionary')) {
    if (keyParts.length >= 3) {
      modulePath = keyParts[1] || '';
    }
  }
  if (screenId === 'bible' && (!book || !chapter) && keyParts.length >= 4) {
    const bc = String(keyParts[2] || '').split(':');
    if (bc.length >= 2) {
      book = Number(bc[0]) || book;
      chapter = Number(bc[1]) || chapter;
    }
  }
  if (screenId === 'dictionary' && !entryWord && keyParts.length >= 4) {
    entryWord = String(keyParts[2] || '').trim();
  }

  return {
    key: String(rec.key),
    screenId,
    modulePath,
    book,
    chapter,
    verse,
    entryWord,
    entryWordNorm: normalizeMatchWord(entryWord),
    savedAt: Number(rec.savedAt) || 0
  };
}

// ============================================================================
// ARMAZENAMENTO PERSISTENTE (IndexedDB com fallback automático em localStorage)
// ============================================================================

function openTranslationsDb() {
  if (dbPromise) return dbPromise;
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);

  dbPromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE, { keyPath: 'key' });
        }
      };
      req.onsuccess = () => {
        const db = req.result;
        // Fecha se outra instância (tela dividida) pedir upgrade de versão.
        db.onversionchange = () => { try { db.close(); } catch (e) { /* noop */ } dbPromise = null; };
        resolve(db);
      };
      req.onblocked = () => { dbPromise = null; resolve(null); };
      req.onerror = () => resolve(null);
    } catch (err) {
      resolve(null);
    }
  });
  return dbPromise;
}

function readLsFallbackMap() {
  try {
    const raw = window.localStorage.getItem(LS_FALLBACK_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch (err) {
    return {};
  }
}

function writeLsFallbackMap(map) {
  try {
    const entries = Object.values(map || {})
      .sort((a, b) => (b.savedAt || 0) - (a.savedAt || 0))
      .slice(0, 20);
    const trimmed = {};
    for (const item of entries) {
      if (item && item.key) trimmed[item.key] = item;
    }
    window.localStorage.setItem(LS_FALLBACK_KEY, JSON.stringify(trimmed));
  } catch (err) { /* noop */ }
}

export async function listSavedTranslations() {
  const db = await openTranslationsDb();
  if (db) {
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(IDB_STORE, 'readonly');
        const req = tx.objectStore(IDB_STORE).getAll();
        req.onsuccess = () => {
          const arr = Array.isArray(req.result) ? req.result : [];
          arr.sort((a, b) => (b.savedAt || 0) - (a.savedAt || 0));
          resolve(arr);
        };
        req.onerror = () => resolve([]);
      } catch (err) {
        resolve([]);
      }
    });
  }
  return Object.values(readLsFallbackMap()).sort((a, b) => (b.savedAt || 0) - (a.savedAt || 0));
}

export async function ensureSavedTranslationsIndexLoaded(force = false) {
  if (savedIndexLoaded && !force) return savedIndexMap;
  if (savedIndexLoadPromise && !force) return savedIndexLoadPromise;

  savedIndexLoadPromise = listSavedTranslations()
    .then((all) => {
      const next = new Map();
      for (const rec of (Array.isArray(all) ? all : [])) {
        const summary = extractRecordSummary(rec);
        if (summary) next.set(summary.key, summary);
      }
      savedIndexMap = next;
      savedIndexLoaded = true;
      savedIndexLoadPromise = null;
      notifySavedIndexListeners();
      return savedIndexMap;
    })
    .catch(() => {
      savedIndexLoaded = true;
      savedIndexLoadPromise = null;
      return savedIndexMap;
    });

  return savedIndexLoadPromise;
}

export function isSavedTranslationKeyCached(key) {
  if (!key || !savedIndexLoaded) return false;
  return savedIndexMap.has(String(key));
}

export function hasSavedTranslationForModule({
  kind = 'bible',
  modulePath = '',
  book = 0,
  chapter = 0,
  verse = 0,
  word = ''
} = {}) {
  const cleanPath = String(modulePath || '').trim();
  if (!cleanPath) return false;

  if (!savedIndexLoaded) {
    ensureSavedTranslationsIndexLoaded();
    return false;
  }

  const targetKind = kind === 'dictionary' || kind === 'commentary' ? kind : 'bible';
  const normWord = normalizeMatchWord(word);
  const bNum = Number(book) || 0;
  const cNum = Number(chapter) || 0;
  const vNum = Number(verse) || 0;

  for (const item of savedIndexMap.values()) {
    if (item.screenId !== targetKind) continue;
    if (item.modulePath !== cleanPath) continue;

    if (targetKind === 'bible') {
      if (bNum > 0 && cNum > 0 && item.book === bNum && item.chapter === cNum) {
        return true;
      }
    } else if (targetKind === 'commentary') {
      if (bNum > 0 && cNum > 0 && item.book === bNum && item.chapter === cNum) {
        if (!vNum || !item.verse || item.verse === vNum) {
          return true;
        }
      }
    } else if (targetKind === 'dictionary') {
      if (normWord && item.entryWordNorm && item.entryWordNorm === normWord) {
        return true;
      }
    }
  }
  return false;
}

export async function getSavedTranslation(key) {
  if (!key) return null;
  if (savedIndexLoaded && !savedIndexMap.has(String(key))) {
    return null;
  }
  const db = await openTranslationsDb();
  if (db) {
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(IDB_STORE, 'readonly');
        const req = tx.objectStore(IDB_STORE).get(key);
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => resolve(null);
      } catch (err) {
        resolve(null);
      }
    });
  }
  const map = readLsFallbackMap();
  return map[key] || null;
}

export async function saveTranslationRecord(record) {
  if (!record || !record.key) return false;
  const payload = {
    ...record,
    savedAt: Date.now()
  };

  let ok = false;
  const db = await openTranslationsDb();
  if (db) {
    ok = await new Promise((resolve) => {
      try {
        const tx = db.transaction(IDB_STORE, 'readwrite');
        tx.objectStore(IDB_STORE).put(payload);
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
      } catch (err) {
        resolve(false);
      }
    });
  } else {
    const map = readLsFallbackMap();
    map[payload.key] = payload;
    writeLsFallbackMap(map);
    ok = true;
  }

  if (ok) {
    const summary = extractRecordSummary(payload);
    if (summary) {
      savedIndexMap.set(summary.key, summary);
      notifySavedIndexListeners();
    }
  }
  return ok;
}

export async function deleteSavedTranslation(key) {
  if (!key) return false;
  let ok = false;
  const db = await openTranslationsDb();
  if (db) {
    ok = await new Promise((resolve) => {
      try {
        const tx = db.transaction(IDB_STORE, 'readwrite');
        tx.objectStore(IDB_STORE).delete(key);
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
      } catch (err) {
        resolve(false);
      }
    });
  } else {
    const map = readLsFallbackMap();
    delete map[key];
    writeLsFallbackMap(map);
    ok = true;
  }

  if (ok) {
    savedIndexMap.delete(String(key));
    notifySavedIndexListeners();
  }
  return ok;
}

// ============================================================================
// DETECÇÃO DA TELA ATIVA E EXTRAÇÃO SEGURA DE TEXTOS
// ============================================================================

function isElementVisible(el) {
  if (!el || !el.isConnected) return false;
  if (el.classList && el.classList.contains('hidden')) return false;
  const style = window.getComputedStyle(el);
  if (!style || style.display === 'none' || style.visibility === 'hidden') return false;
  const rect = el.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0;
}

function readActiveDictionaryWordFromDom(readerEl) {
  const domWord = readerEl && (
    readerEl.querySelector('.dict-entry-word')?.textContent ||
    readerEl.querySelector('.dct-entry-title')?.textContent
  );
  const cleanDom = String(domWord || '').trim();
  if (cleanDom) return cleanDom;

  const topWord = String(document.getElementById('label-active-entry')?.textContent || '').trim();
  if (topWord && topWord !== 'Termos' && topWord !== '—') return topWord;
  return '';
}

export function detectActiveScreenContext(workspaceHint = '') {
  const st = store.getState();
  const book = Number(st.book) || 1;
  const chapter = Number(st.chapter) || 1;
  const verse = Number(st.verse) || 1;
  const refLabel = formatReference(book, chapter, verse);

  // 1. Modal aberto em #modal-root (Configurações, Notas de rodapé, Seleção de livros, etc.)
  const modalRoot = document.getElementById('modal-root');
  if (modalRoot && modalRoot.classList.contains('is-open') && !modalRoot.classList.contains('is-ws-docked')) {
    const titleEl = modalRoot.querySelector('.modal-title');
    const modalTitle = (titleEl && titleEl.textContent || 'Janela').trim();
    const bodyEl = modalRoot.querySelector('#modal-body') || modalRoot.querySelector('.modal-sheet') || modalRoot;
    const activeCfgTab = modalRoot.querySelector('[data-cfg-tab].active');

    if (activeCfgTab || /^Configura[çc][õo]es/i.test(modalTitle)) {
      const tabId = (activeCfgTab && activeCfgTab.getAttribute('data-cfg-tab')) || 'sources';
      const tabLabel = (activeCfgTab && activeCfgTab.textContent || '').trim();
      return {
        screenId: 'settings',
        subId: tabId,
        screenLabel: 'Configurações',
        subLabel: tabLabel || tabId,
        title: tabLabel ? `Configurações • ${tabLabel}` : 'Configurações',
        rootEl: bodyEl,
        isModal: true,
        modulePath: '',
        book,
        chapter,
        verse,
        entryWord: ''
      };
    }

    return {
      screenId: 'modal',
      subId: modalTitle.toLowerCase().slice(0, 32),
      screenLabel: modalTitle,
      subLabel: '',
      title: modalTitle,
      rootEl: bodyEl,
      isModal: true,
      modulePath: '',
      book,
      chapter,
      verse,
      entryWord: ''
    };
  }

  // 2. Modal de Referências Cruzadas
  const xrOverlay = document.querySelector('.xr-overlay');
  if (isElementVisible(xrOverlay)) {
    const xrTitle = (xrOverlay.querySelector('.xr-title')?.textContent || 'Referências Cruzadas').trim();
    const xrSub = (xrOverlay.querySelector('.xr-subtitle')?.textContent || refLabel).trim();
    return {
      screenId: 'xrefs',
      subId: 'xrefs',
      screenLabel: 'Referências Cruzadas',
      subLabel: xrSub,
      title: `${xrTitle} • ${xrSub}`,
      rootEl: xrOverlay.querySelector('.xr-modal') || xrOverlay,
      isModal: true,
      modulePath: '',
      book,
      chapter,
      verse,
      entryWord: ''
    };
  }

  // 3. Workspaces encaixados em #modal-root.is-ws-docked (Mapas, Fotos, Pesquisa)
  if (modalRoot && modalRoot.classList.contains('is-ws-docked')) {
    const photoView = modalRoot.querySelector('.photo-viewer-backdrop');
    if (isElementVisible(photoView)) {
      const actTab = (photoView.querySelector('.pvm-source-tab.is-active')?.textContent || '').trim();
      return {
        screenId: 'photos',
        subId: actTab.toLowerCase(),
        screenLabel: 'Fotos e Ilustrações',
        subLabel: actTab,
        title: actTab ? `Fotos e Ilustrações • ${actTab}` : 'Fotos e Ilustrações',
        rootEl: photoView,
        isModal: false,
        modulePath: '',
        book,
        chapter,
        verse,
        entryWord: ''
      };
    }
    const mapView = modalRoot.querySelector('.map-viewer-backdrop');
    if (isElementVisible(mapView)) {
      const hdrSub = (mapView.querySelector('.map-hdr-sub')?.textContent || refLabel).trim();
      return {
        screenId: 'maps',
        subId: '',
        screenLabel: 'Mapas e Atlas',
        subLabel: hdrSub,
        title: `Mapas e Atlas • ${hdrSub}`,
        rootEl: mapView,
        isModal: false,
        modulePath: '',
        book,
        chapter,
        verse,
        entryWord: ''
      };
    }
    const searchView = modalRoot.querySelector('.ms-search-backdrop');
    if (isElementVisible(searchView)) {
      const actKind = (searchView.querySelector('.ms-kind-tab.is-active')?.textContent || '').trim();
      return {
        screenId: 'search',
        subId: actKind.toLowerCase(),
        screenLabel: 'Pesquisa Unificada',
        subLabel: actKind,
        title: actKind ? `Pesquisa Unificada • ${actKind}` : 'Pesquisa Unificada',
        rootEl: searchView,
        isModal: false,
        modulePath: '',
        book,
        chapter,
        verse,
        entryWord: ''
      };
    }
  }

  // 4. Workspaces encaixados via .ws-docked-overlay
  const aiStudio = document.getElementById('gemini-studio-overlay');
  if (isElementVisible(aiStudio)) {
    const subId = 'chat';
    const subLabel = refLabel;
    return {
      screenId: 'gemini_ai',
      subId,
      screenLabel: 'IA',
      subLabel,
      title: `IA • ${subLabel}`,
      rootEl: aiStudio.querySelector('#ai-main-scroll') || aiStudio,
      isModal: false,
      modulePath: '',
      book,
      chapter,
      verse,
      entryWord: ''
    };
  }

  const vsOverlay = document.querySelector('.vs-overlay');
  if (isElementVisible(vsOverlay)) {
    const actTabBtn = vsOverlay.querySelector('.vs-hub-tab.is-active');
    const vsTabId = (actTabBtn && (actTabBtn.getAttribute('data-vs-tab') || actTabBtn.dataset.vsTab)) || '';
    const vsTabLabel = (actTabBtn && actTabBtn.textContent || '').trim();
    return {
      screenId: 'visual_studio',
      subId: vsTabId,
      screenLabel: 'Estúdio Visual',
      subLabel: vsTabLabel,
      title: vsTabLabel ? `Estúdio Visual • ${vsTabLabel}` : 'Estúdio Visual',
      rootEl: vsOverlay.querySelector('#vs-body') || vsOverlay.querySelector('.vs-body') || vsOverlay,
      isModal: false,
      modulePath: '',
      book,
      chapter,
      verse,
      entryWord: ''
    };
  }

  const evOverlay = document.querySelector('.ev-overlay');
  if (isElementVisible(evOverlay)) {
    const evModeBtn = evOverlay.querySelector('.ev-mode-btn.is-active');
    const evMode = (evModeBtn && evModeBtn.getAttribute('data-ev-mode')) || 'timeline';
    const evTitle = (evOverlay.querySelector('#ev-header-title')?.textContent || 'Linha do Tempo').trim();
    return {
      screenId: 'timeline',
      subId: evMode,
      screenLabel: 'Linha do Tempo',
      subLabel: evMode === 'detail' ? 'Detalhes' : 'Cronologia',
      title: `Linha do Tempo • ${evTitle}`,
      rootEl: evOverlay.querySelector('#ev-body') || evOverlay,
      isModal: false,
      modulePath: '',
      book,
      chapter,
      verse,
      entryWord: ''
    };
  }

  const ptOverlay = document.querySelector('.pt-overlay');
  if (isElementVisible(ptOverlay)) {
    const ptModeBtn = ptOverlay.querySelector('.pt-mode-btn.is-active');
    const ptMode = (ptModeBtn && ptModeBtn.getAttribute('data-pt-mode')) || 'search';
    const ptTitle = (ptOverlay.querySelector('#pt-header-title')?.textContent || 'Personagens').trim();
    return {
      screenId: 'people',
      subId: ptMode,
      screenLabel: 'Personagens',
      subLabel: (ptModeBtn && ptModeBtn.textContent || '').trim(),
      title: `Personagens • ${ptTitle}`,
      rootEl: ptOverlay.querySelector('#pt-body') || ptOverlay,
      isModal: false,
      modulePath: '',
      book,
      chapter,
      verse,
      entryWord: ''
    };
  }

  // Exegese ou qualquer outro .ws-docked-overlay
  const otherDocked = Array.from(document.querySelectorAll('.ws-docked-overlay'))
    .find((el) => el.id !== 'ai-quick-overlay' && isElementVisible(el));
  if (otherDocked) {
    const wsTitle = (document.getElementById('label-active-workspace')?.textContent || 'Estudo').trim();
    return {
      screenId: workspaceHint === 'exegesis' || wsTitle.toLowerCase().includes('exegese') ? 'exegesis' : (workspaceHint || 'exegesis'),
      subId: '',
      screenLabel: wsTitle,
      subLabel: refLabel,
      title: `${wsTitle} • ${refLabel}`,
      rootEl: otherDocked,
      isModal: false,
      modulePath: '',
      book,
      chapter,
      verse,
      entryWord: ''
    };
  }

  // 5. Leitor principal (Bíblia, Comentário ou Dicionário)
  const readerEl = document.getElementById('reader-content');
  const activeMode = store.getActiveMode();
  if (activeMode === 'commentary') {
    const cmt = store.getActiveCommentary();
    const cmtName = (cmt && (cmt.abbr || cmt.title || cmt.fileName)) || 'Comentário';
    return {
      screenId: 'commentary',
      subId: cmt ? cmt.path : '',
      screenLabel: 'Comentários',
      subLabel: `${cmtName} • ${refLabel}`,
      title: `Comentário (${cmtName}) • ${refLabel}`,
      rootEl: readerEl,
      isModal: false,
      modulePath: cmt ? cmt.path : '',
      book,
      chapter,
      verse,
      entryWord: ''
    };
  }
  if (activeMode === 'dictionary') {
    const dict = store.getActiveDictionary();
    const dictName = (dict && (dict.abbr || dict.title || dict.fileName)) || 'Dicionário';
    const entryWord = readActiveDictionaryWordFromDom(readerEl);
    return {
      screenId: 'dictionary',
      subId: `${dict ? dict.path : ''}::${entryWord}`,
      screenLabel: 'Dicionários',
      subLabel: entryWord ? `${dictName} • ${entryWord}` : dictName,
      title: entryWord ? `Dicionário (${dictName}) • ${entryWord}` : `Dicionário (${dictName})`,
      rootEl: readerEl,
      isModal: false,
      modulePath: dict ? dict.path : '',
      book,
      chapter,
      verse,
      entryWord
    };
  }

  const bible = store.getActiveBible();
  const bibleName = (bible && (bible.abbr || bible.title || bible.fileName)) || 'Bíblia';
  return {
    screenId: 'bible',
    subId: `${bible ? bible.path : ''}::${book}:${chapter}`,
    screenLabel: 'Bíblia',
    subLabel: `${bibleName} • ${refLabel}`,
    title: `Bíblia (${bibleName}) • ${refLabel}`,
    rootEl: readerEl,
    isModal: false,
    modulePath: bible ? bible.path : '',
    book,
    chapter,
    verse,
    entryWord: ''
  };
}

function shouldSkipElement(el) {
  if (!el || el.nodeType !== 1) return true;
  if (el.closest(SKIP_SELECTOR)) return true;
  const style = window.getComputedStyle(el);
  if (style && (style.display === 'none' || style.visibility === 'hidden')) return true;
  return false;
}

export function extractTranslatableNodes(rootEl) {
  if (!rootEl || typeof document === 'undefined') return [];

  const walker = document.createTreeWalker(rootEl, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      const parent = node.parentElement;
      if (!parent || shouldSkipElement(parent)) return NodeFilter.FILTER_REJECT;

      const raw = node.nodeValue || '';
      const trimmed = raw.trim();
      if (!trimmed || trimmed.length < 2) return NodeFilter.FILTER_REJECT;
      if (!RE_HAS_LATIN.test(trimmed)) return NodeFilter.FILTER_REJECT;
      if (RE_ONLY_REF_OR_NUM.test(trimmed)) return NodeFilter.FILTER_REJECT;
      if (RE_STRONG_ONLY.test(trimmed)) return NodeFilter.FILTER_REJECT;

      return NodeFilter.FILTER_ACCEPT;
    }
  });

  const nodes = [];
  let cur;
  while ((cur = walker.nextNode())) {
    const raw = cur.nodeValue || '';
    const leadMatch = raw.match(/^\s*/);
    const trailMatch = raw.match(/\s*$/);
    const lead = leadMatch ? leadMatch[0] : '';
    const trail = trailMatch ? trailMatch[0] : '';
    const core = raw.slice(lead.length, raw.length - trail.length);
    if (!core) continue;
    nodes.push({
      node: cur,
      raw,
      lead,
      trail,
      core
    });
  }
  return nodes;
}

export function computeScreenContentKey(ctx, items) {
  const sample = (items || []).map((it) => it.core).join('\n');
  const h = hashStringDual(sample);
  return `${ctx.screenId || 'page'}::${ctx.subId || 'default'}::${h}`;
}

export function protectAncientTerms(text) {
  const tokens = [];
  const protectedText = String(text || '').replace(RE_PROTECTED_RUN, (match) => {
    const idx = tokens.length;
    tokens.push(match);
    return `[[T${idx}]]`;
  });
  return { protectedText, tokens };
}

export function restoreAncientTerms(translatedText, tokens) {
  if (!Array.isArray(tokens) || !tokens.length) return String(translatedText || '');
  return String(translatedText || '').replace(/(?:\[\[\s*|⟦\s*)T(\d+)(?:\s*\]\]|\s*⟧)/g, (full, idxStr) => {
    const idx = Number(idxStr);
    return idx >= 0 && idx < tokens.length ? tokens[idx] : full;
  });
}

// ============================================================================
// CHAMADA AO GEMINI COM CASCATA GRATUITA ANTI-429 E PARSER RESILIENTE
// ============================================================================

async function callGeminiWithCascade({
  systemInstruction,
  promptText,
  signal,
  forceTier = 'fast',
  extraExcluded = []
}) {
  const cfg = getGeminiConfig();
  const excluded = Array.isArray(extraExcluded) ? extraExcluded.slice() : [];
  let lastErr = null;

  for (let attempt = 0; attempt < 3; attempt++) {
    const route = resolveGeminiRoute({
      userText: promptText.slice(0, 120),
      forceTier,
      excludedModels: excluded
    });
    if (!route || !route.modelId) break;

    const thinking = route.modelId === 'gemini-3.5-flash-lite' ? 'MINIMAL' : 'LOW';

    try {
      const res = await callGeminiGenerateContent({
        modelId: route.modelId,
        systemInstruction,
        contents: [{ role: 'user', parts: [{ text: promptText }] }],
        thinkingLevel: thinking,
        maxOutputTokens: 8192,
        signal
      });
      return res;
    } catch (err) {
      lastErr = err;
      if (err && err.code === 'ABORTED') throw err;
      if (err && err.status === 429 && cfg.fallbackCascade) {
        excluded.push(route.modelId);
        continue;
      }
      throw err;
    }
  }

  throw lastErr || new Error('Não foi possível obter resposta do Gemini.');
}

function buildTranslationSystemPrompt(sourceLangId, customLang = '') {
  const srcDesc = sourceLangId === 'auto'
    ? 'qualquer idioma estrangeiro presente nos blocos (como inglês, espanhol, alemão, francês, latim, italiano)'
    : getSourceLanguageLabel(sourceLangId, customLang);

  return [
    'Você é um tradutor bíblico, teológico e acadêmico profissional para Português do Brasil (pt-BR).',
    `Traduza TODOS os textos em ${srcDesc} para Português do Brasil natural, claro e fiel.`,
    '',
    'REGRAS OBRIGATÓRIAS:',
    '1. Traduza SEMPRE para Português do Brasil (pt-BR). Não deixe frases em inglês, espanhol, alemão, francês ou outro idioma moderno sem traduzir.',
    '2. Preserve EXATAMENTE todos os marcadores protegidos [[T0]], [[T1]], [[T2]] etc., sem traduzir nem apagar nenhum deles.',
    '3. NUNCA traduza palavras, raízes ou citações em grego, hebraico, aramaico, siríaco, acadiano, ugarítico nem transliterações técnicas de textos teológicos (ex.: hesed, ruach, bereshit, logos, agape, charis, kyrios, hapax legomenon, qal, niphal, hiphil, Sitz im Leben, sola scriptura, ex nihilo). Mantenha esses termos exatamente como aparecem no original.',
    '4. NUNCA altere códigos Strong (H1234, G5678), códigos morfológicos (N-GSF, V-AAI-3S) nem referências bíblicas (ex.: Gen_5:1-32, Mat_1:1, Rom_1:3).',
    '5. Mantenha o mesmo número de blocos e devolva CADA bloco EXATAMENTE no formato:',
    '<seg id="0">Texto traduzido do bloco 0</seg>',
    '<seg id="1">Texto traduzido do bloco 1</seg>',
    '6. Não escreva introduções, explicações nem blocos de código markdown (```).'
  ].join('\n');
}

function stripOuterCodeFences(str) {
  return String(str || '')
    .trim()
    .replace(/^```(?:xml|html|json|text|markdown)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
}

function parseBatchResponse(rawText, expectedIndices) {
  const cleaned = stripOuterCodeFences(rawText);
  const expectedSet = new Set(expectedIndices);
  const map = new Map();

  const tryExtract = (regex) => {
    map.clear();
    let m;
    while ((m = regex.exec(cleaned)) !== null) {
      const idx = Number(m[1]);
      if (Number.isFinite(idx) && expectedSet.has(idx)) {
        const val = String(m[2] || '').replace(/<\/seg>\s*$/i, '').trim();
        if (val) map.set(idx, val);
      }
    }
    return map.size;
  };

  // Camada 1A: <seg id="N">...</seg> (fechado corretamente)
  if (tryExtract(/<seg\b[^>]*\bid\s*=\s*["']?(\d+)["']?[^>]*>([\s\S]*?)<\/seg>/gi) >= expectedIndices.length) {
    return expectedIndices.map((idx) => (map.has(idx) ? map.get(idx) : null));
  }
  const bestSegClosed = new Map(map);

  // Camada 1B: <seg id="N">... (mesmo se alguma tag </seg> tiver sido omitida)
  tryExtract(/<seg\b[^>]*\bid\s*=\s*["']?(\d+)["']?[^>]*>([\s\S]*?)(?=<seg\b[^>]*\bid\s*=|$)/gi);
  if (map.size > bestSegClosed.size) {
    for (const [k, v] of map.entries()) bestSegClosed.set(k, v);
  }
  if (bestSegClosed.size > 0) {
    return expectedIndices.map((idx) => (bestSegClosed.has(idx) ? bestSegClosed.get(idx) : null));
  }

  // Camada 2: <<<N>>>...<<</N>>> ou <<<N>>> sem fechamento
  if (tryExtract(/<<<\s*(\d+)\s*>>>\s*([\s\S]*?)\s*<<<\s*\/\s*\1\s*>>>/g) > 0) {
    return expectedIndices.map((idx) => (map.has(idx) ? map.get(idx) : null));
  }
  if (tryExtract(/<<<\s*(\d+)\s*>>>\s*([\s\S]*?)(?=<<<\s*\d+\s*>>>|$)/g) > 0) {
    return expectedIndices.map((idx) => (map.has(idx) ? map.get(idx) : null));
  }

  // Camada 3: JSON ({ "0": "..." } ou ["..."])
  if (cleaned.startsWith('{') || cleaned.startsWith('[')) {
    try {
      const parsedJson = JSON.parse(cleaned);
      if (Array.isArray(parsedJson) && parsedJson.length === expectedIndices.length) {
        return parsedJson.map((item) => {
          if (typeof item === 'string') return item.trim() || null;
          if (item && typeof item === 'object') {
            const val = item.text || item.translation || item.value || '';
            return String(val).trim() || null;
          }
          return null;
        });
      }
      if (parsedJson && typeof parsedJson === 'object') {
        const fromObj = expectedIndices.map((idx) => {
          const val = parsedJson[String(idx)];
          return typeof val === 'string' && val.trim() ? val.trim() : null;
        });
        if (fromObj.some(Boolean)) return fromObj;
      }
    } catch (err) {
      // Segue para próxima camada
    }
  }

  // Camada 4: Bloco único devolvido diretamente em texto corrido
  if (expectedIndices.length === 1 && cleaned.length > 0) {
    const plain = cleaned.replace(/^<\/?seg[^>]*>/gi, '').replace(/<\/seg>$/gi, '').trim();
    if (plain) return [plain];
  }

  // Camada 5: Linhas numeradas [0] texto ou 0: texto
  if (tryExtract(/(?:^|\n)\s*\[?(\d+)\]?\s*[:.)-]\s*([\s\S]*?)(?=\n\s*\[?\d+\]?\s*[:.)-]|$)/g) >= Math.ceil(expectedIndices.length * 0.6)) {
    return expectedIndices.map((idx) => (map.has(idx) ? map.get(idx) : null));
  }

  return expectedIndices.map(() => null);
}

function splitIntoBatches(items, maxChars = 2600, maxItems = 16) {
  const batches = [];
  let cur = [];
  let curLen = 0;

  for (let i = 0; i < items.length; i++) {
    const itemLen = items[i].protectedText.length + 28;
    if (cur.length >= maxItems || (cur.length > 0 && curLen + itemLen > maxChars)) {
      batches.push(cur);
      cur = [];
      curLen = 0;
    }
    cur.push({ idx: i, ...items[i] });
    curLen += itemLen;
  }
  if (cur.length) batches.push(cur);
  return batches;
}


// ============================================================================
// SESSÃO VIVA: reaplica a tradução quando a tela redesenha (ex.: expandir
// categoria nos Tópicos de Nave recria o DOM em inglês via innerHTML).
// A tradução é guardada por texto original (byCore), não só nos nós antigos.
// ============================================================================

function buildByCore(entries) {
  const map = new Map();
  for (const e of entries || []) {
    if (e && typeof e.core === 'string' && typeof e.translatedCore === 'string') {
      map.set(e.core, e.translatedCore);
    }
  }
  return map;
}

function stopSessionObserver(sess) {
  if (!sess) return;
  if (sess.domObserver) { try { sess.domObserver.disconnect(); } catch (err) { /* noop */ } sess.domObserver = null; }
  if (sess.reapplyTimer) { clearTimeout(sess.reapplyTimer); sess.reapplyTimer = null; }
}

// Reextrai os nós atuais da tela e aplica o modo vigente pelo mapa byCore.
// Devolve os textos novos ainda sem tradução (só relevantes no modo traduzido).
function reapplySessionToCurrentDom(sess) {
  if (!sess || !sess.rootEl || !sess.rootEl.isConnected) return [];
  if (!sess.byCore) sess.byCore = buildByCore(sess.entries);
  const nodes = extractTranslatableNodes(sess.rootEl);
  const unknown = [];
  const seenUnknown = new Set();
  const freshEntries = [];
  for (const n of nodes) {
    if (sess.byCore.has(n.core)) {
      const translatedCore = sess.byCore.get(n.core);
      freshEntries.push({ ...n, translatedCore });
      const wanted = sess.mode === 'translated'
        ? `${n.lead}${translatedCore}${n.trail}`
        : n.raw;
      if (n.node.nodeValue !== wanted) n.node.nodeValue = wanted;
    } else if (sess.mode === 'translated' && !seenUnknown.has(n.core)) {
      // Nó já exibindo a tradução, ou texto de interface já em pt-BR
      // (ex.: "Mostrar mais referências"), não é trecho novo a traduzir.
      if (!sess.translatedValues) sess.translatedValues = new Set(sess.byCore.values());
      const looksPtBr = /[ãõçáéíóúâêôà]/i.test(n.core)
        || /^(mostrar|expandir|recolher|voltar|favorit|referências|tópicos|nenhum)/i.test(n.core);
      if (!sess.translatedValues.has(n.core) && !looksPtBr) {
        seenUnknown.add(n.core);
        unknown.push(n.core);
      }
    }
  }
  if (freshEntries.length) sess.entries = freshEntries;
  return unknown;
}

async function translateUnknownCores(sess, cores) {
  const pending = (cores || []).filter((c) => c && !sess.byCore.has(c) && !(sess.failedCores && sess.failedCores.has(c)));
  if (!pending.length || sess.translatingUnknown) return;
  sess.translatingUnknown = true;
  try {
    const unique = pending.map((core) => {
      const prot = protectAncientTerms(core);
      return { core, protectedText: prot.protectedText, tokens: prot.tokens };
    });
    const { translated, modelId } = await translateCoreList(unique, {
      sourceLang: sess.sourceLang || 'auto',
      customLang: sess.customLang || '',
      signal: null,
      onProgress: null
    });
    if (modelId) sess.modelId = modelId;
    if (!sess.failedCores) sess.failedCores = new Set();
    unique.forEach((item, i) => {
      const t = translated[i];
      if (t && t !== item.core) sess.byCore.set(item.core, t);
      else { sess.byCore.set(item.core, item.core); sess.failedCores.add(item.core); }
    });
    // Trecho que falhou fica no original só nele; o resto segue traduzido.
    sess.translatedValues = null;
    if (activeSession === sess) reapplySessionToCurrentDom(sess);
  } catch (err) {
    // Sem derrubar a sessão: os trechos novos ficam no original desta vez.
    if (!sess.failedCores) sess.failedCores = new Set();
    pending.forEach((c) => sess.failedCores.add(c));
    appLogger.warn('AI_TRANSLATE', 'Trechos novos da tela não traduzidos; mantido o original neles.', String(err && err.message || err));
  } finally {
    sess.translatingUnknown = false;
  }
}

function startSessionObserver(sess) {
  stopSessionObserver(sess);
  if (typeof MutationObserver === 'undefined' || !sess.rootEl) return;
  sess.domObserver = new MutationObserver(() => {
    if (activeSession !== sess) { stopSessionObserver(sess); return; }
    if (sess.reapplyTimer) clearTimeout(sess.reapplyTimer);
    sess.reapplyTimer = setTimeout(() => {
      sess.reapplyTimer = null;
      if (activeSession !== sess) return;
      const unknown = reapplySessionToCurrentDom(sess);
      if (sess.mode === 'translated' && unknown.length) {
        translateUnknownCores(sess, unknown);
      }
    }, 120);
  });
  // childList: redesenho troca os nós; mudar nodeValue não dispara isto.
  sess.domObserver.observe(sess.rootEl, { childList: true, subtree: true });
}

// ============================================================================
// CONTROLE DE SESSÃO ATIVA (APLICAR, ALTERNAR ORIGINAL/TRADUZIDO, SALVAR)
// ============================================================================

export function setTranslationViewMode(mode) {
  const sess = getActiveTranslationSession();
  if (!sess) return false;
  sess.mode = mode === 'original' ? 'original' : 'translated';
  const unknown = reapplySessionToCurrentDom(sess);
  if (sess.mode === 'translated' && unknown.length) {
    translateUnknownCores(sess, unknown);
  }
  notifySessionListeners();
  return true;
}

export function clearActiveTranslationFromDom() {
  const sess = getActiveTranslationSession();
  if (sess) {
    stopSessionObserver(sess);
    sess.mode = 'original';
    reapplySessionToCurrentDom(sess);
  }
  activeSession = null;
  notifySessionListeners();
}

export async function saveActiveTranslation() {
  const sess = getActiveTranslationSession();
  if (!sess) return false;
  const record = {
    key: sess.key,
    title: sess.title,
    screenId: sess.screenId,
    subId: sess.subId || '',
    screenLabel: sess.screenLabel,
    modulePath: sess.modulePath || '',
    book: Number(sess.book) || 0,
    chapter: Number(sess.chapter) || 0,
    verse: Number(sess.verse) || 0,
    entryWord: sess.entryWord || '',
    sourceLang: sess.sourceLang,
    sourceLangLabel: sess.sourceLangLabel,
    targetLang: 'pt-BR',
    modelId: sess.modelId || '',
    segments: sess.byCore && sess.byCore.size
      ? Array.from(sess.byCore.entries()).map(([o, t]) => ({ o, t }))
      : sess.entries.map((e) => ({ o: e.core, t: e.translatedCore }))
  };
  const ok = await saveTranslationRecord(record);
  if (ok) {
    sess.isSaved = true;
    notifySessionListeners();
  }
  return ok;
}

export async function removeSavedActiveTranslation() {
  const sess = getActiveTranslationSession();
  if (!sess) return false;
  const ok = await deleteSavedTranslation(sess.key);
  if (ok) {
    sess.isSaved = false;
    notifySessionListeners();
  }
  return ok;
}

export async function findSavedTranslationForCurrentScreen(workspaceHint = '') {
  await ensureSavedTranslationsIndexLoaded();
  const ctx = detectActiveScreenContext(workspaceHint);
  if (!ctx || !ctx.rootEl) return { ctx, saved: null, nodes: [], key: '' };

  const existingSess = getActiveTranslationSession();
  if (existingSess && existingSess.rootEl === ctx.rootEl) {
    const saved = await getSavedTranslation(existingSess.key);
    return { ctx, saved, nodes: existingSess.entries, key: existingSess.key };
  }

  const nodes = extractTranslatableNodes(ctx.rootEl);
  if (!nodes.length) return { ctx, saved: null, nodes: [], key: '' };

  const key = computeScreenContentKey(ctx, nodes);
  if (!isSavedTranslationKeyCached(key)) {
    return { ctx, saved: null, nodes, key };
  }
  const saved = await getSavedTranslation(key);
  return { ctx, saved, nodes, key };
}

export async function applySavedTranslationToCurrentScreen(workspaceHint = '') {
  const { ctx, saved, nodes, key } = await findSavedTranslationForCurrentScreen(workspaceHint);
  if (!saved || !ctx || !ctx.rootEl) return null;

  const existingSess = getActiveTranslationSession();
  if (existingSess && existingSess.rootEl === ctx.rootEl && existingSess.key === key) {
    existingSess.isSaved = true;
    setTranslationViewMode('translated');
    return existingSess;
  }

  const byOrig = new Map();
  for (const seg of (saved.segments || [])) {
    if (seg && typeof seg.o === 'string' && typeof seg.t === 'string') {
      byOrig.set(seg.o, seg.t);
    }
  }

  const entries = nodes.map((n, idx) => {
    const direct = saved.segments && saved.segments[idx] && saved.segments[idx].o === n.core
      ? saved.segments[idx].t
      : byOrig.get(n.core);
    return {
      ...n,
      translatedCore: typeof direct === 'string' && direct.length ? direct : n.core
    };
  });

  if (activeSession && activeSession !== existingSess) stopSessionObserver(activeSession);
  activeSession = {
    key,
    title: saved.title || ctx.title,
    screenId: ctx.screenId,
    subId: ctx.subId || '',
    screenLabel: ctx.screenLabel,
    modulePath: ctx.modulePath || saved.modulePath || '',
    book: ctx.book || saved.book || 0,
    chapter: ctx.chapter || saved.chapter || 0,
    verse: ctx.verse || saved.verse || 0,
    entryWord: ctx.entryWord || saved.entryWord || '',
    sourceLang: saved.sourceLang || 'auto',
    sourceLangLabel: saved.sourceLangLabel || 'Detectar automaticamente',
    modelId: saved.modelId || '',
    rootEl: ctx.rootEl,
    mode: 'original',
    isSaved: true,
    entries,
    byCore: byOrig,
    customLang: saved.customLang || ''
  };

  startSessionObserver(activeSession);
  setTranslationViewMode('translated');
  return activeSession;
}

// Traduz uma lista de textos únicos (núcleo reaproveitado pela tela inteira
// e pelos trechos novos que surgem ao expandir/redesenhar).
async function translateCoreList(items, { sourceLang = 'auto', customLang = '', signal = null, onProgress = null } = {}) {
  const batches = splitIntoBatches(items);
  const translatedByUniqueIdx = new Array(items.length);
  const sysPrompt = buildTranslationSystemPrompt(sourceLang, customLang);
  let usedModel = '';
  let totalParsed = 0;

  for (let bIdx = 0; bIdx < batches.length; bIdx++) {
    const batch = batches[bIdx];
    if (typeof onProgress === 'function') {
      onProgress({
        step: bIdx + 1,
        total: batches.length,
        message: batches.length > 1
          ? `Traduzindo bloco ${bIdx + 1} de ${batches.length} para Português do Brasil...`
          : 'Traduzindo conteúdo para Português do Brasil...'
      });
    }

    // 1. Tenta primeiro Google Cloud Translation (500.000 car./mês grátis, 0 requisições do Gemini!)
    if (sourceLang !== 'pt-old') {
      const ctRes = await translateTextsWithCloudTranslation(
        batch.map((item) => item.protectedText),
        { targetLang: 'pt', sourceLang, signal }
      );
      if (ctRes && ctRes.ok && Array.isArray(ctRes.translations) && ctRes.translations.length === batch.length) {
        usedModel = 'google-cloud-translation';
        for (let i = 0; i < batch.length; i++) {
          const t = String(ctRes.translations[i] || '').trim();
          if (t) {
            translatedByUniqueIdx[batch[i].idx] = restoreAncientTerms(t, batch[i].tokens);
            totalParsed++;
          } else {
            translatedByUniqueIdx[batch[i].idx] = batch[i].core;
          }
        }
        continue;
      }
      if (!hasGeminiApiKey()) {
        throw new Error((ctRes && ctRes.reason) || 'Google Cloud Translation indisponível e nenhuma chave Gemini configurada.');
      }
    }

    const promptText =
      'Traduza todos os blocos abaixo para Português do Brasil (pt-BR), devolvendo cada bloco no formato <seg id="N">...</seg>:\n\n' +
      batch.map((item) => `<seg id="${item.idx}">${item.protectedText}</seg>`).join('\n');

    const expected = batch.map((item) => item.idx);
    let res = await callGeminiWithCascade({
      systemInstruction: sysPrompt,
      promptText,
      signal,
      forceTier: 'fast'
    });

    if (res && res.modelId) usedModel = res.modelId;
    let parsed = parseBatchResponse(res && res.text, expected);
    let hitCount = parsed.filter(Boolean).length;

    // Se o modelo rápido falhar no formato das tags ou devolver menos de 60% dos blocos, tenta novamente no modelo equilibrado
    if (hitCount < Math.ceil(batch.length * 0.6)) {
      appLogger.warn(
        'AI_TRANSLATE',
        `Lote ${bIdx + 1}/${batches.length} retornou formato inesperado (${hitCount}/${batch.length}) em ${usedModel}; tentando modelo alternativo.`,
        String(res && res.text || '').slice(0, 400)
      );
      if (typeof onProgress === 'function') {
        onProgress({
          step: bIdx + 1,
          total: batches.length,
          message: `Refinando tradução do bloco ${bIdx + 1} de ${batches.length}...`
        });
      }
      const retryRes = await callGeminiWithCascade({
        systemInstruction: sysPrompt,
        promptText,
        signal,
        forceTier: 'balanced',
        extraExcluded: usedModel ? [usedModel] : []
      });
      if (retryRes && retryRes.modelId) usedModel = retryRes.modelId;
      const retryParsed = parseBatchResponse(retryRes && retryRes.text, expected);
      const retryHits = retryParsed.filter(Boolean).length;
      if (retryHits >= hitCount) {
        parsed = retryParsed;
        hitCount = retryHits;
      }
    }

    totalParsed += hitCount;

    for (let j = 0; j < batch.length; j++) {
      const item = batch[j];
      const rawTrans = parsed[j];
      translatedByUniqueIdx[item.idx] = rawTrans
        ? restoreAncientTerms(rawTrans, item.tokens)
        : item.core;
    }
  }


  // Trecho que faltou ou voltou igual ao original (tradução parcial) ganha
  // uma nova tentativa em lote menor; se falhar de novo, fica o original só
  // naquele trecho, sem derrubar os demais.
  const missingIdx = [];
  for (let i = 0; i < items.length; i++) {
    const t = translatedByUniqueIdx[i];
    if (!t || (t === items[i].core && /\s/.test(items[i].core))) missingIdx.push(i);
  }
  if (missingIdx.length) {
    const retryItems = missingIdx.map((i) => items[i]);
    const retryBatches = splitIntoBatches(retryItems, 1200, 6);
    for (const batch of retryBatches) {
      try {
        let got = null;
        if (sourceLang !== 'pt-old') {
          const ctRes = await translateTextsWithCloudTranslation(
            batch.map((item) => item.protectedText),
            { targetLang: 'pt', sourceLang, signal }
          );
          if (ctRes && ctRes.ok && Array.isArray(ctRes.translations) && ctRes.translations.length === batch.length) {
            got = ctRes.translations.map((t) => String(t || '').trim());
            usedModel = usedModel || 'google-cloud-translation';
          }
        }
        if ((!got || got.some((t, i) => !t || t === batch[i].core)) && hasGeminiApiKey()) {
          const promptText =
            'Traduza todos os blocos abaixo para Português do Brasil (pt-BR), devolvendo cada bloco no formato <seg id="N">...</seg>:\n\n' +
            batch.map((item, i) => `<seg id="${i}">${item.protectedText}</seg>`).join('\n');
          const res = await callGeminiWithCascade({
            systemInstruction: sysPrompt, promptText, signal, forceTier: 'balanced'
          });
          if (res && res.modelId) usedModel = res.modelId;
          const parsed = parseBatchResponse(res && res.text, batch.map((_, i) => i));
          got = batch.map((item, i) => (parsed[i] ? String(parsed[i]).trim() : (got && got[i]) || ''));
        }
        if (got) {
          batch.forEach((item, i) => {
            const t = got[i];
            if (t && t !== item.core) {
              translatedByUniqueIdx[items.indexOf(item)] = restoreAncientTerms(t, item.tokens);
              totalParsed++;
            }
          });
        }
      } catch (err) {
        appLogger.warn('AI_TRANSLATE', 'Nova tentativa de trecho falhou; mantido o original nele.', String(err && err.message || err));
      }
    }
  }

  return { translated: translatedByUniqueIdx, modelId: usedModel, totalParsed };
}

export async function translateCurrentScreen({
  sourceLang = 'auto',
  customLang = '',
  workspaceHint = '',
  forceRetranslate = false,
  signal = null,
  onProgress = null
} = {}) {
  const canCloudTranslate = checkGoogleCloudServiceQuota('translation', 50).allowed;
  if (!canCloudTranslate && !hasGeminiApiKey()) {
    throw new Error('Configure sua Conta de Serviço em Configurações → Google Cloud (500 mil car./mês grátis) ou uma chave Gemini em Configurações → Assistente IA antes de traduzir.');
  }

  await ensureSavedTranslationsIndexLoaded();
  const ctx = detectActiveScreenContext(workspaceHint);
  if (!ctx || !ctx.rootEl) {
    throw new Error('Não foi encontrado conteúdo legível nesta tela para traduzir.');
  }

  const prevSess = getActiveTranslationSession();
  if (prevSess && prevSess.rootEl === ctx.rootEl) {
    setTranslationViewMode('original');
  }

  const nodes = extractTranslatableNodes(ctx.rootEl);
  if (!nodes.length) {
    throw new Error('Nenhum trecho textual traduzível foi encontrado nesta tela.');
  }

  const key = computeScreenContentKey(ctx, nodes);
  if (!forceRetranslate) {
    const saved = await getSavedTranslation(key);
    if (saved && Array.isArray(saved.segments) && saved.segments.length) {
      return applySavedTranslationToCurrentScreen(workspaceHint);
    }
  }

  const uniqueCores = [];
  const coreToUniqueIdx = new Map();
  for (const n of nodes) {
    if (!coreToUniqueIdx.has(n.core)) {
      coreToUniqueIdx.set(n.core, uniqueCores.length);
      const prot = protectAncientTerms(n.core);
      uniqueCores.push({
        core: n.core,
        protectedText: prot.protectedText,
        tokens: prot.tokens
      });
    }
  }

  const { translated: translatedByUniqueIdx, modelId: usedModel, totalParsed } =
    await translateCoreList(uniqueCores, { sourceLang, customLang, signal, onProgress });

  if (totalParsed === 0) {
    throw new Error('A IA respondeu fora do formato esperado e não foi possível aplicar a tradução. Verifique o log em Configurações → Sistema ou troque o motor da IA.');
  }

  const entries = nodes.map((n) => {
    const uIdx = coreToUniqueIdx.get(n.core);
    const trCore = translatedByUniqueIdx[uIdx];
    return {
      ...n,
      translatedCore: typeof trCore === 'string' && trCore.length ? trCore : n.core
    };
  });

  const existingSaved = await getSavedTranslation(key);

  if (activeSession) stopSessionObserver(activeSession);
  activeSession = {
    key,
    title: ctx.title,
    screenId: ctx.screenId,
    subId: ctx.subId || '',
    screenLabel: ctx.screenLabel,
    modulePath: ctx.modulePath || '',
    book: ctx.book || 0,
    chapter: ctx.chapter || 0,
    verse: ctx.verse || 0,
    entryWord: ctx.entryWord || '',
    sourceLang,
    sourceLangLabel: getSourceLanguageLabel(sourceLang, customLang),
    modelId: usedModel,
    rootEl: ctx.rootEl,
    mode: 'original',
    isSaved: Boolean(existingSaved),
    entries,
    byCore: buildByCore(entries),
    customLang
  };

  startSessionObserver(activeSession);
  setTranslationViewMode('translated');
  return activeSession;
}

// FIM gemini-screen-translator.js

/**
 * Cache permanente em português (PT-BR) + preferências independentes de idioma por categoria
 * para os dados linguísticos off-line (`macula_bible.db`, `centerblc_lxx.db`, `stepbible_data.db`
 * e demais bancos dos Grupos A, B e C):
 * - Bucket `speaker`: falantes e descrições de `speaker_quotations` (AT + NT)
 * - Bucket `gloss`: glosas interlineares e folhas da Árvore Sintática (`gloss_en -> gloss_pt`)
 * - Bucket `note`: notas explicativas, categorias de `nt_conditionals` e notas curtas de variantes
 * - Bucket `longtext`: verbetes extensos sob demanda (léxicos TBESH/TBESG, fichas TIPNR, notas longas)
 *
 * Modos de exibição independentes por bucket (`pt` | `both` | `orig`):
 * - `pt`: exibe somente a tradução em PT-BR (com fallback para o original se ainda não traduzido).
 * - `both`: exibe tradução em PT-BR + texto original em inglês.
 * - `orig`: volta ao texto original em inglês sem apagar o cache traduzido.
 */

const IDB_NAME = 'estudo_biblico_macula_pt_v1';
const IDB_VERSION = 1;
const IDB_STORE = 'entries';
const FALLBACK_LS_KEY = 'estudo_biblico_macula_pt_fallback_v1';
const DISPLAY_MODES_LS_KEY = 'estudo_biblico_macula_pt_display_v1';

const VALID_BUCKETS = Object.freeze(['speaker', 'gloss', 'note', 'longtext']);
export const VALID_DISPLAY_MODES = Object.freeze(['pt', 'both', 'orig']);

const ramStore = {
  speaker: new Map(),  // normKey -> { src, pt }
  gloss: new Map(),
  note: new Map(),
  longtext: new Map()
};

const displayModes = {
  speaker: 'pt',
  gloss: 'pt',
  note: 'pt',
  longtext: 'pt'
};

let dbPromise = null;
let initPromise = null;
let cacheLoaded = false;

function sanitizeDisplayMode(rawMode) {
  const m = String(rawMode || '').trim().toLowerCase();
  return VALID_DISPLAY_MODES.includes(m) ? m : 'pt';
}

function loadDisplayModesSync() {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    const raw = window.localStorage.getItem(DISPLAY_MODES_LS_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return;
    for (const b of VALID_BUCKETS) {
      if (parsed[b]) {
        displayModes[b] = sanitizeDisplayMode(parsed[b]);
      }
    }
    if (!parsed.longtext && parsed.note) {
      displayModes.longtext = sanitizeDisplayMode(parsed.note);
    }
  } catch (err) {
    // mantém padrão 'pt' se localStorage estiver indisponível
  }
}

function persistDisplayModesSync() {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(DISPLAY_MODES_LS_KEY, JSON.stringify(displayModes));
  } catch (err) {
    // ignora falha de escrita no localStorage
  }
}

// Carrega as preferências de exibição imediatamente ao importar o módulo (0 ms)
loadDisplayModesSync();

/**
 * Retorna o modo de exibição ativo para um dos tipos (`speaker` | `gloss` | `note` | `longtext`):
 * `'pt'` | `'both'` | `'orig'`.
 */
export function getMaculaPtDisplayMode(bucket) {
  if (!VALID_BUCKETS.includes(bucket)) return 'pt';
  return displayModes[bucket] || 'pt';
}

/**
 * Retorna cópia do estado atual dos modos de exibição independentes.
 */
export function getAllMaculaPtDisplayModes() {
  return {
    speaker: displayModes.speaker || 'pt',
    gloss: displayModes.gloss || 'pt',
    note: displayModes.note || 'pt',
    longtext: displayModes.longtext || 'pt'
  };
}

/**
 * Altera o modo de exibição de uma categoria específica sem apagar nenhuma tradução salva no IndexedDB.
 */
export function setMaculaPtDisplayMode(bucket, mode) {
  if (!VALID_BUCKETS.includes(bucket)) return 'pt';
  const next = sanitizeDisplayMode(mode);
  displayModes[bucket] = next;
  if (bucket === 'note') {
    displayModes.longtext = next;
  }
  persistDisplayModesSync();
  return next;
}

/**
 * Define o modo de exibição de todas as categorias de uma vez
 * (aceita uma string `'pt' | 'both' | 'orig'` ou objeto `{ speaker, gloss, note, longtext }`).
 */
export function setAllMaculaPtDisplayModes(modeOrMap) {
  if (typeof modeOrMap === 'string') {
    const next = sanitizeDisplayMode(modeOrMap);
    for (const b of VALID_BUCKETS) displayModes[b] = next;
  } else if (modeOrMap && typeof modeOrMap === 'object') {
    for (const b of VALID_BUCKETS) {
      if (modeOrMap[b]) displayModes[b] = sanitizeDisplayMode(modeOrMap[b]);
    }
    if (!modeOrMap.longtext && modeOrMap.note) {
      displayModes.longtext = sanitizeDisplayMode(modeOrMap.note);
    }
  }
  persistDisplayModesSync();
  return getAllMaculaPtDisplayModes();
}

export function normalizeMaculaPtKey(bucket, rawText) {
  const clean = String(rawText || '').replace(/\s+/g, ' ').trim();
  if (!clean) return '';
  return clean.toLowerCase();
}

function makeCompositeId(bucket, normKey) {
  return `${bucket}::${normKey}`;
}

function openIdb() {
  if (dbPromise) return dbPromise;
  if (typeof window === 'undefined' || !window.indexedDB) {
    return Promise.resolve(null);
  }

  dbPromise = new Promise((resolve) => {
    try {
      const req = window.indexedDB.open(IDB_NAME, IDB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE, { keyPath: 'k' });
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

function loadFromLocalStorageFallback() {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    const raw = window.localStorage.getItem(FALLBACK_LS_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return;
    for (const bucket of VALID_BUCKETS) {
      const group = parsed[bucket];
      if (!group || typeof group !== 'object') continue;
      for (const [src, pt] of Object.entries(group)) {
        const nk = normalizeMaculaPtKey(bucket, src);
        const cleanPt = bucket === 'longtext'
          ? String(pt || '').replace(/\r/g, '').trim()
          : String(pt || '').trim();
        if (nk && cleanPt) {
          ramStore[bucket].set(nk, { src: String(src).trim(), pt: cleanPt });
        }
      }
    }
  } catch (err) {
    // ignora erro de leitura no fallback
  }
}

function persistToLocalStorageFallback() {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    const dump = { speaker: {}, gloss: {}, note: {}, longtext: {} };
    for (const bucket of VALID_BUCKETS) {
      let count = 0;
      const limit = bucket === 'longtext' ? 200 : 1500;
      for (const rec of ramStore[bucket].values()) {
        if (count >= limit) break;
        dump[bucket][rec.src] = rec.pt;
        count++;
      }
    }
    window.localStorage.setItem(FALLBACK_LS_KEY, JSON.stringify(dump));
  } catch (err) {
    // ignora estouro de quota no fallback
  }
}

/**
 * Carrega todas as traduções salvas no IndexedDB para a memória RAM (idempotente).
 */
export async function initMaculaPtCache() {
  if (cacheLoaded) return true;
  if (initPromise) return initPromise;

  initPromise = (async () => {
    loadDisplayModesSync();
    const db = await openIdb();
    if (!db) {
      loadFromLocalStorageFallback();
      cacheLoaded = true;
      return true;
    }

    await new Promise((resolve) => {
      try {
        const tx = db.transaction(IDB_STORE, 'readonly');
        const store = tx.objectStore(IDB_STORE);
        const req = store.getAll();
        req.onsuccess = () => {
          const rows = Array.isArray(req.result) ? req.result : [];
          for (const r of rows) {
            if (!r || !VALID_BUCKETS.includes(r.b) || !r.nk || !r.pt) continue;
            ramStore[r.b].set(String(r.nk), {
              src: String(r.src || r.nk),
              pt: String(r.pt)
            });
          }
          resolve();
        };
        req.onerror = () => resolve();
      } catch (err) {
        resolve();
      }
    });

    cacheLoaded = true;
    return true;
  })();

  return initPromise;
}

export function isMaculaPtCacheLoaded() {
  return cacheLoaded;
}

/**
 * Leitura síncrona (0 ms) da tradução em português armazenada em cache.
 */
export function getCachedMaculaPt(bucket, rawText) {
  if (!VALID_BUCKETS.includes(bucket)) return '';
  const nk = normalizeMaculaPtKey(bucket, rawText);
  if (!nk) return '';
  const rec = ramStore[bucket].get(nk);
  return rec && rec.pt ? rec.pt : '';
}

export function hasCachedMaculaPt(bucket, rawText) {
  return Boolean(getCachedMaculaPt(bucket, rawText));
}

function cleanEntryValue(bucket, rawVal) {
  if (bucket === 'longtext') {
    return String(rawVal || '').replace(/\r/g, '').trim();
  }
  return String(rawVal || '').replace(/\s+/g, ' ').trim();
}

/**
 * Salva um lote de traduções em RAM imediatamente e persiste em transação única no IndexedDB.
 * Aceita `Array<{ src, pt }>` ou objeto `{ [src]: pt }`.
 */
export async function saveMaculaPtEntries(bucket, entries) {
  if (!VALID_BUCKETS.includes(bucket) || !entries) return 0;
  await initMaculaPtCache();

  const normalizedList = [];
  if (Array.isArray(entries)) {
    for (const item of entries) {
      if (!item || typeof item !== 'object') continue;
      const src = cleanEntryValue(bucket, item.src);
      const pt = cleanEntryValue(bucket, item.pt);
      const nk = normalizeMaculaPtKey(bucket, src);
      if (nk && pt) {
        normalizedList.push({ k: makeCompositeId(bucket, nk), b: bucket, nk, src, pt });
      }
    }
  } else if (typeof entries === 'object') {
    for (const [rawSrc, rawPt] of Object.entries(entries)) {
      const src = cleanEntryValue(bucket, rawSrc);
      const pt = cleanEntryValue(bucket, rawPt);
      const nk = normalizeMaculaPtKey(bucket, src);
      if (nk && pt) {
        normalizedList.push({ k: makeCompositeId(bucket, nk), b: bucket, nk, src, pt });
      }
    }
  }

  if (!normalizedList.length) return 0;

  for (const row of normalizedList) {
    ramStore[bucket].set(row.nk, { src: row.src, pt: row.pt });
  }

  const db = await openIdb();
  if (!db) {
    persistToLocalStorageFallback();
    return normalizedList.length;
  }

  await new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      const store = tx.objectStore(IDB_STORE);
      for (const row of normalizedList) {
        store.put(row);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    } catch (err) {
      resolve();
    }
  });

  return normalizedList.length;
}

/**
 * Semeia traduções em RAM a partir do módulo externo
 * FontesOriginais_PT_ARC.ebapp (tradução pronta, padrão ARC).
 * Não persiste no IndexedDB: a fonte é o módulo no tablet, e o
 * módulo vence qualquer tradução antiga feita por IA em cache.
 */
export function seedMaculaPtEntriesRam(bucket, entries) {
  if (!VALID_BUCKETS.includes(bucket) || !entries || typeof entries !== 'object') return 0;
  let seeded = 0;
  for (const [rawSrc, rawPt] of Object.entries(entries)) {
    const src = cleanEntryValue(bucket, rawSrc);
    const pt = cleanEntryValue(bucket, rawPt);
    const nk = normalizeMaculaPtKey(bucket, src);
    if (nk && pt) {
      ramStore[bucket].set(nk, { src, pt });
      seeded += 1;
    }
  }
  return seeded;
}

export function getMaculaPtCacheStats() {
  const speakerCount = ramStore.speaker.size;
  const glossCount = ramStore.gloss.size;
  const noteCount = ramStore.note.size;
  const longtextCount = ramStore.longtext.size;
  return {
    loaded: cacheLoaded,
    speakerCount,
    glossCount,
    noteCount,
    longtextCount,
    totalCount: speakerCount + glossCount + noteCount + longtextCount
  };
}

/**
 * Serializa todo o dicionário traduzido e as preferências de exibição para backup em `.json`.
 */
export function exportMaculaPtCacheJson() {
  const out = {
    format: 'estudo_biblico_macula_pt_cache',
    version: 3,
    exportedAt: new Date().toISOString(),
    displayModes: getAllMaculaPtDisplayModes(),
    speakers: {},
    glosses: {},
    notes: {},
    longtexts: {}
  };

  for (const rec of ramStore.speaker.values()) {
    out.speakers[rec.src] = rec.pt;
  }
  for (const rec of ramStore.gloss.values()) {
    out.glosses[rec.src] = rec.pt;
  }
  for (const rec of ramStore.note.values()) {
    out.notes[rec.src] = rec.pt;
  }
  for (const rec of ramStore.longtext.values()) {
    out.longtexts[rec.src] = rec.pt;
  }

  return JSON.stringify(out, null, 2);
}

/**
 * Importa e mescla um backup `.json` previamente exportado (compatível com v1, v2 e v3).
 */
export async function importMaculaPtCacheJson(jsonText) {
  const parsed = typeof jsonText === 'string' ? JSON.parse(jsonText) : jsonText;
  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Arquivo JSON de traduções inválido.');
  }

  if (parsed.displayModes && typeof parsed.displayModes === 'object') {
    setAllMaculaPtDisplayModes(parsed.displayModes);
  }

  const speakersObj = parsed.speakers || parsed.speaker || {};
  const glossesObj = parsed.glosses || parsed.gloss || {};
  const notesObj = parsed.notes || parsed.note || {};
  const longtextsObj = parsed.longtexts || parsed.longtext || {};

  const [addedSpeakers, addedGlosses, addedNotes, addedLongtexts] = await Promise.all([
    saveMaculaPtEntries('speaker', speakersObj),
    saveMaculaPtEntries('gloss', glossesObj),
    saveMaculaPtEntries('note', notesObj),
    saveMaculaPtEntries('longtext', longtextsObj)
  ]);

  return {
    addedSpeakers,
    addedGlosses,
    addedNotes,
    addedLongtexts,
    totalImported: addedSpeakers + addedGlosses + addedNotes + addedLongtexts
  };
}

/**
 * Limpa todo o cache (ou um bucket específico: `'speaker' | 'gloss' | 'note' | 'longtext'`).
 */
export async function clearMaculaPtCache(bucket = '') {
  await initMaculaPtCache();
  const targets = VALID_BUCKETS.includes(bucket) ? [bucket] : VALID_BUCKETS;

  for (const b of targets) {
    ramStore[b].clear();
  }

  const db = await openIdb();
  if (!db) {
    persistToLocalStorageFallback();
    return;
  }

  await new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      const store = tx.objectStore(IDB_STORE);
      if (targets.length === VALID_BUCKETS.length) {
        store.clear();
      } else {
        const req = store.openCursor();
        req.onsuccess = (ev) => {
          const cursor = ev.target && ev.target.result;
          if (!cursor) return;
          if (cursor.value && targets.includes(cursor.value.b)) {
            cursor.delete();
          }
          cursor.continue();
        };
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch (err) {
      resolve();
    }
  });
}

// FIM macula-pt-cache.js

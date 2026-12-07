/**
 * Cache permanente em português (PT-BR) para dados dinâmicos do banco MACULA:
 * - Bucket `speaker`: falantes e descrições de `speaker_quotations` (AT + NT)
 * - Bucket `gloss`: glosas interlineares e folhas da Árvore Sintática (`gloss_en -> gloss_pt`)
 * - Bucket `note`: notas explicativas e categorias de `nt_conditionals` / `nt_non_conditionals`
 *
 * Arquitetura:
 * - Persistência durável em IndexedDB (`estudo_biblico_macula_pt_v1`) com fallback seguro.
 * - Espelho síncrono em RAM (`Map`) para leitura instantânea (0 ms) durante a renderização
 *   do Leitor Bíblico, Painel MACULA, Árvore Sintática e Estúdio Visual.
 * - Suporte a exportação e importação em arquivo JSON para backup definitivo do usuário.
 */

const IDB_NAME = 'estudo_biblico_macula_pt_v1';
const IDB_VERSION = 1;
const IDB_STORE = 'entries';
const FALLBACK_LS_KEY = 'estudo_biblico_macula_pt_fallback_v1';

const VALID_BUCKETS = Object.freeze(['speaker', 'gloss', 'note']);

const ramStore = {
  speaker: new Map(), // normKey -> { src, pt }
  gloss: new Map(),
  note: new Map()
};

let dbPromise = null;
let initPromise = null;
let cacheLoaded = false;

export function normalizeMaculaPtKey(bucket, rawText) {
  const b = VALID_BUCKETS.includes(bucket) ? bucket : 'gloss';
  const clean = String(rawText || '').replace(/\s+/g, ' ').trim();
  if (!clean) return '';
  if (b === 'note') {
    return clean.toLowerCase();
  }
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
      req.onsuccess = () => resolve(req.result);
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
        const cleanPt = String(pt || '').trim();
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
    const dump = { speaker: {}, gloss: {}, note: {} };
    for (const bucket of VALID_BUCKETS) {
      let count = 0;
      for (const rec of ramStore[bucket].values()) {
        if (count >= 1500) break;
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
 * Deve ser chamado uma vez no `bootstrap()` do app e antes de operações de tradução.
 */
export async function initMaculaPtCache() {
  if (cacheLoaded) return true;
  if (initPromise) return initPromise;

  initPromise = (async () => {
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
      const src = String(item.src || '').replace(/\s+/g, ' ').trim();
      const pt = String(item.pt || '').replace(/\s+/g, ' ').trim();
      const nk = normalizeMaculaPtKey(bucket, src);
      if (nk && pt) {
        normalizedList.push({ k: makeCompositeId(bucket, nk), b: bucket, nk, src, pt });
      }
    }
  } else if (typeof entries === 'object') {
    for (const [rawSrc, rawPt] of Object.entries(entries)) {
      const src = String(rawSrc || '').replace(/\s+/g, ' ').trim();
      const pt = String(rawPt || '').replace(/\s+/g, ' ').trim();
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

export function getMaculaPtCacheStats() {
  const speakerCount = ramStore.speaker.size;
  const glossCount = ramStore.gloss.size;
  const noteCount = ramStore.note.size;
  return {
    loaded: cacheLoaded,
    speakerCount,
    glossCount,
    noteCount,
    totalCount: speakerCount + glossCount + noteCount
  };
}

/**
 * Serializa todo o dicionário traduzido para backup em arquivo `.json`.
 */
export function exportMaculaPtCacheJson() {
  const out = {
    format: 'estudo_biblico_macula_pt_cache',
    version: 1,
    exportedAt: new Date().toISOString(),
    speakers: {},
    glosses: {},
    notes: {}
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

  return JSON.stringify(out, null, 2);
}

/**
 * Importa e mescla um backup `.json` previamente exportado (sem apagar traduções já existentes).
 */
export async function importMaculaPtCacheJson(jsonText) {
  const parsed = typeof jsonText === 'string' ? JSON.parse(jsonText) : jsonText;
  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Arquivo JSON de traduções MACULA inválido.');
  }

  const speakersObj = parsed.speakers || parsed.speaker || {};
  const glossesObj = parsed.glosses || parsed.gloss || {};
  const notesObj = parsed.notes || parsed.note || {};

  const [addedSpeakers, addedGlosses, addedNotes] = await Promise.all([
    saveMaculaPtEntries('speaker', speakersObj),
    saveMaculaPtEntries('gloss', glossesObj),
    saveMaculaPtEntries('note', notesObj)
  ]);

  return {
    addedSpeakers,
    addedGlosses,
    addedNotes,
    totalImported: addedSpeakers + addedGlosses + addedNotes
  };
}

/**
 * Limpa todo o cache (ou um bucket específico: `'speaker' | 'gloss' | 'note'`).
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

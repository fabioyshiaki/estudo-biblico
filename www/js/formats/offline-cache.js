import { appLogger } from '../core/logger.js';

const DB_NAME = 'estudo_biblico_offline_cache_v1';
const DB_VERSION = 1;
const STORE_NAME = 'entries';

let dbOpenPromise = null;
const activeObjectUrls = new Map();

export function isOfflineCacheSupported() {
  return typeof window !== 'undefined' && Boolean(window.indexedDB);
}

export function formatBytes(bytes) {
  const n = Number(bytes);
  if (!Number.isFinite(n) || n <= 0) return '0 B';
  if (n < 1024) return `${Math.round(n)} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}

function estimatePayloadBytes(data) {
  if (!data) return 0;
  if (typeof Blob !== 'undefined' && data instanceof Blob) {
    return data.size || 0;
  }
  if (typeof ArrayBuffer !== 'undefined' && data instanceof ArrayBuffer) {
    return data.byteLength || 0;
  }
  if (typeof data === 'string') {
    return data.length * 2;
  }
  try {
    return JSON.stringify(data).length;
  } catch (err) {
    return 0;
  }
}

function openDatabase() {
  if (!isOfflineCacheSupported()) {
    return Promise.resolve(null);
  }
  if (dbOpenPromise) {
    return dbOpenPromise;
  }

  dbOpenPromise = new Promise((resolve) => {
    try {
      const req = window.indexedDB.open(DB_NAME, DB_VERSION);

      req.onupgradeneeded = (ev) => {
        const db = ev.target.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          const store = db.createObjectStore(STORE_NAME, { keyPath: 'key' });
          store.createIndex('by_category', 'category', { unique: false });
          store.createIndex('by_savedAt', 'savedAt', { unique: false });
        }
      };

      req.onsuccess = () => {
        const db = req.result;
        db.onversionchange = () => {
          try {
            db.close();
          } catch (err) {
            // Ignora
          }
          dbOpenPromise = null;
        };
        resolve(db);
      };

      req.onerror = () => {
        appLogger.warn('OFFLINE_CACHE', 'Falha ao abrir IndexedDB', req.error);
        dbOpenPromise = null;
        resolve(null);
      };
    } catch (err) {
      appLogger.warn('OFFLINE_CACHE', 'Exceção ao inicializar IndexedDB', err);
      dbOpenPromise = null;
      resolve(null);
    }
  });

  return dbOpenPromise;
}

export async function putCacheRecord({
  key,
  category = 'general',
  title = '',
  url = '',
  kind = 'json',
  mimeType = '',
  data = null,
  sizeBytes = 0,
  meta = null
} = {}) {
  const cleanKey = String(key || '').trim();
  if (!cleanKey) return false;

  const db = await openDatabase();
  if (!db) return false;

  const record = {
    key: cleanKey,
    category: String(category || 'general').trim(),
    title: String(title || cleanKey).trim(),
    url: String(url || '').trim(),
    kind: String(kind || 'json').trim(),
    mimeType: String(mimeType || '').trim(),
    data,
    sizeBytes: Number(sizeBytes) > 0 ? Math.trunc(Number(sizeBytes)) : estimatePayloadBytes(data),
    savedAt: Date.now(),
    meta: meta && typeof meta === 'object' ? { ...meta } : null
  };

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.put(record);
      tx.oncomplete = () => {
        // Se havia URL de objeto em cache para uma imagem antiga, invalida para recriar com o novo Blob
        if (activeObjectUrls.has(cleanKey)) {
          try {
            URL.revokeObjectURL(activeObjectUrls.get(cleanKey));
          } catch (err) {
            // Ignora
          }
          activeObjectUrls.delete(cleanKey);
        }
        resolve(true);
      };
      tx.onerror = () => {
        appLogger.warn('OFFLINE_CACHE', `Falha ao salvar chave "${cleanKey}" no cache offline`, tx.error);
        resolve(false);
      };
    } catch (err) {
      appLogger.warn('OFFLINE_CACHE', `Exceção ao gravar "${cleanKey}"`, err);
      resolve(false);
    }
  });
}

export async function getCacheRecord(key) {
  const cleanKey = String(key || '').trim();
  if (!cleanKey) return null;

  const db = await openDatabase();
  if (!db) return null;

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(cleanKey);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => resolve(null);
    } catch (err) {
      resolve(null);
    }
  });
}

export async function getCacheData(key) {
  const rec = await getCacheRecord(key);
  return rec ? rec.data : null;
}

export async function hasCacheRecord(key) {
  const rec = await getCacheRecord(key);
  return Boolean(rec);
}

export async function deleteCacheRecord(key) {
  const cleanKey = String(key || '').trim();
  if (!cleanKey) return false;

  if (activeObjectUrls.has(cleanKey)) {
    try {
      URL.revokeObjectURL(activeObjectUrls.get(cleanKey));
    } catch (err) {
      // Ignora
    }
    activeObjectUrls.delete(cleanKey);
  }

  const db = await openDatabase();
  if (!db) return false;

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(cleanKey);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    } catch (err) {
      resolve(false);
    }
  });
}

/**
 * Lista os metadados dos itens salvos sem carregar os payloads pesados na resposta.
 */
export async function listCacheRecords(category = '') {
  const db = await openDatabase();
  if (!db) return [];

  const filterCat = String(category || '').trim();

  return new Promise((resolve) => {
    const results = [];
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const source = filterCat ? store.index('by_category') : store;
      const range = filterCat ? window.IDBKeyRange.only(filterCat) : null;
      const req = source.openCursor(range);

      req.onsuccess = (ev) => {
        const cursor = ev.target.result;
        if (!cursor) {
          results.sort((a, b) => (b.savedAt || 0) - (a.savedAt || 0));
          resolve(results);
          return;
        }
        const v = cursor.value;
        if (v && v.key) {
          results.push({
            key: v.key,
            category: v.category || 'general',
            title: v.title || v.key,
            url: v.url || '',
            kind: v.kind || 'json',
            mimeType: v.mimeType || '',
            sizeBytes: Number(v.sizeBytes) || 0,
            savedAt: Number(v.savedAt) || 0,
            meta: v.meta || null
          });
        }
        cursor.continue();
      };

      req.onerror = () => resolve(results);
    } catch (err) {
      resolve(results);
    }
  });
}

export async function clearOfflineCache(category = '') {
  const filterCat = String(category || '').trim();
  const db = await openDatabase();
  if (!db) return false;

  if (!filterCat) {
    for (const url of activeObjectUrls.values()) {
      try {
        URL.revokeObjectURL(url);
      } catch (err) {
        // Ignora
      }
    }
    activeObjectUrls.clear();

    return new Promise((resolve) => {
      try {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).clear();
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
      } catch (err) {
        resolve(false);
      }
    });
  }

  const list = await listCacheRecords(filterCat);
  for (const item of list) {
    await deleteCacheRecord(item.key);
  }
  return true;
}

export async function getOfflineCacheStats() {
  const items = await listCacheRecords('');
  let totalBytes = 0;
  const byCategory = {};

  for (const it of items) {
    const sz = Number(it.sizeBytes) || 0;
    totalBytes += sz;
    const cat = it.category || 'general';
    if (!byCategory[cat]) {
      byCategory[cat] = { count: 0, bytes: 0 };
    }
    byCategory[cat].count += 1;
    byCategory[cat].bytes += sz;
  }

  return {
    supported: isOfflineCacheSupported(),
    count: items.length,
    totalBytes,
    formattedTotal: formatBytes(totalBytes),
    byCategory
  };
}

async function fetchResponseWithProgress(url, { timeoutMs = 45000, onProgress = null } = {}) {
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller && timeoutMs > 0
    ? window.setTimeout(() => controller.abort(), timeoutMs)
    : null;

  try {
    const resp = await window.fetch(url, {
      signal: controller ? controller.signal : undefined,
      cache: 'no-cache'
    });
    if (!resp || !resp.ok) {
      throw new Error(`HTTP ${resp ? resp.status : 'erro de rede'}`);
    }

    const totalHeader = Number(resp.headers && resp.headers.get('content-length')) || 0;
    const contentType = (resp.headers && resp.headers.get('content-type')) || '';

    if (resp.body && typeof resp.body.getReader === 'function') {
      const reader = resp.body.getReader();
      const chunks = [];
      let received = 0;

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          chunks.push(value);
          received += value.byteLength;
          if (typeof onProgress === 'function') {
            const percent = totalHeader > 0 ? Math.min(99, Math.round((received / totalHeader) * 100)) : null;
            onProgress({ receivedBytes: received, totalBytes: totalHeader, percent });
          }
        }
      }

      const merged = new Uint8Array(received);
      let offset = 0;
      for (const ch of chunks) {
        merged.set(ch, offset);
        offset += ch.byteLength;
      }

      return {
        bytes: merged,
        sizeBytes: received,
        contentType
      };
    }

    const buf = await resp.arrayBuffer();
    const bytes = new Uint8Array(buf);
    if (typeof onProgress === 'function') {
      onProgress({ receivedBytes: bytes.byteLength, totalBytes: bytes.byteLength, percent: 100 });
    }
    return {
      bytes,
      sizeBytes: bytes.byteLength,
      contentType
    };
  } finally {
    if (timer !== null) {
      window.clearTimeout(timer);
    }
  }
}

/**
 * Baixa um arquivo JSON, GeoJSON ou texto (JSONL) com suporte a URLs de contingência,
 * transformação opcional antes de salvar e persistência definitiva no IndexedDB.
 */
export async function downloadAndCacheTextOrJson({
  key,
  category = 'geo',
  title = '',
  url = '',
  urls = [],
  parseAs = 'json', // 'json' | 'text'
  timeoutMs = 60000,
  onProgress = null,
  transform = null,
  meta = null
} = {}) {
  const urlList = Array.isArray(urls) && urls.length ? urls : (url ? [url] : []);
  if (!urlList.length) {
    throw new Error('Nenhuma URL informada para download.');
  }

  let lastErr = null;
  let downloaded = null;
  let usedUrl = '';

  for (const candidateUrl of urlList) {
    try {
      downloaded = await fetchResponseWithProgress(candidateUrl, { timeoutMs, onProgress });
      usedUrl = candidateUrl;
      break;
    } catch (err) {
      lastErr = err;
    }
  }

  if (!downloaded) {
    throw lastErr || new Error('Não foi possível baixar os dados. Verifique sua conexão.');
  }

  const decoder = new TextDecoder('utf-8');
  const text = decoder.decode(downloaded.bytes);
  let parsed = parseAs === 'text' ? text : JSON.parse(text);

  if (typeof transform === 'function') {
    parsed = await transform(parsed, { rawSizeBytes: downloaded.sizeBytes, url: usedUrl });
  }

  const storedBytes = estimatePayloadBytes(parsed);
  const finalMeta = {
    ...(meta && typeof meta === 'object' ? meta : {}),
    rawDownloadBytes: downloaded.sizeBytes
  };

  const saved = await putCacheRecord({
    key,
    category,
    title: title || key,
    url: usedUrl,
    kind: parseAs === 'text' ? 'text' : 'json',
    mimeType: downloaded.contentType || 'application/json',
    data: parsed,
    sizeBytes: storedBytes,
    meta: finalMeta
  });

  if (!saved) {
    throw new Error('Falha ao gravar no armazenamento offline do dispositivo.');
  }

  if (typeof onProgress === 'function') {
    onProgress({ receivedBytes: downloaded.sizeBytes, totalBytes: downloaded.sizeBytes, percent: 100 });
  }

  return {
    key,
    url: usedUrl,
    sizeBytes: storedBytes,
    data: parsed
  };
}

/**
 * Baixa e salva qualquer imagem/foto ou arquivo binário como Blob no IndexedDB.
 */
export async function downloadAndCacheBlob({
  key,
  category = 'media',
  title = '',
  url = '',
  timeoutMs = 35000,
  onProgress = null,
  meta = null
} = {}) {
  if (!url) throw new Error('URL de imagem/arquivo não informada.');

  const downloaded = await fetchResponseWithProgress(url, { timeoutMs, onProgress });
  const mimeType = downloaded.contentType || 'application/octet-stream';
  const blob = new Blob([downloaded.bytes], { type: mimeType });

  const saved = await putCacheRecord({
    key,
    category,
    title: title || key,
    url,
    kind: 'blob',
    mimeType,
    data: blob,
    sizeBytes: blob.size,
    meta
  });

  if (!saved) {
    throw new Error('Não foi possível salvar a imagem no armazenamento offline.');
  }

  return {
    key,
    url,
    mimeType,
    sizeBytes: blob.size,
    blob
  };
}

/**
 * Obtém uma URL `blob:` local para uma imagem salva no cache offline.
 */
export async function getCachedBlobUrl(key) {
  const cleanKey = String(key || '').trim();
  if (!cleanKey) return '';
  if (activeObjectUrls.has(cleanKey)) {
    return activeObjectUrls.get(cleanKey);
  }

  const rec = await getCacheRecord(cleanKey);
  if (!rec || !rec.data || typeof Blob === 'undefined' || !(rec.data instanceof Blob)) {
    return '';
  }

  const objUrl = URL.createObjectURL(rec.data);
  activeObjectUrls.set(cleanKey, objUrl);
  return objUrl;
}

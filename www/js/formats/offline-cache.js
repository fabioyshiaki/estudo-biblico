import { appLogger } from '../core/logger.js';

const DB_NAME = 'estudo_biblico_offline_cache_v1';
const DB_VERSION = 1;
const STORE_NAME = 'entries';
const WIKIMEDIA_USER_AGENT = 'BibliaDeEstudoDigital/1.0 (https://github.com/openbibleinfo/Bible-Geocoding-Data; Android Capacitor)';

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
  if (typeof ArrayBuffer !== 'undefined' && ArrayBuffer.isView(data)) {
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

function inferMimeTypeFromUrl(url, fallback = 'application/octet-stream') {
  const clean = String(url || '').split('?')[0].toLowerCase();
  if (clean.endsWith('.jpg') || clean.endsWith('.jpeg')) return 'image/jpeg';
  if (clean.endsWith('.png')) return 'image/png';
  if (clean.endsWith('.webp')) return 'image/webp';
  if (clean.endsWith('.gif')) return 'image/gif';
  if (clean.endsWith('.svg')) return 'image/svg+xml';
  if (clean.endsWith('.json') || clean.endsWith('.geojson')) return 'application/json';
  return fallback;
}

function normalizeBinaryDownloadUrl(rawUrl) {
  const clean = String(rawUrl || '').trim();
  if (!clean) return '';

  const wikiFileMatch =
    /wikimedia\.org\/wiki\/(?:File|Image):([^?#]+)/i.exec(clean) ||
    /wikipedia\.org\/wiki\/(?:File|Image):([^?#]+)/i.exec(clean);

  if (wikiFileMatch && wikiFileMatch[1]) {
    let fileName = wikiFileMatch[1].trim();
    try {
      fileName = decodeURIComponent(fileName);
    } catch (err) {
      // Mantém o nome original se houver % literal
    }
    const normalizedFile = fileName.replace(/^File:/i, '').replace(/ /g, '_').trim();
    if (normalizedFile) {
      return `https://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(normalizedFile)}?width=960`;
    }
  }

  return clean;
}

function detectImageMimeFromBytes(bytes) {
  if (!bytes || bytes.byteLength < 12) return '';
  // JPEG: FF D8 FF
  if (bytes[0] === 0xFF && bytes[1] === 0xD8 && bytes[2] === 0xFF) {
    return 'image/jpeg';
  }
  // PNG: 89 50 4E 47
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4E && bytes[3] === 0x47) {
    return 'image/png';
  }
  // GIF: GIF8
  if (bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x38) {
    return 'image/gif';
  }
  // WebP: RIFF....WEBP
  if (
    bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 &&
    bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50
  ) {
    return 'image/webp';
  }
  return '';
}

function extractAsciiSnippet(bytes, maxLen = 140) {
  if (!bytes || bytes.byteLength === 0) return '';
  const sampleLen = Math.min(bytes.byteLength, maxLen);
  let out = '';
  for (let i = 0; i < sampleLen; i++) {
    const code = bytes[i];
    if (code === 0) return '[dados binários]';
    out += (code >= 32 && code <= 126) || code === 10 || code === 13 || code === 9
      ? String.fromCharCode(code)
      : ' ';
  }
  return out.replace(/\s+/g, ' ').trim();
}

function looksLikeHtmlOrJsonPayload(bytes) {
  if (!bytes || bytes.byteLength === 0) return true;
  const sampleLen = Math.min(bytes.byteLength, 96);
  let head = '';
  for (let i = 0; i < sampleLen; i++) {
    const code = bytes[i];
    if (code === 0) return false; // Byte nulo indica conteúdo binário
    head += String.fromCharCode(code);
  }
  const trimmed = head.trim().toLowerCase();
  if (!trimmed) return true;
  return (
    trimmed.startsWith('<!doctype') ||
    trimmed.startsWith('<html') ||
    trimmed.startsWith('<head') ||
    trimmed.startsWith('<body') ||
    trimmed.startsWith('<svg') ||
    trimmed.startsWith('<?xml') ||
    trimmed.startsWith('{"error') ||
    trimmed.startsWith('{"message')
  );
}

function getHeaderCaseInsensitive(headers, name) {
  if (!headers || typeof headers !== 'object') return '';
  if (typeof headers.get === 'function') {
    return String(headers.get(name) || '').trim();
  }
  const target = String(name || '').toLowerCase();
  for (const [k, v] of Object.entries(headers)) {
    if (String(k).toLowerCase() === target) {
      return String(v || '').trim();
    }
  }
  return '';
}

function base64ToUint8Array(base64Str) {
  const clean = String(base64Str || '')
    .replace(/^data:[^;]+;base64,/i, '')
    .replace(/\s+/g, '');
  if (!clean) return new Uint8Array(0);
  const binStr = window.atob(clean);
  const len = binStr.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binStr.charCodeAt(i);
  }
  return bytes;
}

function getCapacitorHttpPlugin() {
  if (typeof window === 'undefined') return null;
  const plugins = window.Capacitor && window.Capacitor.Plugins;
  if (!plugins) return null;
  const http = plugins.CapacitorHttp || plugins.Http || null;
  return http && typeof http.get === 'function' ? http : null;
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

      req.onblocked = () => {
        dbOpenPromise = null;
        resolve(null);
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

function writeRecordToDb(db, record) {
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.put(record);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => {
        appLogger.warn('OFFLINE_CACHE', `Falha ao salvar chave "${record.key}" no IndexedDB`, tx.error);
        resolve(false);
      };
    } catch (err) {
      appLogger.warn('OFFLINE_CACHE', `Exceção ao gravar "${record.key}"`, err);
      resolve(false);
    }
  });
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

  let ok = await writeRecordToDb(db, record);

  // Fallback para WebViews Android que recusam serializar Blob diretamente no IndexedDB
  if (!ok && typeof Blob !== 'undefined' && data instanceof Blob) {
    try {
      const ab = await data.arrayBuffer();
      const fallbackRecord = {
        ...record,
        kind: 'arraybuffer',
        data: ab,
        sizeBytes: ab.byteLength
      };
      ok = await writeRecordToDb(db, fallbackRecord);
    } catch (err) {
      appLogger.warn('OFFLINE_CACHE', `Fallback ArrayBuffer falhou para "${cleanKey}"`, err);
    }
  }

  if (ok && activeObjectUrls.has(cleanKey)) {
    try {
      URL.revokeObjectURL(activeObjectUrls.get(cleanKey));
    } catch (err) {
      // Ignora
    }
    activeObjectUrls.delete(cleanKey);
  }

  return ok;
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

async function fetchViaCapacitorNative(url, { timeoutMs = 45000, asBinary = true, onProgress = null } = {}) {
  const capHttp = getCapacitorHttpPlugin();
  if (!capHttp) {
    throw new Error('Plugin nativo CapacitorHttp indisponível.');
  }

  const res = await capHttp.get({
    url,
    headers: {
      Accept: asBinary ? 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8' : 'application/json,text/plain,*/*',
      'User-Agent': WIKIMEDIA_USER_AGENT
    },
    responseType: asBinary ? 'blob' : 'text',
    connectTimeout: Math.min(timeoutMs, 30000),
    readTimeout: timeoutMs
  });

  const status = Number(res && res.status) || 0;
  if (status < 200 || status >= 300) {
    throw new Error(`HTTP ${status || 'erro nativo'}`);
  }

  const rawContentType = getHeaderCaseInsensitive(res && res.headers, 'content-type');
  const contentType = rawContentType || inferMimeTypeFromUrl(url);

  let bytes;
  const payload = res ? res.data : null;

  if (asBinary) {
    if (typeof payload === 'string') {
      bytes = base64ToUint8Array(payload);
    } else if (payload instanceof ArrayBuffer) {
      bytes = new Uint8Array(payload);
    } else if (ArrayBuffer.isView(payload)) {
      bytes = new Uint8Array(payload.buffer, payload.byteOffset, payload.byteLength);
    } else {
      throw new Error('Resposta binária nativa vazia ou inválida.');
    }
  } else {
    const textStr = typeof payload === 'string' ? payload : JSON.stringify(payload || '');
    bytes = new TextEncoder().encode(textStr);
  }

  if (!bytes || bytes.byteLength === 0) {
    throw new Error('Arquivo baixado veio vazio (0 bytes).');
  }

  if (typeof onProgress === 'function') {
    onProgress({ receivedBytes: bytes.byteLength, totalBytes: bytes.byteLength, percent: 100 });
  }

  return {
    bytes,
    sizeBytes: bytes.byteLength,
    contentType,
    via: 'capacitor-http',
    finalUrl: (res && res.url) || url
  };
}

async function fetchViaBrowser(url, { timeoutMs = 45000, onProgress = null } = {}) {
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
    const contentType = (resp.headers && resp.headers.get('content-type')) || inferMimeTypeFromUrl(url);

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
        contentType,
        via: 'fetch',
        finalUrl: resp.url || url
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
      contentType,
      via: 'fetch',
      finalUrl: resp.url || url
    };
  } finally {
    if (timer !== null) {
      window.clearTimeout(timer);
    }
  }
}

async function fetchResponseWithProgress(url, { timeoutMs = 45000, onProgress = null, asBinary = true } = {}) {
  try {
    return await fetchViaBrowser(url, { timeoutMs, onProgress });
  } catch (browserErr) {
    if (getCapacitorHttpPlugin()) {
      try {
        return await fetchViaCapacitorNative(url, { timeoutMs, asBinary, onProgress });
      } catch (nativeErr) {
        appLogger.warn('OFFLINE_CACHE', `Falha no download nativo (${url})`, {
          url,
          browserError: browserErr && browserErr.message ? browserErr.message : String(browserErr),
          nativeError: nativeErr && nativeErr.message ? nativeErr.message : String(nativeErr)
        });
        throw nativeErr;
      }
    }
    appLogger.warn('OFFLINE_CACHE', `Falha ao baixar recurso (${url})`, browserErr);
    throw browserErr;
  }
}

export async function downloadAndCacheTextOrJson({
  key,
  category = 'geo',
  title = '',
  url = '',
  urls = [],
  parseAs = 'json',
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
      downloaded = await fetchResponseWithProgress(candidateUrl, {
        timeoutMs,
        onProgress,
        asBinary: false
      });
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

export async function downloadAndCacheBlob({
  key,
  category = 'media',
  title = '',
  url = '',
  timeoutMs = 45000,
  onProgress = null,
  meta = null
} = {}) {
  const normalizedUrl = normalizeBinaryDownloadUrl(url);
  if (!normalizedUrl) throw new Error('URL de imagem/arquivo não informada.');

  const downloaded = await fetchResponseWithProgress(normalizedUrl, {
    timeoutMs,
    onProgress,
    asBinary: true
  });

  const rawMime = String(downloaded.contentType || '').split(';')[0].trim().toLowerCase();
  const detectedMime = detectImageMimeFromBytes(downloaded.bytes);

  if (rawMime.startsWith('text/html') || (!detectedMime && looksLikeHtmlOrJsonPayload(downloaded.bytes))) {
    const snippet = extractAsciiSnippet(downloaded.bytes, 140);
    appLogger.warn('OFFLINE_CACHE', `Resposta não-imagem ao baixar "${title || key}"`, {
      requestedUrl: url,
      normalizedUrl,
      finalUrl: downloaded.finalUrl || normalizedUrl,
      via: downloaded.via || 'unknown',
      contentType: downloaded.contentType || '',
      sizeBytes: downloaded.sizeBytes || 0,
      snippet
    });
    throw new Error('O servidor retornou uma página HTML em vez de uma imagem válida.');
  }

  const mimeType = detectedMime ||
    (rawMime && rawMime !== 'application/octet-stream' ? rawMime : inferMimeTypeFromUrl(normalizedUrl, 'image/jpeg'));
  const blob = new Blob([downloaded.bytes], { type: mimeType });

  const saved = await putCacheRecord({
    key,
    category,
    title: title || key,
    url: normalizedUrl,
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
    url: normalizedUrl,
    mimeType,
    sizeBytes: blob.size,
    blob
  };
}

export async function getCachedBlobUrl(key) {
  const cleanKey = String(key || '').trim();
  if (!cleanKey) return '';
  if (activeObjectUrls.has(cleanKey)) {
    return activeObjectUrls.get(cleanKey);
  }

  const rec = await getCacheRecord(cleanKey);
  if (!rec || !rec.data) return '';

  let blob = null;
  if (typeof Blob !== 'undefined' && rec.data instanceof Blob) {
    blob = rec.data;
  } else if (typeof ArrayBuffer !== 'undefined' && (rec.data instanceof ArrayBuffer || ArrayBuffer.isView(rec.data))) {
    blob = new Blob([rec.data], { type: rec.mimeType || inferMimeTypeFromUrl(rec.url, 'image/jpeg') });
  } else if (typeof rec.data === 'string' && rec.kind === 'base64') {
    const bytes = base64ToUint8Array(rec.data);
    blob = new Blob([bytes], { type: rec.mimeType || inferMimeTypeFromUrl(rec.url, 'image/jpeg') });
  }

  if (!blob || blob.size === 0) return '';

  // Remove automaticamente registros antigos corrompidos (ex.: HTML salvo como imagem)
  try {
    const headBuf = await blob.slice(0, 96).arrayBuffer();
    const headBytes = new Uint8Array(headBuf);
    if (!detectImageMimeFromBytes(headBytes) && looksLikeHtmlOrJsonPayload(headBytes)) {
      appLogger.warn('OFFLINE_CACHE', `Registro de imagem corrompido removido do cache (${cleanKey})`, {
        url: rec.url || '',
        mimeType: rec.mimeType || '',
        snippet: extractAsciiSnippet(headBytes, 96)
      });
      await deleteCacheRecord(cleanKey);
      return '';
    }
  } catch (err) {
    // Ignora falha na leitura parcial
  }

  const objUrl = URL.createObjectURL(blob);
  activeObjectUrls.set(cleanKey, objUrl);
  return objUrl;
}

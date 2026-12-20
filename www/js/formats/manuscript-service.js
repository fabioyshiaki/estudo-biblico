/**
 * História Física da Leitura (Item 11) e Leitor de Manuscrito
 * (Item 10) — 19/12/2026.
 *
 * Decisão do Fabio: fotos o aplicativo baixa automaticamente,
 * nada embutido; quantidade pequena (11 fólios PD verificados),
 * baixa tudo na primeira abertura com progresso contável e guarda
 * em cache offline no aparelho (IndexedDB, padrão do media-cache).
 * Sem rede e sem cache: aviso honesto em pt-BR com tentar de novo —
 * nunca link quebrado nem lista de links.
 */
import { loadEbAppJson, ebappMissingMessage } from './ebapp.js';

let cache = null;
const IDB_NAME = 'estudo_biblico_folios';
const IDB_STORE = 'folios';
let idbPromise = null;
const objectUrls = new Map();

export async function loadManuscriptData() {
  if (cache) return cache;
  try {
    cache = await loadEbAppJson('metadados-manuscritos', 'dados');
  } catch (err) {
    throw new Error(ebappMissingMessage('metadados-manuscritos'));
  }
  return cache;
}

function openDb() {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  if (idbPromise) return idbPromise;
  idbPromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE, { keyPath: 'id' });
        }
      };
      req.onsuccess = () => {
        const db = req.result;
        // Fecha se outra instância (tela dividida) pedir upgrade de versão.
        db.onversionchange = () => { try { db.close(); } catch (e) { /* noop */ } idbPromise = null; };
        resolve(db);
      };
      req.onblocked = () => { idbPromise = null; resolve(null); };
      req.onerror = () => resolve(null);
    } catch (err) { resolve(null); }
  });
  return idbPromise;
}

async function idbGet(id) {
  const db = await openDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const req = db.transaction(IDB_STORE, 'readonly')
        .objectStore(IDB_STORE).get(id);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => resolve(null);
    } catch (err) { resolve(null); }
  });
}

async function idbPut(record) {
  const db = await openDb();
  if (!db) return false;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).put(record);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    } catch (err) { resolve(false); }
  });
}

/** URL de exibição do fólio se já estiver no cache offline. */
export async function cachedFolioUrl(folio) {
  if (objectUrls.has(folio.id)) return objectUrls.get(folio.id);
  const record = await idbGet(folio.id);
  if (record && record.blob) {
    const url = URL.createObjectURL(record.blob);
    objectUrls.set(folio.id, url);
    return url;
  }
  return '';
}

async function downloadFolio(folio) {
  const response = await fetch(folio.url, { redirect: 'follow' });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const blob = await response.blob();
  if (!blob || blob.size < 1024) throw new Error('imagem vazia');
  await idbPut({ id: folio.id, blob, baixadoEm: Date.now() });
  const url = URL.createObjectURL(blob);
  objectUrls.set(folio.id, url);
  return url;
}

/**
 * Baixa automaticamente todos os fólios que faltam (são poucos),
 * com progresso contável. Devolve { prontos, falhas } por id.
 */
export async function ensureFoliosDownloaded(folios, onProgress = () => {}) {
  const prontos = new Map();
  const falhas = [];
  let done = 0;
  for (const folio of folios) {
    const cached = await cachedFolioUrl(folio);
    if (cached) {
      prontos.set(folio.id, cached);
    } else {
      try {
        prontos.set(folio.id, await downloadFolio(folio));
      } catch (err) {
        falhas.push(folio.id);
      }
    }
    done += 1;
    onProgress(done, folios.length);
  }
  return { prontos, falhas };
}

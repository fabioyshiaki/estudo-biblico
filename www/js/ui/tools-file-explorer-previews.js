/**
 * Prévias do Explorador de arquivos (lote A25f): cache LRU e pedido
 * de prévia de documento ao nativo, extraídos de
 * tools-file-explorer.js com corpos idênticos. Somente leitura dos
 * arquivos originais, como antes.
 * Entrada: caminho do arquivo. Saída: prévia em cache/pedido.
 */

import { nativeBridge } from '../bridge/native-bridge.js';

export const previewCache = new Map();

export const PREVIEW_CACHE_LIMIT = 120;

export const previewInFlight = new Map();

export function previewCacheGet(key) {
  if (!previewCache.has(key)) return undefined;
  const value = previewCache.get(key);
  previewCache.delete(key);
  previewCache.set(key, value);
  return value;
}

export function previewCacheSet(key, value) {
  if (previewCache.has(key)) previewCache.delete(key);
  previewCache.set(key, value);
  while (previewCache.size > PREVIEW_CACHE_LIMIT) {
    const oldestKey = previewCache.keys().next().value;
    if (oldestKey === undefined) break;
    previewCache.delete(oldestKey);
  }
}

export function requestDocumentPreview(path, maxWidth = 260) {
  const key = `${path}::${maxWidth}`;
  const cachedPreview = previewCacheGet(key);
  if (cachedPreview !== undefined) {
    return Promise.resolve(cachedPreview);
  }
  if (previewInFlight.has(key)) {
    return previewInFlight.get(key);
  }
  const promise = nativeBridge.fmGetDocumentPreview(path, maxWidth)
    .then((res) => {
      if (res && res.ok) {
        previewCacheSet(key, res);
      }
      return res || null;
    })
    .catch(() => null)
    .finally(() => {
      previewInFlight.delete(key);
    });
  previewInFlight.set(key, promise);
  return promise;
}

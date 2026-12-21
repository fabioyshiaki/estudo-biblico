/**
 * Pacotes de dados opcionais baixáveis da internet (Semântica, Categorização e Tópicos).
 *
 * Arquitetura:
 * - O catálogo (data-packages-catalog.js) descreve cada pacote: URL oficial estável,
 *   tamanho aproximado, licença/crédito, formato e como normalizar os registros.
 * - Nada é baixado sem toque do usuário. Download SEMPRE pelo caminho
 *   nativo sem CORS (MapReader.downloadDataPackage; depois CapacitorHttp;
 *   fetch só em desenvolvimento) — o fetch da WebView bloqueia por
 *   conteúdo misto/CORS, e o JustVerses (Nave) só serve HTTP. Progresso
 *   real e cancelar (AbortController, que cancela também o nativo),
 *   verificação SHA-256 quando o catálogo traz o hash,
 *   extração no aparelho (zip, gz, json, jsonl, tsv/csv) e gravação dos registros
 *   normalizados no IndexedDB (offline-cache, categoria "data-package").
 * - Depois de instalado, o uso é 100% offline. Remover apaga só o pacote.
 * - Pacotes em módulo de Aplicações (campo `ebappId`, ex.: o Nave traduzido
 *   em NaveTopicos_PT_ARC.ebapp) são lidos do módulo instalado no tablet;
 *   registro antigo baixado do mesmo pacote é limpo do aparelho.
 */

import { decompressCapped } from '../core/capped-decompress.js';
import { appLogger } from '../core/logger.js';
import {
  putCacheRecord,
  getCacheRecord,
  deleteCacheRecord,
  listCacheRecords,
  formatBytes
} from './offline-cache.js';
import { DATA_PACKAGES_CATALOG, getDataPackageById } from './data-packages-catalog.js';
import { loadEbAppJson, isEbAppInstalled, ebappMissingMessage } from './ebapp.js';

export { formatBytes };

const CACHE_CATEGORY = 'data-package';
const CACHE_KEY_PREFIX = 'data-package:';
const MAX_PACKAGE_BYTES = 120 * 1024 * 1024; // teto de segurança por pacote
const MAX_RECORDS = 400000;
const MAX_UNPACKED_BYTES = 256 * 1024 * 1024; // teto descompactado (zip bomb)
const MAX_ZIP_ENTRIES = 10000;

const memoryCache = new Map(); // id -> registros normalizados já lidos
export function clearDataPackagesMemoryCache() { memoryCache.clear(); }

function cacheKey(id) {
  return `${CACHE_KEY_PREFIX}${id}`;
}

export function listDataPackages() {
  return DATA_PACKAGES_CATALOG.slice();
}

export async function getDataPackageStatus(id) {
  const pkg = getDataPackageById(id);
  if (!pkg) return { id, installed: false, unknown: true };
  if (pkg.ebappId) {
    const installed = await isEbAppInstalled(pkg.ebappId);
    return { id, installed, embedded: false, ebapp: true, sizeBytes: pkg.sizeBytes || 0, recordCount: pkg.recordCount || 0 };
  }
  const rec = await getCacheRecord(cacheKey(id));
  if (!rec) return { id, installed: false };
  return {
    id,
    installed: true,
    embedded: false,
    sizeBytes: Number(rec.sizeBytes) || 0,
    savedAt: Number(rec.savedAt) || 0,
    recordCount: Number(rec.meta && rec.meta.recordCount) || 0,
    version: (rec.meta && rec.meta.version) || ''
  };
}

export async function listInstalledDataPackages() {
  const records = await listCacheRecords(CACHE_CATEGORY);
  const installed = new Map();
  for (const rec of records) {
    const id = String(rec.key || '').replace(CACHE_KEY_PREFIX, '');
    // Pacote que saiu do catálogo (ex.: removido a pedido do Fabio em
    // 16/12/2026) ou que virou embutido (Nave traduzido, 17/12/2026: o
    // banco local substitui o baixado em inglês): limpa o registro antigo
    // do aparelho, sem quebrar nada — favoritos/recentes ficam em outro
    // armazenamento e usam os mesmos ids.
    const catalogPkg = getDataPackageById(id);
    if (!catalogPkg || catalogPkg.ebappId) {
      memoryCache.delete(id);
      try { await deleteCacheRecord(cacheKey(id)); } catch (err) { /* inerte se falhar */ }
      continue;
    }
    installed.set(id, {
      id,
      installed: true,
      sizeBytes: Number(rec.sizeBytes) || 0,
      savedAt: Number(rec.savedAt) || 0,
      recordCount: Number(rec.meta && rec.meta.recordCount) || 0,
      version: (rec.meta && rec.meta.version) || ''
    });
  }
  for (const pkg of DATA_PACKAGES_CATALOG) {
    if (pkg.ebappId && !installed.has(pkg.id) && await isEbAppInstalled(pkg.ebappId)) {
      installed.set(pkg.id, {
        id: pkg.id,
        installed: true,
        embedded: false,
        ebapp: true,
        sizeBytes: pkg.sizeBytes || 0,
        recordCount: pkg.recordCount || 0
      });
    }
  }
  return installed;
}

async function sha256Hex(arrayBuffer) {
  const subtle = typeof crypto !== 'undefined' ? crypto.subtle : null;
  if (!subtle) return '';
  const digest = await subtle.digest('SHA-256', arrayBuffer);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

async function inflateRaw(bytes) {
  if (typeof DecompressionStream !== 'function') {
    throw new Error('Este aparelho não suporta descompactar o pacote (DecompressionStream indisponível).');
  }
  return decompressCapped(bytes, 'deflate-raw', MAX_UNPACKED_BYTES, 'O pacote');
}

async function gunzip(bytes) {
  if (typeof DecompressionStream !== 'function') {
    throw new Error('Este aparelho não suporta descompactar o pacote (DecompressionStream indisponível).');
  }
  return decompressCapped(bytes, 'gzip', MAX_UNPACKED_BYTES, 'O pacote');
}

/**
 * Extrator ZIP mínimo (métodos stored/deflate) lendo o diretório central.
 * Retorna Map nome -> Uint8Array. Sem dependência externa.
 */
export async function unzipEntries(arrayBuffer) {
  const bytes = new Uint8Array(arrayBuffer);
  const view = new DataView(arrayBuffer);
  // Localiza o End Of Central Directory (assinatura 0x06054b50) varrendo do fim.
  let eocd = -1;
  const minPos = Math.max(0, bytes.length - 22 - 65536);
  for (let i = bytes.length - 22; i >= minPos; i -= 1) {
    if (view.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('Arquivo ZIP inválido (diretório central não encontrado).');
  const total = view.getUint16(eocd + 10, true);
  if (total > MAX_ZIP_ENTRIES) throw new Error('O pacote tem arquivos demais dentro do ZIP; nada foi instalado.');
  let unpackedTotal = 0;
  let offset = view.getUint32(eocd + 16, true);
  const decoder = new TextDecoder('utf-8');
  const entries = new Map();
  for (let n = 0; n < total; n += 1) {
    if (view.getUint32(offset, true) !== 0x02014b50) break;
    const method = view.getUint16(offset + 10, true);
    const compressedSize = view.getUint32(offset + 20, true);
    const declaredSize = view.getUint32(offset + 24, true);
    unpackedTotal += declaredSize;
    if (declaredSize > MAX_UNPACKED_BYTES || unpackedTotal > MAX_UNPACKED_BYTES) {
      throw new Error('O pacote descompactado passa do limite de segurança (256 MB); nada foi instalado.');
    }
    const nameLen = view.getUint16(offset + 28, true);
    const extraLen = view.getUint16(offset + 30, true);
    const commentLen = view.getUint16(offset + 32, true);
    const localOffset = view.getUint32(offset + 42, true);
    const name = decoder.decode(bytes.subarray(offset + 46, offset + 46 + nameLen));
    offset += 46 + nameLen + extraLen + commentLen;
    if (!name || name.endsWith('/')) continue;
    // Cabeçalho local: pula nome/extra locais para achar os dados.
    if (view.getUint32(localOffset, true) !== 0x04034b50) continue;
    const localNameLen = view.getUint16(localOffset + 26, true);
    const localExtraLen = view.getUint16(localOffset + 28, true);
    const dataStart = localOffset + 30 + localNameLen + localExtraLen;
    const compressed = bytes.subarray(dataStart, dataStart + compressedSize);
    if (method === 0) entries.set(name, new Uint8Array(compressed));
    else if (method === 8) entries.set(name, await inflateRaw(compressed));
    else throw new Error(`Método de compressão ZIP não suportado (${method}) em ${name}.`);
  }
  return entries;
}

function decodeText(bytes) {
  return new TextDecoder('utf-8').decode(bytes);
}

export function parseDelimited(text, delimiter) {
  const lines = String(text || '').split(/\r?\n/).filter((l) => l.length > 0);
  if (!lines.length) return [];
  const headers = lines[0].split(delimiter).map((h) => h.trim());
  const rows = [];
  for (let i = 1; i < lines.length && rows.length < MAX_RECORDS; i += 1) {
    const cells = lines[i].split(delimiter);
    const row = {};
    headers.forEach((h, idx) => { row[h] = cells[idx] !== undefined ? cells[idx] : ''; });
    rows.push(row);
  }
  return rows;
}

export function parseJsonLines(text) {
  const rows = [];
  String(text || '').split(/\r?\n/).forEach((line) => {
    const clean = line.trim();
    if (!clean || rows.length >= MAX_RECORDS) return;
    try { rows.push(JSON.parse(clean)); } catch (err) { /* linha inválida ignorada */ }
  });
  return rows;
}

/**
 * Converte os bytes baixados em registros brutos conforme o formato do pacote.
 * pkg.format: 'json' | 'jsonl' | 'tsv' | 'csv' | 'zip' | 'gz-json' | 'gz-jsonl' | 'gz-tsv'
 * pkg.entryPattern (zip): regex do arquivo de dados dentro do zip.
 * pkg.innerFormat (zip): formato do arquivo interno.
 */
export async function extractPackageRecords(pkg, arrayBuffer) {
  const format = String(pkg.format || 'json').toLowerCase();
  if (format === 'zip') {
    const entries = await unzipEntries(arrayBuffer);
    const pattern = pkg.entryPattern ? new RegExp(pkg.entryPattern, 'i') : null;
    const names = Array.from(entries.keys()).filter((name) => !pattern || pattern.test(name));
    if (!names.length) throw new Error('O pacote baixado não contém o arquivo de dados esperado.');
    let rows = [];
    for (const name of names) {
      const inner = await extractPackageRecords(
        { ...pkg, format: pkg.innerFormat || 'jsonl', entryPattern: null },
        entries.get(name).buffer
      );
      const tag = name.split('/').pop().replace(/\.[^.]+$/, '');
      inner.forEach((row) => { if (row && typeof row === 'object' && !row._file) row._file = tag; });
      rows = rows.concat(inner);
      if (rows.length >= MAX_RECORDS) break;
    }
    return rows.slice(0, MAX_RECORDS);
  }
  if (format.startsWith('gz-')) {
    const plain = await gunzip(new Uint8Array(arrayBuffer));
    return extractPackageRecords({ ...pkg, format: format.slice(3) }, plain.buffer);
  }
  const text = decodeText(new Uint8Array(arrayBuffer));
  if (format === 'jsonl' || format === 'ndjson') return parseJsonLines(text);
  if (format === 'tsv-raw') {
    return text.split(/\r?\n/).filter((l) => l.length > 0).slice(0, MAX_RECORDS).map((line) => ({ _raw: line }));
  }
  if (format === 'tsv') return parseDelimited(text, '\t');
  if (format === 'csv') return parseDelimited(text, ',');
  // json: array, ou objeto com lista em pkg.recordsPath (ex.: "data.rows")
  const parsed = JSON.parse(text);
  let rows = parsed;
  if (pkg.recordsPath) {
    rows = String(pkg.recordsPath).split('.').reduce((acc, key) => (acc ? acc[key] : null), parsed);
  }
  if (Array.isArray(rows)) return rows.slice(0, MAX_RECORDS);
  if (rows && typeof rows === 'object') {
    return Object.entries(rows).map(([key, value]) => (
      value && typeof value === 'object' && !Array.isArray(value) ? { _key: key, ...value } : { _key: key, value }
    )).slice(0, MAX_RECORDS);
  }
  throw new Error('Formato de dados do pacote não reconhecido.');
}

/**
 * Erro de download/instalação sempre em pt-BR, nomeando a causa provável.
 * Nenhuma mensagem estrangeira crua ("Failed to fetch", "Network request
 * failed" etc.) nem URL chega à tela: o que não for reconhecido vira a
 * mensagem genérica com as causas prováveis. Erros nossos já em pt-BR são
 * marcados com __dataPackagePtBr e passam intactos; rejeições do plugin
 * nativo (também pt-BR, sem URL) passam pela lista de prefixos conhecidos.
 */
function ptBrError(message, name) {
  const err = new Error(message);
  if (name) err.name = name;
  err.__dataPackagePtBr = true;
  return err;
}

function cancelError() {
  return ptBrError('Download cancelado. Nada foi instalado.', 'AbortError');
}

const PT_BR_KNOWN_PREFIXES = [
  'O servidor respondeu HTTP ',
  'O servidor redirecionou',
  'O servidor tentou redirecionar',
  'Endereço de download',
  'Não foi possível alcançar o servidor',
  'O download demorou demais',
  'O download veio incompleto',
  'Falha de rede ao baixar o pacote',
  'Pacote maior que o limite',
  'O pacote baixado veio vazio',
  'A verificação de integridade',
  'O pacote baixado não',
  'Não foi possível salvar o pacote',
  'Arquivo ZIP inválido',
  'Método de compressão ZIP não suportado',
  'Formato de dados do pacote não reconhecido',
  'Este aparelho não suporta descompactar',
  'Pacote desconhecido',
  'Este pacote ainda não tem endereço de download'
];

export function sanitizeDownloadError(err) {
  if (err && err.__dataPackagePtBr) return err;
  const raw = String((err && err.message) || err || '').trim();
  if ((err && err.name === 'AbortError') || /download cancelado|abort|cancell?ed/i.test(raw)) {
    return cancelError();
  }
  const statusFromField = Number(err && (err.status || err.httpStatus)) || 0;
  const statusMatch = /\bHTTP (\d{3})\b/.exec(raw) || /respondeu (\d{3})\b/.exec(raw);
  const status = statusFromField >= 100 && statusFromField <= 599
    ? statusFromField
    : (statusMatch ? Number(statusMatch[1]) : 0);
  if (status) {
    return ptBrError(`O servidor respondeu HTTP ${status} ao baixar o pacote. Confira a internet e tente de novo; se persistir, o servidor pode estar fora do ar.`);
  }
  if (raw && !/https?:\/\//i.test(raw)
    && PT_BR_KNOWN_PREFIXES.some((prefix) => raw.startsWith(prefix))) {
    return ptBrError(raw);
  }
  if (/timeout|timed out/i.test(raw)) {
    return ptBrError('O download demorou demais e foi interrompido (tempo esgotado). Confira a internet e tente de novo.');
  }
  if (typeof navigator !== 'undefined' && navigator && navigator.onLine === false) {
    return ptBrError('Sem internet no aparelho. Confira o Wi-Fi ou os dados móveis e tente baixar de novo.');
  }
  return ptBrError('Não foi possível baixar o pacote. Causa provável: sem internet, servidor fora do ar ou conexão interrompida. Confira a internet e tente de novo.');
}

/** Erro de extração/instalação (pós-download) também sempre em pt-BR. */
function sanitizeInstallError(err) {
  if (err && err.__dataPackagePtBr) return err;
  const raw = String((err && err.message) || err || '').trim();
  if (raw && !/https?:\/\//i.test(raw)
    && PT_BR_KNOWN_PREFIXES.some((prefix) => raw.startsWith(prefix))) {
    return ptBrError(raw);
  }
  if (/failed to fetch|network|abort|timeout|timed out|\bHTTP \d{3}\b/i.test(raw)
    || (err && err.name === 'AbortError')) {
    return sanitizeDownloadError(err);
  }
  return ptBrError('O pacote foi baixado, mas não pôde ser lido ou instalado (arquivo danificado ou formato inesperado). Nada foi instalado; tente baixar de novo.');
}

export function base64ToArrayBuffer(base64) {
  const clean = String(base64 || '').replace(/\s+/g, '');
  if (!clean) throw ptBrError('O pacote baixado veio vazio. Confira a internet e tente de novo; se persistir, o servidor pode estar fora do ar.');
  let binary;
  try {
    binary = atob(clean);
  } catch (err) {
    throw ptBrError('O pacote baixado veio danificado (codificação inválida). Nada foi instalado; tente baixar de novo.');
  }
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes.buffer;
}

/**
 * Transportes de download, nesta ordem:
 * 1. Plugin nativo MapReader.downloadDataPackage (HttpURLConnection fora
 *    da WebView: sem CORS nem conteúdo misto — obrigatório para o Nave,
 *    cujo servidor só serve HTTP; progresso real e cancelamento nativo).
 * 2. CapacitorHttp nativo, se exposto.
 * 3. fetch da WebView (desenvolvimento no navegador; no app pode cair em
 *    CORS/conteúdo misto).
 * `deps` permite injetar transportes falsos na simulação em Node; sem
 * `deps`, lê window.Capacitor.Plugins.
 */
function resolveTransports(deps) {
  if (deps && typeof deps === 'object') {
    return {
      mapReader: deps.mapReader && typeof deps.mapReader.downloadDataPackage === 'function'
        ? deps.mapReader : null,
      capacitorHttp: deps.capacitorHttp && typeof deps.capacitorHttp.get === 'function'
        ? deps.capacitorHttp : null,
      fetchFn: typeof deps.fetchFn === 'function' ? deps.fetchFn : null
    };
  }
  const win = typeof window !== 'undefined' ? window : null;
  const plugins = win && win.Capacitor ? win.Capacitor.Plugins : null;
  const mapReader = plugins && plugins.MapReader;
  const capacitorHttp = plugins && (plugins.CapacitorHttp || plugins.Http);
  return {
    mapReader: mapReader && typeof mapReader.downloadDataPackage === 'function' ? mapReader : null,
    capacitorHttp: capacitorHttp && typeof capacitorHttp.get === 'function' ? capacitorHttp : null,
    fetchFn: win && typeof win.fetch === 'function'
      ? win.fetch.bind(win)
      : (typeof fetch === 'function' ? fetch : null)
  };
}

/** Transporte ausente/não implementado: aí sim cai para o próximo caminho. */
function isTransportUnavailable(err) {
  const raw = String((err && (err.message || err.code)) || err || '');
  return /not implemented|não implementado|unavailable|plugin.*(missing|not found)/i.test(raw);
}

let downloadCounter = 0;

async function downloadViaNative(plugin, url, { signal, onProgress } = {}) {
  if (signal && signal.aborted) throw cancelError();
  downloadCounter += 1;
  const downloadId = `dp-${Date.now().toString(36)}-${downloadCounter}-${Math.random().toString(36).slice(2, 8)}`;

  let removeListener = () => {};
  if (typeof plugin.addListener === 'function') {
    try {
      const handle = plugin.addListener('dataPackageProgress', (data) => {
        if (!data || data.downloadId !== downloadId || !onProgress) return;
        onProgress({ received: Number(data.received) || 0, total: Number(data.total) || 0 });
      });
      removeListener = () => {
        try {
          if (handle && typeof handle.remove === 'function') handle.remove();
          else if (handle && typeof handle.then === 'function') {
            handle.then((h) => { if (h && h.remove) h.remove(); }).catch(() => {});
          }
        } catch (err) { /* ignora */ }
      };
    } catch (err) { /* sem progresso nativo; o download segue */ }
  }

  let onAbort = null;
  const abortPromise = signal && typeof signal.addEventListener === 'function'
    ? new Promise((unused, reject) => {
      onAbort = () => {
        // Cancela também o lado nativo, não só a espera no JS.
        try {
          if (typeof plugin.cancelDataPackageDownload === 'function') {
            const pending = plugin.cancelDataPackageDownload({ downloadId });
            if (pending && typeof pending.catch === 'function') pending.catch(() => {});
          }
        } catch (err) { /* ignora */ }
        reject(cancelError());
      };
      signal.addEventListener('abort', onAbort, { once: true });
    })
    : null;

  try {
    const nativePromise = Promise.resolve()
      .then(() => plugin.downloadDataPackage({ url, maxBytes: MAX_PACKAGE_BYTES, downloadId }));
    const res = abortPromise ? await Promise.race([nativePromise, abortPromise]) : await nativePromise;
    const status = Number(res && res.status) || 0;
    if (status < 200 || status >= 300) {
      throw ptBrError(`O servidor respondeu HTTP ${status || 'desconhecido'} ao baixar o pacote. Confira a internet e tente de novo; se persistir, o servidor pode estar fora do ar.`);
    }
    // Nativo novo grava em arquivo temporário e devolve filePath (sem
    // Base64 de 120 MB na RAM); nativo antigo devolvia base64.
    let buffer;
    if (res && res.filePath) {
      const win = typeof window !== 'undefined' ? window : null;
      const src = win && win.Capacitor && typeof win.Capacitor.convertFileSrc === 'function'
        ? win.Capacitor.convertFileSrc(res.filePath)
        : res.filePath;
      const fileRes = await fetch(src);
      if (!fileRes.ok) {
        throw ptBrError('Não foi possível ler o pacote baixado neste aparelho. Nada foi instalado; tente baixar de novo.');
      }
      buffer = await fileRes.arrayBuffer();
    } else {
      buffer = base64ToArrayBuffer(res && res.base64);
    }
    if (buffer.byteLength > MAX_PACKAGE_BYTES) {
      throw ptBrError('Pacote maior que o limite de segurança do aplicativo; download interrompido. Nada foi instalado.');
    }
    if (onProgress) onProgress({ received: buffer.byteLength, total: buffer.byteLength });
    return buffer;
  } finally {
    removeListener();
    if (signal && onAbort && typeof signal.removeEventListener === 'function') {
      signal.removeEventListener('abort', onAbort);
    }
  }
}

async function downloadViaCapacitorHttp(http, url, { signal, onProgress } = {}) {
  if (signal && signal.aborted) throw cancelError();
  let onAbort = null;
  const abortPromise = signal && typeof signal.addEventListener === 'function'
    ? new Promise((unused, reject) => {
      onAbort = () => reject(cancelError());
      signal.addEventListener('abort', onAbort, { once: true });
    })
    : null;
  try {
    const request = Promise.resolve().then(() => http.get({
      url,
      headers: { Accept: '*/*' },
      responseType: 'blob',
      connectTimeout: 20000,
      readTimeout: 60000
    }));
    const res = abortPromise ? await Promise.race([request, abortPromise]) : await request;
    const status = Number(res && res.status) || 0;
    if (status < 200 || status >= 300) {
      throw ptBrError(`O servidor respondeu HTTP ${status || 'desconhecido'} ao baixar o pacote. Confira a internet e tente de novo; se persistir, o servidor pode estar fora do ar.`);
    }
    const data = res ? res.data : null;
    let buffer;
    if (typeof data === 'string') buffer = base64ToArrayBuffer(data);
    else if (data instanceof ArrayBuffer) buffer = data;
    else if (ArrayBuffer.isView(data)) buffer = data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength);
    else if (data && typeof data === 'object') buffer = new TextEncoder().encode(JSON.stringify(data)).buffer;
    else throw ptBrError('O pacote baixado veio vazio. Confira a internet e tente de novo; se persistir, o servidor pode estar fora do ar.');
    if (buffer.byteLength > MAX_PACKAGE_BYTES) {
      throw ptBrError('Pacote maior que o limite de segurança do aplicativo; download interrompido. Nada foi instalado.');
    }
    // CapacitorHttp não emite progresso: só o total ao concluir.
    if (onProgress) onProgress({ received: buffer.byteLength, total: buffer.byteLength });
    return buffer;
  } finally {
    if (signal && onAbort && typeof signal.removeEventListener === 'function') {
      signal.removeEventListener('abort', onAbort);
    }
  }
}

async function downloadViaFetch(fetchFn, url, { signal, onProgress } = {}) {
  const response = await fetchFn(url, { signal, credentials: 'omit' });
  if (!response.ok) {
    throw ptBrError(`O servidor respondeu HTTP ${response.status} ao baixar o pacote. Confira a internet e tente de novo; se persistir, o servidor pode estar fora do ar.`);
  }
  const total = Number(response.headers.get('content-length')) || 0;
  if (!response.body || typeof response.body.getReader !== 'function') {
    const buffer = await response.arrayBuffer();
    if (buffer.byteLength > MAX_PACKAGE_BYTES) {
      throw ptBrError('Pacote maior que o limite de segurança do aplicativo; download interrompido. Nada foi instalado.');
    }
    if (onProgress) onProgress({ received: buffer.byteLength, total: total || buffer.byteLength });
    return buffer;
  }
  const reader = response.body.getReader();
  const chunks = [];
  let received = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    received += value.byteLength;
    if (received > MAX_PACKAGE_BYTES) {
      try { await reader.cancel(); } catch (err) { /* ignora */ }
      throw ptBrError('Pacote maior que o limite de segurança do aplicativo; download interrompido. Nada foi instalado.');
    }
    if (onProgress) onProgress({ received, total });
  }
  const out = new Uint8Array(received);
  let pos = 0;
  chunks.forEach((chunk) => { out.set(chunk, pos); pos += chunk.byteLength; });
  return out.buffer;
}

/**
 * Baixa um arquivo de pacote pelo caminho nativo sem CORS (ver
 * resolveTransports). Falha real de download (HTTP, rede, tempo) NÃO
 * tenta os outros transportes — repetir no CapacitorHttp/fetch só
 * atrasaria e mascararia a causa (no Nave, o fetch sempre cairia em
 * conteúdo misto); o próximo transporte só entra se o anterior estiver
 * ausente ou não implementado. Todo erro sai em pt-BR.
 */
export async function downloadWithProgress(url, { signal, onProgress, deps } = {}) {
  const transports = resolveTransports(deps);
  const attempts = [];
  if (transports.mapReader) {
    attempts.push(() => downloadViaNative(transports.mapReader, url, { signal, onProgress }));
  }
  if (transports.capacitorHttp) {
    attempts.push(() => downloadViaCapacitorHttp(transports.capacitorHttp, url, { signal, onProgress }));
  }
  if (transports.fetchFn) {
    attempts.push(() => downloadViaFetch(transports.fetchFn, url, { signal, onProgress }));
  }
  if (!attempts.length) {
    throw ptBrError('Não foi possível baixar o pacote neste aparelho (nenhum caminho de download disponível). Nada foi instalado.');
  }
  let lastErr = null;
  for (let i = 0; i < attempts.length; i += 1) {
    try {
      return await attempts[i]();
    } catch (err) {
      lastErr = err;
      const isLast = i === attempts.length - 1;
      if (isLast || (signal && signal.aborted) || !isTransportUnavailable(err)) break;
    }
  }
  throw sanitizeDownloadError(lastErr);
}

/** Baixa linhas paginadas da API oficial datasets-server do Hugging Face. */
export async function downloadRowsApi(pkg, { signal, onProgress, deps } = {}) {
  const api = pkg.rowsApi || {};
  const pageSize = 100;
  const rows = [];
  let offset = 0;
  let total = Number(api.total) || 0;
  for (;;) {
    const params = new URLSearchParams({
      dataset: api.dataset,
      config: api.config || 'default',
      split: api.split || 'train',
      offset: String(offset),
      length: String(pageSize)
    });
    // Mesmo caminho nativo sem CORS dos demais pacotes.
    const buffer = await downloadWithProgress(
      `https://datasets-server.huggingface.co/rows?${params}`,
      { signal, deps }
    );
    let payload;
    try {
      payload = JSON.parse(new TextDecoder('utf-8').decode(new Uint8Array(buffer)));
    } catch (err) {
      throw ptBrError('O servidor respondeu com dados inválidos ao baixar o pacote. Tente de novo mais tarde; se persistir, o servidor pode estar fora do ar.');
    }
    total = Number(payload.num_rows_total) || total;
    const page = Array.isArray(payload.rows) ? payload.rows : [];
    page.forEach((item) => { if (item && item.row) rows.push(item.row); });
    offset += page.length;
    if (onProgress) onProgress({ phase: 'download', received: rows.length, total });
    if (!page.length || (total && offset >= total) || rows.length >= MAX_RECORDS) break;
  }
  return rows;
}

/**
 * Baixa, verifica, extrai, normaliza e instala um pacote.
 * onProgress({phase:'download'|'extract'|'save', received, total})
 * Qualquer erro sai em pt-BR nomeando a causa provável — nunca mensagem
 * estrangeira crua ("Failed to fetch" etc.) nem URL.
 */
export async function installDataPackage(id, options = {}) {
  try {
    return await installDataPackageInternal(id, options);
  } catch (err) {
    throw sanitizeInstallError(err);
  }
}

async function installDataPackageInternal(id, { signal, onProgress } = {}) {
  const pkg = getDataPackageById(id);
  if (!pkg) throw new Error('Pacote desconhecido.');
  if (pkg.ebappId) return getDataPackageStatus(id);
  if (!pkg.downloadUrl && !pkg.files && !pkg.rowsApi) {
    throw new Error('Este pacote ainda não tem endereço de download configurado.');
  }

  if (onProgress) onProgress({ phase: 'download', received: 0, total: pkg.sizeBytes || 0 });
  let buffer = null;
  let rawRows = [];
  if (pkg.rowsApi) {
    rawRows = await downloadRowsApi(pkg, { signal, onProgress });
    buffer = new ArrayBuffer(0);
  } else if (Array.isArray(pkg.files) && pkg.files.length) {
    let totalBytes = 0;
    for (const file of pkg.files) {
      const fileBuffer = await downloadWithProgress(file.url, {
        signal,
        onProgress: (p) => { if (onProgress) onProgress({ phase: 'download', received: totalBytes + p.received, total: pkg.sizeBytes || p.total }); }
      });
      totalBytes += fileBuffer.byteLength;
      if (file.sha256) {
        const actual = await sha256Hex(fileBuffer);
        if (actual && actual.toLowerCase() !== String(file.sha256).toLowerCase()) {
          throw ptBrError('A verificação de integridade (SHA-256) falhou; o pacote não foi instalado. Tente baixar de novo.');
        }
      }
      const rows = await extractPackageRecords({ ...pkg, format: file.format || pkg.format }, fileBuffer);
      rows.forEach((row) => { if (row && typeof row === 'object') row._file = file.name || ''; });
      rawRows = rawRows.concat(rows);
    }
    buffer = new ArrayBuffer(totalBytes);
  } else {
    buffer = await downloadWithProgress(pkg.downloadUrl, {
      signal,
      onProgress: (p) => { if (onProgress) onProgress({ phase: 'download', ...p }); }
    });
    if (pkg.sha256) {
      const actual = await sha256Hex(buffer);
      if (actual && actual.toLowerCase() !== String(pkg.sha256).toLowerCase()) {
        throw ptBrError('A verificação de integridade (SHA-256) falhou; o pacote não foi instalado. Tente baixar de novo.');
      }
    }
    if (onProgress) onProgress({ phase: 'extract', received: buffer.byteLength, total: buffer.byteLength });
    rawRows = await extractPackageRecords(pkg, buffer);
  }
  const normalize = typeof pkg.normalize === 'function' ? pkg.normalize : (rows) => rows;
  const records = normalize(rawRows) || [];
  if (!records.length) {
    throw new Error('O pacote baixado não trouxe registros aproveitáveis; nada foi instalado.');
  }

  if (onProgress) onProgress({ phase: 'save', received: buffer.byteLength, total: buffer.byteLength });
  const ok = await putCacheRecord({
    key: cacheKey(id),
    category: CACHE_CATEGORY,
    title: pkg.title,
    url: pkg.downloadUrl || pkg.sourceUrl || '',
    kind: 'json',
    data: records,
    sizeBytes: buffer.byteLength,
    meta: {
      recordCount: records.length,
      version: pkg.version || '',
      license: pkg.license || '',
      credit: pkg.credit || '',
      installedAt: Date.now()
    }
  });
  if (!ok) throw new Error('Não foi possível salvar o pacote no aparelho (armazenamento indisponível ou cheio).');
  memoryCache.set(id, records);
  appLogger.info('DATA_PACKAGES', `Pacote ${id} instalado: ${records.length} registros.`);
  return getDataPackageStatus(id);
}

export async function removeDataPackage(id) {
  memoryCache.delete(id);
  return deleteCacheRecord(cacheKey(id));
}

/**
 * Registros normalizados de um pacote instalado (ou embutido).
 * Retorna null se não estiver instalado.
 */
export async function getDataPackageRecords(id) {
  if (memoryCache.has(id)) return memoryCache.get(id);
  const pkg = getDataPackageById(id);
  if (!pkg) return null;
  if (pkg.ebappId) {
    try {
      const payload = await loadEbAppJson(pkg.ebappId, 'dados');
      const rawRows = pkg.recordsPath && payload && Array.isArray(payload[pkg.recordsPath])
        ? payload[pkg.recordsPath]
        : payload;
      const normalize = typeof pkg.normalize === 'function' ? pkg.normalize : (rows) => rows;
      const records = normalize(rawRows) || [];
      if (!records.length) throw new Error('arquivo local sem registros');
      memoryCache.set(id, records);
      return records;
    } catch (err) {
      appLogger.warn('DATA_PACKAGES', `Falha ao ler módulo de Aplicações ${id}`, err);
      throw ptBrError(err && err.message ? err.message : ebappMissingMessage(pkg.ebappId));
    }
  }
  const rec = await getCacheRecord(cacheKey(id));
  if (!rec || !Array.isArray(rec.data)) return null;
  memoryCache.set(id, rec.data);
  return rec.data;
}

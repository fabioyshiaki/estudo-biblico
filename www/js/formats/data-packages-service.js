/**
 * Pacotes de dados opcionais baixáveis da internet (Semântica, Categorização e Tópicos).
 *
 * Arquitetura:
 * - O catálogo (data-packages-catalog.js) descreve cada pacote: URL oficial estável,
 *   tamanho aproximado, licença/crédito, formato e como normalizar os registros.
 * - Nada é baixado sem toque do usuário. Download com progresso e cancelar
 *   (AbortController), verificação SHA-256 quando o catálogo traz o hash,
 *   extração no aparelho (zip, gz, json, jsonl, tsv/csv) e gravação dos registros
 *   normalizados no IndexedDB (offline-cache, categoria "data-package").
 * - Depois de instalado, o uso é 100% offline. Remover apaga só o pacote.
 * - Pacotes pequenos/essenciais podem ir embutidos no build (campo `embeddedUrl`);
 *   nesse caso o serviço lê o arquivo local em vez de baixar.
 */

import { appLogger } from '../core/logger.js';
import {
  putCacheRecord,
  getCacheRecord,
  deleteCacheRecord,
  listCacheRecords,
  formatBytes
} from './offline-cache.js';
import { DATA_PACKAGES_CATALOG, getDataPackageById } from './data-packages-catalog.js';

export { formatBytes };

const CACHE_CATEGORY = 'data-package';
const CACHE_KEY_PREFIX = 'data-package:';
const MAX_PACKAGE_BYTES = 120 * 1024 * 1024; // teto de segurança por pacote
const MAX_RECORDS = 400000;

const memoryCache = new Map(); // id -> registros normalizados já lidos

function cacheKey(id) {
  return `${CACHE_KEY_PREFIX}${id}`;
}

export function listDataPackages() {
  return DATA_PACKAGES_CATALOG.slice();
}

export async function getDataPackageStatus(id) {
  const pkg = getDataPackageById(id);
  if (!pkg) return { id, installed: false, unknown: true };
  if (pkg.embeddedUrl) {
    return { id, installed: true, embedded: true, sizeBytes: pkg.sizeBytes || 0, recordCount: pkg.recordCount || 0 };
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
  records.forEach((rec) => {
    const id = String(rec.key || '').replace(CACHE_KEY_PREFIX, '');
    installed.set(id, {
      id,
      installed: true,
      sizeBytes: Number(rec.sizeBytes) || 0,
      savedAt: Number(rec.savedAt) || 0,
      recordCount: Number(rec.meta && rec.meta.recordCount) || 0,
      version: (rec.meta && rec.meta.version) || ''
    });
  });
  DATA_PACKAGES_CATALOG.forEach((pkg) => {
    if (pkg.embeddedUrl && !installed.has(pkg.id)) {
      installed.set(pkg.id, {
        id: pkg.id,
        installed: true,
        embedded: true,
        sizeBytes: pkg.sizeBytes || 0,
        recordCount: pkg.recordCount || 0
      });
    }
  });
  return installed;
}

async function sha256Hex(arrayBuffer) {
  if (!window.crypto || !window.crypto.subtle) return '';
  const digest = await window.crypto.subtle.digest('SHA-256', arrayBuffer);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

async function inflateRaw(bytes) {
  if (typeof DecompressionStream !== 'function') {
    throw new Error('Este aparelho não suporta descompactar o pacote (DecompressionStream indisponível).');
  }
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

async function gunzip(bytes) {
  if (typeof DecompressionStream !== 'function') {
    throw new Error('Este aparelho não suporta descompactar o pacote (DecompressionStream indisponível).');
  }
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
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
  let offset = view.getUint32(eocd + 16, true);
  const decoder = new TextDecoder('utf-8');
  const entries = new Map();
  for (let n = 0; n < total; n += 1) {
    if (view.getUint32(offset, true) !== 0x02014b50) break;
    const method = view.getUint16(offset + 10, true);
    const compressedSize = view.getUint32(offset + 20, true);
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

async function downloadWithProgress(url, { signal, onProgress } = {}) {
  const response = await fetch(url, { signal, credentials: 'omit' });
  if (!response.ok) {
    throw new Error(`O servidor respondeu ${response.status} ao baixar o pacote. Confira a internet e tente de novo.`);
  }
  const total = Number(response.headers.get('content-length')) || 0;
  if (!response.body || typeof response.body.getReader !== 'function') {
    const buffer = await response.arrayBuffer();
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
      throw new Error('Pacote maior que o limite de segurança do aplicativo; download interrompido.');
    }
    if (onProgress) onProgress({ received, total });
  }
  const out = new Uint8Array(received);
  let pos = 0;
  chunks.forEach((chunk) => { out.set(chunk, pos); pos += chunk.byteLength; });
  return out.buffer;
}

/** Baixa linhas paginadas da API oficial datasets-server do Hugging Face. */
async function downloadRowsApi(pkg, { signal, onProgress } = {}) {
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
    const response = await fetch(`https://datasets-server.huggingface.co/rows?${params}`, { signal, credentials: 'omit' });
    if (!response.ok) {
      throw new Error(`O servidor respondeu ${response.status} ao baixar o pacote. Confira a internet e tente de novo.`);
    }
    const payload = await response.json();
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
 */
export async function installDataPackage(id, { signal, onProgress } = {}) {
  const pkg = getDataPackageById(id);
  if (!pkg) throw new Error('Pacote desconhecido.');
  if (pkg.embeddedUrl) return getDataPackageStatus(id);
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
          throw new Error('A verificação de integridade (SHA-256) falhou; o pacote não foi instalado. Tente baixar de novo.');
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
        throw new Error('A verificação de integridade (SHA-256) falhou; o pacote não foi instalado. Tente baixar de novo.');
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
  if (pkg.embeddedUrl) {
    try {
      const response = await fetch(pkg.embeddedUrl);
      if (!response.ok) return null;
      const buffer = await response.arrayBuffer();
      const rawRows = await extractPackageRecords(pkg, buffer);
      const normalize = typeof pkg.normalize === 'function' ? pkg.normalize : (rows) => rows;
      const records = normalize(rawRows) || [];
      memoryCache.set(id, records);
      return records;
    } catch (err) {
      appLogger.warn('DATA_PACKAGES', `Falha ao ler pacote embutido ${id}`, err);
      return null;
    }
  }
  const rec = await getCacheRecord(cacheKey(id));
  if (!rec || !Array.isArray(rec.data)) return null;
  memoryCache.set(id, rec.data);
  return rec.data;
}

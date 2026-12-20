/**
 * Índice de Versículos do livro (Fase 3, lote F3-6,
 * 19/12/2026): cache IndexedDB próprio
 * (gobible_book_verse_index_v1, chaveado por caminho do
 * livro + impressão do arquivo) e varredura incremental
 * cancelável em lotes pequenos, lendo o PDF/EPUB somente
 * leitura pelas rotas já existentes. PDF escaneado sem
 * camada de texto NÃO dispara OCR aqui: o índice declara o
 * estado vazio e orienta ao Organizador (OCR local).
 * Nenhum arquivo original é modificado.
 */
import { createVerseIndexAccumulator } from '../domain/book-verse-index-parser.js';
import { loadEpubChapter } from './library-service.js';
import { getPdfPageTextLayout } from './library-pdf-ocr-service.js';

const DB_NAME = 'gobible_book_verse_index_v1';
const STORE = 'indexes';
const BATCH_UNITS = 5;

let dbPromise = null;
function openDb() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('Armazenamento do índice de versículos indisponível neste aparelho.'));
      return;
    }
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) {
        db.createObjectStore(STORE, { keyPath: 'key' });
      }
    };
    req.onsuccess = () => {
      const db = req.result;
      // Fecha se outra instância (tela dividida) pedir upgrade de versão.
      db.onversionchange = () => { try { db.close(); } catch (e) { /* noop */ } dbPromise = null; };
      resolve(db);
    };
    req.onblocked = () => { dbPromise = null; reject(new Error('Banco local bloqueado por outra instância do aplicativo.')); };
    req.onerror = () => reject(new Error('Não foi possível abrir o banco do índice de versículos.'));
  });
  return dbPromise;
}

function tx(mode, run) {
  return openDb().then((db) => new Promise((resolve, reject) => {
    const transaction = db.transaction(STORE, mode);
    const store = transaction.objectStore(STORE);
    let result;
    try { result = run(store); } catch (err) { reject(err); return; }
    transaction.oncomplete = () => resolve(result && result._value);
    transaction.onerror = () => reject(new Error('Falha ao gravar/ler o índice de versículos.'));
    if (result && typeof result === 'object' && 'onsuccess' in result) {
      result.onsuccess = () => { result._value = result.result; };
      result.onerror = () => reject(new Error('Falha ao ler o índice de versículos.'));
    }
  }));
}

/**
 * Impressão do arquivo para invalidar cache velho: tamanho/
 * data quando o catálogo os traz; senão total de páginas/
 * capítulos + título. Mudou a impressão, reindexa.
 */
export function bookVerseIndexFingerprint(book) {
  const b = book || {};
  return [
    String(b.format || '').toLowerCase(),
    Number(b.sizeBytes || b.fileSize || b.size) || 0,
    Number(b.mtime || b.modifiedAt || b.lastModified) || 0,
    Number(b.totalPages) || 0,
    Number(b.totalChapters) || 0,
    String(b.title || b.fileName || '')
  ].join('|');
}

export async function getCachedVerseIndex(book) {
  if (!book || !book.path) return null;
  const found = await tx('readonly', (store) => store.get(String(book.path)))
    .catch(() => null);
  if (!found) return null;
  if (found.fingerprint !== bookVerseIndexFingerprint(book)) return null;
  return found;
}

export async function saveVerseIndex(book, record) {
  if (!book || !book.path || !record) return null;
  const toSave = {
    key: String(book.path),
    path: String(book.path),
    fingerprint: bookVerseIndexFingerprint(book),
    format: String(book.format || '').toLowerCase(),
    complete: Boolean(record.complete),
    scannedUnits: Math.max(0, Math.trunc(Number(record.scannedUnits) || 0)),
    totalUnits: Math.max(0, Math.trunc(Number(record.totalUnits) || 0)),
    emptyTextUnits: Math.max(0, Math.trunc(Number(record.emptyTextUnits) || 0)),
    index: record.index || { byBook: [], totalRefs: 0, totalHits: 0, booksCount: 0 },
    updatedAt: Date.now()
  };
  await tx('readwrite', (store) => store.put(toSave)).catch(() => null);
  return toSave;
}

export async function clearVerseIndex(book) {
  if (!book || !book.path) return false;
  await tx('readwrite', (store) => store.delete(String(book.path)))
    .catch(() => null);
  return true;
}

/** Texto de uma página do PDF (camada digital/cache, sem OCR novo). */
export async function readPdfPageText(path, pageNumber) {
  const layout = await getPdfPageTextLayout(path, pageNumber, {
    useOcrFallback: false
  }).catch(() => null);
  if (!layout) return '';
  if (typeof layout.text === 'string' && layout.text.trim()) {
    return layout.text;
  }
  const boxes = Array.isArray(layout.boxes) ? layout.boxes : [];
  const sorted = boxes
    .map((b) => ({
      text: String((b && (b.text || b.t)) || '').trim(),
      x: Number(b && b.x) || 0,
      y: Number(b && b.y) || 0
    }))
    .filter((b) => b.text)
    .sort((a, b) => (Math.abs(a.y - b.y) > 0.008 ? a.y - b.y : a.x - b.x));
  let out = '';
  let lastY = null;
  for (const box of sorted) {
    if (lastY !== null && Math.abs(box.y - lastY) > 0.008) out += '\n';
    else if (out) out += ' ';
    out += box.text;
    lastY = box.y;
  }
  return out;
}

function stripHtmlToText(html) {
  return String(html || '')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<\/(p|div|li|h[1-6]|tr|blockquote)>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/[ \t]+/g, ' ');
}

/** Texto + título de um capítulo do EPUB. */
export async function readEpubChapterText(path, chapterIndex) {
  const ch = await loadEpubChapter(path, chapterIndex).catch(() => null);
  if (!ch) return { text: '', title: '' };
  return {
    text: stripHtmlToText(ch.html || ch.text || ''),
    title: String(ch.title || '').trim()
  };
}

const yieldToUi = () => new Promise((resolve) => { setTimeout(resolve, 0); });

/**
 * Varredura incremental cancelável.
 * Entrada: { book, isPdf, totalUnits, resume (registro parcial
 * do cache ou null), onProgress, isCancelled }.
 * Saída: registro { complete, scannedUnits, totalUnits,
 * emptyTextUnits, index } — também salvo no cache (parcial
 * inclusive, para retomar de onde parou).
 * Erro de leitura de uma página/capítulo conta como unidade
 * sem texto; nunca derruba a varredura inteira.
 */
export async function scanBookVerseIndex({
  book, isPdf, totalUnits, resume = null, onProgress = null, isCancelled = null
} = {}) {
  const total = Math.max(0, Math.trunc(Number(totalUnits) || 0));
  const acc = createVerseIndexAccumulator();
  let scanned = 0;
  let emptyTextUnits = 0;
  if (resume && resume.index && Number(resume.scannedUnits) > 0
      && Number(resume.totalUnits) === total) {
    acc.restore(resume.index);
    scanned = Math.min(total, Math.trunc(Number(resume.scannedUnits) || 0));
    emptyTextUnits = Math.max(0, Math.trunc(Number(resume.emptyTextUnits) || 0));
  }

  const cancelled = () => typeof isCancelled === 'function' && isCancelled();
  let complete = scanned >= total && total > 0;

  while (scanned < total && !cancelled()) {
    const batchEnd = Math.min(total, scanned + BATCH_UNITS);
    for (let unit = scanned; unit < batchEnd; unit += 1) {
      if (cancelled()) break;
      let text = '';
      let label = '';
      if (isPdf) {
        text = await readPdfPageText(book.path, unit + 1);
        label = `p. ${unit + 1}`;
      } else {
        const ch = await readEpubChapterText(book.path, unit);
        text = ch.text;
        label = ch.title ? `cap. ${unit + 1}` : `cap. ${unit + 1}`;
      }
      if (!String(text || '').trim()) emptyTextUnits += 1;
      acc.add(text, {
        kind: isPdf ? 'page' : 'chapter',
        index: unit,
        label
      });
      scanned = unit + 1;
    }
    complete = scanned >= total;
    const partial = {
      complete,
      scannedUnits: scanned,
      totalUnits: total,
      emptyTextUnits,
      index: acc.snapshot('biblical')
    };
    if (typeof onProgress === 'function') onProgress(partial);
    await saveVerseIndex(book, partial);
    if (!complete) await yieldToUi();
  }

  const record = {
    complete: scanned >= total && total > 0,
    scannedUnits: scanned,
    totalUnits: total,
    emptyTextUnits,
    index: acc.snapshot('biblical')
  };
  await saveVerseIndex(book, record);
  return record;
}

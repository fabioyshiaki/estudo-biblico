/**
 * Armazenamento dedicado de checkpoints para Leitura Integral de Livros (Notebook v2).
 * - Usa IndexedDB próprio (`estudo_biblico_ai_book_jobs_v1`), separado de
 *   `estudo_biblico_ai_notebooks_v1`, para nunca inflar o backup do Google Drive.
 * - Salva a extração local (PDF/OCR ou EPUB) e cada parte Map concluída de forma atômica,
 *   permitindo retomar exatamente de onde parou caso o WebView seja encerrado pelo Android
 *   ou ocorra queda de rede em segundo plano.
 */

const DB_NAME = 'estudo_biblico_ai_book_jobs_v1';
const DB_VERSION = 1;
const STORE_NAME = 'book_jobs';
const LAST_META_KEY = 'estudo_biblico_ai_book_job_last_v1';
const DEFAULT_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000; // 7 dias

let dbPromise = null;

function openJobsDb() {
  if (typeof indexedDB === 'undefined') {
    return Promise.resolve(null);
  }
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = (ev) => {
        const db = ev.target.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: 'id' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => {
        dbPromise = null;
        resolve(null);
      };
    } catch (err) {
      dbPromise = null;
      resolve(null);
    }
  });
  return dbPromise;
}

function hashShort(raw) {
  const str = String(raw || '');
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}

function dispatchJobEvent(detail = {}) {
  if (typeof window === 'undefined') return;
  try {
    window.dispatchEvent(new CustomEvent('eb-notebook-book-job-updated', { detail }));
  } catch (err) {
    // ignora
  }
}

function writeLastMetaSafe(meta) {
  if (typeof localStorage === 'undefined') return;
  try {
    if (!meta) {
      localStorage.removeItem(LAST_META_KEY);
      return;
    }
    localStorage.setItem(LAST_META_KEY, JSON.stringify(meta));
  } catch (err) {
    // ignora cota de localStorage
  }
}

export function getLastBookJobMeta() {
  if (typeof localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem(LAST_META_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch (err) {
    return null;
  }
}

export function buildBookJobId(notebookId, bookPath, startPage = 1, endPage = 0) {
  const key = [
    String(notebookId || 'global').trim(),
    String(bookPath || '').trim(),
    Math.max(1, Math.trunc(Number(startPage) || 1)),
    Math.max(0, Math.trunc(Number(endPage) || 0))
  ].join('|');
  return `bkjob_${hashShort(key)}`;
}

export function summarizeBookJob(job) {
  if (!job || typeof job !== 'object') return null;
  const completedCount = Array.isArray(job.completedParts) ? job.completedParts.length : 0;
  const totalParts = Math.max(0, Number(job.totalParts) || 0);
  return {
    id: String(job.id || ''),
    notebookId: String(job.notebookId || ''),
    status: String(job.status || 'interrupted'),
    bookTitle: String((job.book && (job.book.title || job.book.fileName)) || 'Livro'),
    bookPath: String((job.book && job.book.path) || ''),
    format: String((job.book && job.book.format) || ''),
    spanLabel: String(job.spanLabel || ''),
    extractionDone: Boolean(job.extractionDone),
    unitsCount: Array.isArray(job.units) ? job.units.length : 0,
    completedCount,
    totalParts,
    tokensUsed: Math.max(0, Number(job.tokensUsed) || 0),
    lastInstance: job.lastInstance === 'pro' ? 'pro' : 'free',
    lastError: String(job.lastError || ''),
    createdAt: Number(job.createdAt) || Date.now(),
    updatedAt: Number(job.updatedAt) || Date.now()
  };
}

export async function saveBookJobCheckpoint(job) {
  if (!job || !job.id) return false;
  const payload = {
    ...job,
    updatedAt: Date.now()
  };

  writeLastMetaSafe(summarizeBookJob(payload));

  const db = await openJobsDb();
  if (!db) {
    dispatchJobEvent({ action: 'saved', jobId: payload.id, status: payload.status });
    return false;
  }

  const writeRecord = (record) => new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(record);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
      tx.onabort = () => resolve(false);
    } catch (err) {
      resolve(false);
    }
  });

  let ok = await writeRecord(payload);
  if (!ok && Array.isArray(payload.units) && payload.units.length > 0) {
    // Fallback de segurança caso o dispositivo esteja com espaço muito apertado:
    // preserva ao menos o progresso dos blocos já sintetizados.
    const slim = { ...payload, units: [], extractionDone: false };
    ok = await writeRecord(slim);
  }

  dispatchJobEvent({ action: 'saved', jobId: payload.id, status: payload.status });
  return ok;
}

export async function getBookJob(jobId) {
  if (!jobId) return null;
  const db = await openJobsDb();
  if (!db) return null;

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(String(jobId));
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => resolve(null);
    } catch (err) {
      resolve(null);
    }
  });
}

export async function listPendingBookJobs({ notebookId = '' } = {}) {
  const db = await openJobsDb();
  if (!db) return [];

  const all = await new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).getAll();
      req.onsuccess = () => resolve(Array.isArray(req.result) ? req.result : []);
      req.onerror = () => resolve([]);
    } catch (err) {
      resolve([]);
    }
  });

  const targetNb = String(notebookId || '').trim();
  const filtered = all
    .filter((j) => j && j.id && j.status !== 'completed')
    .filter((j) => (!targetNb || !j.notebookId || j.notebookId === targetNb))
    .sort((a, b) => (Number(b.updatedAt) || 0) - (Number(a.updatedAt) || 0));

  return filtered.map((j) => summarizeBookJob(j)).filter(Boolean);
}

export async function deleteBookJob(jobId) {
  if (!jobId) return false;
  const last = getLastBookJobMeta();
  if (last && last.id === String(jobId)) {
    writeLastMetaSafe(null);
  }

  const db = await openJobsDb();
  if (!db) {
    dispatchJobEvent({ action: 'deleted', jobId: String(jobId) });
    return false;
  }

  const ok = await new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(String(jobId));
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
      tx.onabort = () => resolve(false);
    } catch (err) {
      resolve(false);
    }
  });

  dispatchJobEvent({ action: 'deleted', jobId: String(jobId) });
  return ok;
}

export async function pruneExpiredBookJobs(maxAgeMs = DEFAULT_MAX_AGE_MS) {
  const db = await openJobsDb();
  if (!db) return 0;

  const cutoff = Date.now() - Math.max(60000, Number(maxAgeMs) || DEFAULT_MAX_AGE_MS);
  const all = await new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).getAll();
      req.onsuccess = () => resolve(Array.isArray(req.result) ? req.result : []);
      req.onerror = () => resolve([]);
    } catch (err) {
      resolve([]);
    }
  });

  let removed = 0;
  for (const j of all) {
    if (j && j.id && (Number(j.updatedAt) || 0) < cutoff) {
      await deleteBookJob(j.id);
      removed++;
    }
  }
  return removed;
}

// FIM gemini-notebook-job-store.js

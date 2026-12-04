/**
 * Armazenamento local dos Cadernos de Estudo (Notebook da área IA).
 * Usa IndexedDB (`estudo_biblico_ai_notebooks_v1`) para comportar fontes extensas
 * (capítulos bíblicos, comentários, verbetes, trechos de PDF/EPUB da Biblioteca e notas)
 * sem estourar a cota do localStorage, com fallback automático em localStorage.
 */

const DB_NAME = 'estudo_biblico_ai_notebooks_v1';
const DB_VERSION = 1;
const STORE_NAME = 'notebooks';
const FALLBACK_KEY = 'estudo_biblico_ai_notebooks_fallback_v1';
const ACTIVE_ID_KEY = 'estudo_biblico_ai_active_notebook_v1';

const MAX_SOURCE_CHARS = 180000;
const MAX_MESSAGES_PER_NOTEBOOK = 60;
const MAX_NOTES_PER_NOTEBOOK = 80;
const VALID_SOURCE_TYPES = new Set(['text', 'bible', 'commentary', 'dictionary', 'library']);

let dbPromise = null;

function generateId(prefix = 'nb') {
  const rand = Math.random().toString(36).slice(2, 7);
  return `${prefix}_${Date.now()}_${rand}`;
}

function normalizeSource(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const rawContent = String(src.content || '').trim();
  const content = rawContent.length > MAX_SOURCE_CHARS
    ? rawContent.slice(0, MAX_SOURCE_CHARS).trim()
    : rawContent;
  const type = VALID_SOURCE_TYPES.has(src.type) ? src.type : 'text';

  return {
    id: String(src.id || generateId('src')),
    type,
    title: String(src.title || 'Fonte sem título').trim().slice(0, 180) || 'Fonte sem título',
    subtitle: String(src.subtitle || '').trim().slice(0, 220),
    content,
    enabled: src.enabled !== false,
    charCount: content.length,
    addedAt: Number(src.addedAt) || Date.now(),
    meta: src.meta && typeof src.meta === 'object' ? { ...src.meta } : {}
  };
}

function normalizeNote(raw) {
  const n = raw && typeof raw === 'object' ? raw : {};
  return {
    id: String(n.id || generateId('note')),
    title: String(n.title || 'Nota salva').trim().slice(0, 180) || 'Nota salva',
    kind: String(n.kind || 'custom').trim().slice(0, 40) || 'custom',
    content: String(n.content || '').trim(),
    sourceCount: Number(n.sourceCount) || 0,
    modelId: String(n.modelId || '').trim(),
    createdAt: Number(n.createdAt) || Date.now()
  };
}

function normalizeMessage(raw) {
  const m = raw && typeof raw === 'object' ? raw : {};
  return {
    id: String(m.id || generateId('msg')),
    role: m.role === 'user' ? 'user' : 'model',
    text: String(m.text || '').trim(),
    modelId: String(m.modelId || '').trim(),
    studioKind: String(m.studioKind || '').trim(),
    usedSourceCount: Number(m.usedSourceCount) || 0,
    timestamp: Number(m.timestamp) || Date.now()
  };
}

function normalizeNotebook(raw) {
  const nb = raw && typeof raw === 'object' ? raw : {};
  const now = Date.now();
  const sources = Array.isArray(nb.sources)
    ? nb.sources.map(normalizeSource).filter((s) => s.content.length > 0)
    : [];
  const notes = Array.isArray(nb.notes)
    ? nb.notes.map(normalizeNote).filter((n) => n.content.length > 0).slice(0, MAX_NOTES_PER_NOTEBOOK)
    : [];
  const messages = Array.isArray(nb.messages)
    ? nb.messages.map(normalizeMessage).filter((m) => m.text.length > 0).slice(-MAX_MESSAGES_PER_NOTEBOOK)
    : [];

  return {
    id: String(nb.id || generateId('nb')),
    title: String(nb.title || 'Novo Caderno').trim().slice(0, 140) || 'Novo Caderno',
    description: String(nb.description || '').trim().slice(0, 320),
    createdAt: Number(nb.createdAt) || now,
    updatedAt: Number(nb.updatedAt) || now,
    sources,
    notes,
    messages
  };
}

// ============================================================================
// CAMADA DE PERSISTÊNCIA (INDEXEDDB + FALLBACK LOCALSTORAGE)
// ============================================================================

function readFallbackList() {
  try {
    const raw = window.localStorage.getItem(FALLBACK_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.map(normalizeNotebook) : [];
  } catch (err) {
    return [];
  }
}

function writeFallbackList(list) {
  try {
    window.localStorage.setItem(FALLBACK_KEY, JSON.stringify(Array.isArray(list) ? list : []));
  } catch (err) {
    // Ignora falha de cota no fallback
  }
}

function openNotebookDb() {
  if (typeof window === 'undefined' || !window.indexedDB) {
    return Promise.resolve(null);
  }
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve) => {
    try {
      const req = window.indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = (ev) => {
        const db = ev.target.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: 'id' });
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

async function idbGetAll() {
  const db = await openNotebookDb();
  if (!db) return readFallbackList();

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).getAll();
      req.onsuccess = () => {
        const rows = Array.isArray(req.result) ? req.result.map(normalizeNotebook) : [];
        resolve(rows);
      };
      req.onerror = () => resolve(readFallbackList());
    } catch (err) {
      resolve(readFallbackList());
    }
  });
}

async function idbGetOne(id) {
  if (!id) return null;
  const db = await openNotebookDb();
  if (!db) {
    return readFallbackList().find((n) => n.id === id) || null;
  }

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(id);
      req.onsuccess = () => resolve(req.result ? normalizeNotebook(req.result) : null);
      req.onerror = () => resolve(readFallbackList().find((n) => n.id === id) || null);
    } catch (err) {
      resolve(readFallbackList().find((n) => n.id === id) || null);
    }
  });
}

async function idbPut(notebook) {
  const clean = normalizeNotebook(notebook);
  const db = await openNotebookDb();
  if (!db) {
    const all = readFallbackList().filter((n) => n.id !== clean.id);
    all.unshift(clean);
    writeFallbackList(all);
    return clean;
  }

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(clean);
      tx.oncomplete = () => resolve(clean);
      tx.onerror = () => {
        const all = readFallbackList().filter((n) => n.id !== clean.id);
        all.unshift(clean);
        writeFallbackList(all);
        resolve(clean);
      };
    } catch (err) {
      resolve(clean);
    }
  });
}

async function idbDelete(id) {
  if (!id) return;
  const db = await openNotebookDb();
  if (!db) {
    writeFallbackList(readFallbackList().filter((n) => n.id !== id));
    return;
  }

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch (err) {
      resolve();
    }
  });
}

// ============================================================================
// API PÚBLICA DE CADERNOS, FONTES, MENSAGENS E NOTAS
// ============================================================================

export function getActiveNotebookId() {
  try {
    return String(window.localStorage.getItem(ACTIVE_ID_KEY) || '').trim();
  } catch (err) {
    return '';
  }
}

export function setActiveNotebookId(id) {
  try {
    const clean = String(id || '').trim();
    if (clean) window.localStorage.setItem(ACTIVE_ID_KEY, clean);
    else window.localStorage.removeItem(ACTIVE_ID_KEY);
  } catch (err) {
    // Ignora falha de cota
  }
}

export async function listNotebooks() {
  const all = await idbGetAll();
  return all.sort((a, b) => (Number(b.updatedAt) || 0) - (Number(a.updatedAt) || 0));
}

export async function getNotebook(id) {
  return idbGetOne(id);
}

export async function createNotebook({ title = 'Novo Caderno', description = '' } = {}) {
  const now = Date.now();
  const nb = normalizeNotebook({
    id: generateId('nb'),
    title: String(title || '').trim() || 'Novo Caderno',
    description: String(description || '').trim(),
    createdAt: now,
    updatedAt: now,
    sources: [],
    notes: [],
    messages: []
  });
  await idbPut(nb);
  setActiveNotebookId(nb.id);
  return nb;
}

export async function updateNotebook(id, partial = {}) {
  const cur = await idbGetOne(id);
  if (!cur) return null;
  const next = normalizeNotebook({
    ...cur,
    ...(partial && typeof partial === 'object' ? partial : {}),
    id: cur.id,
    createdAt: cur.createdAt,
    updatedAt: Date.now()
  });
  return idbPut(next);
}

export async function deleteNotebook(id) {
  await idbDelete(id);
  if (getActiveNotebookId() === id) {
    setActiveNotebookId('');
  }
}

export async function addSourceToNotebook(notebookId, rawSource) {
  const cur = await idbGetOne(notebookId);
  if (!cur) throw new Error('Caderno não encontrado.');
  const src = normalizeSource(rawSource);
  if (!src.content) throw new Error('A fonte não contém texto para ser adicionada.');

  const next = normalizeNotebook({
    ...cur,
    sources: [src, ...cur.sources],
    updatedAt: Date.now()
  });
  return idbPut(next);
}

export async function toggleNotebookSource(notebookId, sourceId, enabled) {
  const cur = await idbGetOne(notebookId);
  if (!cur) return null;
  const nextSources = cur.sources.map((s) => (
    s.id === sourceId ? { ...s, enabled: Boolean(enabled) } : s
  ));
  return idbPut({
    ...cur,
    sources: nextSources,
    updatedAt: Date.now()
  });
}

export async function updateNotebookSource(notebookId, sourceId, partial = {}) {
  const cur = await idbGetOne(notebookId);
  if (!cur) return null;
  const nextSources = cur.sources.map((s) => (
    s.id === sourceId ? normalizeSource({ ...s, ...partial, id: s.id, addedAt: s.addedAt }) : s
  ));
  return idbPut({
    ...cur,
    sources: nextSources,
    updatedAt: Date.now()
  });
}

export async function removeNotebookSource(notebookId, sourceId) {
  const cur = await idbGetOne(notebookId);
  if (!cur) return null;
  return idbPut({
    ...cur,
    sources: cur.sources.filter((s) => s.id !== sourceId),
    updatedAt: Date.now()
  });
}

export async function appendNotebookMessages(notebookId, newMessages = []) {
  const cur = await idbGetOne(notebookId);
  if (!cur) return null;
  const cleanAdd = (Array.isArray(newMessages) ? newMessages : [newMessages])
    .map(normalizeMessage)
    .filter((m) => m.text.length > 0);
  const merged = [...cur.messages, ...cleanAdd].slice(-MAX_MESSAGES_PER_NOTEBOOK);
  return idbPut({
    ...cur,
    messages: merged,
    updatedAt: Date.now()
  });
}

export async function clearNotebookMessages(notebookId) {
  const cur = await idbGetOne(notebookId);
  if (!cur) return null;
  return idbPut({
    ...cur,
    messages: [],
    updatedAt: Date.now()
  });
}

export async function addNotebookNote(notebookId, rawNote) {
  const cur = await idbGetOne(notebookId);
  if (!cur) return null;
  const note = normalizeNote(rawNote);
  if (!note.content) return cur;
  const nextNotes = [note, ...cur.notes].slice(0, MAX_NOTES_PER_NOTEBOOK);
  return idbPut({
    ...cur,
    notes: nextNotes,
    updatedAt: Date.now()
  });
}

export async function deleteNotebookNote(notebookId, noteId) {
  const cur = await idbGetOne(notebookId);
  if (!cur) return null;
  return idbPut({
    ...cur,
    notes: cur.notes.filter((n) => n.id !== noteId),
    updatedAt: Date.now()
  });
}

// ============================================================================
// EXPORTAÇÃO (MARKDOWN / JSON) E IMPORTAÇÃO DE BACKUP
// ============================================================================

export function exportNotebookToMarkdown(notebook) {
  const nb = normalizeNotebook(notebook);
  const lines = [
    `# ${nb.title}`,
    nb.description ? `> ${nb.description}` : '',
    `> Exportado em: ${new Date().toLocaleString('pt-BR')} • Fontes: ${nb.sources.length} • Notas: ${nb.notes.length}`,
    ''
  ];

  if (nb.sources.length) {
    lines.push('## Fontes do Caderno', '');
    nb.sources.forEach((s, idx) => {
      lines.push(`### [Fonte ${idx + 1}] ${s.title}${s.subtitle ? ` (${s.subtitle})` : ''}`);
      lines.push(`- Tipo: ${s.type} • Ativa: ${s.enabled ? 'Sim' : 'Não'} • ${s.charCount} caracteres`);
      lines.push('');
    });
  }

  if (nb.notes.length) {
    lines.push('## Notas Salvas', '');
    for (const n of nb.notes) {
      lines.push(`### ${n.title}`);
      lines.push(n.content);
      lines.push('', '---', '');
    }
  }

  if (nb.messages.length) {
    lines.push('## Conversas Ancoradas nas Fontes', '');
    for (const m of nb.messages) {
      lines.push(m.role === 'user' ? '### Pergunta' : `### Resposta (${m.modelId || 'IA'})`);
      lines.push(m.text);
      lines.push('', '---', '');
    }
  }

  return lines.filter((x) => x !== null && x !== undefined).join('\n').trim() + '\n';
}

export function exportNotebookToJson(notebook) {
  const nb = normalizeNotebook(notebook);
  return JSON.stringify({
    schema: 'estudo_biblico_notebook_v1',
    exportedAt: new Date().toISOString(),
    notebook: nb
  }, null, 2);
}

export async function importNotebookFromJson(rawJsonText) {
  let parsed;
  try {
    parsed = JSON.parse(String(rawJsonText || ''));
  } catch (err) {
    throw new Error('Arquivo JSON inválido para importação de caderno.');
  }

  const candidate = (parsed && parsed.notebook && typeof parsed.notebook === 'object')
    ? parsed.notebook
    : parsed;

  if (!candidate || typeof candidate !== 'object' || (!candidate.title && !Array.isArray(candidate.sources))) {
    throw new Error('O JSON não corresponde a um caderno exportado do Estudo Bíblico Digital.');
  }

  const now = Date.now();
  const cloned = normalizeNotebook({
    ...candidate,
    id: generateId('nb'),
    title: `${String(candidate.title || 'Caderno Importado').trim()}`,
    createdAt: now,
    updatedAt: now
  });

  await idbPut(cloned);
  setActiveNotebookId(cloned.id);
  return cloned;
}

// FIM gemini-notebook-store.js

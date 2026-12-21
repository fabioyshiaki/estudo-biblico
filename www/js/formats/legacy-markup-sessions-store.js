/**
 * Compatibilidade de dados salvos da ferramenta de criação de módulos
 * removida em 21/12/2026 por ordem do Fabio. A tela e o motor saíram,
 * mas as sessões de marcação por cores já gravadas no tablet não são
 * apagadas: este arquivo só exporta/importa o snapshot no backup
 * consolidado, com o mesmo banco, a mesma chave de lápides e o mesmo
 * campo `myswordMarkupSessions` de antes.
 */

const DB_NAME = 'estudo_biblico_msb_markup_v1';
const DB_VERSION = 1;
const STORE_SESSIONS = 'sessions';
const TOMBSTONE_KEY = 'estudo_biblico_msb_markup_tombstones_v1';

let dbPromise = null;

function readSessionTombstones() {
  try {
    const parsed = JSON.parse(window.localStorage.getItem(TOMBSTONE_KEY) || '[]');
    return Array.isArray(parsed) ? parsed.filter((t) => t && t.id && Number(t.deletedAt) > 0) : [];
  } catch (err) { return []; }
}
function writeSessionTombstones(list) {
  try {
    const byId = new Map();
    for (const t of Array.isArray(list) ? list : []) {
      if (!t || !t.id) continue;
      const prev = byId.get(String(t.id));
      if (!prev || Number(t.deletedAt) > Number(prev.deletedAt)) byId.set(String(t.id), t);
    }
    const clean = [...byId.values()].sort((a, b) => Number(b.deletedAt) - Number(a.deletedAt)).slice(0, 1000);
    window.localStorage.setItem(TOMBSTONE_KEY, JSON.stringify(clean));
    return clean;
  } catch (err) { return Array.isArray(list) ? list : []; }
}


function openMarkupDb() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB indisponível neste ambiente.'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = (ev) => {
      const db = ev.target.result;
      if (!db.objectStoreNames.contains(STORE_SESSIONS)) {
        const store = db.createObjectStore(STORE_SESSIONS, { keyPath: 'id' });
        store.createIndex('by_updated', 'updatedAt', { unique: false });
        store.createIndex('by_file', 'filePath', { unique: false });
      }
    };
    req.onsuccess = () => {
      const db = req.result;
      // Fecha se outra instância (tela dividida) pedir upgrade de versão.
      db.onversionchange = () => { try { db.close(); } catch (e) { /* noop */ } dbPromise = null; };
      resolve(db);
    };
    req.onblocked = () => { dbPromise = null; reject(new Error('Banco local bloqueado por outra instância do aplicativo.')); };
    req.onerror = () => reject(req.error || new Error('Erro ao abrir banco de sessões salvas.'));
  });
  return dbPromise;
}

async function saveMarkupSession(session) {
  if (!session || !session.id) return false;
  const db = await openMarkupDb();
  const payload = {
    ...session,
    updatedAt: Number(session.updatedAt) > 0 && session.__preserveUpdatedAt ? Number(session.updatedAt) : Date.now()
  };
  delete payload.__preserveUpdatedAt;
  writeSessionTombstones(readSessionTombstones().filter((t) => String(t.id) !== String(session.id)));
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_SESSIONS, 'readwrite');
    tx.objectStore(STORE_SESSIONS).put(payload);
    tx.oncomplete = () => resolve(true);
    tx.onerror = () => reject(tx.error || new Error('Falha ao salvar sessão de marcação.'));
  });
}

async function deleteMarkupSession(id) {
  if (!id) return false;
  writeSessionTombstones([...readSessionTombstones(), { id: String(id), deletedAt: Date.now() }]);
  const db = await openMarkupDb();
  return new Promise((resolve) => {
    const tx = db.transaction(STORE_SESSIONS, 'readwrite');
    tx.objectStore(STORE_SESSIONS).delete(String(id));
    tx.oncomplete = () => resolve(true);
    tx.onerror = () => resolve(false);
  });
}

export async function exportMarkupSessionsSnapshot() {
  const db = await openMarkupDb().catch(() => null);
  let sessions = [];
  if (db) {
    sessions = await new Promise((resolve) => {
      const tx = db.transaction(STORE_SESSIONS, 'readonly');
      const req = tx.objectStore(STORE_SESSIONS).getAll();
      req.onsuccess = () => resolve(Array.isArray(req.result) ? req.result : []);
      req.onerror = () => resolve([]);
    });
  }
  const tombstones = readSessionTombstones();
  const tombById = new Map(tombstones.map((t) => [String(t.id), Number(t.deletedAt) || 0]));
  return {
    schema: 'estudo_biblico_msb_markup_v1',
    exportedAt: Date.now(),
    sessions: sessions.filter((x) => x && x.id && (Number(x.updatedAt) || 0) > (tombById.get(String(x.id)) || 0)),
    tombstones
  };
}

export async function importMarkupSessionsSnapshot(snapshot) {
  if (!snapshot || typeof snapshot !== 'object') return 0;
  const incoming = Array.isArray(snapshot.sessions) ? snapshot.sessions : [];
  const tombstones = writeSessionTombstones([
    ...readSessionTombstones(),
    ...(Array.isArray(snapshot.tombstones) ? snapshot.tombstones : [])
  ]);
  const tombById = new Map(tombstones.map((t) => [String(t.id), Number(t.deletedAt) || 0]));
  const currentSnap = await exportMarkupSessionsSnapshot().catch(() => ({ sessions: [] }));
  const byId = new Map();
  for (const item of [...currentSnap.sessions, ...incoming]) {
    if (!item || !item.id) continue;
    const prev = byId.get(String(item.id));
    if (!prev || (Number(item.updatedAt) || 0) > (Number(prev.updatedAt) || 0)) byId.set(String(item.id), item);
  }
  let written = 0;
  for (const item of byId.values()) {
    if ((Number(item.updatedAt) || 0) <= (tombById.get(String(item.id)) || 0)) {
      await deleteMarkupSession(item.id).catch(() => false);
      continue;
    }
    await saveMarkupSession({ ...item, __preserveUpdatedAt: true }).catch(() => false);
    written++;
  }
  // Sessões só do backup suprimidas por lápide também saem do banco.
  for (const item of incoming) {
    if (item && item.id && (Number(item.updatedAt) || 0) <= (tombById.get(String(item.id)) || 0)) {
      await deleteMarkupSession(item.id).catch(() => false);
    }
  }
  return written;
}

// FIM legacy-markup-sessions-store.js

/**
 * Estantes e Coleções Temáticas da Biblioteca (Fase 3,
 * lotes F3-7/F3-8, 19/12/2026): banco IndexedDB próprio
 * (gobible_library_shelves_v1). Regra de ouro: nenhum
 * arquivo é movido, copiado ou renomeado — a estante guarda
 * só { id, name, description, color, createdAt, updatedAt,
 * items: [{ bookPath, addedAt, order, status, note,
 * bookSnapshot }] }. O mesmo livro pode estar em várias
 * estantes. Excluir estante nunca apaga livro nenhum.
 * Backup: export/import de snapshot (backup consolidado).
 */

const DB_NAME = 'gobible_library_shelves_v1';
const STORE = 'shelves';

export const SHELF_COLORS = Object.freeze([
  { id: 'azul', label: 'Azul', css: '#1457d9' },
  { id: 'verde', label: 'Verde', css: '#1e9e3a' },
  { id: 'ambar', label: 'Âmbar', css: '#b45309' },
  { id: 'roxo', label: 'Roxo', css: '#7b2cbf' },
  { id: 'vermelho', label: 'Vermelho', css: '#d92323' },
  { id: 'turquesa', label: 'Turquesa', css: '#0097a7' }
]);

export const SHELF_ITEM_STATUSES = Object.freeze([
  { id: 'fila', label: 'Na fila' },
  { id: 'lendo', label: 'Lendo' },
  { id: 'concluido', label: 'Concluído' }
]);

export function shelfColorCss(colorId) {
  const found = SHELF_COLORS.find((c) => c.id === colorId);
  return found ? found.css : SHELF_COLORS[0].css;
}

let dbPromise = null;
function openDb() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('Armazenamento das estantes indisponível neste aparelho.'));
      return;
    }
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) {
        const store = db.createObjectStore(STORE, { keyPath: 'id' });
        store.createIndex('byUpdatedAt', 'updatedAt');
      }
    };
    req.onsuccess = () => {
      const db = req.result;
      // Fecha se outra instância (tela dividida) pedir upgrade de versão.
      db.onversionchange = () => { try { db.close(); } catch (e) { /* noop */ } dbPromise = null; };
      resolve(db);
    };
    req.onblocked = () => { dbPromise = null; reject(new Error('Banco local bloqueado por outra instância do aplicativo.')); };
    req.onerror = () => reject(new Error('Não foi possível abrir o banco das estantes.'));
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
    transaction.onerror = () => reject(new Error('Falha ao gravar/ler as estantes.'));
    if (result && typeof result === 'object' && 'onsuccess' in result) {
      result.onsuccess = () => { result._value = result.result; };
      result.onerror = () => reject(new Error('Falha ao ler as estantes.'));
    }
  }));
}

function newId(prefix) {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

function normalizeStatus(status) {
  return SHELF_ITEM_STATUSES.some((s) => s.id === status) ? status : 'fila';
}

/** Fotografia mínima do livro p/ cartão e busca (arquivo intacto). */
export function shelfBookSnapshot(book) {
  const b = book || {};
  return {
    id: Number(b.id) || 0,
    path: String(b.path || ''),
    title: String(b.title || b.fileName || 'Livro sem título'),
    author: String(b.author || ''),
    format: String(b.format || '').toLowerCase(),
    fileName: String(b.fileName || ''),
    categoryPath: String(b.categoryPath || ''),
    coverPath: String(b.coverPath || ''),
    currentPage: Number(b.currentPage) || 0,
    totalPages: Number(b.totalPages) || 0,
    currentChapter: Number(b.currentChapter) || 0,
    progressPct: Math.max(0, Math.min(100, Number(b.progressPct) || 0)),
    isFavorite: Boolean(b.isFavorite),
    isPinned: Boolean(b.isPinned)
  };
}

function normalizeShelf(shelf) {
  if (!shelf || typeof shelf !== 'object' || !shelf.id) return null;
  const items = (Array.isArray(shelf.items) ? shelf.items : [])
    .filter((it) => it && it.bookPath)
    .map((it, idx) => ({
      bookPath: String(it.bookPath),
      addedAt: Number(it.addedAt) || 0,
      order: Number.isFinite(Number(it.order)) ? Number(it.order) : idx,
      status: normalizeStatus(it.status),
      note: String(it.note || ''),
      bookSnapshot: it.bookSnapshot && typeof it.bookSnapshot === 'object'
        ? shelfBookSnapshot(it.bookSnapshot)
        : null
    }))
    .sort((a, b) => a.order - b.order);
  items.forEach((it, idx) => { it.order = idx; });
  return {
    id: String(shelf.id),
    name: String(shelf.name || 'Estante sem nome'),
    description: String(shelf.description || ''),
    color: SHELF_COLORS.some((c) => c.id === shelf.color) ? shelf.color : 'azul',
    createdAt: Number(shelf.createdAt) || 0,
    updatedAt: Number(shelf.updatedAt) || 0,
    items
  };
}

export async function listShelves() {
  const all = await tx('readonly', (store) => store.getAll()).catch(() => []);
  return (Array.isArray(all) ? all : [])
    .map(normalizeShelf)
    .filter(Boolean)
    .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
}

export async function getShelf(id) {
  if (!id) return null;
  const found = await tx('readonly', (store) => store.get(String(id)))
    .catch(() => null);
  return normalizeShelf(found);
}

async function saveShelf(shelf) {
  const normalized = normalizeShelf({ ...shelf, updatedAt: Date.now() });
  if (!normalized) throw new Error('Estante inválida para salvar.');
  await tx('readwrite', (store) => store.put(normalized));
  return normalized;
}

export async function createShelf({ name, description = '', color = 'azul' } = {}) {
  const cleanName = String(name || '').trim();
  if (!cleanName) throw new Error('Dê um nome para a estante.');
  const now = Date.now();
  return saveShelf({
    id: newId('shelf'),
    name: cleanName,
    description: String(description || '').trim(),
    color,
    createdAt: now,
    updatedAt: now,
    items: []
  });
}

export async function updateShelf(id, patch = {}) {
  const shelf = await getShelf(id);
  if (!shelf) throw new Error('Estante não encontrada.');
  const next = { ...shelf };
  if (patch.name !== undefined) {
    const cleanName = String(patch.name || '').trim();
    if (!cleanName) throw new Error('Dê um nome para a estante.');
    next.name = cleanName;
  }
  if (patch.description !== undefined) {
    next.description = String(patch.description || '').trim();
  }
  if (patch.color !== undefined) next.color = patch.color;
  return saveShelf(next);
}

/** Exclui só a estante (a lista) — nenhum livro é apagado. */
export async function deleteShelf(id) {
  if (!id) return false;
  await tx('readwrite', (store) => store.delete(String(id)));
  return true;
}

export async function addBookToShelf(shelfId, book) {
  const shelf = await getShelf(shelfId);
  if (!shelf) throw new Error('Estante não encontrada.');
  if (!book || !book.path) throw new Error('Livro sem caminho para adicionar à estante.');
  const existing = shelf.items.find((it) => it.bookPath === book.path);
  if (existing) {
    existing.bookSnapshot = shelfBookSnapshot(book);
    return saveShelf(shelf);
  }
  shelf.items.push({
    bookPath: String(book.path),
    addedAt: Date.now(),
    order: shelf.items.length,
    status: Number(book.progressPct) >= 100 ? 'concluido'
      : (Number(book.progressPct) > 0 ? 'lendo' : 'fila'),
    note: '',
    bookSnapshot: shelfBookSnapshot(book)
  });
  return saveShelf(shelf);
}

export async function removeBookFromShelf(shelfId, bookPath) {
  const shelf = await getShelf(shelfId);
  if (!shelf) throw new Error('Estante não encontrada.');
  shelf.items = shelf.items.filter((it) => it.bookPath !== bookPath);
  return saveShelf(shelf);
}

export async function setShelfItemStatus(shelfId, bookPath, status) {
  const shelf = await getShelf(shelfId);
  if (!shelf) throw new Error('Estante não encontrada.');
  const item = shelf.items.find((it) => it.bookPath === bookPath);
  if (item) item.status = normalizeStatus(status);
  return saveShelf(shelf);
}

/** Move um item da fila de leitura (direction: -1 sobe, +1 desce). */
export async function moveShelfItem(shelfId, bookPath, direction) {
  const shelf = await getShelf(shelfId);
  if (!shelf) throw new Error('Estante não encontrada.');
  const idx = shelf.items.findIndex((it) => it.bookPath === bookPath);
  const target = idx + (direction < 0 ? -1 : 1);
  if (idx < 0 || target < 0 || target >= shelf.items.length) return shelf;
  const [item] = shelf.items.splice(idx, 1);
  shelf.items.splice(target, 0, item);
  shelf.items.forEach((it, i) => { it.order = i; });
  return saveShelf(shelf);
}

export async function reorderShelfItems(shelfId, orderedBookPaths) {
  const shelf = await getShelf(shelfId);
  if (!shelf) throw new Error('Estante não encontrada.');
  const rank = new Map((Array.isArray(orderedBookPaths) ? orderedBookPaths : [])
    .map((path, idx) => [String(path), idx]));
  shelf.items.sort((a, b) => {
    const ra = rank.has(a.bookPath) ? rank.get(a.bookPath) : Number.MAX_SAFE_INTEGER;
    const rb = rank.has(b.bookPath) ? rank.get(b.bookPath) : Number.MAX_SAFE_INTEGER;
    return (ra - rb) || (a.order - b.order);
  });
  shelf.items.forEach((it, i) => { it.order = i; });
  return saveShelf(shelf);
}

export async function getShelvesForBook(bookPath) {
  if (!bookPath) return [];
  const shelves = await listShelves();
  return shelves.filter((s) => s.items.some((it) => it.bookPath === bookPath));
}

/** Progresso da estante: status manual + progresso real de leitura. */
export function shelfProgress(shelf, booksByPath = null) {
  const items = shelf && Array.isArray(shelf.items) ? shelf.items : [];
  let concluded = 0;
  let reading = 0;
  let pctSum = 0;
  for (const item of items) {
    const live = booksByPath && booksByPath.get
      ? booksByPath.get(item.bookPath) : null;
    const pct = Math.max(0, Math.min(100,
      Number((live && live.progressPct)
        ?? (item.bookSnapshot && item.bookSnapshot.progressPct)) || 0));
    const done = item.status === 'concluido' || pct >= 100;
    if (done) concluded += 1;
    else if (item.status === 'lendo' || pct > 0) reading += 1;
    pctSum += done ? 100 : pct;
  }
  return {
    total: items.length,
    concluded,
    reading,
    queued: items.length - concluded - reading,
    pct: items.length ? Math.round(pctSum / items.length) : 0
  };
}

/** Snapshot para o backup consolidado (Dados & Offline). */
export async function exportShelvesSnapshot() {
  const shelves = await listShelves().catch(() => []);
  return { schema: 'gobible_library_shelves_v1', count: shelves.length, shelves };
}

export async function importShelvesSnapshot(snapshot) {
  const shelves = snapshot && Array.isArray(snapshot.shelves)
    ? snapshot.shelves : [];
  let restored = 0;
  for (const raw of shelves) {
    const shelf = normalizeShelf(raw);
    if (!shelf) continue;
    const existing = await getShelf(shelf.id).catch(() => null);
    if (existing && (Number(existing.updatedAt) || 0) >= (Number(shelf.updatedAt) || 0)) {
      continue;
    }
    await tx('readwrite', (store) => store.put(shelf));
    restored += 1;
  }
  return { restored };
}

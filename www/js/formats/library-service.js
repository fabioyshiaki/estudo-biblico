/**
 * Serviço da Biblioteca (v6.2).
 * Comunica-se com o plugin nativo LibraryReader em modo somente leitura para livros,
 * gerencia backup/restauração local no aparelho, detecção de livros duplicados e
 * ocultação no catálogo, inspeção progressiva (páginas 1..7) para o Organizador IA,
 * caches leves de capas/páginas/capítulos/facetas e preferências do leitor.
 */

import { appLogger } from '../core/logger.js';

const LIBRARY_PREFS_KEY = 'estudo_biblico_library_prefs_v1';

const DEFAULT_LIBRARY_PREFS = Object.freeze({
  viewMode: 'shelf',          // 'shelf' (2 col. detalhado) | 'grid' (capas) | 'list' (1 col.)
  sortBy: 'shelf',            // 'shelf' | 'recent' | 'title' | 'author' | 'publisher' | 'year' | 'added'
  formatFilter: 'all',        // 'all' | 'pdf' | 'epub'
  includeSubgroups: true,
  showAllSubgroups: false,
  pdfZoom: 1.0,               // 0.7 a 2.5
  pdfVisualMode: 'auto',      // 'auto' | 'original' | 'sepia' | 'night'
  pdfQuality: 85,
  pdfScrollMode: 'paged',     // 'paged' | 'continuous'
  pdfTextLayerEnabled: true,  // camada transparente selecionável/pesquisável sobre o PDF
  epubScrollMode: 'paged',    // 'paged' | 'continuous'
  epubFontSize: 19,
  epubLineHeight: 1.72,
  epubFontFamily: 'serif',
  epubJustify: false,
  aiBatchLimit: 10,           // Limite padrão de livros por varredura da IA
  aiMaxPages: 7,              // Limite máximo de páginas iniciais (para antes se achar os dados)
  aiModelId: 'gemini-3.5-flash-lite'
});

const MAX_COVER_CACHE = 220;
const MAX_PDF_PAGE_CACHE = 18;
const MAX_EPUB_CHAPTER_CACHE = 12;
const MAX_CONCURRENT_COVERS = 2;

let summaryCache = null;
const facetsCache = new Map();

let lastLibraryStats = {
  loaded: false,
  totalBooks: 0,
  pdfCount: 0,
  epubCount: 0,
  groupsCount: 0,
  organizedCount: 0
};

const coverCache = new Map();       // key -> string | null
const coverInFlight = new Map();    // key -> Promise<string | null>
const coverQueue = [];
let activeCoverWorkers = 0;

const pdfPageCache = new Map();     // key -> pageObj
const epubMetaCache = new Map();    // path -> openEpubObj
const epubChapterCache = new Map(); // key -> chapterObj

function getPlugin() {
  if (typeof window === 'undefined') return null;
  const cap = window.Capacitor;
  if (!cap || !cap.Plugins || !cap.Plugins.LibraryReader) return null;
  return cap.Plugins.LibraryReader;
}

export function isLibraryReaderAvailable() {
  return Boolean(getPlugin());
}

function requirePlugin() {
  const plugin = getPlugin();
  if (!plugin) {
    throw new Error('O leitor nativo da Biblioteca está disponível apenas no aplicativo Android instalado.');
  }
  return plugin;
}

function setBoundedMap(map, key, value, maxSize) {
  if (map.has(key)) map.delete(key);
  map.set(key, value);
  while (map.size > maxSize) {
    const oldestKey = map.keys().next().value;
    if (oldestKey === undefined) break;
    map.delete(oldestKey);
  }
}

export function getLibraryStatsSnapshot() {
  return { ...lastLibraryStats };
}

export function invalidateLibraryCache({ keepCovers = true } = {}) {
  summaryCache = null;
  facetsCache.clear();
  if (!keepCovers) {
    coverCache.clear();
  }
}

export function clearLibraryReaderCaches() {
  pdfPageCache.clear();
  epubMetaCache.clear();
  epubChapterCache.clear();
}

// ============================================================================
// PREFERÊNCIAS DO ORGANIZADOR, LEITOR E ORGANIZADOR IA
// ============================================================================

export function getLibraryPrefs() {
  try {
    const raw = window.localStorage.getItem(LIBRARY_PREFS_KEY);
    if (!raw) return { ...DEFAULT_LIBRARY_PREFS };
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return { ...DEFAULT_LIBRARY_PREFS };
    return {
      ...DEFAULT_LIBRARY_PREFS,
      ...parsed
    };
  } catch (err) {
    return { ...DEFAULT_LIBRARY_PREFS };
  }
}

export function updateLibraryPrefs(partial = {}) {
  const next = {
    ...getLibraryPrefs(),
    ...(partial && typeof partial === 'object' ? partial : {})
  };
  next.pdfZoom = Math.max(0.7, Math.min(2.5, Number(next.pdfZoom) || 1.0));
  next.pdfScrollMode = next.pdfScrollMode === 'continuous' ? 'continuous' : 'paged';
  next.pdfTextLayerEnabled = next.pdfTextLayerEnabled !== false;
  next.epubScrollMode = next.epubScrollMode === 'continuous' ? 'continuous' : 'paged';
  next.epubFontSize = Math.max(14, Math.min(32, Math.round(Number(next.epubFontSize) || 19)));
  next.epubLineHeight = Math.max(1.35, Math.min(2.2, Number(next.epubLineHeight) || 1.72));
  next.aiBatchLimit = Math.max(1, Math.min(100, Math.round(Number(next.aiBatchLimit) || 10)));
  next.aiMaxPages = Math.max(1, Math.min(7, Math.round(Number(next.aiMaxPages) || 7)));

  try {
    window.localStorage.setItem(LIBRARY_PREFS_KEY, JSON.stringify(next));
  } catch (err) {
    // Ignora falha de cota no localStorage
  }
  return next;
}

// ============================================================================
// UTILITÁRIOS DA CLASSIFICAÇÃO PESSOAL (HIERÁRQUICA)
// ============================================================================

export function buildGroupTree(flatGroups = []) {
  const list = Array.isArray(flatGroups) ? flatGroups : [];
  const byPath = new Map();
  const roots = [];

  const sorted = list.slice().sort((a, b) => {
    const da = Number(a && a.depth) || 0;
    const db = Number(b && b.depth) || 0;
    if (da !== db) return da - db;
    return String((a && a.path) || '').localeCompare(String((b && b.path) || ''), 'pt');
  });

  for (const raw of sorted) {
    if (!raw || !raw.path) continue;
    const node = {
      path: String(raw.path),
      name: String(raw.name || raw.path),
      parentPath: String(raw.parentPath || ''),
      depth: Number(raw.depth) || 0,
      directCount: Number(raw.directCount) || 0,
      totalCount: Number(raw.totalCount) || 0,
      children: []
    };
    byPath.set(node.path, node);
  }

  for (const node of byPath.values()) {
    if (node.parentPath && byPath.has(node.parentPath)) {
      byPath.get(node.parentPath).children.push(node);
    } else {
      roots.push(node);
    }
  }

  const sortChildren = (nodes) => {
    nodes.sort((a, b) => a.name.localeCompare(b.name, 'pt'));
    for (const n of nodes) {
      if (n.children.length) sortChildren(n.children);
    }
  };
  sortChildren(roots);

  return { roots, byPath };
}

export function getDirectChildGroups(flatGroups = [], parentPath = '') {
  const cleanParent = String(parentPath || '').trim();
  return (Array.isArray(flatGroups) ? flatGroups : [])
    .filter((g) => g && String(g.parentPath || '') === cleanParent)
    .slice()
    .sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'pt'));
}

export function splitGroupBreadcrumbs(categoryPath = '') {
  const clean = String(categoryPath || '').trim();
  if (!clean) return [];
  const segs = clean.split('/').map((s) => s.trim()).filter(Boolean);
  const out = [];
  let acc = '';
  for (const seg of segs) {
    acc = acc ? `${acc}/${seg}` : seg;
    out.push({ name: seg, path: acc });
  }
  return out;
}

export function formatLibraryPubYear(pubYear) {
  const y = Math.trunc(Number(pubYear) || 0);
  if (y === -1) return 'Sem data';
  if (y > 0) return String(y);
  return '';
}

// ============================================================================
// ARMAZENAMENTO, BACKUP LOCAL NO CELULAR E PASTAS
// ============================================================================

export async function getLibraryStorageRoots() {
  const plugin = requirePlugin();
  const res = await plugin.getStorageRoots();
  return Array.isArray(res && res.roots) ? res.roots : [];
}

export async function listLibraryDirectory(path = '', filter = 'all') {
  const plugin = requirePlugin();
  return plugin.listDirectory({ path: String(path || ''), filter: String(filter || 'all') });
}

export async function exportLocalLibraryBackup({ dirPath = '', fileName = '' } = {}) {
  const plugin = requirePlugin();
  const res = await plugin.exportLocalBackup({
    dirPath: String(dirPath || ''),
    fileName: String(fileName || '')
  });
  invalidateLibraryCache({ keepCovers: true });
  return res;
}

export async function restoreLocalLibraryBackup(backupPath) {
  const plugin = requirePlugin();
  const res = await plugin.restoreLocalBackup({
    path: String(backupPath || '')
  });
  invalidateLibraryCache({ keepCovers: false });
  clearLibraryReaderCaches();
  return res;
}

export async function scanLibraryFolder(folderPath, {
  recursive = true,
  defaultCategory = '',
  deriveSubgroups = true
} = {}) {
  const plugin = requirePlugin();
  const res = await plugin.scanFolder({
    path: String(folderPath || ''),
    recursive: Boolean(recursive),
    defaultCategory: String(defaultCategory || ''),
    deriveSubgroups: Boolean(deriveSubgroups)
  });
  invalidateLibraryCache({ keepCovers: true });
  return res;
}

export async function addSingleLibraryBook(filePath, { categoryPath = '' } = {}) {
  const plugin = requirePlugin();
  const res = await plugin.addSingleBook({
    path: String(filePath || ''),
    categoryPath: String(categoryPath || '')
  });
  invalidateLibraryCache({ keepCovers: true });
  return res;
}

export async function removeLibraryFolder(folderPath) {
  const plugin = requirePlugin();
  const res = await plugin.removeFolder({ path: String(folderPath || '') });
  invalidateLibraryCache({ keepCovers: true });
  return res;
}

// ============================================================================
// CATÁLOGO, DUPLICADOS, OCULTAÇÃO, FACETAS, INSPEÇÃO IA E METADADOS
// ============================================================================

function createEmptySummary() {
  return {
    totalBooks: 0,
    hiddenCount: 0,
    pdfCount: 0,
    epubCount: 0,
    favCount: 0,
    pinnedCount: 0,
    readingCount: 0,
    uncategorizedCount: 0,
    pendingMetaCount: 0,
    aiOrganizedCount: 0,
    humanOrganizedCount: 0,
    organizedCount: 0,
    withAuthorCount: 0,
    withGenreCount: 0,
    withSubjectCount: 0,
    withPublisherCount: 0,
    withYearCount: 0,
    groups: [],
    folders: [],
    lastBook: null,
    lastBackupPath: '',
    lastBackupAt: 0
  };
}

export async function getLibrarySummary({ force = false } = {}) {
  if (!force && summaryCache) return summaryCache;
  if (!isLibraryReaderAvailable()) {
    return createEmptySummary();
  }

  const plugin = requirePlugin();
  const res = await plugin.getSummary();
  summaryCache = res ? { ...createEmptySummary(), ...res } : createEmptySummary();

  lastLibraryStats = {
    loaded: true,
    totalBooks: Number(summaryCache.totalBooks) || 0,
    pdfCount: Number(summaryCache.pdfCount) || 0,
    epubCount: Number(summaryCache.epubCount) || 0,
    groupsCount: Array.isArray(summaryCache.groups) ? summaryCache.groups.length : 0,
    organizedCount: Number(summaryCache.organizedCount) || 0
  };

  return summaryCache;
}

export async function getLibraryFacets(kind, { query = '', force = false } = {}) {
  const k = String(kind || '').trim().toLowerCase();
  const q = String(query || '').trim();
  if (!k || !isLibraryReaderAvailable()) return [];
  if (!q && !force && facetsCache.has(k)) {
    return facetsCache.get(k);
  }
  const plugin = requirePlugin();
  const res = await plugin.getFacets({ kind: k, query: q });
  const items = Array.isArray(res && res.items) ? res.items : [];
  if (!q) {
    facetsCache.set(k, items);
  }
  return items;
}

export async function queryLibraryBooks({
  tab = 'all',
  categoryPath = '',
  includeSubgroups = true,
  format = 'all',
  query = '',
  sortBy = 'shelf',
  author = '',
  bookGenre = '',
  subject = '',
  publisher = '',
  year = 0,
  titleFilter = '',
  folderPath = '',
  rating = 0,
  metaStatus = 'all',
  limit = 60,
  offset = 0
} = {}) {
  if (!isLibraryReaderAvailable()) {
    return { total: 0, offset: 0, limit, items: [] };
  }
  const plugin = requirePlugin();
  const parsedYear = Math.trunc(Number(year) || 0);
  const safeYear = parsedYear === -1 ? -1 : Math.max(0, parsedYear);

  return plugin.queryBooks({
    tab: String(tab || 'all'),
    categoryPath: String(categoryPath || ''),
    includeSubgroups: Boolean(includeSubgroups),
    format: String(format || 'all'),
    query: String(query || ''),
    sortBy: String(sortBy || 'shelf'),
    author: String(author || ''),
    bookGenre: String(bookGenre || ''),
    subject: String(subject || ''),
    publisher: String(publisher || ''),
    year: safeYear,
    titleFilter: String(titleFilter || ''),
    folderPath: String(folderPath || ''),
    rating: Math.max(0, Math.trunc(Number(rating) || 0)),
    metaStatus: String(metaStatus || 'all'),
    limit: Number(limit) || 60,
    offset: Math.max(0, Number(offset) || 0)
  });
}

export async function findDuplicateLibraryBooks() {
  const plugin = requirePlugin();
  if (typeof plugin.findDuplicateBooks !== 'function') {
    throw new Error('Atualize o APK para habilitar o verificador de livros duplicados.');
  }
  return plugin.findDuplicateBooks();
}

export async function setLibraryBookHidden(id, hidden = true) {
  const plugin = requirePlugin();
  if (typeof plugin.setBookHidden !== 'function') {
    throw new Error('Atualize o APK para ocultar/restaurar livros na biblioteca.');
  }
  const res = await plugin.setBookHidden({
    id: Number(id),
    hidden: Boolean(hidden)
  });
  invalidateLibraryCache({ keepCovers: true });
  return res;
}

export async function listHiddenLibraryBooks() {
  const plugin = requirePlugin();
  if (typeof plugin.listHiddenBooks !== 'function') {
    return { ok: true, items: [] };
  }
  return plugin.listHiddenBooks();
}

export async function updateLibraryBookMeta(id, {
  title = undefined,
  author = undefined,
  bookGenre = undefined,
  subject = undefined,
  publisher = undefined,
  pubYear = undefined,
  categoryPath = undefined,
  isFavorite = undefined,
  isPinned = undefined,
  metaSource = undefined,
  metaAiNote = undefined
} = {}) {
  const plugin = requirePlugin();
  const payload = { id: Number(id) };
  if (title !== undefined) payload.title = String(title);
  if (author !== undefined) payload.author = String(author);
  if (bookGenre !== undefined) payload.bookGenre = String(bookGenre);
  if (subject !== undefined) payload.subject = String(subject);
  if (publisher !== undefined) payload.publisher = String(publisher);
  if (pubYear !== undefined) {
    const rawY = Math.trunc(Number(pubYear) || 0);
    payload.pubYear = rawY === -1 ? -1 : Math.max(0, rawY);
  }
  if (categoryPath !== undefined) payload.categoryPath = String(categoryPath);
  if (isFavorite !== undefined) payload.isFavorite = Boolean(isFavorite);
  if (isPinned !== undefined) payload.isPinned = Boolean(isPinned);
  if (metaSource !== undefined) payload.metaSource = String(metaSource);
  if (metaAiNote !== undefined) payload.metaAiNote = String(metaAiNote);

  const res = await plugin.updateBookMeta(payload);
  invalidateLibraryCache({ keepCovers: true });
  return res;
}

export async function inspectLibraryBookForAi(path, format = '', {
  startPage = 1,
  endPage = 2
} = {}) {
  const plugin = requirePlugin();
  const s = Math.max(1, Math.min(7, Math.trunc(Number(startPage) || 1)));
  const e = Math.max(s, Math.min(7, Math.trunc(Number(endPage) || s)));
  return plugin.inspectBookForAi({
    path: String(path || ''),
    format: String(format || ''),
    startPage: s,
    endPage: e
  });
}

export async function saveLibraryReadingProgress(id, {
  currentPage = -1,
  totalPages = 0,
  currentChapter = -1,
  progressPct = 0
} = {}) {
  if (!isLibraryReaderAvailable() || !id) return { ok: false };
  const plugin = requirePlugin();
  try {
    const res = await plugin.updateReadingProgress({
      id: Number(id),
      currentPage: Math.trunc(Number(currentPage)),
      totalPages: Math.max(0, Math.trunc(Number(totalPages) || 0)),
      currentChapter: Math.trunc(Number(currentChapter)),
      progressPct: Math.max(0, Math.min(100, Number(progressPct) || 0))
    });
    summaryCache = null;
    return res;
  } catch (err) {
    appLogger.warn('LIBRARY', 'Falha ao salvar progresso de leitura', err);
    return { ok: false };
  }
}

export async function removeLibraryBook(id) {
  const plugin = requirePlugin();
  const res = await plugin.removeBook({ id: Number(id) });
  invalidateLibraryCache({ keepCovers: true });
  return res;
}

export async function createLibraryGroup(path) {
  const plugin = requirePlugin();
  const res = await plugin.createGroup({ path: String(path || '') });
  invalidateLibraryCache({ keepCovers: true });
  return res;
}

export async function renameLibraryGroup(oldPath, newPath) {
  const plugin = requirePlugin();
  const res = await plugin.renameGroup({
    oldPath: String(oldPath || ''),
    newPath: String(newPath || '')
  });
  invalidateLibraryCache({ keepCovers: true });
  return res;
}

export async function deleteLibraryGroup(path) {
  const plugin = requirePlugin();
  const res = await plugin.deleteGroup({ path: String(path || '') });
  invalidateLibraryCache({ keepCovers: true });
  return res;
}

export async function clearLibraryCatalog() {
  const plugin = requirePlugin();
  const res = await plugin.clearCatalog();
  invalidateLibraryCache({ keepCovers: false });
  clearLibraryReaderCaches();
  return res;
}

// ============================================================================
// CAPAS COM FILA DE CONCORRÊNCIA CONTROLADA
// ============================================================================

function pumpCoverQueue() {
  while (activeCoverWorkers < MAX_CONCURRENT_COVERS && coverQueue.length > 0) {
    const job = coverQueue.shift();
    if (!job) break;
    activeCoverWorkers++;
    job()
      .catch(() => {})
      .finally(() => {
        activeCoverWorkers = Math.max(0, activeCoverWorkers - 1);
        pumpCoverQueue();
      });
  }
}

export function getBookCoverDataUrl(book, { maxWidth = 220 } = {}) {
  if (!book || !book.path || !isLibraryReaderAvailable()) {
    return Promise.resolve(null);
  }
  const cacheKey = `${book.path}::${maxWidth}`;
  if (coverCache.has(cacheKey)) {
    return Promise.resolve(coverCache.get(cacheKey));
  }
  if (coverInFlight.has(cacheKey)) {
    return coverInFlight.get(cacheKey);
  }

  const promise = new Promise((resolve) => {
    coverQueue.push(async () => {
      try {
        const plugin = getPlugin();
        if (!plugin) {
          resolve(null);
          return;
        }
        const res = await plugin.getCover({
          path: String(book.path),
          format: String(book.format || ''),
          coverPath: String(book.coverPath || ''),
          maxWidth: Number(maxWidth) || 220
        });
        const url = (res && res.ok && res.dataUrl) ? String(res.dataUrl) : null;
        setBoundedMap(coverCache, cacheKey, url, MAX_COVER_CACHE);
        resolve(url);
      } catch (err) {
        setBoundedMap(coverCache, cacheKey, null, MAX_COVER_CACHE);
        resolve(null);
      } finally {
        coverInFlight.delete(cacheKey);
      }
    });
    pumpCoverQueue();
  });

  coverInFlight.set(cacheKey, promise);
  return promise;
}

// ============================================================================
// LEITOR DE PDF (SOMENTE LEITURA + CACHE DE PÁGINAS ADJACENTES)
// ============================================================================

export async function openPdfBook(path) {
  const plugin = requirePlugin();
  return plugin.openPdf({ path: String(path || '') });
}

export async function renderPdfBookPage(path, pageIndex, { maxWidth = 1200, quality = 85 } = {}) {
  const plugin = requirePlugin();
  const cleanPath = String(path || '');
  const idx = Math.max(0, Math.trunc(Number(pageIndex) || 0));
  const w = Math.max(320, Math.min(2200, Math.round(Number(maxWidth) || 1200)));
  const q = Math.max(60, Math.min(95, Math.round(Number(quality) || 85)));

  const key = `${cleanPath}::${idx}::${w}`;
  if (pdfPageCache.has(key)) {
    return pdfPageCache.get(key);
  }

  const res = await plugin.renderPdfPage({
    path: cleanPath,
    pageIndex: idx,
    maxWidth: w,
    quality: q
  });
  if (res && res.ok) {
    setBoundedMap(pdfPageCache, key, res, MAX_PDF_PAGE_CACHE);
  }
  return res;
}

export function prefetchPdfBookPage(path, pageIndex, { maxWidth = 1200, quality = 85 } = {}) {
  if (!isLibraryReaderAvailable()) return;
  const idx = Math.trunc(Number(pageIndex));
  if (idx < 0) return;
  renderPdfBookPage(path, idx, { maxWidth, quality }).catch(() => {});
}

export async function closePdfBook() {
  if (!isLibraryReaderAvailable()) return;
  try {
    await getPlugin().closePdf();
  } catch (err) {
    // Ignora erro ao fechar PDF
  }
}

// ============================================================================
// LEITOR DE EPUB (METADADOS, SUMÁRIO, CAPÍTULOS HTML E BUSCA)
// ============================================================================

export async function openEpubBook(path) {
  const plugin = requirePlugin();
  const cleanPath = String(path || '');
  if (epubMetaCache.has(cleanPath)) {
    return epubMetaCache.get(cleanPath);
  }
  const res = await plugin.openEpub({ path: cleanPath });
  if (res && res.ok) {
    setBoundedMap(epubMetaCache, cleanPath, res, 6);
  }
  return res;
}

export async function loadEpubChapter(path, chapterIndex) {
  const plugin = requirePlugin();
  const cleanPath = String(path || '');
  const idx = Math.max(0, Math.trunc(Number(chapterIndex) || 0));
  const key = `${cleanPath}::${idx}`;
  if (epubChapterCache.has(key)) {
    return epubChapterCache.get(key);
  }
  const res = await plugin.getEpubChapter({ path: cleanPath, chapterIndex: idx });
  if (res && res.ok) {
    setBoundedMap(epubChapterCache, key, res, MAX_EPUB_CHAPTER_CACHE);
  }
  return res;
}

export async function searchInEpubBook(path, query, { maxResults = 40 } = {}) {
  const plugin = requirePlugin();
  return plugin.searchEpub({
    path: String(path || ''),
    query: String(query || ''),
    maxResults: Number(maxResults) || 40
  });
}

// FIM library-service.js

/**
 * Serviço da Biblioteca (v6.6 — Streaming Local via convertFileSrc sem Base64 +
 * Capas em Alta Qualidade até 640px + Análise/Extração/Download de Capas +
 * Fila Prioritária de PDF com Gerações de Prefetch + 4 Workers de Capas).
 */

import { appLogger } from '../core/logger.js';
import { eventBus, EVENTS } from '../core/events.js';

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
  bibleRefMarksVisible: false, // marcação verde das passagens clicáveis na Biblioteca (PDF/EPUB): invisível por padrão, clique continua (Fabio, 21/12/2026)
  epubScrollMode: 'paged',    // 'paged' | 'continuous'
  epubFontSize: 19,
  epubLineHeight: 1.72,
  epubFontFamily: 'serif',
  epubJustify: false,
  aiBatchLimit: 10,           // Limite padrão de livros por varredura da IA
  aiMaxPages: 7,              // Limite máximo de páginas iniciais (para antes se achar os dados)
  aiModelId: 'gemini-3.5-flash-lite'
});

const MAX_COVER_CACHE = 2000;
const MAX_PDF_FILE_PAGE_CACHE = 120;
const MAX_PDF_BASE64_PAGE_CACHE = 6;
const MAX_EPUB_META_CACHE = 16;
const MAX_EPUB_CHAPTER_CACHE = 24;
const MAX_CONCURRENT_COVERS = 4;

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

const coverCache = new Map();          // key -> string | null
const coverInFlight = new Map();       // key -> Promise<string | null>
const coverQueue = [];
let activeCoverWorkers = 0;

const pdfFilePageCache = new Map();    // key -> pageObj (com URL local convertFileSrc)
const pdfBase64PageCache = new Map();  // key -> pageObj (Base64 para OCR IA / fallback)
const pdfPageInFlight = new Map();     // key -> { priority, promise }
let pdfRenderGeneration = 1;

const epubMetaCache = new Map();       // path -> openEpubObj
const epubChapterCache = new Map();    // key -> chapterObj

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

/**
 * Nunca deixar a estante presa em "Carregando biblioteca..." para sempre:
 * se a ponte nativa não responder no prazo, rejeita com mensagem clara e a
 * tela mostra o erro com botão de tentar de novo.
 */
function withLibraryTimeout(promise, ms, label) {
  let timer = null;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => {
      reject(new Error(
        `A Biblioteca demorou demais para responder (${label}). ` +
        'Toque em "Tentar de novo"; se persistir, feche e reabra o aplicativo.'
      ));
    }, ms);
  });
  return Promise.race([Promise.resolve(promise), timeout])
    .finally(() => { if (timer) clearTimeout(timer); });
}

function canUseFileSrc() {
  return Boolean(
    typeof window !== 'undefined' &&
    window.Capacitor &&
    typeof window.Capacitor.convertFileSrc === 'function'
  );
}

export function convertLocalFileToSrc(filePath) {
  const raw = String(filePath || '').trim();
  if (!raw) return '';
  if (canUseFileSrc()) {
    try {
      return window.Capacitor.convertFileSrc(raw);
    } catch (err) {
      return '';
    }
  }
  return '';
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

export function getCachedLibrarySummary() {
  return summaryCache;
}

export function invalidateBookCoverCache(bookPath) {
  const prefix = `${String(bookPath || '')}::`;
  if (prefix === '::') return;
  for (const key of Array.from(coverCache.keys())) {
    if (key.startsWith(prefix)) coverCache.delete(key);
  }
  for (const key of Array.from(coverInFlight.keys())) {
    if (key.startsWith(prefix)) coverInFlight.delete(key);
  }
}

export function invalidateLibraryCache({ keepCovers = true } = {}) {
  summaryCache = null;
  facetsCache.clear();
  if (!keepCovers) {
    coverCache.clear();
  }
}

export function clearLibraryReaderCaches() {
  pdfFilePageCache.clear();
  pdfBase64PageCache.clear();
  pdfPageInFlight.clear();
  epubMetaCache.clear();
  epubChapterCache.clear();
  pdfRenderGeneration++;
}

export async function clearLibraryNativeImageCache() {
  clearLibraryReaderCaches();
  coverCache.clear();
  const plugin = getPlugin();
  if (plugin && typeof plugin.clearLibraryImageCache === 'function') {
    try {
      await plugin.clearLibraryImageCache();
    } catch (err) {
      // Ignora em builds antigos sem o método
    }
  }
}

export function bumpPdfRenderGeneration() {
  pdfRenderGeneration += 1;
  return pdfRenderGeneration;
}

export function getPdfRenderGeneration() {
  return pdfRenderGeneration;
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
  next.bibleRefMarksVisible = next.bibleRefMarksVisible === true;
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

// Prints do Fabio (27/12/2026): a arvore Pessoal mostrava o mesmo grupo
// duas vezes ("Mensageiro da paz" 0 ao lado de "Mensageiro da Paz" 1236;
// "mensageiro" 0 no celular) e grupo vazio que ele nao criou
// ("aplicativo" 0). Causa: grupo registrado derivado da pasta fica orfao
// quando os livros sao reclassificados, e variante de caixa/acento vira
// linha propria. Correcao na leitura do resumo, sem apagar registro nem
// livro: variante do mesmo nome (caixa/acento/espaco) funde na forma com
// livros, contagens somadas e filhos reapontados; grupo sem nenhum livro
// na arvore e antigo (mais de 24 h, ou sem data) sai da lista — grupo
// recem-criado pelo Fabio continua visivel para ele classificar. Se um
// livro voltar ao grupo, ele reaparece sozinho.
export function normalizePersonalGroups(flatGroups = [], nowMs = Date.now()) {
  const list = (Array.isArray(flatGroups) ? flatGroups : [])
    .filter((g) => g && String(g.path || '').trim());
  const normKey = (path) => String(path || '')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/\s+/g, ' ').trim();
  const byKey = new Map();
  for (const g of list) {
    const key = normKey(g.path);
    if (!byKey.has(key)) byKey.set(key, []);
    byKey.get(key).push(g);
  }
  const canonicalPathByKey = new Map();
  for (const [key, variants] of byKey) {
    const best = variants.slice().sort((a, b) =>
      ((Number(b.totalCount) || 0) - (Number(a.totalCount) || 0))
      || ((Number(b.directCount) || 0) - (Number(a.directCount) || 0))
      || String(b.path).localeCompare(String(a.path), 'pt'))[0];
    canonicalPathByKey.set(key, String(best.path));
  }
  const remapPath = (path) => {
    const segs = String(path || '').split('/').map((x) => x.trim()).filter(Boolean);
    let acc = '';
    const out = [];
    for (const seg of segs) {
      acc = acc ? `${acc}/${seg}` : seg;
      const canon = canonicalPathByKey.get(normKey(acc));
      const canonSeg = canon ? canon.split('/').pop() : seg;
      out.push(canonSeg);
    }
    return out.join('/');
  };
  const merged = new Map();
  for (const g of list) {
    const path = remapPath(g.path);
    const key = normKey(path);
    const cur = merged.get(key);
    const createdAt = Number(g.createdAt) || 0;
    if (!cur) {
      const slash = path.lastIndexOf('/');
      merged.set(key, {
        ...g,
        path,
        name: slash > 0 ? path.slice(slash + 1) : path,
        parentPath: slash > 0 ? path.slice(0, slash) : '',
        depth: path.split('/').length - 1,
        directCount: Number(g.directCount) || 0,
        totalCount: Number(g.totalCount) || 0,
        createdAt
      });
    } else {
      cur.directCount += Number(g.directCount) || 0;
      cur.totalCount += Number(g.totalCount) || 0;
      if (createdAt && (!cur.createdAt || createdAt < cur.createdAt)) {
        cur.createdAt = createdAt;
      }
    }
  }
  const DAY_MS = 24 * 60 * 60 * 1000;
  return [...merged.values()].filter((g) => {
    if ((Number(g.totalCount) || 0) > 0) return true;
    const createdAt = Number(g.createdAt) || 0;
    return createdAt > 0 && (nowMs - createdAt) < DAY_MS;
  }).sort((a, b) => String(a.path).localeCompare(String(b.path), 'pt'));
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
  eventBus.emit(EVENTS.LIBRARY_UPDATED, { reason: 'scanFolder', path: String(folderPath || '') });
  return res;
}

export async function addSingleLibraryBook(filePath, { categoryPath = '' } = {}) {
  const plugin = requirePlugin();
  const res = await plugin.addSingleBook({
    path: String(filePath || ''),
    categoryPath: String(categoryPath || '')
  });
  invalidateLibraryCache({ keepCovers: true });
  eventBus.emit(EVENTS.LIBRARY_UPDATED, { reason: 'addSingleBook', path: String(filePath || '') });
  return res;
}

export async function removeLibraryFolder(folderPath) {
  const plugin = requirePlugin();
  const res = await plugin.removeFolder({ path: String(folderPath || '') });
  invalidateLibraryCache({ keepCovers: true });
  eventBus.emit(EVENTS.LIBRARY_UPDATED, { reason: 'removeFolder', path: String(folderPath || '') });
  return res;
}

// ============================================================================
// CATÁLOGO, DUPLICADOS, OCULTAÇÃO, FACETAS, INSPEÇÃO IA E METADADOS
// ============================================================================

function createEmptySummary() {
  return {
    totalBooks: 0,
    hiddenCount: 0,
    excludedCount: 0,
    defaultFolderPath: '/storage/emulated/0/EstudoBiblico/Modulos/Biblioteca',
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
  const res = await withLibraryTimeout(plugin.getSummary(), 30000, 'resumo da Biblioteca');
  summaryCache = res ? { ...createEmptySummary(), ...res } : createEmptySummary();
  summaryCache.groups = normalizePersonalGroups(summaryCache.groups);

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

  return withLibraryTimeout(plugin.queryBooks({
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
  }), 30000, 'lista de livros');
}

/**
 * Lista enxuta de todos os PDFs visíveis para o Organizador
 * (OCR & PDFs Off-line), em UMA chamada nativa.
 * Retorna null quando o APK instalado ainda não tem o método — quem
 * chama cai para a paginação antiga em vez de quebrar a tela.
 * Paginar com queryBooks em acervo de 23 mil PDFs repetia COUNT +
 * ordenação + OFFSET a cada página de 200 e a lista demorava demais.
 */
export async function listPdfBooksForAudit() {
  const plugin = getPlugin();
  if (!plugin || typeof plugin.listPdfBooksForAudit !== 'function') {
    return null;
  }
  const res = await withLibraryTimeout(
    plugin.listPdfBooksForAudit(), 60000, 'lista de PDFs do Organizador');
  return Array.isArray(res && res.items) ? res.items : [];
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

/**
 * Marca livros já organizados (IA ou IA + Humano) como pendentes novamente,
 * preservando os metadados já salvos e a classificação Pessoal.
 */
export async function resetLibraryBooksMetaToPending({
  categoryPath = '',
  includeSubgroups = true,
  includeHuman = false
} = {}) {
  const plugin = requirePlugin();
  const cleanCat = String(categoryPath || '').trim();
  const incSub = Boolean(includeSubgroups);
  const incHuman = Boolean(includeHuman);

  if (typeof plugin.resetBooksMetaToPending === 'function') {
    const res = await plugin.resetBooksMetaToPending({
      categoryPath: cleanCat,
      includeSubgroups: incSub,
      includeHuman: incHuman
    });
    invalidateLibraryCache({ keepCovers: true });
    return {
      ok: Boolean(res && res.ok !== false),
      count: Number(res && res.count) || 0
    };
  }

  // Fallback seguro caso a ponte nativa ainda não exponha o método em lote
  const targetMetaStatus = incHuman ? 'organized' : 'ai';
  let totalReset = 0;
  for (let guard = 0; guard < 120; guard += 1) {
    const page = await queryLibraryBooks({
      tab: 'all',
      categoryPath: cleanCat,
      includeSubgroups: incSub,
      metaStatus: targetMetaStatus,
      sortBy: 'title',
      limit: 200,
      offset: 0
    });
    const items = Array.isArray(page && page.items) ? page.items : [];
    if (!items.length) break;
    for (const book of items) {
      await plugin.updateBookMeta({
        id: Number(book.id),
        metaSource: '',
        metaAiNote: ''
      });
      totalReset += 1;
    }
    if (items.length < 200) break;
  }
  invalidateLibraryCache({ keepCovers: true });
  return { ok: true, count: totalReset };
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
    if (summaryCache && summaryCache.lastBook && summaryCache.lastBook.id === Number(id)) {
      if (currentPage >= 0) summaryCache.lastBook.currentPage = Math.trunc(Number(currentPage));
      if (totalPages > 0) summaryCache.lastBook.totalPages = Math.trunc(Number(totalPages));
      if (currentChapter >= 0) summaryCache.lastBook.currentChapter = Math.trunc(Number(currentChapter));
      summaryCache.lastBook.progressPct = Math.max(0, Math.min(100, Number(progressPct) || 0));
    }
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
  eventBus.emit(EVENTS.LIBRARY_UPDATED, { reason: 'removeBook', id: Number(id) });
  return res;
}

export async function removeLibraryBooksBatch(ids) {
  const cleanIds = Array.isArray(ids)
    ? ids.map((v) => Math.trunc(Number(v) || 0)).filter((v) => v > 0)
    : [];
  if (!cleanIds.length) return { ok: false, removedCount: 0 };
  const plugin = requirePlugin();
  if (typeof plugin.removeBooks === 'function') {
    const res = await plugin.removeBooks({ ids: cleanIds });
    invalidateLibraryCache({ keepCovers: true });
    eventBus.emit(EVENTS.LIBRARY_UPDATED, { reason: 'removeBooks', count: res && res.removedCount });
    return res;
  }
  let removedCount = 0;
  for (const id of cleanIds) {
    const r = await plugin.removeBook({ id });
    if (r && r.ok) removedCount++;
  }
  invalidateLibraryCache({ keepCovers: true });
  eventBus.emit(EVENTS.LIBRARY_UPDATED, { reason: 'removeBooks', count: removedCount });
  return { ok: removedCount > 0, removedCount };
}

export async function restoreExcludedLibraryBooks() {
  const plugin = requirePlugin();
  if (typeof plugin.restoreExcludedBooks !== 'function') {
    return { ok: false, restoredExclusions: 0, addedBooks: 0 };
  }
  const res = await plugin.restoreExcludedBooks();
  invalidateLibraryCache({ keepCovers: true });
  eventBus.emit(EVENTS.LIBRARY_UPDATED, { reason: 'restoreExcluded' });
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
// CAPAS EM ALTA DEFINIÇÃO + ANÁLISE OFF-LINE + EXTRAÇÃO PDF + DOWNLOAD INTERNET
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

export function getBookCoverDataUrl(book, { maxWidth = 420 } = {}) {
  if (!book || !book.path || !isLibraryReaderAvailable()) {
    return Promise.resolve(null);
  }
  const safeW = Math.max(140, Math.min(640, Math.round(Number(maxWidth) || 420)));
  const coverTag = String(book.coverPath || '');
  const cacheKey = `${book.path}::${coverTag}::${safeW}`;
  if (coverCache.has(cacheKey)) {
    return Promise.resolve(coverCache.get(cacheKey));
  }
  if (coverInFlight.has(cacheKey)) {
    return coverInFlight.get(cacheKey);
  }

  const useFile = canUseFileSrc();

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
          coverPath: coverTag,
          maxWidth: safeW,
          preferFile: useFile
        });
        let url = null;
        if (res && res.ok) {
          if (res.filePath && useFile) {
            url = convertLocalFileToSrc(res.filePath) || null;
          }
          if (!url && res.dataUrl) {
            url = String(res.dataUrl);
          }
        }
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

export async function analyzeLibraryBookCover(book) {
  const plugin = requirePlugin();
  if (typeof plugin.analyzeBookCover !== 'function') {
    throw new Error('Atualize o APK para usar a análise visual de capas.');
  }
  return plugin.analyzeBookCover({
    path: String((book && book.path) || ''),
    format: String((book && book.format) || ''),
    coverPath: String((book && book.coverPath) || '')
  });
}

export async function extractLibraryPdfCover(book, { maxWidth = 560 } = {}) {
  const plugin = requirePlugin();
  if (typeof plugin.extractPdfCover !== 'function') {
    throw new Error('Atualize o APK para extrair capas do PDF.');
  }
  const res = await plugin.extractPdfCover({
    id: Number((book && book.id) || 0),
    path: String((book && book.path) || ''),
    maxWidth: Math.max(240, Math.min(640, Math.round(Number(maxWidth) || 560)))
  });
  if (res && res.ok && book && book.path) {
    invalidateBookCoverCache(book.path);
  }
  return res;
}

export async function downloadLibraryBookCover(book, { maxWidth = 560 } = {}) {
  const plugin = requirePlugin();
  if (typeof plugin.downloadBookCover !== 'function') {
    throw new Error('Atualize o APK para baixar capas da Internet.');
  }
  const res = await plugin.downloadBookCover({
    id: Number((book && book.id) || 0),
    title: String((book && (book.title || book.fileName)) || ''),
    author: String((book && book.author) || ''),
    publisher: String((book && book.publisher) || ''),
    maxWidth: Math.max(240, Math.min(640, Math.round(Number(maxWidth) || 560)))
  });
  if (res && res.ok && book && book.path) {
    invalidateBookCoverCache(book.path);
  }
  return res;
}

export async function clearLibraryBookCover(book) {
  const plugin = requirePlugin();
  if (typeof plugin.clearBookCover !== 'function') {
    throw new Error('Atualize o APK para limpar capas salvas.');
  }
  const res = await plugin.clearBookCover({
    id: Number((book && book.id) || 0),
    coverPath: String((book && book.coverPath) || '')
  });
  if (book && book.path) {
    invalidateBookCoverCache(book.path);
  }
  return res;
}

// ============================================================================
// LEITOR DE PDF (SOMENTE LEITURA + ARQUIVO LOCAL + FILA PRIORITÁRIA + CACHE 120 PÁGS)
// ============================================================================

function normalizePdfRenderParams(path, pageIndex, {
  maxWidth = 1200,
  quality = 85,
  preferFile = false
} = {}) {
  const cleanPath = String(path || '');
  const idx = Math.max(0, Math.trunc(Number(pageIndex) || 0));
  const w = Math.max(180, Math.min(2200, Math.round(Number(maxWidth) || 1200)));
  const q = Math.max(55, Math.min(95, Math.round(Number(quality) || 85)));
  const useFile = Boolean(preferFile) && canUseFileSrc();
  const key = `${cleanPath}::${idx}::${w}::${q}::${useFile ? 'f' : 'b'}`;
  return { cleanPath, idx, w, q, useFile, key };
}

export function getCachedPdfBookPage(path, pageIndex, opts = {}) {
  const { useFile, key } = normalizePdfRenderParams(path, pageIndex, {
    ...opts,
    preferFile: opts.preferFile !== false
  });
  const map = useFile ? pdfFilePageCache : pdfBase64PageCache;
  if (!map.has(key)) return null;
  const hit = map.get(key);
  map.delete(key);
  map.set(key, hit);
  return hit;
}

export async function openPdfBook(path) {
  const plugin = requirePlugin();
  bumpPdfRenderGeneration();
  return plugin.openPdf({ path: String(path || '') });
}

export async function renderPdfBookPage(path, pageIndex, {
  maxWidth = 1200,
  quality = 85,
  preferFile = false,
  priority = 1,
  generation = 0
} = {}) {
  const plugin = requirePlugin();
  const { cleanPath, idx, w, q, useFile, key } = normalizePdfRenderParams(path, pageIndex, {
    maxWidth,
    quality,
    preferFile
  });
  const cacheMap = useFile ? pdfFilePageCache : pdfBase64PageCache;
  const cacheCap = useFile ? MAX_PDF_FILE_PAGE_CACHE : MAX_PDF_BASE64_PAGE_CACHE;

  if (cacheMap.has(key)) {
    const cached = cacheMap.get(key);
    cacheMap.delete(key);
    cacheMap.set(key, cached);
    return cached;
  }

  const reqPriority = Math.max(0, Math.trunc(Number(priority) || 1));
  const existingFlight = pdfPageInFlight.get(key);
  if (existingFlight && existingFlight.priority <= reqPriority) {
    return existingFlight.promise;
  }

  const reqGen = Math.max(0, Math.trunc(Number(generation) || 0));

  const promise = (async () => {
    const res = await plugin.renderPdfPage({
      path: cleanPath,
      pageIndex: idx,
      maxWidth: w,
      quality: q,
      preferFile: useFile,
      priority: reqPriority,
      generation: reqGen
    });

    if (res && res.ok && !res.cancelled) {
      let imageUrl = '';
      if (useFile && res.filePath) {
        imageUrl = convertLocalFileToSrc(res.filePath);
      }
      if (!imageUrl && res.dataUrl) {
        imageUrl = String(res.dataUrl);
      }
      const normalized = {
        ...res,
        imageUrl,
        dataUrl: useFile ? (imageUrl || res.dataUrl || '') : (res.dataUrl || imageUrl || '')
      };
      setBoundedMap(cacheMap, key, normalized, cacheCap);
      return normalized;
    }
    return res;
  })().finally(() => {
    const cur = pdfPageInFlight.get(key);
    if (cur && cur.promise === promise) {
      pdfPageInFlight.delete(key);
    }
  });

  pdfPageInFlight.set(key, { priority: reqPriority, promise });
  return promise;
}

export function prefetchPdfBookPage(path, pageIndex, {
  maxWidth = 1200,
  quality = 85,
  preferFile = true,
  priority = 10,
  generation = 0
} = {}) {
  if (!isLibraryReaderAvailable()) return;
  const idx = Math.trunc(Number(pageIndex));
  if (idx < 0) return;

  const { useFile, key } = normalizePdfRenderParams(path, idx, { maxWidth, quality, preferFile });
  const cacheMap = useFile ? pdfFilePageCache : pdfBase64PageCache;
  if (cacheMap.has(key) || pdfPageInFlight.has(key)) return;

  const gen = generation > 0 ? generation : pdfRenderGeneration;
  renderPdfBookPage(path, idx, {
    maxWidth,
    quality,
    preferFile: useFile,
    priority: Math.max(5, Number(priority) || 10),
    generation: gen
  }).catch(() => {});
}

export async function closePdfBook() {
  if (!isLibraryReaderAvailable()) return;
  bumpPdfRenderGeneration();
  try {
    await getPlugin().closePdf();
  } catch (err) {
    // Ignora erro ao fechar PDF
  }
}

// ============================================================================
// LEITOR DE EPUB (METADADOS, SUMÁRIO, CAPÍTULOS HTML, PREFETCH E BUSCA)
// ============================================================================

export async function openEpubBook(path) {
  const plugin = requirePlugin();
  const cleanPath = String(path || '');
  if (epubMetaCache.has(cleanPath)) {
    return epubMetaCache.get(cleanPath);
  }
  const res = await plugin.openEpub({ path: cleanPath });
  if (res && res.ok) {
    setBoundedMap(epubMetaCache, cleanPath, res, MAX_EPUB_META_CACHE);
  }
  return res;
}

export async function loadEpubChapter(path, chapterIndex) {
  const plugin = requirePlugin();
  const cleanPath = String(path || '');
  const idx = Math.max(0, Math.trunc(Number(chapterIndex) || 0));
  const key = `${cleanPath}::${idx}`;
  if (epubChapterCache.has(key)) {
    const cached = epubChapterCache.get(key);
    epubChapterCache.delete(key);
    epubChapterCache.set(key, cached);
    return cached;
  }
  const res = await plugin.getEpubChapter({ path: cleanPath, chapterIndex: idx });
  if (res && res.ok) {
    setBoundedMap(epubChapterCache, key, res, MAX_EPUB_CHAPTER_CACHE);
  }
  return res;
}

export function prefetchEpubChapter(path, chapterIndex) {
  if (!isLibraryReaderAvailable()) return;
  const idx = Math.trunc(Number(chapterIndex));
  if (idx < 0) return;
  const key = `${String(path || '')}::${idx}`;
  if (epubChapterCache.has(key)) return;
  loadEpubChapter(path, idx).catch(() => {});
}

export async function searchInEpubBook(path, query, { maxResults = 40 } = {}) {
  const plugin = requirePlugin();
  return plugin.searchEpub({
    path: String(path || ''),
    query: String(query || ''),
    maxResults: Number(maxResults) || 40
  });
}

// ============================================================================
// CATEGORIAS PESSOAIS VIA EXPLORADOR + SINCRONIZAÇÃO AUTOMÁTICA DE ARQUIVOS
// ============================================================================

export async function getPersonalCategoriesForPaths(paths = []) {
  const cleanPaths = (Array.isArray(paths) ? paths : []).map((p) => String(p || '').trim()).filter(Boolean);
  const plugin = getPlugin();
  if (!plugin || typeof plugin.getPersonalCategories !== 'function') {
    return { ok: true, groups: [], categoriesByPath: {} };
  }
  try {
    const res = await plugin.getPersonalCategories({ paths: cleanPaths });
    return {
      ok: true,
      groups: Array.isArray(res && res.groups) ? res.groups : [],
      categoriesByPath: (res && res.categoriesByPath && typeof res.categoriesByPath === 'object') ? res.categoriesByPath : {}
    };
  } catch (err) {
    return { ok: false, groups: [], categoriesByPath: {} };
  }
}

export async function assignPersonalCategoryToPaths(paths = [], categoryPath = '') {
  const cleanPaths = (Array.isArray(paths) ? paths : []).map((p) => String(p || '').trim()).filter(Boolean);
  const cleanCat = String(categoryPath || '').trim();
  const plugin = getPlugin();
  if (!plugin || typeof plugin.assignPersonalCategory !== 'function') {
    return { ok: false, categoryPath: cleanCat, updatedCount: 0 };
  }
  const res = await plugin.assignPersonalCategory({
    paths: cleanPaths,
    categoryPath: cleanCat
  });
  invalidateLibraryCache({ keepCovers: true });
  eventBus.emit(EVENTS.LIBRARY_UPDATED, { reason: 'personal_category', categoryPath: cleanCat });
  return res || { ok: true, categoryPath: cleanCat, updatedCount: cleanPaths.length };
}

export async function notifyExplorerTransferForLibrary(transfers = [], isCopy = false) {
  const list = Array.isArray(transfers)
    ? transfers.filter((t) => t && t.fromPath && t.toPath)
    : [];
  if (!list.length) return { ok: true, migrated: 0 };
  const plugin = getPlugin();
  if (!plugin || typeof plugin.transferPathMetadata !== 'function') {
    return { ok: false, migrated: 0 };
  }
  try {
    const res = await plugin.transferPathMetadata({
      transfers: list,
      isCopy: Boolean(isCopy)
    });
    if (res && Number(res.migrated) > 0) {
      invalidateLibraryCache({ keepCovers: true });
    }
    return res || { ok: true, migrated: 0 };
  } catch (err) {
    return { ok: false, migrated: 0 };
  }
}

let syncCatalogInFlight = null;
let lastSyncCatalogAt = 0;
export async function syncLibraryCatalogChanges({ silent = false, force = false } = {}) {
  // Revarrer 24 mil livros a cada volta ao primeiro plano (ou chamadas
  // simultâneas de várias telas) saturava ponte e disco: uma por vez e,
  // sem force, no máximo uma a cada 5 minutos. Ações explícitas do
  // Fabio passam force:true.
  if (syncCatalogInFlight) return syncCatalogInFlight;
  const now = Date.now();
  if (!force && lastSyncCatalogAt > 0 && now - lastSyncCatalogAt < 5 * 60 * 1000) {
    return { ok: true, changed: false, throttled: true };
  }
  const plugin = getPlugin();
  if (!plugin || typeof plugin.syncCatalogChanges !== 'function') {
    return { ok: true, changed: false };
  }
  syncCatalogInFlight = (async () => {
  try {
    const res = await plugin.syncCatalogChanges();
    lastSyncCatalogAt = Date.now();
    if (res && res.changed) {
      invalidateLibraryCache({ keepCovers: true });
      eventBus.emit(EVENTS.LIBRARY_UPDATED, {
        reason: 'auto_sync',
        addedBooks: Number(res.addedBooks) || 0,
        removedBooks: Number(res.removedBooks) || 0,
        updatedBooks: Number(res.updatedBooks) || 0
      });
    }
    return res || { ok: true, changed: false };
  } catch (err) {
    if (!silent) appLogger.warn('LIBRARY', 'Falha ao verificar alterações da Biblioteca', err);
    return { ok: false, changed: false };
  } finally {
    syncCatalogInFlight = null;
  }
  })();
  return syncCatalogInFlight;
}

// FIM library-service.js

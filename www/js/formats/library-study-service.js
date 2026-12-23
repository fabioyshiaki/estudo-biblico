/**
 * Serviço dedicado da camada de estudo da Biblioteca (v6):
 * - Sumário completo (library_book_toc): nativo PDF/EPUB, IA ou editado pelo usuário
 * - Marcações separadas (library_book_bookmarks): etiquetas, cores e notas pessoais
 * - Metadados enriquecidos (library_book_enrichment): idioma, profundidade, tradição,
 *   escopo bíblico, tags, resumo executivo e teses
 * - Busca inteligente (FTS5/FTS4/normalizada) para indicação de livros pela IA
 */

import { extractPdfOutline, isPdfOfflineOcrAvailable } from './library-pdf-ocr-service.js';

export const BOOKMARK_COLORS = Object.freeze([
  { id: 'study', label: 'Estudo', hex: '#2563eb' },
  { id: 'sermon', label: 'Sermão', hex: '#b45309' },
  { id: 'question', label: 'Dúvida', hex: '#b91c1c' },
  { id: 'quote', label: 'Citação', hex: '#15803d' }
]);

function getPlugin() {
  if (typeof window === 'undefined') return null;
  const cap = window.Capacitor;
  if (!cap || !cap.Plugins || !cap.Plugins.LibraryReader) return null;
  return cap.Plugins.LibraryReader;
}

export function isLibraryStudyV6Available() {
  const p = getPlugin();
  return Boolean(p && typeof p.getBookToc === 'function' && typeof p.getBookBookmarks === 'function');
}

function requirePlugin() {
  const p = getPlugin();
  if (!p) {
    throw new Error('Os recursos de sumário e marcações estão disponíveis apenas no aplicativo Android.');
  }
  return p;
}

// ============================================================================
// SUMÁRIO COMPLETO (library_book_toc)
// ============================================================================

export async function getBookToc(bookId) {
  const p = getPlugin();
  if (!p || typeof p.getBookToc !== 'function' || !bookId) {
    return { ok: true, bookId: Number(bookId) || 0, count: 0, items: [] };
  }
  const res = await p.getBookToc({ bookId: Number(bookId) });
  return {
    ok: Boolean(res && res.ok !== false),
    bookId: Number(bookId),
    count: Number(res && res.count) || 0,
    items: Array.isArray(res && res.items) ? res.items : []
  };
}

export async function replaceBookToc(bookId, items = [], {
  source = 'native',
  preserveUserEntries = true
} = {}) {
  const p = requirePlugin();
  const cleanItems = (Array.isArray(items) ? items : [])
    .filter((it) => it && String(it.title || it.label || '').trim())
    .map((it) => ({
      title: String(it.title || it.label || '').trim(),
      level: Math.max(0, Math.min(4, Number(it.level) || 0)),
      pageNumber: Math.max(0, Math.trunc(Number(it.pageNumber) || 0)),
      chapterIndex: it.chapterIndex !== undefined && it.chapterIndex !== null
        ? Math.trunc(Number(it.chapterIndex))
        : -1,
      fragment: String(it.fragment || '').trim(),
      chapterSummary: String(it.chapterSummary || '').trim(),
      source: String(it.source || source || 'native')
    }));

  return p.replaceBookToc({
    bookId: Number(bookId),
    items: cleanItems,
    source: String(source || 'native'),
    preserveUserEntries: preserveUserEntries !== false
  });
}

export async function upsertBookTocEntry(bookId, {
  id = 0,
  level = 0,
  title = '',
  pageNumber = 0,
  chapterIndex = -1,
  fragment = '',
  chapterSummary = '',
  source = 'user'
} = {}) {
  const p = requirePlugin();
  return p.upsertTocEntry({
    bookId: Number(bookId),
    id: Number(id) || 0,
    level: Math.max(0, Math.min(4, Math.trunc(Number(level) || 0))),
    title: String(title || '').trim(),
    pageNumber: Math.max(0, Math.trunc(Number(pageNumber) || 0)),
    chapterIndex: Math.trunc(Number(chapterIndex)),
    fragment: String(fragment || '').trim(),
    chapterSummary: String(chapterSummary || '').trim(),
    source: String(source || 'user')
  });
}

export async function deleteBookTocEntry(entryId) {
  const p = requirePlugin();
  return p.deleteTocEntry({ id: Number(entryId) });
}

/**
 * Garante que o sumário nativo de um PDF (PDDocumentOutline) seja importado para
 * `library_book_toc` na primeira abertura caso o livro ainda não tenha sumário salvo.
 */
export async function ensurePdfNativeTocSynced(bookId, pdfPath, { forceExtract = false } = {}) {
  if (!bookId || !pdfPath) return [];
  const saved = await getBookToc(bookId);
  if (saved.items.length > 0 && !forceExtract) {
    return saved.items;
  }
  if (!isPdfOfflineOcrAvailable()) {
    return saved.items;
  }
  try {
    const outline = await extractPdfOutline(pdfPath);
    const rawItems = Array.isArray(outline && outline.items) ? outline.items : [];
    if (!rawItems.length) return saved.items;
    const replaced = await replaceBookToc(bookId, rawItems, {
      source: 'native',
      preserveUserEntries: true
    });
    return Array.isArray(replaced && replaced.items) ? replaced.items : saved.items;
  } catch (err) {
    return saved.items;
  }
}

// ============================================================================
// MARCAÇÕES SEPARADAS (library_book_bookmarks)
// ============================================================================

export async function getBookBookmarks(bookId, { kind = '', color = '' } = {}) {
  const p = getPlugin();
  if (!p || typeof p.getBookBookmarks !== 'function' || !bookId) {
    return { ok: true, bookId: Number(bookId) || 0, count: 0, items: [] };
  }
  const res = await p.getBookBookmarks({
    bookId: Number(bookId),
    kind: String(kind || ''),
    color: String(color || '')
  });
  return {
    ok: Boolean(res && res.ok !== false),
    bookId: Number(bookId),
    count: Number(res && res.count) || 0,
    items: Array.isArray(res && res.items) ? res.items : []
  };
}

export async function saveBookBookmark(bookId, {
  id = 0,
  pageNumber = 0,
  chapterIndex = -1,
  label = '',
  note = '',
  color = 'study',
  kind = 'user'
} = {}) {
  const p = requirePlugin();
  return p.saveBookBookmark({
    bookId: Number(bookId),
    id: Number(id) || 0,
    pageNumber: Math.max(0, Math.trunc(Number(pageNumber) || 0)),
    chapterIndex: Math.trunc(Number(chapterIndex)),
    label: String(label || '').trim(),
    note: String(note || '').trim(),
    color: String(color || 'study'),
    kind: String(kind || 'user')
  });
}

export async function deleteBookBookmark(bookmarkId) {
  const p = requirePlugin();
  return p.deleteBookBookmark({ id: Number(bookmarkId) });
}

// S12 (decisão do Fabio, 23/12/2026): marcações da Biblioteca sincronizam
// entre tablet e celular com identidade e lápide. O pacote leva a
// identidade do livro (nome/tamanho/formato/título/autor), nunca o
// book_id local; livro ainda não catalogado no outro aparelho fica
// pendente preservado no nativo até aparecer.
export async function exportLibraryBookmarksSync() {
  const p = getPlugin();
  if (!p || typeof p.exportLibraryBookmarksSync !== 'function') return null;
  const res = await p.exportLibraryBookmarksSync();
  if (!res || res.ok === false) return null;
  return {
    schema: 'go_bible_library_bookmarks_sync_v1',
    items: Array.isArray(res.items) ? res.items : [],
    tombstones: Array.isArray(res.tombstones) ? res.tombstones : [],
    pendingCount: Number(res.pendingCount) || 0
  };
}

export async function importLibraryBookmarksSync(snapshot) {
  const p = getPlugin();
  if (!p || typeof p.importLibraryBookmarksSync !== 'function') return null;
  if (!snapshot || typeof snapshot !== 'object') return null;
  return p.importLibraryBookmarksSync({
    items: Array.isArray(snapshot.items) ? snapshot.items : [],
    tombstones: Array.isArray(snapshot.tombstones) ? snapshot.tombstones : []
  });
}

// ============================================================================
// ENRIQUECIMENTO BIBLIOGRÁFICO E BUSCA INTELIGENTE (FTS5/FTS4)
// ============================================================================

export async function getBookEnrichment(bookId) {
  const p = getPlugin();
  if (!p || typeof p.getBookEnrichment !== 'function' || !bookId) {
    return { ok: false, exists: false, bookId: Number(bookId) || 0 };
  }
  return p.getBookEnrichment({ bookId: Number(bookId) });
}

export async function saveBookEnrichment(bookId, payload = {}) {
  const p = requirePlugin();
  return p.saveBookEnrichment({
    bookId: Number(bookId),
    ...(payload && typeof payload === 'object' ? payload : {})
  });
}

export async function searchEnrichedLibraryBooks({
  query = '',
  bibleScope = '',
  language = '',
  depthLevel = '',
  perspective = '',
  tag = '',
  onlyEnriched = false,
  limit = 15
} = {}) {
  const p = getPlugin();
  if (!p || typeof p.searchEnrichedBooks !== 'function') {
    return { ok: false, ftsMode: 'unavailable', count: 0, items: [] };
  }
  const res = await p.searchEnrichedBooks({
    query: String(query || '').trim(),
    bibleScope: String(bibleScope || '').trim(),
    language: String(language || '').trim(),
    depthLevel: String(depthLevel || '').trim(),
    perspective: String(perspective || '').trim(),
    tag: String(tag || '').trim(),
    onlyEnriched: Boolean(onlyEnriched),
    limit: Math.max(1, Math.min(40, Math.trunc(Number(limit) || 15)))
  });
  return {
    ok: Boolean(res && res.ok !== false),
    ftsMode: String((res && res.ftsMode) || 'none'),
    count: Number(res && res.count) || 0,
    items: Array.isArray(res && res.items) ? res.items : []
  };
}

// FIM library-study-service.js

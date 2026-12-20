/**
 * Extrator puro do Índice de Versículos de um livro da
 * Biblioteca (Fase 3, lote F3-6, 19/12/2026): reaproveita o
 * detector de referências PT/EN/ES já testado em
 * core/bible-refs.js e agrega as ocorrências por livro
 * bíblico → referência → lugares no livro (página do PDF ou
 * capítulo do EPUB). Sem DOM, sem rede, sem tocar no arquivo
 * original — quem lê o texto é o serviço, somente leitura.
 *
 * Saída: { byBook: [{ bookId, bookName, totalHits, refs:
 *   [{ refKey, label, book, chapter, verse, hits,
 *      locations: [{ kind, index, label, hits }] }] }],
 *   totalRefs, totalHits, booksCount }
 */
import { findBibleReferencesInText } from '../core/bible-refs.js';
import { formatReference, getBookName } from '../core/canon.js';

/** Referências de um trecho de texto (ocorrências, sem dedup). */
export function extractVerseRefsFromText(text) {
  const clean = String(text || '');
  if (!clean.trim()) return [];
  return findBibleReferencesInText(clean, { includeChapterOnly: false })
    .filter((hit) => hit && hit.book >= 1 && hit.chapter >= 1 && hit.verse >= 1)
    .map((hit) => ({
      book: hit.book,
      chapter: hit.chapter,
      verse: hit.verse,
      refKey: `${hit.book}.${hit.chapter}.${hit.verse}`,
      label: formatReference(hit.book, hit.chapter, hit.verse)
    }));
}

/**
 * Acumulador incremental: add(text, location) por página/
 * capítulo varrido; snapshot(sortBy) devolve o índice
 * agregado ordenado ('biblical' | 'hits').
 */
export function createVerseIndexAccumulator() {
  const byBook = new Map(); // bookId -> Map(refKey -> ref)

  function add(text, location) {
    const hits = extractVerseRefsFromText(text);
    const loc = {
      kind: location && location.kind === 'chapter' ? 'chapter' : 'page',
      index: Math.max(0, Math.trunc(Number(location && location.index) || 0)),
      label: String((location && location.label) || '')
    };
    for (const hit of hits) {
      if (!byBook.has(hit.book)) byBook.set(hit.book, new Map());
      const refs = byBook.get(hit.book);
      if (!refs.has(hit.refKey)) {
        refs.set(hit.refKey, { ...hit, hits: 0, locations: new Map() });
      }
      const ref = refs.get(hit.refKey);
      ref.hits += 1;
      const locKey = `${loc.kind}:${loc.index}`;
      if (!ref.locations.has(locKey)) {
        ref.locations.set(locKey, { ...loc, hits: 0 });
      }
      ref.locations.get(locKey).hits += 1;
    }
    return hits.length;
  }

  function snapshot(sortBy = 'biblical') {
    const books = [...byBook.entries()].map(([bookId, refsMap]) => {
      const refs = [...refsMap.values()].map((ref) => ({
        refKey: ref.refKey,
        label: ref.label,
        book: ref.book,
        chapter: ref.chapter,
        verse: ref.verse,
        hits: ref.hits,
        locations: [...ref.locations.values()]
          .sort((a, b) => a.index - b.index)
      }));
      refs.sort(sortBy === 'hits'
        ? (a, b) => (b.hits - a.hits) || (a.chapter - b.chapter) || (a.verse - b.verse)
        : (a, b) => (a.chapter - b.chapter) || (a.verse - b.verse));
      return {
        bookId,
        bookName: getBookName(bookId) || `Livro ${bookId}`,
        totalHits: refs.reduce((sum, r) => sum + r.hits, 0),
        refs
      };
    });
    books.sort(sortBy === 'hits'
      ? (a, b) => (b.totalHits - a.totalHits) || (a.bookId - b.bookId)
      : (a, b) => a.bookId - b.bookId);
    return {
      byBook: books,
      totalRefs: books.reduce((sum, b) => sum + b.refs.length, 0),
      totalHits: books.reduce((sum, b) => sum + b.totalHits, 0),
      booksCount: books.length
    };
  }

  /** Restaura um snapshot salvo (cache) para continuar a varredura. */
  function restore(index) {
    byBook.clear();
    const books = index && Array.isArray(index.byBook) ? index.byBook : [];
    for (const book of books) {
      const refsMap = new Map();
      for (const ref of Array.isArray(book.refs) ? book.refs : []) {
        const locations = new Map();
        for (const loc of Array.isArray(ref.locations) ? ref.locations : []) {
          locations.set(`${loc.kind}:${loc.index}`, { ...loc });
        }
        refsMap.set(ref.refKey, { ...ref, locations });
      }
      if (refsMap.size) byBook.set(Number(book.bookId) || 0, refsMap);
    }
  }

  return { add, snapshot, restore };
}

/** Agrega de uma vez: entries = [{ text, location }]. */
export function aggregateVerseIndex(entries, sortBy = 'biblical') {
  const acc = createVerseIndexAccumulator();
  for (const entry of Array.isArray(entries) ? entries : []) {
    if (entry) acc.add(entry.text, entry.location);
  }
  return acc.snapshot(sortBy);
}

/** Filtra o índice por livro bíblico ou referência (sem acento). */
export function filterVerseIndex(index, query) {
  const q = String(query || '')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().trim();
  const books = index && Array.isArray(index.byBook) ? index.byBook : [];
  if (!q) return books;
  const norm = (s) => String(s || '')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const out = [];
  for (const book of books) {
    if (norm(book.bookName).includes(q)) {
      out.push(book);
      continue;
    }
    const refs = book.refs.filter((r) => norm(r.label).includes(q)
      || norm(`${book.bookName} ${r.chapter}`).includes(q)
      || norm(`${book.bookName} ${r.chapter}:${r.verse}`).includes(q));
    if (refs.length) {
      out.push({
        ...book,
        refs,
        totalHits: refs.reduce((sum, r) => sum + r.hits, 0)
      });
    }
  }
  return out;
}

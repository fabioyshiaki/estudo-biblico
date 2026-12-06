import { getBookName } from '../core/canon.js';
import { getBookShortAbbr } from './analytics-service.js';
import {
  ensureBiblePlacesLoaded,
  getBooksWithPlaceCounts
} from './map-gazetteer.js';

// Capítulos canônicos por livro (1..66 = 1.189 capítulos)
const BOOK_CHAPTERS = [
  0,
  50, 40, 27, 36, 34, 24, 21, 4, 31, 24, 22, 25, 29, 36, 10, 13, 10, 42, 150, 31,
  12, 8, 66, 52, 5, 48, 12, 14, 3, 9, 1, 4, 7, 3, 3, 3, 2, 14, 4,
  28, 16, 24, 21, 28, 16, 16, 13, 6, 6, 4, 4, 5, 3, 6, 4, 3, 1, 13, 5, 5, 3, 5, 1, 1, 1, 22
];

// Versículos canônicos por livro (1..66 = 31.102 versículos)
const BOOK_VERSES = [
  0,
  1533, 1213, 859, 1288, 959, 658, 618, 85, 810, 695,
  816, 719, 942, 822, 280, 406, 167, 1070, 2461, 915,
  222, 117, 1292, 1364, 154, 1273, 357, 197, 73, 146,
  21, 48, 105, 47, 56, 53, 38, 211, 55,
  1071, 678, 1151, 879, 1007, 433, 437, 257, 149, 155,
  104, 95, 89, 47, 113, 83, 46, 25, 303, 108,
  105, 61, 105, 13, 14, 25, 404
];

// Extensão canônica aproximada em caracteres por livro (base padrão PT-BR, ~3,45M caracteres)
const BOOK_CHARS = [
  0,
  160200, 134800, 103100, 135900, 116400, 79500, 78200, 10600, 103400, 86900,
  102600, 96400, 88700, 110900, 32600, 46800, 25400, 78900, 177400, 63900,
  24500, 11800, 152800, 168900, 14900, 156400, 47600, 21800, 8600, 17400,
  2700, 5600, 12800, 5400, 6500, 6800, 4700, 26900, 7600,
  96400, 61800, 101200, 77900, 99600, 41200, 40100, 25800, 14200, 14100,
  9600, 9100, 8400, 4600, 10800, 7800, 4400, 1950, 30400, 10300,
  10600, 6800, 10200, 1260, 1290, 2850, 47900
];

export const LITERARY_GENRES = [
  { id: 'pentateuch', label: 'Pentateuco (Lei)', shortLabel: 'Lei', color: '#2563eb', testament: 'AT', books: [1, 2, 3, 4, 5] },
  { id: 'historical', label: 'Narrativas Históricas', shortLabel: 'Históricos', color: '#0d9488', testament: 'AT', books: [6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17] },
  { id: 'poetic', label: 'Poesia e Sabedoria', shortLabel: 'Poéticos', color: '#7c3aed', testament: 'AT', books: [18, 19, 20, 21, 22] },
  { id: 'major_prophets', label: 'Profetas Maiores', shortLabel: 'Prof. Maiores', color: '#d97706', testament: 'AT', books: [23, 24, 25, 26, 27] },
  { id: 'minor_prophets', label: 'Profetas Menores', shortLabel: 'Prof. Menores', color: '#ea580c', testament: 'AT', books: [28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39] },
  { id: 'gospels_acts', label: 'Evangelhos e Atos', shortLabel: 'Evangelhos/Atos', color: '#059669', testament: 'NT', books: [40, 41, 42, 43, 44] },
  { id: 'epistles', label: 'Epístolas (Paulinas e Gerais)', shortLabel: 'Epístolas', color: '#4f46e5', testament: 'NT', books: [45, 46, 47, 48, 49, 50, 51, 52, 53, 54, 55, 56, 57, 58, 59, 60, 61, 62, 63, 64, 65] },
  { id: 'apocalyptic', label: 'Apocalíptica', shortLabel: 'Apocalipse', color: '#e11d48', testament: 'NT', books: [66] }
];

const GENRE_BY_BOOK = (() => {
  const map = new Map();
  for (const g of LITERARY_GENRES) {
    for (const b of g.books) map.set(b, g);
  }
  return map;
})();

const TOTAL_CANON_CHARS = BOOK_CHARS.reduce((acc, n) => acc + n, 0) || 1;

/**
 * Monta o dataset completo da aba Literário (66 livros) cruzando:
 * tamanho canônico (caracteres, capítulos e versículos), gênero literário e densidade geográfica (OpenBible).
 */
export async function buildCanonXrayData({
  sortBy = 'canon', // 'canon' | 'chars' | 'verses' | 'chapters' | 'places' | 'genre'
  filterTestament = 'all', // 'all' | 'AT' | 'NT'
  filterGenre = 'all'
} = {}) {
  await ensureBiblePlacesLoaded().catch(() => false);
  const placeCountsList = getBooksWithPlaceCounts();
  const placesByBook = new Map();
  for (const item of Array.isArray(placeCountsList) ? placeCountsList : []) {
    if (item && item.book) {
      placesByBook.set(Number(item.book), Number(item.count) || 0);
    }
  }

  let totalChapters = 0;
  let totalVerses = 0;
  let totalChars = 0;
  let otVerses = 0;
  let ntVerses = 0;
  let otChars = 0;
  let ntChars = 0;
  let maxVerses = 1;
  let maxChars = 1;
  let maxPlaces = 1;

  const allBooks = [];
  for (let b = 1; b <= 66; b++) {
    const chapters = BOOK_CHAPTERS[b] || 1;
    const verses = BOOK_VERSES[b] || 1;
    const chars = BOOK_CHARS[b] || (verses * 110);
    const placesCount = placesByBook.get(b) || 0;
    const genre = GENRE_BY_BOOK.get(b) || LITERARY_GENRES[0];
    const testament = b <= 39 ? 'AT' : 'NT';

    totalChapters += chapters;
    totalVerses += verses;
    totalChars += chars;
    if (testament === 'AT') {
      otVerses += verses;
      otChars += chars;
    } else {
      ntVerses += verses;
      ntChars += chars;
    }

    if (verses > maxVerses) maxVerses = verses;
    if (chars > maxChars) maxChars = chars;
    if (placesCount > maxPlaces) maxPlaces = placesCount;

    allBooks.push({
      book: b,
      name: getBookName(b),
      abbr: getBookShortAbbr(b),
      testament,
      genreId: genre.id,
      genreLabel: genre.label,
      genreShortLabel: genre.shortLabel,
      genreColor: genre.color,
      chapters,
      verses,
      chars,
      placesCount,
      avgVersesPerChapter: Number((verses / chapters).toFixed(1)),
      canonSharePct: Number(((verses / 31102) * 100).toFixed(2)),
      canonCharSharePct: Number(((chars / TOTAL_CANON_CHARS) * 100).toFixed(2))
    });
  }

  // Distribuição por gênero literário
  const genreBreakdown = LITERARY_GENRES.map((g) => {
    const gBooks = allBooks.filter((bk) => bk.genreId === g.id);
    const gVerses = gBooks.reduce((acc, bk) => acc + bk.verses, 0);
    const gChars = gBooks.reduce((acc, bk) => acc + bk.chars, 0);
    const gChapters = gBooks.reduce((acc, bk) => acc + bk.chapters, 0);
    const gPlaces = gBooks.reduce((acc, bk) => acc + bk.placesCount, 0);
    return {
      id: g.id,
      label: g.label,
      shortLabel: g.shortLabel,
      color: g.color,
      testament: g.testament,
      bookCount: gBooks.length,
      chapters: gChapters,
      verses: gVerses,
      chars: gChars,
      placesCount: gPlaces,
      sharePct: totalVerses > 0 ? Number(((gVerses / totalVerses) * 100).toFixed(1)) : 0,
      charSharePct: totalChars > 0 ? Number(((gChars / totalChars) * 100).toFixed(1)) : 0
    };
  });

  // Aplica filtros e ordenação
  let filtered = allBooks.slice();
  if (filterTestament === 'AT' || filterTestament === 'NT') {
    filtered = filtered.filter((bk) => bk.testament === filterTestament);
  }
  if (filterGenre && filterGenre !== 'all') {
    filtered = filtered.filter((bk) => bk.genreId === filterGenre);
  }

  if (sortBy === 'chars') {
    filtered.sort((a, b) => (b.chars - a.chars) || (a.book - b.book));
  } else if (sortBy === 'verses') {
    filtered.sort((a, b) => (b.verses - a.verses) || (a.book - b.book));
  } else if (sortBy === 'chapters') {
    filtered.sort((a, b) => (b.chapters - a.chapters) || (b.verses - a.verses));
  } else if (sortBy === 'places') {
    filtered.sort((a, b) => (b.placesCount - a.placesCount) || (b.verses - a.verses));
  } else if (sortBy === 'genre') {
    const order = new Map(LITERARY_GENRES.map((g, idx) => [g.id, idx]));
    filtered.sort((a, b) => ((order.get(a.genreId) ?? 9) - (order.get(b.genreId) ?? 9)) || (a.book - b.book));
  } else {
    filtered.sort((a, b) => a.book - b.book);
  }

  const topPlaceBook = allBooks.slice().sort((a, b) => b.placesCount - a.placesCount)[0] || null;

  return {
    totalBooks: allBooks.length,
    totalChapters,
    totalVerses,
    totalChars,
    otVerses,
    ntVerses,
    otChars,
    ntChars,
    otPct: Number(((otVerses / totalVerses) * 100).toFixed(1)),
    ntPct: Number(((ntVerses / totalVerses) * 100).toFixed(1)),
    maxVerses,
    maxChars,
    maxPlaces,
    topPlaceBook,
    genreBreakdown,
    books: filtered,
    allBooks
  };
}

// FIM canon-xray-analytics.js

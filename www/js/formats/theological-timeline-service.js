/**
 * Linha do Tempo Teológica de um Tema (Fase 3, lote F3-3,
 * 19/12/2026): regras (7 faixas canônicas + 12 temas curados
 * com códigos Strong reais) e serviço de cruzamento 100%
 * offline dos módulos já instalados no tablet.
 *
 * Fontes com degradação independente (Promise.allSettled +
 * prazo por fonte): Texto Original (ocorrências por Strong),
 * Tópicos de Nave, Profecias e 613 Mandamentos. Se um módulo
 * faltar, os outros funcionam e a tela declara a falta.
 * Ocorrências e referências são Fato; o agrupamento por tema
 * nas fontes de catálogo é Modelo (busca por termo).
 */
import { CANON_BOOKS } from '../core/canon.js';
import { searchMaculaOccurrences, getMaculaStatus } from './macula-service.js';
import { getDataPackageRecords } from './data-packages-service.js';
import { loadProfeciasPayne } from './profecias-payne-service.js';
import { loadMandamentos } from './ponto5-bancos.js';

export const CANON_ERAS = Object.freeze([
  { id: 'pentateuco', label: 'Pentateuco', short: 'Pentat.', books: [1, 2, 3, 4, 5] },
  { id: 'historicos', label: 'Históricos', short: 'Histór.', books: [6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17] },
  { id: 'poeticos', label: 'Poéticos e Sabedoria', short: 'Poétic.', books: [18, 19, 20, 21, 22] },
  { id: 'profetas', label: 'Profetas', short: 'Profet.', books: [23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39] },
  { id: 'evangelhos', label: 'Evangelhos e Atos', short: 'Evang.', books: [40, 41, 42, 43, 44] },
  { id: 'epistolas', label: 'Epístolas', short: 'Epíst.', books: Array.from({ length: 21 }, (_, i) => 45 + i) },
  { id: 'apocalipse', label: 'Apocalipse', short: 'Ap.', books: [66] }
]);

export const THEOLOGICAL_THEMES = Object.freeze([
  { id: 'alianca', label: 'Aliança', strongs: ['H1285', 'G1242'], terms: ['alianca', 'covenant', 'pacto'] },
  { id: 'sacrificio', label: 'Sacrifício', strongs: ['H2077', 'H5930', 'G2378'], terms: ['sacrificio', 'sacrifice', 'holocausto', 'oferta'] },
  { id: 'espirito', label: 'Espírito', strongs: ['H7307', 'G4151'], terms: ['espirito', 'spirit', 'espirito santo'] },
  { id: 'reino', label: 'Reino', strongs: ['H4438', 'H4467', 'G932'], terms: ['reino', 'kingdom', 'reino de deus'] },
  { id: 'messias', label: 'Messias / Ungido', strongs: ['H4899', 'G5547'], terms: ['messias', 'cristo', 'ungido', 'christ', 'messiah'] },
  { id: 'graca', label: 'Graça', strongs: ['H2580', 'H2617', 'G5485'], terms: ['graca', 'grace', 'misericordia', 'benignidade'] },
  { id: 'templo', label: 'Templo', strongs: ['H1964', 'H4720', 'G3485', 'G2411'], terms: ['templo', 'temple', 'santuario', 'tabernaculo'] },
  { id: 'justica', label: 'Justiça', strongs: ['H6664', 'H6666', 'G1343'], terms: ['justica', 'justice', 'justificacao', 'righteousness'] },
  { id: 'ressurreicao', label: 'Ressurreição', strongs: ['H2421', 'H6965', 'G386'], terms: ['ressurreicao', 'resurrection', 'ressuscitar'] },
  { id: 'pastoreio', label: 'Pastoreio', strongs: ['H7462', 'G4166'], terms: ['pastor', 'pastoreio', 'shepherd', 'ovelhas'] },
  { id: 'santidade', label: 'Santidade', strongs: ['H6944', 'G40'], terms: ['santidade', 'santo', 'holiness', 'santificacao'] },
  { id: 'redencao', label: 'Redenção', strongs: ['H1350', 'H6299', 'G629', 'G3085'], terms: ['redencao', 'redemption', 'resgate', 'remidor'] }
]);

export function normalizeThemeKey(value) {
  return String(value || '')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/\s+/g, ' ').trim();
}

export function eraForBook(book) {
  const b = Number(book) || 0;
  return CANON_ERAS.find((era) => era.books.includes(b)) || null;
}

/** Agrupa ocorrências [{book,...}] nas 7 faixas canônicas. */
export function groupOccurrencesByEra(occurrences) {
  const byEra = new Map(CANON_ERAS.map((era) => [era.id, { era, count: 0, verses: [] }]));
  const seenVerse = new Set();
  for (const occ of occurrences || []) {
    const era = eraForBook(occ.book);
    if (!era) continue;
    const bucket = byEra.get(era.id);
    bucket.count += 1;
    const key = `${occ.book}:${occ.chapter}:${occ.verse}`;
    if (!seenVerse.has(key)) {
      seenVerse.add(key);
      bucket.verses.push(occ);
    }
  }
  for (const bucket of byEra.values()) {
    bucket.verses.sort((a, b) => (a.book - b.book)
      || (a.chapter - b.chapter) || (a.verse - b.verse));
  }
  return [...byEra.values()];
}

/**
 * Resolve a entrada do usuário: tema curado, código Strong
 * (H1285/G1242) ou termo livre.
 * Saída: { label, strongs, terms, themeId }
 */
export function resolveThemeQuery({ themeId = '', query = '' } = {}) {
  const theme = THEOLOGICAL_THEMES.find((t) => t.id === themeId);
  if (theme) {
    return { label: theme.label, strongs: [...theme.strongs], terms: [...theme.terms], themeId: theme.id };
  }
  const raw = String(query || '').trim();
  const strongMatch = raw.toUpperCase().match(/^[HG]\d{1,5}$/);
  if (strongMatch) {
    return { label: strongMatch[0], strongs: [strongMatch[0]], terms: [], themeId: '' };
  }
  const key = normalizeThemeKey(raw);
  const byName = THEOLOGICAL_THEMES.find((t) => normalizeThemeKey(t.label) === key
    || t.terms.includes(key));
  if (byName) {
    return { label: byName.label, strongs: [...byName.strongs], terms: [...byName.terms], themeId: byName.id };
  }
  return { label: raw, strongs: [], terms: key ? [key] : [], themeId: '' };
}

function withDeadline(promise, fallback, ms = 9000) {
  return Promise.race([
    Promise.resolve(promise).catch(() => fallback),
    new Promise((resolve) => { setTimeout(() => resolve(fallback), ms); })
  ]);
}

function matchesTerms(haystack, terms) {
  if (!terms.length) return false;
  const hay = normalizeThemeKey(haystack);
  return terms.some((term) => hay.includes(term));
}

const BOOK_BY_KEY = new Map();
for (const book of CANON_BOOKS) {
  if (book.id > 66) continue;
  BOOK_BY_KEY.set(normalizeThemeKey(book.abbr), book.id);
  BOOK_BY_KEY.set(normalizeThemeKey(book.name), book.id);
}

/** "Gn 3:15" / "Gênesis 3:15" → { book, chapter, verse } ou null. */
export function parseThemeRef(rawRef) {
  const raw = String(rawRef || '').trim();
  const match = raw.match(/^(.+?)\s+(\d{1,3})(?:\s*[:.]\s*(\d{1,3}))?/);
  if (!match) return null;
  const book = BOOK_BY_KEY.get(normalizeThemeKey(match[1]));
  if (!book) return null;
  return { book, chapter: Number(match[2]) || 1, verse: Number(match[3]) || 1 };
}

async function loadOriginalOccurrences(resolved) {
  const queries = resolved.strongs.map((strong) => (
    searchMaculaOccurrences({ strong, limit: 500 })));
  if (!queries.length && resolved.label) {
    queries.push(searchMaculaOccurrences({ lemma: resolved.label, limit: 500 }));
  }
  if (!queries.length) return { occurrences: [], truncated: false, available: true };
  const results = await Promise.allSettled(queries);
  const occurrences = [];
  let truncated = false;
  let anyOk = false;
  for (const result of results) {
    if (result.status !== 'fulfilled' || !Array.isArray(result.value)) continue;
    anyOk = true;
    if (result.value.length >= 500) truncated = true;
    for (const row of result.value) {
      occurrences.push({
        book: Number(row.book) || 0,
        chapter: Number(row.chapter) || 0,
        verse: Number(row.verse) || 0,
        surface: row.surface || '',
        lemma: row.lemma || '',
        translit: row.translit || '',
        strong: row.strong || '',
        gloss: row.gloss_en || ''
      });
    }
  }
  occurrences.sort((a, b) => (a.book - b.book)
    || (a.chapter - b.chapter) || (a.verse - b.verse));
  // Sem ocorrências, distinguir "tema ausente" de "base ausente":
  // a tela declara a falta da base em vez de fingir tema vazio.
  let available = anyOk;
  if (!occurrences.length) {
    const status = await getMaculaStatus().catch(() => null);
    available = Boolean(status && (status.valid || status.available));
  }
  return { occurrences, truncated, available };
}

async function loadNaveTopics(resolved) {
  const records = await getDataPackageRecords('nave-topicos');
  if (!Array.isArray(records)) return null;
  return records
    .filter((topic) => matchesTerms(
      `${topic.name || ''} ${topic.nomeOriginal || ''}`, resolved.terms))
    .sort((a, b) => (Number(b.refCount) || 0) - (Number(a.refCount) || 0))
    .slice(0, 30)
    .map((topic) => ({
      id: topic.id,
      name: topic.name || 'Tema',
      refCount: Number(topic.refCount) || 0,
      refs: (topic.subtopics || [])
        .flatMap((sub) => (sub.refs || []))
        .filter((ref) => ref && ref.book >= 1 && ref.book <= 66)
        .slice(0, 6)
        .map((ref) => ({ book: ref.book, chapter: ref.chapter, verse: ref.verse || 1 }))
    }));
}

async function loadProphecies(resolved) {
  let arr = null;
  try {
    arr = await loadProfeciasPayne();
  } catch (err) {
    return null;
  }
  if (!arr || !arr.length) return null;
  return arr
    .filter((item) => matchesTerms(
      `${item.desc || ''} ${item.sub || ''} ${item.category || ''} `
      + `${item.group || ''} ${item.text || ''} `
      + `${Array.isArray(item.keywords) ? item.keywords.join(' ') : ''}`,
      resolved.terms))
    .slice(0, 30)
    .map((item) => ({
      refLabel: String(item.ref || ''),
      ref: parseThemeRef(item.ref),
      prophet: String(item.prophet || ''),
      desc: String(item.desc || '').slice(0, 280),
      status: String(item.status || '')
    }));
}

async function loadCommandments(resolved) {
  const payload = await loadMandamentos();
  const list = (payload && payload.mandamentos) || [];
  return list
    .filter((item) => matchesTerms(
      item._buscaKey || `${item.conceito || ''} ${item.ref || ''}`, resolved.terms))
    .slice(0, 30)
    .map((item) => ({
      n: item.n,
      conceito: String(item.conceito || ''),
      refLabel: String(item.ref || ''),
      ref: parseThemeRef(item.ref)
    }));
}

/**
 * Cruza o tema nas 4 fontes. Saída:
 * { resolved, eras, totalOccurrences, truncated,
 *   sources: { original: {available}, nave, prophecies,
 *   commandments } } — fonte ausente volta null (declarada).
 */
export async function loadTheologicalTimeline({ themeId = '', query = '' } = {}) {
  const resolved = resolveThemeQuery({ themeId, query });
  const [original, nave, prophecies, commandments] = await Promise.all([
    withDeadline(loadOriginalOccurrences(resolved),
      { occurrences: [], truncated: false, available: false }),
    withDeadline(loadNaveTopics(resolved), null),
    withDeadline(loadProphecies(resolved), null),
    withDeadline(loadCommandments(resolved), null)
  ]);
  return {
    resolved,
    eras: groupOccurrencesByEra(original.occurrences),
    totalOccurrences: original.occurrences.length,
    truncated: original.truncated,
    sources: {
      originalAvailable: original.available,
      nave,
      prophecies,
      commandments
    }
  };
}

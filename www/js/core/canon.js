export const CANON_BOOKS = Object.freeze([
  { id: 1, name: 'Gênesis', abbr: 'Gn', testament: 'AT', chapters: 50 },
  { id: 2, name: 'Êxodo', abbr: 'Êx', testament: 'AT', chapters: 40 },
  { id: 3, name: 'Levítico', abbr: 'Lv', testament: 'AT', chapters: 27 },
  { id: 4, name: 'Números', abbr: 'Nm', testament: 'AT', chapters: 36 },
  { id: 5, name: 'Deuteronômio', abbr: 'Dt', testament: 'AT', chapters: 34 },
  { id: 6, name: 'Josué', abbr: 'Js', testament: 'AT', chapters: 24 },
  { id: 7, name: 'Juízes', abbr: 'Jz', testament: 'AT', chapters: 21 },
  { id: 8, name: 'Rute', abbr: 'Rt', testament: 'AT', chapters: 4 },
  { id: 9, name: '1 Samuel', abbr: '1Sm', testament: 'AT', chapters: 31 },
  { id: 10, name: '2 Samuel', abbr: '2Sm', testament: 'AT', chapters: 24 },
  { id: 11, name: '1 Reis', abbr: '1Rs', testament: 'AT', chapters: 22 },
  { id: 12, name: '2 Reis', abbr: '2Rs', testament: 'AT', chapters: 25 },
  { id: 13, name: '1 Crônicas', abbr: '1Cr', testament: 'AT', chapters: 29 },
  { id: 14, name: '2 Crônicas', abbr: '2Cr', testament: 'AT', chapters: 36 },
  { id: 15, name: 'Esdras', abbr: 'Ed', testament: 'AT', chapters: 10 },
  { id: 16, name: 'Neemias', abbr: 'Ne', testament: 'AT', chapters: 13 },
  { id: 17, name: 'Ester', abbr: 'Et', testament: 'AT', chapters: 10 },
  { id: 18, name: 'Jó', abbr: 'Jó', testament: 'AT', chapters: 42 },
  { id: 19, name: 'Salmos', abbr: 'Sl', testament: 'AT', chapters: 150 },
  { id: 20, name: 'Provérbios', abbr: 'Pv', testament: 'AT', chapters: 31 },
  { id: 21, name: 'Eclesiastes', abbr: 'Ec', testament: 'AT', chapters: 12 },
  { id: 22, name: 'Cantares', abbr: 'Ct', testament: 'AT', chapters: 8 },
  { id: 23, name: 'Isaías', abbr: 'Is', testament: 'AT', chapters: 66 },
  { id: 24, name: 'Jeremias', abbr: 'Jr', testament: 'AT', chapters: 52 },
  { id: 25, name: 'Lamentações', abbr: 'Lm', testament: 'AT', chapters: 5 },
  { id: 26, name: 'Ezequiel', abbr: 'Ez', testament: 'AT', chapters: 48 },
  { id: 27, name: 'Daniel', abbr: 'Dn', testament: 'AT', chapters: 12 },
  { id: 28, name: 'Oseias', abbr: 'Os', testament: 'AT', chapters: 14 },
  { id: 29, name: 'Joel', abbr: 'Jl', testament: 'AT', chapters: 3 },
  { id: 30, name: 'Amós', abbr: 'Am', testament: 'AT', chapters: 9 },
  { id: 31, name: 'Obadias', abbr: 'Ob', testament: 'AT', chapters: 1 },
  { id: 32, name: 'Jonas', abbr: 'Jn', testament: 'AT', chapters: 4 },
  { id: 33, name: 'Miqueias', abbr: 'Mq', testament: 'AT', chapters: 7 },
  { id: 34, name: 'Naum', abbr: 'Na', testament: 'AT', chapters: 3 },
  { id: 35, name: 'Habacuque', abbr: 'Hc', testament: 'AT', chapters: 3 },
  { id: 36, name: 'Sofonias', abbr: 'Sf', testament: 'AT', chapters: 3 },
  { id: 37, name: 'Ageu', abbr: 'Ag', testament: 'AT', chapters: 2 },
  { id: 38, name: 'Zacarias', abbr: 'Zc', testament: 'AT', chapters: 14 },
  { id: 39, name: 'Malaquias', abbr: 'Ml', testament: 'AT', chapters: 4 },
  { id: 40, name: 'Mateus', abbr: 'Mt', testament: 'NT', chapters: 28 },
  { id: 41, name: 'Marcos', abbr: 'Mc', testament: 'NT', chapters: 16 },
  { id: 42, name: 'Lucas', abbr: 'Lc', testament: 'NT', chapters: 24 },
  { id: 43, name: 'João', abbr: 'Jo', testament: 'NT', chapters: 21 },
  { id: 44, name: 'Atos', abbr: 'At', testament: 'NT', chapters: 28 },
  { id: 45, name: 'Romanos', abbr: 'Rm', testament: 'NT', chapters: 16 },
  { id: 46, name: '1 Coríntios', abbr: '1Co', testament: 'NT', chapters: 16 },
  { id: 47, name: '2 Coríntios', abbr: '2Co', testament: 'NT', chapters: 13 },
  { id: 48, name: 'Gálatas', abbr: 'Gl', testament: 'NT', chapters: 6 },
  { id: 49, name: 'Efésios', abbr: 'Ef', testament: 'NT', chapters: 6 },
  { id: 50, name: 'Filipenses', abbr: 'Fp', testament: 'NT', chapters: 4 },
  { id: 51, name: 'Colossenses', abbr: 'Cl', testament: 'NT', chapters: 4 },
  { id: 52, name: '1 Tessalonicenses', abbr: '1Ts', testament: 'NT', chapters: 5 },
  { id: 53, name: '2 Tessalonicenses', abbr: '2Ts', testament: 'NT', chapters: 3 },
  { id: 54, name: '1 Timóteo', abbr: '1Tm', testament: 'NT', chapters: 6 },
  { id: 55, name: '2 Timóteo', abbr: '2Tm', testament: 'NT', chapters: 4 },
  { id: 56, name: 'Tito', abbr: 'Tt', testament: 'NT', chapters: 3 },
  { id: 57, name: 'Filemom', abbr: 'Fm', testament: 'NT', chapters: 1 },
  { id: 58, name: 'Hebreus', abbr: 'Hb', testament: 'NT', chapters: 13 },
  { id: 59, name: 'Tiago', abbr: 'Tg', testament: 'NT', chapters: 5 },
  { id: 60, name: '1 Pedro', abbr: '1Pe', testament: 'NT', chapters: 5 },
  { id: 61, name: '2 Pedro', abbr: '2Pe', testament: 'NT', chapters: 3 },
  { id: 62, name: '1 João', abbr: '1Jo', testament: 'NT', chapters: 5 },
  { id: 63, name: '2 João', abbr: '2Jo', testament: 'NT', chapters: 1 },
  { id: 64, name: '3 João', abbr: '3Jo', testament: 'NT', chapters: 1 },
  { id: 65, name: 'Judas', abbr: 'Jd', testament: 'NT', chapters: 1 },
  { id: 66, name: 'Apocalipse', abbr: 'Ap', testament: 'NT', chapters: 22 },
  { id: 67, name: 'Tobias', abbr: 'Tb', testament: 'DC', chapters: 14, isDeuterocanonical: true },
  { id: 68, name: 'Judite', abbr: 'Jt', testament: 'DC', chapters: 16, isDeuterocanonical: true },
  { id: 69, name: 'Sabedoria', abbr: 'Sb', testament: 'DC', chapters: 19, isDeuterocanonical: true },
  { id: 70, name: 'Eclesiástico', abbr: 'Eclo', testament: 'DC', chapters: 51, isDeuterocanonical: true },
  { id: 71, name: 'Baruque', abbr: 'Br', testament: 'DC', chapters: 6, isDeuterocanonical: true },
  { id: 72, name: '1 Macabeus', abbr: '1Mc', testament: 'DC', chapters: 16, isDeuterocanonical: true },
  { id: 73, name: '2 Macabeus', abbr: '2Mc', testament: 'DC', chapters: 15, isDeuterocanonical: true },
  { id: 74, name: '1 Esdras', abbr: '1Ed', testament: 'DC', chapters: 9, isDeuterocanonical: true },
  { id: 75, name: '2 Esdras', abbr: '2Ed', testament: 'DC', chapters: 16, isDeuterocanonical: true },
  { id: 76, name: 'Oração de Manassés', abbr: 'Mn', testament: 'DC', chapters: 1, isDeuterocanonical: true },
  { id: 77, name: 'Carta de Jeremias', abbr: 'CJr', testament: 'DC', chapters: 1, isDeuterocanonical: true },
  { id: 78, name: 'Acréscimos a Ester', abbr: 'AdEt', testament: 'DC', chapters: 6, isDeuterocanonical: true },
  { id: 79, name: 'Cântico dos Três Jovens', abbr: 'Ct3J', testament: 'DC', chapters: 1, isDeuterocanonical: true },
  { id: 80, name: 'Susana', abbr: 'Sus', testament: 'DC', chapters: 1, isDeuterocanonical: true },
  { id: 81, name: 'Bel e o Dragão', abbr: 'Bel', testament: 'DC', chapters: 1, isDeuterocanonical: true }
]);

// Os 7 livros deuterocanônicos principais da Bíblia Católica
export const DEUTEROCANON_IDS = Object.freeze([67, 68, 69, 70, 71, 72, 73]);

// Ordem canônica do Antigo Testamento integrando os 7 deuterocanônicos nas posições católicas
export const CATHOLIC_OT_ORDER = Object.freeze([
  1, 2, 3, 4, 5,
  6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16,
  67, 68, 17, 72, 73,
  18, 19, 20, 21, 22, 69, 70,
  23, 24, 25, 71, 26, 27,
  28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39
]);

// Ordem completa (AT + Deuterocanônicos integrados + NT + extras)
const CATHOLIC_FULL_ORDER = Object.freeze([
  ...CATHOLIC_OT_ORDER,
  40, 41, 42, 43, 44, 45, 46, 47, 48, 49, 50, 51, 52, 53,
  54, 55, 56, 57, 58, 59, 60, 61, 62, 63, 64, 65, 66,
  74, 75, 76, 77, 78, 79, 80, 81
]);

// Quantidade de versículos protocanônicos (hebraico) por capítulo de Ester (caps. 1..10)
const ESTHER_PROTO_MAX_VERSES = Object.freeze([0, 22, 23, 15, 17, 14, 14, 10, 17, 32, 3]);

const bookMap = new Map(CANON_BOOKS.map((b) => [b.id, b]));
const catholicOrderRank = new Map(CATHOLIC_FULL_ORDER.map((id, idx) => [id, idx]));

export function getBookMeta(bookId) {
  const num = Number(bookId);
  const found = bookMap.get(num);
  if (found) return found;
  return {
    id: num,
    name: `Livro ${num}`,
    abbr: `L${num}`,
    testament: num >= 67 ? 'DC' : 'OUTRO',
    chapters: 1,
    isDeuterocanonical: num >= 67
  };
}

export function getBookName(bookId) {
  return getBookMeta(bookId).name;
}

export function getBookAbbr(bookId) {
  return getBookMeta(bookId).abbr;
}

export function isDeuterocanonicalBook(bookId) {
  const num = Number(bookId);
  if (!Number.isFinite(num)) return false;
  const meta = bookMap.get(num);
  return Boolean((meta && (meta.isDeuterocanonical || meta.testament === 'DC')) || num >= 67);
}

export function isDeuterocanonicalChapter(bookId, chapter) {
  const b = Number(bookId);
  const c = Number(chapter);
  if (!Number.isFinite(b) || !Number.isFinite(c)) return false;
  if (isDeuterocanonicalBook(b)) return true;
  if (b === 27 && c >= 13) return true; // Daniel 13 (Susana) e 14 (Bel e o Dragão)
  if (b === 17 && c >= 11) return true; // Ester 11–16 (acréscimos gregos/Vulgata)
  return false;
}

export function isDeuterocanonicalVerse(bookId, chapter, verse, chapterMaxVerse = 0) {
  const b = Number(bookId);
  const c = Number(chapter);
  const v = Number(verse);
  if (!Number.isFinite(b) || !Number.isFinite(c) || !Number.isFinite(v)) return false;
  if (isDeuterocanonicalChapter(b, c)) return true;

  // Daniel 3:24–90 (Oração de Azarias e Cântico dos Três Jovens) — só quando o cap. tem > 33 versos
  if (b === 27 && c === 3 && Number(chapterMaxVerse) > 33 && v >= 24 && v <= 90) {
    return true;
  }

  // Ester 10:4–13 e eventuais versículos extras após o limite protocanônico
  if (b === 17 && c >= 1 && c <= 10) {
    const protoMax = ESTHER_PROTO_MAX_VERSES[c] || 0;
    if (protoMax > 0 && v > protoMax) {
      return true;
    }
  }

  return false;
}

export function getExtraDeuterocanonChapters(bookId) {
  const b = Number(bookId);
  if (b === 27) return [13, 14];
  if (b === 17) return [11, 12, 13, 14, 15, 16];
  return [];
}

export function getCanonicalOrderIndex(bookId) {
  const num = Number(bookId);
  if (catholicOrderRank.has(num)) return catholicOrderRank.get(num);
  return 1000 + (Number.isFinite(num) ? num : 999);
}

export function sortBooksCanonicalOrder(bookIds, { integrateDeuterocanon = true } = {}) {
  const unique = Array.from(new Set(
    (Array.isArray(bookIds) ? bookIds : [])
      .map((n) => Number(n))
      .filter((n) => Number.isFinite(n) && n > 0)
  ));
  if (!integrateDeuterocanon) {
    return unique.sort((a, b) => a - b);
  }
  return unique.sort((a, b) => getCanonicalOrderIndex(a) - getCanonicalOrderIndex(b));
}

export function formatReference(bookId, chapter, verse = null) {
  const name = getBookName(bookId);
  if (verse !== null && verse !== undefined) {
    return `${name} ${chapter}:${verse}`;
  }
  return `${name} ${chapter}`;
}

// Versículos por capítulo na ARC (66 livros), contados do ARC.json do
// Fabio: cânon/referências é o mínimo embutido permitido (§4.14) e serve
// para validar/limitar referência antes de ela chegar a qualquer tela
// (defeito Malaquias 1:18 no cartão do Nave, 18/12/2026).
const ARC_VERSES_PER_CHAPTER = Object.freeze([
  '31,25,24,26,32,22,24,22,29,32,32,20,18,24,21,16,27,33,38,18,34,24,20,67,34,35,46,22,35,43,55,32,20,31,29,43,36,30,23,23,57,38,34,34,28,34,31,22,33,26',
  '22,25,22,31,23,30,25,32,35,29,10,51,22,31,27,36,16,27,25,26,36,31,33,18,40,37,21,43,46,38,18,35,23,35,35,38,29,31,43,38',
  '17,16,17,35,19,30,38,36,24,20,47,8,59,57,33,34,16,30,37,27,24,33,44,23,55,46,34',
  '54,34,51,49,31,27,89,26,23,36,35,16,33,45,41,50,13,32,22,29,35,41,30,25,18,65,23,31,40,16,54,42,56,29,34,13',
  '46,37,29,49,33,25,26,20,29,22,32,32,18,29,23,22,20,22,21,20,23,30,25,22,19,19,26,68,29,20,30,52,29,12',
  '18,24,17,24,15,27,26,35,27,43,23,24,33,15,63,10,18,28,51,9,45,34,16,33',
  '36,23,31,24,32,40,25,35,57,18,40,15,25,20,20,31,13,31,30,48,25',
  '22,23,18,22',
  '28,36,21,22,12,21,17,22,27,27,15,25,23,52,35,23,58,30,24,43,15,23,29,22,44,25,12,25,11,31,13',
  '27,32,39,12,25,23,29,18,13,19,27,31,39,33,37,23,29,33,43,26,22,51,39,25',
  '53,46,28,34,18,38,51,66,28,29,43,33,34,31,34,34,24,46,21,43,29,54',
  '18,25,27,44,27,33,20,29,37,36,21,21,25,29,38,20,41,37,37,21,26,20,37,20,30',
  '54,55,24,43,26,81,40,40,44,14,47,40,14,17,29,43,27,17,19,8,30,19,32,31,31,32,34,21,30',
  '17,18,17,22,14,42,22,18,31,19,23,16,22,15,19,14,19,34,11,37,20,12,21,27,28,23,9,27,36,27,21,33,25,33,27,23',
  '11,70,13,24,17,22,28,36,15,44',
  '11,20,32,23,19,19,73,18,38,39,36,47,31',
  '22,23,15,17,14,14,10,17,32,3',
  '22,13,26,21,27,30,21,22,35,22,20,25,28,22,35,22,16,21,29,29,34,30,17,25,6,14,23,28,25,31,40,22,33,37,16,33,24,41,30,24,34,17',
  '6,12,8,8,12,10,17,9,20,18,7,8,6,7,5,11,15,50,14,9,13,31,6,10,22,12,14,9,11,12,24,11,22,22,28,12,40,22,13,17,13,11,5,26,17,11,9,14,20,23,19,9,6,7,23,13,11,11,17,12,8,12,11,10,13,20,7,35,36,5,24,20,28,23,10,12,20,72,13,19,16,8,18,12,13,17,7,18,52,17,16,15,5,23,11,13,12,9,9,5,8,28,22,35,45,48,43,13,31,7,10,10,9,8,18,19,2,29,176,7,8,9,4,8,5,6,5,6,8,8,3,18,3,3,21,26,9,8,24,13,10,7,12,15,21,10,20,14,9,6',
  '33,22,35,27,23,35,27,36,18,32,31,28,25,35,33,33,28,24,29,30,31,29,35,34,28,28,27,28,27,33,31',
  '18,26,22,16,20,12,29,17,18,20,10,14',
  '17,17,11,16,16,13,13,14',
  '31,22,26,6,30,13,25,22,21,34,16,6,22,32,9,14,14,7,25,6,17,25,18,23,12,21,13,29,24,33,9,20,24,17,10,22,38,22,8,31,29,25,28,28,25,13,15,22,26,11,23,15,12,17,13,12,21,14,21,22,11,12,19,12,25,24',
  '19,37,25,31,31,30,34,22,26,25,23,17,27,22,21,21,27,23,15,18,14,30,40,10,38,24,22,17,32,24,40,44,26,22,19,32,21,28,18,16,18,22,13,30,5,28,7,47,39,46,64,34',
  '22,22,66,22,22',
  '28,10,27,17,17,14,27,18,11,22,25,28,23,23,8,63,24,32,14,49,32,31,49,27,17,21,36,26,21,26,18,32,33,31,15,38,28,23,29,49,26,20,27,31,25,24,23,35',
  '21,49,30,37,31,28,28,27,27,21,45,13',
  '11,23,5,19,15,11,16,14,17,15,12,14,16,9',
  '20,32,21',
  '15,16,15,13,27,14,17,14,15',
  '21',
  '17,10,10,11',
  '16,13,12,13,15,16,20',
  '15,13,19',
  '17,20,19',
  '18,15,20',
  '15,23',
  '21,13,10,14,11,15,14,23,17,12,17,14,9,21',
  '14,17,18,6',
  '25,23,17,25,48,34,29,34,38,42,30,50,58,36,39,28,27,35,30,34,46,46,39,51,46,75,66,20',
  '45,28,35,41,43,56,37,38,50,52,33,44,37,72,47,20',
  '80,52,38,44,39,49,50,56,62,42,54,59,35,35,32,31,37,43,48,47,38,71,56,53',
  '51,25,36,54,47,71,53,59,41,42,57,50,38,31,27,33,26,40,42,31,25',
  '26,47,26,37,42,15,60,40,43,48,30,25,52,28,41,40,34,28,41,38,40,30,35,27,27,32,44,31',
  '32,29,31,25,21,23,25,39,33,21,36,21,14,23,33,27',
  '31,16,23,21,13,20,40,13,27,33,34,31,13,40,58,24',
  '24,17,18,18,21,18,16,24,15,18,33,21,13',
  '24,21,29,31,26,18',
  '23,22,21,32,33,24',
  '30,30,21,23',
  '29,23,25,18',
  '10,20,13,18,28',
  '12,17,18',
  '20,15,16,16,25,21',
  '18,26,17,22',
  '16,15,15',
  '25',
  '14,18,19,16,14,20,28,13,28,39,40,29,25',
  '27,26,18,17,20',
  '25,25,22,19,14',
  '21,22,18',
  '10,29,24,21,21',
  '13',
  '15',
  '25',
  '20,29,22,11,14,17,17,13,21,11,19,17,18,20,8,21,18,24,21,15,27,21'
].map((row) => Object.freeze(row.split(',').map(Number))));

// Tetos católicos onde a numeração difere da ARC (lote A17a,
// 19/12/2026): Dn 3 com a inserção deuterocanônica vai até o v. 100
// (a parte deuterocanônica é 24–90, em especial 31–90), Dn 13
// (Susana) tem 64 versículos, Dn 14 (Bel e o Dragão) 42 e Et 10
// com o acréscimo vai até o v. 13. Só valem com { catholic: true }:
// no contexto protestante o teto continua o da ARC, sem vazar.
const CATHOLIC_MAX_VERSE = Object.freeze({
  '27:3': 100,
  '27:13': 64,
  '27:14': 42,
  '17:10': 13
});

export function getChapterMaxVerse(bookId, chapter, { catholic = false } = {}) {
  const b = Number(bookId); const c = Number(chapter);
  if (!Number.isInteger(b) || !Number.isInteger(c)) return 0;
  if (catholic && CATHOLIC_MAX_VERSE[`${b}:${c}`]) return CATHOLIC_MAX_VERSE[`${b}:${c}`];
  const row = ARC_VERSES_PER_CHAPTER[b - 1];
  if (!row || c < 1 || c > row.length) return 0;
  return row[c - 1] || 0;
}

// Referência sempre válida: livro fora do cânon cai em Mateus 1:1,
// capítulo limita ao total do livro e versículo ao último do capítulo
// (ARC). Deuterocanônicos: capítulo limita, versículo só garante >= 1.
// Com { catholic: true } (Bíblia católica ativa), Dn 13–14, Dn 3:31–90
// e Et 10:4–16 não são truncados (lote A17a); sem a opção, o limite
// protestante continua valendo e nada deuterocanônico vaza.
export function clampReference(bookId, chapter, verse, { catholic = false } = {}) {
  let book = Math.trunc(Number(bookId));
  if (!bookMap.has(book)) book = 40;
  const meta = bookMap.get(book);
  let ch = Math.trunc(Number(chapter));
  if (!Number.isFinite(ch) || ch < 1) ch = 1;
  const extraChapters = catholic ? getExtraDeuterocanonChapters(book) : [];
  const maxChapter = Math.max(meta && meta.chapters ? meta.chapters : 1, ...extraChapters);
  ch = Math.min(ch, maxChapter);
  let vs = Math.trunc(Number(verse));
  if (!Number.isFinite(vs) || vs < 1) vs = 1;
  const maxVerse = getChapterMaxVerse(book, ch, { catholic });
  if (maxVerse > 0) vs = Math.min(vs, maxVerse);
  return { book, chapter: ch, verse: vs };
}

/**
 * Códigos internos de referência da UBS dentro de texto corrido
 * (20/12/2026, captura do Fabio no verbete Focinho: "numeração
 * estranha muito grande veja" — H005000004, G05400501800010...).
 * Formato: H/G + livro(3) + capítulo(3) + versículo(3) + palavra(5).
 * Vira referência legível (ex.: 1 Timóteo 5:18); quando a referência
 * já está escrita logo antes, o código sai sem duplicar. Código sem
 * livro/capítulo/versículo válidos sai do texto, mantendo a frase.
 */
export function limparCodigosReferenciaUbs(text) {
  const raw = String(text || '');
  if (!/[HG]\d{9,}/.test(raw)) return raw;
  const cleaned = raw.replace(/\b[HG](\d{3})(\d{3})(\d{3})(\d{5})\b/g,
    (match, bookS, chapterS, verseS, wordS, offset, whole) => {
      const book = Number(bookS);
      const chapter = Number(chapterS);
      const verse = Number(verseS);
      const meta = bookMap.get(book);
      if (!meta || chapter < 1 || chapter > meta.chapters || verse < 1) return '';
      const before = whole.slice(Math.max(0, offset - 48), offset);
      // Referência já escrita logo antes ("(Js 2:2 H00600200301000)"):
      // não duplicar, só tirar o código.
      if (/\d+\s*:\s*\d+[^0-9]{0,12}$/.test(before)) return '';
      return `${meta.abbr} ${chapter}:${verse}`;
    })
    .replace(/\b[HG]\d{9,}\b/g, '');
  return cleaned
    .replace(/\(\s*\)/g, '')
    .replace(/\s+([,.;:!?\])])/g, '$1')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

// FIM canon.js

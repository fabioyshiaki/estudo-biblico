/**
 * Catálogo de pacotes de dados opcionais baixáveis (Semântica, Categorização e Tópicos).
 *
 * Auditoria de 16/12/2026 dos 16 bancos indicados pelo Fabio: só entram aqui os
 * aprovados com licença clara, URL oficial estável e valor sem repetir o que o
 * app já tem. Os descartados e motivos estão no manual e no AGENTS.md §4.10.
 *
 * Cada pacote: baixar só por toque, extrair no aparelho, guardar no IndexedDB
 * e usar offline. Crédito/licença exibidos na tela de pacotes e nas aplicações.
 */

// Abreviações inglesas usadas pelo índice de Nave -> número do livro (1-66).
export const NAVE_BOOK_ABBR = {
  Ge: 1, Ex: 2, Le: 3, Nu: 4, De: 5, Jos: 6, Jud: 7, Ru: 8, '1Sa': 9, '2Sa': 10,
  '1Ki': 11, '2Ki': 12, '1Ch': 13, '2Ch': 14, Ezr: 15, Ne: 16, Es: 17, Job: 18,
  Ps: 19, Pr: 20, Ec: 21, So: 22, Isa: 23, Jer: 24, La: 25, Eze: 26, Da: 27,
  Ho: 28, Joe: 29, Am: 30, Ob: 31, Jon: 32, Mic: 33, Na: 34, Hab: 35, Zep: 36,
  Hag: 37, Zec: 38, Mal: 39, Mt: 40, Mr: 41, Lu: 42, Joh: 43, Ac: 44, Ro: 45,
  '1Co': 46, '2Co': 47, Ga: 48, Eph: 49, Php: 50, Col: 51, '1Th': 52, '2Th': 53,
  '1Ti': 54, '2Ti': 55, Tit: 56, Phm: 57, Heb: 58, Jas: 59, '1Pe': 60, '2Pe': 61,
  '1Jo': 62, '2Jo': 63, '3Jo': 64, Jude: 65, Re: 66
};

/** Converte "Ex32:19,25; Mt14:6" em [{book, chapter, verse}] (primeiro versículo de cada trecho). */
export function parseNaveRefs(text) {
  const refs = [];
  String(text || '').split(';').forEach((part) => {
    const m = /^\s*([1-3]?[A-Za-z]+)\s*(\d+):(\d+)/.exec(part);
    if (!m) return;
    const book = NAVE_BOOK_ABBR[m[1]];
    if (!book) return;
    refs.push({ book, chapter: Number(m[2]), verse: Number(m[3]) });
  });
  return refs;
}

/**
 * Banco do Nave traduzido para pt-BR (padrão ARC), embutido no aplicativo
 * em www/data/nave-topicos-ptbr.json — sem download. Cada registro traz o
 * nome traduzido e o original em inglês (busca nos dois idiomas); os ids
 * são os mesmos da fonte, então favoritos/recentes antigos continuam.
 */
function normalizeNavePt(rows) {
  const records = (Array.isArray(rows) ? rows : []).map((row) => {
    const subs = Array.isArray(row.subtopicos) ? row.subtopicos : [];
    const subtopics = subs.map((s) => ({
      label: String(s.rotulo || ''),
      labelOriginal: String(s.rotuloOriginal || ''),
      description: String(s.descricao || ''),
      descriptionOriginal: String(s.descricaoOriginal || ''),
      refsText: String(s.refsTexto || ''),
      refs: (Array.isArray(s.refs) ? s.refs : [])
        .filter((r) => Array.isArray(r) && r.length >= 3)
        .map((r) => ({ book: Number(r[0]), chapter: Number(r[1]), verse: Number(r[2]) }))
        .filter((r) => r.book >= 1 && r.book <= 66 && r.chapter >= 1 && r.verse >= 1)
    }));
    return {
      id: String(row.id),
      name: String(row.nome || ''),
      nameOriginal: String(row.nomeOriginal || ''),
      code: String(row.codigo || ''),
      subtopics,
      refCount: subtopics.reduce((acc, s) => acc + s.refs.length, 0)
    };
  });
  return records.sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
}

export const DATA_PACKAGES_CATALOG = Object.freeze([
  {
    id: 'nave-topicos',
    title: 'Índice Tópico de Nave (traduzido — padrão ARC)',
    description: 'O clássico índice tópico de Orville Nave traduzido para o português: 4.673 tópicos, 22.560 subtópicos e 61.621 referências, com nomes e termos na forma da Almeida Revista e Corrigida (ARC) nas passagens citadas. Já vem embutido no aplicativo, sem download; a busca encontra em português e também pelo nome original em inglês.',
    sourceUrl: 'https://github.com/rdtaylorjr/ecce',
    license: 'Obra de Nave em domínio público (arquivos do JustVerses.com); tradução pt-BR do aplicativo',
    credit: "Orville J. Nave, Nave's Topical Bible; tradução para português com a ARC como padrão",
    sizeBytes: 6346012,
    recordCount: 4673,
    format: 'json',
    recordsPath: 'topicos',
    embeddedUrl: 'data/nave-topicos-ptbr.json',
    normalize: normalizeNavePt
  }
]);

export function getDataPackageById(id) {
  return DATA_PACKAGES_CATALOG.find((pkg) => pkg.id === id) || null;
}

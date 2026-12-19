import { loadEbAppJson, clearEbAppCache } from './ebapp.js';

/**
 * Banco de períopes traduzido (módulo PericopesPT.ebapp).
 * Fontes: BSB (domínio público) e UST (CC BY-SA 4.0), títulos traduzidos
 * para pt-BR no padrão ARC/contexto bíblico, mais as Perícopes Clássicas PT.
 * Estrutura: { fontes: [{id, rotulo, licenca, total, peso}],
 *   livros: { [bookId]: { [fonteId]: [[cap, ver, fimCap, fimVer,
 *     tituloPt, tituloOriginal, paralelas], ...] } } }
 */
let cache = null;

export async function loadPericopesPt() {
  if (!cache) cache = await loadEbAppJson('pericopes-pt', 'dados');
  return cache;
}

export async function loadPericopesPtManifesto() {
  return loadEbAppJson('pericopes-pt', 'manifesto');
}

export function clearPericopesPtCache() {
  cache = null;
  clearEbAppCache('pericopes-pt');
}

/** Títulos de perícope que começam num versículo, das fontes pedidas. */
export function pericopesAtVerse(data, bookId, chapter, verse, sourceIds) {
  const book = data && data.livros && data.livros[String(bookId)];
  if (!book) return [];
  const out = [];
  (sourceIds || []).forEach((fonteId) => {
    (book[fonteId] || []).forEach((row) => {
      if (row[0] === chapter && row[1] === verse) {
        out.push({
          fonteId,
          fimCap: row[2], fimVer: row[3],
          titulo: row[4], tituloOriginal: row[5] || '', paralelas: row[6] || ''
        });
      }
    });
  });
  return out;
}

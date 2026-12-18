/**
 * Estrutura literária dos 66 livros: conteúdo no módulo de Aplicações
 * ConteudoVisual.ebapp (chave 'canon'), fora do aplicativo — regra de
 * leveza do Fabio (18/12/2026). Sem o módulo, o Raio-X mostra o restante
 * e avisa; a ferramenta de IA devolve erro honesto.
 */
import { loadEbAppJson } from './ebapp.js';

let LITERARY_FORM_META = null;
let CANON_LITERARY_DIVISIONS = null;
let loadPromise = null;

export function ensureLiteraryDivisionsLoaded() {
  if (CANON_LITERARY_DIVISIONS) return Promise.resolve(true);
  if (loadPromise) return loadPromise;
  loadPromise = loadEbAppJson('conteudo-visual', 'canon')
    .then((d) => {
      LITERARY_FORM_META = d.LITERARY_FORM_META || {};
      CANON_LITERARY_DIVISIONS = d.CANON_LITERARY_DIVISIONS || {};
      return true;
    })
    .catch(() => {
      loadPromise = null;
      return false;
    });
  return loadPromise;
}

export function isLiteraryDivisionsLoaded() {
  return Boolean(CANON_LITERARY_DIVISIONS);
}

export function getLiteraryDivisionsForBook(bookId) {
  if (!CANON_LITERARY_DIVISIONS) return null;
  const b = Number(bookId) || 0;
  const entry = CANON_LITERARY_DIVISIONS[b] || null;
  if (!entry) return null;
  return {
    book: b,
    structure: entry.structure,
    sections: entry.sections.map((sec) => {
      const meta = LITERARY_FORM_META[sec.form] || LITERARY_FORM_META.narrative || {};
      return {
        ...sec,
        formLabel: meta.label,
        formColor: meta.color
      };
    })
  };
}

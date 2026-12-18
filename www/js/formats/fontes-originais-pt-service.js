/**
 * Traduções pt-BR (padrão ARC) das fontes de Texto Original, Frase e
 * Discurso e Variantes e Versões — módulo externo FontesOriginais_PT_ARC.ebapp.
 *
 * Regra do Fabio (18/12/2026): traduzir todas as fontes dessas três
 * aplicações, criar módulo e descartar a tradução feita no aplicativo
 * (IA em tempo de execução) para esse conteúdo. O aplicativo lê só do
 * módulo: dicionário de glosas EN->PT (Clear-Bible/MACULA grego e
 * hebraico, servindo também LXX, STEPBible, Peshitta, BHSA, OpenText e
 * Papéis Cognitivos, que compartilham as mesmas glosas em inglês),
 * definições Strong e títulos da Sinopse de Aland.
 * Sem o módulo: aviso honesto em pt-BR; glosa sem tradução no módulo
 * aparece no original, nunca traduzida por IA na hora.
 */
import { loadEbAppJson, ebappMissingMessage } from './ebapp.js';
import { seedMaculaPtEntriesRam, initMaculaPtCache } from './macula-pt-cache.js';

let loadPromise = null;
let state = { loaded: false, glossCount: 0, alandCount: 0, error: '' };
let alandTitles = {};

export function getFontesOriginaisPtState() {
  return { ...state };
}

export function translateAlandTitlePt(rawTitle) {
  const key = String(rawTitle || '').trim();
  if (!key) return '';
  return alandTitles[key] || key;
}

export async function ensureFontesOriginaisPtLoaded() {
  if (state.loaded) return state;
  if (loadPromise) return loadPromise;
  loadPromise = (async () => {
    try {
      await initMaculaPtCache();
      const gloss = await loadEbAppJson('fontes-originais-pt', 'glosas');
      const aland = await loadEbAppJson('fontes-originais-pt', 'aland');
      const seeded = seedMaculaPtEntriesRam('gloss', gloss || {});
      alandTitles = (aland && typeof aland === 'object') ? aland : {};
      state = {
        loaded: true,
        glossCount: seeded,
        alandCount: Object.keys(alandTitles).length,
        error: ''
      };
    } catch (err) {
      state = {
        loaded: false,
        glossCount: 0,
        alandCount: 0,
        error: (err && err.message) || ebappMissingMessage('fontes-originais-pt')
      };
    } finally {
      loadPromise = null;
    }
    return state;
  })();
  return loadPromise;
}

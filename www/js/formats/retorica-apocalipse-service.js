/**
 * Análise retórica do Apocalipse (módulo RetoricaApocalipse.ebapp) —
 * ponto 10, item 2 (Fabio, 18/12/2026). Fonte: Agnieszka B.
 * Ziemińska, ai-rhetoric-revelation v1.0 (Zenodo 16616355), dados
 * CC BY 4.0: Gemini 2.5 Pro sobre o grego SBLGNT, 30 unidades
 * narrativas da estrutura de Osborne, oito vetores percentuais
 * somando 100 por unidade. É análise computacional por unidade
 * narrativa, não fato exegético nem dado por versículo; só 16/30
 * unidades passaram no critério de estabilidade da fonte. O texto
 * NRSV de terceiros e as justificativas em inglês ficaram fora do
 * módulo (manifesto interno declara a exclusão); rótulos em pt-BR no
 * padrão ARC, sem tradução em tempo de execução.
 */

import { loadEbAppJson, clearEbAppCache } from './ebapp.js';

export const RETORICA_SOURCE_ID = 'retorica_apocalipse';

let cache = null;
let loadingPromise = null;

export async function loadRetoricaApocalipse() {
  if (cache) return cache;
  if (!loadingPromise) {
    loadingPromise = loadEbAppJson('retorica-apocalipse', 'dados')
      .then((dados) => {
        if (!dados || !Array.isArray(dados.unidades) || !Array.isArray(dados.vetores)) {
          throw new Error('O módulo RetoricaApocalipse.ebapp está instalado, mas veio sem as unidades da análise retórica. Baixe o arquivo de novo na conversa e substitua o da pasta de Aplicações. Depois toque em "Tentar de novo".');
        }
        cache = dados;
        return dados;
      })
      .finally(() => { loadingPromise = null; });
  }
  return loadingPromise;
}

export function clearRetoricaApocalipseCache() {
  cache = null;
  loadingPromise = null;
  clearEbAppCache('retorica-apocalipse');
}

/** Unidade narrativa que contém capítulo/versículo do Apocalipse. */
export function retoricaUnidadeDoVersiculo(dados, chapter, verse) {
  if (!dados || !Array.isArray(dados.unidades)) return null;
  const cap = Number(chapter) || 0;
  const vers = Number(verse) || 0;
  return dados.unidades.find((u) => (
    (cap > u.capIni || (cap === u.capIni && vers >= u.versIni))
    && (cap < u.capFim || (cap === u.capFim && vers <= u.versFim))
  )) || null;
}

export function formatRetoricaPercentual(valor) {
  const n = Number(valor);
  if (!Number.isFinite(n)) return '0,0%';
  return `${n.toFixed(1).replace('.', ',')}%`;
}

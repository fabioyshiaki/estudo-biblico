/**
 * Casa e Cotidiano (Item 44 do plano das 24 ferramentas, 19/12/2026).
 * Lê o módulo CasaCotidiano.ebapp (scripts/build-casa-cotidiano.py):
 * três tipos de casa com planta esquemática clicável, objetos do
 * cotidiano só com foto real CC0 de museu (Met/Cleveland/Smithsonian
 * via ObjetosMuseus) e estruturas declaradas sem foto. Sem o módulo,
 * erro honesto nomeando arquivo e pasta — degrada só neste recurso.
 *
 * Selos: objeto/foto documentados = Fato; planta esquemática e
 * elemento reconstruído (tracejado) = Inferência.
 */
import { loadEbAppJson, ebappMissingMessage } from './ebapp.js';

let cache = null;

export async function loadHouseData() {
  if (cache) return cache;
  try {
    cache = await loadEbAppJson('casa-cotidiano', 'dados');
  } catch (err) {
    throw new Error(ebappMissingMessage('casa-cotidiano'));
  }
  return cache;
}

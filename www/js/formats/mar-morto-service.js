/**
 * Manuscritos do Mar Morto (módulo MarMorto.ebapp) — ponto 11, item 7
 * (Fabio, 18/12/2026: "quero ele todo"). Fonte: ETCBC/CACCHT Dead Sea
 * Scrolls dataset 2.0.5, dados CC BY-NC 4.0 (uso não comercial, com
 * atribuição a ETCBC/CACCHT e Martin G. Abegg Jr.). Inteiro, sem poda:
 * 1.001 registros de rolo, 500.995 palavras, transcrição com marcas
 * crítico-textuais e morfologia. Trechos bíblicos alinhados por
 * versículo à ARC (referência, não tradução da variante divergente);
 * glosa pt-BR palavra a palavra; tradução fluente preliminar de 62
 * linhas sectárias marcada como tradução do fragmento, nunca ARC.
 * Sem fotografias: o dataset não contém imagens e as da IAA não têm
 * licença conferida — nada de imagem inventada nem URL no módulo.
 * Cada rolo é uma chave EbDados gzip+base64, lida só ao abrir.
 */

import { decompressTextCapped } from '../core/capped-decompress.js';
import { loadEbAppJson, clearEbAppCache } from './ebapp.js';

let indiceCache = null;
let indicePromise = null;
const roloCache = new Map();

export async function loadMarMortoIndice() {
  if (indiceCache) return indiceCache;
  if (!indicePromise) {
    indicePromise = Promise.all([
      loadEbAppJson('mar-morto', 'indice'),
      loadEbAppJson('mar-morto', 'manifesto').catch(() => null)
    ]).then(([indice, manifesto]) => {
      if (!indice || !Array.isArray(indice.rolos) || !indice.rolos.length) {
        throw new Error('O módulo MarMorto.ebapp está instalado, mas veio sem o índice de rolos. Baixe o arquivo de novo na conversa e substitua o da pasta de Aplicações. Depois toque em "Tentar de novo".');
      }
      indiceCache = { rolos: indice.rolos, manifesto };
      return indiceCache;
    }).finally(() => { indicePromise = null; });
  }
  return indicePromise;
}

async function gunzipBase64(b64) {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
  return decompressTextCapped(bytes, 'gzip', 64 * 1024 * 1024, 'O rolo do Mar Morto');
}

export async function loadMarMortoRolo(chave) {
  if (roloCache.has(chave)) return roloCache.get(chave);
  const bruto = await loadEbAppJson('mar-morto', chave);
  let rolo = bruto;
  if (bruto && typeof bruto.gzipBase64 === 'string') {
    rolo = JSON.parse(await gunzipBase64(bruto.gzipBase64));
  }
  if (!rolo || !Array.isArray(rolo.trechos)) {
    throw new Error('O módulo MarMorto.ebapp está instalado, mas este rolo veio sem trechos. Baixe o arquivo de novo na conversa e substitua o da pasta de Aplicações.');
  }
  if (roloCache.size > 8) roloCache.clear();
  roloCache.set(chave, rolo);
  return rolo;
}

export function clearMarMortoCache() {
  indiceCache = null;
  indicePromise = null;
  roloCache.clear();
  clearEbAppCache('mar-morto');
}

export function marMortoSearchKey(value) {
  return String(value || '')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().trim();
}

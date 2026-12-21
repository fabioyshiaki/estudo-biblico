/**
 * Índice de termos do dicionário em memória (20/12/2026).
 *
 * Causa do defeito: a lista de termos e as setas anterior/seguinte
 * ordenavam no SQL dobrando acentos linha a linha (sqlPtFoldedSource,
 * ~70 REPLACE em camadas) sobre TODOS os verbetes a cada chamada.
 * Num dicionário grande (Aulete, centenas de milhares de verbetes)
 * cada consulta levava dezenas de segundos no tablet: a janela
 * "Termos" ficava presa em "Carregando termos..." e as setas da
 * barra superior pareciam não passar os termos.
 *
 * Correção: buscar só as palavras (sem corpo, sem dobra no SQL, em
 * lotes por rowid), dobrar e ordenar uma única vez no JS e reusar o
 * índice para página de termos, posição (rank), anterior/seguinte e
 * filtro da lista. A ordem é a mesma de antes: chave dobrada pt-BR
 * (letra acentuada junto da base) e desempate pela palavra sem
 * diferenciar caixa ASCII (equivalente ao COLLATE NOCASE).
 *
 * O índice guarda no máximo 2 dicionários (LRU) e é liberado junto
 * dos demais caches ao sair de foco (clearDictionaryTermsIndex),
 * para não segurar memória em segundo plano. Leitura somente;
 * nenhum arquivo do usuário é alterado.
 */

import { nativeBridge } from '../bridge/native-bridge.js';
import { foldPtSortKey } from '../core/text-order.js';

const CHUNK_ROWS = 40000;
const MAX_CACHED_INDEXES = 2;

// chave -> Promise<{ items, total }> (promessa compartilhada para
// chamadas simultâneas não montarem o índice duas vezes)
const indexCache = new Map();

function asciiUpper(value) {
  return String(value || '').replace(/[a-z]/g, (ch) => ch.toUpperCase());
}

// Dobra rápida: palavra só com ASCII não tem acento para dobrar,
// basta caixa alta (mesmo resultado de foldPtSortKey). Num
// dicionário de centenas de milhares de verbetes isso corta a
// maior parte do custo de montar o índice.
function fastFoldKey(word) {
  const trimmed = String(word || '').trim();
  return /^[\x00-\x7F]*$/.test(trimmed) ? trimmed.toUpperCase() : foldPtSortKey(trimmed);
}

function compareTuples(aKey, aWord, bKey, bWord) {
  if (aKey !== bKey) return aKey < bKey ? -1 : 1;
  const au = asciiUpper(aWord);
  const bu = asciiUpper(bWord);
  if (au !== bu) return au < bu ? -1 : 1;
  return 0;
}

function extractRows(res) {
  if (Array.isArray(res)) return res;
  if (res && Array.isArray(res.rows)) return res.rows;
  if (res && Array.isArray(res.results)) return res.results;
  return [];
}

function rowField(row, name) {
  if (!row || typeof row !== 'object') return undefined;
  if (row[name] !== undefined) return row[name];
  const lower = name.toLowerCase();
  for (const key of Object.keys(row)) {
    if (key.toLowerCase() === lower) return row[key];
  }
  return undefined;
}

async function buildIndex({ modulePath, tableSql, wordColSql, altColSql }) {
  const items = [];
  let lastRowId = 0;
  for (;;) {
    const selectCols = altColSql
      ? `rowid AS __rid, ${wordColSql} AS word, ${altColSql} AS altWords`
      : `rowid AS __rid, ${wordColSql} AS word`;
    const rows = extractRows(await nativeBridge.queryModule(
      modulePath,
      `SELECT ${selectCols} FROM ${tableSql} ` +
        `WHERE ${wordColSql} IS NOT NULL AND TRIM(${wordColSql}) <> '' AND rowid > ? ` +
        `ORDER BY rowid ASC LIMIT ${CHUNK_ROWS}`,
      [String(lastRowId)]
    ));
    if (!rows.length) break;
    for (const row of rows) {
      const word = String(rowField(row, 'word') || '');
      const rowid = Number(rowField(row, '__rid')) || 0;
      if (rowid > lastRowId) lastRowId = rowid;
      if (!word.trim()) continue;
      items.push({
        word,
        altWords: altColSql ? String(rowField(row, 'altwords') || '').trim() : '',
        rowid,
        key: fastFoldKey(word)
      });
    }
    if (rows.length < CHUNK_ROWS) break;
  }
  items.sort((a, b) => compareTuples(a.key, a.word.trim(), b.key, b.word.trim()));
  return { items, total: items.length };
}

/**
 * Índice ordenado de termos do módulo, montado uma vez e reusado.
 * Entrada: { modulePath, tableSql, wordColSql, altColSql } com os
 * identificadores já citados pelo chamador. Saída:
 * { items: [{ word, altWords, rowid, key }], total }.
 */
export function getDictionaryTermsIndex(spec) {
  const cacheKey = `${spec.modulePath}|${spec.tableSql}|${spec.wordColSql}|${spec.altColSql || ''}`;
  const cached = indexCache.get(cacheKey);
  if (cached) {
    // LRU: move para o fim
    indexCache.delete(cacheKey);
    indexCache.set(cacheKey, cached);
    return cached;
  }
  const promise = buildIndex(spec).catch((err) => {
    // Falha não fica em cache: a próxima tentativa monta de novo.
    if (indexCache.get(cacheKey) === promise) indexCache.delete(cacheKey);
    throw err;
  });
  indexCache.set(cacheKey, promise);
  while (indexCache.size > MAX_CACHED_INDEXES) {
    const oldest = indexCache.keys().next().value;
    if (oldest === cacheKey) break;
    indexCache.delete(oldest);
  }
  return promise;
}

/** Libera os índices (todos, ou só os do módulo informado). */
export function clearDictionaryTermsIndex(modulePath) {
  if (!modulePath) {
    indexCache.clear();
    return;
  }
  const prefix = `${modulePath}|`;
  for (const key of Array.from(indexCache.keys())) {
    if (key.startsWith(prefix)) indexCache.delete(key);
  }
}

/**
 * Posição do verbete na lista ordenada: quantos termos vêm antes
 * dele (mesma semântica do COUNT com __pt_sort de antes).
 */
export function termsIndexRank(index, word) {
  const clean = String(word || '').trim();
  if (!clean || !index) return 0;
  const key = foldPtSortKey(clean);
  let lo = 0;
  let hi = index.items.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    const item = index.items[mid];
    if (compareTuples(item.key, item.word.trim(), key, clean) < 0) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/**
 * Termo vizinho (anterior/seguinte) na lista ordenada, ou null nas
 * pontas. direction >= 0 avança; < 0 volta.
 */
export function termsIndexAdjacent(index, word, direction = 1) {
  const clean = String(word || '').trim();
  if (!index || !index.items.length) return null;
  if (!clean) return index.items[0];
  const key = foldPtSortKey(clean);
  const isNext = Number(direction) >= 0;
  let lo = 0;
  let hi = index.items.length;
  // primeiro item >= atual
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    const item = index.items[mid];
    if (compareTuples(item.key, item.word.trim(), key, clean) < 0) lo = mid + 1;
    else hi = mid;
  }
  if (isNext) {
    // pula os iguais ao atual (mesma chave e mesma palavra sem caixa)
    let i = lo;
    while (i < index.items.length &&
      compareTuples(index.items[i].key, index.items[i].word.trim(), key, clean) === 0) i += 1;
    return i < index.items.length ? index.items[i] : null;
  }
  return lo > 0 ? index.items[lo - 1] : null;
}

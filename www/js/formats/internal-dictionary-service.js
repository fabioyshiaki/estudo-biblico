/**
 * Serviço de dicionário interno (tabela `dictionary` dentro do módulo
 * Bíblia/comentário) — camada adapters, lote A20a.
 * Concentra todas as consultas SQL que antes viviam na UI
 * (dictionary-view.js e exegesis-resource-insert-dialog.js), com as
 * mesmas consultas, ordenações e limites. Leitura estritamente
 * read-only no arquivo original do usuário.
 * Entrada geral: caminho do módulo + termo/página. Saída: verbete
 * { word, html, raw, modulePath, sourceFileName }, página de termos
 * ou contagem, conforme a função. Erro de leitura propaga (a tela
 * mostra erro em pt-BR; nunca vira vazio silencioso aqui).
 */

import { nativeBridge } from '../bridge/native-bridge.js';
import { getFileNameFromPath } from './fs-internal-lookup.js';
import { foldPtTermsKey, sqlPtFoldedSource } from '../core/text-order.js';
import {
  getDictionaryTermsIndex,
  termsIndexRank,
  termsIndexAdjacent
} from './dictionary-terms-index.js';

// Índice de termos em memória (dictionary-terms-index.js): lista de
// termos, posição e setas anterior/seguinte não dobram mais todos
// os verbetes no SQL a cada chamada (janela "Termos" presa em
// "Carregando termos..." e setas sem passar num dicionário grande,
// 20/12/2026).
function internalTermsIndex(modulePath) {
  return getDictionaryTermsIndex({
    modulePath,
    tableSql: 'dictionary',
    wordColSql: 'word',
    altColSql: ''
  });
}

function extractRows(res) {
  if (Array.isArray(res)) return res;
  if (res && Array.isArray(res.rows)) return res.rows;
  if (res && Array.isArray(res.results)) return res.results;
  return [];
}

// HTML de dicionário interno é conteúdo de módulo não confiável:
// entra cru aqui e é sanitizado por allowlist na renderização
// (renderEntry), mantendo negrito/itálico/links de referência.
function mapInternalRow(row, modulePath, fallbackWord = '') {
  if (!row) return null;
  const word = String(row.word || row.WORD || fallbackWord).trim();
  const html = String(row.data || row.DATA || row.content || row.html || '').trim();
  if (!word && !html) return null;
  return {
    word: word || fallbackWord,
    html,
    raw: html,
    modulePath,
    sourceFileName: getFileNameFromPath(modulePath)
  };
}

// UPPER()/COLLATE NOCASE do SQLite só dobram ASCII: UPPER('Jerusalém')
// vira 'JERUSALéM', que nunca casa com 'JERUSALÉM' buscado. A busca
// tolerante usa padrão LIKE com '_' nas vogais/acentos e confere o
// verbete dobrado (sem acento, minúsculo) no JS.
function foldDictWord(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

// Fonte com chave de ordenação/busca dobrada (__pt_sort, text-order.js):
// letra acentuada junto da base na lista (nunca depois do Z — regra do
// Fabio, 20/12/2026) e busca sem acento/caixa nos dois lados.
function dictPtSource(selectSql, whereSql = '') {
  return sqlPtFoldedSource({ tableSql: 'dictionary', textColumnSql: 'word', selectSql, whereSql });
}

function dictLikePattern(term) {
  return Array.from(foldDictWord(term)).map((ch) => {
    if (/[aeiou]/.test(ch)) return '_';
    if (ch === '%' || ch === '_' || ch === '\\') return `\\${ch}`;
    return ch;
  }).join('');
}

async function queryInternalFoldedEntries(modulePath, term) {
  const pattern = dictLikePattern(term);
  if (!pattern.replace(/_/g, '').trim()) return [];
  const rows = extractRows(await nativeBridge.queryModule(
    modulePath,
    `SELECT word, data FROM ${dictPtSource('word, data', "TRIM(word) LIKE ? ESCAPE '\\'")} ` +
      'ORDER BY LENGTH(word) ASC, __pt_sort ASC, word COLLATE NOCASE ASC LIMIT 300',
    [pattern]
  ));
  const folded = foldDictWord(term);
  return rows
    .map((row) => ({ row, foldedWord: foldDictWord(row.word || row.WORD) }))
    .filter((item) => item.foldedWord === folded || item.foldedWord.startsWith(folded))
    .sort((a, b) => {
      const rank = (item) => {
        if (item.foldedWord !== folded) return 2;
        const word = String(item.row.word || item.row.WORD || '').trim();
        return word.toLowerCase() === String(term).trim().toLowerCase() ? 0 : 1;
      };
      const diff = rank(a) - rank(b);
      if (diff !== 0) return diff;
      return a.foldedWord.length - b.foldedWord.length;
    })
    .map((item) => item.row);
}

/** Pré-monta o índice de termos em segundo plano. */
export function warmInternalTermsIndex(modulePath) {
  internalTermsIndex(modulePath).catch(() => {});
}

export async function queryInternalExactEntry(modulePath, exactWord) {
  const raw = String(exactWord || '');
  if (!raw.trim()) return null;

  let rows = extractRows(await nativeBridge.queryModule(
    modulePath,
    'SELECT word, data FROM dictionary WHERE word = ? LIMIT 1',
    [raw]
  ));
  if (!rows.length) {
    rows = extractRows(await nativeBridge.queryModule(
      modulePath,
      'SELECT word, data FROM dictionary WHERE TRIM(word) = ? COLLATE NOCASE LIMIT 1',
      [raw.trim()]
    ));
  }
  if (!rows.length) {
    const foldedRows = await queryInternalFoldedEntries(modulePath, raw.trim());
    const exact = foldedRows.find(
      (row) => foldDictWord(row.word || row.WORD) === foldDictWord(raw)
    );
    rows = exact ? [exact] : [];
  }
  return rows.length > 0 ? mapInternalRow(rows[0], modulePath, raw.trim()) : null;
}

export async function queryInternalEntryByRowId(modulePath, rowId) {
  const rid = Math.trunc(Number(rowId) || 0);
  if (!rid) return null;
  const rows = extractRows(await nativeBridge.queryModule(
    modulePath,
    'SELECT word, data FROM dictionary WHERE rowid = ? LIMIT 1',
    [rid]
  ));
  return rows.length > 0 ? mapInternalRow(rows[0], modulePath) : null;
}

export async function queryInternalEntry(modulePath, rawWord, delta = 0) {
  const cleanWord = String(rawWord || '').trim();

  if (delta !== 0) {
    // Anterior/seguinte pelo índice em memória (setas da barra).
    const index = await internalTermsIndex(modulePath);
    const neighbor = cleanWord
      ? termsIndexAdjacent(index, cleanWord, delta)
      : index.items[0];
    if (!neighbor) return null;
    return queryInternalEntryByRowId(modulePath, neighbor.rowid)
      || queryInternalExactEntry(modulePath, neighbor.word);
  }

  if (!cleanWord) {
    const index = await internalTermsIndex(modulePath);
    const first = index.items[0];
    if (!first) return null;
    return queryInternalEntryByRowId(modulePath, first.rowid)
      || queryInternalExactEntry(modulePath, first.word);
  }

  const exact = await queryInternalExactEntry(modulePath, cleanWord);
  if (exact) return exact;

  // Sem exato: prefixo mais curto pela chave dobrada, no índice
  // (antes: dobra de todos os verbetes no SQL a cada busca).
  const index = await internalTermsIndex(modulePath);
  const foldedWord = foldPtTermsKey(cleanWord);
  let best = null;
  for (const item of index.items) {
    if (!item.key.startsWith(foldedWord)) continue;
    if (!best || item.word.trim().length < best.word.trim().length) best = item;
    if (item.key > foldedWord && !item.key.startsWith(foldedWord)) break;
  }
  if (!best) return null;
  return queryInternalEntryByRowId(modulePath, best.rowid)
    || queryInternalExactEntry(modulePath, best.word);
}

// --- Termos/paginação do dicionário interno (antes na UI) ---

/**
 * Página de termos do dicionário interno.
 * Entrada: caminho do módulo e { offset, limit, search, pageSize }.
 * Saída: { items: [{ word, rowid }], hasMore, total } (total só no
 * offset 0; null nas demais páginas). Erro de leitura propaga para a
 * tela mostrar o estado de erro (nunca vira lista vazia silenciosa).
 */
export async function fetchInternalTermsPage(modulePath, { offset = 0, limit = 80, search = '', pageSize = 80 } = {}) {
  const safeOffset = Math.max(0, Math.trunc(Number(offset) || 0));
  const safeLimit = Math.max(1, Math.min(200, Math.trunc(Number(limit) || pageSize)));
  const cleanQ = String(search || '').trim();

  // Página pelo índice em memória (ver internalTermsIndex).
  const index = await internalTermsIndex(modulePath);
  let pool = index.items;
  if (cleanQ) {
    // Busca sem acento/caixa pela chave dobrada já calculada:
    // prefixo primeiro, depois menor palavra, como antes.
    const foldedQ = foldPtTermsKey(cleanQ);
    pool = pool
      .filter((it) => it.key.includes(foldedQ))
      .sort((a, b) => {
        const pa = a.key.startsWith(foldedQ) ? 0 : 1;
        const pb = b.key.startsWith(foldedQ) ? 0 : 1;
        if (pa !== pb) return pa - pb;
        const la = a.word.trim().length;
        const lb = b.word.trim().length;
        if (la !== lb) return la - lb;
        return a.key < b.key ? -1 : (a.key > b.key ? 1 : 0);
      });
  }
  const sliced = pool.slice(safeOffset, safeOffset + safeLimit);
  return {
    items: sliced.map((it) => ({ word: it.word, rowid: it.rowid })),
    hasMore: safeOffset + safeLimit < pool.length,
    total: safeOffset === 0 ? pool.length : null
  };
}

/** Total de termos do dicionário interno. Saída: número >= 0. */
export async function fetchInternalTermsCount(modulePath) {
  const index = await internalTermsIndex(modulePath);
  return index.total;
}

/** Posição (rank) do verbete na lista ordenada. Saída: número >= 0. */
export async function fetchInternalAnchorRank(modulePath, word) {
  const clean = String(word || '').trim();
  if (!clean) return 0;
  const index = await internalTermsIndex(modulePath);
  return termsIndexRank(index, clean);
}

/** Primeira palavra do dicionário (fallback). Saída: texto ou ''. */
export async function fetchInternalFirstWord(modulePath) {
  const index = await internalTermsIndex(modulePath);
  return index.items[0] ? index.items[0].word.trim() : '';
}

/** Palavra vizinha (anterior/seguinte) do dicionário. Saída: texto ou ''. */
export async function fetchInternalAdjacentWord(modulePath, curWord, step = 1) {
  const index = await internalTermsIndex(modulePath);
  const neighbor = termsIndexAdjacent(index, curWord, step);
  return neighbor ? neighbor.word.trim() : '';
}

/**
 * Busca de palavras para o diálogo de inserção (Notas/Estudo).
 * Entrada: caminho e texto buscado. Saída: até 40 palavras.
 */
export async function searchInternalDictWords(modulePath, query) {
  const q = String(query || '').trim();
  const index = await internalTermsIndex(modulePath);
  if (!q) return index.items.slice(0, 40).map((it) => it.word.trim()).filter(Boolean);
  const foldedQ = foldPtTermsKey(q);
  return index.items
    .filter((it) => it.key.includes(foldedQ))
    .sort((a, b) => {
      const pa = a.key.startsWith(foldedQ) ? 0 : 1;
      const pb = b.key.startsWith(foldedQ) ? 0 : 1;
      if (pa !== pb) return pa - pb;
      const la = a.word.trim().length;
      const lb = b.word.trim().length;
      if (la !== lb) return la - lb;
      return a.key < b.key ? -1 : (a.key > b.key ? 1 : 0);
    })
    .slice(0, 40)
    .map((it) => it.word.trim())
    .filter(Boolean);
}

/**
 * Verbete exato (caixa alta) para o diálogo de inserção.
 * Saída: { word, html } ou null quando não há verbete.
 */
export async function fetchInternalDictEntryByUpperWord(modulePath, word) {
  const index = await internalTermsIndex(modulePath);
  const folded = foldPtTermsKey(word);
  // A chave ignora espaço/hífen (letra a letra): preferir o verbete
  // de grafia exata antes de aceitar um de mesma chave.
  const cleanUpper = String(word || '').trim().toUpperCase();
  const hit = index.items.find((it) => it.word.trim().toUpperCase() === cleanUpper)
    || index.items.find((it) => it.key === folded);
  if (!hit) return null;
  const entry = await queryInternalEntryByRowId(modulePath, hit.rowid);
  if (!entry) return null;
  return { word: entry.word, html: entry.html };
}

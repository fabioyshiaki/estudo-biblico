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

// Expressão SQL que dobra acentos latinos para ASCII: UPPER() e
// COLLATE NOCASE do SQLite só dobram ASCII, então buscar
// "jerusalem" (ou "Jerusalém") nunca casava com "Jerusalém"
// gravado. Dobrando os dois lados, a busca do modal de termos
// internos ignora acento e caixa, com paginação/contagem exatas.
const DICT_FOLD_PAIRS = [
  ['á', 'a'], ['à', 'a'], ['â', 'a'], ['ã', 'a'], ['ä', 'a'],
  ['é', 'e'], ['è', 'e'], ['ê', 'e'], ['ë', 'e'],
  ['í', 'i'], ['ì', 'i'], ['î', 'i'], ['ï', 'i'],
  ['ó', 'o'], ['ò', 'o'], ['ô', 'o'], ['õ', 'o'], ['ö', 'o'],
  ['ú', 'u'], ['ù', 'u'], ['û', 'u'], ['ü', 'u'],
  ['ç', 'c'], ['ñ', 'n'], ['ý', 'y'], ['ÿ', 'y']
];
function dictFoldSqlChunk(columnSql, pairs) {
  let expr = columnSql;
  for (const [from, to] of pairs) {
    expr = `REPLACE(REPLACE(${expr}, '${from}', '${to}'), '${from.toUpperCase()}', '${to.toUpperCase()}')`;
  }
  return expr;
}
// Dobra em 3 camadas de subconsulta (9 pares por camada): aninhar
// os 27 pares numa expressão só estoura a pilha do parser do
// SQLite ("parser stack overflow", conferido em teste local).
function dictFoldedTermsSource() {
  const chunks = [
    DICT_FOLD_PAIRS.slice(0, 9),
    DICT_FOLD_PAIRS.slice(9, 18),
    DICT_FOLD_PAIRS.slice(18)
  ];
  const inner = 'SELECT rowid AS __rid, word, '
    + dictFoldSqlChunk('TRIM(word)', chunks[0]) + ' AS __fw '
    + 'FROM dictionary WHERE word IS NOT NULL AND TRIM(word) <> ""';
  const mid = 'SELECT __rid, word, '
    + dictFoldSqlChunk('__fw', chunks[1]) + ' AS __fw FROM (' + inner + ')';
  return {
    fromSql: '(' + mid + ')',
    foldedWord: 'UPPER(' + dictFoldSqlChunk('__fw', chunks[2]) + ')'
  };
}
function dictFoldedLikeParam(term) {
  return foldDictWord(term).replace(/[%_\\]/g, '\\$&').toUpperCase();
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
    "SELECT word, data FROM dictionary WHERE TRIM(word) LIKE ? ESCAPE '\\' " +
      'ORDER BY LENGTH(word) ASC, word ASC LIMIT 300',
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
    if (!cleanWord) {
      const sqlFirst = 'SELECT word, data FROM dictionary ORDER BY UPPER(TRIM(word)) ASC, word ASC LIMIT 1';
      const rowsFirst = extractRows(await nativeBridge.queryModule(modulePath, sqlFirst, []));
      return rowsFirst.length > 0 ? mapInternalRow(rowsFirst[0], modulePath) : null;
    }

    const curWord = cleanWord.toUpperCase();
    const sql = delta > 0
      ? 'SELECT word, data FROM dictionary WHERE UPPER(TRIM(word)) > ? ORDER BY UPPER(TRIM(word)) ASC, word ASC LIMIT 1'
      : 'SELECT word, data FROM dictionary WHERE UPPER(TRIM(word)) < ? ORDER BY UPPER(TRIM(word)) DESC, word DESC LIMIT 1';
    const rows = extractRows(await nativeBridge.queryModule(modulePath, sql, [curWord]));
    return rows.length > 0 ? mapInternalRow(rows[0], modulePath) : null;
  }

  if (!cleanWord) {
    const sqlFirst = 'SELECT word, data FROM dictionary ORDER BY UPPER(TRIM(word)) ASC, word ASC LIMIT 1';
    const rowsFirst = extractRows(await nativeBridge.queryModule(modulePath, sqlFirst, []));
    return rowsFirst.length > 0 ? mapInternalRow(rowsFirst[0], modulePath) : null;
  }

  const upperWord = cleanWord.toUpperCase();
  const sql =
    'SELECT word, data FROM dictionary ' +
    'WHERE UPPER(TRIM(word)) = ? OR UPPER(TRIM(word)) LIKE ? ' +
    'ORDER BY CASE WHEN UPPER(TRIM(word)) = ? THEN 0 ELSE 1 END, LENGTH(word) ASC, UPPER(TRIM(word)) ASC, word ASC LIMIT 1';
  const params = [upperWord, `${upperWord}%`, upperWord];
  let rows = extractRows(await nativeBridge.queryModule(modulePath, sql, params));
  // Sem acerto exato dobrado, o LIKE acima pode ter trazido prefixo
  // errado ou nada (acento maiúsculo): tenta a busca tolerante.
  const foldedClean = foldDictWord(cleanWord);
  const exactRow = rows.find(
    (row) => foldDictWord(row.word || row.WORD) === foldedClean
  );
  if (!exactRow) {
    const foldedRows = await queryInternalFoldedEntries(modulePath, cleanWord);
    if (foldedRows.length) rows = foldedRows;
  } else {
    rows = [exactRow];
  }
  return rows.length > 0 ? mapInternalRow(rows[0], modulePath, cleanWord) : null;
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
  const fetchLim = safeLimit + 1;
  const mapItems = (rows) => rows
    .map((r) => ({ word: String(r.word || r.WORD || ''), rowid: Number(r.__rid ?? r.__RID) || 0 }))
    .filter((it) => Boolean(it.word.trim()));

  if (cleanQ) {
    // Busca sem acento/caixa (mesma dobra de queryInternalEntry):
    // "jerusalem" e "Jerusalém" acham "Jerusalém".
    const foldedQ = dictFoldedLikeParam(cleanQ);
    const { fromSql, foldedWord } = dictFoldedTermsSource();
    const sql =
      `SELECT __rid, word FROM ${fromSql} ` +
      `WHERE ${foldedWord} LIKE ? ESCAPE '\\' ` +
      `ORDER BY CASE WHEN ${foldedWord} LIKE ? ESCAPE '\\' THEN 0 ELSE 1 END, LENGTH(word) ASC, word COLLATE NOCASE ASC LIMIT ${fetchLim} OFFSET ${safeOffset}`;
    const rows = extractRows(await nativeBridge.queryModule(modulePath, sql, [`%${foldedQ}%`, `${foldedQ}%`]));
    const hasMore = rows.length > safeLimit;
    const sliced = hasMore ? rows.slice(0, safeLimit) : rows;
    let total = null;
    if (safeOffset === 0) {
      const cRows = extractRows(await nativeBridge.queryModule(
        modulePath,
        `SELECT COUNT(*) AS total FROM ${fromSql} WHERE ${foldedWord} LIKE ? ESCAPE '\\'`,
        [`%${foldedQ}%`]
      ));
      total = Number(cRows[0] && (cRows[0].total ?? cRows[0].TOTAL)) || sliced.length;
    }
    return { items: mapItems(sliced), hasMore, total };
  }

  const rows = extractRows(await nativeBridge.queryModule(
    modulePath,
    `SELECT rowid AS __rid, word FROM dictionary WHERE word IS NOT NULL AND TRIM(word) <> "" ORDER BY word COLLATE NOCASE ASC LIMIT ${fetchLim} OFFSET ${safeOffset}`,
    []
  ));
  const hasMore = rows.length > safeLimit;
  const sliced = hasMore ? rows.slice(0, safeLimit) : rows;
  let total = null;
  if (safeOffset === 0) {
    const cRows = extractRows(await nativeBridge.queryModule(
      modulePath,
      'SELECT COUNT(*) AS total FROM dictionary WHERE word IS NOT NULL AND TRIM(word) <> ""',
      []
    ));
    total = Number(cRows[0] && (cRows[0].total ?? cRows[0].TOTAL)) || sliced.length;
  }
  return { items: mapItems(sliced), hasMore, total };
}

/** Total de termos do dicionário interno. Saída: número >= 0. */
export async function fetchInternalTermsCount(modulePath) {
  const cRows = extractRows(await nativeBridge.queryModule(
    modulePath,
    'SELECT COUNT(*) AS total FROM dictionary WHERE word IS NOT NULL AND TRIM(word) <> ""',
    []
  ));
  return Number(cRows[0] && (cRows[0].total ?? cRows[0].TOTAL)) || 0;
}

/** Posição (rank) do verbete na lista ordenada. Saída: número >= 0. */
export async function fetchInternalAnchorRank(modulePath, word) {
  const clean = String(word || '').trim();
  if (!clean) return 0;
  const rows = extractRows(await nativeBridge.queryModule(
    modulePath,
    'SELECT COUNT(*) AS pos FROM dictionary WHERE word IS NOT NULL AND TRIM(word) <> "" AND word < ? COLLATE NOCASE',
    [clean]
  ));
  return Math.max(0, Number(rows[0] && (rows[0].pos ?? rows[0].POS)) || 0);
}

/** Primeira palavra do dicionário (fallback). Saída: texto ou ''. */
export async function fetchInternalFirstWord(modulePath) {
  const sql = 'SELECT word FROM dictionary ORDER BY UPPER(TRIM(word)) ASC, word ASC LIMIT 1';
  const rows = extractRows(await nativeBridge.queryModule(modulePath, sql, []));
  return rows.length > 0 ? String(rows[0].word || rows[0].WORD || '').trim() : '';
}

/** Palavra vizinha (anterior/seguinte) do dicionário. Saída: texto ou ''. */
export async function fetchInternalAdjacentWord(modulePath, curWord, step = 1) {
  const clean = String(curWord || '').trim();
  const sql = clean
    ? (step > 0
        ? 'SELECT word FROM dictionary WHERE UPPER(TRIM(word)) > ? ORDER BY UPPER(TRIM(word)) ASC, word ASC LIMIT 1'
        : 'SELECT word FROM dictionary WHERE UPPER(TRIM(word)) < ? ORDER BY UPPER(TRIM(word)) DESC, word DESC LIMIT 1')
    : 'SELECT word FROM dictionary ORDER BY UPPER(TRIM(word)) ASC, word ASC LIMIT 1';
  const params = clean ? [clean.toUpperCase()] : [];
  const rows = extractRows(await nativeBridge.queryModule(modulePath, sql, params));
  return rows.length > 0 ? String(rows[0].word || rows[0].WORD || '').trim() : '';
}

/**
 * Busca de palavras para o diálogo de inserção (Notas/Estudo).
 * Entrada: caminho e texto buscado. Saída: até 40 palavras.
 */
export async function searchInternalDictWords(modulePath, query) {
  const q = String(query || '').trim();
  const up = q.toUpperCase();
  const sql = q
    ? 'SELECT word FROM dictionary WHERE UPPER(TRIM(word)) LIKE ? ORDER BY CASE WHEN UPPER(TRIM(word)) LIKE ? THEN 0 ELSE 1 END, LENGTH(word) ASC LIMIT 40'
    : 'SELECT word FROM dictionary ORDER BY UPPER(TRIM(word)) ASC LIMIT 40';
  const rows = extractRows(await nativeBridge.queryModule(modulePath, sql, q ? [`%${up}%`, `${up}%`] : []));
  return rows.map((r) => String(r.word || r.WORD || '').trim()).filter(Boolean);
}

/**
 * Verbete exato (caixa alta) para o diálogo de inserção.
 * Saída: { word, html } ou null quando não há verbete.
 */
export async function fetchInternalDictEntryByUpperWord(modulePath, word) {
  const rows = extractRows(await nativeBridge.queryModule(
    modulePath,
    'SELECT word, data FROM dictionary WHERE UPPER(TRIM(word)) = ? LIMIT 1',
    [String(word || '').toUpperCase()]
  ));
  if (!rows.length) return null;
  return {
    word: String(rows[0].word || rows[0].WORD || word).trim(),
    html: String(rows[0].data || rows[0].DATA || '').trim()
  };
}

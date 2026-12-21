// Ordenação alfabética em português (regra do Fabio, 20/12/2026):
// letra acentuada fica JUNTO da letra base (Ávila e Ângelo entre os A,
// Ôlander entre os O) — nunca depois do Z. O SQLite só dobra caixa de
// ASCII em COLLATE NOCASE/UPPER, por isso a chave de ordenação em SQL
// é o texto sem acentos (dobra abaixo) e o desempate é o texto original.

const PT_COLLATOR = new Intl.Collator('pt-BR', {
  sensitivity: 'base',
  numeric: true
});

/** Comparador pt-BR para listas em memória (Array.sort). */
export function comparePtText(a, b) {
  const sa = String(a ?? '');
  const sb = String(b ?? '');
  const byBase = PT_COLLATOR.compare(sa, sb);
  if (byBase !== 0) return byBase;
  // Desempate estável entre variantes de acento/caixa ("Ávila" × "Avila").
  return sa < sb ? -1 : (sa > sb ? 1 : 0);
}

/**
 * Chave de ordenação sem acentos, em maiúsculas — a mesma dobra que a
 * fonte SQL abaixo aplica, para comparar com parâmetro (rank, anterior/
 * seguinte) e para LIKE sem acento.
 */
export function foldPtSortKey(value) {
  return String(value ?? '')
    .trim()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/æ/gi, 'ae')
    .replace(/œ/gi, 'oe')
    .replace(/ß/g, 'ss')
    .replace(/ø/gi, 'o')
    .replace(/đ/gi, 'd')
    .replace(/ł/gi, 'l')
    .replace(/þ/gi, 'th')
    .toUpperCase();
}

/**
 * Chave da lista de termos do Dicionário: leitura letra a letra,
 * como no livro (regra do Fabio, 21/12/2026). Além da dobra pt-BR
 * acima, espaço e hífen NÃO separam: "a pedidos" lê como junto e
 * fica na posição de "apedidos", não em 2º lugar logo após "A"
 * (o espaço ordena antes de qualquer letra). Vale só para a lista
 * de termos e para quem compara com a chave dela (posição, setas,
 * filtro da lista); busca geral e demais listas seguem com
 * foldPtSortKey/comparePtText, sem mudança.
 */
export function foldPtTermsKey(value) {
  return foldPtSortKey(value).replace(/[\s\-‐-―]+/g, '');
}

// Pares (letra acentuada -> letra base) para a dobra em SQL. Minúsculas
// e maiúsculas: UPPER() do SQLite não alcança letra acentuada, então a
// dobra troca as duas caixas e só depois o UPPER final normaliza o ASCII.
const SQL_FOLD_PAIRS = [
  ['à', 'a'], ['á', 'a'], ['â', 'a'], ['ã', 'a'], ['ä', 'a'], ['å', 'a'],
  ['À', 'A'], ['Á', 'A'], ['Â', 'A'], ['Ã', 'A'], ['Ä', 'A'], ['Å', 'A'],
  ['è', 'e'], ['é', 'e'], ['ê', 'e'], ['ë', 'e'],
  ['È', 'E'], ['É', 'E'], ['Ê', 'E'], ['Ë', 'E'],
  ['ì', 'i'], ['í', 'i'], ['î', 'i'], ['ï', 'i'],
  ['Ì', 'I'], ['Í', 'I'], ['Î', 'I'], ['Ï', 'I'],
  ['ò', 'o'], ['ó', 'o'], ['ô', 'o'], ['õ', 'o'], ['ö', 'o'], ['ø', 'o'],
  ['Ò', 'O'], ['Ó', 'O'], ['Ô', 'O'], ['Õ', 'O'], ['Ö', 'O'], ['Ø', 'O'],
  ['ù', 'u'], ['ú', 'u'], ['û', 'u'], ['ü', 'u'],
  ['Ù', 'U'], ['Ú', 'U'], ['Û', 'U'], ['Ü', 'U'],
  ['ç', 'c'], ['Ç', 'C'],
  ['ñ', 'n'], ['Ñ', 'N'],
  ['ý', 'y'], ['ÿ', 'y'], ['Ý', 'Y'],
  ['æ', 'ae'], ['Æ', 'AE'], ['œ', 'oe'], ['Œ', 'OE'],
  ['ß', 'ss'], ['đ', 'd'], ['Đ', 'D'], ['ł', 'l'], ['Ł', 'L'],
  ['þ', 'th'], ['Þ', 'TH'],
  // Marcas combinantes (texto decomposto): some a marca, fica a base.
  ['\u0300', ''], ['\u0301', ''], ['\u0302', ''], ['\u0303', ''],
  ['\u0308', ''], ['\u0327', '']
];

function sqlFoldChunk(expr, pairs) {
  let out = expr;
  for (const [from, to] of pairs) {
    out = `REPLACE(${out}, '${from}', '${to}')`;
  }
  return out;
}

/**
 * Fonte SQL com a chave de ordenação dobrada em `__pt_sort`.
 *
 * Os REPLACE vão em camadas (subconsultas) porque aninhar todos numa
 * expressão só estoura a pilha do parser do SQLite ("parser stack
 * overflow") — confirmado em teste local; 12 por camada é seguro.
 *
 * Uso: SELECT ... FROM ${sqlPtFoldedSource({ tableSql, textColumnSql })}
 *      ORDER BY __pt_sort ASC, <texto> COLLATE NOCASE ASC
 * `tableSql` pode ser tabela ou subconsulta entre parênteses;
 * `selectSql` é a lista de colunas da camada interna (padrão `*`).
 * `whereSql` (opcional) filtra na camada interna, ANTES da dobra:
 * sem ele, o WHERE de fora só corta depois de dobrar a tabela inteira
 * (~70 REPLACE por linha; medido 1,2s em CPU de mesa num dicionário de
 * 250 mil verbetes, bem mais no tablet — vistoria de 20/12/2026).
 */
export function sqlPtFoldedSource({ tableSql, textColumnSql, selectSql = '*', whereSql = '' }) {
  const chunkSize = 12;
  let source = null;
  let expr = `TRIM(COALESCE(${textColumnSql}, ''))`;
  let layer = 0;
  for (let i = 0; i < SQL_FOLD_PAIRS.length; i += chunkSize) {
    layer += 1;
    const folded = sqlFoldChunk(expr, SQL_FOLD_PAIRS.slice(i, i + chunkSize));
    const isLast = i + chunkSize >= SQL_FOLD_PAIRS.length;
    const alias = isLast ? '__pt_sort' : `__pt_sort_${layer}`;
    const value = isLast ? `UPPER(${folded})` : folded;
    if (source === null) {
      source = `(SELECT ${selectSql}, ${value} AS ${alias} FROM ${tableSql}${whereSql ? ` WHERE ${whereSql}` : ''})`;
    } else {
      source = `(SELECT *, ${value} AS ${alias} FROM ${source})`;
    }
    expr = alias;
  }
  return source;
}

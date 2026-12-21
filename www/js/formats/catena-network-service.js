/**
 * Rede da Catena (Item 24 do plano das 24 ferramentas, 19/12/2026).
 *
 * Grafo de recepção patrística sobre o módulo CatenaPatristica.ebapp
 * (104.745 citações): rede em torno de um versículo (autores, séculos,
 * passagens associadas), rede em torno de um autor (passagens mais
 * citadas, co-citações, autores-ponte) e caminho mais curto (BFS)
 * entre dois autores via passagens compartilhadas.
 *
 * Aviso permanente da tela: citações patrísticas mostram história da
 * recepção/interpretação — NÃO são testemunha textual de manuscrito.
 * Nomes de autores/obras vêm como na fonte (inglês); o texto da
 * citação é tradução inglesa de domínio público, com tradução pt-BR
 * sob demanda identificada (catena-service.js).
 */
import { nativeBridge } from '../bridge/native-bridge.js';
import { findEbAppPath } from './ebapp.js';
import { comparePtText, sqlPtFoldedSource } from '../core/text-order.js';

async function query(sql, params = []) {
  const path = await findEbAppPath('catena-patristica');
  const res = await nativeBridge.queryModule(path, sql, params.map(String));
  return res && Array.isArray(res.rows) ? res.rows : [];
}

const VERSE_WHERE = `l.livro = CAST(? AS INTEGER) AND l.cap <= CAST(? AS INTEGER)
  AND l.cap_fim >= CAST(? AS INTEGER)
  AND NOT (l.cap = CAST(? AS INTEGER) AND l.vers_ini > CAST(? AS INTEGER))
  AND NOT (l.cap_fim = CAST(? AS INTEGER) AND l.vers_fim < CAST(? AS INTEGER))`;

function verseParams(book, chapter, verse) {
  return [book, chapter, chapter, chapter, verse, chapter, verse];
}

export function centuryOfYear(year) {
  const y = Number(year);
  if (!Number.isFinite(y) || y === 0) return null;
  return y > 0 ? Math.floor((y - 1) / 100) + 1 : -Math.floor((-y - 1) / 100) - 1;
}

export function centuryLabel(century) {
  if (!century) return 'sem ano na fonte';
  const roman = ['', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX',
    'X', 'XI', 'XII', 'XIII', 'XIV', 'XV', 'XVI', 'XVII', 'XVIII', 'XIX', 'XX'];
  const abs = Math.abs(century);
  return `século ${roman[abs] || abs}${century < 0 ? ' a.C.' : ''}`;
}

/**
 * Rede em torno de um versículo: autores que o citaram (com contagem e
 * ano), distribuição por século e passagens que esses autores associam
 * nas mesmas citações (co-citação dentro da mesma citação).
 */
export async function getCatenaVerseNetwork(book, chapter, verse) {
  const params = verseParams(book, chapter, verse);
  const authorRows = await query(
    `SELECT a.id AS autor_id, a.nome AS autor, a.categoria,
            MIN(c.ano) AS ano_min, MAX(c.ano) AS ano_max,
            COUNT(DISTINCT c.id) AS citacoes
     FROM CatenaLigacoes l
     JOIN CatenaCitacoes c ON c.id = l.citacao_id
     JOIN CatenaAutores a ON a.id = c.autor_id
     WHERE ${VERSE_WHERE}
     GROUP BY a.id
     ORDER BY citacoes DESC, a.nome ASC`, params);
  const authors = authorRows.map((r) => ({
    id: Number(r.autor_id),
    name: String(r.autor || ''),
    category: String(r.categoria || ''),
    yearMin: r.ano_min === null ? null : Number(r.ano_min),
    yearMax: r.ano_max === null ? null : Number(r.ano_max),
    citations: Number(r.citacoes || 0),
    century: centuryOfYear(r.ano_min)
  })).sort((a, b) => (b.citations - a.citations) || comparePtText(a.name, b.name));
  const totalCitations = authors.reduce((sum, a) => sum + a.citations, 0);

  const byCentury = new Map();
  authors.forEach((a) => {
    const key = a.century === null ? 0 : a.century;
    const entry = byCentury.get(key) || { century: key, authors: 0, citations: 0 };
    entry.authors += 1;
    entry.citations += a.citations;
    byCentury.set(key, entry);
  });

  // Passagens associadas: outras ligações das MESMAS citações que
  // citam o versículo (o autor juntou os textos no mesmo trecho).
  const assocRows = await query(
    `SELECT l2.livro, l2.cap, l2.vers_ini, COUNT(DISTINCT l2.citacao_id) AS vezes
     FROM CatenaLigacoes l
     JOIN CatenaLigacoes l2 ON l2.citacao_id = l.citacao_id
     WHERE ${VERSE_WHERE}
       AND NOT (l2.livro = CAST(? AS INTEGER) AND l2.cap <= CAST(? AS INTEGER)
         AND l2.cap_fim >= CAST(? AS INTEGER))
     GROUP BY l2.livro, l2.cap, l2.vers_ini
     ORDER BY vezes DESC, l2.livro ASC, l2.cap ASC, l2.vers_ini ASC
     LIMIT 40`,
    [...params, book, chapter, chapter]);
  const associated = assocRows.map((r) => ({
    book: Number(r.livro), chapter: Number(r.cap), verse: Number(r.vers_ini),
    times: Number(r.vezes || 0)
  })).filter((a) => a.book > 0 && a.chapter > 0 && a.verse > 0);

  return {
    book, chapter, verse, authors, totalCitations,
    centuries: [...byCentury.values()].sort((a, b) => a.century - b.century),
    associated
  };
}

function normalizeAuthorName(text) {
  return String(text || '')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/\s+/g, ' ').trim();
}

// Nomes em português dos autores mais procurados: a fonte traz o nome
// em inglês ("Athanasius of Alexandria"), e quem procura "Atanásio"
// ou "Agostinho" tem de achar o autor na lista (Fabio, 20/12/2026).
const AUTHOR_PT_ALIASES = {
  atanasio: 'athanasius', agostinho: 'augustine', origenes: 'origen',
  jeronimo: 'jerome', crisostomo: 'chrysostom', 'joao crisostomo': 'chrysostom',
  basilio: 'basil', gregorio: 'gregory', ambrosio: 'ambrose',
  eusebio: 'eusebius', ireneu: 'irenaeus', tertuliano: 'tertullian',
  cipriano: 'cyprian', clemente: 'clement', inacio: 'ignatius',
  policarpo: 'polycarp', justino: 'justin', hilario: 'hilary',
  teodoreto: 'theodoret', cirilo: 'cyril', leao: 'leo',
  afraates: 'aphrahat', efrem: 'ephrem', 'joao damasceno': 'john of damascus',
  didimo: 'didymus', epifanio: 'epiphanius', procopio: 'procopius',
  maximo: 'maximus', fotio: 'photius', anselmo: 'anselm',
  tomas: 'thomas', 'tomas de aquino': 'thomas aquinas'
};

let authorsCache = null;
export function clearCatenaNetworkCache() { authorsCache = null; }
let authorsPromise = null;

async function loadCatenaAuthors() {
  if (authorsCache) return authorsCache;
  if (!authorsPromise) {
    authorsPromise = query(
      `SELECT a.id, a.nome, a.categoria, a.ano_padrao,
              COUNT(c.id) AS citacoes
       FROM CatenaAutores a
       LEFT JOIN CatenaCitacoes c ON c.autor_id = a.id
       GROUP BY a.id
       ORDER BY citacoes DESC, a.nome ASC`, [])
      .then((rows) => {
        authorsCache = rows.map((r) => ({
          id: Number(r.id), name: String(r.nome || ''),
          category: String(r.categoria || ''),
          year: r.ano_padrao === null ? null : Number(r.ano_padrao),
          citations: Number(r.citacoes || 0),
          century: centuryOfYear(r.ano_padrao)
        })).sort((a, b) => (b.citations - a.citations) || comparePtText(a.name, b.name));
        return authorsCache;
      })
      .finally(() => { authorsPromise = null; });
  }
  return authorsPromise;
}

/**
 * Lista de autores da catena para escolher tocando (nunca digitar o
 * nome exato): sem termo, os mais citados primeiro; com termo,
 * filtro tolerante a acento/caixa e aos nomes em português acima.
 */
export async function searchCatenaAuthors(term = '', limit = 30) {
  const authors = await loadCatenaAuthors();
  const norm = normalizeAuthorName(term);
  if (!norm) return authors.slice(0, limit);
  const alias = AUTHOR_PT_ALIASES[norm] || '';
  const tokens = norm.split(' ').filter(Boolean);
  const scored = [];
  authors.forEach((author) => {
    const name = normalizeAuthorName(author.name);
    const shortName = name.split(' of ')[0];
    let rank = 0;
    [name, shortName].forEach((key) => {
      if (key === norm || (alias && key === alias)) rank = Math.max(rank, 4);
      else if (key.startsWith(norm) || (alias && key.startsWith(alias))) rank = Math.max(rank, 3);
      else if (key.split(' ').some((word) => word.startsWith(norm))) rank = Math.max(rank, 2);
      else if (key.includes(norm) || (alias && key.includes(alias))) rank = Math.max(rank, 1);
    });
    if (!rank && tokens.length > 1 && tokens.every((t) => name.includes(t))) rank = 1;
    if (rank) scored.push({ author, rank });
  });
  scored.sort((a, b) => b.rank - a.rank
    || b.author.citations - a.author.citations
    || a.author.name.localeCompare(b.author.name, 'pt'));
  return scored.slice(0, limit).map(({ author }) => author);
}

/**
 * Rede em torno de um autor: passagens mais citadas, autores que
 * citam as mesmas passagens (co-citação) e escore-ponte transparente
 * (quantos séculos e livros distintos a co-citação alcança).
 */
export async function getCatenaAuthorNetwork(authorId) {
  const id = Number(authorId) || 0;
  const authorRows = await query(
    `SELECT a.id, a.nome, a.categoria, a.ano_padrao, COUNT(c.id) AS citacoes
     FROM CatenaAutores a LEFT JOIN CatenaCitacoes c ON c.autor_id = a.id
     WHERE a.id = CAST(? AS INTEGER) GROUP BY a.id`, [id]);
  if (!authorRows.length) return null;
  const r = authorRows[0];
  const author = {
    id: Number(r.id), name: String(r.nome || ''),
    category: String(r.categoria || ''),
    year: r.ano_padrao === null ? null : Number(r.ano_padrao),
    citations: Number(r.citacoes || 0),
    century: centuryOfYear(r.ano_padrao)
  };

  const passageRows = await query(
    `SELECT l.livro, l.cap, l.vers_ini, COUNT(DISTINCT l.citacao_id) AS vezes
     FROM CatenaLigacoes l
     JOIN CatenaCitacoes c ON c.id = l.citacao_id
     WHERE c.autor_id = CAST(? AS INTEGER)
     GROUP BY l.livro, l.cap, l.vers_ini
     ORDER BY vezes DESC, l.livro ASC, l.cap ASC, l.vers_ini ASC
     LIMIT 60`, [id]);
  const passages = passageRows.map((p) => ({
    book: Number(p.livro), chapter: Number(p.cap), verse: Number(p.vers_ini),
    times: Number(p.vezes || 0)
  })).filter((p) => p.book > 0 && p.chapter > 0 && p.verse > 0);

  const coInner = `SELECT a2.id AS autor_id, a2.nome AS autor, MIN(c2.ano) AS ano,
            COUNT(DISTINCT l1.livro || ':' || l1.cap || ':' || l1.vers_ini) AS passagens_comuns
     FROM CatenaCitacoes c1
     JOIN CatenaLigacoes l1 ON l1.citacao_id = c1.id
     JOIN CatenaLigacoes l2
       ON l2.livro = l1.livro AND l2.cap = l1.cap AND l2.vers_ini = l1.vers_ini
     JOIN CatenaCitacoes c2 ON c2.id = l2.citacao_id
     JOIN CatenaAutores a2 ON a2.id = c2.autor_id
     WHERE c1.autor_id = CAST(? AS INTEGER) AND a2.id <> CAST(? AS INTEGER)
     GROUP BY a2.id`;
  const coRows = await query(
    `SELECT autor_id, autor, ano, passagens_comuns FROM ${sqlPtFoldedSource({ tableSql: `(${coInner})`, textColumnSql: 'autor' })}
     ORDER BY passagens_comuns DESC, __pt_sort ASC, autor COLLATE NOCASE ASC
     LIMIT 40`, [id, id]);
  const coAuthors = coRows.map((c) => ({
    id: Number(c.autor_id), name: String(c.autor || ''),
    year: c.ano === null ? null : Number(c.ano),
    century: centuryOfYear(c.ano),
    sharedPassages: Number(c.passagens_comuns || 0)
  }));
  const bridgeCenturies = new Set(coAuthors.map((c) => c.century).filter(Boolean));
  return {
    author, passages, coAuthors,
    bridgeScore: bridgeCenturies.size,
    bridgeCenturies: [...bridgeCenturies].sort((a, b) => a - b)
  };
}

/** Citações de um autor ligadas a um versículo (ids para abrir o texto). */
export async function getCatenaAuthorVerseCitations(authorId, book, chapter, verse, limit = 20) {
  const rows = await query(
    `SELECT c.id, c.ano, o.titulo AS obra
     FROM CatenaLigacoes l
     JOIN CatenaCitacoes c ON c.id = l.citacao_id
     JOIN CatenaObras o ON o.id = c.obra_id
     WHERE c.autor_id = CAST(? AS INTEGER) AND ${VERSE_WHERE}
     GROUP BY c.id
     ORDER BY COALESCE(c.ano, 9999) ASC
     LIMIT CAST(? AS INTEGER)`,
    [authorId, ...verseParams(book, chapter, verse), limit]);
  return rows.map((r) => ({
    id: String(r.id),
    year: r.ano === null ? null : Number(r.ano),
    work: String(r.obra || '')
  }));
}

async function authorPassages(authorIds, limit = 4000) {
  if (!authorIds.length) return [];
  const marks = authorIds.map(() => 'CAST(? AS INTEGER)').join(',');
  return query(
    `SELECT DISTINCT c.autor_id, l.livro, l.cap, l.vers_ini
     FROM CatenaCitacoes c
     JOIN CatenaLigacoes l ON l.citacao_id = c.id
     WHERE c.autor_id IN (${marks})
     LIMIT CAST(? AS INTEGER)`, [...authorIds, limit]);
}

async function passageAuthors(passages, limit = 4000) {
  if (!passages.length) return [];
  const clauses = passages.map(
    () => '(l.livro = CAST(? AS INTEGER) AND l.cap = CAST(? AS INTEGER) AND l.vers_ini = CAST(? AS INTEGER))'
  ).join(' OR ');
  const params = [];
  passages.forEach((p) => params.push(p.book, p.chapter, p.verse));
  return query(
    `SELECT DISTINCT a.id AS autor_id, a.nome AS autor, l.livro, l.cap, l.vers_ini
     FROM CatenaLigacoes l
     JOIN CatenaCitacoes c ON c.id = l.citacao_id
     JOIN CatenaAutores a ON a.id = c.autor_id
     WHERE ${clauses}
     LIMIT CAST(? AS INTEGER)`, [...params, limit]);
}

/**
 * Caminho mais curto entre dois autores (BFS autor → passagem →
 * autor), no máximo 3 elos de autor. Cada elo traz a passagem que o
 * sustenta. Sem caminho nesse limite, declara — não inventa ligação.
 */
export async function findCatenaAuthorPath(fromId, toId) {
  const start = Number(fromId) || 0;
  const goal = Number(toId) || 0;
  if (!start || !goal) return { found: false, steps: [] };
  if (start === goal) return { found: true, steps: [{ authorId: start }] };

  const visited = new Map([[start, null]]); // autor -> {viaPassage, fromAuthor}
  let frontier = [start];
  for (let depth = 0; depth < 3 && frontier.length; depth++) {
    const links = await authorPassages(frontier);
    const passageMap = new Map();
    links.forEach((r) => {
      const key = `${r.livro}:${r.cap}:${r.vers_ini}`;
      if (!passageMap.has(key)) {
        passageMap.set(key, {
          book: Number(r.livro), chapter: Number(r.cap),
          verse: Number(r.vers_ini), fromAuthors: new Set()
        });
      }
      passageMap.get(key).fromAuthors.add(Number(r.autor_id));
    });
    const passages = [...passageMap.values()].slice(0, 300);
    const reached = await passageAuthors(passages);
    const next = [];
    for (const r of reached) {
      const authorId = Number(r.autor_id);
      if (visited.has(authorId)) continue;
      const passage = passageMap.get(`${r.livro}:${r.cap}:${r.vers_ini}`);
      const fromAuthor = passage ? [...passage.fromAuthors][0] : frontier[0];
      visited.set(authorId, {
        viaPassage: { book: Number(r.livro), chapter: Number(r.cap), verse: Number(r.vers_ini) },
        fromAuthor
      });
      if (authorId === goal) {
        const steps = [];
        let cur = goal;
        while (cur !== null && cur !== undefined) {
          const info = visited.get(cur);
          steps.unshift({
            authorId: cur,
            viaPassage: info ? info.viaPassage : null
          });
          cur = info ? info.fromAuthor : null;
        }
        const names = await query(
          `SELECT id, nome, ano_padrao FROM CatenaAutores
           WHERE id IN (${steps.map(() => 'CAST(? AS INTEGER)').join(',')})`,
          steps.map((s) => s.authorId));
        const byId = new Map(names.map((n) => [Number(n.id), n]));
        steps.forEach((s) => {
          const n = byId.get(s.authorId);
          s.name = n ? String(n.nome || '') : '';
          s.year = n && n.ano_padrao !== null ? Number(n.ano_padrao) : null;
        });
        return { found: true, steps };
      }
      next.push(authorId);
    }
    frontier = next.slice(0, 60);
  }
  return { found: false, steps: [] };
}

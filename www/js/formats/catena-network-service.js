/**
 * Rede da Catena sobre o comentário MySword Catena Patrística PT
 * instalado (maior versão, somente leitura).
 *
 * Ordem do Fabio em 22/12/2026 às 22:55: fica só a Catena do
 * módulo MySword. O índice compacto (autores, citações distintas
 * e ligações reconstruídas dos cabeçalhos das porções) é extraído
 * no nativo em uma varredura do módulo, sem transferir os textos
 * inteiros para o JavaScript a cada abertura.
 *
 * Aviso permanente da tela: citações patrísticas mostram história
 * da recepção/interpretação — NÃO são testemunha textual de
 * manuscrito. Nomes e obras vêm em português como no módulo; o
 * texto é tradução automática offline, sem revisão humana
 * integral (procedência em catena-service.js).
 *
 * Resíduo declarado: categoria do autor, URL e licença por
 * citação do .ebapp antigo não existem no MySword e não são
 * inventados. Porção que cruza capítulos aparece no módulo em
 * cada capítulo coberto; a passagem da rede é o início do trecho
 * naquele capítulo.
 */
import { comparePtText } from '../core/text-order.js';
import {
  catenaCitationId,
  clearCatenaCache,
  getCatenaVerseCitations,
  loadCatenaMySwordIndex
} from './catena-service.js';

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

export function clearCatenaNetworkCache() {
  clearCatenaCache();
}

function passageKey(link) {
  return `${link.book}:${link.chapter}:${link.fromVerse}`;
}

function coversVerse(link, book, chapter, verse) {
  return link.book === book && link.chapter === chapter
    && link.fromVerse <= verse && link.toVerse >= verse;
}

/**
 * Rede em torno de um versículo: autores que o citaram (com
 * contagem e anos) e distribuição por século. Lê só as porções
 * do capítulo que cobrem o versículo — não varre o módulo
 * inteiro na abertura da tela nem no pré-voo. As passagens
 * associadas, que precisam do índice global, vêm em seguida por
 * getCatenaAssociatedPassages().
 */
export async function getCatenaVerseNetwork(book, chapter, verse) {
  const citations = await getCatenaVerseCitations(book, chapter, verse);
  const byAuthor = new Map();
  for (const citation of citations) {
    const entry = byAuthor.get(citation.autor) || {
      id: 0,
      name: citation.autor,
      category: '',
      yearMin: null,
      yearMax: null,
      citations: 0,
      century: null
    };
    entry.citations += 1;
    if (citation.ano !== null) {
      entry.yearMin = entry.yearMin === null
        ? citation.ano : Math.min(entry.yearMin, citation.ano);
      entry.yearMax = entry.yearMax === null
        ? citation.ano : Math.max(entry.yearMax, citation.ano);
    }
    byAuthor.set(citation.autor, entry);
  }
  // Id numérico do autor vem do índice global; até ele carregar,
  // a lista usa a posição estável por nome para a tela não
  // quebrar. openAuthor resolve pelo nome no índice.
  const authors = [...byAuthor.values()]
    .sort((a, b) => (b.citations - a.citations)
      || comparePtText(a.name, b.name))
    .map((author, i) => ({
      ...author,
      id: author.id || -(i + 1),
      century: centuryOfYear(author.yearMin)
    }));
  const totalCitations = authors.reduce((sum, a) => sum + a.citations, 0);
  const byCentury = new Map();
  authors.forEach((a) => {
    const key = a.century === null ? 0 : a.century;
    const entry = byCentury.get(key) || { century: key, authors: 0, citations: 0 };
    entry.authors += 1;
    entry.citations += a.citations;
    byCentury.set(key, entry);
  });
  return {
    book, chapter, verse, authors, totalCitations,
    centuries: [...byCentury.values()].sort((a, b) => a.century - b.century),
    associated: [],
    associatedLoaded: false
  };
}

/**
 * Passagens ligadas às mesmas citações que citam o versículo.
 * Precisa do índice global do módulo (extraído no nativo uma
 * vez por versão do arquivo, com cache regenerável).
 */
export async function getCatenaAssociatedPassages(book, chapter, verse) {
  const index = await loadCatenaMySwordIndex();
  const citationIds = new Set();
  for (const link of index.links) {
    if (coversVerse(link, book, chapter, verse)) {
      citationIds.add(link.citationId);
    }
  }
  const associatedByPassage = new Map();
  for (const citationId of citationIds) {
    const seenPassages = new Set();
    for (const link of index.linksByCitation.get(citationId) || []) {
      if (coversVerse(link, book, chapter, verse)) continue;
      const key = passageKey(link);
      if (seenPassages.has(key)) continue;
      seenPassages.add(key);
      const entry = associatedByPassage.get(key) || {
        book: link.book,
        chapter: link.chapter,
        verse: link.fromVerse,
        times: 0
      };
      entry.times += 1;
      associatedByPassage.set(key, entry);
    }
  }
  return [...associatedByPassage.values()]
    .sort((a, b) => (b.times - a.times)
      || (a.book - b.book) || (a.chapter - b.chapter) || (a.verse - b.verse))
    .slice(0, 40);
}

/** Resolve o id global do autor pelo nome (lista do versículo). */
export async function resolveCatenaAuthorId(name) {
  const index = await loadCatenaMySwordIndex();
  const found = index.authors.find((a) => a.name === name);
  return found ? found.id : 0;
}

function normalizeAuthorName(text) {
  return String(text || '')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/\s+/g, ' ').trim();
}

// Nomes em inglês dos autores mais procurados: o módulo traz o
// nome em português ("Atanásio de Alexandria"), e quem procura
// "Athanasius" ou "Augustine" também tem de achar o autor.
const AUTHOR_EN_ALIASES = {
  athanasius: 'atanasio', augustine: 'agostinho', origen: 'origenes',
  jerome: 'jeronimo', chrysostom: 'crisostomo',
  'john chrysostom': 'joao crisostomo', basil: 'basilio',
  gregory: 'gregorio', ambrose: 'ambrosio', eusebius: 'eusebio',
  irenaeus: 'ireneu', tertullian: 'tertuliano', cyprian: 'cipriano',
  clement: 'clemente', ignatius: 'inacio', polycarp: 'policarpo',
  justin: 'justino', hilary: 'hilario', theodoret: 'teodoreto',
  cyril: 'cirilo', leo: 'leao', aphrahat: 'afraates', ephrem: 'efrem',
  'john of damascus': 'joao damasceno', didymus: 'didimo',
  epiphanius: 'epifanio', procopius: 'procopio', maximus: 'maximo',
  photius: 'focio', anselm: 'anselmo', thomas: 'tomas',
  'thomas aquinas': 'tomas de aquino'
};

async function loadCatenaAuthors() {
  const index = await loadCatenaMySwordIndex();
  return index.authors.map((author) => ({
    id: author.id,
    name: author.name,
    category: '',
    year: author.year,
    citations: author.citations,
    century: centuryOfYear(author.year)
  })).sort((a, b) => (b.citations - a.citations)
    || comparePtText(a.name, b.name));
}

/**
 * Lista de autores para escolher tocando (nunca digitar o nome
 * exato): sem termo, os mais citados primeiro; com termo, filtro
 * tolerante a acento/caixa e aos nomes em inglês acima.
 */
export async function searchCatenaAuthors(term = '', limit = 30) {
  const authors = await loadCatenaAuthors();
  const norm = normalizeAuthorName(term);
  if (!norm) return authors.slice(0, limit);
  const alias = AUTHOR_EN_ALIASES[norm] || '';
  const tokens = norm.split(' ').filter(Boolean);
  const scored = [];
  authors.forEach((author) => {
    const name = normalizeAuthorName(author.name);
    const shortName = name.split(' de ')[0];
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
    || comparePtText(a.author.name, b.author.name));
  return scored.slice(0, limit).map(({ author }) => author);
}

function authorPassageKeys(index, authorId) {
  const keys = new Set();
  for (const citation of index.citationsByAuthor.get(authorId) || []) {
    for (const link of index.linksByCitation.get(citation.id) || []) {
      keys.add(passageKey(link));
    }
  }
  return keys;
}

/**
 * Rede em torno de um autor: passagens mais citadas, autores que
 * citam as mesmas passagens (co-citação) e escore-ponte
 * transparente (quantos séculos a co-citação alcança).
 */
export async function getCatenaAuthorNetwork(authorId) {
  const index = await loadCatenaMySwordIndex();
  const id = Number(authorId) || 0;
  const rawAuthor = index.authorsById.get(id);
  if (!rawAuthor) return null;
  const author = {
    id: rawAuthor.id,
    name: rawAuthor.name,
    category: '',
    year: rawAuthor.year,
    citations: rawAuthor.citations,
    century: centuryOfYear(rawAuthor.year)
  };

  const passageCounts = new Map();
  const ownPassages = new Set();
  for (const citation of index.citationsByAuthor.get(id) || []) {
    const seen = new Set();
    for (const link of index.linksByCitation.get(citation.id) || []) {
      const key = passageKey(link);
      ownPassages.add(key);
      if (seen.has(key)) continue;
      seen.add(key);
      const entry = passageCounts.get(key) || {
        book: link.book, chapter: link.chapter, verse: link.fromVerse, times: 0
      };
      entry.times += 1;
      passageCounts.set(key, entry);
    }
  }
  const passages = [...passageCounts.values()]
    .sort((a, b) => (b.times - a.times)
      || (a.book - b.book) || (a.chapter - b.chapter) || (a.verse - b.verse))
    .slice(0, 60);

  const sharedByAuthor = new Map();
  for (const link of index.links) {
    if (!ownPassages.has(passageKey(link))) continue;
    const citation = index.citationsById.get(link.citationId);
    if (!citation || citation.authorId === id) continue;
    if (!sharedByAuthor.has(citation.authorId)) {
      sharedByAuthor.set(citation.authorId, new Set());
    }
    sharedByAuthor.get(citation.authorId).add(passageKey(link));
  }
  const coAuthors = [...sharedByAuthor.entries()].map(([otherId, shared]) => {
    const other = index.authorsById.get(otherId);
    return {
      id: otherId,
      name: other ? other.name : '',
      year: other ? other.year : null,
      century: centuryOfYear(other ? other.year : null),
      sharedPassages: shared.size
    };
  }).filter((a) => a.name)
    .sort((a, b) => (b.sharedPassages - a.sharedPassages)
      || comparePtText(a.name, b.name))
    .slice(0, 40);
  const bridgeCenturies = new Set(coAuthors.map((c) => c.century).filter(Boolean));
  return {
    author, passages, coAuthors,
    bridgeScore: bridgeCenturies.size,
    bridgeCenturies: [...bridgeCenturies].sort((a, b) => a - b)
  };
}

/** Citações de um autor ligadas a um versículo (ids para abrir o texto). */
export async function getCatenaAuthorVerseCitations(
  authorId, book, chapter, verse, limit = 20) {
  const index = await loadCatenaMySwordIndex();
  const id = Number(authorId) || 0;
  const found = new Map();
  for (const link of index.links) {
    if (!coversVerse(link, book, chapter, verse)) continue;
    const citation = index.citationsById.get(link.citationId);
    if (!citation || citation.authorId !== id) continue;
    if (!found.has(citation.id)) {
      found.set(citation.id, {
        id: catenaCitationId(
          citation.fingerprint, link.book, link.chapter,
          link.fromVerse, link.toVerse),
        year: citation.year,
        work: citation.work
      });
    }
  }
  return [...found.values()]
    .sort((a, b) => ((a.year ?? 9999) - (b.year ?? 9999))
      || comparePtText(a.work, b.work))
    .slice(0, Math.max(1, Number(limit) || 20));
}

/**
 * Caminho mais curto entre dois autores (BFS autor → passagem →
 * autor), no máximo 3 elos de autor. Cada elo traz a passagem
 * que o sustenta. Sem caminho nesse limite, declara — não
 * inventa ligação.
 */
export async function findCatenaAuthorPath(fromId, toId) {
  const index = await loadCatenaMySwordIndex();
  const start = Number(fromId) || 0;
  const goal = Number(toId) || 0;
  if (!start || !goal
      || !index.authorsById.has(start) || !index.authorsById.has(goal)) {
    return { found: false, steps: [] };
  }
  if (start === goal) {
    const author = index.authorsById.get(start);
    return {
      found: true,
      steps: [{ authorId: start, name: author.name, year: author.year, viaPassage: null }]
    };
  }

  const passageAuthors = new Map();
  for (const link of index.links) {
    const citation = index.citationsById.get(link.citationId);
    if (!citation) continue;
    const key = passageKey(link);
    if (!passageAuthors.has(key)) passageAuthors.set(key, new Set());
    passageAuthors.get(key).add(citation.authorId);
  }
  const ownPassagesCache = new Map();
  const ownPassages = (authorId) => {
    if (!ownPassagesCache.has(authorId)) {
      ownPassagesCache.set(authorId, authorPassageKeys(index, authorId));
    }
    return ownPassagesCache.get(authorId);
  };

  const visited = new Map([[start, null]]);
  let frontier = [start];
  for (let depth = 0; depth < 3 && frontier.length; depth++) {
    const next = [];
    for (const fromAuthor of frontier) {
      for (const key of ownPassages(fromAuthor)) {
        const [book, chapter, verse] = key.split(':').map(Number);
        for (const authorId of passageAuthors.get(key) || []) {
          if (visited.has(authorId)) continue;
          visited.set(authorId, {
            viaPassage: { book, chapter, verse },
            fromAuthor
          });
          if (authorId === goal) {
            const steps = [];
            let cur = goal;
            while (cur !== null && cur !== undefined) {
              const info = visited.get(cur);
              const author = index.authorsById.get(cur);
              steps.unshift({
                authorId: cur,
                name: author ? author.name : '',
                year: author ? author.year : null,
                viaPassage: info ? info.viaPassage : null
              });
              cur = info ? info.fromAuthor : null;
            }
            return { found: true, steps };
          }
          next.push(authorId);
        }
      }
    }
    frontier = next;
  }
  return { found: false, steps: [] };
}

/**
 * Catena Patrística a partir do comentário MySword instalado
 * (Comentario_Catena_Patristica_vX.Y.cmt.mybible, abreviação
 * CatenaPatristicaPT).
 *
 * Ordem do Fabio em 22/12/2026 às 22:55: fica só a Catena do
 * módulo MySword. A fonte especial antiga em inglês
 * (CatenaPatristica.ebapp, tradução sob demanda) foi aposentada;
 * Comentários, Rede da Catena, Dossiê, Conectivos, Biografia da
 * Palavra e Grafo leem este serviço, que localiza o comentário
 * instalado de maior versão e lê a tabela Commentary somente
 * leitura. Cada porção traz citações separadas por <hr/>, com
 * cabeçalho "<p><b>Autor (ano)</b> — <i>Obra</i></p>" e o texto já
 * em português.
 *
 * Procedência declarada no Details do módulo: fonte
 * HistoricalChristianFaith/Commentaries-Database, texto-fonte em
 * inglês em domínio público (não é o original grego/latim) e
 * tradução automática offline Argos en→pt, sem revisão humana
 * integral.
 *
 * Resíduo declarado da transformação: o MySword não guarda, por
 * citação, texto-fonte em inglês, URL, licença individual,
 * categoria do autor, manifesto, lista de excluídas nem a
 * identidade/ligações originais do .ebapp. Nada disso é
 * inventado aqui: categoria/url/licença voltam vazias e a
 * identidade da citação é reconstruída por autor + obra + texto.
 */
import { nativeBridge } from '../bridge/native-bridge.js';
import { comparePtText } from '../core/text-order.js';

export const CATENA_PAGE_SIZE = 10;
export const CATENA_MYSWORD_ABBR = 'CatenaPatristicaPT';
export const CATENA_MYSWORD_FILE_HINT =
  'Comentario_Catena_Patristica_v1.1.cmt.mybible';
export const CATENA_LEGACY_VIRTUAL_PATH =
  'virtual://commentary/catena-patristica';
export const CATENA_PROVENANCE =
  'Comentário Catena Patrística (MySword), em português por tradução '
  + 'automática offline (Argos en→pt), sem revisão humana integral. '
  + 'Fonte: HistoricalChristianFaith/Commentaries-Database; o texto-fonte '
  + 'é a tradução inglesa em domínio público dessas obras, não o original '
  + 'grego/latim. Confira trechos decisivos na fonte.';

export function catenaMissingMessage() {
  return 'Falta o comentário Catena Patrística neste aparelho. '
    + `Baixe ${CATENA_MYSWORD_FILE_HINT} (ou versão mais nova) para a pasta `
    + 'EstudoBiblico/Download e abra o aplicativo para ele registrar; '
    + 'ou procure em Configurações → Fontes → Módulos do Drive → '
    + '"Procurar atualização de módulos". Depois toque em "Tentar de novo".';
}

function decodeEntities(text) {
  return String(text || '')
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    })
    .replace(/&#(\d+);/g, (_, dec) => {
      const code = Number(dec);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    })
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&');
}

function stripTags(html) {
  return decodeEntities(
    String(html || '')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/p>\s*<p[^>]*>/gi, '\n\n')
      .replace(/<\/?p[^>]*>/gi, '\n')
      .replace(/<[^>]+>/g, '')
  ).replace(/[ \t]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function rowField(row, name) {
  if (!row || typeof row !== 'object') return '';
  if (row[name] !== undefined) return row[name];
  const key = Object.keys(row).find(
    (k) => k.toLowerCase() === name.toLowerCase());
  return key ? row[key] : '';
}

/**
 * Impressão digital estável da citação reconstruída. O mesmo
 * algoritmo roda no índice nativo (CatenaMySwordIndex.java):
 * FNV-1a de 32 bits com duas sementes sobre os code units
 * UTF-16 de autor + obra + corpo HTML da citação.
 */
export function catenaCitationFingerprint(autor, obra, bodyHtml) {
  const text = `${autor}\u0000${obra}\u0000${String(bodyHtml || '').trim()}`;
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193 ^ 0x9e3779b9;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ code, 0x01000193);
    h2 = Math.imul(h2 ^ (code + i), 0x85ebca6b);
    h2 ^= h2 >>> 13;
  }
  return (h1 >>> 0).toString(16).padStart(8, '0')
    + (h2 >>> 0).toString(16).padStart(8, '0');
}

export function catenaCitationId(fingerprint, book, chapter, fromVerse, toVerse) {
  return `catena-pt:${fingerprint}:${book}.${chapter}.${fromVerse}.${toVerse}`;
}

function parseAuthorYear(rawAuthor) {
  const clean = stripTags(rawAuthor).replace(/\s+/g, ' ').trim();
  const match = clean.match(/^(.*)\s*\(([^()]*)\)\s*$/);
  if (!match) return { autor: clean, ano: null };
  const autor = match[1].trim();
  const yearText = match[2].trim();
  const yearMatch = yearText.match(/(\d{1,4})/);
  if (!autor || !yearMatch) return { autor: clean, ano: null };
  let ano = Number(yearMatch[1]) || null;
  if (ano && /a\.?\s*c\.?/i.test(yearText)) ano = -ano;
  return { autor, ano };
}

const HEADING_RE =
  /<p[^>]*>\s*<b>([\s\S]*?)<\/b>\s*[—–-]\s*<i>([\s\S]*?)<\/i>\s*<\/p>/i;

/**
 * Reconstrói as citações das linhas do comentário MySword.
 * Puro e testável contra o módulo real: capítulo 0 (introduções
 * dos livros, sem cabeçalho de citação) fica fora.
 */
export function parseCatenaMySwordRows(rows) {
  const items = [];
  for (const row of rows || []) {
    const book = Number(rowField(row, 'book')) || 0;
    const chapter = Number(rowField(row, 'chapter')) || 0;
    const fromVerse = Number(rowField(row, 'fromverse')) || 0;
    const toVerse = Number(rowField(row, 'toverse')) || fromVerse;
    if (book <= 0 || chapter <= 0 || fromVerse <= 0) continue;
    const data = String(rowField(row, 'data') || '');
    if (!data) continue;
    for (const block of data.split(/<hr\s*\/?>/i)) {
      const heading = block.match(HEADING_RE);
      if (!heading) continue;
      const { autor, ano } = parseAuthorYear(heading[1]);
      const obra = stripTags(heading[2]).replace(/\s+/g, ' ').trim();
      if (!autor) continue;
      const bodyHtml = block.slice(heading.index + heading[0].length);
      const textoPt = stripTags(bodyHtml);
      if (!textoPt) continue;
      const fingerprint = catenaCitationFingerprint(autor, obra, bodyHtml);
      items.push({
        id: catenaCitationId(fingerprint, book, chapter, fromVerse, toVerse),
        fingerprint,
        autor,
        categoria: '',
        ano,
        obra,
        url: '',
        textoPt,
        licenca: '',
        refOriginal: '',
        book,
        cap: chapter,
        versIni: fromVerse,
        capFim: chapter,
        versFim: toVerse
      });
    }
  }
  return items;
}

function compareCitations(a, b) {
  const yearA = a.ano === null || a.ano === undefined ? 9999 : a.ano;
  const yearB = b.ano === null || b.ano === undefined ? 9999 : b.ano;
  return (yearA - yearB)
    || comparePtText(a.autor, b.autor)
    || comparePtText(a.obra, b.obra);
}

function dedupeCitations(items) {
  const byFingerprint = new Map();
  for (const item of items || []) {
    if (!byFingerprint.has(item.fingerprint)) {
      byFingerprint.set(item.fingerprint, item);
    }
  }
  return [...byFingerprint.values()].sort(compareCitations);
}

function moduleVersion(fileName) {
  const match = String(fileName || '').match(/_v(\d+(?:\.\d+)*)/i);
  return match ? match[1].split('.').map((n) => Number(n) || 0) : [0];
}

function compareVersions(a, b) {
  const len = Math.max(a.length, b.length);
  for (let i = 0; i < len; i++) {
    const diff = (a[i] || 0) - (b[i] || 0);
    if (diff) return diff;
  }
  return 0;
}

export function isCatenaMySwordModule(mod) {
  if (!mod || !mod.path) return false;
  const file = String(mod.fileName || String(mod.path).split('/').pop() || '');
  const abbr = String(mod.abbr || mod.abbreviation || '');
  const title = String(mod.title || '');
  return abbr.toLowerCase() === CATENA_MYSWORD_ABBR.toLowerCase()
    || /^comentario[_ ]catena[_ ]patristica.*\.cmt\.mybible$/i.test(file)
    || (/catena/i.test(title) && /patr[ií]stica/i.test(title)
      && mod.resourceKind === 'commentary');
}

export function pickCatenaMySwordModule(modules) {
  const candidates = (modules || []).filter(isCatenaMySwordModule);
  candidates.sort((a, b) => {
    const byVersion = compareVersions(
      moduleVersion(b.fileName || b.path),
      moduleVersion(a.fileName || a.path));
    if (byVersion) return byVersion;
    return (Number(b.lastModified) || 0) - (Number(a.lastModified) || 0)
      || (Number(b.fileSize) || 0) - (Number(a.fileSize) || 0);
  });
  return candidates[0] || null;
}

let moduleCache = null;
let modulePromise = null;
let indexCache = null;
let indexPromise = null;

export function clearCatenaCache() {
  moduleCache = null;
  modulePromise = null;
  indexCache = null;
  indexPromise = null;
}

export async function findCatenaMySwordModule() {
  if (moduleCache) return moduleCache;
  if (!modulePromise) {
    modulePromise = (async () => {
      if (!nativeBridge.isNative || !nativeBridge.isNative()) {
        throw new Error(catenaMissingMessage());
      }
      let modules = [];
      try {
        const res = await nativeBridge.listModules('commentary');
        modules = res && Array.isArray(res.modules) ? res.modules : [];
      } catch (err) { modules = []; }
      if (!modules.length) {
        try {
          const res = await nativeBridge.listModules();
          modules = res && Array.isArray(res.modules) ? res.modules : [];
        } catch (err) { modules = []; }
      }
      const picked = pickCatenaMySwordModule(modules);
      if (!picked) throw new Error(catenaMissingMessage());
      moduleCache = picked;
      return picked;
    })().catch((err) => {
      modulePromise = null;
      throw err;
    });
  }
  return modulePromise;
}

async function queryCatena(sql, params = []) {
  const mod = await findCatenaMySwordModule();
  const res = await nativeBridge.queryModule(
    mod.path, sql, params.map(String));
  return res && Array.isArray(res.rows) ? res.rows : [];
}

export async function getCatenaVerseCitations(book, chapter, verse) {
  const rows = await queryCatena(
    'SELECT Book, Chapter, FromVerse, ToVerse, Data FROM Commentary '
      + 'WHERE Book = CAST(? AS INTEGER) AND Chapter = CAST(? AS INTEGER) '
      + 'AND FromVerse <= CAST(? AS INTEGER) AND ToVerse >= CAST(? AS INTEGER) '
      + 'ORDER BY FromVerse, ToVerse',
    [book, chapter, verse, verse]);
  return dedupeCitations(parseCatenaMySwordRows(rows));
}

/** Página de citações ligadas ao versículo, já em português. */
export async function getCatenaPage(book, chapter, verse, offset = 0) {
  const all = await getCatenaVerseCitations(book, chapter, verse);
  const start = Math.max(0, Number(offset) || 0);
  return {
    total: all.length,
    items: all.slice(start, start + CATENA_PAGE_SIZE),
    offset: start,
    pageSize: CATENA_PAGE_SIZE
  };
}

/** Autores distintos ligados ao versículo, na ordem das citações. */
export async function getCatenaAuthors(book, chapter, verse) {
  const all = await getCatenaVerseCitations(book, chapter, verse);
  const byAuthor = new Map();
  for (const item of all) {
    const entry = byAuthor.get(item.autor)
      || { autor: item.autor, citacoes: 0, ano: item.ano };
    entry.citacoes += 1;
    if (entry.ano === null && item.ano !== null) entry.ano = item.ano;
    byAuthor.set(item.autor, entry);
  }
  return [...byAuthor.values()]
    .sort((a, b) => ((a.ano ?? 9999) - (b.ano ?? 9999))
      || comparePtText(a.autor, b.autor))
    .map(({ autor, citacoes }) => ({ autor, citacoes }));
}

function parseCount(text, pattern) {
  const match = String(text || '').match(pattern);
  if (!match) return null;
  const value = Number(match[1].replace(/\./g, ''));
  return Number.isFinite(value) ? value : null;
}

/**
 * Identificação/procedência do comentário instalado, lida do
 * Details do próprio módulo (sem manifesto do .ebapp).
 */
export async function getCatenaManifesto() {
  const mod = await findCatenaMySwordModule();
  const rows = await queryCatena(
    'SELECT Title, Description, Abbreviation, Comments, Version, '
      + 'PublishDate, Author, Language FROM Details LIMIT 1');
  const row = rows[0] || {};
  const description = String(rowField(row, 'description') || '');
  const comments = String(rowField(row, 'comments') || '');
  return {
    titulo: String(rowField(row, 'title') || mod.title || ''),
    descricao: description,
    comentarios: comments,
    abreviacao: String(rowField(row, 'abbreviation') || CATENA_MYSWORD_ABBR),
    versao: String(rowField(row, 'version') || ''),
    data: String(rowField(row, 'publishdate') || ''),
    idioma: String(rowField(row, 'language') || 'PT'),
    arquivo: String(mod.fileName || ''),
    citacoes_no_modulo: parseCount(description, /([\d.]+)\s+citações/i),
    autores: parseCount(description, /([\d.]+)\s+autores/i),
    ligacoes_no_modulo: parseCount(description, /([\d.]+)\s+referências/i),
    procedencia: CATENA_PROVENANCE
  };
}

function unescapeIndexField(text) {
  return String(text || '')
    .replace(/\\t/g, '\t')
    .replace(/\\n/g, '\n')
    .replace(/\\\\/g, '\\');
}

/**
 * Índice compacto da Rede da Catena, extraído no nativo em uma
 * varredura somente leitura do comentário instalado (autores,
 * citações distintas e ligações, sem transferir os textos).
 * Cache de sessão; trocar fontes limpa pelo clearCatenaCache().
 */
export async function loadCatenaMySwordIndex() {
  if (indexCache) return indexCache;
  if (!indexPromise) {
    indexPromise = (async () => {
      const mod = await findCatenaMySwordModule();
      if (typeof nativeBridge.getCatenaMySwordIndex !== 'function') {
        throw new Error(catenaMissingMessage());
      }
      const raw = await nativeBridge.getCatenaMySwordIndex(mod.path);
      const authors = [];
      const authorsById = new Map();
      for (const line of String(raw?.authorsText || '').split('\n')) {
        if (!line) continue;
        const [id, name, year, citations] = line.split('\t');
        const author = {
          id: Number(id) || 0,
          name: unescapeIndexField(name),
          category: '',
          year: year === '' || year === undefined ? null : Number(year),
          citations: Number(citations) || 0
        };
        if (author.id > 0 && author.name) {
          authors.push(author);
          authorsById.set(author.id, author);
        }
      }
      const citations = [];
      const citationsById = new Map();
      const citationsByFingerprint = new Map();
      const citationsByAuthor = new Map();
      for (const line of String(raw?.citationsText || '').split('\n')) {
        if (!line) continue;
        const [id, fingerprint, authorId, year, work, book, chapter, fromVerse, toVerse] =
          line.split('\t');
        const citation = {
          id: Number(id) || 0,
          fingerprint: String(fingerprint || ''),
          authorId: Number(authorId) || 0,
          year: year === '' || year === undefined ? null : Number(year),
          work: unescapeIndexField(work),
          book: Number(book) || 0,
          chapter: Number(chapter) || 0,
          fromVerse: Number(fromVerse) || 0,
          toVerse: Number(toVerse) || 0
        };
        if (citation.id > 0 && citation.fingerprint) {
          citations.push(citation);
          citationsById.set(citation.id, citation);
          citationsByFingerprint.set(citation.fingerprint, citation);
          if (!citationsByAuthor.has(citation.authorId)) {
            citationsByAuthor.set(citation.authorId, []);
          }
          citationsByAuthor.get(citation.authorId).push(citation);
        }
      }
      const links = [];
      const linksByCitation = new Map();
      for (const line of String(raw?.linksText || '').split('\n')) {
        if (!line) continue;
        const [citationId, book, chapter, fromVerse, toVerse] =
          line.split(',').map(Number);
        if (!(citationId > 0 && book > 0 && chapter > 0 && fromVerse > 0)) continue;
        const link = {
          citationId, book, chapter, fromVerse,
          toVerse: toVerse || fromVerse
        };
        links.push(link);
        if (!linksByCitation.has(citationId)) linksByCitation.set(citationId, []);
        linksByCitation.get(citationId).push(link);
      }
      if (!authors.length || !citations.length || !links.length) {
        throw new Error(
          'O comentário Catena Patrística está instalado, mas veio sem '
          + 'citações legíveis. Baixe '
          + `${CATENA_MYSWORD_FILE_HINT} de novo para EstudoBiblico/Download `
          + 'e abra o aplicativo para registrar.');
      }
      indexCache = {
        module: mod,
        authors,
        authorsById,
        citations,
        citationsById,
        citationsByFingerprint,
        citationsByAuthor,
        links,
        linksByCitation,
        elapsedMs: Number(raw?.elapsedMs) || 0
      };
      return indexCache;
    })().catch((err) => {
      indexPromise = null;
      throw err;
    });
  }
  return indexPromise;
}

/** Uma citação pelo id reconstruído (texto completo em português). */
export async function getCatenaCitationById(id) {
  const text = String(id || '').trim();
  const match = text.match(
    /^catena-pt:([0-9a-f]{16})(?::(\d+)\.(\d+)\.(\d+)\.(\d+))?$/i);
  if (!match) return null;
  const fingerprint = match[1].toLowerCase();
  let book = Number(match[2]) || 0;
  let chapter = Number(match[3]) || 0;
  let fromVerse = Number(match[4]) || 0;
  let toVerse = Number(match[5]) || 0;
  if (!book || !chapter || !fromVerse) {
    const index = await loadCatenaMySwordIndex();
    const meta = index.citationsByFingerprint.get(fingerprint);
    if (!meta) return null;
    book = meta.book;
    chapter = meta.chapter;
    fromVerse = meta.fromVerse;
    toVerse = meta.toVerse;
  }
  const rows = await queryCatena(
    'SELECT Book, Chapter, FromVerse, ToVerse, Data FROM Commentary '
      + 'WHERE Book = CAST(? AS INTEGER) AND Chapter = CAST(? AS INTEGER) '
      + 'AND FromVerse = CAST(? AS INTEGER) AND ToVerse = CAST(? AS INTEGER) '
      + 'LIMIT 1',
    [book, chapter, fromVerse, toVerse || fromVerse]);
  const found = parseCatenaMySwordRows(rows)
    .find((item) => item.fingerprint === fingerprint);
  return found || null;
}

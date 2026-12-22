/**
 * Profecias Payne a partir do comentário MySword instalado
 * (Profecias_Payne_vX.Y.cmt.mybible, abreviação ProfeciasPayne).
 *
 * Transformação do módulo próprio Profecias_PT_ARC.ebapp
 * (Fabio, 21/12/2026): as aplicações que dependiam do .ebapp —
 * Estúdio Visual → Profecias, Alianças e Promessas, Linha
 * Teológica e a ferramenta da IA — passam a depender do
 * comentário MySword criado, com as 1.817 profecias do catálogo
 * Payne (o .ebapp tinha as 980 desenvolvidas). O HTML de cada
 * porção é rotulado (Referência/Grupo/Payne, Estudo ou
 * Cumprimento, Status/Tema/Profeta/Data, Referências do
 * cumprimento, Arqueologia, Termo-chave, Leituras nas tradições,
 * Estudos, Quatro leituras, Palavras-chave) e é reconstruído
 * aqui nos mesmos campos que as telas já consumiam.
 *
 * Resíduo declarado da transformação: a confiança (0–100) e os
 * campos em inglês (original) das 980 do .ebapp não existem no
 * comentário MySword e não são inventados — confidence volta
 * null e a busca em inglês não casa mais. Nas profecias sem
 * estudo (só referência, grupo e texto ARC, como na fonte),
 * status é derivado do grupo e categoria é o próprio grupo;
 * profeta/data/palavras-chave ficam vazios.
 *
 * Sem o comentário instalado: erro honesto em pt-BR dizendo o
 * arquivo e o caminho que existe (EstudoBiblico/Download, ou
 * Configurações → Fontes → Módulos do Drive), nos dois modos
 * (regra 12). Nada é baixado nem apagado por este serviço.
 */

import { CANON_BOOKS, getBookName } from '../core/canon.js';
import { nativeBridge } from '../bridge/native-bridge.js';

export const PROFECIAS_PAYNE_ABBR = 'ProfeciasPayne';
export const PROFECIAS_PAYNE_FILE_HINT = 'Profecias_Payne_v1.2.cmt.mybible';

export function profeciasPayneMissingMessage() {
  return 'Falta o comentário Profecias Payne neste aparelho. '
    + `Baixe ${PROFECIAS_PAYNE_FILE_HINT} (ou versão mais nova) para a pasta `
    + 'EstudoBiblico/Download e abra o aplicativo para ele registrar; '
    + 'ou procure em Configurações → Fontes → Módulos do Drive → '
    + '"Procurar atualização de módulos". Depois toque em "Tentar de novo".';
}

const ABBR_TO_BOOK_NAME = new Map(
  CANON_BOOKS.filter((b) => b.id <= 66).map((b) => [b.abbr, b.name])
);

function decodeEntities(text) {
  return String(text || '')
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(Number(dec)))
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
      .replace(/<\/p>/gi, '\n')
      .replace(/<[^>]+>/g, '')
  ).replace(/[ \t]+/g, ' ').replace(/\n{2,}/g, '\n').trim();
}

/** "Cl 1:15" → "Colossenses 1:15" (forma que as telas já leem). */
function expandFulfillmentRef(ref) {
  const clean = String(ref || '').trim();
  const match = clean.match(/^(\d?[A-Za-zÀ-ÿ]{1,3})\s+(\d.*)$/);
  if (match && ABBR_TO_BOOK_NAME.has(match[1])) {
    return `${ABBR_TO_BOOK_NAME.get(match[1])} ${match[2]}`;
  }
  return clean;
}

function parseLabeledEntries(html) {
  // Leituras nas tradições / Quatro leituras:
  // <br/><b>Rótulo:</b> texto<br/><b>Rótulo:</b> texto
  const out = {};
  const parts = String(html || '').split(/<br\s*\/?>/i);
  for (const part of parts) {
    const match = part.match(/^\s*<b>([^<]{2,60}?):<\/b>\s*([\s\S]*)$/);
    if (!match) continue;
    const label = stripTags(match[1]);
    const value = stripTags(match[2]);
    if (label && value) out[label] = value;
  }
  return Object.keys(out).length ? out : null;
}

function fieldFromParagraphs(paragraphs, label) {
  const prefix = `<b>${label}:</b>`;
  for (const paragraph of paragraphs) {
    const idx = paragraph.indexOf(prefix);
    if (idx === -1) continue;
    return paragraph.slice(idx + prefix.length);
  }
  return '';
}

function parseProphecyBlock(block, row) {
  const heading = block.match(/\(Payne\s+(\d+)\s*·\s*([^)]+)\)/);
  if (!heading) return null;
  const payneNumber = Number(heading[1]) || 0;
  const group = stripTags(heading[2]);
  const paragraphs = block
    .split(/<\/p>/i)
    .map((p) => p.replace(/^\s*<p>/i, '').trim())
    .filter(Boolean);

  const book = Number(row.book) || 0;
  const chapter = Number(row.chapter) || 0;
  const verse = Number(row.fromVerse) || 0;
  const bookName = book ? getBookName(book) : '';

  // Texto ARC: parágrafo em itálico com “...” (ARC).
  let text = '';
  for (const paragraph of paragraphs) {
    const italic = paragraph.match(/<i>([\s\S]*?)<\/i>/i);
    if (italic) {
      text = stripTags(italic[1]).replace(/^[“"]|[”"]$/g, '').trim();
      break;
    }
  }

  const study = stripTags(fieldFromParagraphs(paragraphs, 'Estudo'));
  const fulfillmentNote = stripTags(fieldFromParagraphs(paragraphs, 'Cumprimento'));

  // Status/Tema/Profeta/Data vêm numa linha só, separados por "·".
  let status = '';
  let category = '';
  let sub = '';
  let prophet = '';
  let dateGiven = '';
  const statusRaw = fieldFromParagraphs(paragraphs, 'Status');
  if (statusRaw) {
    const plain = stripTags(statusRaw);
    const grab = (label) => {
      const match = plain.match(new RegExp(`${label}:\\s*([^·]+)`));
      return match ? match[1].trim() : '';
    };
    status = plain.split('·')[0].trim();
    const theme = grab('Tema');
    const themeParts = theme.split('/').map((p) => p.trim()).filter(Boolean);
    category = themeParts[0] || '';
    sub = themeParts.slice(1).join(' / ');
    prophet = grab('Profeta');
    dateGiven = grab('Data');
  }
  if (!status) {
    status = group === 'Ainda por cumprir' ? 'Futura' : 'Cumprida';
  }
  if (!category) category = group || 'Geral';

  const fulfillmentRaw = stripTags(
    fieldFromParagraphs(paragraphs, 'Referências do cumprimento'));
  const fulfillmentRefs = fulfillmentRaw
    ? fulfillmentRaw.split(';').map(expandFulfillmentRef).filter(Boolean)
    : [];

  const keywordsRaw = stripTags(fieldFromParagraphs(paragraphs, 'Palavras-chave'));
  const keywords = keywordsRaw
    ? keywordsRaw.split(',').map((k) => k.trim()).filter(Boolean)
    : [];

  return {
    id: `${book}-${payneNumber}`,
    payneNumber,
    group,
    book: bookName,
    bookId: book,
    chapter,
    verse,
    ref: bookName && chapter
      ? `${bookName} ${chapter}:${verse || 1}`
      : stripTags(fieldFromParagraphs(paragraphs, 'Referência')).split('·')[0].trim(),
    status,
    category,
    sub,
    prophet,
    dateGiven,
    text,
    desc: study || fulfillmentNote,
    payneRef: bookName ? `Payne: ${bookName} ${payneNumber}` : `Payne ${payneNumber}`,
    confidence: null,
    keywords,
    fulfillmentRefs,
    hebrewKey: stripTags(fieldFromParagraphs(paragraphs, 'Termo-chave')),
    archaeology: stripTags(fieldFromParagraphs(paragraphs, 'Arqueologia')),
    scholarship: stripTags(fieldFromParagraphs(paragraphs, 'Estudos')),
    traditions: parseLabeledEntries(
      fieldFromParagraphs(paragraphs, 'Leituras nas tradições')),
    fourViews: parseLabeledEntries(
      fieldFromParagraphs(paragraphs, 'Quatro leituras'))
  };
}

function rowField(row, name) {
  if (!row || typeof row !== 'object') return '';
  if (row[name] !== undefined) return row[name];
  const key = Object.keys(row).find((k) => k.toLowerCase() === name.toLowerCase());
  return key ? row[key] : '';
}

/**
 * Reconstrói as profecias das linhas do comentário
 * (Book/Chapter/FromVerse/Data). Puro, testável: mesma linha
 * pode trazer várias profecias do mesmo versículo, separadas
 * por <hr/>.
 */
export function parseProfeciasPayneRows(rows) {
  const items = [];
  for (const row of rows || []) {
    const chapter = Number(rowField(row, 'chapter')) || 0;
    if (chapter <= 0) continue; // capítulo 0 = índice do livro
    const data = String(rowField(row, 'data') || '');
    if (!data.includes('(Payne ')) continue;
    const normalized = {
      book: Number(rowField(row, 'book')) || 0,
      chapter,
      fromVerse: Number(rowField(row, 'fromverse')) || 0
    };
    for (const block of data.split(/<hr\s*\/?>/i)) {
      const item = parseProphecyBlock(block, normalized);
      if (item) items.push(item);
    }
  }
  return items;
}

function moduleVersion(fileName) {
  const match = String(fileName || '').match(/_v(\d+)(?:\.(\d+))?/i);
  return match ? [Number(match[1]) || 0, Number(match[2]) || 0] : [0, 0];
}

async function findProfeciasPaynePath() {
  if (!nativeBridge.isNative || !nativeBridge.isNative()) {
    throw new Error(profeciasPayneMissingMessage());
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
  const candidates = modules.filter((m) => {
    const path = String((m && m.path) || '');
    const file = String((m && m.fileName) || path.split('/').pop() || '');
    const abbr = String((m && (m.abbr || m.abbreviation)) || '');
    const title = String((m && m.title) || '');
    return abbr.toLowerCase() === PROFECIAS_PAYNE_ABBR.toLowerCase()
      || /^profecias[_ ]payne.*\.cmt\.mybible$/i.test(file)
      || (/profecias/i.test(title) && /payne/i.test(title));
  }).filter((m) => m && m.path);
  if (!candidates.length) {
    throw new Error(profeciasPayneMissingMessage());
  }
  candidates.sort((a, b) => {
    const va = moduleVersion(a.fileName || a.path);
    const vb = moduleVersion(b.fileName || b.path);
    return (vb[0] - va[0]) || (vb[1] - va[1]);
  });
  return candidates[0].path;
}

let cachedItems = null;
let loadPromise = null;
export function clearProfeciasPayneCache() {
  cachedItems = null;
  loadPromise = null;
}

/**
 * Todas as profecias do comentário instalado, nos campos que
 * as telas já consumiam do .ebapp. Cache em memória; falha não
 * fica em cache (instalar o módulo e tentar de novo funciona).
 */
export function loadProfeciasPayne() {
  if (cachedItems) return Promise.resolve(cachedItems);
  if (loadPromise) return loadPromise;
  loadPromise = (async () => {
    const path = await findProfeciasPaynePath();
    const rows = [];
    const PAGE = 400;
    for (let offset = 0; ; offset += PAGE) {
      const res = await nativeBridge.queryModule(
        path,
        'SELECT Book, Chapter, FromVerse, ToVerse, Data FROM Commentary '
          + `WHERE Chapter > 0 ORDER BY Book, Chapter, FromVerse LIMIT ${PAGE} OFFSET ${offset}`,
        []
      );
      const pageRows = res && Array.isArray(res.rows) ? res.rows : [];
      rows.push(...pageRows);
      if (pageRows.length < PAGE) break;
    }
    const items = parseProfeciasPayneRows(rows);
    if (!items.length) {
      throw new Error(
        'O comentário Profecias Payne está instalado, mas veio sem profecias legíveis. '
        + `Baixe ${PROFECIAS_PAYNE_FILE_HINT} de novo para EstudoBiblico/Download `
        + 'e abra o aplicativo para registrar.');
    }
    cachedItems = items;
    return items;
  })().catch((err) => {
    loadPromise = null;
    throw err;
  });
  return loadPromise;
}

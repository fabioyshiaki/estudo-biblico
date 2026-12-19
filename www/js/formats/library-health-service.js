/**
 * Saúde da Biblioteca e Duplicatas Inteligentes (N30, Fase 2 Lote 14).
 *
 * Varredura 100% SOMENTE LEITURA do catálogo da Biblioteca
 * (queryLibraryBooks em lotes de 500, getLibrarySummary e
 * getPdfGlobalCacheSummary): este motor nunca altera, oculta nem
 * apaga nada. Excluir arquivo é ação separada da tela, com
 * confirmação explícita do Fabio e pela rotina oficial já existente
 * da Biblioteca (openBookActionDialog/deleteBookPermanently).
 *
 * - Duplicatas inteligentes (Modelo): autor + título normalizados
 *   (sem acento, sem pontuação, sem sufixo de edição/formato/cópia).
 * - Com erro (Fato): caminho ausente, tamanho 0 bytes, arquivo
 *   ausente quando o catálogo informa, erro de auditoria quando o
 *   registro o traz.
 * - Sem dados/capa (Fato): sem capa, sem autor ou sem gênero/assunto.
 * - Espaço (Fato): bytes por pasta, por categoria (Pessoal) e por
 *   formato, mais o cache global de PDFs.
 */

export const LIBRARY_HEALTH_BATCH_SIZE = 500;

const FORMAT_WORDS = new Set([
  'pdf', 'epub', 'mobi', 'azw', 'azw3', 'djvu', 'cbz', 'cbr', 'txt',
  'digital', 'ebook', 'e-book', 'scan', 'escaneado', 'ocr'
]);

const EDITION_WORDS = new Set([
  'edicao', 'edition', 'ed', 'revisada', 'revisado', 'ampliada',
  'ampliado', 'atualizada', 'atualizado', 'revista', 'corrigida',
  'corrigido', 'nova', 'novo', 'especial', 'comemorativa', 'definitiva',
  'integral', 'completa', 'completo', 'ilustrada', 'ilustrado'
]);

const COPY_WORDS = new Set([
  'copia', 'copy', 'duplicado', 'duplicada', 'backup'
]);

// Sufixos gerados pelo Organizador: a versão corrigida é o mesmo livro.
const GENERATED_SUFFIXES = [
  'paginas separadas', 'texto vertical corrigido',
  'corrigido e separado', 'corrigido por ia', 'ocr ia', 'ocr local'
];

function stripAccents(text) {
  return String(text || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '');
}

export function normalizeHealthText(text) {
  return stripAccents(text)
    .toLowerCase()
    .replace(/\.(pdf|epub|mobi|azw3?|djvu|cbz|cbr|txt)$/i, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeAuthor(author) {
  const tokens = normalizeHealthText(author)
    .split(' ')
    .filter((token) => token && token.length > 1);
  // "Silva, João" e "João Silva" são o mesmo autor.
  return tokens.sort().join(' ');
}

function normalizeTitle(title, authorNorm) {
  // "(2)" entre parênteses é marca de cópia do sistema de arquivos.
  let text = normalizeHealthText(String(title || '').replace(/\(\d+\)/g, ' '));
  if (!text) return '';
  for (const suffix of GENERATED_SUFFIXES) {
    if (text.endsWith(` ${suffix}`)) text = text.slice(0, -(suffix.length + 1)).trim();
  }
  let tokens = text.split(' ').filter(Boolean);
  // "Autor - Título": tira o prefixo quando ele é o autor catalogado.
  if (authorNorm) {
    const authorTokens = new Set(authorNorm.split(' '));
    let cut = 0;
    while (cut < tokens.length && authorTokens.has(tokens[cut])) cut += 1;
    if (cut > 0 && cut < tokens.length) tokens = tokens.slice(cut);
  }
  tokens = tokens.filter((token, index) => {
    if (FORMAT_WORDS.has(token) || COPY_WORDS.has(token)) return false;
    // Número solto fica: "História da Igreja 1" e "2" são volumes
    // diferentes. Cópia "(2)" entre parênteses já saiu antes.
    // "2a edicao" / "edicao revisada": edição não muda a obra.
    if (EDITION_WORDS.has(token)) return false;
    if (/^\d+(a|o|ª|º)?$/.test(token)
      && EDITION_WORDS.has(tokens[index + 1] || '')) return false;
    return true;
  });
  return tokens.join(' ').trim();
}

/**
 * Chave de duplicata provável (Modelo). Título curto demais sem autor
 * não agrupa: "Bíblia" sozinha juntaria obras diferentes.
 */
export function libraryHealthDuplicateKey(book) {
  const authorNorm = normalizeAuthor(book && book.author);
  const rawTitle = (book && (book.title || book.fileName)) || '';
  const titleNorm = normalizeTitle(rawTitle, authorNorm);
  if (!titleNorm) return '';
  if (!authorNorm && titleNorm.replace(/ /g, '').length < 12) return '';
  return `${authorNorm}|${titleNorm}`;
}

function slimBook(book) {
  return {
    id: Number(book && book.id) || 0,
    title: String((book && book.title) || ''),
    fileName: String((book && book.fileName) || ''),
    author: String((book && book.author) || ''),
    format: String((book && book.format) || ''),
    path: String((book && book.path) || ''),
    fileSize: Math.max(0, Number(book && book.fileSize) || 0),
    coverPath: String((book && book.coverPath) || ''),
    bookGenre: String((book && book.bookGenre) || ''),
    subject: String((book && book.subject) || ''),
    categoryPath: String((book && (book.categoryPath || book.personalPath)) || ''),
    exists: book && (book.exists === false || book.fileExists === false)
      ? false : null,
    auditError: String((book && (book.auditError || book.errorMessage)) || ''),
    ocrStatus: String((book && book.ocrStatus) || '')
  };
}

export function libraryHealthErrorReasons(book) {
  const reasons = [];
  if (!String(book.path || '').trim()) reasons.push('Caminho ausente no catálogo');
  if (book.exists === false) reasons.push('Arquivo não encontrado no tablet');
  if (!(Number(book.fileSize) > 0)) reasons.push('Tamanho 0 bytes no catálogo');
  const audit = String(book.auditError || '').trim();
  if (audit) reasons.push(`Erro na auditoria local: ${audit}`);
  else if (['error', 'failed', 'unreadable', 'erro'].includes(
    String(book.ocrStatus || '').trim().toLowerCase())) {
    reasons.push('Auditoria local marcou este arquivo com erro');
  }
  return reasons;
}

export function libraryHealthMissingFields(book) {
  const missing = [];
  if (!String(book.coverPath || '').trim()) missing.push('sem capa');
  if (!String(book.author || '').trim()) missing.push('sem autor');
  if (!String(book.bookGenre || '').trim()
    && !String(book.subject || '').trim()) missing.push('sem gênero/assunto');
  return missing;
}

function folderOf(path) {
  const clean = String(path || '').trim();
  if (!clean) return '(sem caminho)';
  const cut = clean.lastIndexOf('/');
  return cut > 0 ? clean.slice(0, cut) : clean;
}

function bumpSpace(map, key, bytes) {
  const entry = map.get(key) || { name: key, count: 0, bytes: 0 };
  entry.count += 1;
  entry.bytes += bytes;
  map.set(key, entry);
}

function sortedSpace(map, totalBytes) {
  return [...map.values()]
    .sort((a, b) => b.bytes - a.bytes || b.count - a.count
      || a.name.localeCompare(b.name, 'pt-BR'))
    .map((entry) => ({
      ...entry,
      pct: totalBytes > 0 ? (entry.bytes / totalBytes) * 100 : 0
    }));
}

function yieldToUi() {
  return new Promise((resolve) => {
    if (typeof setTimeout === 'function') setTimeout(resolve, 0);
    else resolve();
  });
}

/**
 * Varredura somente leitura em lotes, com progresso real e cancelar.
 * fetchPage/summary/cache são injetáveis para teste; no app vêm de
 * queryLibraryBooks/getLibrarySummary/getPdfGlobalCacheSummary.
 * Cancelar devolve o parcial marcado (cancelled), nunca finge completo.
 */
export async function scanLibraryHealth({
  fetchPage = null,
  fetchSummary = null,
  fetchCacheSummary = null,
  batchSize = LIBRARY_HEALTH_BATCH_SIZE,
  onProgress = null,
  shouldCancel = null
} = {}) {
  let pageFn = fetchPage;
  let summaryFn = fetchSummary;
  let cacheFn = fetchCacheSummary;
  if (!pageFn || !summaryFn) {
    const service = await import('./library-service.js');
    if (!pageFn) {
      pageFn = ({ limit, offset }) => service.queryLibraryBooks({
        tab: 'all', sortBy: 'title', limit, offset
      });
    }
    if (!summaryFn) summaryFn = () => service.getLibrarySummary();
  }
  if (!cacheFn) {
    cacheFn = async () => {
      try {
        const pdfService = await import('./library-pdf-ocr-service.js');
        return await pdfService.getPdfGlobalCacheSummary();
      } catch (err) {
        return null;
      }
    };
  }

  const safeBatch = Math.max(1, Math.trunc(Number(batchSize) || 500));
  const summary = await Promise.resolve()
    .then(() => summaryFn())
    .catch(() => null);
  const cacheSummary = await Promise.resolve()
    .then(() => cacheFn())
    .catch(() => null);

  const dupMap = new Map();
  const withError = [];
  const missingData = [];
  const byFolder = new Map();
  const byCategory = new Map();
  const byFormat = new Map();
  let scanned = 0;
  let total = Math.max(0, Number(summary && summary.totalBooks) || 0);
  let totalBytes = 0;
  let cancelled = false;
  let offset = 0;

  for (let guard = 0; guard < 100000; guard += 1) {
    if (typeof shouldCancel === 'function' && shouldCancel()) {
      cancelled = true;
      break;
    }
    const page = await pageFn({ limit: safeBatch, offset });
    const items = Array.isArray(page && page.items) ? page.items : [];
    const pageTotal = Math.max(0, Number(page && page.total) || 0);
    if (pageTotal > 0) total = pageTotal;
    if (!items.length) break;

    for (const raw of items) {
      const book = slimBook(raw);
      scanned += 1;
      totalBytes += book.fileSize;
      const key = libraryHealthDuplicateKey(book);
      if (key) {
        const group = dupMap.get(key) || [];
        group.push(book);
        dupMap.set(key, group);
      }
      const reasons = libraryHealthErrorReasons(book);
      if (reasons.length) withError.push({ book, reasons });
      const missing = libraryHealthMissingFields(book);
      if (missing.length) missingData.push({ book, missing });
      bumpSpace(byFolder, folderOf(book.path), book.fileSize);
      bumpSpace(byCategory, book.categoryPath || '(sem Pessoal)', book.fileSize);
      bumpSpace(byFormat, (book.format || '(sem formato)').toUpperCase(), book.fileSize);
    }

    offset += items.length;
    if (typeof onProgress === 'function') {
      onProgress({
        scanned,
        total: total || scanned,
        pct: total > 0 ? Math.min(100, (scanned / total) * 100) : 0,
        batch: guard + 1
      });
    }
    if (total > 0 && scanned >= total) break;
    if (items.length < safeBatch && !(total > scanned)) break;
    await yieldToUi();
  }

  const duplicates = [...dupMap.entries()]
    .filter(([, books]) => books.length >= 2)
    .map(([key, books]) => {
      const sorted = [...books].sort((a, b) => b.fileSize - a.fileSize
        || a.path.localeCompare(b.path, 'pt-BR'));
      const groupBytes = sorted.reduce((sum, book) => sum + book.fileSize, 0);
      return {
        key,
        title: sorted[0].title || sorted[0].fileName || 'Sem título',
        author: sorted.find((book) => book.author)?.author || '',
        books: sorted,
        count: sorted.length,
        totalBytes: groupBytes,
        // Espaço que sobraria mantendo só a maior cópia (estimativa).
        extraBytes: Math.max(0, groupBytes - (sorted[0]?.fileSize || 0))
      };
    })
    .sort((a, b) => b.extraBytes - a.extraBytes || b.count - a.count
      || a.title.localeCompare(b.title, 'pt-BR'));

  const byTitle = (a, b) => String(a.book.title || a.book.fileName)
    .localeCompare(String(b.book.title || b.book.fileName), 'pt-BR');
  withError.sort(byTitle);
  missingData.sort(byTitle);

  return {
    cancelled,
    scanned,
    total: total || scanned,
    totalBytes,
    summary,
    cacheSummary,
    duplicates,
    duplicateBooks: duplicates.reduce((sum, group) => sum + group.count, 0),
    duplicateExtraBytes: duplicates.reduce((sum, group) => sum + group.extraBytes, 0),
    withError,
    missingData,
    space: {
      byFolder: sortedSpace(byFolder, totalBytes),
      byCategory: sortedSpace(byCategory, totalBytes),
      byFormat: sortedSpace(byFormat, totalBytes)
    }
  };
}

export function formatHealthBytes(bytes) {
  const num = Math.max(0, Number(bytes) || 0);
  if (num <= 0) return '0 B';
  if (num < 1024) return `${Math.trunc(num)} B`;
  if (num < 1024 * 1024) return `${(num / 1024).toFixed(1).replace('.', ',')} KB`;
  if (num < 1024 * 1024 * 1024) {
    return `${(num / (1024 * 1024)).toFixed(2).replace('.', ',')} MB`;
  }
  return `${(num / (1024 * 1024 * 1024)).toFixed(2).replace('.', ',')} GB`;
}

/** Autoteste puro do pré-voo: agrupamento e classificação, sem catálogo. */
export function libraryHealthSelfTest() {
  const a = {
    id: 1, title: 'Instituições da Religião Cristã', author: 'João Calvino',
    fileName: 'instituicoes.pdf', path: '/a/instituicoes.pdf',
    fileSize: 1000, coverPath: 'c', bookGenre: 'Teologia'
  };
  const b = {
    id: 2, title: 'Calvino - Instituições da Religião Cristã (2ª edição)',
    author: 'Calvino, João', fileName: 'Calvino - Instituições (2).epub',
    path: '/b/calvino.epub', fileSize: 900, coverPath: '', author2: ''
  };
  if (libraryHealthDuplicateKey(a) !== libraryHealthDuplicateKey(b)) {
    throw new Error('saúde da biblioteca: duplicata inteligente não agrupou');
  }
  if (libraryHealthErrorReasons({ ...a, fileSize: 0 }).length !== 1) {
    throw new Error('saúde da biblioteca: 0 bytes não detectado');
  }
  if (libraryHealthMissingFields(b).length < 2) {
    throw new Error('saúde da biblioteca: pendências não detectadas');
  }
  return true;
}

/**
 * Serviço dedicado de PDF Off-line (Fase 1 + Fase 6 / v6.2):
 * - Extração rápida de texto digital (PdfBox-Android) + OCR local off-line (ML Kit v2 Latin)
 * - Camada de texto com coordenadas normalizadas (0..1) em 2 colunas para seleção e destaque de busca
 * - Indexação off-line em segundo plano (0 tokens, Pausar / Retomar / Parar) no cache SQLite dedicado
 * - Auditoria off-line de OCR, orientação incorreta e páginas duplas (inclusive releitura dos já feitos)
 * - Marcação persistente de status (`markPdfAuditStatus`) para falhas de leitura e originais corrigidos
 * - Três tarefas preliminares, nesta ordem: (1) folha dupla girada na
 *   vertical (girar primeiro), (2) separar páginas duplas confirmadas com o
 *   separador conservador, (3) verificar OCR nativo; sem OCR/texto e dúvidas
 *   vão para a IA gratuita. Página simples vertical nunca é virada/cortada.
 * - Leitura de sumário nativo (Outline) e divisão temporária em cache privada
 */

import { startBackgroundTask } from '../ai/ai-background-controller.js';
import { invalidateLibraryCache } from './library-service.js';

function getPlugin() {
  if (typeof window === 'undefined') return null;
  const cap = window.Capacitor;
  if (!cap || !cap.Plugins || !cap.Plugins.LibraryReader) return null;
  return cap.Plugins.LibraryReader;
}

function requirePlugin() {
  const plugin = getPlugin();
  if (!plugin) {
    throw new Error('O motor local de PDF/OCR está disponível apenas no aplicativo Android instalado.');
  }
  return plugin;
}

export function isPdfOfflineOcrAvailable() {
  const p = getPlugin();
  return Boolean(p && typeof p.extractPdfTextPages === 'function');
}

export function isPdfGeometryAvailable() {
  const p = getPlugin();
  return Boolean(p && typeof p.getPdfPageTextLayout === 'function');
}

// ============================================================================
// PASTA DE DESTINO DOS PDFs CORRIGIDOS (TEXTO VERTICAL / PÁGINAS DUPLAS)
// Padrão histórico: Documents/EstudoBiblico/PDFs_Separados. O usuário pode
// escolher outra pasta no tablet (Organizador -> OCR & PDFs Off-line); a
// escolha fica salva neste aparelho e vale para lote, individual e leitor.
// ============================================================================

export const DEFAULT_PDF_OUTPUT_DIR = '/storage/emulated/0/Documents/EstudoBiblico/PDFs_Separados';
export const DEFAULT_PDF_OUTPUT_DIR_LABEL = 'Documents/EstudoBiblico/PDFs_Separados (padrão)';
const PDF_OUTPUT_DIR_KEY = 'estudo_biblico_pdf_output_dir_v1';

export function normalizePdfOutputDir(raw) {
  const s = String(raw || '').trim().replace(/\\+/g, '/');
  if (!s) return '';
  return s.length > 1 ? s.replace(/\/+$/, '') : s;
}

/** Pasta escolhida pelo usuário ('' = usar o padrão). */
export function getPdfOutputDirPreference() {
  try {
    if (typeof localStorage === 'undefined') return '';
    return normalizePdfOutputDir(localStorage.getItem(PDF_OUTPUT_DIR_KEY) || '');
  } catch (err) {
    return '';
  }
}

/** Salva a pasta escolhida; caminho vazio ou igual ao padrão volta ao padrão. */
export function setPdfOutputDirPreference(dir) {
  const clean = normalizePdfOutputDir(dir);
  try {
    if (typeof localStorage === 'undefined') return clean;
    if (!clean || clean.toLowerCase() === DEFAULT_PDF_OUTPUT_DIR.toLowerCase()) {
      localStorage.removeItem(PDF_OUTPUT_DIR_KEY);
      return '';
    }
    localStorage.setItem(PDF_OUTPUT_DIR_KEY, clean);
  } catch (err) {
    // Sem persistência disponível: vale só nesta sessão via retorno.
  }
  return clean;
}

export function resetPdfOutputDirPreference() {
  return setPdfOutputDirPreference('');
}

/** Destino efetivo: escolha do usuário ou o padrão histórico. */
export function getEffectivePdfOutputDir() {
  return getPdfOutputDirPreference() || DEFAULT_PDF_OUTPUT_DIR;
}

export function isDefaultPdfOutputDir(dir) {
  const clean = normalizePdfOutputDir(dir);
  return !clean || clean.toLowerCase() === DEFAULT_PDF_OUTPUT_DIR.toLowerCase();
}

// ============================================================================
// FASE 1: OUTLINE, EXTRAÇÃO DE TEXTO E DIVISÃO TEMPORÁRIA
// ============================================================================

export async function extractPdfOutline(path) {
  const plugin = requirePlugin();
  return plugin.extractPdfOutline({
    path: String(path || '')
  });
}

export async function extractPdfTextPages(path, {
  startPage = 1,
  endPage = 20,
  useOcrFallback = true,
  ocrMaxWidth = 1280
} = {}) {
  const plugin = requirePlugin();
  return plugin.extractPdfTextPages({
    path: String(path || ''),
    startPage: Math.max(1, Math.trunc(Number(startPage) || 1)),
    endPage: Math.max(1, Math.trunc(Number(endPage) || 20)),
    useOcrFallback: useOcrFallback !== false,
    ocrMaxWidth: Math.max(800, Math.min(1800, Math.trunc(Number(ocrMaxWidth) || 1280)))
  });
}

export async function analyzePdfForChunking(path, {
  targetChunkTokens = 45000,
  maxPartBytes = 15_000_000
} = {}) {
  const plugin = requirePlugin();
  return plugin.analyzePdfForChunking({
    path: String(path || ''),
    targetChunkTokens: Math.max(8000, Math.min(120000, Math.trunc(Number(targetChunkTokens) || 45000))),
    maxPartBytes: Math.max(2_000_000, Math.min(45_000_000, Math.trunc(Number(maxPartBytes) || 15_000_000)))
  });
}

export async function splitPdfToTempParts(path, {
  pagesPerPart = 40,
  maxPartBytes = 15_000_000,
  startPage = 1,
  endPage = 0
} = {}) {
  const plugin = requirePlugin();
  return plugin.splitPdfToTempParts({
    path: String(path || ''),
    pagesPerPart: Math.max(2, Math.min(120, Math.trunc(Number(pagesPerPart) || 40))),
    maxPartBytes: Math.max(2_000_000, Math.min(45_000_000, Math.trunc(Number(maxPartBytes) || 15_000_000))),
    startPage: Math.max(1, Math.trunc(Number(startPage) || 1)),
    endPage: Math.max(0, Math.trunc(Number(endPage) || 0))
  });
}

export async function cleanupTempPdfChunks(sessionId = '') {
  const plugin = getPlugin();
  if (!plugin || typeof plugin.cleanupTempPdfChunks !== 'function') {
    return { ok: true, deletedFiles: 0 };
  }
  return plugin.cleanupTempPdfChunks({
    sessionId: String(sessionId || '')
  });
}

/**
 * Divide um PDF grande em partes temporárias na pasta de cache privada,
 * executa `onPartsReady(splitInfo)` e garante a remoção das partes ao terminar ou em erro.
 */
export async function withTempPdfParts(path, options = {}, onPartsReady = null) {
  if (typeof onPartsReady !== 'function') {
    throw new Error('Informe a função de processamento das partes temporárias.');
  }

  const splitRes = await splitPdfToTempParts(path, options);
  const sessionId = (splitRes && splitRes.sessionId) || '';

  try {
    return await onPartsReady(splitRes);
  } finally {
    if (sessionId) {
      await cleanupTempPdfChunks(sessionId).catch(() => {});
    }
  }
}

/**
 * Extrai texto (digital + OCR local off-line) de um intervalo ou do livro inteiro em blocos,
 * respeitando Pausar / Retomar / Parar no controlador global da barra superior.
 */
export async function extractPdfRangeWithControls(path, {
  startPage = 1,
  endPage = 0,
  pagesPerStep = 8,
  useOcrFallback = true,
  ocrMaxWidth = 1280,
  taskTitle = 'Leitura e OCR off-line do PDF',
  externalBgTask = null,
  onStep = null
} = {}) {
  const analysis = await analyzePdfForChunking(path);
  const totalBookPages = Math.max(1, Number(analysis && analysis.pageCount) || 1);
  const safeStart = Math.max(1, Math.min(totalBookPages, Math.trunc(Number(startPage) || 1)));
  const safeEnd = endPage > 0
    ? Math.max(safeStart, Math.min(totalBookPages, Math.trunc(Number(endPage))))
    : totalBookPages;

  const defaultStep = analysis && analysis.likelyScanned ? 4 : 12;
  const step = Math.max(1, Math.min(30, Math.trunc(Number(pagesPerStep) || defaultStep)));
  const totalToRead = safeEnd - safeStart + 1;

  const ownsBgTask = !externalBgTask;
  const bgTask = externalBgTask || startBackgroundTask({
    title: taskTitle,
    kind: 'pdf_ocr',
    instance: 'free',
    total: totalToRead,
    detail: analysis && analysis.likelyScanned
      ? 'PDF escaneado detectado — usando OCR local off-line (0 tokens).'
      : 'Extraindo texto digital localmente (0 tokens).',
    canPause: true
  });

  const allPages = [];
  const textBlocks = [];
  let digitalPages = 0;
  let ocrPages = 0;
  let emptyPages = 0;
  let totalChars = 0;

  try {
    for (let s = safeStart; s <= safeEnd; s += step) {
      await bgTask.waitIfPaused();
      if (bgTask.isStopped()) {
        const abortErr = new Error('Extração interrompida pelo usuário.');
        abortErr.code = 'ABORTED';
        throw abortErr;
      }

      const e = Math.min(safeEnd, s + step - 1);
      const res = await extractPdfTextPages(path, {
        startPage: s,
        endPage: e,
        useOcrFallback,
        ocrMaxWidth
      });

      const pages = Array.isArray(res && res.pages) ? res.pages : [];
      for (const p of pages) {
        allPages.push(p);
      }

      if (res && res.text) {
        textBlocks.push(res.text);
      }

      digitalPages += Number(res && res.digitalPages) || 0;
      ocrPages += Number(res && res.ocrPages) || 0;
      emptyPages += Number(res && res.emptyPages) || 0;
      totalChars += Number(res && res.totalChars) || 0;

      const donePages = Math.min(totalToRead, e - safeStart + 1);
      if (ownsBgTask) {
        bgTask.update({
          done: donePages,
          total: totalToRead,
          currentItem: `Páginas ${s}–${e} de ${safeEnd}`,
          detail: `Digital: ${digitalPages} • OCR off-line: ${ocrPages}`
        });
      }

      if (typeof onStep === 'function') {
        onStep({
          startPage: s,
          endPage: e,
          donePages,
          totalToRead,
          digitalPages,
          ocrPages,
          emptyPages,
          totalChars
        });
      }
    }

    const result = {
      ok: true,
      path: String(path || ''),
      pageCount: totalBookPages,
      startPage: safeStart,
      endPage: safeEnd,
      likelyScanned: Boolean(analysis && analysis.likelyScanned),
      digitalPages,
      ocrPages,
      emptyPages,
      totalChars,
      estimatedTokens: Math.max(1, Math.round(totalChars / 3.8)),
      text: textBlocks.join('\n\n'),
      pages: allPages
    };

    if (ownsBgTask) {
      bgTask.finish(`Leitura local concluída (${totalToRead} págs.: ${digitalPages} digitais, ${ocrPages} OCR off-line).`);
    }
    return result;
  } catch (err) {
    if (ownsBgTask && (!err || err.code !== 'ABORTED')) {
      bgTask.fail((err && err.message) || 'Falha na extração/OCR off-line do PDF.');
    }
    throw err;
  }
}

// ============================================================================
// FASE 6 (v6.2): CAMADA SELECIONÁVEL, PESQUISA PDF, ORIENTAÇÃO, AUDITORIA E SPREADS
// ============================================================================

export async function getPdfPageTextLayout(path, pageNumber, {
  useOcrFallback = true,
  ocrMaxWidth = 1360,
  forceRefresh = false
} = {}) {
  const plugin = requirePlugin();
  return plugin.getPdfPageTextLayout({
    path: String(path || ''),
    pageNumber: Math.max(1, Math.trunc(Number(pageNumber) || 1)),
    useOcrFallback: useOcrFallback !== false,
    ocrMaxWidth: Math.max(900, Math.min(1800, Math.trunc(Number(ocrMaxWidth) || 1360))),
    forceRefresh: Boolean(forceRefresh)
  });
}

export async function indexPdfPagesRange(path, {
  startPage = 1,
  endPage = 10,
  useOcrFallback = true,
  ocrMaxWidth = 1360
} = {}) {
  const plugin = requirePlugin();
  return plugin.indexPdfPagesRange({
    path: String(path || ''),
    startPage: Math.max(1, Math.trunc(Number(startPage) || 1)),
    endPage: Math.max(1, Math.trunc(Number(endPage) || 10)),
    useOcrFallback: useOcrFallback !== false,
    ocrMaxWidth: Math.max(900, Math.min(1800, Math.trunc(Number(ocrMaxWidth) || 1360)))
  });
}

export async function searchPdfText(path, query, { maxResults = 60 } = {}) {
  const plugin = requirePlugin();
  return plugin.searchPdfText({
    path: String(path || ''),
    query: String(query || ''),
    maxResults: Math.max(5, Math.min(120, Math.trunc(Number(maxResults) || 60)))
  });
}

export async function getPdfTextCacheStats(path) {
  const plugin = requirePlugin();
  return plugin.getPdfTextCacheStats({
    path: String(path || '')
  });
}

export async function getPdfGlobalCacheSummary() {
  const plugin = getPlugin();
  if (!plugin || typeof plugin.getPdfGlobalCacheSummary !== 'function') {
    return { ok: false, cachedPages: 0, cachedBooks: 0, auditedBooks: 0, sizeBytes: 0 };
  }
  return plugin.getPdfGlobalCacheSummary();
}

export async function clearPdfTextCache(path = '') {
  const plugin = requirePlugin();
  return plugin.clearPdfTextCache({
    path: String(path || '')
  });
}

export async function auditPdfOffline(path, { forceRefresh = false } = {}) {
  const plugin = requirePlugin();
  return plugin.auditPdfOffline({
    path: String(path || ''),
    forceRefresh: Boolean(forceRefresh)
  });
}

export async function markPdfAuditStatus(path, {
  ocrStatus = 'needs_ai',
  note = '',
  clearSpread = false,
  clearRotation = false
} = {}) {
  const plugin = getPlugin();
  if (!plugin || typeof plugin.markPdfAuditStatus !== 'function') {
    return { ok: false, path: String(path || ''), ocrStatus: String(ocrStatus || 'needs_ai'), note: String(note || '') };
  }
  return plugin.markPdfAuditStatus({
    path: String(path || ''),
    ocrStatus: String(ocrStatus || ''),
    note: String(note || ''),
    clearSpread: Boolean(clearSpread),
    clearRotation: Boolean(clearRotation)
  });
}

export async function listPdfAuditStatuses(status = 'all') {
  const plugin = getPlugin();
  if (!plugin || typeof plugin.listPdfAuditStatuses !== 'function') {
    return {
      ok: false,
      counts: {
        total: 0,
        digital: 0,
        ocr_cached: 0,
        needs_ocr: 0,
        needs_ai: 0,
        has_spread: 0,
        needs_rotation: 0,
        pending_rotation_check: 0
      },
      items: []
    };
  }
  return plugin.listPdfAuditStatuses({ status: String(status || 'all') });
}

export async function getPdfFailedPages(path) {
  const plugin = requirePlugin();
  return plugin.getPdfFailedPages({
    path: String(path || '')
  });
}

export async function saveAiOcrPageText(path, pageNumber, text, { boxesJson = '[]' } = {}) {
  const plugin = requirePlugin();
  return plugin.saveAiOcrPageText({
    path: String(path || ''),
    pageNumber: Math.max(1, Math.trunc(Number(pageNumber) || 1)),
    text: String(text || ''),
    boxesJson: String(boxesJson || '[]')
  });
}

export const SINGLE_VERTICAL_NOT_ROTATED_MSG =
  'Página simples com texto na vertical não é virada automaticamente. ' +
  'A etapa de texto na vertical trata somente folha dupla girada: girar primeiro e separar depois.';

/**
 * Separador conservador de páginas duplas confirmadas (etapas 1 e 2).
 * Folha dupla girada é girada primeiro e separada depois; folha duvidosa
 * fica inteira e é reportada. Página simples vertical nunca é cortada.
 * Salva na pasta de destino escolhida, registra na Biblioteca herdando a
 * classificação Pessoal e oculta o original somente sem folhas duvidosas.
 */
export async function splitDoublePagesToNewPdf(path, {
  rightToLeft = false,
  outputDir = '',
  categoryPath = ''
} = {}) {
  const plugin = requirePlugin();
  if (typeof plugin.splitDoublePagesToNewPdf !== 'function') {
    throw new Error('Separador de páginas duplas disponível apenas no APK Android atualizado.');
  }
  const res = await plugin.splitDoublePagesToNewPdf({
    path: String(path || ''),
    rightToLeft: Boolean(rightToLeft),
    outputDir: normalizePdfOutputDir(outputDir) || getEffectivePdfOutputDir(),
    categoryPath: String(categoryPath || '')
  });
  if (res && res.created) {
    invalidateLibraryCache({ keepCovers: true });
  }
  return res;
}

export async function fixPdfOrientationAndSpreads(path, options = {}) {
  if (options && options.splitDoublePages === false) {
    throw new Error(SINGLE_VERTICAL_NOT_ROTATED_MSG);
  }
  return splitDoublePagesToNewPdf(path, options);
}

/** Páginas já transcritas pela IA (cache local), para retomar livros longos. */
export async function getAiTranscribedPages(path) {
  const plugin = getPlugin();
  if (!plugin || typeof plugin.getAiTranscribedPages !== 'function') {
    return { ok: false, pageNumbers: [] };
  }
  return plugin.getAiTranscribedPages({ path: String(path || '') });
}

/**
 * Monta o PDF corrigido (refluído, só com o texto transcrito pela IA gratuita
 * e salvo no cache local) na pasta de destino escolhida, somente quando TODAS
 * as páginas do livro já foram transcritas pela IA. Registra na Biblioteca
 * herdando a classificação Pessoal e o vínculo com o original (para ocultar
 * o original nas listas, sem apagar nem alterar o arquivo dele).
 * Retorna { created:false, transcribedPages, totalPages } se ainda incompleto.
 */
export async function createAiCorrectedPdf(sourcePath, {
  title = '',
  totalPages = 0,
  outputDir = '',
  categoryPath = ''
} = {}) {
  const plugin = requirePlugin();
  if (typeof plugin.createAiCorrectedPdf !== 'function') {
    throw new Error('Geração do PDF corrigido por IA disponível apenas no APK Android atualizado.');
  }
  const res = await plugin.createAiCorrectedPdf({
    sourcePath: String(sourcePath || ''),
    title: String(title || ''),
    totalPages: Math.max(0, Math.trunc(Number(totalPages) || 0)),
    outputDir: normalizePdfOutputDir(outputDir) || getEffectivePdfOutputDir(),
    categoryPath: String(categoryPath || '')
  });
  if (res && res.created) {
    invalidateLibraryCache({ keepCovers: true });
  }
  return res;
}

/**
 * Plano do reset: lista, sem apagar nada, os PDFs gerados pelo app na pasta
 * de destino atual e na padrão (sufixos de páginas separadas/vertical/IA) e
 * os arquivos preservados por dúvida. Usado na confirmação com a contagem.
 */
export async function planResetCorrectedPdfs() {
  const plugin = requirePlugin();
  if (typeof plugin.planResetCorrectedPdfs !== 'function') {
    throw new Error('Reset das correções disponível apenas no APK Android atualizado.');
  }
  return plugin.planResetCorrectedPdfs({
    outputDirs: [getEffectivePdfOutputDir(), DEFAULT_PDF_OUTPUT_DIR]
  });
}

/**
 * Executa o reset confirmado: apaga SOMENTE os PDFs gerados pelo app nas
 * pastas de destino (atual e padrão), remove os registros deles da
 * Biblioteca e limpa o estado de auditoria/correção. Originais nunca são
 * apagados nem alterados; em caso de dúvida, o arquivo é preservado.
 */
export async function resetCorrectedPdfs() {
  const plugin = requirePlugin();
  if (typeof plugin.resetCorrectedPdfs !== 'function') {
    throw new Error('Reset das correções disponível apenas no APK Android atualizado.');
  }
  const res = await plugin.resetCorrectedPdfs({
    outputDirs: [getEffectivePdfOutputDir(), DEFAULT_PDF_OUTPUT_DIR]
  });
  invalidateLibraryCache({ keepCovers: true });
  return res;
}

/**
 * Indexa todas as páginas de um PDF no cache SQLite local (texto digital + OCR local off-line)
 * com 0 tokens de IA e suporte completo a Pausar / Retomar / Parar no topo e na notificação Android.
 * Pula automaticamente páginas que já estão no cache e encaminha para `needs_ai` se >= 1 página falhar.
 */
export async function indexPdfBookForSearchWithControls(path, {
  bookTitle = 'PDF',
  totalPages = 0,
  useOcrFallback = true,
  ocrMaxWidth = 1360,
  pagesPerStep = 0,
  externalBgTask = null,
  onStep = null
} = {}) {
  let pageCount = Math.max(0, Math.trunc(Number(totalPages) || 0));
  let isScanned = false;

  try {
    const audit = await auditPdfOffline(path, { forceRefresh: false });
    if (audit && Number(audit.pageCount) > 0) {
      pageCount = Number(audit.pageCount);
    }
    if (audit && audit.ocrStatus && audit.ocrStatus !== 'digital') {
      isScanned = true;
    }
  } catch (err) {
    // tenta fallback via analyzePdfForChunking
  }

  if (pageCount <= 0) {
    const analysis = await analyzePdfForChunking(path);
    pageCount = Math.max(1, Number(analysis && analysis.pageCount) || 1);
    isScanned = Boolean(analysis && analysis.likelyScanned);
  }

  const defaultStep = isScanned ? 4 : 18;
  const step = Math.max(1, Math.min(30, Math.trunc(Number(pagesPerStep) || defaultStep)));
  const ownsBgTask = !externalBgTask;

  const bgTask = externalBgTask || startBackgroundTask({
    title: `OCR & Índice Off-line: ${bookTitle}`,
    kind: 'pdf_ocr_index',
    instance: 'free',
    total: pageCount,
    detail: isScanned
      ? 'Aplicando OCR local off-line (0 tokens IA) para liberar busca e seleção...'
      : 'Indexando texto digital localmente (0 tokens IA)...',
    canPause: true
  });

  let digitalPages = 0;
  let ocrPages = 0;
  let failedPages = 0;
  let emptyPages = 0;
  let skippedCached = 0;
  let lastStatus = 'unknown';
  let lastNote = '';

  try {
    for (let s = 1; s <= pageCount; s += step) {
      await bgTask.waitIfPaused();
      if (bgTask.isStopped()) {
        const ab = new Error('Indexação off-line interrompida pelo usuário.');
        ab.code = 'ABORTED';
        throw ab;
      }

      const e = Math.min(pageCount, s + step - 1);
      const res = await indexPdfPagesRange(path, {
        startPage: s,
        endPage: e,
        useOcrFallback,
        ocrMaxWidth
      });

      digitalPages = (res && res.totalDigitalPages !== undefined)
        ? (Number(res.totalDigitalPages) || 0)
        : (digitalPages + (Number(res && res.digitalPages) || 0));
      ocrPages = (res && res.totalOcrPages !== undefined)
        ? (Number(res.totalOcrPages) || 0)
        : (ocrPages + (Number(res && res.ocrPages) || 0));
      failedPages = (res && res.totalFailedPages !== undefined)
        ? (Number(res.totalFailedPages) || 0)
        : (failedPages + (Number(res && res.failedPages) || 0));
      emptyPages += Number(res && res.emptyPages) || 0;
      skippedCached += Number(res && res.skippedCached) || 0;
      if (res && res.ocrStatus) lastStatus = String(res.ocrStatus);
      if (res && res.note) lastNote = String(res.note);

      if (ownsBgTask) {
        bgTask.update({
          done: e,
          total: pageCount,
          currentItem: `Páginas ${s}–${e} de ${pageCount}`,
          detail: `Digital: ${digitalPages} • OCR: ${ocrPages}${failedPages ? ` • Falhas (IA): ${failedPages}` : ''}`
        });
      }

      if (typeof onStep === 'function') {
        onStep({
          startPage: s,
          endPage: e,
          donePages: e,
          pageCount,
          digitalPages,
          ocrPages,
          failedPages,
          emptyPages,
          skippedCached,
          ocrStatus: lastStatus,
          note: lastNote
        });
      }
    }

    if (failedPages > 0) {
      lastStatus = 'needs_ai';
    }

    const summary = failedPages > 0
      ? `Encaminhado para IA: ${failedPages} pág. sem leitura off-line (${digitalPages} dig., ${ocrPages} OCR).`
      : `PDF indexado off-line com sucesso (${digitalPages} digitais, ${ocrPages} OCR • 0 tokens IA).`;

    if (ownsBgTask) bgTask.finish(summary);

    return {
      ok: true,
      path: String(path || ''),
      pageCount,
      digitalPages,
      ocrPages,
      failedPages,
      emptyPages,
      skippedCached,
      ocrStatus: lastStatus,
      note: lastNote || summary,
      summary
    };
  } catch (err) {
    if (ownsBgTask && (!err || err.code !== 'ABORTED')) {
      bgTask.fail((err && err.message) || 'Falha na indexação off-line do PDF.');
    }
    throw err;
  }
}

// FIM library-pdf-ocr-service.js

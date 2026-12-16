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
 *   vão para a correção 100% LOCAL (OCR off-line com camada de texto
 *   invisível sobre a imagem original). Esse é o padrão e nada dele é
 *   enviado para IA. Exceção opcional (AGENTS.md §4.7): o botão
 *   "OCR por IA (gratuito, opcional)", só com consentimento explícito e
 *   créditos gratuitos, manda a imagem de páginas candidatas ao Gemini
 *   Free para análise; quem aplica é este serviço/nativo, localmente,
 *   como camada invisível (applyAiOcrTextLayer), sem mudar o layout.
 *   Página simples vertical nunca é virada/cortada.
 * - Validação de saída: gerar PDF não basta. Separador/correção local/
 *   manual devolvem veredito completo × parcial (complete/partial,
 *   remainingSpreadSheets, textLayerPages, sheetReport resumido) e
 *   relato pt-BR com contagens; etapa 3 é obrigatória quando falta texto
 *   nativo e saída sem camada de texto esperada é parcial, nunca pronta.
 * - Contrato das ferramentas manuais: applyManualSpreadFix e
 *   applyManualOcrRegions (ver documentação de cada função).
 * - Leitura de sumário nativo (Outline) e divisão temporária em cache privada
 */

import { startBackgroundTask } from '../ai/ai-background-controller.js';
import { invalidateLibraryCache } from './library-service.js';
import { sanitizeUserMessage } from '../core/user-facing-error.js';
import {
  summarizePdfCorrectionResult,
  isCorrectedPdfBook,
  normalizeCorrectionAttempts,
  normalizePreviousDeletion,
  normalizeKeptPreviousBetter,
  groupNativeReasons,
  formatGroupedReasons,
  formatAttemptsSummary,
  formatPreviousDeletionSummary,
  KEPT_PREVIOUS_BETTER_MSG
} from '../ai/library-pdf-layout-classification.js';

// Reexportado: motor/tela já importam daqui; a definição é única na
// classificação (vínculo ou qualquer sufixo gerado, inclusive OCR Local).
export { isCorrectedPdfBook };

// Mensagem/nota vinda do nativo só sai deste serviço saneada: pt-BR passa
// intacta; exceção crua vira explicação em pt-BR (detalhe só no console).
// Nota/mensagem vazia continua vazia — quem chama tem o texto padrão.
function cleanNativeNote(note, fallback) {
  return sanitizeUserMessage(note, { fallback, emptyFallback: '' });
}

function cleanNativeMessage(res, fallback) {
  if (!res || typeof res !== 'object' || !('message' in res)) return res;
  return { ...res, message: cleanNativeNote(res.message, fallback) };
}

// Relato folha a folha do nativo só sai daqui saneado: motivo em pt-BR
// passa intacto, exceção crua vira explicação em pt-BR com a folha.
function cleanSheetReport(raw) {
  if (!Array.isArray(raw)) return raw;
  return raw.map((item) => {
    if (!item || typeof item !== 'object') {
      return typeof item === 'string'
        ? cleanNativeNote(item,
          'folha mantida inteira por dúvida; use a correção local ou a edição manual')
        : item;
    }
    const clean = { ...item };
    for (const key of ['reason', 'message', 'note', 'detail']) {
      if (key in clean) {
        clean[key] = cleanNativeNote(clean[key],
          'folha mantida inteira por dúvida; use a correção local ou a edição manual');
      }
    }
    return clean;
  });
}

// Lista pt-BR do nativo (tentativas, falhas de exclusão, relato do
// revisor): cada item saneado, sem exceção crua chegar à tela.
function cleanNativeTextList(raw, fallback) {
  if (!Array.isArray(raw)) return raw;
  return raw.map((item) => {
    if (typeof item === 'string') return cleanNativeNote(item, fallback);
    if (item && typeof item === 'object') {
      const clean = { ...item };
      for (const key of ['message', 'detail', 'reason', 'note', 'text', 'result']) {
        if (key in clean) clean[key] = cleanNativeNote(clean[key], fallback);
      }
      return clean;
    }
    return item;
  });
}

/**
 * Anexa ao retorno nativo o veredito completo × parcial e o relato pt-BR
 * com contagens (folhas separadas/restantes com motivo, páginas com
 * texto). A mensagem exibida é sempre o relato validado — mensagem do
 * nativo dizendo "sucesso" não apresenta parcial como completo; ela fica
 * em `nativeMessage` só para log. `ok` só é verdadeiro se completo
 * (manual preserva o `ok` nativo para o editor não descartar o PDF
 * parcial já salvo, mas a mensagem diz parcial com todas as letras).
 */
function withCorrectionVerdict(res, context, { keepNativeOk = false } = {}) {
  if (!res || typeof res !== 'object') return res;
  const cleanRes = {
    ...res,
    sheetReport: cleanSheetReport(res.sheetReport),
    sheetReportDetail: cleanSheetReport(res.sheetReportDetail),
    ocrFailureReport: cleanSheetReport(res.ocrFailureReport),
    ocrFailureReportDetail: cleanSheetReport(res.ocrFailureReportDetail),
    incompleteReasons: cleanNativeTextList(res.incompleteReasons,
      'correção parcial: confira as folhas pendentes'),
    attemptsReport: cleanNativeTextList(res.attemptsReport,
      'tentativa registrada sem detalhe legível'),
    previousDeletionFailures: cleanNativeTextList(
      res.previousDeletionFailures,
      'não foi possível excluir a versão anterior; ela continua no aparelho')
  };
  const summary = summarizePdfCorrectionResult(cleanRes, context);
  const nativeMessage = cleanNativeNote(res.message, '');
  return {
    ...cleanRes,
    ok: keepNativeOk
      ? Boolean(res.ok || summary.keptPreviousBetter)
      : summary.complete,
    created: summary.created,
    keptPreviousBetter: summary.keptPreviousBetter,
    complete: summary.complete,
    partial: summary.partial,
    remainingSpreadSheets: summary.remainingSpreadSheets,
    remainingRotatedSheets: summary.remainingRotatedSheets,
    remainingLandscapePages: summary.remainingLandscapePages,
    pagesWithoutText: summary.pagesWithoutText,
    incompleteReasons: summary.incompleteReasons,
    uncertainSpreadPages: summary.uncertainSpreadPages,
    separatedSheets: summary.separatedSheets,
    textLayerPages: summary.textLayerPages,
    pagesOcred: summary.pagesOcred,
    failedPages: summary.failedPages,
    needsStage3: summary.needsStage3,
    missingTextLayer: summary.missingTextLayer,
    manualEligible: summary.manualEligible,
    sheetReport: summary.sheetReport,
    groupedReasons: summary.groupedReasons,
    sheetReportSummary: summary.sheetReportSummary,
    attemptsUsed: summary.attemptsUsed,
    attemptsReport: summary.attemptsReport,
    attemptsSummary: summary.attemptsSummary,
    replacedPreviousCount: summary.replacedPreviousCount,
    previousDeletionFailures: summary.previousDeletionFailures,
    previousDeletionSummary: summary.previousDeletionSummary,
    outputPath: summary.outputPath || String(res.outputPath || ''),
    correctionSummary: summary,
    nativeMessage,
    message: summary.report,
    shortMessage: summary.shortReport,
    noteMessage: summary.noteReport,
    logHeadline: summary.logHeadline
  };
}

// Contexto do que era esperado (etapas 1-3) a partir do livro/opções:
// é o que permite barrar saída sem OCR ou com folha dupla restante.
function correctionContext(bookOrOptions, options, operation) {
  const book = bookOrOptions && typeof bookOrOptions === 'object'
    ? bookOrOptions : {};
  const opts = options && typeof options === 'object' ? options : {};
  const ocrStatus = String(opts.ocrStatus || book.ocrStatus || '');
  const needsOcr = opts.needsOcr !== undefined
    ? Boolean(opts.needsOcr)
    : Boolean(book.needsLocalText || book.stage3NativeOcr ||
      ocrStatus === 'needs_ocr' || ocrStatus === 'needs_local' ||
      ocrStatus === 'needs_ai' || Number(book.failedPages) > 0 ||
      book.missingTextLayer);
  return {
    operation,
    needsOcr,
    ocrStatus,
    expectedSpreadSheets: Math.max(0, Math.trunc(Number(
      opts.expectedSpreadSheets ?? book.spreadPagesCount ??
      book.remainingSpreadSheets) || 0)),
    expectedRotatedSheets: Math.max(0, Math.trunc(Number(
      opts.expectedRotatedSheets ?? book.rotatedSpreadPagesCount ??
      book.remainingRotatedSheets) || 0))
  };
}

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
      bgTask.fail(sanitizeUserMessage(err, {
        fallback: 'Falha na extração/OCR off-line do PDF. Tente de novo; se repetir, verifique se o PDF abre no leitor.'
      }));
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

/**
 * Renderiza uma página como imagem (dataUrl) para análise visual.
 * Usado pelo OCR por IA opcional: a imagem só sai do aparelho depois do
 * consentimento explícito na tela e somente para a instância gratuita
 * (trava em library-pdf-ai-ocr.js); aqui é só o render local.
 */
export async function renderPdfPageForAiOcr(path, pageIndex, {
  maxWidth = 1450,
  quality = 86
} = {}) {
  const plugin = requirePlugin();
  if (typeof plugin.renderPdfPage !== 'function') {
    throw new Error('Renderização de página disponível apenas no APK Android atualizado.');
  }
  const res = await plugin.renderPdfPage({
    path: String(path || ''),
    pageIndex: Math.max(0, Math.trunc(Number(pageIndex) || 0)),
    maxWidth: Math.max(800, Math.min(1800, Math.trunc(Number(maxWidth) || 1450))),
    quality: Math.max(50, Math.min(95, Math.trunc(Number(quality) || 86))),
    preferFile: false
  });
  return String((res && res.dataUrl) || '');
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
  const res = await plugin.auditPdfOffline({
    path: String(path || ''),
    forceRefresh: Boolean(forceRefresh)
  });
  if (res && typeof res === 'object' && 'note' in res) {
    return {
      ...res,
      note: cleanNativeNote(res.note,
        'A verificação off-line falhou neste livro. Ele foi encaminhado para a correção local; se repetir, use Editar manualmente.')
    };
  }
  return res;
}

export async function markPdfAuditStatus(path, {
  ocrStatus = 'needs_local',
  note = '',
  clearSpread = false,
  clearRotation = false
} = {}) {
  const plugin = getPlugin();
  const cleanNote = cleanNativeNote(note,
    'A verificação off-line falhou neste livro. Ele foi encaminhado para a correção local; se repetir, use Editar manualmente.');
  if (!plugin || typeof plugin.markPdfAuditStatus !== 'function') {
    return { ok: false, path: String(path || ''), ocrStatus: String(ocrStatus || 'needs_local'), note: cleanNote };
  }
  const res = await plugin.markPdfAuditStatus({
    path: String(path || ''),
    ocrStatus: String(ocrStatus || ''),
    note: cleanNote,
    clearSpread: Boolean(clearSpread),
    clearRotation: Boolean(clearRotation)
  });
  if (res && typeof res === 'object' && 'note' in res) {
    return { ...res, note: cleanNativeNote(res.note, cleanNote) };
  }
  return res;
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
        needs_local: 0,
        manual_eligible: 0,
        has_spread: 0,
        needs_rotation: 0,
        pending_rotation_check: 0
      },
      items: []
    };
  }
  const res = await plugin.listPdfAuditStatuses({ status: String(status || 'all') });
  if (res && Array.isArray(res.items)) {
    return {
      ...res,
      items: res.items.map((item) => (item && 'note' in item)
        ? {
            ...item,
            note: cleanNativeNote(item.note,
              'A última tentativa neste livro falhou. Tente de novo; se repetir, use Editar manualmente.')
          }
        : item)
    };
  }
  return res;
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
 * options aceita needsOcr/ocrStatus/expectedSpreadSheets/
 * expectedRotatedSheets (auditoria do livro): sem texto nativo, o
 * resultado é parcial até a etapa 3, relatado com contagens.
 */
export async function splitDoublePagesToNewPdf(path, options = {}) {
  const {
    rightToLeft = false,
    outputDir = '',
    categoryPath = ''
  } = options || {};
  const plugin = requirePlugin();
  if (typeof plugin.splitDoublePagesToNewPdf !== 'function') {
    throw new Error('Separador de páginas duplas disponível apenas no APK Android atualizado.');
  }
  // Etapa 3 obrigatória quando falta texto: as flags vão ao nativo (para
  // ele não ocultar o original nem marcar pronto sem OCR) e o retorno é
  // validado aqui — separador sozinho em livro escaneado é parcial.
  const context = correctionContext(options, options, 'separator');
  const unsubscribe = subscribeLocalProgress(plugin, options.onProgress);
  let res;
  try {
    res = await plugin.splitDoublePagesToNewPdf({
      path: String(path || ''),
      rightToLeft: Boolean(rightToLeft),
      outputDir: normalizePdfOutputDir(outputDir) || getEffectivePdfOutputDir(),
      categoryPath: String(categoryPath || ''),
      needsOcr: context.needsOcr,
      needsStage3: context.needsOcr,
      ocrStatus: context.ocrStatus,
      expectedSpreadSheets: context.expectedSpreadSheets,
      expectedRotatedSheets: context.expectedRotatedSheets
    });
  } finally {
    unsubscribe();
  }
  if (res && (res.created || res.outputPath)) {
    invalidateLibraryCache({ keepCovers: true });
  }
  return withCorrectionVerdict(res, context);
}

export async function fixPdfOrientationAndSpreads(path, options = {}) {
  if (options && options.splitDoublePages === false) {
    throw new Error(SINGLE_VERTICAL_NOT_ROTATED_MSG);
  }
  return splitDoublePagesToNewPdf(path, options);
}

/** Páginas com texto já salvo no cache local (método legado 'ai'). */
export async function getAiTranscribedPages(path) {
  const plugin = getPlugin();
  if (!plugin || typeof plugin.getAiTranscribedPages !== 'function') {
    return { ok: false, pageNumbers: [] };
  }
  return plugin.getAiTranscribedPages({ path: String(path || '') });
}

/**
 * Legado (fora do Organizador): monta PDF refluído só com texto já salvo no
 * cache local. O Organizador não usa mais este caminho nem envia nada para
 * IA; a correção é local, com camada invisível (correctPdfLocally).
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
  return cleanNativeMessage(res, res && res.created
    ? 'PDF corrigido gerado localmente. O original foi preservado.'
    : 'Não foi possível gerar o PDF corrigido. Tente de novo.');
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
  const res = await plugin.planResetCorrectedPdfs({
    outputDirs: [getEffectivePdfOutputDir(), DEFAULT_PDF_OUTPUT_DIR]
  });
  return cleanResetErrors(res);
}

function cleanResetErrors(res) {
  if (!res || !Array.isArray(res.errors)) return res;
  return {
    ...res,
    errors: res.errors.map((e) => (e && typeof e === 'object')
      ? {
          ...e,
          message: cleanNativeNote(e.message,
            'Não foi possível apagar este arquivo gerado. Ele foi preservado; tente de novo.')
        }
      : e)
  };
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
  return cleanResetErrors(res);
}

/**
 * Indexa todas as páginas de um PDF no cache SQLite local (texto digital + OCR local off-line)
 * com 0 tokens e suporte completo a Pausar / Retomar / Parar no topo e na notificação Android.
 * Pula automaticamente páginas que já estão no cache e encaminha para
 * `needs_local` (correção local) se >= 1 página falhar. Sem envio para IA.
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
      if (res && res.note) {
        lastNote = cleanNativeNote(res.note,
          'A indexação off-line encontrou páginas sem leitura. Elas ficam para a correção local no Organizador.');
      }

      if (ownsBgTask) {
        bgTask.update({
          done: e,
          total: pageCount,
          currentItem: `Páginas ${s}–${e} de ${pageCount}`,
          detail: `Digital: ${digitalPages} • OCR: ${ocrPages}${failedPages ? ` • Falhas (correção local): ${failedPages}` : ''}`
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
      lastStatus = 'needs_local';
    }

    const summary = failedPages > 0
      ? `Encaminhado para a correção local: ${failedPages} pág. sem leitura off-line (${digitalPages} dig., ${ocrPages} OCR).`
      : `PDF indexado off-line com sucesso (${digitalPages} digitais, ${ocrPages} OCR • 0 tokens).`;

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
      bgTask.fail(sanitizeUserMessage(err, {
        fallback: 'Falha na indexação off-line do PDF. Tente de novo; se repetir, verifique se o PDF abre no leitor.'
      }));
    }
    throw err;
  }
}

// ============================================================================
// CORREÇÃO 100% LOCAL (SEM IA) + CONTRATO DAS FERRAMENTAS MANUAIS
// ============================================================================

function bookPathOf(book) {
  if (typeof book === 'string') return book;
  return String((book && (book.path || book.filePath)) || '');
}

function bookCategoryOf(book, options = {}) {
  if (options && options.categoryPath) return String(options.categoryPath);
  return String((book && book.categoryPath) || '');
}

function clamp01Number(value, fallback = 0) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(0, Math.min(1, n));
}

/** Assina o progresso por página da correção local nativa, se houver. */
function subscribeLocalProgress(plugin, onProgress) {
  if (typeof onProgress !== 'function' || !plugin ||
      typeof plugin.addListener !== 'function') {
    return () => {};
  }
  let handle = null;
  try {
    handle = plugin.addListener('pdfLocalCorrectionProgress', (data) => {
      try {
        const safe = data && typeof data === 'object' ? { ...data } : {};
        // Progresso do ciclo (tentativa/análise/refazer) também é texto
        // de tela: saneado aqui, exibido sem corte pela interface.
        for (const key of ['stage', 'message', 'detail', 'finding',
          'analysis', 'strategy', 'nextStrategy']) {
          if (key in safe) {
            safe[key] = cleanNativeNote(safe[key],
              'processando uma folha deste livro');
          }
        }
        if (Array.isArray(safe.attemptsReport)) {
          safe.attemptsReport = cleanNativeTextList(safe.attemptsReport,
            'tentativa registrada sem detalhe legível');
        }
        onProgress(safe);
      } catch (err) { /* ignora */ }
    });
  } catch (err) {
    return () => {};
  }
  return () => {
    try {
      if (handle && typeof handle.remove === 'function') handle.remove();
      else if (handle && typeof handle.then === 'function') {
        handle.then((h) => { if (h && h.remove) h.remove(); }).catch(() => {});
      }
    } catch (err) { /* ignora */ }
  };
}

/** Pausar/retomar/parar a correção local nativa (vale entre páginas). */
export async function controlLocalPdfCorrection(action) {
  const plugin = getPlugin();
  if (!plugin || typeof plugin.controlLocalPdfCorrection !== 'function') {
    return { ok: false, action: String(action || '') };
  }
  return plugin.controlLocalPdfCorrection({ action: String(action || '') });
}

/**
 * Registra tentativa/resultado da correção local no banco de auditoria,
 * para a UI saber que o algoritmo já tentou e se o livro ficou elegível à
 * ferramenta manual (manualEligible só após tentativa com dúvida/falha).
 */
export async function recordLocalCorrectionAttempt(path, {
  result = '',
  manualEligible = false,
  note = ''
} = {}) {
  const plugin = getPlugin();
  if (!plugin || typeof plugin.recordLocalCorrectionAttempt !== 'function') {
    return { ok: false };
  }
  return plugin.recordLocalCorrectionAttempt({
    path: String(path || ''),
    result: String(result || ''),
    manualEligible: Boolean(manualEligible),
    note: cleanNativeNote(note,
      'A correção local falhou numa folha deste livro. Tente de novo; se repetir, use Editar manualmente.')
  });
}

/**
 * Correção local completa de um livro (etapas 1-3 no aparelho, sem IA):
 * separa folhas duplas confirmadas e aplica OCR local com camada de texto
 * invisível sobre a imagem original nas páginas sem texto, reaproveitando
 * a auditoria já feita. Salva na pasta de destino, registra herdando a
 * classificação Pessoal e oculta o original só sem dúvida/falha pendente.
 * options: { rightToLeft, outputDir, categoryPath, onProgress({page,totalPages,stage}) }
 * Retorna { ok, created, complete, partial, outputPath, message (relato
 *           pt-BR completo × parcial com contagens), pagesOcred,
 *           textLayerPages, remainingSpreadSheets, sheetReport,
 *           sheetReportSummary, failedPages, uncertainSpreadPages,
 *           manualEligible, result }.
 */
export async function correctPdfLocally(book, options = {}) {
  const plugin = requirePlugin();
  if (typeof plugin.correctPdfLocally !== 'function') {
    throw new Error('Correção local disponível apenas no APK Android atualizado.');
  }
  const unsubscribe = subscribeLocalProgress(plugin, options.onProgress);
  try {
    const context = correctionContext(book, options, 'local');
    const res = await plugin.correctPdfLocally({
      path: bookPathOf(book),
      rightToLeft: Boolean(options.rightToLeft),
      outputDir: normalizePdfOutputDir(options.outputDir) || getEffectivePdfOutputDir(),
      categoryPath: bookCategoryOf(book, options),
      needsOcr: context.needsOcr,
      needsStage3: context.needsOcr,
      ocrStatus: context.ocrStatus,
      expectedSpreadSheets: context.expectedSpreadSheets,
      expectedRotatedSheets: context.expectedRotatedSheets,
      uncertainSpreadPages: Math.max(0, Math.trunc(Number(
        options.uncertainSpreadPages ??
        (book && book.uncertainSpreadPagesCount)) || 0)),
      failedPages: Math.max(0, Math.trunc(Number(
        options.failedPages ?? (book && book.failedPages)) || 0))
    });
    if (res && (res.created || res.outputPath)) {
      invalidateLibraryCache({ keepCovers: true });
    }
    // Sem camada de texto confirmada em livro que precisava de OCR, ou
    // com folha dupla restante/dúvida, o veredito é parcial — o livro
    // não vira pronto nem o original some como completo.
    return withCorrectionVerdict(res, context);
  } finally {
    unsubscribe();
  }
}

/**
 * CONTRATO MANUAL — duplas.
 * applyManualSpreadFix(book, specs, options)
 *   book: objeto do livro (com .path e .categoryPath) ou caminho (string).
 *   specs: lista por folha marcada:
 *     { pageIndex,            // índice da folha, 0-based
 *       mode: 'rotated'|'spread',
 *       crop: {x,y,w,h},      // normalizado 0-1 na folha como exibida
 *       gutterX,              // normalizado 0-1 dentro do crop
 *       rotateDirection: 'cw'|'ccw'|null,
 *       topHalf: 'left'|'right'|null }
 *   options: { rightToLeft, outputDir, categoryPath, onProgress }
 * Gera novo PDF aplicando recorte/giro/separação exatamente como marcado
 * (folhas não marcadas copiadas inteiras), valida, salva na pasta de
 * destino e registra herdando a classificação Pessoal, com vínculo ao
 * original (oculto nas listas). Original intacto.
 * Retorna { ok, outputPath, message } (+ created, outputPages, fileName).
 */
export async function applyManualSpreadFix(book, specs, options = {}) {
  const plugin = requirePlugin();
  if (typeof plugin.applyManualSpreadFix !== 'function') {
    throw new Error('Ferramenta manual de páginas duplas disponível apenas no APK Android atualizado.');
  }
  const cleanSpecs = (Array.isArray(specs) ? specs : []).map((spec) => {
    const crop = (spec && spec.crop) || {};
    return {
      pageIndex: Math.trunc(Number(spec && spec.pageIndex) || 0),
      mode: spec && spec.mode === 'rotated' ? 'rotated' : 'spread',
      crop: {
        x: clamp01Number(crop.x, 0),
        y: clamp01Number(crop.y, 0),
        w: clamp01Number(crop.w, 1),
        h: clamp01Number(crop.h, 1)
      },
      gutterX: clamp01Number(spec && spec.gutterX, 0.5),
      rotateDirection: spec && (spec.rotateDirection === 'cw' || spec.rotateDirection === 'ccw')
        ? spec.rotateDirection : null,
      topHalf: spec && (spec.topHalf === 'left' || spec.topHalf === 'right')
        ? spec.topHalf : null
    };
  });
  if (!cleanSpecs.length) {
    return { ok: false, outputPath: '', message: 'Nenhuma folha marcada para correção manual.' };
  }
  const unsubscribe = subscribeLocalProgress(plugin, options.onProgress);
  try {
    const res = await plugin.applyManualSpreadFix({
      path: bookPathOf(book),
      specsJson: JSON.stringify(cleanSpecs),
      rightToLeft: Boolean(options.rightToLeft),
      outputDir: normalizePdfOutputDir(options.outputDir) || getEffectivePdfOutputDir(),
      categoryPath: bookCategoryOf(book, options)
    });
    if (res && res.created) {
      invalidateLibraryCache({ keepCovers: true });
    }
    // Manual de duplas também é validado: folha restante/dúvida ou falta
    // da etapa 3 (livro sem texto) é parcial relatado, nunca completo.
    const verdict = withCorrectionVerdict(
      { ...res, created: Boolean(res && (res.created || res.ok || res.outputPath)) },
      correctionContext(book, options, 'manual'),
      { keepNativeOk: true });
    return {
      ok: Boolean((res && res.ok) || verdict.keptPreviousBetter),
      outputPath: verdict.outputPath ||
        String((res && res.outputPath) || ''),
      message: verdict.created
        ? verdict.message
        : cleanNativeNote(res && res.message,
          'A correção manual não pôde ser concluída. Suas marcações foram preservadas para tentar de novo.'),
      created: verdict.created,
      keptPreviousBetter: verdict.keptPreviousBetter,
      complete: verdict.complete,
      partial: verdict.partial,
      remainingSpreadSheets: verdict.remainingSpreadSheets,
      remainingLandscapePages: verdict.remainingLandscapePages,
      pagesWithoutText: verdict.pagesWithoutText,
      textLayerPages: verdict.textLayerPages,
      groupedReasons: verdict.groupedReasons,
      sheetReportSummary: verdict.sheetReportSummary,
      manualEligible: verdict.manualEligible,
      attemptsUsed: verdict.attemptsUsed,
      attemptsReport: verdict.attemptsReport,
      replacedPreviousCount: verdict.replacedPreviousCount,
      previousDeletionFailures: verdict.previousDeletionFailures,
      shortMessage: verdict.shortMessage,
      noteMessage: verdict.noteMessage,
      logHeadline: verdict.logHeadline,
      outputPages: verdict.outputPages || Number(res && res.outputPages) || 0,
      fileName: String((res && res.fileName) || '')
    };
  } finally {
    unsubscribe();
  }
}

/**
 * CONTRATO MANUAL — OCR por regiões.
 * applyManualOcrRegions(book, regionsByPage, options)
 *   book: objeto do livro (com .path e .categoryPath) ou caminho (string).
 *   regionsByPage: [{ pageIndex,              // 0-based
 *                      regions: [{x,y,w,h}] }] // normalizado 0-1 na página
 *   options: { outputDir, categoryPath, onProgress }
 * Roda OCR local só nas regiões marcadas e gera PDF com camada de texto
 * invisível sobre a imagem original (visual intacto), na pasta de destino,
 * registrado herdando a classificação Pessoal e vinculado ao original.
 * Retorna { ok, outputPath, message, pagesOcred }.
 */
export async function applyManualOcrRegions(book, regionsByPage, options = {}) {
  const plugin = requirePlugin();
  if (typeof plugin.applyManualOcrRegions !== 'function') {
    throw new Error('OCR manual por regiões disponível apenas no APK Android atualizado.');
  }
  const clean = (Array.isArray(regionsByPage) ? regionsByPage : [])
    .map((item) => ({
      pageIndex: Math.trunc(Number(item && item.pageIndex) || 0),
      regions: (Array.isArray(item && item.regions) ? item.regions : []).map((r) => ({
        x: clamp01Number(r && r.x, 0),
        y: clamp01Number(r && r.y, 0),
        w: clamp01Number(r && r.w, 0),
        h: clamp01Number(r && r.h, 0)
      })).filter((r) => r.w > 0.005 && r.h > 0.005)
    }))
    .filter((item) => item.regions.length > 0);
  if (!clean.length) {
    return {
      ok: false, outputPath: '', pagesOcred: 0,
      message: 'Nenhuma região marcada para OCR manual.'
    };
  }
  const unsubscribe = subscribeLocalProgress(plugin, options.onProgress);
  try {
    const res = await plugin.applyManualOcrRegions({
      path: bookPathOf(book),
      regionsJson: JSON.stringify(clean),
      outputDir: normalizePdfOutputDir(options.outputDir) || getEffectivePdfOutputDir(),
      categoryPath: bookCategoryOf(book, options)
    });
    if (res && res.created) {
      invalidateLibraryCache({ keepCovers: true });
    }
    const verdict = withCorrectionVerdict(
      { ...res, created: Boolean(res && (res.created || res.ok || res.outputPath)) },
      correctionContext(book, { ...options, needsOcr: true }, 'manual-ocr'),
      { keepNativeOk: true });
    return {
      ok: Boolean((res && res.ok) || verdict.keptPreviousBetter),
      outputPath: verdict.outputPath ||
        String((res && res.outputPath) || ''),
      message: verdict.created
        ? verdict.message
        : cleanNativeNote(res && res.message,
          'O OCR manual por regiões não pôde ser concluído. Suas marcações foram preservadas para tentar de novo.'),
      pagesOcred: verdict.pagesOcred ?? (Number(res && res.pagesOcred) || 0),
      created: verdict.created,
      keptPreviousBetter: verdict.keptPreviousBetter,
      complete: verdict.complete,
      partial: verdict.partial,
      remainingSpreadSheets: verdict.remainingSpreadSheets,
      remainingLandscapePages: verdict.remainingLandscapePages,
      pagesWithoutText: verdict.pagesWithoutText,
      textLayerPages: verdict.textLayerPages,
      groupedReasons: verdict.groupedReasons,
      sheetReportSummary: verdict.sheetReportSummary,
      manualEligible: verdict.manualEligible,
      attemptsUsed: verdict.attemptsUsed,
      attemptsReport: verdict.attemptsReport,
      replacedPreviousCount: verdict.replacedPreviousCount,
      previousDeletionFailures: verdict.previousDeletionFailures,
      shortMessage: verdict.shortMessage,
      noteMessage: verdict.noteMessage,
      logHeadline: verdict.logHeadline,
      fileName: String((res && res.fileName) || '')
    };
  } finally {
    unsubscribe();
  }
}

// ============================================================================
// OCR POR IA OPCIONAL — APLICAÇÃO LOCAL DA CAMADA INVISÍVEL
// A IA (Gemini Free, só com consentimento) apenas analisou a imagem e
// devolveu texto+caixas; a aplicação é local, sobre a imagem original,
// sem refluir nem mudar o layout. Um único corrigido, nunca pior:
// garantias do nativo, com veredito completo × parcial conferido aqui
// (defeito restante relatado pelo nativo nunca vira aprovação).
// ============================================================================

/**
 * Aplica localmente as caixas de texto vindas do OCR por IA opcional.
 * book: objeto do livro (path, categoryPath, correctedFromPath) ou caminho.
 * pages: [{ pageIndex (0-based), boxes: [{ t, x, y, w, h }] }] em 0-1.
 * options: { outputDir, categoryPath, originalPath, onProgress }
 * Retorna veredito com ok/created/keptPreviousBetter/complete/partial/
 * outputPath/pages/textLayerPages/pagesWithoutText/
 * remainingLandscapePages/defects/score/replacedPreviousCount/
 * previousDeletionFailures e mensagens curtas em pt-BR.
 */
export async function applyAiOcrTextLayer(book, pages, options = {}) {
  const plugin = requirePlugin();
  if (typeof plugin.applyAiOcrTextLayer !== 'function') {
    throw new Error('OCR por IA disponível apenas no APK Android atualizado. Nada foi aplicado; a correção local continua disponível.');
  }
  const byPage = new Map();
  for (const page of (Array.isArray(pages) ? pages : [])) {
    const pageIndex = Math.trunc(Number(page && page.pageIndex));
    if (!Number.isFinite(pageIndex) || pageIndex < 0) continue;
    const boxes = (Array.isArray(page && page.boxes) ? page.boxes : [])
      .map((box) => ({
        t: String((box && box.t) || '').replace(/\s+/g, ' ').trim().slice(0, 800),
        x: clamp01Number(box && box.x, 0),
        y: clamp01Number(box && box.y, 0),
        w: clamp01Number(box && box.w, 0),
        h: clamp01Number(box && box.h, 0)
      }))
      .filter((box) => box.t && box.w > 0.003 && box.h > 0.003 &&
        box.x < 0.999 && box.y < 0.999)
      .map((box) => ({
        ...box,
        w: Math.min(box.w, 1 - box.x),
        h: Math.min(box.h, 1 - box.y)
      }));
    if (boxes.length) byPage.set(pageIndex, boxes);
  }
  const cleanPages = [...byPage.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([pageIndex, boxes]) => ({ pageIndex, boxes }));
  if (!cleanPages.length) {
    return {
      ok: false, created: false, keptPreviousBetter: false,
      complete: false, partial: false, outputPath: '', pages: 0,
      textLayerPages: null, pagesWithoutText: null,
      remainingLandscapePages: null, defects: 0, score: null,
      replacedPreviousCount: 0, previousDeletionFailures: [],
      message: 'OCR por IA: nenhuma página com texto válido para aplicar; o livro foi mantido como estava.',
      shortMessage: 'OCR por IA: nada para aplicar; livro mantido.',
      noteMessage: 'OCR por IA não aplicou texto novo; o livro foi mantido como estava.'
    };
  }
  const unsubscribe = subscribeLocalProgress(plugin, options.onProgress);
  try {
    const res = await plugin.applyAiOcrTextLayer({
      path: bookPathOf(book),
      outputDir: normalizePdfOutputDir(options.outputDir) || getEffectivePdfOutputDir(),
      categoryPath: bookCategoryOf(book, options),
      originalPath: String(options.originalPath ||
        (book && (book.correctedFromPath || book.corrected_from_path)) || ''),
      pagesJson: JSON.stringify(cleanPages)
    });
    if (res && (res.created || res.outputPath)) {
      invalidateLibraryCache({ keepCovers: true });
    }
    const verdict = withCorrectionVerdict(res, {
      operation: 'ai-ocr',
      needsOcr: true,
      ocrStatus: String((book && book.ocrStatus) || ''),
      expectedSpreadSheets: 0,
      expectedRotatedSheets: 0
    }, { keepNativeOk: true });
    // Contagens do PDF gerado real, uma fonte só, com teto nas páginas.
    const totalPages = Math.max(0, Math.trunc(Number(
      (res && (res.pages ?? res.outputPages ?? res.pageCount)) ||
      verdict.pages || 0)) || 0);
    const capPages = (value) => {
      if (value === null || value === undefined || value === '') return null;
      const n = Math.max(0, Math.trunc(Number(value) || 0));
      return totalPages > 0 ? Math.min(n, totalPages) : n;
    };
    const defects = capPages(res && res.defects) || 0;
    const keptPreviousBetter = Boolean(verdict.keptPreviousBetter);
    // Defeito real relatado pelo nativo vence qualquer "completo":
    // capa/branco sem texto não é defeito (o nativo não conta), mas o
    // que ele contar como defeito mantém o livro parcial.
    const complete = Boolean(verdict.complete && defects === 0 &&
      !(res && res.complete === false));
    const partial = Boolean(!complete &&
      (verdict.created || verdict.partial || defects > 0));
    const appliedPages = cleanPages.length;
    const head = keptPreviousBetter
      ? 'OCR por IA: a versão anterior, melhor, foi mantida e a nova foi descartada (nunca pior).'
      : (verdict.created
        ? `OCR por IA: camada de texto invisível aplicada localmente em ${appliedPages} página(s), sem mudar o layout.`
        : 'OCR por IA: nenhum PDF novo foi entregue; o livro foi mantido como estava.');
    const pendency = complete
      ? ' Sem pendência nas contagens do PDF gerado.'
      : (partial
        ? ` Ainda parcial: ${defects > 0 ? `${defects} defeito(s) restante(s)` : 'há pendência restante'}; o original continua visível e a correção local/manual segue disponível.`
        : '');
    return {
      ...verdict,
      ok: Boolean(complete || keptPreviousBetter ||
        (verdict.created && res && res.ok)),
      created: Boolean(verdict.created && !keptPreviousBetter),
      keptPreviousBetter,
      complete,
      partial,
      outputPath: verdict.outputPath || String((res && res.outputPath) || ''),
      pages: totalPages,
      // Veredito primeiro: ele já desconta página em branco legítima
      // de pagesWithoutText (capa/branco sem texto não é pendência) e
      // limita cada contagem às páginas geradas, sem duplicar fontes.
      textLayerPages: verdict.textLayerPages ??
        capPages(res && res.textLayerPages),
      pagesWithoutText: verdict.pagesWithoutText ??
        capPages(res && res.pagesWithoutText),
      remainingLandscapePages: verdict.remainingLandscapePages ??
        capPages(res && res.remainingLandscapePages),
      remainingSpreadSheets: verdict.remainingSpreadSheets ??
        capPages(res && res.remainingLandscapePages),
      defects,
      score: res && Number.isFinite(Number(res.score)) ? Number(res.score) : null,
      appliedPages,
      replacedPreviousCount: keptPreviousBetter
        ? 0 : verdict.replacedPreviousCount,
      previousDeletionFailures: keptPreviousBetter
        ? [] : verdict.previousDeletionFailures,
      message: `${head}${pendency}`,
      shortMessage: complete
        ? 'OCR por IA: camada invisível aplicada e livro completo nas contagens geradas.'
        : (keptPreviousBetter
          ? 'OCR por IA: anterior melhor mantida; nova descartada.'
          : `OCR por IA: ${appliedPages} página(s) aplicada(s); ainda parcial.`),
      noteMessage: `${head}${pendency}`,
      logHeadline: complete
        ? 'OCR por IA: aplicado e completo'
        : (keptPreviousBetter
          ? 'OCR por IA: anterior melhor mantida'
          : 'OCR por IA: aplicado, ainda parcial')
    };
  } finally {
    unsubscribe();
  }
}

// ============================================================================
// REVISOR DOS CORRIGIDOS
// Só roda em livro que já passou pela correção (virar duplas, duplas,
// OCR): confere o PDF gerado página por página e tenta reparar a partir
// do original vinculado, em ciclo limitado. Reparo que não melhora é
// descartado pelo nativo; o que não resolver vai para o manual com
// folha/motivo. Nunca toca no original nem na biblioteca inteira.
// ============================================================================

const REVIEWED_KEY = 'estudo_biblico_pdf_reviewed_v1';

function readReviewedMap() {
  try {
    if (typeof localStorage === 'undefined') return {};
    const raw = localStorage.getItem(REVIEWED_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch (err) {
    return {};
  }
}

/** Mapa de selos "Revisado" lido uma vez (lista grande não relê o JSON). */
export function getPdfReviewedBadgeMap() {
  return readReviewedMap();
}

/** Selo "Revisado" aprovado deste caminho, ou null. */
export function getPdfReviewedBadge(path, map = null) {
  const source = map && typeof map === 'object' ? map : readReviewedMap();
  const entry = source[String(path || '').toLowerCase()];
  return entry && entry.approved ? entry : null;
}

export function recordPdfReviewedBadge(path, approved) {
  try {
    if (typeof localStorage === 'undefined') return;
    const map = readReviewedMap();
    const key = String(path || '').toLowerCase();
    if (!key) return;
    if (approved) map[key] = { approved: true, at: Date.now() };
    else delete map[key];
    localStorage.setItem(REVIEWED_KEY, JSON.stringify(map));
  } catch (err) {
    // Selo é só apresentação; sem persistência, a revisão vale na sessão.
  }
}

/**
 * Revisa um livro corrigido. book: objeto do catálogo (path +
 * correctedFromPath quando vinculado). Retorna veredito do revisor:
 * { ok, approved, repaired, manualEligible, complete, partial,
 *   scoreBefore, scoreAfter, defectsBefore, defectsAfter,
 *   remainingLandscapePages, pagesWithoutText, reviewReport, message }.
 * Parcial nunca é completo: aprovado só sem defeito.
 */
export async function reviewCorrectedPdf(book, options = {}) {
  const plugin = requirePlugin();
  if (typeof plugin.reviewCorrectedPdf !== 'function') {
    throw new Error('Revisor dos corrigidos disponível apenas no APK Android atualizado.');
  }
  if (!isCorrectedPdfBook(book)) {
    throw new Error('O revisor só roda em livro que já passou pela correção (virar duplas, duplas e OCR).');
  }
  const unsubscribe = subscribeLocalProgress(plugin, options.onProgress);
  try {
    const res = await plugin.reviewCorrectedPdf({
      path: bookPathOf(book),
      originalPath: String(
        options.originalPath || (book && book.correctedFromPath) || ''),
      rightToLeft: Boolean(options.rightToLeft),
      outputDir: normalizePdfOutputDir(options.outputDir) ||
        getEffectivePdfOutputDir(),
      categoryPath: bookCategoryOf(book, options)
    });
    const countField = (names) => {
      for (const name of names) {
        if (res && res[name] !== undefined && res[name] !== null &&
            res[name] !== '' && Number(res[name]) >= 0) {
          return Math.max(0, Math.trunc(Number(res[name]) || 0));
        }
      }
      return null;
    };
    const pages = countField(['pages', 'outputPages', 'pageCount']) || 0;
    const capPages = (v) => (v === null ? null
      : (pages > 0 ? Math.min(v, pages) : v));
    const defectsAfterRaw = countField(['defectsAfter', 'defects']);
    const defectsAfter = defectsAfterRaw === null ? 0 : defectsAfterRaw;
    // Contagens do PDF corrigido real (o mantido, se o reparo pior foi
    // descartado): uma fonte, com teto nas páginas, sem somar relato.
    const remainingLandscapePages = capPages(countField([
      'remainingLandscapePages', 'remainingSpreadSheets']));
    const remainingSpreadSheets = remainingLandscapePages;
    const pagesWithoutText = capPages(countField(['pagesWithoutText']));
    const textLayerPages = capPages(countField(['textLayerPages']));
    const keptPreviousBetter = normalizeKeptPreviousBetter(res || {});
    const repaired = Boolean(res && res.repaired) && !keptPreviousBetter;
    // Aprovado só sem defeito restante: contagem contraditória vence o
    // selo, e mensagem antiga de "não concluída" não vence aprovação.
    const approved = Boolean(res && res.approved) && defectsAfter === 0 &&
      !(res && res.complete === false) &&
      !(remainingLandscapePages > 0) && !(pagesWithoutText > 0);
    const outputPath = String((res && (res.outputPath || res.newPath ||
      res.keptPreviousPath ||
      (res.registeredBook && res.registeredBook.path))) ||
      bookPathOf(book));
    const { attemptsUsed, attemptsReport } = normalizeCorrectionAttempts({
      ...(res || {}),
      attemptsReport: cleanNativeTextList(res && res.attemptsReport,
        'tentativa registrada sem detalhe legível')
    });
    const deletion = normalizePreviousDeletion({
      ...(res || {}),
      previousDeletionFailures: cleanNativeTextList(
        res && res.previousDeletionFailures,
        'não foi possível excluir a versão anterior; ela continua no aparelho')
    });
    const replacedPreviousCount = keptPreviousBetter
      ? 0 : deletion.replacedPreviousCount;
    const previousDeletionFailures = keptPreviousBetter
      ? [] : deletion.previousDeletionFailures;
    const attemptsSummary = formatAttemptsSummary(attemptsUsed, attemptsReport);
    const previousDeletionSummary = formatPreviousDeletionSummary(
      replacedPreviousCount, previousDeletionFailures);
    const nativeMessage = cleanNativeNote(res && res.message, '');

    // Motivos agrupados: detalhe página a página quando houver, senão
    // o relatório já agrupado do nativo — nunca os dois somados.
    const rawReport = (Array.isArray(res && res.reviewReportDetail) &&
        res.reviewReportDetail.length)
      ? res.reviewReportDetail
      : (Array.isArray(res && res.sheetReportDetail) &&
          res.sheetReportDetail.length)
        ? res.sheetReportDetail
        : (res && (res.reviewReport || res.sheetReport));
    const groupedReasons = groupNativeReasons(
      cleanSheetReport(rawReport) || []);
    const motivosReport = formatGroupedReasons(groupedReasons,
      { maxGroups: 6, maxSheets: 8 });
    const motivosNote = formatGroupedReasons(groupedReasons,
      { maxGroups: 3, maxSheets: 6 });
    const reviewReport = groupedReasons.slice(0, 8).map((g) =>
      formatGroupedReasons([g], { maxGroups: 1 }));

    const pendencyBits = [];
    if (remainingLandscapePages > 0) {
      pendencyBits.push(
        `restam ${remainingLandscapePages} folha(s) dupla(s) sem separar`);
    }
    if (pagesWithoutText > 0) {
      pendencyBits.push(
        `${pagesWithoutText} página(s) ainda sem camada de texto ` +
        '(etapa 3 pendente)');
    }
    const otherDefects = [
      ['slicePages', 'página(s)-fatia'],
      ['edgeCutPages', 'página(s) com conteúdo cortado na borda'],
      ['grayBandPages', 'página(s) com faixa de scanner'],
      ['incoherentGeometryPages', 'página(s) com geometria incoerente']
    ];
    for (const [field, label] of otherDefects) {
      const value = capPages(countField([field]));
      if (value > 0) pendencyBits.push(`${value} ${label}`);
    }
    const pendency = pendencyBits.length
      ? pendencyBits.join('; ')
      : (approved ? '' : 'pendência para edição manual');

    const attemptsBit = attemptsUsed > 1 ? ` em ${attemptsUsed} tentativas` : '';
    const deletionBit = previousDeletionFailures.length
      ? ' A versão anterior não pôde ser excluída e continua no aparelho (pode aparecer duplicada).'
      : (replacedPreviousCount > 0
        ? ' A versão anterior foi excluída; fica só esta.'
        : '');
    let message;
    let shortMessage;
    let noteMessage;
    let logHeadline;
    if (keptPreviousBetter && !approved) {
      message = `Revisor: ${KEPT_PREVIOUS_BETTER_MSG} ` +
        `Pendência da versão mantida: ${pendency}.` +
        (motivosReport ? ` Motivos agrupados: ${motivosReport}.` : '') +
        ' Não é livro pronto; o original continua visível.';
      shortMessage = 'Revisor: reparo pior descartado; o corrigido ' +
        `anterior, melhor, foi mantido${attemptsBit}. Pendência: ${pendencyBits[0] || pendency}.`;
      noteMessage = 'Revisor manteve o corrigido anterior (o reparo ' +
        `ficou pior e foi descartado). Pendente: ${pendency}.` +
        (motivosNote ? ` Motivos agrupados: ${motivosNote}.` : '') +
        ' Use Editar manualmente nas folhas pendentes.';
      logHeadline = `Revisor: anterior melhor mantido — ${pendencyBits[0] || pendency}`;
    } else if (approved) {
      message = 'Revisor: livro corrigido aprovado, sem defeitos nas ' +
        'páginas conferidas' +
        (repaired ? ' após o reparo automático' : '') +
        (keptPreviousBetter
          ? '; a versão mantida já estava melhor e nada foi substituído'
          : '') + '.' +
        (pages > 0 ? ` ${pages} página(s) conferida(s)` : '') +
        (textLayerPages !== null
          ? `, ${textLayerPages} com camada de texto.` : '.');
      shortMessage = `Revisor: corrigido aprovado${attemptsBit}.` + deletionBit;
      noteMessage = 'Revisado e aprovado página por página' +
        (pages > 0 ? ` (${pages} página(s))` : '') + '.' +
        (previousDeletionFailures.length
          ? ' A versão anterior não pôde ser excluída e continua no aparelho (pode aparecer duplicada).'
          : '');
      logHeadline = 'Revisor: aprovado' +
        (pages > 0 ? ` (${pages} página(s))` : '');
    } else {
      message = 'Revisor: o corrigido ainda tem pendência para edição ' +
        `manual: ${pendency}.` +
        (motivosReport ? ` Motivos agrupados: ${motivosReport}.` : '') +
        ' Não é livro pronto e o original continua visível.';
      shortMessage = `Revisor: pendência restante${attemptsBit}: ` +
        `${pendencyBits[0] || pendency}; vai para edição manual.` + deletionBit;
      noteMessage = `Revisor encontrou pendência: ${pendency}.` +
        (motivosNote ? ` Motivos agrupados: ${motivosNote}.` : '') +
        ' Use Editar manualmente nas folhas pendentes.';
      logHeadline = `Revisor: pendência — ${pendencyBits[0] || pendency}`;
    }
    message = [message, attemptsSummary, previousDeletionSummary]
      .filter(Boolean).join(' ');
    recordPdfReviewedBadge(outputPath || bookPathOf(book), approved);
    if (repaired || replacedPreviousCount > 0 ||
        previousDeletionFailures.length) {
      invalidateLibraryCache({ keepCovers: true });
    }
    return {
      ...res,
      ok: true,
      approved,
      repaired,
      keptPreviousBetter,
      created: repaired,
      outputPath,
      manualEligible: !approved,
      complete: approved,
      partial: !approved,
      defectsAfter,
      pages,
      outputPages: pages,
      remainingSpreadSheets,
      remainingLandscapePages,
      pagesWithoutText,
      textLayerPages,
      groupedReasons,
      attemptsUsed,
      attemptsReport,
      attemptsSummary,
      replacedPreviousCount,
      previousDeletionFailures,
      previousDeletionSummary,
      reviewReport,
      nativeMessage,
      message,
      shortMessage,
      noteMessage,
      logHeadline
    };
  } finally {
    unsubscribe();
  }
}

// FIM library-pdf-ocr-service.js

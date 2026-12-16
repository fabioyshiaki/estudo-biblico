/**
 * Motor das três tarefas preliminares de PDFs da Biblioteca, nesta ordem:
 * 1) folha dupla girada na vertical (girar primeiro);
 * 2) páginas duplas confirmadas (separar depois, com salvaguardas);
 * 3) verificar OCR/texto nativo (o que faltar é corrigido LOCALMENTE).
 * Página simples com texto vertical não entra na etapa 1 nem é cortada.
 * "Pronto" só depois das três verificações.
 * - Nunca altera arquivos .pdf originais do usuário.
 * - Suporta acervos acima de 8.000 PDFs (até 200.000 itens).
 * - No APK Android, a Auditoria Off-line (`startOfflinePdfAuditScan`) roda em thread Java nativa
 *   dentro do `AiBackgroundService`, continuando sem pausar ao sair do app ou desligar a tela.
 * - Folha dupla confirmada vai ao separador conservador; dúvida, sem OCR e
 *   falhas de texto vão à correção 100% local (OCR off-line com camada de
 *   texto invisível sobre a imagem original). Esse é o padrão e nada dele
 *   é enviado para IA. Dúvida persistente após o algoritmo tentar fica
 *   elegível à ferramenta manual (manualEligible).
 * - Exceção opcional (AGENTS.md §4.7): startAiOcrForBook/Batch, somente
 *   em livro corrigido/pendente de OCR, somente com consentimento
 *   explícito da tela e créditos gratuitos (trava em
 *   library-pdf-ai-ocr.js); a IA só analisa a imagem e devolve
 *   texto/caixas, e a camada invisível é aplicada localmente.
 * - Validação de saída: PDF gerado sem camada de texto esperada ou com
 *   folha dupla restante/em dúvida é correção PARCIAL relatada com
 *   contagens — não vira pronto, não zera pendências no estado e o
 *   original não some como completo. O PDF gerado é reverificado
 *   (reauditoria) e pendência encontrada rebaixa o veredito a parcial.
 */

import { appLogger } from '../core/logger.js';
import { sanitizeUserMessage } from '../core/user-facing-error.js';

// Toda mensagem vinda do nativo/ponte passa pelo saneador antes de virar
// status, log, nota do cartão ou toast: pt-BR intacta, exceção crua vira
// explicação em pt-BR (detalhe técnico só no console).
const LOCAL_CORRECTION_FAILED_MSG =
  'A correção local falhou numa folha deste livro. Tente de novo; se repetir, use Editar manualmente.';
const SEPARATOR_FAILED_MSG =
  'Falha ao separar páginas duplas com segurança. Nenhuma folha foi cortada; tente de novo ou use Editar manualmente.';
const AUDIT_FAILED_MSG =
  'A verificação off-line falhou neste livro. Ele foi encaminhado para a correção local; se repetir, use Editar manualmente.';

function cleanStatusMsg(raw, fallback) {
  return sanitizeUserMessage(raw, { fallback, emptyFallback: '' });
}

function cleanLogEntry(lg) {
  if (!lg || typeof lg !== 'object') return lg;
  const detail = cleanStatusMsg(lg.detail,
    'A operação falhou neste livro. Tente de novo; se repetir, use Editar manualmente.');
  const fullDetail = cleanStatusMsg(lg.fullDetail, '');
  const title = String(lg.title || '');
  // Parcial não é erro: nível próprio (aviso), sem parede vermelha.
  const level = lg.level === 'err' || lg.level === 'warn' || lg.level === 'ok'
    ? lg.level
    : (lg.ok ? 'ok' : 'err');
  const prefix = level === 'ok' ? '✓' : (level === 'warn' ? '•' : '✗');
  return {
    ...lg,
    ok: level === 'ok',
    err: level === 'err',
    level,
    detail,
    fullDetail: fullDetail && fullDetail !== detail ? fullDetail : '',
    text: title
      ? `${prefix} ${title}${detail ? `: ${detail}` : ''}`
      : cleanStatusMsg(lg.text,
        'A operação falhou neste livro. Tente de novo; se repetir, use Editar manualmente.')
  };
}
import { eventBus, EVENTS } from '../core/events.js';
import {
  startBackgroundTask,
  pauseBackgroundTask,
  resumeBackgroundTask,
  stopBackgroundTask
} from './ai-background-controller.js';
import {
  isNativePdfAuditAvailable,
  bindNativeAuditUpdateListener,
  startNativePdfAudit,
  pauseNativePdfAudit,
  resumeNativePdfAudit,
  stopNativePdfAudit,
  getNativePdfAuditStatus,
  isBatteryOptimizationIgnored,
  requestIgnoreBatteryOptimizations
} from './ai-background-native.js';
import {
  queryLibraryBooks
} from '../formats/library-service.js';
import {
  classifyPdfAudit,
  summarizePdfCorrectionResult,
  mergeOutputAuditIntoSummary,
  CURRENT_LAYOUT_AUDIT_VERSION
} from './library-pdf-layout-classification.js';
import {
  isPdfGeometryAvailable,
  auditPdfOffline,
  splitDoublePagesToNewPdf,
  markPdfAuditStatus,
  listPdfAuditStatuses,
  correctPdfLocally,
  reviewCorrectedPdf,
  isCorrectedPdfBook,
  getPdfReviewedBadge,
  getPdfReviewedBadgeMap,
  controlLocalPdfCorrection,
  getEffectivePdfOutputDir,
  extractPdfTextPages,
  renderPdfPageForAiOcr,
  applyAiOcrTextLayer
} from '../formats/library-pdf-ocr-service.js';
import {
  runAiOcrForBook,
  getAiOcrFreeStatus,
  isAiOcrEligibleBook,
  AI_OCR_MAX_PAGES_PER_ROUND,
  AI_OCR_MAX_BOOKS_PER_BATCH,
  AI_OCR_MAX_PAGES_PER_BATCH
} from './library-pdf-ai-ocr.js';

const BATTERY_OPT_PROMPT_KEY = 'estudo_biblico_battery_opt_prompted_v1';
const AUDIT_FILE_TIMEOUT_MS = 60_000;

function withFileTimeout(promise, timeoutMs, label = 'processamento do PDF') {
  let timerId = null;
  const timeoutPromise = new Promise((_, reject) => {
    timerId = window.setTimeout(() => {
      const err = new Error(`Tempo limite de espera (${Math.round(timeoutMs / 1000)}s) excedido em ${label}. Arquivo pulado.`);
      err.code = 'FILE_TIMEOUT';
      reject(err);
    }, Math.max(5000, Number(timeoutMs) || 60000));
  });
  return Promise.race([
    Promise.resolve(promise).finally(() => {
      if (timerId !== null) window.clearTimeout(timerId);
    }),
    timeoutPromise
  ]);
}

const NATIVE_AUDIT_BG_KIND = 'pdf_ocr_audit_native';
const FETCH_PAGE_SIZE = 200;
const MAX_FETCH_BATCHES = 1000; // Cobre até 200.000 PDFs no catálogo

const jobState = {
  running: false,
  paused: false,
  mode: '',          // '' | 'audit' | 'ocr_batch' | 'vertical_fix_batch' | 'split_spreads_batch' | 'layout_fix_batch' | 'local_correction'
  done: 0,
  target: 0,
  ok: 0,
  skipped: 0,
  needsLocalCount: 0,
  currentPage: 0,
  currentBookPages: 0,
  errors: 0,
  currentTitle: '',
  statusMsg: '',
  activeInstance: 'free',
  sessionTokens: 0,
  recentLogs: [],
  lastAuditUpdateSeq: 0,
  lastAuditUpdate: null,
  catalogMutatedSeq: 0,
  // Última correção/revisão concluída (origem, saída, tentativas e
  // exclusão do anterior): a tela usa para recarregar sem perder o lugar
  // e para avisar no cartão certo se o anterior não pôde ser excluído.
  lastCorrectionSeq: 0,
  lastCorrectionUpdate: null
};

let activeBgTask = null;
let nativeAuditActive = false;
let nativeHooksInstalled = false;
let syncingFromNative = false;
let lastNativeUpdateSeqSeen = 0;
let lastNativeFinishedAtHandled = 0;
const jobListeners = new Set();

export function normalizePdfPathKey(rawPath) {
  let p = String(rawPath || '').trim();
  if (p.startsWith('/storage/emulated/0/')) {
    p = `/sdcard/${p.slice('/storage/emulated/0/'.length)}`;
  }
  return p.toLowerCase();
}

export function getPdfOcrAuditJobState() {
  return {
    ...jobState,
    statusMsg: cleanStatusMsg(jobState.statusMsg,
      'A operação falhou. Tente de novo; se repetir, use Editar manualmente no livro.'),
    // Compatibilidade com a UI atual: mesmo contador, agora da fila local.
    needsAiCount: jobState.needsLocalCount,
    recentLogs: jobState.recentLogs.map(cleanLogEntry),
    lastAuditUpdate: jobState.lastAuditUpdate ? { ...jobState.lastAuditUpdate } : null,
    lastCorrectionUpdate: jobState.lastCorrectionUpdate
      ? { ...jobState.lastCorrectionUpdate } : null
  };
}

export function subscribePdfOcrAuditJob(fn) {
  ensureNativeAuditHooks();
  if (typeof fn !== 'function') return () => {};
  jobListeners.add(fn);
  try {
    fn(getPdfOcrAuditJobState());
  } catch (err) {
    // ignora falha de assinante
  }
  return () => jobListeners.delete(fn);
}

function notifyJobListeners() {
  const snap = getPdfOcrAuditJobState();
  for (const fn of jobListeners) {
    try {
      fn(snap);
    } catch (err) {
      // ignora
    }
  }
}

function recordLiveAuditUpdate(path, patch = {}) {
  jobState.lastAuditUpdateSeq += 1;
  jobState.lastAuditUpdate = {
    path: String(path || ''),
    ocrStatus: String(patch.ocrStatus || 'unchecked'),
    hasSpreadPages: Boolean(patch.hasSpreadPages),
    spreadPagesCount: Number(patch.spreadPagesCount) || 0,
    needsRotation: Boolean(patch.needsRotation),
    rotatedPagesCount: Number(patch.rotatedPagesCount) || 0,
    rotationChecked: patch.rotationChecked !== undefined ? Boolean(patch.rotationChecked) : true,
    // Sem versão informada não se finge auditoria atual: classificação
    // antiga volta para A Verificar em vez de ficar presa como pronta.
    layoutAuditVersion: Number(patch.layoutAuditVersion) || 0,
    layoutChecked: patch.layoutChecked !== undefined
      ? Boolean(patch.layoutChecked)
      : Number(patch.layoutAuditVersion) >= CURRENT_LAYOUT_AUDIT_VERSION,
    normalSpreadPagesCount: Number(patch.normalSpreadPagesCount) || 0,
    rotatedSpreadPagesCount: Number(patch.rotatedSpreadPagesCount) || 0,
    singleVerticalPagesCount: Number(patch.singleVerticalPagesCount) || 0,
    uncertainSpreadPagesCount: Number(patch.uncertainSpreadPagesCount) || 0,
    failedPages: Number(patch.failedPages) || 0,
    pageCount: Number(patch.pageCount) || 0,
    localAttempts: Number(patch.localAttempts) || 0,
    localLastResult: String(patch.localLastResult || ''),
    localLastAt: Number(patch.localLastAt) || 0,
    manualEligible: Boolean(patch.manualEligible),
    algorithmAttempted: Boolean(patch.algorithmAttempted) || Number(patch.localAttempts) > 0,
    // Completude da última correção: parcial/restantes/sem texto viajam
    // junto para a tela reclassificar na hora, sem esperar recarregar.
    complete: typeof patch.complete === 'boolean' ? patch.complete : null,
    partial: Boolean(patch.partial),
    remainingSpreadSheets: patch.remainingSpreadSheets === null ||
      patch.remainingSpreadSheets === undefined
      ? null : Number(patch.remainingSpreadSheets) || 0,
    remainingRotatedSheets: patch.remainingRotatedSheets === null ||
      patch.remainingRotatedSheets === undefined
      ? null : Number(patch.remainingRotatedSheets) || 0,
    remainingLandscapePages: patch.remainingLandscapePages === null ||
      patch.remainingLandscapePages === undefined
      ? null : Number(patch.remainingLandscapePages) || 0,
    pagesWithoutText: patch.pagesWithoutText === null ||
      patch.pagesWithoutText === undefined
      ? null : Number(patch.pagesWithoutText) || 0,
    keptPreviousBetter: Boolean(patch.keptPreviousBetter),
    textLayerPages: patch.textLayerPages === null ||
      patch.textLayerPages === undefined
      ? null : Number(patch.textLayerPages) || 0,
    pagesOcred: patch.pagesOcred === null || patch.pagesOcred === undefined
      ? null : Number(patch.pagesOcred) || 0,
    sheetReportSummary: cleanStatusMsg(patch.sheetReportSummary, ''),
    attemptsUsed: Number(patch.attemptsUsed) || 0,
    attemptsReport: Array.isArray(patch.attemptsReport)
      ? patch.attemptsReport.map((t) => cleanStatusMsg(t, '')).filter(Boolean)
      : [],
    replacedPreviousCount: Number(patch.replacedPreviousCount) || 0,
    previousDeletionFailures: Array.isArray(patch.previousDeletionFailures)
      ? patch.previousDeletionFailures
        .map((t) => cleanStatusMsg(t, '')).filter(Boolean)
      : [],
    reviewedApproved: typeof patch.reviewedApproved === 'boolean'
      ? patch.reviewedApproved : null,
    isCorrectedBook: typeof patch.isCorrectedBook === 'boolean'
      ? patch.isCorrectedBook : null,
    outputPath: String(patch.outputPath || ''),
    note: cleanStatusMsg(patch.note,
      'A última tentativa neste livro falhou. Tente de novo; se repetir, use Editar manualmente.')
  };
}

function pushJobLog({
  ok = true, level = '', title = '', detail = '', fullDetail = ''
} = {}) {
  const cleanDetail = cleanStatusMsg(detail,
    'A operação falhou neste livro. Tente de novo; se repetir, use Editar manualmente.');
  const cleanFull = cleanStatusMsg(fullDetail, '');
  const top = jobState.recentLogs[0];
  if (top && top.title === String(title || '') &&
      top.detail === cleanDetail) {
    return; // mesma frase não entra duas vezes seguidas no log
  }
  const resolvedLevel = level === 'err' || level === 'warn' || level === 'ok'
    ? level
    : (ok ? 'ok' : 'err');
  const prefix = resolvedLevel === 'ok'
    ? '✓' : (resolvedLevel === 'warn' ? '•' : '✗');
  const text = `${prefix} ${title}${cleanDetail ? `: ${cleanDetail}` : ''}`;
  jobState.recentLogs.unshift({
    ok: resolvedLevel === 'ok',
    err: resolvedLevel === 'err',
    level: resolvedLevel,
    title: String(title || ''),
    detail: cleanDetail,
    // Detalhe agrupado completo só no log expandido (sob demanda).
    fullDetail: cleanFull && cleanFull !== cleanDetail ? cleanFull : '',
    text
  });
  if (jobState.recentLogs.length > 30) {
    jobState.recentLogs.length = 30;
  }
}

function recordCorrectionUpdate(book, res, summary, { operation = '' } = {}) {
  const sourcePath = String((book && book.path) || '');
  const outputPath = String((summary && summary.outputPath) ||
    (res && (res.outputPath || res.newPath ||
      (res.registeredBook && res.registeredBook.path))) || '');
  const replacedPreviousCount = Number(
    (summary && summary.replacedPreviousCount) ??
    (res && res.replacedPreviousCount)) || 0;
  const previousDeletionFailures = Array.isArray(
    (summary && summary.previousDeletionFailures) ||
    (res && res.previousDeletionFailures))
    ? ((summary && summary.previousDeletionFailures) ||
      res.previousDeletionFailures)
      .map((t) => cleanStatusMsg(t, '')).filter(Boolean)
    : [];
  const keptPreviousBetter = Boolean(
    (summary && summary.keptPreviousBetter) ||
    (res && res.keptPreviousBetter));
  const catalogChanged = keptPreviousBetter
    ? false
    : (operation === 'review'
      ? Boolean(res && res.repaired)
      : Boolean(res && (res.created || outputPath)));
  if (catalogChanged || replacedPreviousCount > 0 ||
      previousDeletionFailures.length) {
    jobState.catalogMutatedSeq += 1;
  }
  jobState.lastCorrectionSeq += 1;
  jobState.lastCorrectionUpdate = {
    seq: jobState.lastCorrectionSeq,
    operation,
    title: String((book && (book.title || book.fileName)) || ''),
    sourcePath,
    outputPath,
    created: Boolean(!keptPreviousBetter &&
      ((summary && summary.created) || (res && res.created) ||
        (operation !== 'review' && outputPath) || (res && res.repaired))),
    keptPreviousBetter,
    complete: Boolean((summary && summary.complete) ||
      (res && (res.complete || res.approved))),
    partial: Boolean((summary && summary.partial) || (res && res.partial)),
    attemptsUsed: Number((summary && summary.attemptsUsed) ??
      (res && res.attemptsUsed)) || 0,
    attemptsReport: Array.isArray(
      (summary && summary.attemptsReport) || (res && res.attemptsReport))
      ? ((summary && summary.attemptsReport) || res.attemptsReport)
        .map((t) => cleanStatusMsg(t, '')).filter(Boolean)
      : [],
    replacedPreviousCount,
    previousDeletionFailures,
    note: cleanStatusMsg((summary && summary.noteReport) ||
      (res && (res.noteMessage || res.shortMessage)), ''),
    shortReport: cleanStatusMsg((summary && summary.shortReport) ||
      (res && res.shortMessage), '')
  };
}

// Log de correção/revisão: linha curta própria (logHeadline) e detalhe
// agrupado completo só no expandido. Parcial é aviso, não erro vermelho.
function pushSummaryLog(title, summary, res, fallback) {
  const complete = Boolean(summary
    ? summary.complete
    : (res && (res.complete || res.approved)));
  const partial = Boolean(summary ? summary.partial : (res && res.partial));
  const kept = Boolean(summary
    ? summary.keptPreviousBetter
    : (res && res.keptPreviousBetter));
  pushJobLog({
    level: complete ? 'ok' : (partial || kept ? 'warn' : 'err'),
    title,
    detail: cleanStatusMsg(
      (summary && summary.logHeadline) || (res && res.logHeadline) ||
      (summary && summary.shortReport) || (res && res.shortMessage),
      fallback),
    fullDetail: cleanStatusMsg(
      (summary && summary.report) || (res && res.message), '')
  });
}

// Erro do revisor/correção (inclusive app fechado/falha do nativo):
// nada some — classificação, filas e corrigido anterior ficam como
// estavam; só a nota do cartão ganha o erro em pt-BR com próximo passo.
function recordPreservedBookNote(book, note) {
  if (!book || !book.path) return;
  recordLiveAuditUpdate(book.path, {
    ocrStatus: book.ocrStatus || 'unchecked',
    hasSpreadPages: Boolean(book.hasSpreadPages),
    spreadPagesCount: Number(book.spreadPagesCount) || 0,
    needsRotation: Boolean(book.needsRotation),
    rotatedPagesCount: Number(book.rotatedSpreadPagesCount) || 0,
    rotationChecked: true,
    layoutAuditVersion: Number(book.layoutAuditVersion) || 0,
    layoutChecked: Boolean(book.layoutChecked),
    normalSpreadPagesCount: Number(book.normalSpreadPagesCount) || 0,
    rotatedSpreadPagesCount: Number(book.rotatedSpreadPagesCount) || 0,
    singleVerticalPagesCount: Number(book.singleVerticalPagesCount) || 0,
    uncertainSpreadPagesCount: Number(book.uncertainSpreadPagesCount) || 0,
    failedPages: Number(book.failedPages) || 0,
    pageCount: Number(book.auditPageCount) || 0,
    localAttempts: Number(book.localAttempts) || 0,
    localLastResult: String(book.localLastResult || ''),
    localLastAt: Number(book.localLastAt) || 0,
    manualEligible: Boolean(book.manualEligible),
    algorithmAttempted: Boolean(book.algorithmAttempted),
    complete: typeof book.correctionComplete === 'boolean'
      ? book.correctionComplete : null,
    partial: Boolean(book.partialCorrection),
    remainingSpreadSheets: book.remainingSpreadSheetsMeasured
      ? (Number(book.remainingSpreadSheets) || 0) : null,
    remainingRotatedSheets: book.remainingSpreadSheetsMeasured
      ? (Number(book.remainingRotatedSheets) || 0) : null,
    remainingLandscapePages: book.remainingLandscapePages ?? null,
    pagesWithoutText: book.pagesWithoutText ?? null,
    textLayerPages: book.textLayerPages ?? null,
    pagesOcred: book.pagesOcred ?? null,
    sheetReportSummary: String(book.sheetReportSummary || ''),
    attemptsUsed: Number(book.attemptsUsed) || 0,
    attemptsReport: Array.isArray(book.attemptsReport)
      ? book.attemptsReport : [],
    replacedPreviousCount: Number(book.replacedPreviousCount) || 0,
    previousDeletionFailures: Array.isArray(book.previousDeletionFailures)
      ? book.previousDeletionFailures : [],
    reviewedApproved: typeof book.reviewedApproved === 'boolean'
      ? book.reviewedApproved : null,
    isCorrectedBook: typeof book.isCorrectedBook === 'boolean'
      ? book.isCorrectedBook : null,
    outputPath: '',
    note: cleanStatusMsg(note,
      'A operação falhou neste livro. O arquivo anterior foi mantido; tente de novo.')
  });
}

// Progresso do ciclo refazer-analisar-refazer: a etapa do nativo já pode
// vir como "Tentativa 2 de 3: análise achou X, refazendo com Y"; se vier
// só o número da tentativa, o prefixo é montado aqui. Nunca duplicar.
function formatAttemptProgress(data, fallbackStage) {
  let stage = cleanStatusMsg(
    (data && (data.stage || data.message || data.detail)) || '',
    fallbackStage);
  // Progresso é uma linha curta: relato longo do nativo não vira
  // parede na barra nem redesenha a tela com texto gigante.
  if (stage.length > 220) stage = `${stage.slice(0, 217).trimEnd()}…`;
  if (/tentativa\s+\d+/i.test(stage)) return stage;
  const attempt = Math.trunc(Number(data && (data.attempt ??
    data.attemptNumber ?? data.currentAttempt ?? data.attemptsUsed)) || 0);
  if (attempt <= 0) return stage;
  const maxAttempts = Math.trunc(Number(data && (data.maxAttempts ??
    data.attemptsTotal ?? data.totalAttempts)) || 0);
  const finding = cleanStatusMsg(
    (data && (data.finding || data.analysis)) || '', '');
  const strategy = cleanStatusMsg(
    (data && (data.strategy || data.nextStrategy)) || '', '');
  const bits = [stage];
  if (finding && !stage.toLowerCase().includes(finding.toLowerCase())) {
    bits.push(`análise achou ${finding}`);
  }
  if (strategy && !stage.toLowerCase().includes(strategy.toLowerCase())) {
    bits.push(`refazendo com ${strategy}`);
  }
  const head = maxAttempts > 0
    ? `Tentativa ${attempt} de ${maxAttempts}`
    : `Tentativa ${attempt}`;
  return `${head}: ${bits.filter(Boolean).join('; ')}`;
}

let lastProgressNotifyAt = 0;
let lastProgressStage = '';
function notifyProgressThrottled(stage) {
  const now = Date.now();
  // Mudança de etapa/tentativa aparece na hora; página a página é
  // agrupada para não reconstruir os controles (Pausar/Parar) sem parar.
  if (stage !== lastProgressStage || now - lastProgressNotifyAt >= 300) {
    lastProgressStage = stage;
    lastProgressNotifyAt = now;
    notifyJobListeners();
  }
}

// Veredito completo × parcial do retorno (serviço já resume; reserva
// aqui para retorno antigo sem resumo, com o contexto da auditoria).
function correctionSummaryOf(book, res, operation) {
  if (res && res.correctionSummary) return res.correctionSummary;
  return summarizePdfCorrectionResult(res || {}, {
    operation,
    needsOcr: Boolean(book && (book.needsLocalText || book.stage3NativeOcr ||
      book.missingTextLayer)),
    ocrStatus: String((book && book.ocrStatus) || ''),
    expectedSpreadSheets: Number(book && book.spreadPagesCount) || 0,
    expectedRotatedSheets: Number(book && book.rotatedSpreadPagesCount) || 0
  });
}

function applySummaryToResult(res, summary) {
  if (!res || typeof res !== 'object' || !summary) return res;
  res.correctionSummary = summary;
  res.complete = summary.complete;
  res.partial = summary.partial;
  res.ok = summary.complete;
  res.keptPreviousBetter = Boolean(summary.keptPreviousBetter);
  res.remainingSpreadSheets = summary.remainingSpreadSheets;
  res.remainingRotatedSheets = summary.remainingRotatedSheets;
  res.remainingLandscapePages = summary.remainingLandscapePages;
  res.pagesWithoutText = summary.pagesWithoutText;
  res.uncertainSpreadPages = summary.uncertainSpreadPages;
  res.textLayerPages = summary.textLayerPages;
  res.pagesOcred = summary.pagesOcred;
  res.failedPages = summary.failedPages;
  res.needsStage3 = summary.needsStage3;
  res.missingTextLayer = summary.missingTextLayer;
  res.manualEligible = summary.manualEligible;
  res.sheetReportSummary = summary.sheetReportSummary;
  res.attemptsUsed = summary.attemptsUsed;
  res.attemptsReport = summary.attemptsReport;
  res.attemptsSummary = summary.attemptsSummary;
  res.replacedPreviousCount = summary.replacedPreviousCount;
  res.previousDeletionFailures = summary.previousDeletionFailures;
  res.previousDeletionSummary = summary.previousDeletionSummary;
  if (summary.outputPath) res.outputPath = summary.outputPath;
  res.groupedReasons = summary.groupedReasons;
  res.message = summary.report;
  res.shortMessage = summary.shortReport;
  res.noteMessage = summary.noteReport;
  res.logHeadline = summary.logHeadline;
  return res;
}

/**
 * Reauditoria do PDF gerado antes de declarar completo: folha dupla
 * restante/em dúvida, falta de texto/OCR ou página falha na saída
 * rebaixam o veredito a parcial com relato. Falha da reverificação não
 * inventa sucesso nem derruba o que o nativo confirmou com contagens.
 */
async function validateGeneratedPdf(book, res, summary) {
  if (!res || !summary || !(res.created || summary.keptPreviousBetter)) {
    return summary;
  }
  // Nativo já mediu o PDF gerado real (paisagem/texto/sem texto):
  // reverificar seria outra medição da mesma saída, com custo de
  // memória e risco de contagem duplicada na tela.
  if (summary.remainingLandscapePages !== null &&
      summary.remainingLandscapePages !== undefined &&
      summary.textLayerPages !== null &&
      summary.textLayerPages !== undefined &&
      summary.pagesWithoutText !== null &&
      summary.pagesWithoutText !== undefined) {
    return summary;
  }
  const outputPath = String(
    res.outputPath || (res.registeredBook && res.registeredBook.path) ||
    res.newPath || '');
  if (!outputPath) return summary;
  try {
    const outputAudit = await withFileTimeout(
      auditPdfOffline(outputPath, { forceRefresh: true }),
      AUDIT_FILE_TIMEOUT_MS,
      'reverificação do PDF gerado');
    const merged = mergeOutputAuditIntoSummary(summary, outputAudit, {});
    if (merged !== summary) applySummaryToResult(res, merged);
    return merged;
  } catch (err) {
    appLogger.warn('PDF_AUDIT',
      'Reverificação do PDF gerado não respondeu; mantido o veredito com contagens',
      err);
    return summary;
  }
}

// ============================================================================
// SINCRONIZAÇÃO COM O WORKER NATIVO DA AUDITORIA OFF-LINE (FOREGROUND SERVICE)
// ============================================================================

function ensureNativeAuditBgTaskAttached(title, total) {
  if (activeBgTask && nativeAuditActive) return activeBgTask;

  nativeAuditActive = true;
  const bgTask = startBackgroundTask({
    title: String(title || 'Etapas 1-3: folha girada, duplas e OCR nativo'),
    kind: NATIVE_AUDIT_BG_KIND,
    instance: 'free',
    total: Math.max(0, Number(total) || 0),
    detail: 'Executando nativamente em 2º plano (continua com a tela desligada • 0 tokens).',
    canPause: true,
    onPause: () => {
      jobState.paused = true;
      jobState.statusMsg = 'Auditoria off-line pausada.';
      if (!syncingFromNative && nativeAuditActive) {
        pauseNativePdfAudit().catch(() => {});
      }
      notifyJobListeners();
    },
    onResume: () => {
      jobState.paused = false;
      jobState.statusMsg = 'Retomando auditoria off-line...';
      if (!syncingFromNative && nativeAuditActive) {
        resumeNativePdfAudit().catch(() => {});
      }
      notifyJobListeners();
    },
    onStop: () => {
      const wasNative = nativeAuditActive;
      nativeAuditActive = false;
      jobState.running = false;
      jobState.paused = false;
      jobState.statusMsg = `Auditoria parada em ${jobState.done}/${jobState.target}.`;
      jobState.currentTitle = '';
      activeBgTask = null;
      if (!syncingFromNative && wasNative) {
        stopNativePdfAudit().catch(() => {});
      }
      notifyJobListeners();
    }
  });

  activeBgTask = bgTask;
  return bgTask;
}

function applyNativeAuditSnapshot(snap, { fromManualSync = false } = {}) {
  if (!snap || typeof snap !== 'object') return;

  const isRunning = Boolean(snap.running);
  const isPaused = Boolean(snap.paused);
  const total = Math.max(0, Number(snap.total ?? snap.target) || 0);
  const done = Math.max(0, Number(snap.done) || 0);
  const finishedAt = Number(snap.finishedAt) || 0;

  if (!isRunning && !nativeAuditActive) {
    if (!fromManualSync || finishedAt <= 0 || finishedAt === lastNativeFinishedAtHandled) {
      return;
    }
    lastNativeFinishedAtHandled = finishedAt;
    jobState.done = done;
    jobState.target = total;
    jobState.ok = Math.max(0, Number(snap.ok) || 0);
    jobState.needsLocalCount = Math.max(0, Number((snap.needsLocalCount ?? snap.needsAiCount)) || 0);
    jobState.errors = Math.max(0, Number(snap.errors) || 0);
    jobState.statusMsg = cleanStatusMsg(snap.statusMsg,
      'A auditoria off-line falhou. Tente de novo; os livros pendentes continuam na fila.');
    if (Array.isArray(snap.recentLogs)) {
      jobState.recentLogs = snap.recentLogs.slice(0, 30).map(cleanLogEntry);
    }
    notifyJobListeners();
    return;
  }

  const prevPaused = jobState.paused;

  jobState.mode = isRunning ? 'audit' : jobState.mode;
  jobState.running = isRunning;
  jobState.paused = isRunning && isPaused;
  jobState.done = done;
  jobState.target = total;
  jobState.ok = Math.max(0, Number(snap.ok) || 0);
  jobState.needsLocalCount = Math.max(0, Number((snap.needsLocalCount ?? snap.needsAiCount)) || 0);
  jobState.errors = Math.max(0, Number(snap.errors) || 0);
  jobState.currentTitle = isRunning ? String(snap.currentTitle || '') : '';
  jobState.statusMsg = cleanStatusMsg(snap.statusMsg,
    'A auditoria off-line falhou. Tente de novo; os livros pendentes continuam na fila.');
  jobState.activeInstance = 'free';

  if (Array.isArray(snap.recentLogs)) {
    jobState.recentLogs = snap.recentLogs.slice(0, 30).map(cleanLogEntry);
  }

  const nativeUpdSeq = Number(snap.lastAuditUpdateSeq) || 0;
  if (snap.lastAuditUpdate && snap.lastAuditUpdate.path && nativeUpdSeq > lastNativeUpdateSeqSeen) {
    lastNativeUpdateSeqSeen = nativeUpdSeq;
    recordLiveAuditUpdate(snap.lastAuditUpdate.path, snap.lastAuditUpdate);
  }

  if (isRunning) {
    const bgTask = ensureNativeAuditBgTaskAttached(snap.title, total);
    syncingFromNative = true;
    try {
      bgTask.update({
        done,
        total,
        currentItem: jobState.currentTitle,
        detail: jobState.statusMsg
      });
      if (isPaused && !prevPaused) {
        pauseBackgroundTask();
      } else if (!isPaused && prevPaused) {
        resumeBackgroundTask();
      }
    } finally {
      syncingFromNative = false;
    }
    notifyJobListeners();
    return;
  }

  const bgToClose = activeBgTask;
  const finishReason = String(snap.finishReason || 'completed');
  const finalMsg = sanitizeUserMessage(snap.statusMsg, {
    fallback: finishReason === 'error'
      ? 'A auditoria off-line falhou. Tente de novo; os livros pendentes continuam na fila.'
      : `Auditoria off-line concluída (${done}/${total}).`
  });
  if (finishedAt > 0) {
    lastNativeFinishedAtHandled = finishedAt;
  }

  nativeAuditActive = false;
  activeBgTask = null;
  jobState.running = false;
  jobState.paused = false;
  jobState.currentTitle = '';

  if (bgToClose) {
    syncingFromNative = true;
    try {
      if (finishReason === 'stopped') {
        stopBackgroundTask();
      } else if (finishReason === 'error') {
        bgToClose.fail(finalMsg);
      } else {
        bgToClose.finish(finalMsg);
      }
    } finally {
      syncingFromNative = false;
    }
  }

  if (finishReason !== 'stopped' && finalMsg) {
    eventBus.emit(EVENTS.TOAST, finalMsg);
  }
  notifyJobListeners();
}

export async function syncNativePdfAuditStatus() {
  if (!isNativePdfAuditAvailable()) return null;
  const snap = await getNativePdfAuditStatus();
  if (snap) {
    applyNativeAuditSnapshot(snap, { fromManualSync: true });
  }
  return snap;
}

function ensureNativeAuditHooks() {
  if (nativeHooksInstalled) return;
  nativeHooksInstalled = true;

  if (!isNativePdfAuditAvailable()) return;

  bindNativeAuditUpdateListener((snap) => {
    applyNativeAuditSnapshot(snap, { fromManualSync: false });
  });

  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        syncNativePdfAuditStatus().catch(() => {});
      }
    });
  }

  syncNativePdfAuditStatus().catch(() => {});
}

async function promptBatteryExemptionOnceIfNeeded(queueLength) {
  if (queueLength < 10 || typeof localStorage === 'undefined') return;
  try {
    if (localStorage.getItem(BATTERY_OPT_PROMPT_KEY) === '1') return;
    const ignored = await isBatteryOptimizationIgnored();
    if (ignored) {
      localStorage.setItem(BATTERY_OPT_PROMPT_KEY, '1');
      return;
    }
    localStorage.setItem(BATTERY_OPT_PROMPT_KEY, '1');
    await requestIgnoreBatteryOptimizations();
  } catch (err) {
    // ignora caso o sistema bloqueie a tela de bateria
  }
}

export function pausePdfOcrAuditJob() {
  if (!jobState.running || !activeBgTask) return false;
  return pauseBackgroundTask();
}

export function resumePdfOcrAuditJob() {
  if (!jobState.running || !activeBgTask) return false;
  return resumeBackgroundTask();
}

export function stopPdfOcrAuditJob() {
  if (!activeBgTask) {
    if (nativeAuditActive) {
      nativeAuditActive = false;
      stopNativePdfAudit().catch(() => {});
      return true;
    }
    return false;
  }
  return stopBackgroundTask();
}

async function fetchAllLibraryPdfs({
  personalFilter = '', searchQuery = '', pageSize = FETCH_PAGE_SIZE
} = {}) {
  const all = [];
  let offset = 0;
  let guard = 0;

  while (guard++ < MAX_FETCH_BATCHES) {
    const res = await queryLibraryBooks({
      tab: 'all',
      categoryPath: String(personalFilter || '').trim(),
      includeSubgroups: true,
      format: 'pdf',
      query: String(searchQuery || '').trim(),
      sortBy: 'title',
      metaStatus: 'all',
      limit: Math.max(FETCH_PAGE_SIZE, Number(pageSize) || FETCH_PAGE_SIZE),
      offset
    });
    const items = Array.isArray(res && res.items) ? res.items : [];
    if (!items.length) break;
    for (const it of items) all.push(it);
    offset += items.length;
    const total = Number(res && res.total) || 0;
    if (total > 0 && all.length >= total) break;
  }
  return all;
}

// Total de corrigidos da classificação Pessoal atual, SEM a busca de
// texto: a aba "Corrigidos p/ revisar" e o botão do revisor contam os
// corrigidos existentes, não os que combinam com o texto digitado.
// Varredura linear paginada, cacheada por filtro + versão do catálogo
// (correção/revisão que mexe no catálogo invalida pelo catalogMutatedSeq;
// manual/reset chamam invalidateCorrectedBooksCountCache).
let correctedCountCache = null;
export function invalidateCorrectedBooksCountCache() {
  correctedCountCache = null;
}
async function countCorrectedBooksTotal(personalFilter) {
  const key = `${String(personalFilter || '').trim().toLowerCase()}|` +
    `${jobState.catalogMutatedSeq}`;
  if (correctedCountCache && correctedCountCache.key === key &&
      Date.now() - correctedCountCache.at < 30000) {
    return correctedCountCache.count;
  }
  const books = await fetchAllLibraryPdfs({
    personalFilter, searchQuery: '', pageSize: 1000
  });
  let count = 0;
  for (const book of books) {
    if (isCorrectedPdfBook(book)) count++;
  }
  correctedCountCache = { key, count, at: Date.now() };
  return count;
}

/**
 * Carrega todos os PDFs da Biblioteca cruzados com os resultados persistidos da auditoria off-line.
 */
export async function loadPdfBooksWithAudit({
  personalFilter = '',
  searchQuery = ''
} = {}) {
  ensureNativeAuditHooks();
  const [books, auditRes] = await Promise.all([
    fetchAllLibraryPdfs({ personalFilter, searchQuery }),
    listPdfAuditStatuses('all').catch(() => ({ ok: false, items: [] }))
  ]);

  const auditMap = new Map();
  const auditItems = Array.isArray(auditRes && auditRes.items) ? auditRes.items : [];
  for (const a of auditItems) {
    if (a && a.path) {
      auditMap.set(normalizePdfPathKey(a.path), a);
    }
  }

  const counts = {
    totalPdfs: books.length,
    ready: 0,
    digital: 0,
    ocrCached: 0,
    needsOcr: 0,
    needsAi: 0,
    needsLocal: 0,
    localQueue: 0,
    manualEligible: 0,
    algorithmAttempted: 0,
    unchecked: 0,
    pendingRotationCheck: 0,
    pendingLayoutCheck: 0,
    pendingAuditTotal: 0,
    hasSpread: 0,
    needsRotation: 0,
    needsLayoutFix: 0,
    stage1RotatedSpread: 0,
    stage2DoublePages: 0,
    stage3NativeOcr: 0,
    separatorQueue: 0,
    separatorOnlyQueue: 0,
    partialCorrection: 0,
    uncertainSpread: 0,
    singleVertical: 0,
    correctedBooks: 0,
    correctedBooksInFilter: 0,
    reviewedApproved: 0
  };
  const reviewedMap = getPdfReviewedBadgeMap();

  const merged = books.map((book) => {
    const audit = auditMap.get(normalizePdfPathKey(book.path)) || null;
    const cls = classifyPdfAudit(book, audit);
    const status = cls.ocrStatus;

    if (status === 'digital') counts.digital++;
    else if (status === 'ocr_cached') counts.ocrCached++;
    else if (status === 'needs_ocr') counts.needsOcr++;
    else if (status === 'unchecked') counts.unchecked++;
    if (cls.ready) counts.ready++;
    if (cls.pendingLayoutCheck) {
      counts.pendingLayoutCheck++;
      counts.pendingRotationCheck++;
    }
    if (cls.hasSpreadPages) counts.hasSpread++;
    if (cls.needsRotation) counts.needsRotation++;
    if (cls.needsLayoutFix) counts.needsLayoutFix++;
    if (cls.stage1RotatedSpread) counts.stage1RotatedSpread++;
    if (cls.stage2DoublePages) counts.stage2DoublePages++;
    if (cls.stage3NativeOcr) counts.stage3NativeOcr++;
    if (cls.separatorQueue) counts.separatorQueue++;
    if (cls.separatorOnlyQueue) counts.separatorOnlyQueue++;
    if (cls.partialCorrection) counts.partialCorrection++;
    if (cls.uncertainSpreadPagesCount > 0) counts.uncertainSpread++;
    if (cls.singleVerticalPagesCount > 0) counts.singleVertical++;
    if (cls.localQueue) counts.localQueue++;
    if (cls.manualEligible) counts.manualEligible++;
    if (cls.algorithmAttempted) counts.algorithmAttempted++;
    // Fila local inclui livro com dupla + sem OCR: a correção local faz
    // 1→2→3; separador sozinho nesse caso geraria parcial sem texto.
    if (cls.localQueue) {
      counts.needsLocal++;
      counts.needsAi++; // compatibilidade com a UI atual (fila local)
    }
    // Revisor: somente livros já corrigidos pelo app, nunca o acervo todo.
    if (isCorrectedPdfBook(book)) counts.correctedBooksInFilter++;
    if (getPdfReviewedBadge(book.path, reviewedMap)) counts.reviewedApproved++;

    return {
      ...book,
      audit,
      ...cls,
      isCorrectedBook: isCorrectedPdfBook(book),
      reviewedApproved: Boolean(getPdfReviewedBadge(book.path, reviewedMap)),
      failedPages: cls.failedPages,
      auditPageCount: Number(audit && audit.pageCount) || Number(book.totalPages) || 0,
      sheetReportSummary: cleanStatusMsg(audit && audit.sheetReportSummary, ''),
      auditNote: (() => {
        const note = cleanStatusMsg(audit && audit.note,
          'A última tentativa neste livro falhou. Tente de novo; se repetir, use Editar manualmente.');
        // Nota antiga de "sucesso" não apresenta parcial como completo;
        // nota antiga de "não concluída/parcial" também não contradiz
        // livro já pronto nas três etapas.
        if (cls.ready && !cls.partialCorrection &&
            /(não conclu|nao conclu|correção parcial|correcao parcial)/i.test(note)) {
          return 'Última correção completa: o livro passou nas etapas 1 a 3.';
        }
        return cls.partialCorrection && !/parcial/i.test(note)
          ? `Correção parcial — ainda não está pronto. ${note}`.trim()
          : note;
      })()
    };
  });

  counts.pendingAuditTotal = counts.unchecked + counts.pendingLayoutCheck;
  // Sem busca de texto, a própria lista já é o total; com busca, o total
  // vem da contagem cacheada sem texto (aba e botão não oscilam ao digitar).
  if (String(searchQuery || '').trim()) {
    counts.correctedBooks = await countCorrectedBooksTotal(personalFilter)
      .catch(() => counts.correctedBooksInFilter);
  } else {
    counts.correctedBooks = counts.correctedBooksInFilter;
    correctedCountCache = {
      key: `${String(personalFilter || '').trim().toLowerCase()}|` +
        `${jobState.catalogMutatedSeq}`,
      count: counts.correctedBooks,
      at: Date.now()
    };
  }
  return { items: merged, counts };
}

// ============================================================================
// 1. VARREDURA OFF-LINE DE AUDITORIA (OCR + TEXTO VERTICAL + PÁGINAS DUPLAS)
// ============================================================================

export async function startOfflinePdfAuditScan({
  personalFilter = '',
  searchQuery = '',
  forceRefresh = false,
  onlyRecheckOld = false
} = {}) {
  ensureNativeAuditHooks();
  if (jobState.running) return false;
  if (!isPdfGeometryAvailable()) {
    eventBus.emit(EVENTS.TOAST, 'A auditoria off-line de PDFs está disponível apenas no APK Android instalado.');
    return false;
  }

  const { items } = await loadPdfBooksWithAudit({ personalFilter, searchQuery });
  let queue;
  let forceFlag = Boolean(forceRefresh);

  if (onlyRecheckOld) {
    queue = items.filter((b) => b.pendingLayoutCheck);
    forceFlag = true;
  } else if (forceRefresh) {
    queue = items.slice();
  } else {
    const oldPending = items.filter((b) => b.pendingLayoutCheck);
    const brandNew = items.filter((b) => !b.audit || b.ocrStatus === 'unchecked');
    queue = [...oldPending, ...brandNew];
  }

  if (!queue.length) {
    eventBus.emit(EVENTS.TOAST, 'Todos os PDFs deste filtro já foram verificados. Use "Reverificar todos" se quiser reanalisar.');
    return false;
  }

  const taskTitle = forceRefresh
    ? 'Reverificar PDFs (Texto Vertical & Duplas)'
    : (onlyRecheckOld ? 'Reverificar etapas 1-3 (PDFs)' : 'Etapas 1-3: folha girada, duplas e OCR nativo');

  if (isNativePdfAuditAvailable()) {
    const nativeItems = queue.map((book, idx) => ({
      path: String(book.path || ''),
      title: String(book.title || book.fileName || `PDF ${idx + 1}`),
      forceRefresh: Boolean(forceFlag || !book.layoutChecked),
      pageCount: Number(book.auditPageCount) || 0
    }));

    try {
      const startRes = await startNativePdfAudit({
        title: taskTitle,
        items: nativeItems
      });

      if (startRes && startRes.alreadyRunning && startRes.snapshot) {
        applyNativeAuditSnapshot(startRes.snapshot, { fromManualSync: true });
        return true;
      }

      if (startRes && startRes.started) {
        lastNativeUpdateSeqSeen = 0;
        jobState.running = true;
        jobState.paused = false;
        jobState.mode = 'audit';
        jobState.done = 0;
        jobState.target = queue.length;
        jobState.ok = 0;
        jobState.skipped = 0;
        jobState.needsLocalCount = 0;
        jobState.errors = 0;
        jobState.currentTitle = '';
        jobState.statusMsg = forceRefresh
          ? 'Reverificando as etapas 1-3 em 2º plano (0 tokens)...'
          : 'Iniciando as etapas 1-3 em 2º plano (continua com tela desligada)...';
        jobState.activeInstance = 'free';
        jobState.sessionTokens = 0;
        jobState.recentLogs = [];

        ensureNativeAuditBgTaskAttached(taskTitle, queue.length);
        notifyJobListeners();
        promptBatteryExemptionOnceIfNeeded(queue.length);
        return true;
      }
    } catch (nativeErr) {
      appLogger.warn('PDF_AUDIT', 'Fallback para auditoria JS após falha ao iniciar worker nativo', nativeErr);
    }
  }

  // Fallback JS
  jobState.running = true;
  jobState.paused = false;
  jobState.mode = 'audit';
  jobState.done = 0;
  jobState.target = queue.length;
  jobState.ok = 0;
  jobState.skipped = 0;
  jobState.needsLocalCount = 0;
  jobState.errors = 0;
  jobState.currentTitle = '';
  jobState.statusMsg = forceRefresh
    ? 'Reverificando as etapas 1-3 (0 tokens)...'
    : 'Iniciando as etapas 1-3: folha girada, duplas e OCR nativo (0 tokens)...';
  jobState.activeInstance = 'free';
  jobState.sessionTokens = 0;
  jobState.recentLogs = [];

  const bgTask = startBackgroundTask({
    title: taskTitle,
    kind: 'pdf_ocr_audit',
    instance: 'free',
    total: queue.length,
    detail: 'Etapa 1 folha dupla girada • Etapa 2 páginas duplas • Etapa 3 OCR nativo (0 tokens)...',
    canPause: true,
    onPause: () => {
      jobState.paused = true;
      jobState.statusMsg = 'Auditoria off-line pausada.';
      notifyJobListeners();
    },
    onResume: () => {
      jobState.paused = false;
      jobState.statusMsg = 'Retomando auditoria off-line...';
      notifyJobListeners();
    },
    onStop: () => {
      jobState.running = false;
      jobState.paused = false;
      jobState.statusMsg = `Auditoria parada em ${jobState.done}/${jobState.target}.`;
      jobState.currentTitle = '';
      activeBgTask = null;
      notifyJobListeners();
    }
  });

  activeBgTask = bgTask;
  notifyJobListeners();

  (async () => {
    let foundVertical = 0;
    let foundSpreads = 0;
    try {
      for (let i = 0; i < queue.length; i++) {
        await bgTask.waitIfPaused();
        if (bgTask.isStopped()) break;

        const book = queue[i];
        const title = book.title || book.fileName || `PDF ${i + 1}`;
        const shouldForce = forceFlag || !book.layoutChecked;

        jobState.currentTitle = title;
        jobState.statusMsg = `Verificando ${i + 1}/${queue.length} (etapas 1-3 • 0 tokens)...`;
        bgTask.update({
          done: i,
          total: queue.length,
          currentItem: title,
          detail: jobState.statusMsg
        });
        notifyJobListeners();

        try {
          const res = await withFileTimeout(
            auditPdfOffline(book.path, { forceRefresh: shouldForce }),
            AUDIT_FILE_TIMEOUT_MS,
            `auditoria de "${title}"`
          );
          const st = (res && res.ocrStatus) || 'unknown';
          const cls = classifyPdfAudit(book, res);
          const needsRot = cls.needsRotation;
          const hasSpread = cls.hasSpreadPages;
          jobState.ok++;
          if (cls.localQueue) jobState.needsLocalCount++;
          if (cls.stage1RotatedSpread) foundVertical++;
          if (cls.stage2DoublePages) foundSpreads++;

          recordLiveAuditUpdate(book.path, {
            ocrStatus: st,
            hasSpreadPages: hasSpread,
            spreadPagesCount: Number(res && res.spreadPagesCount) || 0,
            needsRotation: needsRot,
            rotatedPagesCount: cls.rotatedPagesCount,
            rotationChecked: true,
            layoutAuditVersion: cls.layoutAuditVersion,
            layoutChecked: cls.layoutChecked,
            normalSpreadPagesCount: cls.normalSpreadPagesCount,
            rotatedSpreadPagesCount: cls.rotatedSpreadPagesCount,
            singleVerticalPagesCount: cls.singleVerticalPagesCount,
            uncertainSpreadPagesCount: cls.uncertainSpreadPagesCount,
            failedPages: Number(res && res.failedPages) || 0,
            pageCount: Number(res && res.pageCount) || book.auditPageCount || 0,
            complete: cls.correctionComplete,
            partial: cls.partialCorrection,
            remainingSpreadSheets: cls.remainingSpreadSheetsMeasured
              ? cls.remainingSpreadSheets : null,
            remainingRotatedSheets: cls.remainingSpreadSheetsMeasured
              ? cls.remainingRotatedSheets : null,
            remainingLandscapePages: cls.remainingLandscapePages,
            pagesWithoutText: cls.pagesWithoutText,
            textLayerPages: cls.textLayerPages,
            pagesOcred: cls.pagesOcred,
            manualEligible: cls.manualEligible,
            algorithmAttempted: cls.algorithmAttempted,
            localAttempts: cls.localAttempts,
            localLastResult: cls.localLastResult,
            note: cleanStatusMsg(res && res.note, AUDIT_FAILED_MSG)
          });

          const labelMap = {
            digital: 'Digital OK',
            ocr_cached: 'OCR Local OK',
            needs_ocr: 'Precisa OCR',
            needs_local: 'Correção local'
          };
          const tags = [labelMap[st] || st];
          if (cls.rotatedSpreadPagesCount > 0) tags.push(`Etapa 1: ${cls.rotatedSpreadPagesCount} folha(s) dupla(s) girada(s)`);
          if (cls.normalSpreadPagesCount > 0) tags.push(`Etapa 2: ${cls.normalSpreadPagesCount} folha(s) dupla(s) deitada(s)`);
          if (cls.uncertainSpreadPagesCount > 0) tags.push(`${cls.uncertainSpreadPagesCount} folha(s) duvidosa(s) sem cortar`);
          if (cls.singleVerticalPagesCount > 0) tags.push(`${cls.singleVerticalPagesCount} pág. simples vertical(is) sem virar`);
          if (cls.partialCorrection) tags.push('correção parcial anterior — ainda não está pronto');
          if (cls.missingTextLayer) tags.push('sem camada de texto (etapa 3 pendente)');
          pushJobLog({
            ok: st !== 'needs_local',
            title,
            detail: tags.join(' • ')
          });
        } catch (err) {
          jobState.errors++;
          jobState.needsLocalCount++;
          const errMsg = sanitizeUserMessage(err, { fallback: AUDIT_FAILED_MSG });
          const errNote = errMsg;
          await markPdfAuditStatus(book.path, {
            ocrStatus: 'needs_local',
            note: errNote,
            clearRotation: true
          }).catch(() => null);
          recordLiveAuditUpdate(book.path, {
            ocrStatus: 'needs_local',
            hasSpreadPages: false,
            spreadPagesCount: 0,
            needsRotation: false,
            rotatedPagesCount: 0,
            rotationChecked: true,
            layoutAuditVersion: Number(book.layoutAuditVersion) || 0,
            layoutChecked: false,
            normalSpreadPagesCount: 0,
            rotatedSpreadPagesCount: 0,
            singleVerticalPagesCount: 0,
            uncertainSpreadPagesCount: 0,
            failedPages: 0,
            pageCount: book.auditPageCount || 0,
            note: errNote
          });
          pushJobLog({
            ok: false,
            title,
            detail: errMsg
          });
        }

        jobState.done = i + 1;
        bgTask.update({
          done: jobState.done,
          total: queue.length,
          detail: `${jobState.ok} analisado(s) • ${foundVertical} etapa 1 • ${foundSpreads} etapa 2 • ${jobState.needsLocalCount} p/ correção local`
        });
        notifyJobListeners();
      }

      if (!bgTask.isStopped()) {
        const msg = `Etapas 1-3 concluídas: ${jobState.ok} PDF(s), ${foundVertical} com folha dupla girada, ${foundSpreads} com páginas duplas, ${jobState.needsLocalCount} p/ correção local.`;
        jobState.running = false;
        jobState.paused = false;
        jobState.currentTitle = '';
        jobState.statusMsg = msg;
        activeBgTask = null;
        bgTask.finish(msg);
        eventBus.emit(EVENTS.TOAST, msg);
        notifyJobListeners();
      }
    } catch (err) {
      if (err && err.code === 'ABORTED') {
        jobState.running = false;
        jobState.paused = false;
        jobState.currentTitle = '';
        jobState.statusMsg = `Auditoria parada em ${jobState.done}/${jobState.target}.`;
        activeBgTask = null;
        notifyJobListeners();
        return;
      }
      const msg = sanitizeUserMessage(err, {
        fallback: 'Erro na auditoria off-line de PDFs. Tente de novo; os livros pendentes continuam na fila.'
      });
      jobState.running = false;
      jobState.paused = false;
      jobState.currentTitle = '';
      jobState.statusMsg = msg;
      activeBgTask = null;
      bgTask.fail(msg);
      eventBus.emit(EVENTS.TOAST, msg);
      notifyJobListeners();
    }
  })();

  return true;
}

// ============================================================================
// 2. ETAPAS 1 E 2 — SEPARADOR CONSERVADOR DE PÁGINAS DUPLAS CONFIRMADAS
// Etapa 1: folha dupla girada na vertical (girar primeiro).
// Etapa 2: separar esquerda/direita depois da confirmação das duas metades.
// Página simples com texto vertical nunca é virada nem cortada. Folha
// duvidosa fica inteira e vai para correção local/manual (etapa 3/dúvida).
// ============================================================================

const SINGLE_VERTICAL_MSG =
  'Página simples com texto na vertical não é virada automaticamente. ' +
  'A etapa 1 trata somente folha dupla girada: girar primeiro e separar depois.';

export async function startOfflineOcrBatch(options = {}) {
  // Etapa 3 local: OCR off-line com camada invisível, sem enviar para IA.
  return startLocalCorrectionBatch(options);
}

export async function startFixVerticalTextBatch() {
  eventBus.emit(EVENTS.TOAST, SINGLE_VERTICAL_MSG);
  return false;
}

function recordSeparatorResult(book, res, summary) {
  const singleVertical = Number(res && res.singleVerticalPages) || 0;
  recordCorrectionUpdate(book, res, summary, { operation: 'separator' });
  // Anterior melhor mantida é arquivo válido entregue (contagens dela),
  // nunca "não gerou" com pendência antiga do original.
  const created = Boolean((res && res.created) ||
    (summary && summary.keptPreviousBetter));
  const complete = Boolean(summary && summary.complete);
  const remaining = created ? (summary.remainingSpreadSheets || 0)
    : (Number(book.spreadPagesCount) || 0);
  const remainingRotated = created
    ? Math.min(remaining, summary.remainingRotatedSheets || 0)
    : (Number(book.rotatedSpreadPagesCount) || 0);
  const uncertain = created ? (summary.uncertainSpreadPages || 0)
    : (Number(book.uncertainSpreadPagesCount) || 0);
  // Estado só zera pendência com veredito completo. Parcial mantém
  // folhas restantes/dúvida e etapa 3 pendente nas filas: o livro não
  // vira pronto e o original não some como completo.
  const needsText = Boolean(book.needsLocalText || book.stage3NativeOcr ||
    (summary && (summary.needsStage3 || summary.missingTextLayer)));
  recordLiveAuditUpdate(book.path, {
    ocrStatus: complete
      ? (needsText ? 'ocr_cached' : (book.ocrStatus || 'digital'))
      : (needsText
        ? (book.ocrStatus === 'needs_ocr' ? 'needs_ocr' : 'needs_local')
        : (book.ocrStatus || 'digital')),
    hasSpreadPages: remaining > 0,
    spreadPagesCount: remaining,
    needsRotation: remainingRotated > 0,
    rotatedPagesCount: remainingRotated,
    rotationChecked: true,
    layoutAuditVersion: complete
      ? CURRENT_LAYOUT_AUDIT_VERSION
      : (Number(book.layoutAuditVersion) || 0),
    layoutChecked: complete,
    normalSpreadPagesCount: Math.max(0, remaining - remainingRotated),
    rotatedSpreadPagesCount: remainingRotated,
    singleVerticalPagesCount: singleVertical ||
      (Number(book.singleVerticalPagesCount) || 0),
    uncertainSpreadPagesCount: uncertain,
    failedPages: created
      ? (summary.failedPages || 0)
      : (Number(book.failedPages) || 0),
    pageCount: Number(book.auditPageCount) || Number(res && res.originalPages) || 0,
    localAttempts: Number(book.localAttempts) || 0,
    localLastResult: complete ? 'completed' : (created ? 'partial' : 'failed'),
    localLastAt: Date.now(),
    manualEligible: Boolean(summary && summary.manualEligible),
    algorithmAttempted: true,
    complete: created ? complete : null,
    partial: Boolean(summary && summary.partial),
    remainingSpreadSheets: remaining,
    remainingRotatedSheets: remainingRotated,
    remainingLandscapePages: summary
      ? summary.remainingLandscapePages : null,
    pagesWithoutText: summary ? summary.pagesWithoutText : null,
    keptPreviousBetter: Boolean(summary && summary.keptPreviousBetter),
    textLayerPages: summary ? summary.textLayerPages : null,
    pagesOcred: summary ? summary.pagesOcred : null,
    sheetReportSummary: summary ? summary.sheetReportSummary : '',
    attemptsUsed: summary ? summary.attemptsUsed : 0,
    attemptsReport: summary ? summary.attemptsReport : [],
    replacedPreviousCount: summary ? summary.replacedPreviousCount : 0,
    previousDeletionFailures: summary
      ? summary.previousDeletionFailures : [],
    outputPath: summary ? summary.outputPath : '',
    // Nota do cartão é a versão própria dele; log leva o relato inteiro
    // e a barra o veredito curto — a mesma frase não aparece três vezes.
    note: cleanStatusMsg(summary && summary.noteReport, created
      ? 'Correção parcial — ainda não está pronto. O original continua visível.'
      : SEPARATOR_FAILED_MSG)
  });
}

async function runSeparatorForBook(book, { rightToLeft = false } = {}) {
  const res = await splitDoublePagesToNewPdf(book.path, {
    rightToLeft,
    outputDir: getEffectivePdfOutputDir(),
    categoryPath: book.categoryPath || '',
    // Etapa 3 obrigatória sem texto nativo: flag explícita ao nativo e
    // ao validador JS, para separador sozinho não entregar "pronto".
    needsOcr: Boolean(book.needsLocalText || book.stage3NativeOcr ||
      book.missingTextLayer),
    ocrStatus: book.ocrStatus || '',
    expectedSpreadSheets: Number(book.spreadPagesCount) || 0,
    expectedRotatedSheets: Number(book.rotatedSpreadPagesCount) || 0,
    onProgress: (data) => {
      const stage = formatAttemptProgress(data,
        'confirmando e separando páginas duplas');
      jobState.currentPage = Number(data && data.page) || 0;
      jobState.currentBookPages = Number(data && data.totalPages) || 0;
      jobState.statusMsg = `Etapas 1-2: ${stage}`;
      notifyProgressThrottled(jobState.statusMsg);
    }
  });
  let summary = correctionSummaryOf(book, res, 'separator');
  summary = await validateGeneratedPdf(book, res, summary);
  recordSeparatorResult(book, res, summary);
  pushSummaryLog(book.title || book.fileName || 'PDF', summary, res,
    summary && summary.partial
      ? 'Correção parcial — ainda não está pronto. O original continua visível.'
      : SEPARATOR_FAILED_MSG);
  return res;
}

export async function startSpreadSeparatorForBook(book, { rightToLeft = false } = {}) {
  if (!book || !book.path || jobState.running) return false;
  // Livro sem texto: separar sozinho gerava PDF sem camada de texto
  // (caso real Resenha). A ação individual agora faz 1→2→3 completa.
  if (book.needsLocalText || book.stage3NativeOcr || book.missingTextLayer) {
    return startLocalCorrectionForBook(book, { rightToLeft });
  }
  if (!book.separatorQueue) {
    eventBus.emit(EVENTS.TOAST,
      'Este livro não tem folha dupla confirmada para separar. Folha duvidosa não é cortada; use a correção local/manual.');
    return false;
  }
  const title = book.title || book.fileName || 'PDF';
  const bgTask = beginLocalCorrectionJob({
    title: `Etapas 1-2: separar duplas de ${title}`,
    total: 1,
    detail: `Etapas 1-2: confirmando e separando páginas duplas de "${title}"...`,
    kind: 'pdf_split_spreads',
    pauseMsg: 'Separador de páginas duplas pausado (vale entre páginas).',
    resumeMsg: 'Retomando o separador de páginas duplas...',
    stopMsg: 'Separador parado. O arquivo anterior e o original foram mantidos.'
  });
  jobState.mode = 'split_spreads_batch';
  jobState.currentTitle = title;
  notifyJobListeners();
  try {
    const res = await runSeparatorForBook(book, { rightToLeft });
    jobState.done = 1;
    jobState.ok = res && res.complete ? 1 : 0;
    if (res && res.partial) jobState.needsLocalCount = 1;
    bgTask.update({ done: 1, total: 1 });
    if (bgTask.isStopped()) return true;
    finishLocalCorrectionJob(bgTask, sanitizeUserMessage(
      res && (res.shortMessage || res.message), {
        fallback: res && res.partial
          ? 'Correção parcial — ainda não está pronto. O original continua visível.'
          : SEPARATOR_FAILED_MSG
      }));
    return true;
  } catch (err) {
    if (isLocalStoppedError(err) || (err && err.code === 'ABORTED')) {
      jobState.running = false;
      jobState.paused = false;
      jobState.currentTitle = '';
      jobState.statusMsg =
        'Separador interrompido. O arquivo anterior e o original foram mantidos.';
      activeBgTask = null;
      notifyJobListeners();
      return false;
    }
    jobState.errors = 1;
    jobState.done = 1;
    const errMsg = sanitizeUserMessage(err, { fallback: SEPARATOR_FAILED_MSG });
    recordPreservedBookNote(book,
      `${errMsg} O arquivo anterior e o original foram mantidos; ` +
      'tente de novo ou use Editar manualmente.');
    pushJobLog({ level: 'err', title, detail: errMsg });
    finishLocalCorrectionJob(bgTask, errMsg, { failed: true });
    return false;
  }
}

export async function startSpreadSeparatorBatch({
  books = [],
  personalFilter = '',
  searchQuery = '',
  limit = 10,
  rightToLeft = false
} = {}) {
  if (jobState.running) return false;
  let queue = Array.isArray(books) && books.length ? books.slice() : [];
  if (!queue.length) {
    const loaded = await loadPdfBooksWithAudit({ personalFilter, searchQuery });
    queue = loaded.items.filter((b) => b.separatorOnlyQueue);
    const numericLimit = Number(limit);
    const isContinuous = numericLimit === 0 || limit === 'continuous' || limit === 'all';
    if (!isContinuous) {
      queue = queue.slice(0, Math.max(1, Math.min(200, numericLimit || 10)));
    }
  } else {
    queue = queue.filter((b) => b && b.separatorOnlyQueue);
  }
  if (!queue.length) {
    eventBus.emit(EVENTS.TOAST,
      'Nenhum livro só para separar neste filtro. Livro com folha dupla e sem OCR vai para a correção local (etapas 1 a 3), porque separar sozinho geraria PDF sem texto.');
    return false;
  }

  const bgTask = startBackgroundTask({
    title: 'Etapas 1-2: separar páginas duplas confirmadas',
    kind: 'pdf_split_spreads',
    instance: 'free',
    total: queue.length,
    detail: 'Girando folha dupla girada primeiro e separando somente folhas confirmadas...',
    canPause: true,
    onPause: () => {
      jobState.paused = true;
      jobState.statusMsg = 'Separador de páginas duplas pausado (vale entre páginas).';
      controlLocalPdfCorrection('pause').catch(() => {});
      notifyJobListeners();
    },
    onResume: () => {
      jobState.paused = false;
      jobState.statusMsg = 'Separador de páginas duplas retomado.';
      controlLocalPdfCorrection('resume').catch(() => {});
      notifyJobListeners();
    },
    onStop: () => {
      jobState.running = false;
      jobState.paused = false;
      jobState.statusMsg = `Separador parado em ${jobState.done}/${jobState.target}. ` +
        'Os arquivos anteriores foram mantidos.';
      jobState.currentTitle = '';
      controlLocalPdfCorrection('stop').catch(() => {});
      activeBgTask = null;
      notifyJobListeners();
    }
  });
  activeBgTask = bgTask;
  jobState.running = true;
  jobState.paused = false;
  jobState.mode = 'split_spreads_batch';
  jobState.done = 0;
  jobState.target = queue.length;
  jobState.ok = 0;
  jobState.errors = 0;
  jobState.needsLocalCount = 0;
  jobState.currentTitle = '';
  jobState.statusMsg = `Etapas 1-2: separando ${queue.length} livro(s) com folha dupla confirmada...`;
  notifyJobListeners();

  (async () => {
    let created = 0;
    let partialBooks = 0;
    let uncertainBooks = 0;
    let keptPrevious = 0;
    let replacedPrevious = 0;
    let deletionFailures = 0;
    try {
      for (let i = 0; i < queue.length; i++) {
        await bgTask.waitIfPaused();
        if (bgTask.isStopped()) break;
        const book = queue[i];
        const title = book.title || book.fileName || `PDF ${i + 1}`;
        jobState.currentTitle = title;
        jobState.statusMsg = `Etapas 1-2: livro ${i + 1}/${queue.length} — ${title}`;
        bgTask.update({
          done: i,
          total: queue.length,
          currentItem: title,
          detail: jobState.statusMsg
        });
        notifyJobListeners();
        try {
          const res = await runSeparatorForBook(book, { rightToLeft });
          if (res && res.complete) {
            created++;
            jobState.ok++;
          }
          if (res && res.partial) {
            partialBooks++;
            jobState.needsLocalCount++;
          }
          if (Number(res && res.uncertainSpreadPages) > 0) {
            uncertainBooks++;
          }
          replacedPrevious += Number(res && res.replacedPreviousCount) || 0;
          deletionFailures += Array.isArray(res && res.previousDeletionFailures)
            ? res.previousDeletionFailures.length : 0;
          if (res && res.keptPreviousBetter) keptPrevious++;
          // Log por livro já foi registrado em runSeparatorForBook:
          // não repetir a mesma linha aqui.
        } catch (err) {
          if (err && err.code === 'ABORTED') throw err;
          jobState.errors++;
          const errMsg = sanitizeUserMessage(err,
            { fallback: SEPARATOR_FAILED_MSG });
          recordPreservedBookNote(book,
            `${errMsg} O arquivo anterior e o original foram mantidos; ` +
            'tente de novo ou use Editar manualmente.');
          pushJobLog({ level: 'err', title, detail: errMsg });
        }
        jobState.done = i + 1;
        bgTask.update({
          done: jobState.done,
          total: queue.length,
          detail: `${created} completo(s) • ${partialBooks} parcial(is) • ${uncertainBooks} com dúvida • ${jobState.errors} erro(s)`
        });
        notifyJobListeners();
      }
      if (bgTask.isStopped()) return;
      const msg = `Etapas 1-2 concluídas: ${created}/${queue.length} livro(s) completo(s)` +
        (partialBooks ? `, ${partialBooks} parcial(is) — ainda não pronto(s), original visível, para correção local/manual` : '') +
        (uncertainBooks ? `, ${uncertainBooks} com folha duvidosa mantida inteira` : '') +
        (keptPrevious ? `, ${keptPrevious} com a versão anterior melhor mantida (nova pior descartada)` : '') +
        (replacedPrevious ? `, ${replacedPrevious} versão(ões) anterior(es) excluída(s)` : '') +
        (deletionFailures ? `, ${deletionFailures} versão(ões) anterior(es) NÃO excluída(s) — continuam no aparelho e podem aparecer duplicadas` : '') +
        (jobState.errors ? `, ${jobState.errors} erro(s)` : '') + '.';
      jobState.running = false;
      jobState.paused = false;
      jobState.currentTitle = '';
      jobState.statusMsg = msg;
      activeBgTask = null;
      bgTask.finish(msg);
      eventBus.emit(EVENTS.TOAST, msg);
      notifyJobListeners();
    } catch (err) {
      if (err && err.code === 'ABORTED') {
        jobState.running = false;
        jobState.paused = false;
        jobState.currentTitle = '';
        jobState.statusMsg = `Separador parado em ${jobState.done}/${jobState.target}.`;
        activeBgTask = null;
        notifyJobListeners();
        return;
      }
      const msg = sanitizeUserMessage(err, {
        fallback: 'Erro no separador de páginas duplas. Nenhuma folha foi cortada; tente de novo ou use Editar manualmente.'
      });
      jobState.running = false;
      jobState.paused = false;
      jobState.currentTitle = '';
      jobState.statusMsg = msg;
      activeBgTask = null;
      bgTask.fail(msg);
      eventBus.emit(EVENTS.TOAST, msg);
      notifyJobListeners();
    }
  })();
  return true;
}

export async function startFixOrientationAndSpreadsBatch(options = {}) {
  return startSpreadSeparatorBatch(options);
}

export async function startSplitDoublePagesBatch(options = {}) {
  return startSpreadSeparatorBatch(options);
}

// ============================================================================
// 4. CORREÇÃO 100% LOCAL (SEM IA) — DÚVIDA, SEM OCR E FALHAS DE TEXTO
// Reaproveita a auditoria já feita (livros antes marcados para a IA entram
// direto na fila local, sem reauditar do zero). O nativo separa duplas
// confirmadas e aplica OCR local com camada invisível sobre a imagem
// original, registrando a tentativa: persistindo dúvida/falha, o livro
// fica manualEligible para a UI oferecer a ferramenta manual.
// ============================================================================

function recordLocalCorrectionResult(book, res, summary) {
  recordCorrectionUpdate(book, res, summary, { operation: 'local' });
  const created = Boolean((res && res.created) ||
    (summary && summary.keptPreviousBetter));
  const complete = Boolean(summary && summary.complete);
  const manualEligible = Boolean(summary && summary.manualEligible);
  const remaining = created ? (summary.remainingSpreadSheets || 0)
    : (Number(book.spreadPagesCount) || 0);
  const remainingRotated = created
    ? Math.min(remaining, summary.remainingRotatedSheets || 0)
    : (Number(book.rotatedSpreadPagesCount) || 0);
  const uncertain = created ? (summary.uncertainSpreadPages || 0)
    : (Number(book.uncertainSpreadPagesCount) || 0);
  const needsText = Boolean(book.needsLocalText || book.stage3NativeOcr ||
    (summary && (summary.needsStage3 || summary.missingTextLayer ||
      summary.unconfirmedTextLayer)));
  // "Pronto" só com veredito completo validado (texto presente, nenhuma
  // folha dupla restante/em dúvida). Parcial mantém pendências e filas.
  recordLiveAuditUpdate(book.path, {
    ocrStatus: complete
      ? (book.ocrStatus === 'digital' && !needsText ? 'digital' : 'ocr_cached')
      : (needsText ? 'needs_local'
        : (book.ocrStatus === 'digital' ? 'digital' : 'needs_local')),
    hasSpreadPages: remaining > 0,
    spreadPagesCount: remaining,
    needsRotation: remainingRotated > 0,
    rotatedPagesCount: remainingRotated,
    rotationChecked: true,
    layoutAuditVersion: complete
      ? CURRENT_LAYOUT_AUDIT_VERSION
      : (Number(book.layoutAuditVersion) || 0),
    layoutChecked: complete,
    normalSpreadPagesCount: Math.max(0, remaining - remainingRotated),
    rotatedSpreadPagesCount: remainingRotated,
    singleVerticalPagesCount: Number(book.singleVerticalPagesCount) || 0,
    uncertainSpreadPagesCount: uncertain,
    failedPages: created
      ? (summary.failedPages || 0)
      : (Number(book.failedPages) || 0),
    pageCount: Number(book.auditPageCount) || Number(res && res.originalPages) || 0,
    localAttempts: (Number(book.localAttempts) || 0) + 1,
    localLastResult: complete ? 'completed' : (created ? 'partial' : 'failed'),
    localLastAt: Date.now(),
    manualEligible,
    algorithmAttempted: true,
    complete: created ? complete : null,
    partial: Boolean(summary && summary.partial),
    remainingSpreadSheets: remaining,
    remainingRotatedSheets: remainingRotated,
    remainingLandscapePages: summary
      ? summary.remainingLandscapePages : null,
    pagesWithoutText: summary ? summary.pagesWithoutText : null,
    keptPreviousBetter: Boolean(summary && summary.keptPreviousBetter),
    textLayerPages: summary ? summary.textLayerPages : null,
    pagesOcred: summary ? summary.pagesOcred : null,
    sheetReportSummary: summary ? summary.sheetReportSummary : '',
    attemptsUsed: summary ? summary.attemptsUsed : 0,
    attemptsReport: summary ? summary.attemptsReport : [],
    replacedPreviousCount: summary ? summary.replacedPreviousCount : 0,
    previousDeletionFailures: summary
      ? summary.previousDeletionFailures : [],
    outputPath: summary ? summary.outputPath : '',
    note: cleanStatusMsg(summary && summary.noteReport, complete
      ? 'Correção completa. O original foi preservado.'
      : (created
        ? 'Correção parcial — ainda não está pronto. O original continua visível.'
        : LOCAL_CORRECTION_FAILED_MSG))
  });
}

async function runLocalCorrectionForBook(book, bgTask, { bookLabel = '', rightToLeft = false } = {}) {
  const title = book.title || book.fileName || 'PDF';
  const res = await correctPdfLocally(book, {
    rightToLeft,
    outputDir: getEffectivePdfOutputDir(),
    categoryPath: book.categoryPath || '',
    needsOcr: Boolean(book.needsLocalText || book.stage3NativeOcr ||
      book.missingTextLayer),
    ocrStatus: book.ocrStatus || '',
    expectedSpreadSheets: Number(book.spreadPagesCount) || 0,
    expectedRotatedSheets: Number(book.rotatedSpreadPagesCount) || 0,
    uncertainSpreadPages: Number(book.uncertainSpreadPagesCount) || 0,
    failedPages: Number(book.failedPages) || 0,
    onProgress: (data) => {
      const page = Number(data && data.page) || 0;
      const totalPages = Number(data && data.totalPages) || 0;
      const stage = formatAttemptProgress(data,
        'processando uma folha deste livro');
      jobState.currentPage = page;
      jobState.currentBookPages = totalPages;
      jobState.statusMsg = `Correção local${bookLabel ? ` • ${bookLabel}` : ''}: ${stage || title}`;
      bgTask.update({
        currentItem: totalPages > 0 ? `${title} • Pág. ${page}/${totalPages}` : title,
        detail: jobState.statusMsg
      });
      notifyProgressThrottled(jobState.statusMsg);
    }
  });
  let summary = correctionSummaryOf(book, res, 'local');
  summary = await validateGeneratedPdf(book, res, summary);
  recordLocalCorrectionResult(book, res, summary);
  pushSummaryLog(title, summary, res,
    summary && summary.partial
      ? 'Correção parcial — ainda não está pronto. O original continua visível.'
      : LOCAL_CORRECTION_FAILED_MSG);
  return res;
}

function beginLocalCorrectionJob({
  title, total, detail, kind = 'pdf_local_correction',
  pauseMsg = 'Correção local pausada (vale entre páginas).',
  resumeMsg = 'Retomando correção local...',
  stopMsg = null,
  mode = 'local_correction',
  // OCR por IA opcional pausa/para entre páginas no JS; não há trabalho
  // pesado nativo para controlar (a aplicação local é uma chamada só).
  controlNative = true
}) {
  jobState.running = true;
  jobState.paused = false;
  jobState.mode = mode;
  jobState.done = 0;
  jobState.target = total;
  jobState.ok = 0;
  jobState.skipped = 0;
  jobState.needsLocalCount = 0;
  jobState.errors = 0;
  jobState.currentTitle = '';
  jobState.currentPage = 0;
  jobState.currentBookPages = 0;
  jobState.statusMsg = detail;
  jobState.activeInstance = 'free';
  jobState.sessionTokens = 0;
  jobState.recentLogs = [];

  const bgTask = startBackgroundTask({
    title,
    kind,
    instance: 'free',
    total,
    detail,
    canPause: true,
    onPause: () => {
      jobState.paused = true;
      jobState.statusMsg = pauseMsg;
      if (controlNative) controlLocalPdfCorrection('pause').catch(() => {});
      notifyJobListeners();
    },
    onResume: () => {
      jobState.paused = false;
      jobState.statusMsg = resumeMsg;
      if (controlNative) controlLocalPdfCorrection('resume').catch(() => {});
      notifyJobListeners();
    },
    onStop: () => {
      jobState.running = false;
      jobState.paused = false;
      jobState.statusMsg = stopMsg ||
        `Correção local parada em ${jobState.done}/${jobState.target}. ` +
        'O arquivo anterior foi mantido.';
      jobState.currentTitle = '';
      if (controlNative) controlLocalPdfCorrection('stop').catch(() => {});
      activeBgTask = null;
      notifyJobListeners();
    }
  });
  activeBgTask = bgTask;
  notifyJobListeners();
  return bgTask;
}

function finishLocalCorrectionJob(bgTask, rawMsg, { failed = false } = {}) {
  const msg = sanitizeUserMessage(rawMsg, {
    fallback: failed ? LOCAL_CORRECTION_FAILED_MSG : 'Correção local concluída.'
  });
  jobState.running = false;
  jobState.paused = false;
  jobState.currentTitle = '';
  jobState.currentPage = 0;
  jobState.currentBookPages = 0;
  jobState.statusMsg = msg;
  activeBgTask = null;
  if (failed) bgTask.fail(msg);
  else bgTask.finish(msg);
  eventBus.emit(EVENTS.TOAST, msg);
  notifyJobListeners();
}

function isLocalStoppedError(err) {
  return Boolean(err && String(err.message || '').startsWith('LOCAL_STOPPED'));
}

/** Correção local de um livro (dúvida/sem OCR/falhas), sem enviar para IA. */
export async function startLocalCorrectionForBook(book, { rightToLeft = false } = {}) {
  if (!book || !book.path || jobState.running) return false;
  const title = book.title || book.fileName || 'PDF';
  const bgTask = beginLocalCorrectionJob({
    title: `Correção local: ${title}`,
    total: 1,
    detail: 'Etapas 1-3 no aparelho: duplas confirmadas + OCR local com camada invisível (sem IA)...'
  });
  jobState.currentTitle = title;
  notifyJobListeners();

  (async () => {
    try {
      const res = await runLocalCorrectionForBook(book, bgTask, { rightToLeft });
      jobState.done = 1;
      jobState.ok = res && res.complete ? 1 : 0;
      if (res && (res.partial || res.manualEligible)) jobState.needsLocalCount = 1;
      bgTask.update({ done: 1, total: 1 });
      if (bgTask.isStopped()) return;
      finishLocalCorrectionJob(bgTask, sanitizeUserMessage(
        res && (res.shortMessage || res.message), {
          fallback: res && res.partial
            ? 'Correção parcial — ainda não está pronto. O original continua visível.'
            : LOCAL_CORRECTION_FAILED_MSG
        }));
    } catch (err) {
      if (isLocalStoppedError(err) || (err && err.code === 'ABORTED')) {
        jobState.running = false;
        jobState.paused = false;
        jobState.currentTitle = '';
        jobState.statusMsg = 'Correção local interrompida. Nenhum arquivo parcial foi entregue.';
        activeBgTask = null;
        notifyJobListeners();
        return;
      }
      jobState.errors = 1;
      jobState.done = 1;
      const errMsg = sanitizeUserMessage(err,
        { fallback: LOCAL_CORRECTION_FAILED_MSG });
      recordPreservedBookNote(book,
        `${errMsg} O arquivo anterior e o original foram mantidos; ` +
        'tente de novo ou use Editar manualmente.');
      pushJobLog({ level: 'err', title, detail: errMsg });
      finishLocalCorrectionJob(bgTask, errMsg, { failed: true });
    }
  })();

  return true;
}

/**
 * Correção local em lote para a fila de dúvida/sem OCR (antes "Enviar p/
 * IA"). `limit` segue o limite de lote da tela (0 = contínuo/todos).
 * Progresso por livro e por página; pausar/parar valem entre páginas e
 * entre livros, em segundo plano sem travar a interface.
 */
export async function startLocalCorrectionBatch({
  books = [],
  personalFilter = '',
  searchQuery = '',
  limit = 10,
  rightToLeft = false
} = {}) {
  if (jobState.running) return false;

  let queue = Array.isArray(books) && books.length ? books.slice() : [];
  if (!queue.length) {
    const loaded = await loadPdfBooksWithAudit({ personalFilter, searchQuery });
    queue = loaded.items.filter((b) => b.localQueue);
    const numericLimit = Number(limit);
    const isContinuous = numericLimit === 0 || limit === 'continuous' || limit === 'all';
    if (!isContinuous) {
      queue = queue.slice(0, Math.max(1, Math.min(200, numericLimit || 10)));
    }
  }

  if (!queue.length) {
    eventBus.emit(EVENTS.TOAST, 'Nenhum PDF aguardando correção local neste filtro.');
    return false;
  }

  const bgTask = beginLocalCorrectionJob({
    title: 'Correção local em lote (sem IA)',
    total: queue.length,
    detail: `Corrigindo ${queue.length} livro(s) no aparelho: duplas confirmadas + OCR local com camada invisível...`
  });

  (async () => {
    let created = 0;
    let partialBooks = 0;
    let manualEligible = 0;
    let keptPrevious = 0;
    let replacedPrevious = 0;
    let deletionFailures = 0;
    try {
      for (let i = 0; i < queue.length; i++) {
        await bgTask.waitIfPaused();
        if (bgTask.isStopped()) break;

        const book = queue[i];
        const title = book.title || book.fileName || `PDF ${i + 1}`;
        jobState.currentTitle = title;
        jobState.currentPage = 0;
        jobState.currentBookPages = Number(book.auditPageCount) || 0;
        jobState.statusMsg = `Correção local: livro ${i + 1}/${queue.length} — ${title}`;
        bgTask.update({
          done: i,
          total: queue.length,
          currentItem: title,
          detail: jobState.statusMsg
        });
        notifyJobListeners();

        try {
          const res = await runLocalCorrectionForBook(book, bgTask, {
            bookLabel: `livro ${i + 1}/${queue.length}`,
            rightToLeft
          });
          if (res && res.complete) {
            created++;
            jobState.ok++;
          }
          if (res && res.partial) {
            partialBooks++;
            jobState.needsLocalCount++;
          }
          if (res && res.manualEligible) {
            manualEligible++;
          }
          if (res && res.keptPreviousBetter) keptPrevious++;
          replacedPrevious += Number(res && res.replacedPreviousCount) || 0;
          deletionFailures += Array.isArray(res && res.previousDeletionFailures)
            ? res.previousDeletionFailures.length : 0;
        } catch (bookErr) {
          if (isLocalStoppedError(bookErr) || (bookErr && bookErr.code === 'ABORTED')) throw bookErr;
          jobState.errors++;
          manualEligible++;
          const errMsg = sanitizeUserMessage(bookErr,
            { fallback: LOCAL_CORRECTION_FAILED_MSG });
          recordPreservedBookNote(book,
            `${errMsg} O arquivo anterior e o original foram mantidos; ` +
            'tente de novo ou use Editar manualmente.');
          pushJobLog({ level: 'err', title, detail: errMsg });
        }

        jobState.done = i + 1;
        bgTask.update({
          done: jobState.done,
          total: queue.length,
          detail: `${created} completo(s) • ${partialBooks} parcial(is) • ${manualEligible} elegível(is) ao manual • ${jobState.errors} erro(s)`
        });
        notifyJobListeners();
      }

      if (bgTask.isStopped()) return;
      finishLocalCorrectionJob(bgTask,
        `Correção local em lote concluída: ${created}/${queue.length} livro(s) completo(s) no aparelho` +
        (partialBooks ? `, ${partialBooks} parcial(is) — ainda não pronto(s), original visível` : '') +
        (manualEligible ? `, ${manualEligible} elegível(is) à ferramenta manual` : '') +
        (keptPrevious ? `, ${keptPrevious} com a versão anterior melhor mantida (nova pior descartada)` : '') +
        (replacedPrevious ? `, ${replacedPrevious} versão(ões) anterior(es) excluída(s)` : '') +
        (deletionFailures ? `, ${deletionFailures} versão(ões) anterior(es) NÃO excluída(s) — continuam no aparelho e podem aparecer duplicadas` : '') +
        (jobState.errors ? `, ${jobState.errors} erro(s)` : '') + '.');
    } catch (err) {
      if (isLocalStoppedError(err) || (err && err.code === 'ABORTED')) {
        jobState.running = false;
        jobState.paused = false;
        jobState.currentTitle = '';
        jobState.statusMsg = `Correção local parada em ${jobState.done}/${jobState.target}. ` +
          'Os arquivos anteriores foram mantidos.';
        activeBgTask = null;
        notifyJobListeners();
        return;
      }
      finishLocalCorrectionJob(bgTask,
        sanitizeUserMessage(err, {
          fallback: 'Erro no lote de correção local. Os livros pendentes continuam na fila; tente de novo.'
        }), { failed: true });
    }
  })();

  return true;
}

// Compatibilidade com a UI atual (outra frente renomeia os botões): os
// nomes antigos agora executam a correção LOCAL, sem enviar nada para IA.
export async function startAiOcrRecoveryForBook(book, options = {}) {
  return startLocalCorrectionForBook(book, options);
}

export async function startAiOcrRecoveryBatch(options = {}) {
  return startLocalCorrectionBatch(options);
}

// ============================================================================
// 4B. OCR POR IA OPCIONAL (GRATUITO, COM CONSENTIMENTO) — EXCEÇÃO §4.7
// Somente livro corrigido/pendente de OCR, somente após consentimento
// explícito na tela e somente créditos gratuitos (trava conferida em
// library-pdf-ai-ocr.js antes de cada página). A IA só analisa a imagem
// e devolve texto/caixas; a camada invisível é aplicada localmente pelo
// serviço/nativo (um corrigido, nunca pior, layout preservado). O
// caminho local acima continua sendo o padrão e não é alterado.
// ============================================================================

const AI_OCR_NO_CONSENT_MSG =
  'OCR por IA não iniciado: sem o seu consentimento na tela, nenhuma ' +
  'página sai do aparelho. A correção local continua sendo o padrão.';
const AI_OCR_NOT_ELIGIBLE_MSG =
  'O OCR por IA opcional é só para livro corrigido ou pendente de OCR. ' +
  'Este livro não está nessa situação; nada foi enviado.';

function aiOcrGateOrToast(consent) {
  if (consent !== true) {
    eventBus.emit(EVENTS.TOAST, AI_OCR_NO_CONSENT_MSG);
    return false;
  }
  const status = getAiOcrFreeStatus();
  if (!status.ok) {
    eventBus.emit(EVENTS.TOAST, cleanStatusMsg(status.reason,
      'Sem chave gratuita disponível: o OCR por IA não envia nada. Configure a chave Free Tier em Configurações → IA ou use a correção local.'));
    return false;
  }
  return true;
}

function recordAiOcrResult(book, res) {
  const native = (res && res.nativeResult) || null;
  const title = book.title || book.fileName || 'PDF';
  if (native && (native.created || native.keptPreviousBetter ||
      native.outputPath)) {
    recordCorrectionUpdate(book, native, null, { operation: 'ai-ocr' });
    const complete = Boolean(res.complete);
    const outputPath = String(native.outputPath || res.outputPath || book.path);
    const pagesWithoutText = native.pagesWithoutText ?? null;
    const remaining = native.remainingLandscapePages ??
      native.remainingSpreadSheets ?? null;
    const needsText = Boolean(pagesWithoutText > 0 ||
      native.textLayerPages === 0 || res.remainingCandidates > 0);
    recordLiveAuditUpdate(outputPath, {
      ocrStatus: complete ? 'ocr_cached'
        : (needsText ? 'needs_local' : (book.ocrStatus || 'ocr_cached')),
      hasSpreadPages: remaining > 0,
      spreadPagesCount: remaining || 0,
      needsRotation: false,
      rotatedPagesCount: 0,
      rotationChecked: true,
      layoutAuditVersion: complete
        ? CURRENT_LAYOUT_AUDIT_VERSION
        : (Number(book.layoutAuditVersion) || 0),
      layoutChecked: complete,
      normalSpreadPagesCount: remaining || 0,
      rotatedSpreadPagesCount: 0,
      singleVerticalPagesCount: Number(book.singleVerticalPagesCount) || 0,
      uncertainSpreadPagesCount: 0,
      failedPages: Number(book.failedPages) || 0,
      pageCount: Number(native.pages) || Number(book.auditPageCount) || 0,
      localAttempts: Number(book.localAttempts) || 0,
      localLastResult: complete ? 'completed' : 'partial',
      localLastAt: Date.now(),
      manualEligible: Boolean(!complete && res.partial),
      algorithmAttempted: true,
      complete,
      partial: Boolean(res.partial),
      remainingSpreadSheets: remaining,
      remainingRotatedSheets: remaining === null ? null : 0,
      remainingLandscapePages: remaining,
      pagesWithoutText,
      keptPreviousBetter: Boolean(native.keptPreviousBetter),
      textLayerPages: native.textLayerPages ?? null,
      pagesOcred: Number(res.acceptedPages) || 0,
      sheetReportSummary: '',
      attemptsUsed: 0,
      attemptsReport: [],
      replacedPreviousCount: Number(native.replacedPreviousCount) || 0,
      previousDeletionFailures: Array.isArray(native.previousDeletionFailures)
        ? native.previousDeletionFailures : [],
      reviewedApproved: complete ? false : null,
      isCorrectedBook: true,
      outputPath,
      note: cleanStatusMsg(res.noteMessage,
        'OCR por IA aplicado localmente como camada invisível; confira as pendências restantes.')
    });
  }
  pushJobLog({
    level: res && res.complete ? 'ok' : (res && res.partial ? 'warn' : 'ok'),
    title,
    detail: cleanStatusMsg(res && res.shortMessage,
      'OCR por IA concluído sem aplicar texto novo; livro mantido.'),
    fullDetail: cleanStatusMsg(res && res.message, '')
  });
}

async function runAiOcrWired(book, bgTask, { consent, maxPages, bookLabel = '' }) {
  const title = book.title || book.fileName || 'PDF';
  const res = await runAiOcrForBook(book, {
    consent,
    maxPages,
    signal: bgTask.signal,
    waitIfPaused: () => bgTask.waitIfPaused(),
    isStopped: () => bgTask.isStopped(),
    onProgress: (data) => {
      jobState.currentPage = Number(data && data.pageNumber) || 0;
      jobState.currentBookPages = Number(data && data.totalPages) ||
        jobState.currentBookPages;
      jobState.statusMsg = cleanStatusMsg(
        `${bookLabel ? `${bookLabel} • ` : ''}${(data && data.message) || title}`,
        'OCR por IA em andamento (somente créditos gratuitos)...');
      bgTask.update({
        currentItem: jobState.currentBookPages > 0 && jobState.currentPage > 0
          ? `${title} • Pág. ${jobState.currentPage}/${jobState.currentBookPages}`
          : title,
        detail: jobState.statusMsg
      });
      notifyProgressThrottled(jobState.statusMsg);
    },
    deps: {
      extractLocalPages: (path, { startPage, endPage }) =>
        extractPdfTextPages(path, {
          startPage, endPage, useOcrFallback: false, ocrMaxWidth: 1024
        }),
      renderPage: (path, pageIndex) => renderPdfPageForAiOcr(path, pageIndex),
      applyLayer: (targetBook, pages) => applyAiOcrTextLayer(targetBook, pages, {
        outputDir: getEffectivePdfOutputDir(),
        categoryPath: targetBook.categoryPath || '',
        originalPath: String(targetBook.correctedFromPath || '')
      }),
      sleep: (ms) => bgTask.sleepWithControls(ms, {
        cooldownReason: 'Ritmo seguro da instância gratuita: aguardando para não estourar a cota.'
      })
    }
  });
  recordAiOcrResult(book, res);
  return res;
}

/**
 * OCR por IA opcional de um livro corrigido/pendente de OCR.
 * Exige consent === true (confirmação explícita na tela); sem isso ou
 * sem chave gratuita, nada é enviado e a função retorna false.
 */
export async function startAiOcrForBook(book, { consent = false, maxPages } = {}) {
  if (!book || !book.path || jobState.running) return false;
  if (!isAiOcrEligibleBook(book)) {
    eventBus.emit(EVENTS.TOAST, AI_OCR_NOT_ELIGIBLE_MSG);
    return false;
  }
  if (!aiOcrGateOrToast(consent)) return false;
  const title = book.title || book.fileName || 'PDF';
  const bgTask = beginLocalCorrectionJob({
    title: `OCR por IA (gratuito, opcional): ${title}`,
    total: 1,
    detail: 'Conferindo o texto local e enviando só páginas candidatas ao Gemini Free (consentimento confirmado)...',
    kind: 'pdf_ai_ocr',
    mode: 'ai_ocr_optional',
    controlNative: false,
    pauseMsg: 'OCR por IA pausado (vale entre páginas). Nada mais será enviado até retomar.',
    resumeMsg: 'Retomando o OCR por IA (somente créditos gratuitos)...',
    stopMsg: 'OCR por IA parado. O que já foi aceito foi aplicado localmente; o arquivo anterior foi mantido.'
  });
  jobState.currentTitle = title;
  notifyJobListeners();
  (async () => {
    try {
      const res = await runAiOcrWired(book, bgTask, {
        consent,
        maxPages: Math.max(1, Math.min(AI_OCR_MAX_PAGES_PER_ROUND,
          Math.trunc(Number(maxPages) || AI_OCR_MAX_PAGES_PER_ROUND)))
      });
      jobState.done = 1;
      jobState.ok = res && (res.complete || res.acceptedPages > 0) ? 1 : 0;
      if (res && res.partial) jobState.needsLocalCount = 1;
      bgTask.update({ done: 1, total: 1 });
      if (bgTask.isStopped()) return;
      finishLocalCorrectionJob(bgTask, cleanStatusMsg(
        res && res.shortMessage,
        'OCR por IA concluído; o livro foi mantido como estava.'));
    } catch (err) {
      if (err && err.code === 'ABORTED') {
        jobState.running = false;
        jobState.paused = false;
        jobState.currentTitle = '';
        jobState.statusMsg = 'OCR por IA interrompido. O arquivo anterior foi mantido.';
        activeBgTask = null;
        notifyJobListeners();
        return;
      }
      jobState.errors = 1;
      jobState.done = 1;
      const errMsg = sanitizeUserMessage(err, {
        fallback: 'O OCR por IA falhou neste livro. O arquivo anterior foi mantido; tente de novo ou use a correção local.'
      });
      recordPreservedBookNote(book,
        `${errMsg} O arquivo anterior e o original foram mantidos.`);
      pushJobLog({ level: 'err', title, detail: errMsg });
      finishLocalCorrectionJob(bgTask, errMsg, { failed: true });
    }
  })();
  return true;
}

/**
 * Lote limitado do OCR por IA opcional: no máximo
 * AI_OCR_MAX_BOOKS_PER_BATCH livros e AI_OCR_MAX_PAGES_PER_BATCH
 * páginas enviadas no lote, somente corrigidos/pendentes de OCR e
 * somente com consentimento explícito. Para no limite de cota.
 */
export async function startAiOcrBatch({
  books = [],
  personalFilter = '',
  searchQuery = '',
  limit = AI_OCR_MAX_BOOKS_PER_BATCH,
  consent = false
} = {}) {
  if (jobState.running) return false;
  if (!aiOcrGateOrToast(consent)) return false;
  let queue = Array.isArray(books) && books.length
    ? books.filter((b) => isAiOcrEligibleBook(b)) : [];
  if (!queue.length) {
    const loaded = await loadPdfBooksWithAudit({ personalFilter, searchQuery });
    queue = loaded.items.filter((b) => isAiOcrEligibleBook(b));
  }
  const requested = Number(limit) === 0
    ? AI_OCR_MAX_BOOKS_PER_BATCH
    : Math.max(1, Math.trunc(Number(limit) || AI_OCR_MAX_BOOKS_PER_BATCH));
  queue = queue.slice(0, Math.min(AI_OCR_MAX_BOOKS_PER_BATCH, requested));
  if (!queue.length) {
    eventBus.emit(EVENTS.TOAST,
      'Nenhum livro corrigido ou pendente de OCR neste filtro para o OCR por IA opcional. Nada foi enviado.');
    return false;
  }
  const bgTask = beginLocalCorrectionJob({
    title: 'OCR por IA em lote limitado (gratuito, opcional)',
    total: queue.length,
    detail: `OCR por IA opcional em até ${queue.length} livro(s), no máximo ${AI_OCR_MAX_PAGES_PER_BATCH} página(s) enviadas ao Gemini Free neste lote...`,
    kind: 'pdf_ai_ocr',
    mode: 'ai_ocr_optional',
    controlNative: false,
    pauseMsg: 'OCR por IA pausado (vale entre páginas/livros). Nada mais será enviado até retomar.',
    resumeMsg: 'Retomando o OCR por IA (somente créditos gratuitos)...',
    stopMsg: 'OCR por IA parado. O que já foi aceito foi aplicado localmente; os arquivos anteriores foram mantidos.'
  });
  (async () => {
    let appliedBooks = 0;
    let partialBooks = 0;
    let sentPages = 0;
    let quotaStopped = false;
    try {
      for (let i = 0; i < queue.length; i++) {
        await bgTask.waitIfPaused();
        if (bgTask.isStopped()) break;
        const remainingPages = AI_OCR_MAX_PAGES_PER_BATCH - sentPages;
        if (remainingPages <= 0) break;
        const book = queue[i];
        const title = book.title || book.fileName || `PDF ${i + 1}`;
        jobState.currentTitle = title;
        jobState.currentPage = 0;
        jobState.currentBookPages = Number(book.auditPageCount) || 0;
        jobState.statusMsg = `OCR por IA: livro ${i + 1}/${queue.length} — ${title}`;
        bgTask.update({
          done: i, total: queue.length, currentItem: title,
          detail: jobState.statusMsg
        });
        notifyJobListeners();
        try {
          const res = await runAiOcrWired(book, bgTask, {
            consent,
            maxPages: Math.min(AI_OCR_MAX_PAGES_PER_ROUND, remainingPages),
            bookLabel: `livro ${i + 1}/${queue.length}`
          });
          sentPages += Number(res && res.sentPages) || 0;
          if (res && res.acceptedPages > 0) { appliedBooks++; jobState.ok++; }
          if (res && res.partial) { partialBooks++; jobState.needsLocalCount++; }
          if (res && ['quota', 'free-unavailable', 'not-free']
            .includes(res.stoppedReason)) {
            quotaStopped = true;
            jobState.done = i + 1;
            break;
          }
        } catch (bookErr) {
          if (bookErr && bookErr.code === 'ABORTED') throw bookErr;
          jobState.errors++;
          const errMsg = sanitizeUserMessage(bookErr, {
            fallback: 'O OCR por IA falhou neste livro. O arquivo anterior foi mantido; tente de novo ou use a correção local.'
          });
          recordPreservedBookNote(book,
            `${errMsg} O arquivo anterior e o original foram mantidos.`);
          pushJobLog({ level: 'err', title, detail: errMsg });
        }
        jobState.done = i + 1;
        bgTask.update({
          done: jobState.done, total: queue.length,
          detail: `${appliedBooks} livro(s) com camada aplicada • ${sentPages} página(s) enviada(s) • ${partialBooks} parcial(is) • ${jobState.errors} erro(s)`
        });
        notifyJobListeners();
      }
      if (bgTask.isStopped()) return;
      finishLocalCorrectionJob(bgTask,
        `OCR por IA em lote concluído: ${sentPages} página(s) enviada(s) ao Gemini Free, ` +
        `${appliedBooks} livro(s) com camada invisível aplicada localmente` +
        (partialBooks ? `, ${partialBooks} parcial(is) — ainda não pronto(s)` : '') +
        (quotaStopped ? '; parou no limite gratuito, sem usar crédito pago' : '') +
        (jobState.errors ? `, ${jobState.errors} erro(s)` : '') + '.');
    } catch (err) {
      if (err && err.code === 'ABORTED') {
        jobState.running = false;
        jobState.paused = false;
        jobState.currentTitle = '';
        jobState.statusMsg = 'OCR por IA interrompido. Os arquivos anteriores foram mantidos.';
        activeBgTask = null;
        notifyJobListeners();
        return;
      }
      finishLocalCorrectionJob(bgTask, sanitizeUserMessage(err, {
        fallback: 'Erro no lote de OCR por IA. Os arquivos anteriores foram mantidos; tente de novo ou use a correção local.'
      }), { failed: true });
    }
  })();
  return true;
}

// ============================================================================
// 5. REVISOR DOS CORRIGIDOS
// Somente livros que já passaram pela correção (virar duplas, duplas,
// OCR) — nunca a biblioteca inteira. Confere o PDF gerado página por
// página, tenta reparar a partir do original vinculado em ciclo
// limitado e só o não resolvido vai para a edição manual com
// folha/motivo. Reparo que não melhora é descartado pelo nativo.
// ============================================================================

async function runReviewForBook(book, bgTask, { rightToLeft = false } = {}) {
  const title = book.title || book.fileName || 'PDF';
  const res = await reviewCorrectedPdf(book, {
    rightToLeft,
    outputDir: getEffectivePdfOutputDir(),
    categoryPath: book.categoryPath || '',
    onProgress: (data) => {
      const page = Number(data && data.page) || 0;
      const totalPages = Number(data && data.totalPages) || 0;
      const stage = formatAttemptProgress(data,
        'conferindo o livro corrigido');
      jobState.currentPage = page;
      jobState.currentBookPages = totalPages;
      jobState.statusMsg = `Revisor: ${stage || title}`;
      bgTask.update({
        currentItem: totalPages > 0 ? `${title} • Pág. ${page}/${totalPages}` : title,
        detail: jobState.statusMsg
      });
      notifyProgressThrottled(jobState.statusMsg);
    }
  });
  recordCorrectionUpdate(book, res, null, { operation: 'review' });
  const approved = Boolean(res && res.approved);
  // Contagens do corrigido real conferido (o mantido, se o reparo pior
  // foi descartado) — nunca as contagens antigas do cartão somadas.
  const hasMeasuredRemaining = res &&
    res.remainingSpreadSheets !== null &&
    res.remainingSpreadSheets !== undefined;
  const remaining = hasMeasuredRemaining
    ? Math.max(0, Number(res.remainingSpreadSheets) || 0)
    : (Number(book.remainingSpreadSheets) || 0);
  const pagesWithoutText = res && res.pagesWithoutText !== undefined
    ? res.pagesWithoutText : (book.pagesWithoutText ?? null);
  const textLayerPages = res && res.textLayerPages !== undefined &&
      res.textLayerPages !== null
    ? res.textLayerPages : (book.textLayerPages ?? null);
  const needsText = Boolean(pagesWithoutText > 0 || textLayerPages === 0);
  recordLiveAuditUpdate(
    String((res && res.outputPath) || book.path || ''), {
      ocrStatus: approved
        ? (book.ocrStatus === 'digital' ? 'digital' : 'ocr_cached')
        : (needsText ? 'needs_local' : (book.ocrStatus || 'ocr_cached')),
      hasSpreadPages: remaining > 0,
      spreadPagesCount: remaining,
      needsRotation: false,
      rotatedPagesCount: 0,
      rotationChecked: true,
      layoutAuditVersion: approved
        ? CURRENT_LAYOUT_AUDIT_VERSION
        : (Number(book.layoutAuditVersion) || 0),
      layoutChecked: approved,
      normalSpreadPagesCount: remaining,
      rotatedSpreadPagesCount: 0,
      singleVerticalPagesCount: Number(book.singleVerticalPagesCount) || 0,
      uncertainSpreadPagesCount: 0,
      failedPages: Number(book.failedPages) || 0,
      pageCount: Number(res && res.pages) ||
        Number(book.auditPageCount) || 0,
      localAttempts: Number(book.localAttempts) || 0,
      localLastResult: approved ? 'completed' : 'partial',
      localLastAt: Date.now(),
      manualEligible: Boolean(res && res.manualEligible),
      algorithmAttempted: true,
      complete: approved,
      partial: !approved,
      remainingSpreadSheets: remaining,
      remainingRotatedSheets: 0,
      remainingLandscapePages: res &&
          res.remainingLandscapePages !== undefined
        ? res.remainingLandscapePages : remaining,
      pagesWithoutText,
      keptPreviousBetter: Boolean(res && res.keptPreviousBetter),
      textLayerPages,
      pagesOcred: book.pagesOcred ?? null,
      sheetReportSummary: '',
      attemptsUsed: Number(res && res.attemptsUsed) || 0,
      attemptsReport: Array.isArray(res && res.attemptsReport)
        ? res.attemptsReport : [],
      replacedPreviousCount: Number(res && res.replacedPreviousCount) || 0,
      previousDeletionFailures: Array.isArray(
        res && res.previousDeletionFailures)
        ? res.previousDeletionFailures : [],
      reviewedApproved: approved,
      isCorrectedBook: true,
      outputPath: String((res && res.outputPath) || ''),
      note: cleanStatusMsg(res && res.noteMessage,
        approved
          ? 'Revisado e aprovado página por página.'
          : 'Revisor encontrou pendência para edição manual.')
    });
  pushSummaryLog(title, null, res,
    'Revisor: o corrigido ainda tem pendência para edição manual. Não é livro pronto.');
  return res;
}

/** Revisa um livro já corrigido (individual). */
export async function startReviewCorrectedForBook(book, { rightToLeft = false } = {}) {
  if (!book || !book.path || jobState.running) return false;
  if (!isCorrectedPdfBook(book)) {
    eventBus.emit(EVENTS.TOAST,
      'O revisor só roda em livro que já passou pela correção (virar duplas, duplas e OCR).');
    return false;
  }
  const title = book.title || book.fileName || 'PDF';
  const bgTask = beginLocalCorrectionJob({
    title: `Revisor dos corrigidos: ${title}`,
    total: 1,
    detail: 'Conferindo o PDF corrigido página por página e reparando o que der, sem tocar no original...',
    pauseMsg: 'Revisor pausado (vale entre páginas). O corrigido anterior foi mantido.',
    resumeMsg: 'Retomando o revisor dos corrigidos...',
    stopMsg: 'Revisor parado. O corrigido anterior foi mantido.'
  });
  jobState.mode = 'review_corrected';
  jobState.currentTitle = title;
  notifyJobListeners();
  (async () => {
    try {
      const res = await runReviewForBook(book, bgTask, { rightToLeft });
      jobState.done = 1;
      jobState.ok = res && res.approved ? 1 : 0;
      if (res && !res.approved) jobState.needsLocalCount = 1;
      bgTask.update({ done: 1, total: 1 });
      if (bgTask.isStopped()) return;
      finishLocalCorrectionJob(bgTask, cleanStatusMsg(
        res && (res.shortMessage || res.message),
        'Revisor: o corrigido ainda tem pendência para edição manual. Não é livro pronto.'));
    } catch (err) {
      if (isLocalStoppedError(err) || (err && err.code === 'ABORTED')) {
        jobState.running = false;
        jobState.paused = false;
        jobState.currentTitle = '';
        jobState.statusMsg = 'Revisor interrompido. O corrigido anterior foi mantido.';
        activeBgTask = null;
        notifyJobListeners();
        return;
      }
      jobState.errors = 1;
      jobState.done = 1;
      const errMsg = sanitizeUserMessage(err, {
        fallback: 'Não foi possível revisar este livro corrigido. O arquivo anterior foi mantido; tente de novo.'
      });
      recordPreservedBookNote(book,
        `${errMsg} Nada foi substituído; tente de novo ou use Editar manualmente.`);
      pushJobLog({ level: 'err', title, detail: errMsg });
      finishLocalCorrectionJob(bgTask, errMsg, { failed: true });
    }
  })();
  return true;
}

/** Revisa em lote somente os corrigidos do filtro (nunca o acervo todo). */
export async function startReviewCorrectedBatch({
  books = [],
  personalFilter = '',
  searchQuery = '',
  limit = 10,
  rightToLeft = false
} = {}) {
  if (jobState.running) return false;
  let queue = Array.isArray(books) && books.length
    ? books.filter((b) => isCorrectedPdfBook(b)) : [];
  if (!queue.length) {
    // Escopo do revisor = classificação Pessoal atual, sem a busca de
    // texto: é a mesma contagem da aba e do botão "Revisar corrigidos".
    const loaded = await loadPdfBooksWithAudit({
      personalFilter, searchQuery: ''
    });
    queue = loaded.items.filter((b) => b.isCorrectedBook);
    const numericLimit = Number(limit);
    const isContinuous = numericLimit === 0 || limit === 'continuous' || limit === 'all';
    if (!isContinuous) {
      queue = queue.slice(0, Math.max(1, Math.min(200, numericLimit || 10)));
    }
  }
  if (!queue.length) {
    eventBus.emit(EVENTS.TOAST,
      'Nenhum livro corrigido nesta classificação Pessoal para o revisor conferir.');
    return false;
  }
  const bgTask = beginLocalCorrectionJob({
    title: 'Revisor dos corrigidos (lote)',
    total: queue.length,
    detail: `Revisando ${queue.length} livro(s) já corrigido(s), página por página, com reparo automático do que der...`,
    pauseMsg: 'Revisor pausado (vale entre páginas). Os corrigidos anteriores foram mantidos.',
    resumeMsg: 'Retomando o revisor dos corrigidos...',
    stopMsg: 'Revisor parado. Os corrigidos anteriores foram mantidos.'
  });
  jobState.mode = 'review_corrected';
  notifyJobListeners();
  (async () => {
    let approved = 0;
    let repaired = 0;
    let manual = 0;
    let keptPrevious = 0;
    let replacedPrevious = 0;
    let deletionFailures = 0;
    try {
      for (let i = 0; i < queue.length; i++) {
        await bgTask.waitIfPaused();
        if (bgTask.isStopped()) break;
        const book = queue[i];
        const title = book.title || book.fileName || `PDF ${i + 1}`;
        jobState.currentTitle = title;
        jobState.statusMsg = `Revisor: livro ${i + 1}/${queue.length} — ${title}`;
        bgTask.update({ done: i, total: queue.length, currentItem: title, detail: jobState.statusMsg });
        notifyJobListeners();
        try {
          const res = await runReviewForBook(book, bgTask, { rightToLeft });
          if (res && res.approved) { approved++; jobState.ok++; }
          if (res && res.repaired) repaired++;
          if (res && res.keptPreviousBetter && !res.approved) keptPrevious++;
          if (res && !res.approved) { manual++; jobState.needsLocalCount++; }
          replacedPrevious += Number(res && res.replacedPreviousCount) || 0;
          deletionFailures += Array.isArray(res && res.previousDeletionFailures)
            ? res.previousDeletionFailures.length : 0;
        } catch (bookErr) {
          if (isLocalStoppedError(bookErr) || (bookErr && bookErr.code === 'ABORTED')) throw bookErr;
          jobState.errors++;
          manual++;
          const errMsg = sanitizeUserMessage(bookErr, {
            fallback: 'Não foi possível revisar este livro corrigido. O arquivo anterior foi mantido; tente de novo.'
          });
          recordPreservedBookNote(book,
            `${errMsg} Nada foi substituído; tente de novo ou use Editar manualmente.`);
          pushJobLog({ level: 'err', title, detail: errMsg });
        }
        jobState.done = i + 1;
        bgTask.update({
          done: jobState.done,
          total: queue.length,
          detail: `${approved} aprovado(s) • ${repaired} reparado(s) • ${manual} p/ manual • ${jobState.errors} erro(s)`
        });
        notifyJobListeners();
      }
      if (bgTask.isStopped()) return;
      finishLocalCorrectionJob(bgTask,
        `Revisor concluído: ${approved}/${queue.length} corrigido(s) aprovado(s)` +
        (repaired ? `, ${repaired} reparado(s) automaticamente` : '') +
        (manual ? `, ${manual} com pendência para edição manual (parcial, não é livro pronto)` : '') +
        (keptPrevious ? `, ${keptPrevious} com o corrigido anterior melhor mantido (reparo pior descartado)` : '') +
        (replacedPrevious ? `, ${replacedPrevious} versão(ões) anterior(es) excluída(s)` : '') +
        (deletionFailures ? `, ${deletionFailures} versão(ões) anterior(es) NÃO excluída(s) — continuam no aparelho e podem aparecer duplicadas` : '') +
        (jobState.errors ? `, ${jobState.errors} erro(s)` : '') + '.');
    } catch (err) {
      if (isLocalStoppedError(err) || (err && err.code === 'ABORTED')) {
        jobState.running = false;
        jobState.paused = false;
        jobState.currentTitle = '';
        jobState.statusMsg = `Revisor parado em ${jobState.done}/${jobState.target}. ` +
          'Os corrigidos anteriores foram mantidos.';
        activeBgTask = null;
        notifyJobListeners();
        return;
      }
      finishLocalCorrectionJob(bgTask,
        sanitizeUserMessage(err, {
          fallback: 'Erro no lote do revisor. Os corrigidos anteriores foram mantidos; tente de novo.'
        }), { failed: true });
    }
  })();
  return true;
}

// FIM library-pdf-ocr-audit-engine.js

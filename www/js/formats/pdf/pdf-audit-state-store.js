/**
 * Estado do motor de auditoria OCR/PDF da Biblioteca (lote A25g):
 * estado do trabalho, ouvintes, registros de atualização/log, prazos
 * e validação do PDF gerado, extraídos de
 * library-pdf-ocr-audit-engine.js com corpos idênticos. Organizador
 * 100% local, sem IA; ordem das três etapas intacta.
 * Entrada: atualizações dos executores. Saída: estado e notificações.
 */

import { appLogger } from '../../core/logger.js';
import { sanitizeUserMessage } from '../../core/user-facing-error.js';
import { auditPdfOffline, controlLocalPdfCorrection } from '../library-pdf-ocr-service.js';
import { CURRENT_LAYOUT_AUDIT_VERSION, mergeOutputAuditIntoSummary, summarizePdfCorrectionResult } from './library-pdf-layout-classification.js';

export const LOCAL_CORRECTION_FAILED_MSG =
  'A correção local falhou numa folha deste livro. Tente de novo; se repetir, use Editar manualmente.';

export const SEPARATOR_FAILED_MSG =
  'Falha ao separar páginas duplas com segurança. Nenhuma folha foi cortada; tente de novo ou use Editar manualmente.';

export const AUDIT_FAILED_MSG =
  'A verificação off-line falhou neste livro. Ele foi encaminhado para a correção local; se repetir, use Editar manualmente.';

export function cleanStatusMsg(raw, fallback) {
  return sanitizeUserMessage(raw, { fallback, emptyFallback: '' });
}

export function cleanLogEntry(lg) {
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

export const BATTERY_OPT_PROMPT_KEY = 'estudo_biblico_battery_opt_prompted_v1';

export const AUDIT_FILE_TIMEOUT_MS = 60_000;

export function withFileTimeout(promise, timeoutMs, label = 'processamento do PDF') {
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

export const BOOK_WATCHDOG_MS = 180_000;

export function withBookWatchdog(label, work) {
  let timerId = null;
  let settled = false;
  let rejectTimeout = null;
  const touch = () => {
    if (settled) return;
    if (timerId !== null) window.clearTimeout(timerId);
    timerId = window.setTimeout(() => {
      if (settled) return;
      const err = new Error(
        `Tempo limite de ${Math.round(BOOK_WATCHDOG_MS / 1000)}s sem progresso em ${label}. ` +
        'Livro pulado; o original e a versão anterior foram mantidos.');
      err.code = 'FILE_TIMEOUT';
      // Libera o motor nativo para o próximo livro do lote.
      controlLocalPdfCorrection('stop').catch(() => {});
      rejectTimeout(err);
    }, BOOK_WATCHDOG_MS);
  };
  const timeoutPromise = new Promise((_, reject) => {
    rejectTimeout = reject;
    touch();
  });
  return Promise.race([
    Promise.resolve()
      .then(() => work(touch))
      .finally(() => {
        settled = true;
        if (timerId !== null) window.clearTimeout(timerId);
      }),
    timeoutPromise
  ]);
}

export const NATIVE_AUDIT_BG_KIND = 'pdf_ocr_audit_native';

export const FETCH_PAGE_SIZE = 600;

export const jobState = {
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

export const auditRuntime = {
  activeBgTask: null,
  nativeAuditActive: false,
  nativeHooksInstalled: false,
  syncingFromNative: false,
  lastNativeUpdateSeqSeen: 0,
  lastNativeFinishedAtHandled: 0
};

export const jobListeners = new Set();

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

// A sincronização nativa registra aqui o instalador de ganchos, para o
// estado não importar a sincronização (sem ciclo).
let nativeHooksEnsurer = null;
export function registerNativeHooksEnsurer(fn) {
  nativeHooksEnsurer = typeof fn === 'function' ? fn : null;
}

export function subscribePdfOcrAuditJob(fn) {
  if (nativeHooksEnsurer) nativeHooksEnsurer();
  if (typeof fn !== 'function') return () => {};
  jobListeners.add(fn);
  try {
    fn(getPdfOcrAuditJobState());
  } catch (err) {
    // ignora falha de assinante
  }
  return () => jobListeners.delete(fn);
}

export function notifyJobListeners() {
  const snap = getPdfOcrAuditJobState();
  for (const fn of jobListeners) {
    try {
      fn(snap);
    } catch (err) {
      // ignora
    }
  }
}

export function recordLiveAuditUpdate(path, patch = {}) {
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

export function pushJobLog({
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

export function recordCorrectionUpdate(book, res, summary, { operation = '' } = {}) {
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

export function pushSummaryLog(title, summary, res, fallback) {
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

export function recordPreservedBookNote(book, note) {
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

export function formatAttemptProgress(data, fallbackStage) {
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

export let lastProgressNotifyAt = 0;

export let lastProgressStage = '';

export function notifyProgressThrottled(stage) {
  const now = Date.now();
  // Mudança de etapa/tentativa aparece na hora; página a página é
  // agrupada para não reconstruir os controles (Pausar/Parar) sem parar.
  if (stage !== lastProgressStage || now - lastProgressNotifyAt >= 300) {
    lastProgressStage = stage;
    lastProgressNotifyAt = now;
    notifyJobListeners();
  }
}

export function correctionSummaryOf(book, res, operation) {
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

export function applySummaryToResult(res, summary) {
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

export async function validateGeneratedPdf(book, res, summary) {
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

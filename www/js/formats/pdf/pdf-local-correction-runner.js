/**
 * Correção local e separador de duplas (lote A25g): separador
 * conservador de páginas duplas e correção 100% local (orientação,
 * divisão, OCR local com camada invisível), extraídos de
 * library-pdf-ocr-audit-engine.js com corpos idênticos. Sem IA, sem
 * exceção; um único corrigido, nunca pior, original intacto.
 * Entrada: livro/lote. Saída: versão corrigida validada e relato.
 */

import { startBackgroundTask } from '../../ai/ai-background-controller.js';
import { EVENTS, eventBus } from '../../core/events.js';
import { sanitizeUserMessage } from '../../core/user-facing-error.js';
import { controlLocalPdfCorrection, correctPdfLocally, getEffectivePdfOutputDir, splitDoublePagesToNewPdf } from '../library-pdf-ocr-service.js';
import { CURRENT_LAYOUT_AUDIT_VERSION } from './library-pdf-layout-classification.js';
import { loadPdfBooksWithAudit } from './pdf-audit-scan-runner.js';
import { LOCAL_CORRECTION_FAILED_MSG, SEPARATOR_FAILED_MSG, auditRuntime, cleanStatusMsg, correctionSummaryOf, formatAttemptProgress, jobState, notifyJobListeners, notifyProgressThrottled, pushJobLog, pushSummaryLog, recordCorrectionUpdate, recordLiveAuditUpdate, recordPreservedBookNote, validateGeneratedPdf, withBookWatchdog } from './pdf-audit-state-store.js';

export function recordSeparatorResult(book, res, summary) {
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

export function runSeparatorForBook(book, { rightToLeft = false } = {}) {
  const title = book.title || book.fileName || 'PDF';
  return withBookWatchdog(`separar as páginas duplas de "${title}"`,
    (touch) => runSeparatorForBookInner(book, { rightToLeft, touch }));
}

export async function runSeparatorForBookInner(book, { rightToLeft = false, touch = () => {} } = {}) {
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
      touch();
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
  if (!bgTask) return false;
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
      auditRuntime.activeBgTask = null;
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
    jobState.running = true;
    jobState.mode = 'split_spreads_batch';
    jobState.statusMsg = 'Preparando a fila de páginas duplas confirmadas...';
    notifyJobListeners();
    let loaded;
    try {
      loaded = await loadPdfBooksWithAudit({ personalFilter, searchQuery, forceRefresh: true });
    } catch (err) {
      jobState.running = false;
      jobState.statusMsg = sanitizeUserMessage(err, {
        fallback: 'Não foi possível preparar a fila de páginas duplas. Tente de novo.'
      });
      notifyJobListeners();
      eventBus.emit(EVENTS.TOAST, jobState.statusMsg);
      return false;
    }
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
    jobState.running = false;
    jobState.statusMsg = 'Nenhum livro só para separar neste filtro.';
    notifyJobListeners();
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
      auditRuntime.activeBgTask = null;
      notifyJobListeners();
    }
  });
  if (bgTask.blocked) {
    jobState.running = false;
    jobState.statusMsg = `Não iniciou: já há uma tarefa em segundo plano ("${bgTask.blockedByTitle}").`;
    notifyJobListeners();
    return false;
  }
  auditRuntime.activeBgTask = bgTask;
  jobState.running = true;
  jobState.paused = false;
  jobState.mode = 'split_spreads_batch';
  jobState.done = 0;
  jobState.target = queue.length;
  jobState.ok = 0;
  jobState.errors = 0;
  jobState.needsLocalCount = 0;
  jobState.currentTitle = '';
  jobState.statusMsg = `Etapas 1-2: separando ${queue.length} ${Number(queue.length)===1?'livro':'livros'} com folha dupla confirmada...`;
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
          detail: `${created} ${Number(created)===1?'completo':'completos'} • ${partialBooks} parcial(is) • ${uncertainBooks} com dúvida • ${jobState.errors} ${Number(jobState.errors)===1?'erro':'erros'}`
        });
        notifyJobListeners();
      }
      if (bgTask.isStopped()) return;
      const msg = `Etapas 1-2 concluídas: ${created}/${queue.length} ${Number(queue.length)===1?'livro':'livros'} completo(s)` +
        (partialBooks ? `, ${partialBooks} parcial(is) — ainda não pronto(s), original visível, para correção local/manual` : '') +
        (uncertainBooks ? `, ${uncertainBooks} com folha duvidosa mantida inteira` : '') +
        (keptPrevious ? `, ${keptPrevious} com a versão anterior melhor mantida (nova pior descartada)` : '') +
        (replacedPrevious ? `, ${replacedPrevious} versão(ões) anterior(es) excluída(s)` : '') +
        (deletionFailures ? `, ${deletionFailures} versão(ões) anterior(es) NÃO excluída(s) — continuam no aparelho e podem aparecer duplicadas` : '') +
        (jobState.errors ? `, ${jobState.errors} ${Number(jobState.errors)===1?'erro':'erros'}` : '') + '.';
      jobState.running = false;
      jobState.paused = false;
      jobState.currentTitle = '';
      jobState.statusMsg = msg;
      auditRuntime.activeBgTask = null;
      bgTask.finish(msg);
      eventBus.emit(EVENTS.TOAST, msg);
      notifyJobListeners();
    } catch (err) {
      if (err && err.code === 'ABORTED') {
        jobState.running = false;
        jobState.paused = false;
        jobState.currentTitle = '';
        jobState.statusMsg = `Separador parado em ${jobState.done}/${jobState.target}.`;
        auditRuntime.activeBgTask = null;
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
      auditRuntime.activeBgTask = null;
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

export function recordLocalCorrectionResult(book, res, summary) {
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

export function runLocalCorrectionForBook(book, bgTask, { bookLabel = '', rightToLeft = false } = {}) {
  const title = book.title || book.fileName || 'PDF';
  return withBookWatchdog(`a correção local de "${title}"`,
    (touch) => runLocalCorrectionForBookInner(book, bgTask, { bookLabel, rightToLeft, touch }));
}

export async function runLocalCorrectionForBookInner(book, bgTask, { bookLabel = '', rightToLeft = false, touch = () => {} } = {}) {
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
      touch();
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

export function beginLocalCorrectionJob({
  title, total, detail, kind = 'pdf_local_correction',
  pauseMsg = 'Correção local pausada (vale entre páginas).',
  resumeMsg = 'Retomando correção local...',
  stopMsg = null,
  mode = 'local_correction'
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
      controlLocalPdfCorrection('pause').catch(() => {});
      notifyJobListeners();
    },
    onResume: () => {
      jobState.paused = false;
      jobState.statusMsg = resumeMsg;
      controlLocalPdfCorrection('resume').catch(() => {});
      notifyJobListeners();
    },
    onStop: () => {
      jobState.running = false;
      jobState.paused = false;
      jobState.statusMsg = stopMsg ||
        `Correção local parada em ${jobState.done}/${jobState.target}. ` +
        'O arquivo anterior foi mantido.';
      jobState.currentTitle = '';
      controlLocalPdfCorrection('stop').catch(() => {});
      auditRuntime.activeBgTask = null;
      notifyJobListeners();
    }
  });
  if (bgTask.blocked) {
    jobState.running = false;
    jobState.paused = false;
    jobState.currentTitle = '';
    jobState.statusMsg = `Não iniciou: já há uma tarefa em segundo plano ("${bgTask.blockedByTitle}"). ` +
      'Pause ou pare essa tarefa antes de iniciar outra.';
    auditRuntime.activeBgTask = null;
    notifyJobListeners();
    return null;
  }
  auditRuntime.activeBgTask = bgTask;
  notifyJobListeners();
  return bgTask;
}

export function finishLocalCorrectionJob(bgTask, rawMsg, { failed = false } = {}) {
  const msg = sanitizeUserMessage(rawMsg, {
    fallback: failed ? LOCAL_CORRECTION_FAILED_MSG : 'Correção local concluída.'
  });
  jobState.running = false;
  jobState.paused = false;
  jobState.currentTitle = '';
  jobState.currentPage = 0;
  jobState.currentBookPages = 0;
  jobState.statusMsg = msg;
  auditRuntime.activeBgTask = null;
  if (failed) bgTask.fail(msg);
  else bgTask.finish(msg);
  eventBus.emit(EVENTS.TOAST, msg);
  notifyJobListeners();
}

export function isLocalStoppedError(err) {
  return Boolean(err && String(err.message || '').startsWith('LOCAL_STOPPED'));
}

export async function startLocalCorrectionForBook(book, { rightToLeft = false } = {}) {
  if (!book || !book.path || jobState.running) return false;
  const title = book.title || book.fileName || 'PDF';
  const bgTask = beginLocalCorrectionJob({
    title: `Correção local: ${title}`,
    total: 1,
    detail: 'Etapas 1-3 no aparelho: duplas confirmadas + OCR local com camada invisível (sem IA)...'
  });
  if (!bgTask) return false;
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
        auditRuntime.activeBgTask = null;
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
    jobState.running = true;
    jobState.mode = 'local_correction';
    jobState.statusMsg = 'Preparando a fila de correção local...';
    notifyJobListeners();
    let loaded;
    try {
      loaded = await loadPdfBooksWithAudit({ personalFilter, searchQuery, forceRefresh: true });
    } catch (err) {
      jobState.running = false;
      jobState.statusMsg = sanitizeUserMessage(err, {
        fallback: 'Não foi possível preparar a fila de correção local. Tente de novo.'
      });
      notifyJobListeners();
      eventBus.emit(EVENTS.TOAST, jobState.statusMsg);
      return false;
    }
    queue = loaded.items.filter((b) => b.localQueue);
    const numericLimit = Number(limit);
    const isContinuous = numericLimit === 0 || limit === 'continuous' || limit === 'all';
    if (!isContinuous) {
      queue = queue.slice(0, Math.max(1, Math.min(200, numericLimit || 10)));
    }
  }

  if (!queue.length) {
    jobState.running = false;
    jobState.statusMsg = 'Nenhum PDF aguardando correção local neste filtro.';
    notifyJobListeners();
    eventBus.emit(EVENTS.TOAST, 'Nenhum PDF aguardando correção local neste filtro.');
    return false;
  }

  const bgTask = beginLocalCorrectionJob({
    title: 'Correção local em lote (sem IA)',
    total: queue.length,
    detail: `Corrigindo ${queue.length} ${Number(queue.length)===1?'livro':'livros'} no aparelho: duplas confirmadas + OCR local com camada invisível...`
  });
  if (!bgTask) return false;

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
          detail: `${created} ${Number(created)===1?'completo':'completos'} • ${partialBooks} parcial(is) • ${manualEligible} elegível(is) ao manual • ${jobState.errors} ${Number(jobState.errors)===1?'erro':'erros'}`
        });
        notifyJobListeners();
      }

      if (bgTask.isStopped()) return;
      finishLocalCorrectionJob(bgTask,
        `Correção local em lote concluída: ${created}/${queue.length} ${Number(queue.length)===1?'livro':'livros'} completo(s) no aparelho` +
        (partialBooks ? `, ${partialBooks} parcial(is) — ainda não pronto(s), original visível` : '') +
        (manualEligible ? `, ${manualEligible} elegível(is) à ferramenta manual` : '') +
        (keptPrevious ? `, ${keptPrevious} com a versão anterior melhor mantida (nova pior descartada)` : '') +
        (replacedPrevious ? `, ${replacedPrevious} versão(ões) anterior(es) excluída(s)` : '') +
        (deletionFailures ? `, ${deletionFailures} versão(ões) anterior(es) NÃO excluída(s) — continuam no aparelho e podem aparecer duplicadas` : '') +
        (jobState.errors ? `, ${jobState.errors} ${Number(jobState.errors)===1?'erro':'erros'}` : '') + '.');
    } catch (err) {
      if (isLocalStoppedError(err) || (err && err.code === 'ABORTED')) {
        jobState.running = false;
        jobState.paused = false;
        jobState.currentTitle = '';
        jobState.statusMsg = `Correção local parada em ${jobState.done}/${jobState.target}. ` +
          'Os arquivos anteriores foram mantidos.';
        auditRuntime.activeBgTask = null;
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

export const SINGLE_VERTICAL_MSG =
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

/**
 * Revisor dos corrigidos (lote A25g): passada automática só nos
 * livros já corrigidos, reparo em ciclo limitado mantendo a melhor
 * versão, extraído de library-pdf-ocr-audit-engine.js com corpos
 * idênticos. Tudo local, sem IA; original nunca tocado.
 * Entrada: livro corrigido/lote. Saída: selo/relato da revisão.
 */

import { EVENTS, eventBus } from '../../core/events.js';
import { sanitizeUserMessage } from '../../core/user-facing-error.js';
import { getEffectivePdfOutputDir, isCorrectedPdfBook, reviewCorrectedPdf } from '../library-pdf-ocr-service.js';
import { CURRENT_LAYOUT_AUDIT_VERSION } from './library-pdf-layout-classification.js';
import { loadPdfBooksWithAudit } from './pdf-audit-scan-runner.js';
import { auditRuntime, cleanStatusMsg, formatAttemptProgress, jobState, notifyJobListeners, notifyProgressThrottled, pushJobLog, pushSummaryLog, recordCorrectionUpdate, recordLiveAuditUpdate, recordPreservedBookNote, withBookWatchdog } from './pdf-audit-state-store.js';
import { beginLocalCorrectionJob, finishLocalCorrectionJob, isLocalStoppedError } from './pdf-local-correction-runner.js';

export function runReviewForBook(book, bgTask, { rightToLeft = false } = {}) {
  const title = book.title || book.fileName || 'PDF';
  return withBookWatchdog(`a revisão de "${title}"`,
    (touch) => runReviewForBookInner(book, bgTask, { rightToLeft, touch }));
}

export async function runReviewForBookInner(book, bgTask, { rightToLeft = false, touch = () => {} } = {}) {
  const title = book.title || book.fileName || 'PDF';
  const res = await reviewCorrectedPdf(book, {
    rightToLeft,
    outputDir: getEffectivePdfOutputDir(),
    categoryPath: book.categoryPath || '',
    onProgress: (data) => {
      touch();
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
  if (!bgTask) return false;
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
        auditRuntime.activeBgTask = null;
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
    jobState.running = true;
    jobState.mode = 'review_corrected';
    jobState.statusMsg = 'Preparando a fila do revisor dos corrigidos...';
    notifyJobListeners();
    // Escopo do revisor = classificação Pessoal atual, sem a busca de
    // texto: é a mesma contagem da aba e do botão "Revisar corrigidos".
    let loaded;
    try {
      loaded = await loadPdfBooksWithAudit({
        personalFilter, searchQuery: '', forceRefresh: true
      });
    } catch (err) {
      jobState.running = false;
      jobState.statusMsg = sanitizeUserMessage(err, {
        fallback: 'Não foi possível preparar a fila do revisor. Tente de novo.'
      });
      notifyJobListeners();
      eventBus.emit(EVENTS.TOAST, jobState.statusMsg);
      return false;
    }
    queue = loaded.items.filter((b) => b.isCorrectedBook);
    const numericLimit = Number(limit);
    const isContinuous = numericLimit === 0 || limit === 'continuous' || limit === 'all';
    if (!isContinuous) {
      queue = queue.slice(0, Math.max(1, Math.min(200, numericLimit || 10)));
    }
  }
  if (!queue.length) {
    jobState.running = false;
    jobState.statusMsg = 'Nenhum livro corrigido nesta classificação Pessoal para o revisor conferir.';
    notifyJobListeners();
    eventBus.emit(EVENTS.TOAST,
      'Nenhum livro corrigido nesta classificação Pessoal para o revisor conferir.');
    return false;
  }
  const bgTask = beginLocalCorrectionJob({
    title: 'Revisor dos corrigidos (lote)',
    total: queue.length,
    detail: `Revisando ${queue.length} ${Number(queue.length)===1?'livro':'livros'} já corrigido(s), página por página, com reparo automático do que der...`,
    pauseMsg: 'Revisor pausado (vale entre páginas). Os corrigidos anteriores foram mantidos.',
    resumeMsg: 'Retomando o revisor dos corrigidos...',
    stopMsg: 'Revisor parado. Os corrigidos anteriores foram mantidos.'
  });
  if (!bgTask) return false;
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
          detail: `${approved} ${Number(approved)===1?'aprovado':'aprovados'} • ${repaired} ${Number(repaired)===1?'reparado':'reparados'} • ${manual} p/ manual • ${jobState.errors} ${Number(jobState.errors)===1?'erro':'erros'}`
        });
        notifyJobListeners();
      }
      if (bgTask.isStopped()) return;
      finishLocalCorrectionJob(bgTask,
        `Revisor concluído: ${approved}/${queue.length} ${Number(queue.length)===1?'corrigido':'corrigidos'} aprovado(s)` +
        (repaired ? `, ${repaired} ${Number(repaired)===1?'reparado':'reparados'} automaticamente` : '') +
        (manual ? `, ${manual} com pendência para edição manual (parcial, não é livro pronto)` : '') +
        (keptPrevious ? `, ${keptPrevious} com o corrigido anterior melhor mantido (reparo pior descartado)` : '') +
        (replacedPrevious ? `, ${replacedPrevious} versão(ões) anterior(es) excluída(s)` : '') +
        (deletionFailures ? `, ${deletionFailures} versão(ões) anterior(es) NÃO excluída(s) — continuam no aparelho e podem aparecer duplicadas` : '') +
        (jobState.errors ? `, ${jobState.errors} ${Number(jobState.errors)===1?'erro':'erros'}` : '') + '.');
    } catch (err) {
      if (isLocalStoppedError(err) || (err && err.code === 'ABORTED')) {
        jobState.running = false;
        jobState.paused = false;
        jobState.currentTitle = '';
        jobState.statusMsg = `Revisor parado em ${jobState.done}/${jobState.target}. ` +
          'Os corrigidos anteriores foram mantidos.';
        auditRuntime.activeBgTask = null;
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

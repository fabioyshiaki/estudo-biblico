import { LOCAL_CORRECTION_FAILED_MSG, SEPARATOR_FAILED_MSG, AUDIT_FAILED_MSG, cleanStatusMsg, cleanLogEntry, BATTERY_OPT_PROMPT_KEY, AUDIT_FILE_TIMEOUT_MS, withFileTimeout, BOOK_WATCHDOG_MS, withBookWatchdog, NATIVE_AUDIT_BG_KIND, FETCH_PAGE_SIZE, jobState, auditRuntime, jobListeners, normalizePdfPathKey, getPdfOcrAuditJobState, subscribePdfOcrAuditJob, notifyJobListeners, recordLiveAuditUpdate, pushJobLog, recordCorrectionUpdate, pushSummaryLog, recordPreservedBookNote, formatAttemptProgress, lastProgressNotifyAt, lastProgressStage, notifyProgressThrottled, correctionSummaryOf, applySummaryToResult, validateGeneratedPdf } from './pdf-audit-state-store.js';
import { ensureNativeAuditBgTaskAttached, applyNativeAuditSnapshot, syncNativePdfAuditStatus, ensureNativeAuditHooks, promptBatteryExemptionOnceIfNeeded, pausePdfOcrAuditJob, resumePdfOcrAuditJob, stopPdfOcrAuditJob } from './pdf-audit-native-sync.js';
import { fetchAllLibraryPdfsFallback, auditDataset, auditDatasetInFlight, auditDatasetGeneration, invalidatePdfAuditListCache, invalidateCorrectedBooksCountCache, auditDatasetIsFresh, yieldToMainThread, fetchAuditDataset, normalizePersonalFilter, matchesPersonalFilter, matchesSearchQuery, emptyAuditCounts, countAuditItems, filterAndCountAuditItems, getCachedPdfBooksWithAudit, loadPdfBooksWithAudit, startOfflinePdfAuditScan } from './pdf-audit-scan-runner.js';
import { recordSeparatorResult, runSeparatorForBook, runSeparatorForBookInner, startSpreadSeparatorForBook, startSpreadSeparatorBatch, startFixOrientationAndSpreadsBatch, startSplitDoublePagesBatch, recordLocalCorrectionResult, runLocalCorrectionForBook, runLocalCorrectionForBookInner, beginLocalCorrectionJob, finishLocalCorrectionJob, isLocalStoppedError, startLocalCorrectionForBook, startLocalCorrectionBatch, SINGLE_VERTICAL_MSG, startOfflineOcrBatch, startFixVerticalTextBatch } from './pdf-local-correction-runner.js';
export { startSpreadSeparatorForBook, startSpreadSeparatorBatch, startFixOrientationAndSpreadsBatch, startSplitDoublePagesBatch, startLocalCorrectionForBook, startLocalCorrectionBatch };
export { invalidatePdfAuditListCache, invalidateCorrectedBooksCountCache, getCachedPdfBooksWithAudit, loadPdfBooksWithAudit, startOfflinePdfAuditScan };
export { startOfflineOcrBatch, startFixVerticalTextBatch };
export { syncNativePdfAuditStatus, pausePdfOcrAuditJob, resumePdfOcrAuditJob, stopPdfOcrAuditJob };
export { normalizePdfPathKey, getPdfOcrAuditJobState, subscribePdfOcrAuditJob };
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
 *   elegível à ferramenta manual (manualEligible). Pipeline local em
 *   estágios ordenados: orientação → divisão → deskew fino → caixa de
 *   conteúdo/margens → limpeza só-para-OCR → OCR local. Sem IA, sem exceção.
 * - Validação de saída: PDF gerado sem camada de texto esperada ou com
 *   folha dupla restante/em dúvida é correção PARCIAL relatada com
 *   contagens — não vira pronto, não zera pendências no estado e o
 *   original não some como completo. O PDF gerado é reverificado
 *   (reauditoria) e pendência encontrada rebaixa o veredito a parcial.
 */

import { appLogger } from '../../core/logger.js';
import { sanitizeUserMessage } from '../../core/user-facing-error.js';

// Toda mensagem vinda do nativo/ponte passa pelo saneador antes de virar
// status, log, nota do cartão ou toast: pt-BR intacta, exceção crua vira
// explicação em pt-BR (detalhe técnico só no console).
import { eventBus, EVENTS } from '../../core/events.js';
import {
  startBackgroundTask,
  pauseBackgroundTask,
  resumeBackgroundTask,
  stopBackgroundTask
} from '../../ai/ai-background-controller.js';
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
} from '../../ai/ai-background-native.js';
import {
  queryLibraryBooks,
  listPdfBooksForAudit
} from '../library-service.js';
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
  extractPdfTextPages
} from '../library-pdf-ocr-service.js';

// Watchdog por livro: sem nenhum progresso por 180s, o livro é marcado
// com erro e o lote segue (Contrato §4.7). É inatividade, não teto
// total: livro grande que continua progredindo nunca é cortado.
 // teto nativo do queryBooks (reserva paginada)

// Estado mutável compartilhado entre estado, sincronização nativa e
// executores (lote A25g): um objeto só, mesmas variáveis de antes.
// Log de correção/revisão: linha curta própria (logHeadline) e detalhe
// agrupado completo só no expandido. Parcial é aviso, não erro vermelho.
// Erro do revisor/correção (inclusive app fechado/falha do nativo):
// nada some — classificação, filas e corrigido anterior ficam como
// estavam; só a nota do cartão ganha o erro em pt-BR com próximo passo.
// Progresso do ciclo refazer-analisar-refazer: a etapa do nativo já pode
// vir como "Tentativa 2 de 3: análise achou X, refazendo com Y"; se vier
// só o número da tentativa, o prefixo é montado aqui. Nunca duplicar.
// Veredito completo × parcial do retorno (serviço já resume; reserva
// aqui para retorno antigo sem resumo, com o contexto da auditoria).
/**
 * Reauditoria do PDF gerado antes de declarar completo: folha dupla
 * restante/em dúvida, falta de texto/OCR ou página falha na saída
 * rebaixam o veredito a parcial com relato. Falha da reverificação não
 * inventa sucesso nem derruba o que o nativo confirmou com contagens.
 */
// ============================================================================
// SINCRONIZAÇÃO COM O WORKER NATIVO DA AUDITORIA OFF-LINE (FOREGROUND SERVICE)
// ============================================================================

// ============================================================================
// CARREGAMENTO DA LISTA (escala real: 23-25 mil PDFs)
// Causa da lentidão antiga: paginar queryBooks de 200 em 200 eram 115
// chamadas sequenciais à ponte, e CADA página refazia no SQLite o
// COUNT(*) + varredura com ORDER BY título (temp b-tree) + OFFSET
// crescente, trazendo linhas largas (description/meta_ai_note). Com
// correção rodando em segundo plano disputando CPU, a lista ficava em
// "Carregando auditoria dos PDFs..." sem mostrar nada.
// Agora: uma única consulta nativa enxuta (listPdfBooksForAudit) +
// lista de auditoria em paralelo, classificação em lotes que cedem a
// thread principal (lista parcial utilizável enquanto o resto entra),
// conjunto cacheado em memória e filtro Pessoal/busca aplicados no JS
// sobre o cache — digitar na busca ou trocar a classificação não vai
// mais ao nativo. APK antigo sem o método cai para a paginação
// (600/página, teto nativo, 3 em paralelo), nunca quebra a tela.
// ============================================================================

// Conjunto completo (todos os PDFs visíveis já classificados) em
// memória. A tela pode mostrar este retrato na hora ao reabrir e
// revalidar em segundo plano; busca/classificação filtram daqui.
// Invalida quando o catálogo muda (correção/revisão/manual/reset
// mexem no catalogMutatedSeq ou chamam invalidatePdfAuditListCache)
// ou após 2 minutos. Atualização ao vivo de um livro altera o mesmo
// objeto compartilhado, então o retrato acompanha sem recarregar.
// Nome antigo mantido: quem invalidava a contagem de corrigidos
// (manual/reset) agora invalida o conjunto inteiro da lista.
// Mesma semântica do queryBooks nativo (includeSubgroups): a
// classificação exata, subgrupo dela, ou qualquer classificação
// registrada em all_categories igual/abaixo dela.
// Mesma semântica da busca nativa: cada palavra precisa aparecer em
// algum campo (título, autor, gênero, assunto, editora, ano/sem data,
// nome do arquivo ou classificação). O texto de busca de cada livro é
// montado uma vez e reaproveitado a cada tecla.
// Uma passada linear sobre os itens já classificados: contadores sem
// reclassificar nem varredura quadrática.
/**
 * Retrato em memória da lista (se já carregada uma vez), filtrado na
 * hora. A tela mostra isto imediatamente ao reabrir — inclusive com
 * correção rodando em segundo plano — e revalida atrás, sem deixar a
 * lista vazia em "Carregando...".
 */
/**
 * Carrega os PDFs da Biblioteca cruzados com a auditoria off-line.
 * Com o conjunto fresco em memória, responde do cache (busca e
 * classificação filtram no JS). forceRefresh busca de novo no nativo
 * (filas de lote usam isto: a fila nunca nasce de retrato velho).
 * onProgress recebe a lista parcial utilizável durante a primeira
 * classificação de um acervo grande.
 */
// ============================================================================
// 1. VARREDURA OFF-LINE DE AUDITORIA (OCR + TEXTO VERTICAL + PÁGINAS DUPLAS)
// ============================================================================

// ============================================================================
// 2. ETAPAS 1 E 2 — SEPARADOR CONSERVADOR DE PÁGINAS DUPLAS CONFIRMADAS
// Etapa 1: folha dupla girada na vertical (girar primeiro).
// Etapa 2: separar esquerda/direita depois da confirmação das duas metades.
// Página simples com texto vertical nunca é virada nem cortada. Folha
// duvidosa fica inteira e vai para correção local/manual (etapa 3/dúvida).
// ============================================================================

// ============================================================================
// 4. CORREÇÃO 100% LOCAL (SEM IA) — DÚVIDA, SEM OCR E FALHAS DE TEXTO
// Reaproveita a auditoria já feita (livros antes marcados para a IA entram
// direto na fila local, sem reauditar do zero). O nativo separa duplas
// confirmadas e aplica OCR local com camada invisível sobre a imagem
// original, registrando a tentativa: persistindo dúvida/falha, o livro
// fica manualEligible para a UI oferecer a ferramenta manual.
// ============================================================================

/** Correção local de um livro (dúvida/sem OCR/falhas), sem enviar para IA. */
/**
 * Correção local em lote para a fila de dúvida/sem OCR (antes "Enviar p/
 * IA"). `limit` segue o limite de lote da tela (0 = contínuo/todos).
 * Progresso por livro e por página; pausar/parar valem entre páginas e
 * entre livros, em segundo plano sem travar a interface.
 */
// ============================================================================
// 5. REVISOR DOS CORRIGIDOS
// Somente livros que já passaram pela correção (virar duplas, duplas,
// OCR) — nunca a biblioteca inteira. Confere o PDF gerado página por
// página, tenta reparar a partir do original vinculado em ciclo
// limitado e só o não resolvido vai para a edição manual com
// folha/motivo. Reparo que não melhora é descartado pelo nativo.
// ============================================================================

function runReviewForBook(book, bgTask, { rightToLeft = false } = {}) {
  const title = book.title || book.fileName || 'PDF';
  return withBookWatchdog(`a revisão de "${title}"`,
    (touch) => runReviewForBookInner(book, bgTask, { rightToLeft, touch }));
}

async function runReviewForBookInner(book, bgTask, { rightToLeft = false, touch = () => {} } = {}) {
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
    detail: `Revisando ${queue.length} livro(s) já corrigido(s), página por página, com reparo automático do que der...`,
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

// FIM library-pdf-ocr-audit-engine.js

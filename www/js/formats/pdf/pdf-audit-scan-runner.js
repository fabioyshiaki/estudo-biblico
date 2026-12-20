/**
 * Varredura da auditoria OCR/PDF (lote A25g): conjunto de livros,
 * filtros/contagens e a verificação off-line das três etapas na ordem
 * (folha girada, duplas, OCR nativo), extraídos de
 * library-pdf-ocr-audit-engine.js com corpos idênticos. Tudo local,
 * sem IA; originais somente leitura.
 * Entrada: filtros/busca. Saída: lista auditada e estado do trabalho.
 */

import { startBackgroundTask } from '../../ai/ai-background-controller.js';
import { isNativePdfAuditAvailable, startNativePdfAudit } from '../../ai/ai-background-native.js';
import { EVENTS, eventBus } from '../../core/events.js';
import { appLogger } from '../../core/logger.js';
import { sanitizeUserMessage } from '../../core/user-facing-error.js';
import { auditPdfOffline, getPdfReviewedBadgeMap, isCorrectedPdfBook, isPdfGeometryAvailable, listPdfAuditStatuses, markPdfAuditStatus } from '../library-pdf-ocr-service.js';
import { listPdfBooksForAudit, queryLibraryBooks } from '../library-service.js';
import { classifyPdfAudit } from './library-pdf-layout-classification.js';
import { applyNativeAuditSnapshot, ensureNativeAuditBgTaskAttached, ensureNativeAuditHooks, promptBatteryExemptionOnceIfNeeded } from './pdf-audit-native-sync.js';
import { AUDIT_FAILED_MSG, AUDIT_FILE_TIMEOUT_MS, FETCH_PAGE_SIZE, auditRuntime, cleanStatusMsg, jobState, normalizePdfPathKey, notifyJobListeners, pushJobLog, recordLiveAuditUpdate, withFileTimeout } from './pdf-audit-state-store.js';

export async function fetchAllLibraryPdfsFallback() {
  // Reserva para APK sem listPdfBooksForAudit: página no teto nativo
  // (600) e até 3 consultas em paralelo (pool de banco tem 3 threads).
  const fetchPage = (offset) => queryLibraryBooks({
    tab: 'all',
    categoryPath: '',
    includeSubgroups: true,
    format: 'pdf',
    query: '',
    sortBy: 'title',
    metaStatus: 'all',
    limit: FETCH_PAGE_SIZE,
    offset
  });
  const first = await fetchPage(0);
  const firstItems = Array.isArray(first && first.items) ? first.items : [];
  const total = Number(first && first.total) || firstItems.length;
  if (firstItems.length >= total || firstItems.length < FETCH_PAGE_SIZE) {
    return firstItems;
  }
  const offsets = [];
  for (let off = firstItems.length; off < total; off += FETCH_PAGE_SIZE) {
    offsets.push(off);
  }
  const pages = new Array(offsets.length);
  let nextIdx = 0;
  async function worker() {
    while (nextIdx < offsets.length) {
      const idx = nextIdx++;
      const res = await fetchPage(offsets[idx]);
      pages[idx] = Array.isArray(res && res.items) ? res.items : [];
    }
  }
  await Promise.all([worker(), worker(), worker()]);
  const all = firstItems.slice();
  for (const page of pages) {
    for (const it of page) all.push(it);
  }
  return all;
}

export let auditDataset = null;

export let auditDatasetInFlight = null;

export let auditDatasetGeneration = 0;

export function invalidatePdfAuditListCache() {
  auditDataset = null;
  auditDatasetGeneration += 1;
}

export function invalidateCorrectedBooksCountCache() {
  invalidatePdfAuditListCache();
}

export function auditDatasetIsFresh() {
  return Boolean(auditDataset &&
    auditDataset.catalogSeq === jobState.catalogMutatedSeq &&
    Date.now() - auditDataset.at < 120000);
}

export function yieldToMainThread() {
  return new Promise((resolve) => { setTimeout(resolve, 0); });
}

export async function fetchAuditDataset(onPartial = null) {
  if (auditDatasetInFlight) return auditDatasetInFlight;
  const generation = auditDatasetGeneration;
  const promise = (async () => {
    const [books, auditRes] = await Promise.all([
      listPdfBooksForAudit()
        .catch((err) => {
          // Método novo falhou: reserva paginada em vez de tela vazia.
          try {
            console.warn('[organizador] lista enxuta falhou, usando paginação:', err);
          } catch (ignored) { /* sem console */ }
          return null;
        })
        .then((slim) => (slim === null ? fetchAllLibraryPdfsFallback() : slim)),
      listPdfAuditStatuses('all').catch(() => ({ ok: false, items: [] }))
    ]);

    const auditMap = new Map();
    const auditItems = Array.isArray(auditRes && auditRes.items) ? auditRes.items : [];
    for (const a of auditItems) {
      if (a && a.path) auditMap.set(normalizePdfPathKey(a.path), a);
    }
    // Chaves do selo podem vir como /storage/emulated/0/... ou
    // /sdcard/...; normaliza os dois lados para o selo não sumir.
    const reviewedMap = {};
    const rawReviewedMap = getPdfReviewedBadgeMap() || {};
    for (const key of Object.keys(rawReviewedMap)) {
      reviewedMap[normalizePdfPathKey(key)] = rawReviewedMap[key];
    }

    const items = new Array(books.length);
    const CHUNK = 3000;
    for (let start = 0; start < books.length; start += CHUNK) {
      const end = Math.min(books.length, start + CHUNK);
      for (let i = start; i < end; i++) {
        const book = books[i];
        const key = normalizePdfPathKey(book.path);
        const audit = auditMap.get(key) || null;
        const cls = classifyPdfAudit(book, audit);
        const rawNote = audit && audit.note ? String(audit.note) : '';
        let auditNote = rawNote
          ? cleanStatusMsg(rawNote,
            'A última tentativa neste livro falhou. Tente de novo; se repetir, use Editar manualmente.')
          : '';
        // Nota antiga de "sucesso" não apresenta parcial como completo;
        // nota antiga de "não concluída/parcial" também não contradiz
        // livro já pronto nas três etapas.
        if (auditNote && cls.ready && !cls.partialCorrection &&
            /(não conclu|nao conclu|correção parcial|correcao parcial)/i.test(auditNote)) {
          auditNote = 'Última correção completa: o livro passou nas etapas 1 a 3.';
        } else if (cls.partialCorrection && !/parcial/i.test(auditNote)) {
          auditNote = `Correção parcial — ainda não está pronto. ${auditNote}`.trim();
        }
        items[i] = {
          ...book,
          audit,
          ...cls,
          isCorrectedBook: isCorrectedPdfBook(book),
          reviewedApproved: Boolean(reviewedMap[normalizePdfPathKey(book.path)]),
          failedPages: cls.failedPages,
          auditPageCount: Number(audit && audit.pageCount) ||
            Number(book.totalPages) || 0,
          sheetReportSummary: audit && audit.sheetReportSummary
            ? cleanStatusMsg(audit.sheetReportSummary, '') : '',
          auditNote
        };
      }
      if (end < books.length) {
        // Lista parcial utilizável enquanto o restante classifica, sem
        // travar rolagem/toque num bloco único de 23 mil itens.
        if (typeof onPartial === 'function') {
          try { onPartial(items.slice(0, end), books.length); } catch (err) { /* tela */ }
        }
        await yieldToMainThread();
      }
    }

    if (generation === auditDatasetGeneration) {
      auditDataset = {
        items,
        at: Date.now(),
        catalogSeq: jobState.catalogMutatedSeq
      };
    }
    return items;
  })();
  auditDatasetInFlight = promise;
  try {
    return await promise;
  } finally {
    if (auditDatasetInFlight === promise) auditDatasetInFlight = null;
  }
}

export function normalizePersonalFilter(raw) {
  return String(raw || '')
    .replace(/\\/g, '/')
    .split('/')
    .map((part) => part.trim())
    .filter(Boolean)
    .join('/');
}

export function matchesPersonalFilter(item, normFilter) {
  if (!normFilter) return true;
  const cat = String(item.categoryPath || '');
  if (cat === normFilter || cat.startsWith(`${normFilter}/`)) return true;
  const all = String(item.allCategories || '');
  return all.includes(`\n${normFilter}\n`) ||
    all.includes(`\n${normFilter}/`);
}

export function matchesSearchQuery(item, tokens) {
  if (!tokens.length) return true;
  let hay = item._ocrSearchHay;
  if (typeof hay !== 'string') {
    const year = Number(item.pubYear) || 0;
    hay = [
      item.title, item.author, item.bookGenre, item.subject,
      item.publisher, year === -1 ? 'sem data' : String(year || ''),
      item.fileName, item.categoryPath
    ].join('\n').toLowerCase();
    item._ocrSearchHay = hay;
  }
  for (const token of tokens) {
    if (!hay.includes(token)) return false;
  }
  return true;
}

export function emptyAuditCounts(totalPdfs) {
  return {
    totalPdfs,
    ready: 0,
    readyDigital: 0,
    readyOcrCached: 0,
    readySingleVertical: 0,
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
}

export function countAuditItems(items) {
  const counts = emptyAuditCounts(items.length);
  for (const it of items) {
    if (it.ocrStatus === 'digital') counts.digital++;
    else if (it.ocrStatus === 'ocr_cached') counts.ocrCached++;
    else if (it.ocrStatus === 'needs_ocr') counts.needsOcr++;
    else if (it.ocrStatus === 'unchecked') counts.unchecked++;
    if (it.ready) {
      counts.ready++;
      if (it.ocrStatus === 'digital') counts.readyDigital++;
      else if (it.ocrStatus === 'ocr_cached') counts.readyOcrCached++;
      if (it.singleVerticalPagesCount > 0) counts.readySingleVertical++;
    }
    if (it.pendingLayoutCheck) {
      counts.pendingLayoutCheck++;
      counts.pendingRotationCheck++;
    }
    if (it.hasSpreadPages) counts.hasSpread++;
    if (it.needsRotation) counts.needsRotation++;
    if (it.needsLayoutFix) counts.needsLayoutFix++;
    if (it.stage1RotatedSpread) counts.stage1RotatedSpread++;
    if (it.stage2DoublePages) counts.stage2DoublePages++;
    if (it.stage3NativeOcr) counts.stage3NativeOcr++;
    if (it.separatorQueue) counts.separatorQueue++;
    if (it.separatorOnlyQueue) counts.separatorOnlyQueue++;
    if (it.partialCorrection) counts.partialCorrection++;
    if (it.uncertainSpreadPagesCount > 0) counts.uncertainSpread++;
    if (it.singleVerticalPagesCount > 0) counts.singleVertical++;
    if (it.localQueue) {
      counts.localQueue++;
      counts.needsLocal++;
      counts.needsAi++; // compatibilidade com a UI atual (fila local)
    }
    if (it.manualEligible) counts.manualEligible++;
    if (it.algorithmAttempted) counts.algorithmAttempted++;
    if (it.isCorrectedBook) counts.correctedBooksInFilter++;
    if (it.reviewedApproved) counts.reviewedApproved++;
  }
  counts.pendingAuditTotal = counts.unchecked + counts.pendingLayoutCheck;
  return counts;
}

export function filterAndCountAuditItems(allItems, personalFilter, searchQuery) {
  const normFilter = normalizePersonalFilter(personalFilter);
  const tokens = String(searchQuery || '').trim().toLowerCase()
    .split(/\s+/).filter(Boolean);
  const items = [];
  // Total de corrigidos da classificação Pessoal SEM a busca de texto:
  // a aba "Corrigidos p/ revisar" e o botão do revisor contam os
  // corrigidos existentes, não os que combinam com o texto digitado.
  let correctedTotal = 0;
  for (const item of allItems) {
    if (!matchesPersonalFilter(item, normFilter)) continue;
    if (item.isCorrectedBook) correctedTotal++;
    if (matchesSearchQuery(item, tokens)) items.push(item);
  }
  const counts = countAuditItems(items);
  counts.correctedBooks = correctedTotal;
  return { items, counts };
}

export function getCachedPdfBooksWithAudit({
  personalFilter = '',
  searchQuery = ''
} = {}) {
  if (!auditDataset) return null;
  return {
    ...filterAndCountAuditItems(auditDataset.items, personalFilter, searchQuery),
    stale: !auditDatasetIsFresh(),
    cachedAt: auditDataset.at
  };
}

export async function loadPdfBooksWithAudit({
  personalFilter = '',
  searchQuery = '',
  forceRefresh = false,
  onProgress = null
} = {}) {
  ensureNativeAuditHooks();
  if (!forceRefresh && auditDatasetIsFresh()) {
    return filterAndCountAuditItems(
      auditDataset.items, personalFilter, searchQuery);
  }
  const allItems = await fetchAuditDataset((partialItems, totalBooks) => {
    if (typeof onProgress !== 'function') return;
    onProgress({
      ...filterAndCountAuditItems(partialItems, personalFilter, searchQuery),
      partial: true,
      loadedBooks: partialItems.length,
      totalBooks
    });
  });
  return filterAndCountAuditItems(allItems, personalFilter, searchQuery);
}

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

  // Marca já no toque: segundo toque durante a preparação não duplica o lote.
  jobState.running = true;
  jobState.mode = 'audit';
  jobState.statusMsg = 'Preparando a lista de PDFs para as etapas 1-3...';
  notifyJobListeners();
  let items;
  try {
    ({ items } = await loadPdfBooksWithAudit({ personalFilter, searchQuery, forceRefresh: true }));
  } catch (err) {
    jobState.running = false;
    jobState.statusMsg = sanitizeUserMessage(err, {
      fallback: 'Não foi possível preparar a lista de PDFs. Tente de novo.'
    });
    notifyJobListeners();
    eventBus.emit(EVENTS.TOAST, jobState.statusMsg);
    return false;
  }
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
    jobState.running = false;
    jobState.statusMsg = 'Todos os PDFs deste filtro já foram verificados.';
    notifyJobListeners();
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
        auditRuntime.lastNativeUpdateSeqSeen = 0;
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
          if (cls.rotatedSpreadPagesCount > 0) tags.push(`Etapa 1: ${cls.rotatedSpreadPagesCount} ${Number(cls.rotatedSpreadPagesCount)===1?'folha':'folhas'} dupla(s) girada(s)`);
          if (cls.normalSpreadPagesCount > 0) tags.push(`Etapa 2: ${cls.normalSpreadPagesCount} ${Number(cls.normalSpreadPagesCount)===1?'folha':'folhas'} dupla(s) deitada(s)`);
          if (cls.uncertainSpreadPagesCount > 0) tags.push(`${cls.uncertainSpreadPagesCount} ${Number(cls.uncertainSpreadPagesCount)===1?'folha':'folhas'} duvidosa(s) sem cortar`);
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
          detail: `${jobState.ok} ${Number(jobState.ok)===1?'analisado':'analisados'} • ${foundVertical} etapa 1 • ${foundSpreads} etapa 2 • ${jobState.needsLocalCount} p/ correção local`
        });
        notifyJobListeners();
      }

      if (!bgTask.isStopped()) {
        const msg = `Etapas 1-3 concluídas: ${jobState.ok} ${Number(jobState.ok)===1?'PDF':'PDFs'}, ${foundVertical} com folha dupla girada, ${foundSpreads} com páginas duplas, ${jobState.needsLocalCount} p/ correção local.`;
        jobState.running = false;
        jobState.paused = false;
        jobState.currentTitle = '';
        jobState.statusMsg = msg;
        auditRuntime.activeBgTask = null;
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
        auditRuntime.activeBgTask = null;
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
      auditRuntime.activeBgTask = null;
      bgTask.fail(msg);
      eventBus.emit(EVENTS.TOAST, msg);
      notifyJobListeners();
    }
  })();

  return true;
}


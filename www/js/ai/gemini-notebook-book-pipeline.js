/**
 * Pipeline de Leitura Integral de Livros por Partes (Map-Reduce Cumulativo + Checkpoint) — Notebook v2.2.
 * - Delega constantes, prompts, divisão de blocos e regras de erro para `gemini-notebook-book-helpers.js`.
 * - PDF: usa PdfOfflineOcrEngine (texto digital + OCR local off-line) sem alterar o arquivo original.
 * - EPUB: extrai texto limpo de todos os capítulos localmente (0 tokens na extração).
 * - Otimização custo-benefício:
 *   • Obras curtas/médias (<= 85k chars Free / <= 125k Pro): passagem única direta (1 chamada só).
 *   • Obras longas: blocos calibrados (75k chars na Free Tier / 110k chars na Pro).
 * - Blindagem contra perda em 2º plano:
 *   • Checkpoint atômico no IndexedDB após extração/OCR e após cada parte Map concluída.
 *   • Retentativa automática (até 3 retentativas com backoff + `retryAfterSec`) em quedas de rede,
 *     429 e 503 / High Demand, sem repetir erros definitivos como HTTP 402.
 *   • Grava a fonte diretamente no caderno ao concluir e enriquece a Biblioteca v6 sem alterar Pessoal.
 */

import { eventBus, EVENTS } from '../core/events.js';
import { callGeminiGenerateContent } from './gemini-client.js';
import {
  getGeminiConfig,
  hasGeminiApiKey,
  getBackgroundPacingDelayMs,
  resolveExecutionInstanceOrder
} from './gemini-config.js';
import { startBackgroundTask } from './ai-background-controller.js';
import { addSourceToNotebook } from './gemini-notebook-store.js';
import {
  buildBookJobId,
  saveBookJobCheckpoint,
  getBookJob,
  deleteBookJob,
  pruneExpiredBookJobs
} from './gemini-notebook-job-store.js';
import {
  MAP_MAX_OUTPUT_TOKENS,
  REDUCE_MAX_OUTPUT_TOKENS,
  MAX_SOURCE_DIGEST_CHARS,
  MAX_RETRIES_PER_STEP,
  RETRY_DELAYS_MS,
  MAP_SYSTEM_PROMPT,
  REDUCE_SYSTEM_PROMPT,
  SINGLE_PASS_SYSTEM_PROMPT,
  stripHtmlPlain,
  parseJsonSafe,
  buildBlockDescriptor,
  splitUnitsIntoMapBlocks,
  getBlockTargetCharsForInstance,
  getSinglePassLimitForInstance,
  isRetryableBackgroundError,
  formatFriendlyError,
  sanitizeBookForCheckpoint,
  notifyNotebookSourceAdded
} from './gemini-notebook-book-helpers.js';
import {
  openEpubBook,
  loadEpubChapter,
  updateLibraryBookMeta
} from '../formats/library-service.js';
import {
  isPdfOfflineOcrAvailable,
  analyzePdfForChunking,
  extractPdfRangeWithControls,
  extractPdfOutline
} from '../formats/library-pdf-ocr-service.js';
import {
  replaceBookToc,
  saveBookEnrichment,
  saveBookBookmark
} from '../formats/library-study-service.js';

async function callGeminiWithRetry({
  bgTask,
  stepLabel,
  requestParams
}) {
  let lastErr = null;
  for (let attempt = 0; attempt < MAX_RETRIES_PER_STEP; attempt++) {
    await bgTask.waitIfPaused();
    if (bgTask.isStopped()) {
      const ab = new Error('Leitura integral interrompida pelo usuário.');
      ab.code = 'ABORTED';
      throw ab;
    }

    try {
      return await callGeminiGenerateContent({
        ...requestParams,
        signal: bgTask.signal
      });
    } catch (err) {
      lastErr = err;
      if (bgTask.isStopped() || !isRetryableBackgroundError(err) || attempt >= MAX_RETRIES_PER_STEP - 1) {
        throw err;
      }

      const status = Number(err && err.status) || 0;
      const retryAfterSec = Math.max(0, Number(err && err.retryAfterSec) || 0);
      const rawMsg = String((err && err.message) || err || '');
      const isQuota = status === 429 || /429|quota|rate|resource_exhausted/i.test(rawMsg);
      const isHighDemand = status === 503 || /503|high\s*demand|spikes?\s*in\s*demand|overloaded|sobrecarregado|unavailable/i.test(rawMsg);

      const baseDelay = RETRY_DELAYS_MS[attempt] || 45000;
      let waitMs = baseDelay;
      if (isQuota) waitMs = Math.max(waitMs, 30000);
      if (isHighDemand) waitMs = Math.max(waitMs, 20000);
      if (retryAfterSec > 0) {
        waitMs = Math.min(90000, Math.max(waitMs, retryAfterSec * 1000));
      }

      const waitSec = Math.max(1, Math.round(waitMs / 1000));
      const causeLabel = isHighDemand
        ? 'Servidor sobrecarregado (503 / alta demanda)'
        : (isQuota ? 'Limite temporário de cota (429)' : 'Oscilação de rede');

      console.warn(
        `[NotebookBookPipeline] ${causeLabel} em ${stepLabel} (tentativa ${attempt + 1}/${MAX_RETRIES_PER_STEP}, aguardando ${waitSec}s):`,
        rawMsg
      );

      bgTask.update({
        detail: `${causeLabel} em ${stepLabel}. Nova tentativa (${attempt + 2}/${MAX_RETRIES_PER_STEP}) em ${waitSec}s...`
      });

      await bgTask.sleepWithControls(waitMs, {
        cooldownReason: `${causeLabel} — retomando (${attempt + 2}/${MAX_RETRIES_PER_STEP}) em ${waitSec}s...`
      });
    }
  }
  throw lastErr || new Error(`Falha ao processar ${stepLabel}.`);
}

async function persistLibraryOutputs({
  book,
  spanLabel,
  consolidated,
  finalToc,
  nativeTocItems,
  detectedHighlights,
  saveToLibrary,
  saveHighlights
}) {
  if (!saveToLibrary || !book.id) return 0;

  if (finalToc.length > 0) {
    await replaceBookToc(book.id, finalToc, {
      source: nativeTocItems.length > 0 ? 'native' : 'ai',
      preserveUserEntries: true
    }).catch(() => {});
  }

  // Atualiza os 6 campos bibliográficos básicos quando vazios (Pessoal NUNCA é enviado)
  const metaPatch = {};
  if (consolidated.title && !book.metaSource) metaPatch.title = String(consolidated.title).trim();
  if (consolidated.author && !book.author) metaPatch.author = String(consolidated.author).trim();
  if (consolidated.bookGenre && !book.bookGenre) metaPatch.bookGenre = String(consolidated.bookGenre).trim();
  if (consolidated.subject && !book.subject) metaPatch.subject = String(consolidated.subject).trim();
  if (consolidated.publisher && !book.publisher) metaPatch.publisher = String(consolidated.publisher).trim();
  if (Number(consolidated.pubYear) > 1450 && !book.pubYear) metaPatch.pubYear = Number(consolidated.pubYear);
  if (Object.keys(metaPatch).length > 0) {
    metaPatch.metaSource = book.metaSource || 'ai';
    metaPatch.metaAiNote = `Enriquecido via Leitura Integral (${spanLabel})`;
    await updateLibraryBookMeta(book.id, metaPatch).catch(() => {});
  }

  await saveBookEnrichment(book.id, {
    language: String(consolidated.language || '').trim(),
    edition: String(consolidated.edition || '').trim(),
    translator: String(consolidated.translator || '').trim(),
    isbn: String(consolidated.isbn || '').trim(),
    depthLevel: String(consolidated.depthLevel || '').trim(),
    perspective: String(consolidated.perspective || '').trim(),
    bibleScope: String(consolidated.bibleScope || '').trim(),
    tags: String(consolidated.tags || '').trim(),
    aiSummary: String(consolidated.aiSummary || '').trim(),
    keyTakeaways: String(consolidated.keyTakeaways || '').trim(),
    tocExtracted: finalToc.length > 0,
    enrichedSource: 'ai'
  }).catch(() => {});

  let hlSaved = 0;
  if (saveHighlights && detectedHighlights.length > 0) {
    for (const hl of detectedHighlights.slice(0, 12)) {
      await saveBookBookmark(book.id, {
        pageNumber: hl.pageNumber || 0,
        chapterIndex: hl.chapterIndex ?? -1,
        label: hl.label,
        note: hl.note,
        color: hl.color || 'study',
        kind: 'ai_highlight'
      }).catch(() => {});
      hlSaved++;
    }
  }
  return hlSaved;
}

/**
 * Executa (ou retoma) a leitura integral de um livro (PDF ou EPUB), salva checkpoints
 * atômicos a cada etapa, grava a fonte no caderno (quando `notebookId` é informado)
 * e alimenta Sumário + Metadados Enriquecidos + Destaques IA na Biblioteca v6.
 */
export async function processFullBookForNotebookAndLibrary(book, {
  modelId = '',
  startPage = 1,
  endPage = 0,
  saveToLibrary = true,
  saveHighlights = true,
  notebookId = '',
  resumeJobId = '',
  forceRestart = false,
  onProgress = null
} = {}) {
  if (!book || !book.path) {
    throw new Error('Livro inválido para leitura integral.');
  }

  const fmt = String(book.format || '').toLowerCase();
  const isPdf = fmt === 'pdf';
  const isEpub = fmt === 'epub';
  if (!isPdf && !isEpub) {
    throw new Error('A leitura integral suporta apenas livros PDF e EPUB.');
  }

  pruneExpiredBookJobs().catch(() => {});

  const cfg = getGeminiConfig();
  const chosenModel = modelId || (cfg.routingMode && cfg.routingMode !== 'auto' ? cfg.routingMode : 'gemini-3.5-flash-lite');
  const instRes = resolveExecutionInstanceOrder({ taskKind: 'background' });
  let activeInstance = instRes.order[0] || 'free';

  const emitProg = (payload) => {
    if (typeof onProgress === 'function') {
      try { onProgress(payload); } catch (e) { /* noop */ }
    }
  };

  // Carrega checkpoint existente (quando disponível e não forçado a reiniciar)
  const computedJobId = resumeJobId || buildBookJobId(notebookId, book.path, startPage, endPage);
  let existingJob = null;
  if (!forceRestart) {
    existingJob = await getBookJob(computedJobId);
  }

  const isResuming = Boolean(existingJob && existingJob.status !== 'completed');
  const job = isResuming
    ? {
        ...existingJob,
        notebookId: String(notebookId || existingJob.notebookId || ''),
        status: existingJob.extractionDone ? 'mapping' : 'extracting',
        lastError: '',
        updatedAt: Date.now()
      }
    : {
        id: computedJobId,
        notebookId: String(notebookId || ''),
        status: 'extracting',
        book: sanitizeBookForCheckpoint(book, fmt),
        options: {
          modelId: chosenModel,
          startPage: Math.max(1, Math.trunc(Number(startPage) || 1)),
          endPage: Math.max(0, Math.trunc(Number(endPage) || 0)),
          saveToLibrary: Boolean(saveToLibrary),
          saveHighlights: Boolean(saveHighlights)
        },
        spanLabel: '',
        extractionDone: false,
        units: [],
        nativeTocItems: [],
        blockTargetChars: 0,
        totalParts: 0,
        completedParts: [],
        detectedToc: [],
        detectedHighlights: [],
        tokensUsed: 0,
        lastInstance: activeInstance,
        lastError: '',
        createdAt: Date.now(),
        updatedAt: Date.now()
      };

  const bgTask = startBackgroundTask({
    title: `Leitura Integral: ${book.title || book.fileName || 'Livro'}`,
    kind: 'notebook_full_book',
    instance: activeInstance,
    modelId: chosenModel,
    total: 100,
    detail: isResuming
      ? `Retomando checkpoint salvo (${job.completedParts.length}/${job.totalParts || '?'} partes)...`
      : 'Preparando extração local off-line (0 tokens)...',
    canPause: true
  });

  if (job.tokensUsed > 0) {
    bgTask.update({ addTokens: job.tokensUsed });
  }

  await saveBookJobCheckpoint(job);

  try {
    // ------------------------------------------------------------------------
    // ETAPA 1: EXTRAÇÃO LOCAL OFF-LINE (0 TOKENS) — PULADA SE JÁ SALVA NO CHECKPOINT
    // ------------------------------------------------------------------------
    let units = Array.isArray(job.units) ? job.units : [];
    let nativeTocItems = Array.isArray(job.nativeTocItems) ? job.nativeTocItems : [];
    let spanLabel = String(job.spanLabel || '');

    if (!job.extractionDone || !units.length) {
      units = [];
      nativeTocItems = [];

      if (isPdf) {
        if (!isPdfOfflineOcrAvailable()) {
          throw new Error('O motor local PdfBox/ML Kit OCR está disponível apenas no APK Android instalado.');
        }

        const analysis = await analyzePdfForChunking(book.path);
        const totalPages = Math.max(1, Number(analysis && analysis.pageCount) || 1);
        const safeStart = Math.max(1, Math.min(totalPages, Math.trunc(Number(startPage) || 1)));
        const safeEnd = endPage > 0
          ? Math.max(safeStart, Math.min(totalPages, Math.trunc(Number(endPage))))
          : totalPages;
        spanLabel = `págs. ${safeStart}–${safeEnd} de ${totalPages}`;

        try {
          const outline = await extractPdfOutline(book.path);
          if (outline && Array.isArray(outline.items) && outline.items.length > 0) {
            nativeTocItems = outline.items;
          }
        } catch (e) {
          // segue sem outline nativo
        }

        emitProg({ stage: 'extract', pct: 5, text: `Extraindo texto/OCR off-line (${spanLabel})...` });
        const extracted = await extractPdfRangeWithControls(book.path, {
          startPage: safeStart,
          endPage: safeEnd,
          useOcrFallback: true,
          externalBgTask: bgTask,
          onStep: (st) => {
            const pct = Math.min(40, Math.round((st.donePages / Math.max(1, st.totalToRead)) * 40));
            bgTask.update({
              done: pct,
              total: 100,
              currentItem: `Extraindo págs. ${st.startPage}–${st.endPage} de ${safeEnd}`,
              detail: `Digital: ${st.digitalPages} • OCR off-line: ${st.ocrPages}`
            });
            emitProg({
              stage: 'extract',
              pct,
              text: `Extração off-line: págs. ${st.startPage}–${st.endPage} (${st.digitalPages} dig. / ${st.ocrPages} OCR)`
            });
          }
        });

        const pages = Array.isArray(extracted && extracted.pages) ? extracted.pages : [];
        for (const p of pages) {
          if (p && String(p.text || '').trim()) {
            units.push({
              kind: 'pdf',
              pageNumber: Number(p.pageNumber) || 0,
              chapterIndex: -1,
              title: `Página ${p.pageNumber}`,
              text: p.text
            });
          }
        }
      } else {
        const meta = await openEpubBook(book.path);
        const totalCh = Math.max(0, Number(meta && meta.chapterCount) || 0);
        if (totalCh <= 0) throw new Error('EPUB sem capítulos legíveis.');

        if (Array.isArray(meta && meta.toc)) {
          nativeTocItems = meta.toc.map((t) => ({
            title: t.label || '',
            level: Number(t.level) || 0,
            pageNumber: 0,
            chapterIndex: Number(t.chapterIndex) || 0,
            fragment: t.fragment || '',
            source: 'native'
          }));
        }

        const safeStartIdx = Math.max(0, Math.min(totalCh - 1, (Math.trunc(Number(startPage) || 1) - 1)));
        const safeEndIdx = endPage > 0
          ? Math.max(safeStartIdx, Math.min(totalCh - 1, Math.trunc(Number(endPage)) - 1))
          : (totalCh - 1);
        spanLabel = `caps. ${safeStartIdx + 1}–${safeEndIdx + 1} de ${totalCh}`;

        for (let i = safeStartIdx; i <= safeEndIdx; i++) {
          await bgTask.waitIfPaused();
          if (bgTask.isStopped()) {
            const ab = new Error('Leitura interrompida pelo usuário.');
            ab.code = 'ABORTED';
            throw ab;
          }
          const ch = await loadEpubChapter(book.path, i);
          const plain = stripHtmlPlain(ch && ch.html);
          if (plain) {
            units.push({
              kind: 'epub',
              pageNumber: 0,
              chapterIndex: i,
              title: (ch && ch.title) || `Capítulo ${i + 1}`,
              text: plain
            });
          }
          const pct = Math.min(40, Math.round(((i - safeStartIdx + 1) / Math.max(1, safeEndIdx - safeStartIdx + 1)) * 40));
          bgTask.update({
            done: pct,
            total: 100,
            currentItem: `Capítulo ${i + 1} de ${safeEndIdx + 1}`,
            detail: 'Extraindo EPUB localmente (0 tokens)...'
          });
          emitProg({ stage: 'extract', pct, text: `Extraindo EPUB: cap. ${i + 1}/${safeEndIdx + 1}...` });
        }
      }

      if (!units.length) {
        throw new Error('Não foi possível extrair texto legível deste documento.');
      }

      job.units = units;
      job.nativeTocItems = nativeTocItems;
      job.spanLabel = spanLabel;
      job.extractionDone = true;
      job.status = 'mapping';
      await saveBookJobCheckpoint(job);
    } else {
      bgTask.update({
        done: 40,
        total: 100,
        currentItem: 'Extração local recuperada do checkpoint',
        detail: `${units.length} unidade(s) já prontas (0 tokens gastos).`
      });
      emitProg({ stage: 'extract', pct: 40, text: 'Extração local restaurada do checkpoint.' });
    }

    // Sem chave de IA: entrega a fonte extraída off-line e o sumário nativo
    if (!hasGeminiApiKey()) {
      const rawJoined = units
        .map((u) => (u.kind === 'pdf' ? `[Pág. ${u.pageNumber}]\n${u.text}` : `[Cap. ${u.chapterIndex + 1}: ${u.title}]\n${u.text}`))
        .join('\n\n')
        .slice(0, MAX_SOURCE_DIGEST_CHARS);

      if (saveToLibrary && book.id && nativeTocItems.length > 0) {
        await replaceBookToc(book.id, nativeTocItems, { source: 'native', preserveUserEntries: true }).catch(() => {});
      }

      const offlineSource = {
        type: 'library',
        title: book.title || book.fileName || 'Livro',
        subtitle: `${fmt.toUpperCase()} • Extração off-line (${spanLabel})`,
        content: rawJoined,
        meta: {
          bookId: book.id || 0,
          path: book.path,
          format: fmt,
          spanLabel,
          fullBook: true
        }
      };

      let savedToNotebook = false;
      if (job.notebookId) {
        await addSourceToNotebook(job.notebookId, offlineSource);
        savedToNotebook = true;
        notifyNotebookSourceAdded(job.notebookId, offlineSource.title);
      }

      await deleteBookJob(job.id);
      bgTask.finish('Extração off-line concluída (sem análise IA por falta de chave).');
      return {
        ok: true,
        usedAi: false,
        savedToNotebook,
        source: offlineSource,
        tocCount: nativeTocItems.length,
        enriched: false,
        tokensUsed: 0
      };
    }

    // ------------------------------------------------------------------------
    // ETAPA 2: PASSAGEM ÚNICA DIRETA (OBRAS CURTAS/MÉDIAS) OU MAP-REDUCE OTIMIZADO
    // ------------------------------------------------------------------------
    const totalExtractedChars = units.reduce((acc, u) => acc + String(u.text || '').length, 0);
    const singlePassLimit = getSinglePassLimitForInstance(activeInstance);
    const canUseSinglePass = totalExtractedChars <= singlePassLimit && (!job.completedParts || job.completedParts.length === 0);

    let consolidated = {};
    let partResults = [];
    let detectedToc = Array.isArray(job.detectedToc) ? [...job.detectedToc] : [];
    let detectedHighlights = Array.isArray(job.detectedHighlights) ? [...job.detectedHighlights] : [];
    let partsProcessedCount = 1;

    if (canUseSinglePass) {
      job.totalParts = 1;
      job.status = 'reducing';
      await saveBookJobCheckpoint(job);

      bgTask.update({
        done: 55,
        total: 100,
        instance: activeInstance,
        currentItem: `Análise direta integral (${spanLabel})`,
        detail: 'Livro compacto: processando em 1 única chamada para máxima economia...'
      });
      emitProg({ stage: 'map', pct: 55, text: 'Livro compacto: processando em 1 chamada única...' });

      const fullBlock = buildBlockDescriptor(units, 1);
      const singlePrompt = [
        `Livro: ${book.title || book.fileName || ''}`,
        book.author ? `Autor conhecido: ${book.author}` : '',
        `Formato: ${fmt.toUpperCase()} (${spanLabel})`,
        nativeTocItems.length
          ? `Sumário nativo (${nativeTocItems.length} itens):\n${nativeTocItems.slice(0, 80).map((t) => `- [nv.${t.level}] ${t.title} (${isPdf ? `p.${t.pageNumber}` : `cap.${(t.chapterIndex || 0) + 1}`})`).join('\n')}`
          : '',
        '--- TEXTO INTEGRAL ---',
        fullBlock.text
      ].filter(Boolean).join('\n\n');

      const singleRes = await callGeminiWithRetry({
        bgTask,
        stepLabel: 'análise direta integral',
        requestParams: {
          modelId: chosenModel,
          systemInstruction: SINGLE_PASS_SYSTEM_PROMPT,
          contents: [{ role: 'user', parts: [{ text: singlePrompt }] }],
          thinkingLevel: 'MEDIUM',
          maxOutputTokens: REDUCE_MAX_OUTPUT_TOKENS,
          taskKind: 'background'
        }
      });

      activeInstance = singleRes.instance || activeInstance;
      const su = singleRes.usageMetadata || {};
      const stepTokens = Number(su.totalTokenCount) || ((Number(su.promptTokenCount) || 0) + (Number(su.candidatesTokenCount) || 0));
      job.tokensUsed += stepTokens;
      job.lastInstance = activeInstance;
      bgTask.update({ done: 92, instance: activeInstance, modelId: singleRes.modelId || chosenModel, addTokens: stepTokens });

      consolidated = parseJsonSafe(singleRes.text) || {};
      partResults = [{
        partIndex: 1,
        label: fullBlock.label,
        summary: String(consolidated.aiSummary || singleRes.text || '').trim().slice(0, 6000),
        keyArguments: Array.isArray(consolidated.keyArguments) ? consolidated.keyArguments : [],
        bibleRefs: Array.isArray(consolidated.bibleRefs) ? consolidated.bibleRefs : []
      }];

      if (Array.isArray(consolidated.highlights)) {
        for (const hl of consolidated.highlights.slice(0, 12)) {
          if (hl && String(hl.label || '').trim()) {
            detectedHighlights.push({
              label: String(hl.label).trim(),
              note: String(hl.note || '').trim(),
              pageNumber: Math.max(0, Number(hl.pageNumber) || fullBlock.startPage || 0),
              chapterIndex: hl.chapterIndex !== undefined ? Number(hl.chapterIndex) : (isEpub ? fullBlock.startChapter : -1),
              color: String(hl.color || 'study')
            });
          }
        }
      }
      partsProcessedCount = 1;
    } else {
      // Trava o tamanho do bloco no checkpoint para retomada 100% determinística
      const targetChars = job.blockTargetChars > 0
        ? job.blockTargetChars
        : getBlockTargetCharsForInstance(activeInstance);
      const mapBlocks = splitUnitsIntoMapBlocks(units, targetChars);
      job.blockTargetChars = targetChars;
      job.totalParts = mapBlocks.length;
      partsProcessedCount = mapBlocks.length;
      await saveBookJobCheckpoint(job);

      const doneByIndex = new Map();
      for (const prev of (Array.isArray(job.completedParts) ? job.completedParts : [])) {
        if (prev && prev.partIndex) doneByIndex.set(Number(prev.partIndex), prev);
      }

      for (let i = 0; i < mapBlocks.length; i++) {
        await bgTask.waitIfPaused();
        if (bgTask.isStopped()) {
          const ab = new Error('Leitura integral interrompida pelo usuário.');
          ab.code = 'ABORTED';
          throw ab;
        }

        const blk = mapBlocks[i];
        const pct = 40 + Math.round(((i + 1) / (mapBlocks.length + 1)) * 48);

        if (doneByIndex.has(blk.partIndex)) {
          bgTask.update({
            done: pct,
            total: 100,
            instance: activeInstance,
            currentItem: `Parte ${i + 1}/${mapBlocks.length} já salva (${blk.label})`,
            detail: 'Pulando bloco recuperado do checkpoint...'
          });
          continue;
        }

        bgTask.update({
          done: pct,
          total: 100,
          instance: activeInstance,
          currentItem: `Analisando parte ${i + 1}/${mapBlocks.length} (${blk.label})`,
          detail: `Checkpoint ativo (${doneByIndex.size}/${mapBlocks.length} salvas)`
        });
        emitProg({
          stage: 'map',
          pct,
          text: `IA analisando parte ${i + 1} de ${mapBlocks.length} (${blk.label})...`
        });

        const userPrompt = [
          `Livro: ${book.title || book.fileName || ''}`,
          book.author ? `Autor conhecido: ${book.author}` : '',
          `Parte ${i + 1} de ${mapBlocks.length} (${blk.label})`,
          '--- TEXTO DESTA PARTE ---',
          blk.text
        ].filter(Boolean).join('\n');

        const res = await callGeminiWithRetry({
          bgTask,
          stepLabel: `parte ${i + 1}/${mapBlocks.length}`,
          requestParams: {
            modelId: chosenModel,
            systemInstruction: MAP_SYSTEM_PROMPT,
            contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
            thinkingLevel: 'LOW',
            maxOutputTokens: MAP_MAX_OUTPUT_TOKENS,
            taskKind: 'background'
          }
        });

        activeInstance = res.instance || activeInstance;
        const u = res.usageMetadata || {};
        const stepTokens = Number(u.totalTokenCount) || ((Number(u.promptTokenCount) || 0) + (Number(u.candidatesTokenCount) || 0));
        job.tokensUsed += stepTokens;
        job.lastInstance = activeInstance;
        bgTask.update({ instance: activeInstance, modelId: res.modelId || chosenModel, addTokens: stepTokens });

        const parsed = parseJsonSafe(res.text);
        let partEntry;
        if (parsed && typeof parsed === 'object') {
          partEntry = {
            partIndex: blk.partIndex,
            label: blk.label,
            summary: String(parsed.partSummary || '').trim(),
            keyArguments: Array.isArray(parsed.keyArguments) ? parsed.keyArguments : [],
            bibleRefs: Array.isArray(parsed.bibleRefs) ? parsed.bibleRefs : []
          };
          if (Array.isArray(parsed.chaptersDetected)) {
            for (const ch of parsed.chaptersDetected) {
              if (ch && String(ch.title || '').trim()) {
                detectedToc.push({
                  title: String(ch.title).trim(),
                  level: Math.max(0, Math.min(3, Number(ch.level) || 0)),
                  pageNumber: Math.max(0, Number(ch.pageNumber) || blk.startPage || 0),
                  chapterIndex: ch.chapterIndex !== undefined ? Number(ch.chapterIndex) : (isEpub ? blk.startChapter : -1),
                  chapterSummary: String(ch.chapterSummary || '').trim(),
                  source: 'ai'
                });
              }
            }
          }
          if (Array.isArray(parsed.highlights)) {
            for (const hl of parsed.highlights.slice(0, 3)) {
              if (hl && String(hl.label || '').trim()) {
                detectedHighlights.push({
                  label: String(hl.label).trim(),
                  note: String(hl.note || '').trim(),
                  pageNumber: Math.max(0, Number(hl.pageNumber) || blk.startPage || 0),
                  chapterIndex: hl.chapterIndex !== undefined ? Number(hl.chapterIndex) : (isEpub ? blk.startChapter : -1),
                  color: String(hl.color || 'study')
                });
              }
            }
          }
        } else {
          partEntry = {
            partIndex: blk.partIndex,
            label: blk.label,
            summary: String(res.text || '').trim().slice(0, 3500),
            keyArguments: [],
            bibleRefs: []
          };
        }

        doneByIndex.set(blk.partIndex, partEntry);

        // CHECKPOINT ATÔMICO IMEDIATO APÓS CADA PARTE CONCLUÍDA
        job.completedParts = Array.from(doneByIndex.values()).sort((a, b) => a.partIndex - b.partIndex);
        job.detectedToc = detectedToc;
        job.detectedHighlights = detectedHighlights;
        job.status = 'mapping';
        await saveBookJobCheckpoint(job);

        if (i < mapBlocks.length - 1 && !bgTask.isStopped()) {
          const paceMs = getBackgroundPacingDelayMs(activeInstance);
          await bgTask.sleepWithControls(paceMs, {
            cooldownReason: `Parte ${i + 1}/${mapBlocks.length} salva! Ritmo seguro (${activeInstance === 'pro' ? 'Pro' : 'Free'}): aguardando ${Math.max(1, Math.round(paceMs / 1000))}s...`
          });
        }
      }

      partResults = Array.from(doneByIndex.values()).sort((a, b) => a.partIndex - b.partIndex);

      // ----------------------------------------------------------------------
      // ETAPA 3 (REDUCE): CONSOLIDAÇÃO FINAL
      // ----------------------------------------------------------------------
      await bgTask.waitIfPaused();
      job.status = 'reducing';
      await saveBookJobCheckpoint(job);

      bgTask.update({
        done: 90,
        total: 100,
        currentItem: 'Consolidando ficha enriquecida e sumário...',
        detail: `${mapBlocks.length} parte(s) salvas e concluídas`
      });
      emitProg({ stage: 'reduce', pct: 90, text: 'Consolidando síntese integral e enriquecendo Biblioteca...' });

      const reduceInput = [
        `Livro: ${book.title || book.fileName || ''}`,
        `Formato: ${fmt.toUpperCase()} (${spanLabel})`,
        nativeTocItems.length
          ? `Sumário nativo detectado (${nativeTocItems.length} itens):\n${nativeTocItems.slice(0, 80).map((t) => `- [nv.${t.level}] ${t.title} (${isPdf ? `p.${t.pageNumber}` : `cap.${(t.chapterIndex || 0) + 1}`})`).join('\n')}`
          : `Capítulos detectados durante a leitura (${detectedToc.length} itens):\n${detectedToc.slice(0, 80).map((t) => `- [nv.${t.level}] ${t.title} (${isPdf ? `p.${t.pageNumber}` : `cap.${(t.chapterIndex || 0) + 1}`})`).join('\n')}`,
        '',
        '--- RESUMOS DAS PARTES ---',
        ...partResults.map((pr) => [
          `### Parte ${pr.partIndex} (${pr.label})`,
          pr.summary,
          pr.keyArguments.length ? `Argumentos: ${pr.keyArguments.join(' | ')}` : '',
          pr.bibleRefs.length ? `Passagens: ${pr.bibleRefs.join(', ')}` : ''
        ].filter(Boolean).join('\n'))
      ].join('\n\n').slice(0, 120000);

      const reduceRes = await callGeminiWithRetry({
        bgTask,
        stepLabel: 'consolidação final (Reduce)',
        requestParams: {
          modelId: chosenModel,
          systemInstruction: REDUCE_SYSTEM_PROMPT,
          contents: [{ role: 'user', parts: [{ text: reduceInput }] }],
          thinkingLevel: 'MEDIUM',
          maxOutputTokens: REDUCE_MAX_OUTPUT_TOKENS,
          taskKind: 'background'
        }
      });

      activeInstance = reduceRes.instance || activeInstance;
      const ru = reduceRes.usageMetadata || {};
      const reduceTokens = Number(ru.totalTokenCount) || ((Number(ru.promptTokenCount) || 0) + (Number(ru.candidatesTokenCount) || 0));
      job.tokensUsed += reduceTokens;
      job.lastInstance = activeInstance;
      bgTask.update({ done: 96, instance: activeInstance, addTokens: reduceTokens });

      consolidated = parseJsonSafe(reduceRes.text) || {};
    }

    const finalToc = nativeTocItems.length > 0
      ? nativeTocItems
      : (Array.isArray(consolidated.consolidatedToc) && consolidated.consolidatedToc.length > 0
          ? consolidated.consolidatedToc
          : detectedToc);

    const highlightsSaved = await persistLibraryOutputs({
      book,
      spanLabel,
      consolidated,
      finalToc,
      nativeTocItems,
      detectedHighlights,
      saveToLibrary,
      saveHighlights
    });

    // Monta o conteúdo completo e consultável para o Notebook
    const sourceContentParts = [
      `# ${consolidated.title || book.title || book.fileName}`,
      [
        consolidated.author || book.author ? `Autor: ${consolidated.author || book.author}` : '',
        consolidated.language ? `Idioma: ${consolidated.language}` : '',
        consolidated.depthLevel ? `Profundidade: ${consolidated.depthLevel}` : '',
        consolidated.perspective ? `Tradição/Abordagem: ${consolidated.perspective}` : '',
        consolidated.bibleScope ? `Escopo Bíblico: ${consolidated.bibleScope}` : '',
        consolidated.tags ? `Tags: ${consolidated.tags}` : ''
      ].filter(Boolean).join(' • '),
      '',
      consolidated.aiSummary ? `## Resumo Executivo Consolidado\n${consolidated.aiSummary}` : '',
      consolidated.keyTakeaways ? `## Principais Teses e Conclusões\n${consolidated.keyTakeaways}` : '',
      finalToc.length
        ? `## Sumário Estruturado (${finalToc.length} itens)\n${finalToc.slice(0, 120).map((t) => `- ${t.title} (${isPdf ? `pág. ${t.pageNumber || '?'}` : `cap. ${(Number(t.chapterIndex) || 0) + 1}`})${t.chapterSummary ? ` — ${t.chapterSummary}` : ''}`).join('\n')}`
        : '',
      '## Análise Detalhada por Partes',
      ...partResults.map((pr) => [
        `### Parte ${pr.partIndex} (${pr.label})`,
        pr.summary,
        pr.keyArguments.length ? `**Argumentos-chave:**\n${pr.keyArguments.map((a) => `- ${a}`).join('\n')}` : '',
        pr.bibleRefs.length ? `**Referências bíblicas:** ${pr.bibleRefs.join(', ')}` : ''
      ].filter(Boolean).join('\n\n'))
    ].filter(Boolean).join('\n\n').slice(0, MAX_SOURCE_DIGEST_CHARS);

    const finalSource = {
      type: 'library',
      title: consolidated.title || book.title || book.fileName || 'Livro',
      subtitle: `${fmt.toUpperCase()} • Leitura Integral (${spanLabel} • ${partsProcessedCount} ${partsProcessedCount === 1 ? 'etapa' : 'partes'})`,
      content: sourceContentParts,
      meta: {
        bookId: book.id || 0,
        path: book.path,
        format: fmt,
        spanLabel,
        fullBook: true,
        partsProcessed: partsProcessedCount,
        tocCount: finalToc.length
      }
    };

    // Grava diretamente no caderno para nunca perder o resultado caso a aba tenha sido fechada
    let savedToNotebook = false;
    if (job.notebookId) {
      await addSourceToNotebook(job.notebookId, finalSource);
      savedToNotebook = true;
      notifyNotebookSourceAdded(job.notebookId, finalSource.title);
    }

    await deleteBookJob(job.id);

    const doneMsg = `Leitura integral concluída (${partsProcessedCount} ${partsProcessedCount === 1 ? 'etapa' : 'partes'} • ${finalToc.length} capítulos no sumário).`;
    bgTask.finish(doneMsg);
    eventBus.emit(EVENTS.TOAST, doneMsg);

    return {
      ok: true,
      usedAi: true,
      savedToNotebook,
      instance: activeInstance,
      partsProcessed: partsProcessedCount,
      tocCount: finalToc.length,
      highlightsSaved,
      enriched: Boolean(saveToLibrary && book.id),
      tokensUsed: job.tokensUsed,
      source: finalSource
    };
  } catch (err) {
    const isAborted = Boolean(err && err.code === 'ABORTED');
    const friendly = isAborted
      ? 'Interrompida pelo usuário. Progresso salvo para retomar depois.'
      : formatFriendlyError(err);

    job.status = 'interrupted';
    job.lastError = friendly;
    await saveBookJobCheckpoint(job);

    if (!isAborted) {
      console.error('[NotebookBookPipeline] Falha preservando checkpoint:', friendly, err);
      bgTask.fail(friendly);
    }
    throw err;
  }
}

/**
 * Retoma um job de leitura integral previamente salvo no IndexedDB de checkpoints.
 */
export async function resumeBookImportJob(jobId, { onProgress = null } = {}) {
  const saved = await getBookJob(jobId);
  if (!saved || !saved.book || !saved.book.path) {
    throw new Error('Checkpoint de leitura integral não encontrado ou expirado.');
  }
  const opts = saved.options || {};
  return processFullBookForNotebookAndLibrary(saved.book, {
    modelId: opts.modelId || '',
    startPage: opts.startPage || 1,
    endPage: opts.endPage || 0,
    saveToLibrary: opts.saveToLibrary !== false,
    saveHighlights: opts.saveHighlights !== false,
    notebookId: saved.notebookId || '',
    resumeJobId: saved.id,
    forceRestart: false,
    onProgress
  });
}

// FIM gemini-notebook-book-pipeline.js

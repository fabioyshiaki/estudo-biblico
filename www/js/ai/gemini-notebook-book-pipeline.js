/**
 * Pipeline de Leitura Integral de Livros por Partes (Map-Reduce Cumulativo + Checkpoint) — Notebook v2.1.
 * - PDF: usa PdfOfflineOcrEngine (texto digital + OCR local off-line) sem alterar o arquivo original.
 * - EPUB: extrai texto limpo de todos os capítulos localmente (0 tokens na extração).
 * - Otimização custo-benefício:
 *   • Obras curtas/médias (<= 85k chars Free / <= 125k Pro): passagem única direta (1 chamada só).
 *   • Obras longas: blocos calibrados (75k chars na Free Tier / 110k chars na Pro), reduzindo
 *     ~60% a 70% das chamadas e pausas de ritmo sem ultrapassar limites de TPM/timeout.
 * - Blindagem contra perda em 2º plano:
 *   • Salva checkpoint atômico no IndexedDB após extração/OCR e após cada parte Map concluída.
 *   • Retentativa automática (até 3x) com backoff seguro em quedas de rede ou 429/503 em 2º plano.
 *   • Grava a fonte diretamente no caderno ao concluir (mesmo se a aba Notebook não estiver aberta).
 *   • Grava Sumário completo + Metadados Enriquecidos na Biblioteca v6 sem nunca alterar Pessoal.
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

const MAP_BLOCK_CHARS_FREE = 75000;
const MAP_BLOCK_CHARS_PRO = 110000;
const SINGLE_PASS_MAX_CHARS_FREE = 85000;
const SINGLE_PASS_MAX_CHARS_PRO = 125000;
const MAP_MAX_OUTPUT_TOKENS = 4096;
const REDUCE_MAX_OUTPUT_TOKENS = 4096;
const MAX_SOURCE_DIGEST_CHARS = 240000;
const MAX_RETRIES_PER_STEP = 3;
const RETRY_DELAYS_MS = [12000, 25000, 45000];

function stripHtmlPlain(rawHtml) {
  return String(rawHtml || '')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

function parseJsonSafe(rawText) {
  const clean = String(rawText || '')
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  if (!clean) return null;
  try {
    return JSON.parse(clean);
  } catch (err) {
    const start = clean.indexOf('{');
    const end = clean.lastIndexOf('}');
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(clean.slice(start, end + 1));
      } catch (e2) {
        return null;
      }
    }
    return null;
  }
}

function splitLongTextCleanly(text, targetChars) {
  const pieces = [];
  let cursor = 0;
  const total = text.length;

  while (cursor < total) {
    if (total - cursor <= targetChars * 1.15) {
      pieces.push(text.slice(cursor).trim());
      break;
    }

    let cut = cursor + targetChars;
    const minCut = cursor + Math.floor(targetChars * 0.65);
    const paraBreak = text.lastIndexOf('\n\n', cut);
    const lineBreak = text.lastIndexOf('\n', cut);
    const sentBreak = text.lastIndexOf('. ', cut);

    if (paraBreak >= minCut) cut = paraBreak;
    else if (lineBreak >= minCut) cut = lineBreak;
    else if (sentBreak >= minCut) cut = sentBreak + 1;

    const slice = text.slice(cursor, cut).trim();
    if (slice) pieces.push(slice);
    cursor = cut;
    while (cursor < total && /\s/.test(text[cursor])) cursor++;
  }

  return pieces.filter(Boolean);
}

function buildBlockDescriptor(units, index) {
  const first = units[0];
  const last = units[units.length - 1];
  const label = first.kind === 'pdf'
    ? `Págs. ${first.pageNumber}–${last.pageNumber}`
    : `Caps. ${first.chapterIndex + 1}–${last.chapterIndex + 1}`;
  const text = units
    .map((u) => (u.kind === 'pdf'
      ? `[Página ${u.pageNumber}]\n${u.text}`
      : `[Capítulo ${u.chapterIndex + 1}: ${u.title || ''}]\n${u.text}`))
    .join('\n\n');

  return {
    partIndex: index,
    label,
    startPage: first.pageNumber || 0,
    endPage: last.pageNumber || 0,
    startChapter: first.chapterIndex ?? -1,
    endChapter: last.chapterIndex ?? -1,
    text
  };
}

function splitUnitsIntoMapBlocks(units, targetChars = MAP_BLOCK_CHARS_FREE) {
  const blocks = [];
  let curUnits = [];
  let curChars = 0;
  const softLimit = Math.round(targetChars * 1.12);

  for (const u of units) {
    const txt = String(u.text || '').trim();
    if (!txt) continue;
    const len = txt.length;

    if (curUnits.length > 0 && curChars + len > softLimit) {
      blocks.push(buildBlockDescriptor(curUnits, blocks.length + 1));
      curUnits = [];
      curChars = 0;
    }

    if (len > targetChars * 1.35) {
      const slices = splitLongTextCleanly(txt, targetChars);
      for (const piece of slices) {
        blocks.push(buildBlockDescriptor([{ ...u, text: piece }], blocks.length + 1));
      }
    } else {
      curUnits.push({ ...u, text: txt });
      curChars += len;
    }
  }

  if (curUnits.length > 0) {
    blocks.push(buildBlockDescriptor(curUnits, blocks.length + 1));
  }
  return blocks;
}

function getBlockTargetCharsForInstance(instance) {
  return instance === 'pro' ? MAP_BLOCK_CHARS_PRO : MAP_BLOCK_CHARS_FREE;
}

function getSinglePassLimitForInstance(instance) {
  return instance === 'pro' ? SINGLE_PASS_MAX_CHARS_PRO : SINGLE_PASS_MAX_CHARS_FREE;
}

function isRetryableBackgroundError(err) {
  if (!err) return false;
  if (err.code === 'ABORTED' || err.name === 'AbortError') return false;
  const msg = String(err.message || err || '').toLowerCase();

  // Erros definitivos de configuração/autenticação/crédito não devem ficar repetindo
  if (
    msg.includes('api_key_invalid') ||
    msg.includes('chave de api') ||
    msg.includes('spend cap') ||
    msg.includes('teto mensal') ||
    msg.includes('invalid argument') ||
    msg.includes('401') ||
    msg.includes('403')
  ) {
    return false;
  }

  return (
    msg.includes('failed to fetch') ||
    msg.includes('network') ||
    msg.includes('load failed') ||
    msg.includes('timeout') ||
    msg.includes('timed out') ||
    msg.includes('429') ||
    msg.includes('rate') ||
    msg.includes('quota') ||
    msg.includes('resource_exhausted') ||
    msg.includes('500') ||
    msg.includes('502') ||
    msg.includes('503') ||
    msg.includes('504') ||
    msg.includes('unavailable') ||
    msg.includes('overloaded') ||
    msg.includes('econn') ||
    msg.includes('socket') ||
    (typeof navigator !== 'undefined' && navigator.onLine === false)
  );
}

function formatFriendlyError(err) {
  const raw = String((err && err.message) || err || 'Falha na leitura integral do livro.').trim();
  const low = raw.toLowerCase();
  if (low.includes('failed to fetch') || low.includes('network') || low.includes('load failed')) {
    return 'Oscilação de rede ou suspensão de conexão em 2º plano. O progresso foi salvo e pode ser retomado.';
  }
  if (low.includes('429') || low.includes('resource_exhausted') || low.includes('rate')) {
    return 'Limite temporário de cota/RPM atingido. O progresso foi salvo; aguarde um pouco e retome.';
  }
  return raw;
}

function sanitizeBookForCheckpoint(book, fmt) {
  return {
    id: Number(book.id) || 0,
    path: String(book.path || ''),
    title: String(book.title || ''),
    fileName: String(book.fileName || ''),
    author: String(book.author || ''),
    bookGenre: String(book.bookGenre || ''),
    subject: String(book.subject || ''),
    publisher: String(book.publisher || ''),
    pubYear: Number(book.pubYear) || 0,
    metaSource: String(book.metaSource || ''),
    format: fmt
  };
}

function notifyNotebookSourceAdded(notebookId, title) {
  if (typeof window === 'undefined') return;
  try {
    window.dispatchEvent(new CustomEvent('eb-notebook-source-added', {
      detail: { notebookId: String(notebookId || ''), title: String(title || '') }
    }));
  } catch (err) {
    // ignora
  }
}

const MAP_SYSTEM_PROMPT = [
  'Você é um analista bibliográfico e pesquisador teológico/acadêmico rigoroso.',
  'Sua tarefa é ler UMA PARTE de um livro e extrair conhecimento estruturado fiel ao texto fornecido, em português do Brasil.',
  'Responda APENAS com JSON válido neste formato exato:',
  '{"partSummary":"resumo denso e fiel desta parte em 3 a 5 parágrafos citando páginas ou capítulos","keyArguments":["argumento ou conceito central com [pág. X] ou [cap. X]"],"chaptersDetected":[{"title":"título do capítulo ou divisão encontrado nesta parte","level":0,"pageNumber":0,"chapterIndex":-1,"chapterSummary":"resumo de 1 frase"}],"highlights":[{"label":"título curto do trecho marcante","note":"síntese ou citação importante","pageNumber":0,"chapterIndex":-1,"color":"study|quote|sermon"}],"bibleRefs":["passagens bíblicas centrais tratadas nesta parte"]}',
  'Regras: nunca invente páginas ou capítulos que não estejam no texto; se não detectar novos capítulos nesta parte, retorne "chaptersDetected": [].'
].join('\n');

const REDUCE_SYSTEM_PROMPT = [
  'Você é um catalogador acadêmico e pesquisador teológico. Receberá os resumos parciais de TODAS as partes de um livro e produzirá a ficha enriquecida consolidada em português do Brasil.',
  'Responda APENAS com JSON válido neste formato exato:',
  '{"title":"","author":"","bookGenre":"","subject":"","publisher":"","pubYear":0,"language":"PT|EN|ES|Outro","edition":"","translator":"","isbn":"","depthLevel":"Devocional|Introdutório|Intermediário|Acadêmico|Referência","perspective":"tradição/abordagem ex.: Reformada; Evangélica; Acadêmica","bibleScope":"livros ou seções bíblicas cobertas ex.: Hebreus; Novo Testamento","tags":"5 a 10 tags temáticas separadas por ; ","aiSummary":"resumo executivo completo da obra em 3 a 5 parágrafos","keyTakeaways":"principais teses e conclusões em tópicos separados por quebra de linha","consolidatedToc":[{"title":"","level":0,"pageNumber":0,"chapterIndex":-1,"chapterSummary":""}]}',
  'Regras: preserve os números de página/capítulo reais; nunca invente ISBN, editora ou tradutor se não aparecerem nas evidências; nunca altere a classificação Pessoal do usuário.'
].join('\n');

const SINGLE_PASS_SYSTEM_PROMPT = [
  'Você é um catalogador acadêmico e pesquisador teológico rigoroso. Receberá o texto integral de uma obra curta/média e produzirá em UMA ÚNICA RESPOSTA a ficha consolidada, síntese estruturada, sumário e destaques em português do Brasil.',
  'Responda APENAS com JSON válido neste formato exato:',
  '{"title":"","author":"","bookGenre":"","subject":"","publisher":"","pubYear":0,"language":"PT|EN|ES|Outro","edition":"","translator":"","isbn":"","depthLevel":"Devocional|Introdutório|Intermediário|Acadêmico|Referência","perspective":"tradição/abordagem ex.: Reformada; Evangélica; Acadêmica","bibleScope":"livros ou seções bíblicas cobertas","tags":"5 a 10 tags temáticas separadas por ; ","aiSummary":"resumo executivo completo da obra em 3 a 5 parágrafos citando páginas ou capítulos","keyTakeaways":"principais teses e conclusões em tópicos separados por quebra de linha","keyArguments":["argumento central com [pág. X] ou [cap. X]"],"bibleRefs":["passagens bíblicas centrais"],"consolidatedToc":[{"title":"","level":0,"pageNumber":0,"chapterIndex":-1,"chapterSummary":""}],"highlights":[{"label":"título curto","note":"síntese ou citação","pageNumber":0,"chapterIndex":-1,"color":"study|quote|sermon"}]}',
  'Regras: preserve números reais de página/capítulo; nunca invente ISBN, editora ou tradutor; nunca altere a classificação Pessoal do usuário.'
].join('\n');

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

      const rawMsg = String((err && err.message) || err || '');
      const isQuota = /429|quota|rate|resource_exhausted/i.test(rawMsg);
      const baseDelay = RETRY_DELAYS_MS[attempt] || 30000;
      const waitMs = isQuota ? Math.max(baseDelay, 30000) : baseDelay;

      console.warn(
        `[NotebookBookPipeline] Falha transitória em ${stepLabel} (tentativa ${attempt + 1}/${MAX_RETRIES_PER_STEP}):`,
        rawMsg
      );

      bgTask.update({
        detail: `Oscilação de rede/cota em ${stepLabel}. Nova tentativa (${attempt + 2}/${MAX_RETRIES_PER_STEP}) em ${Math.round(waitMs / 1000)}s...`
      });

      await bgTask.sleepWithControls(waitMs, {
        cooldownReason: `Reconectando (${attempt + 2}/${MAX_RETRIES_PER_STEP}) após oscilação em ${stepLabel}...`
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

/**
 * Pipeline de Leitura Integral de Livros por Partes (Map-Reduce Cumulativo) — Notebook v2.
 * - PDF: usa PdfOfflineOcrEngine (texto digital + OCR local off-line) sem alterar o arquivo original.
 * - EPUB: extrai texto limpo de todos os capítulos localmente (0 tokens na extração).
 * - Divide automaticamente obras longas em blocos seguros (~32.000 chars por etapa Map),
 *   sintetiza cada parte preservando números de página/capítulo, gera síntese final (Reduce)
 *   e grava automaticamente Sumário completo + Metadados Enriquecidos na Biblioteca v6
 *   (sem nunca alterar a classificação Pessoal do usuário).
 * - Totalmente integrado à estrela pulsante (#btn-ai-quick-top) com Pausar / Retomar / Parar.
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

const MAP_BLOCK_TARGET_CHARS = 30000;
const MAX_SOURCE_DIGEST_CHARS = 240000;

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

function splitUnitsIntoMapBlocks(units, targetChars = MAP_BLOCK_TARGET_CHARS) {
  const blocks = [];
  let curUnits = [];
  let curChars = 0;

  for (const u of units) {
    const txt = String(u.text || '').trim();
    if (!txt) continue;
    const len = txt.length;

    if (curUnits.length > 0 && curChars + len > targetChars) {
      blocks.push(buildBlockDescriptor(curUnits, blocks.length + 1));
      curUnits = [];
      curChars = 0;
    }

    if (len > targetChars * 1.4) {
      // Unidade muito longa (ex.: capítulo enorme) dividida em subfatias
      for (let off = 0; off < len; off += targetChars) {
        const piece = txt.slice(off, off + targetChars);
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

const MAP_SYSTEM_PROMPT = [
  'Você é um analista bibliográfico e pesquisador teológico/acadêmico rigoroso.',
  'Sua tarefa é ler UMA PARTE de um livro e extrair conhecimento estruturado fiel ao texto fornecido, em português do Brasil.',
  'Responda APENAS com JSON válido neste formato exato:',
  '{"partSummary":"resumo denso e fiel desta parte em 2 a 4 parágrafos citando páginas ou capítulos","keyArguments":["argumento ou conceito central com [pág. X] ou [cap. X]"],"chaptersDetected":[{"title":"título do capítulo ou divisão encontrado nesta parte","level":0,"pageNumber":0,"chapterIndex":-1,"chapterSummary":"resumo de 1 frase"}],"highlights":[{"label":"título curto do trecho marcante","note":"síntese ou citação importante","pageNumber":0,"chapterIndex":-1,"color":"study|quote|sermon"}],"bibleRefs":["passagens bíblicas centrais tratadas nesta parte"]}',
  'Regras: nunca invente páginas ou capítulos que não estejam no texto; se não detectar novos capítulos nesta parte, retorne "chaptersDetected": [].'
].join('\n');

const REDUCE_SYSTEM_PROMPT = [
  'Você é um catalogador acadêmico e pesquisador teológico. Receberá os resumos parciais de TODAS as partes de um livro e produzirá a ficha enriquecida consolidada em português do Brasil.',
  'Responda APENAS com JSON válido neste formato exato:',
  '{"title":"","author":"","bookGenre":"","subject":"","publisher":"","pubYear":0,"language":"PT|EN|ES|Outro","edition":"","translator":"","isbn":"","depthLevel":"Devocional|Introdutório|Intermediário|Acadêmico|Referência","perspective":"tradição/abordagem ex.: Reformada; Evangélica; Acadêmica","bibleScope":"livros ou seções bíblicas cobertas ex.: Hebreus; Novo Testamento","tags":"5 a 10 tags temáticas separadas por ; ","aiSummary":"resumo executivo completo da obra em 3 a 5 parágrafos","keyTakeaways":"principais teses e conclusões em tópicos separados por quebra de linha","consolidatedToc":[{"title":"","level":0,"pageNumber":0,"chapterIndex":-1,"chapterSummary":""}]}',
  'Regras: preserve os números de página/capítulo reais; nunca invente ISBN, editora ou tradutor se não aparecerem nas evidências; nunca altere a classificação Pessoal do usuário.'
].join('\n');

/**
 * Executa a leitura integral de um livro (PDF ou EPUB), gera a fonte estruturada para o Notebook
 * e grava automaticamente Sumário + Metadados Enriquecidos + Destaques IA na Biblioteca v6.
 */
export async function processFullBookForNotebookAndLibrary(book, {
  modelId = '',
  startPage = 1,
  endPage = 0,
  saveToLibrary = true,
  saveHighlights = true,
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

  const cfg = getGeminiConfig();
  const chosenModel = modelId || (cfg.routingMode && cfg.routingMode !== 'auto' ? cfg.routingMode : 'gemini-3.5-flash-lite');
  const instRes = resolveExecutionInstanceOrder({ taskKind: 'background' });
  let activeInstance = instRes.order[0] || 'free';

  const emitProg = (payload) => {
    if (typeof onProgress === 'function') {
      try { onProgress(payload); } catch (e) { /* noop */ }
    }
  };

  const bgTask = startBackgroundTask({
    title: `Leitura Integral: ${book.title || book.fileName || 'Livro'}`,
    kind: 'notebook_full_book',
    instance: activeInstance,
    modelId: chosenModel,
    total: 100,
    detail: 'Preparando extração local off-line (0 tokens)...',
    canPause: true
  });

  let totalTokens = 0;

  try {
    // ------------------------------------------------------------------------
    // ETAPA 1: EXTRAÇÃO LOCAL OFF-LINE (0 TOKENS)
    // ------------------------------------------------------------------------
    const units = [];
    let nativeTocItems = [];
    let spanLabel = '';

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
          const pct = Math.min(45, Math.round((st.donePages / Math.max(1, st.totalToRead)) * 45));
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
        const pct = Math.min(45, Math.round(((i - safeStartIdx + 1) / Math.max(1, safeEndIdx - safeStartIdx + 1)) * 45));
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

    // Se o usuário ainda não tem chave de IA, ainda entregamos a fonte extraída off-line e o sumário nativo!
    if (!hasGeminiApiKey()) {
      const rawJoined = units
        .map((u) => (u.kind === 'pdf' ? `[Pág. ${u.pageNumber}]\n${u.text}` : `[Cap. ${u.chapterIndex + 1}: ${u.title}]\n${u.text}`))
        .join('\n\n')
        .slice(0, MAX_SOURCE_DIGEST_CHARS);

      if (saveToLibrary && book.id && nativeTocItems.length > 0) {
        await replaceBookToc(book.id, nativeTocItems, { source: 'native', preserveUserEntries: true }).catch(() => {});
      }

      bgTask.finish('Extração off-line concluída (sem análise IA por falta de chave).');
      return {
        ok: true,
        usedAi: false,
        source: {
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
        },
        tocCount: nativeTocItems.length,
        enriched: false,
        tokensUsed: 0
      };
    }

    // ------------------------------------------------------------------------
    // ETAPA 2 (MAP): ANÁLISE CUMULATIVA POR PARTES COM PAUSA E RITMO ANTI-429
    // ------------------------------------------------------------------------
    const mapBlocks = splitUnitsIntoMapBlocks(units, MAP_BLOCK_TARGET_CHARS);
    const partResults = [];
    const detectedToc = [];
    const detectedHighlights = [];

    for (let i = 0; i < mapBlocks.length; i++) {
      await bgTask.waitIfPaused();
      if (bgTask.isStopped()) {
        const ab = new Error('Leitura integral interrompida pelo usuário.');
        ab.code = 'ABORTED';
        throw ab;
      }

      const blk = mapBlocks[i];
      const pct = 45 + Math.round(((i + 1) / (mapBlocks.length + 1)) * 42);
      bgTask.update({
        done: pct,
        total: 100,
        instance: activeInstance,
        currentItem: `Analisando parte ${i + 1}/${mapBlocks.length} (${blk.label})`,
        detail: 'Síntese Map-Reduce em andamento...'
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

      const res = await callGeminiGenerateContent({
        modelId: chosenModel,
        systemInstruction: MAP_SYSTEM_PROMPT,
        contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
        thinkingLevel: 'LOW',
        maxOutputTokens: 2048,
        taskKind: 'background',
        signal: bgTask.signal
      });

      activeInstance = res.instance || activeInstance;
      const u = res.usageMetadata || {};
      const stepTokens = Number(u.totalTokenCount) || ((Number(u.promptTokenCount) || 0) + (Number(u.candidatesTokenCount) || 0));
      totalTokens += stepTokens;
      bgTask.update({ instance: activeInstance, modelId: res.modelId || chosenModel, addTokens: stepTokens });

      const parsed = parseJsonSafe(res.text);
      if (parsed && typeof parsed === 'object') {
        partResults.push({
          partIndex: blk.partIndex,
          label: blk.label,
          summary: String(parsed.partSummary || '').trim(),
          keyArguments: Array.isArray(parsed.keyArguments) ? parsed.keyArguments : [],
          bibleRefs: Array.isArray(parsed.bibleRefs) ? parsed.bibleRefs : []
        });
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
        partResults.push({
          partIndex: blk.partIndex,
          label: blk.label,
          summary: String(res.text || '').trim().slice(0, 2500),
          keyArguments: [],
          bibleRefs: []
        });
      }

      if (i < mapBlocks.length - 1 && !bgTask.isStopped()) {
        const paceMs = getBackgroundPacingDelayMs(activeInstance);
        await bgTask.sleepWithControls(paceMs, {
          cooldownReason: `Ritmo seguro (${activeInstance === 'pro' ? 'Pro' : 'Free'}): aguardando ${Math.max(1, Math.round(paceMs / 1000))}s...`
        });
      }
    }

    // ------------------------------------------------------------------------
    // ETAPA 3 (REDUCE): CONSOLIDAÇÃO + GRAVAÇÃO NA BIBLIOTECA v6
    // ------------------------------------------------------------------------
    await bgTask.waitIfPaused();
    bgTask.update({
      done: 90,
      total: 100,
      currentItem: 'Consolidando ficha enriquecida e sumário...',
      detail: `${mapBlocks.length} parte(s) analisada(s)`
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

    const reduceRes = await callGeminiGenerateContent({
      modelId: chosenModel,
      systemInstruction: REDUCE_SYSTEM_PROMPT,
      contents: [{ role: 'user', parts: [{ text: reduceInput }] }],
      thinkingLevel: 'MEDIUM',
      maxOutputTokens: 4096,
      taskKind: 'background',
      signal: bgTask.signal
    });

    activeInstance = reduceRes.instance || activeInstance;
    const ru = reduceRes.usageMetadata || {};
    const reduceTokens = Number(ru.totalTokenCount) || ((Number(ru.promptTokenCount) || 0) + (Number(ru.candidatesTokenCount) || 0));
    totalTokens += reduceTokens;
    bgTask.update({ done: 96, instance: activeInstance, addTokens: reduceTokens });

    const consolidated = parseJsonSafe(reduceRes.text) || {};
    const finalToc = nativeTocItems.length > 0
      ? nativeTocItems
      : (Array.isArray(consolidated.consolidatedToc) && consolidated.consolidatedToc.length > 0
          ? consolidated.consolidatedToc
          : detectedToc);

    if (saveToLibrary && book.id) {
      if (finalToc.length > 0) {
        await replaceBookToc(book.id, finalToc, {
          source: nativeTocItems.length > 0 ? 'native' : 'ai',
          preserveUserEntries: true
        }).catch(() => {});
      }

      // Atualiza os 6 campos bibliográficos básicos quando estiverem vazios ou melhorados (Pessoal NUNCA é enviado)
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
        }
      }
    }

    // Monta o conteúdo completo e altamente consultável para o Notebook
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

    const doneMsg = `Leitura integral concluída (${mapBlocks.length} partes • ${finalToc.length} capítulos no sumário).`;
    bgTask.finish(doneMsg);
    eventBus.emit(EVENTS.TOAST, doneMsg);

    return {
      ok: true,
      usedAi: true,
      instance: activeInstance,
      partsProcessed: mapBlocks.length,
      tocCount: finalToc.length,
      highlightsSaved: saveToLibrary && saveHighlights ? Math.min(12, detectedHighlights.length) : 0,
      enriched: Boolean(saveToLibrary && book.id),
      tokensUsed: totalTokens,
      source: {
        type: 'library',
        title: consolidated.title || book.title || book.fileName || 'Livro',
        subtitle: `${fmt.toUpperCase()} • Leitura Integral (${spanLabel} • ${mapBlocks.length} partes)`,
        content: sourceContentParts,
        meta: {
          bookId: book.id || 0,
          path: book.path,
          format: fmt,
          spanLabel,
          fullBook: true,
          partsProcessed: mapBlocks.length,
          tocCount: finalToc.length
        }
      }
    };
  } catch (err) {
    if (!err || err.code !== 'ABORTED') {
      bgTask.fail((err && err.message) || 'Falha na leitura integral do livro.');
    }
    throw err;
  }
}

// FIM gemini-notebook-book-pipeline.js

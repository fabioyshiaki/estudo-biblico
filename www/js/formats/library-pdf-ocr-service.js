/**
 * Serviço dedicado de PDF Off-line (Fase 1):
 * - Extração rápida de texto digital (PdfBox-Android) + OCR local off-line (ML Kit v2 Latin)
 * - Leitura de sumário nativo (Outline)
 * - Análise de tamanho/tokens e divisão temporária em cache privada (sem alterar o PDF original)
 * - Extração paginada pausável integrada ao controlador de segundo plano (estrela pulsante)
 */

import { startBackgroundTask } from '../ai/ai-background-controller.js';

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
 * Se o chamador já gerencia um `externalBgTask`, reutiliza esse indicador sem sobrescrevê-lo.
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

  // Para PDFs escaneados, blocos menores mantêm a resposta rápida ao clicar em Pausar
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
      bgTask.fail((err && err.message) || 'Falha na extração/OCR off-line do PDF.');
    }
    throw err;
  }
}

// FIM library-pdf-ocr-service.js

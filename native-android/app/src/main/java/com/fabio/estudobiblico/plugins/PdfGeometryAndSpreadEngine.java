package com.fabio.estudobiblico.plugins;

import android.app.ActivityManager;
import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Matrix;
import android.graphics.Rect;
import android.graphics.pdf.PdfRenderer;
import android.os.Environment;
import android.os.ParcelFileDescriptor;
import android.os.Process;
import android.util.Log;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.google.android.gms.tasks.Tasks;
import com.google.mlkit.vision.common.InputImage;
import com.google.mlkit.vision.text.Text;
import com.google.mlkit.vision.text.TextRecognition;
import com.google.mlkit.vision.text.TextRecognizer;
import com.google.mlkit.vision.text.latin.TextRecognizerOptions;
import com.tom_roush.pdfbox.android.PDFBoxResourceLoader;
import com.tom_roush.pdfbox.io.MemoryUsageSetting;
import com.tom_roush.pdfbox.pdmodel.PDDocument;
import com.tom_roush.pdfbox.pdmodel.PDPage;
import com.tom_roush.pdfbox.cos.COSArray;
import com.tom_roush.pdfbox.cos.COSBase;
import com.tom_roush.pdfbox.cos.COSName;
import com.tom_roush.pdfbox.pdmodel.PDPageContentStream;
import com.tom_roush.pdfbox.pdmodel.common.PDRectangle;
import com.tom_roush.pdfbox.pdmodel.common.PDStream;
import com.tom_roush.pdfbox.pdmodel.font.PDFont;
import com.tom_roush.pdfbox.pdmodel.font.PDType0Font;
import com.tom_roush.pdfbox.pdmodel.font.PDType1Font;
import com.tom_roush.pdfbox.text.PDFTextStripper;
import com.tom_roush.pdfbox.text.TextPosition;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.locks.ReentrantLock;

/**
 * Motor nativo complementar 100% OFF-LINE (0 tokens) para PDFs da Biblioteca (v6.4):
 * 1. Extração de texto com coordenadas normalizadas (0..1) e ordenação automática de 2 colunas.
 * 2. Auditoria off-line aprimorada com detecção confiável de texto na vertical/invertido
 *    (digital caractere-a-caractere + fallback visual em 1120px com rotação física do Bitmap)
 *    e detecção precisa de páginas duplas ("livro aberto").
 * 3. Separador conservador de folhas duplas confirmadas:
 *    - folha deitada normal: confirma as duas metades e a calha, depois separa;
 *    - folha dupla girada: primeiro gira para a orientação de leitura, confirma
 *      as duas metades e só então separa esquerda/direita;
 *    - página simples com texto vertical nunca é virada nem cortada aqui.
 *    Na dúvida, a folha fica inteira e o caso é reportado para a correção
 *    local avançada/manual. Neste fluxo nada é enviado para IA: dúvida e
 *    falta de OCR são resolvidos no aparelho (OCR local com camada de texto
 *    invisível sobre a imagem original, preservando a formatação).
 *    O novo PDF é vetorial (recorte das caixas, sem rasterizar), validado em
 *    arquivo temporário antes de virar definitivo; o original nunca muda.
 */
public class PdfGeometryAndSpreadEngine {

    private static final String TAG = "PdfGeometrySpread";
    private static final int MIN_DIGITAL_CHARS = 35;
    private static final int MIN_VALID_OCR_ALNUM = 18;
    private static final float DEFAULT_SPREAD_RATIO = 1.16f;
    private static final int DEFAULT_OCR_WIDTH = 1360;
    private static final int MAX_OCR_HEIGHT = 2400;
    private static final long OCR_TIMEOUT_SEC = 28L;
    private static final int MAX_AUDIT_VISUAL_ORIENT_SAMPLES = 6;

    private final Context appContext;
    private final PdfTextCacheDb cacheDb;
    private final Object ocrLock = new Object();
    private volatile boolean pdfBoxReady = false;
    private TextRecognizer recognizer = null;
    /**
     * Serializa TODO o trabalho pesado de PDF (auditoria, separador,
     * correção, revisor, manuais): duas tarefas pesadas ao mesmo tempo
     * (ex.: auditoria + revisão de livro de 159 págs.) somam PdfRenderer
     * + PDFBox + ML Kit e podem matar o processo por memória (LMK),
     * fechando o app sem exceção Java para capturar. Reentrante: o
     * ciclo que chama o separador/OCR na mesma thread não trava.
     */
    private final ReentrantLock heavyPdfLock = new ReentrantLock();

    /**
     * Memória apertada para tentar MAIS uma passada pesada (reparo,
     * refaz, OCR em maior resolução)? Heap Java sem folga, sistema em
     * lowMemory ou pouca RAM disponível = pular a tentativa extra e
     * relatar em pt-BR mantendo a melhor versão, em vez de tentar e o
     * processo morrer por memória fechando o aplicativo.
     */
    boolean isMemoryTightForHeavyPass() {
        try {
            Runtime rt = Runtime.getRuntime();
            long heapHeadroom = rt.maxMemory() - (rt.totalMemory() - rt.freeMemory());
            if (heapHeadroom < 40L * 1024L * 1024L) return true;
            ActivityManager am = (ActivityManager)
                appContext.getSystemService(Context.ACTIVITY_SERVICE);
            if (am != null) {
                ActivityManager.MemoryInfo info = new ActivityManager.MemoryInfo();
                am.getMemoryInfo(info);
                if (info.lowMemory) return true;
                if (info.availMem > 0 && info.availMem < 160L * 1024L * 1024L) {
                    return true;
                }
            }
        } catch (Throwable ignored) {
        }
        return false;
    }

    static final String MEMORY_SKIP_NOTE =
        "tentativa extra pulada por memória apertada no aparelho "
        + "(para não fechar o aplicativo); mantida a melhor versão até ali";

    public PdfGeometryAndSpreadEngine(Context context, PdfTextCacheDb cacheDb) {
        this.appContext = context.getApplicationContext();
        this.cacheDb = cacheDb;
    }

    private void ensurePdfBoxReady() {
        if (!pdfBoxReady) {
            synchronized (this) {
                if (!pdfBoxReady) {
                    PDFBoxResourceLoader.init(appContext);
                    pdfBoxReady = true;
                }
            }
        }
    }

    private TextRecognizer getRecognizerLocked() {
        if (recognizer == null) {
            recognizer = TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS);
        }
        return recognizer;
    }

    public void close() {
        synchronized (ocrLock) {
            if (recognizer != null) {
                try { recognizer.close(); } catch (Exception ignored) {}
                recognizer = null;
            }
        }
    }

    private static class PageExtraction {
        String method;
        String text;
        JSONArray boxes;
    }

    // =========================================================================
    // 1. EXTRAÇÃO DE LAYOUT DE TEXTO (2 COLUNAS + DIGITAL PDFBOX + ML KIT OCR)
    // =========================================================================

    public JSObject getPageTextLayout(
        String rawPath,
        int pageNumber,
        boolean useOcrFallback,
        int ocrMaxWidth,
        boolean forceRefresh
    ) throws Exception {
        ensurePdfBoxReady();
        File file = requirePdfFile(rawPath);
        String absPath = file.getAbsolutePath();
        long mtime = file.lastModified();
        int safePage = Math.max(1, pageNumber);

        if (!forceRefresh) {
            JSObject cached = cacheDb.getCachedPage(absPath, mtime, safePage);
            if (cached != null) {
                String cachedMethod = cached.optString("method", "empty");
                // Cache só com texto e sem caixas (gravado por versão antiga
                // ou extração sem geometria) deixava a página pesquisável,
                // mas impossível de selecionar no leitor para sempre:
                // recompõe as caixas em vez de reusar esse registro.
                JSONArray cachedBoxes = cached.optJSONArray("boxes");
                boolean cachedTextWithoutBoxes =
                    countNonSpace(cached.optString("text", "")) >= 8
                        && (cachedBoxes == null || cachedBoxes.length() == 0);
                boolean canReuse = !("empty".equals(cachedMethod) && useOcrFallback)
                    && !cachedTextWithoutBoxes;
                if (canReuse) {
                    cached.put("ok", true);
                    cached.put("cached", true);
                    return cached;
                }
            }
        }

        int targetOcrW = Math.max(900, Math.min(1800, ocrMaxWidth <= 0 ? DEFAULT_OCR_WIDTH : ocrMaxWidth));
        int prevPrio = setLowPriority();
        PDDocument doc = null;

        try {
            doc = PDDocument.load(file, MemoryUsageSetting.setupTempFileOnly());
            int totalPages = Math.max(1, doc.getNumberOfPages());
            safePage = Math.max(1, Math.min(totalPages, safePage));

            PageExtraction res = extractSinglePageLayout(doc, file, safePage, useOcrFallback, targetOcrW, null);
            String boxesStr = res.boxes.toString();
            cacheDb.putCachedPage(absPath, mtime, safePage, res.method, res.text, boxesStr);

            JSObject out = new JSObject();
            out.put("ok", true);
            out.put("cached", false);
            out.put("pageNumber", safePage);
            out.put("pageCount", totalPages);
            out.put("method", res.method);
            out.put("text", res.text);
            out.put("charCount", res.text.length());
            out.put("boxes", new JSArray(boxesStr));
            return out;
        } catch (Exception e) {
            throw new IllegalStateException(userFacingMessage(e,
                "Não foi possível ler o texto da página " + safePage
                    + " deste PDF; o arquivo original não foi alterado."));
        } finally {
            closeQuietly(doc);
            restorePriority(prevPrio);
        }
    }

    public JSObject indexPdfPagesRange(
        String rawPath,
        int startPage,
        int endPage,
        boolean useOcrFallback,
        int ocrMaxWidth
    ) throws Exception {
        ensurePdfBoxReady();
        File file = requirePdfFile(rawPath);
        String absPath = file.getAbsolutePath();
        long mtime = file.lastModified();
        int targetOcrW = Math.max(900, Math.min(1800, ocrMaxWidth <= 0 ? DEFAULT_OCR_WIDTH : ocrMaxWidth));

        int prevPrio = setLowPriority();
        PDDocument doc = null;
        ParcelFileDescriptor pfd = null;
        PdfRenderer renderer = null;

        try {
            doc = PDDocument.load(file, MemoryUsageSetting.setupTempFileOnly());
            int totalPages = Math.max(1, doc.getNumberOfPages());
            int safeStart = Math.max(1, Math.min(totalPages, startPage <= 0 ? 1 : startPage));
            int safeEnd = Math.max(safeStart, Math.min(totalPages, endPage <= 0 ? Math.min(totalPages, safeStart + 9) : endPage));

            int digitalCount = 0;
            int ocrCount = 0;
            int failedCount = 0;
            int emptyCount = 0;
            int skippedCached = 0;

            for (int p = safeStart; p <= safeEnd; p++) {
                JSObject cached = cacheDb.getCachedPage(absPath, mtime, p);
                if (cached != null) {
                    String cm = cached.optString("method", "");
                    if ("digital".equals(cm) || "ocr".equals(cm) || "ai".equals(cm)) {
                        skippedCached++;
                        if ("digital".equals(cm)) digitalCount++;
                        else ocrCount++;
                        continue;
                    }
                }

                PageExtraction res = extractSinglePageLayout(doc, file, p, useOcrFallback, targetOcrW, renderer);
                if (useOcrFallback && renderer == null && ("ocr".equals(res.method) || "failed".equals(res.method))) {
                    try {
                        pfd = ParcelFileDescriptor.open(file, ParcelFileDescriptor.MODE_READ_ONLY);
                        renderer = openPdfRenderer(pfd);
                    } catch (Exception ignored) {}
                }

                cacheDb.putCachedPage(absPath, mtime, p, res.method, res.text, res.boxes.toString());

                if ("digital".equals(res.method)) digitalCount++;
                else if ("ocr".equals(res.method)) ocrCount++;
                else if ("failed".equals(res.method)) failedCount++;
                else emptyCount++;
            }

            JSObject stats = cacheDb.getBookCacheStats(absPath, mtime);
            int totCached = stats.optInt("totalCachedPages", 0);
            int totDig = stats.optInt("digitalPages", 0);
            int totOcr = stats.optInt("ocrPages", 0);
            int totFail = stats.optInt("failedPages", 0);
            int totEmpty = stats.optInt("emptyPages", 0);

            JSObject prevAudit = cacheDb.getAuditStatus(absPath, mtime);
            boolean hasSpread = prevAudit != null && prevAudit.optBoolean("hasSpreadPages", false);
            int spreadCnt = prevAudit != null ? prevAudit.optInt("spreadPagesCount", 0) : 0;
            boolean needsRot = prevAudit != null && prevAudit.optBoolean("needsRotation", false);
            int rotCnt = prevAudit != null ? prevAudit.optInt("rotatedPagesCount", 0) : 0;
            boolean rotChecked = prevAudit != null && prevAudit.optBoolean("rotationChecked", false);

            String nextStatus;
            String note;
            if (totFail > 0) {
                nextStatus = "needs_local";
                note = "OCR off-line falhou em " + totFail + " página(s) com texto visual (" +
                    (totDig + totOcr) + "/" + totalPages + " págs. lidas). Encaminhado para a correção local (OCR off-line).";
            } else if (totDig > 0 && totDig * 2 >= Math.max(1, totCached)) {
                nextStatus = "digital";
                note = "Texto digital nativo pronto para seleção e busca.";
            } else if (totCached >= totalPages) {
                nextStatus = "ocr_cached";
                note = totEmpty > 0
                    ? ("OCR local off-line concluído (" + (totDig + totOcr) + "/" + totalPages + " págs. com texto • " + totEmpty + " em branco).")
                    : ("OCR local off-line concluído (" + (totDig + totOcr) + "/" + totalPages + " págs.).");
            } else {
                nextStatus = "needs_ocr";
                note = "Indexação parcial (" + totCached + "/" + totalPages + " págs. no cache).";
            }

            cacheDb.saveAuditStatus(
                absPath, file.length(), mtime, totalPages,
                nextStatus, totDig, totOcr, totFail, totCached,
                hasSpread, spreadCnt, needsRot, rotCnt, rotChecked, note
            );

            JSObject out = new JSObject();
            out.put("ok", true);
            out.put("path", absPath);
            out.put("pageCount", totalPages);
            out.put("startPage", safeStart);
            out.put("endPage", safeEnd);
            out.put("digitalPages", digitalCount);
            out.put("ocrPages", ocrCount);
            out.put("failedPages", failedCount);
            out.put("emptyPages", emptyCount);
            out.put("skippedCached", skippedCached);
            out.put("totalCachedPages", totCached);
            out.put("totalDigitalPages", totDig);
            out.put("totalOcrPages", totOcr);
            out.put("totalFailedPages", totFail);
            out.put("ocrStatus", nextStatus);
            out.put("note", note);
            return out;
        } catch (Exception e) {
            String errMsg = userFacingMessage(e,
                "Erro de leitura durante o OCR off-line; nenhuma página foi alterada.");
            markPdfAuditStatus(absPath, "needs_local", "Erro no OCR off-line: " + errMsg, false, false);
            throw new IllegalStateException(errMsg);
        } finally {
            if (renderer != null) try { renderer.close(); } catch (Exception ignored) {}
            if (pfd != null) try { pfd.close(); } catch (Exception ignored) {}
            closeQuietly(doc);
            restorePriority(prevPrio);
        }
    }

    /** Caracteres (sem espaços) cobertos pelas caixas serializadas. */
    private static int boxesTextChars(JSONArray boxes) {
        if (boxes == null) return 0;
        int total = 0;
        for (int i = 0; i < boxes.length(); i++) {
            JSONObject o = boxes.optJSONObject(i);
            if (o != null) total += countNonSpace(o.optString("t", ""));
        }
        return total;
    }

    private PageExtraction extractSinglePageLayout(
        PDDocument doc,
        File file,
        int pageNum1Based,
        boolean useOcrFallback,
        int targetOcrW,
        PdfRenderer reusableRenderer
    ) {
        PageExtraction digital = extractDigitalLayout(doc, pageNum1Based);
        // Texto digital bom NUNCA recebe OCR por cima no PDF (duplicaria a
        // camada: caso Monarquia, nativo + OCR sobrepostos) e boxes vazias
        // NÃO derrubam essa decisão para a correção: em metade gerada o
        // texto pode extrair sem box utilizável (posição fora da
        // caixa/crop) e mesmo assim a página já é pesquisável.
        // Para o LEITOR, porém, texto sem caixas é texto não selecionável
        // (defeito relatado: parecia falta de OCR, era a camada). Só nesse
        // caso as caixas vêm do OCR local da página renderizada, mantendo
        // texto/método digitais: nada é gravado no PDF, é só a geometria da
        // camada transparente de seleção.
        if (isGoodDigitalText(digital.text)) {
            int digitalChars = countNonSpace(digital.text);
            int boxChars = boxesTextChars(digital.boxes);
            if (!useOcrFallback || boxChars * 5 >= digitalChars * 2) {
                return digital;
            }
            ParcelFileDescriptor boxesPfd = null;
            PdfRenderer boxesRenderer = reusableRenderer;
            try {
                if (boxesRenderer == null) {
                    boxesPfd = ParcelFileDescriptor.open(
                        file, ParcelFileDescriptor.MODE_READ_ONLY);
                    boxesRenderer = openPdfRenderer(boxesPfd);
                }
                PageExtraction ocrBoxes = runOcrLayoutOnPage(
                    boxesRenderer, pageNum1Based - 1, targetOcrW);
                if (boxesTextChars(ocrBoxes.boxes) > boxChars) {
                    digital.boxes = ocrBoxes.boxes;
                }
            } catch (Exception ignored) {
                // Sem caixas do OCR, devolve o digital como antes: a página
                // continua pesquisável e o leitor não quebra.
            } finally {
                if (reusableRenderer == null) {
                    if (boxesRenderer != null) {
                        try { boxesRenderer.close(); } catch (Exception ignored) {}
                    }
                    if (boxesPfd != null) {
                        try { boxesPfd.close(); } catch (Exception ignored) {}
                    }
                }
            }
            return digital;
        }

        if (!useOcrFallback) {
            return countNonSpace(digital.text) > 0 ? digital : makeEmptyExtraction();
        }

        ParcelFileDescriptor localPfd = null;
        PdfRenderer localRenderer = reusableRenderer;
        try {
            if (localRenderer == null) {
                localPfd = ParcelFileDescriptor.open(file, ParcelFileDescriptor.MODE_READ_ONLY);
                localRenderer = openPdfRenderer(localPfd);
            }
            PageExtraction ocr = runOcrLayoutOnPage(localRenderer, pageNum1Based - 1, targetOcrW);
            if ("ocr".equals(ocr.method) && countNonSpace(ocr.text) > countNonSpace(digital.text)) {
                return ocr;
            }
            if (countNonSpace(digital.text) > 0) {
                return digital;
            }
            return ocr;
        } catch (Exception e) {
            PageExtraction fail = new PageExtraction();
            fail.method = "failed";
            fail.text = "";
            fail.boxes = new JSONArray();
            return fail;
        } finally {
            if (reusableRenderer == null) {
                if (localRenderer != null) try { localRenderer.close(); } catch (Exception ignored) {}
                if (localPfd != null) try { localPfd.close(); } catch (Exception ignored) {}
            }
        }
    }

    private PageExtraction extractDigitalLayout(PDDocument doc, int pageNum1Based) {
        PageExtraction out = makeEmptyExtraction();
        String rawText = "";
        List<PdfOrientationAndLayoutHelper.TextBox> boxes = new ArrayList<>();
        try {
            BoxCapturingStripper stripper = new BoxCapturingStripper();
            stripper.setStartPage(pageNum1Based);
            stripper.setEndPage(pageNum1Based);
            rawText = stripper.getText(doc);
            boxes = stripper.boxes;
        } catch (Throwable stripErr) {
            // Stripper com boxes falhou: tenta o stripper puro (sem
            // boxes) antes de concluir que a página não tem texto.
            try {
                PDFTextStripper plain = new PDFTextStripper();
                plain.setSortByPosition(true);
                plain.setStartPage(pageNum1Based);
                plain.setEndPage(pageNum1Based);
                rawText = plain.getText(doc);
            } catch (Throwable ignored) {
                rawText = "";
            }
        }
        // Reordenação/serialização de boxes NUNCA descartam o texto já
        // extraído (era uma via de a metade gerada parecer "sem texto"
        // e receber OCR sobre o nativo, duplicando a camada).
        String finalText = normalizeText(rawText);
        try {
            List<PdfOrientationAndLayoutHelper.TextBox> ordered =
                PdfOrientationAndLayoutHelper.reorderBoxesInReadingOrder(boxes);
            String orderedText = normalizeText(
                PdfOrientationAndLayoutHelper.joinBoxesToPlainText(ordered));
            if (countNonSpace(orderedText) >= Math.max(10, countNonSpace(rawText) / 2)) {
                finalText = orderedText;
            }
            out.boxes = serializeBoxes(ordered);
        } catch (Throwable ignored) {
            out.boxes = new JSONArray();
        }
        out.text = finalText;
        if (countNonSpace(finalText) > 0) {
            out.method = "digital";
        }
        return out;
    }

    // =========================================================================
    // TEXTO DIGITAL BOM: nunca recebe OCR (local, manual ou IA) por cima
    // Detecção independente de boxes: uma passada do stripper medindo,
    // por página, caracteres DENTRO da caixa visível (texto da metade
    // vizinha, fora do crop da metade gerada, não conta), letras,
    // vogais, palavras conhecidas pt-BR e lixo. Página esparsa real
    // (título/capa) também é preservada quando a tinta é pouca.
    // =========================================================================

    private static class DigitalPageInfo {
        int insideNonSpace = 0;
        int insideLetters = 0;
        int vowels = 0;
        int garbage = 0;
        int words = 0;
        int knownWords = 0;
        int totalNonSpace = 0;

        boolean isGood() {
            if (insideNonSpace < MIN_DIGITAL_CHARS) return false;
            float letterRatio = insideNonSpace > 0
                ? (float) insideLetters / (float) insideNonSpace : 0f;
            float garbageRatio = insideNonSpace > 0
                ? (float) garbage / (float) insideNonSpace : 1f;
            float vowelRatio = insideLetters > 0
                ? (float) vowels / (float) insideLetters : 0f;
            if (letterRatio < 0.45f || garbageRatio > 0.10f) return false;
            // Texto real tem vogais e/ou palavras reconhecíveis; camada
            // quebrada (fonte sem ToUnicode) vira lixo sem vogal.
            return (vowelRatio >= 0.16f && vowelRatio <= 0.72f)
                || knownWords >= 3;
        }

        /** Pouco texto, mas real (título/capa/folha de rosto). */
        boolean isSparseReal() {
            if (insideNonSpace < 8 || insideNonSpace >= MIN_DIGITAL_CHARS) {
                return false;
            }
            float letterRatio = insideNonSpace > 0
                ? (float) insideLetters / (float) insideNonSpace : 0f;
            return letterRatio >= 0.70f && words >= 2
                && (knownWords >= 1 || vowels >= 3)
                && garbage == 0;
        }
    }

    private static class DigitalQualityStripper extends PDFTextStripper {
        final DigitalPageInfo[] infos;
        private int currentPage = -1;

        DigitalQualityStripper(int totalPages) throws IOException {
            super();
            setSortByPosition(true);
            this.infos = new DigitalPageInfo[Math.max(0, totalPages)];
            for (int i = 0; i < this.infos.length; i++) {
                this.infos[i] = new DigitalPageInfo();
            }
        }

        @Override
        protected void startPage(PDPage page) throws IOException {
            currentPage++;
            super.startPage(page);
        }

        @Override
        protected void writeString(String text, List<TextPosition> positions)
            throws IOException {
            if (currentPage < 0 || currentPage >= infos.length) return;
            DigitalPageInfo info = infos[currentPage];
            if (text != null) {
                info.totalNonSpace += countNonSpace(text);
                for (String word : text.split("\\s+")) {
                    String w = word.replaceAll("^[^\\p{L}]+|[^\\p{L}]+$", "");
                    if (w.length() >= 2) {
                        info.words++;
                        if (isKnownPtBr(w.toLowerCase(Locale.ROOT))) {
                            info.knownWords++;
                        }
                    }
                }
            }
            if (positions == null || positions.isEmpty()) {
                // Sem posição: o texto existe; conta como dentro.
                if (text != null) accumulateDigitalChars(info, text);
                return;
            }
            for (TextPosition tp : positions) {
                if (tp == null) continue;
                String uni = tp.getUnicode();
                if (uni == null || uni.isEmpty()) continue;
                float pw = Math.max(1f, tp.getPageWidth());
                float ph = Math.max(1f, tp.getPageHeight());
                float x = tp.getXDirAdj();
                float y = tp.getYDirAdj();
                // Dentro da caixa visível (tolerância de 3%): texto da
                // metade vizinha da folha dupla fica fora do crop da
                // metade gerada e não pode fingir texto desta página
                // nem esconder a falta dele.
                boolean inside = x >= -pw * 0.03f && x <= pw * 1.03f
                    && y >= -ph * 0.03f && y <= ph * 1.03f;
                if (inside) accumulateDigitalChars(info, uni);
            }
        }
    }

    private static void accumulateDigitalChars(DigitalPageInfo info, String text) {
        for (int i = 0; i < text.length(); i++) {
            char c = text.charAt(i);
            if (Character.isWhitespace(c)) continue;
            info.insideNonSpace++;
            if (Character.isLetter(c)) {
                info.insideLetters++;
                if ("aeiouáéíóúâêôãõàäëïöüAEIOUÁÉÍÓÚÂÊÔÃÕÀ".indexOf(c) >= 0) {
                    info.vowels++;
                }
            } else if (!Character.isDigit(c)
                && ".,;:!?()[]'\"-–—/§ºª%*+=<>".indexOf(c) < 0) {
                info.garbage++;
            }
        }
    }

    /** Avaliação digital de todas as páginas numa única passada. */
    private static DigitalPageInfo[] assessDigitalPages(PDDocument doc) {
        int total = doc.getNumberOfPages();
        DigitalPageInfo[] fallback = new DigitalPageInfo[Math.max(0, total)];
        for (int i = 0; i < fallback.length; i++) fallback[i] = new DigitalPageInfo();
        try {
            DigitalQualityStripper stripper = new DigitalQualityStripper(total);
            stripper.getText(doc);
            return stripper.infos;
        } catch (Throwable ignored) {
            return fallback;
        }
    }

    /** Qualidade de um texto já extraído (sem boxes) p/ decisão de OCR. */
    private static boolean isGoodDigitalText(String text) {
        if (text == null || countNonSpace(text) < MIN_DIGITAL_CHARS) return false;
        DigitalPageInfo info = new DigitalPageInfo();
        accumulateDigitalChars(info, text);
        for (String word : text.split("\\s+")) {
            String w = word.replaceAll("^[^\\p{L}]+|[^\\p{L}]+$", "");
            if (w.length() >= 2) {
                info.words++;
                if (isKnownPtBr(w.toLowerCase(Locale.ROOT))) info.knownWords++;
            }
        }
        return info.isGood();
    }

    /**
     * Remove camada(s) de texto invisível duplicada(s) da página
     * importada, sem tocar no visual nem no original: se a página tem
     * texto visível próprio (nativo) e um fluxo só de texto invisível
     * (3 Tr, camada de OCR anterior), o invisível sai; se só há
     * camadas invisíveis e são várias, fica a primeira. Fluxo grande
     * demais para inspecionar com segurança é preservado. Devolve
     * quantos fluxos foram removidos.
     */
    private static int dedupeInvisibleTextLayers(PDPage page) {
        try {
            if (page == null || page.getCOSObject() == null) return 0;
            COSBase contents = page.getCOSObject()
                .getDictionaryObject(COSName.CONTENTS);
            if (!(contents instanceof COSArray)) return 0;
            COSArray arr = (COSArray) contents;
            if (arr.size() < 2) return 0;
            boolean[] invisibleOnly = new boolean[arr.size()];
            boolean hasVisibleText = false;
            int invisibleCount = 0;
            for (int i = 0; i < arr.size(); i++) {
                String streamText = readContentStreamCapped(arr.get(i), 1500000);
                if (streamText == null) continue; // grande/inlegível: preserva
                boolean showsText = streamText.contains(" Tj")
                    || streamText.contains(" TJ")
                    || streamText.contains(" '")
                    || streamText.contains(" \"");
                boolean invisible = streamText.contains("3 Tr");
                if (showsText && invisible) {
                    invisibleOnly[i] = true;
                    invisibleCount++;
                } else if (showsText) {
                    hasVisibleText = true;
                }
            }
            if (invisibleCount == 0) return 0;
            if (!hasVisibleText && invisibleCount < 2) return 0;
            COSArray kept = new COSArray();
            int removed = 0;
            boolean keptFirstInvisible = false;
            for (int i = 0; i < arr.size(); i++) {
                if (invisibleOnly[i]) {
                    if (!hasVisibleText && !keptFirstInvisible) {
                        keptFirstInvisible = true;
                        kept.add(arr.get(i));
                    } else {
                        removed++;
                    }
                } else {
                    kept.add(arr.get(i));
                }
            }
            if (removed > 0) {
                page.getCOSObject().setItem(COSName.CONTENTS, kept);
            }
            return removed;
        } catch (Throwable ignored) {
            return 0;
        }
    }

    /** Lê fluxo de conteúdo decodificado com teto; null se passar dele. */
    private static String readContentStreamCapped(COSBase base, int capBytes) {
        InputStream in = null;
        try {
            COSBase resolved = base;
            if (resolved instanceof com.tom_roush.pdfbox.cos.COSObject) {
                resolved = ((com.tom_roush.pdfbox.cos.COSObject) resolved)
                    .getObject();
            }
            if (!(resolved instanceof com.tom_roush.pdfbox.cos.COSStream)) {
                return null;
            }
            PDStream stream = new PDStream(
                (com.tom_roush.pdfbox.cos.COSStream) resolved);
            in = stream.createInputStream();
            java.io.ByteArrayOutputStream out = new java.io.ByteArrayOutputStream();
            byte[] buf = new byte[8192];
            int n;
            while ((n = in.read(buf)) > 0) {
                if (out.size() + n > capBytes) return null;
                out.write(buf, 0, n);
            }
            return new String(out.toByteArray(), "ISO-8859-1");
        } catch (Throwable ignored) {
            return null;
        } finally {
            if (in != null) try { in.close(); } catch (Exception ignored) {}
        }
    }

    private static class BoxCapturingStripper extends PDFTextStripper {
        final List<PdfOrientationAndLayoutHelper.TextBox> boxes = new ArrayList<>();

        BoxCapturingStripper() throws IOException {
            super();
            setSortByPosition(true);
        }

        @Override
        protected void writeString(String text, List<TextPosition> textPositions) throws IOException {
            if (textPositions != null && !textPositions.isEmpty()) {
                splitAndAppendBoxes(textPositions, boxes);
            }
            super.writeString(text, textPositions);
        }
    }

    private static void splitAndAppendBoxes(
        List<TextPosition> positions,
        List<PdfOrientationAndLayoutHelper.TextBox> out
    ) {
        StringBuilder segText = new StringBuilder();
        float minX = Float.MAX_VALUE;
        float minY = Float.MAX_VALUE;
        float maxX = -Float.MAX_VALUE;
        float maxY = -Float.MAX_VALUE;
        float prevRight = -1f;
        float prevY = -1f;
        float sumCharW = 0f;
        int charCount = 0;
        float pageW = 1f;
        float pageH = 1f;

        for (TextPosition tp : positions) {
            if (tp == null) continue;
            String uni = tp.getUnicode();
            if (uni == null || uni.isEmpty()) continue;

            float pw = Math.max(1f, tp.getPageWidth());
            float ph = Math.max(1f, tp.getPageHeight());
            pageW = pw;
            pageH = ph;

            float x = tp.getXDirAdj();
            float w = Math.max(0.5f, tp.getWidthDirAdj());
            float h = Math.max(4f, tp.getHeightDir());
            float yBase = tp.getYDirAdj();
            float yTop = yBase - h;
            float yBot = yBase + (h * 0.24f);

            float avgW = charCount > 0 ? (sumCharW / charCount) : w;
            boolean bigHorizontalGap = prevRight >= 0f && (x - prevRight) > Math.max(avgW * 4.2f, pw * 0.04f);
            boolean isTinySuperscript = uni.trim().length() <= 2 && Character.isDigit(uni.trim().charAt(0)) && h < 8.5f;
            boolean bigVerticalJump = !isTinySuperscript && prevY >= 0f && Math.abs(yBase - prevY) > Math.max(h * 0.88f, 7.5f);

            if ((bigHorizontalGap || bigVerticalJump) && segText.length() > 0) {
                pushBox(out, segText.toString(), minX, minY, maxX, maxY, pageW, pageH);
                segText.setLength(0);
                minX = Float.MAX_VALUE;
                minY = Float.MAX_VALUE;
                maxX = -Float.MAX_VALUE;
                maxY = -Float.MAX_VALUE;
                prevRight = -1f;
                sumCharW = 0f;
                charCount = 0;
            } else if (prevRight >= 0f && (x - prevRight) > Math.max(avgW * 0.35f, 1.5f)) {
                int len = segText.length();
                if (len > 0 && !Character.isWhitespace(segText.charAt(len - 1)) && !Character.isWhitespace(uni.charAt(0))) {
                    segText.append(' ');
                }
            }

            segText.append(uni);
            if (!uni.trim().isEmpty()) {
                if (x < minX) minX = x;
                if (yTop < minY) minY = yTop;
                if (x + w > maxX) maxX = x + w;
                if (yBot > maxY) maxY = yBot;
            }
            prevRight = x + w;
            if (!isTinySuperscript) prevY = yBase;
            sumCharW += w;
            charCount++;
        }

        if (segText.length() > 0) {
            pushBox(out, segText.toString(), minX, minY, maxX, maxY, pageW, pageH);
        }
    }

    private static void pushBox(
        List<PdfOrientationAndLayoutHelper.TextBox> out,
        String rawText,
        float minX,
        float minY,
        float maxX,
        float maxY,
        float pageW,
        float pageH
    ) {
        String clean = rawText.replaceAll("\\s+", " ").trim();
        if (clean.isEmpty() || minX >= maxX || minY >= maxY) return;
        // Caixa totalmente fora da página visível (texto da metade vizinha
        // de uma folha separada) é descartada; caixa parcial é recortada.
        // Antes, clamp01 prendia x/y em 1 e a caixa virava um span invisível
        // na borda: não selecionável no lugar certo e poluindo a cópia.
        if (maxX <= 0f || minX >= pageW || maxY <= 0f || minY >= pageH) return;
        float clipMinX = Math.max(0f, minX);
        float clipMinY = Math.max(0f, minY);
        float clipMaxX = Math.min(pageW, maxX);
        float clipMaxY = Math.min(pageH, maxY);
        if (clipMaxX <= clipMinX || clipMaxY <= clipMinY) return;
        PdfOrientationAndLayoutHelper.TextBox b = new PdfOrientationAndLayoutHelper.TextBox();
        b.text = clean;
        b.x = clamp01(clipMinX / pageW);
        b.y = clamp01(clipMinY / pageH);
        b.w = clamp01((clipMaxX - clipMinX) / pageW);
        b.h = clamp01((clipMaxY - clipMinY) / pageH);
        if (b.w > 0.002f && b.h > 0.002f) {
            out.add(b);
        }
    }

    private PageExtraction runOcrLayoutOnPage(PdfRenderer renderer, int pageIdx0Based, int targetMaxW) {
        PageExtraction out = makeEmptyExtraction();
        if (renderer == null || pageIdx0Based < 0 || pageIdx0Based >= renderer.getPageCount()) {
            return out;
        }

        PdfRenderer.Page page = null;
        Bitmap bmp = null;
        try {
            page = renderer.openPage(pageIdx0Based);
            int ptW = Math.max(1, page.getWidth());
            int ptH = Math.max(1, page.getHeight());
            float scale = (float) targetMaxW / (float) ptW;
            int bmpW = Math.max(1, Math.round(ptW * scale));
            int bmpH = Math.max(1, Math.round(ptH * scale));
            if (bmpH > MAX_OCR_HEIGHT) {
                float down = (float) MAX_OCR_HEIGHT / (float) bmpH;
                bmpW = Math.max(1, Math.round(bmpW * down));
                bmpH = MAX_OCR_HEIGHT;
            }

            bmp = Bitmap.createBitmap(bmpW, bmpH, Bitmap.Config.ARGB_8888);
            Canvas canvas = new Canvas(bmp);
            canvas.drawColor(Color.WHITE);
            page.render(bmp, null, null, PdfRenderer.Page.RENDER_MODE_FOR_PRINT);

            boolean hasInk = hasVisualInkContent(bmp);
            // OCR local avançado: várias passadas (original, binarização
            // adaptativa, deskew, orientações) escolhendo pela confiança.
            OcrPageResult advanced = ocrBitmapMultiPass(bmp);
            List<PdfOrientationAndLayoutHelper.TextBox> rawBoxes = advanced.boxes;

            List<PdfOrientationAndLayoutHelper.TextBox> ordered =
                PdfOrientationAndLayoutHelper.reorderBoxesInReadingOrder(rawBoxes);
            String clean = normalizeText(PdfOrientationAndLayoutHelper.joinBoxesToPlainText(ordered));
            int alnumCount = countLettersAndDigits(clean);

            if (alnumCount >= MIN_VALID_OCR_ALNUM || (!hasInk && alnumCount > 0)) {
                out.method = "ocr";
                out.text = clean;
                out.boxes = serializeBoxes(ordered);
            } else if (hasInk) {
                out.method = "failed";
                out.text = clean;
                out.boxes = serializeBoxes(ordered);
            } else {
                out.method = "empty";
                out.text = "";
                out.boxes = new JSONArray();
            }
            return out;
        } catch (Exception e) {
            out.method = "failed";
            out.text = "";
            out.boxes = new JSONArray();
            return out;
        } finally {
            if (bmp != null) bmp.recycle();
            if (page != null) try { page.close(); } catch (Exception ignored) {}
        }
    }

    private static boolean hasVisualInkContent(Bitmap bmp) {
        if (bmp == null) return false;
        int w = bmp.getWidth();
        int h = bmp.getHeight();
        if (w < 40 || h < 40) return false;

        int startX = Math.round(w * 0.06f);
        int endX = Math.round(w * 0.94f);
        int startY = Math.round(h * 0.06f);
        int endY = Math.round(h * 0.94f);
        int step = Math.max(8, Math.min(18, Math.min(w, h) / 70));

        int sampled = 0;
        int dark = 0;
        for (int y = startY; y < endY; y += step) {
            for (int x = startX; x < endX; x += step) {
                int px = bmp.getPixel(x, y);
                int lum = ((Color.red(px) * 299) + (Color.green(px) * 587) + (Color.blue(px) * 114)) / 1000;
                sampled++;
                if (lum < 225) dark++;
            }
        }
        return sampled > 0 && ((float) dark / (float) sampled) >= 0.008f;
    }

    // =========================================================================
    // 2. AUDITORIA OFF-LINE (OCR + TEXTO VERTICAL + PÁGINAS DUPLAS SEPARADOS)
    // =========================================================================

    public JSObject markPdfAuditStatus(
        String rawPath,
        String ocrStatus,
        String note,
        boolean clearSpread,
        boolean clearRotation
    ) {
        File file = LibraryCatalogDb.resolveReadableFile(rawPath);
        String absPath = (file != null && file.exists()) ? file.getAbsolutePath() : (rawPath == null ? "" : rawPath.trim());
        long fileSize = (file != null && file.exists()) ? file.length() : 0L;
        long mtime = (file != null && file.exists()) ? file.lastModified() : 0L;

        JSObject prev = cacheDb.getAuditStatus(absPath, mtime);
        JSObject stats = cacheDb.getBookCacheStats(absPath, mtime);

        int pageCount = prev != null ? prev.optInt("pageCount", 0) : 0;
        int digPages = Math.max(stats.optInt("digitalPages", 0), prev != null ? prev.optInt("digitalPages", 0) : 0);
        int ocrPages = Math.max(stats.optInt("ocrPages", 0), prev != null ? prev.optInt("ocrPages", 0) : 0);
        int failPages = Math.max(stats.optInt("failedPages", 0), prev != null ? prev.optInt("failedPages", 0) : 0);
        int sampleChecked = Math.max(stats.optInt("totalCachedPages", 0), prev != null ? prev.optInt("sampleChecked", 0) : 0);
        boolean hasSpread = !clearSpread && prev != null && prev.optBoolean("hasSpreadPages", false);
        int spreadCount = clearSpread ? 0 : (prev != null ? prev.optInt("spreadPagesCount", 0) : 0);
        boolean needsRot = !clearRotation && prev != null && prev.optBoolean("needsRotation", false);
        int rotCount = clearRotation ? 0 : (prev != null ? prev.optInt("rotatedPagesCount", 0) : 0);
        boolean rotChecked = clearRotation || (prev != null && prev.optBoolean("rotationChecked", false));
        int layoutVersion = prev != null ? prev.optInt("layoutAuditVersion", 0) : 0;
        int normalSpreadCount = clearSpread ? 0 : (prev != null ? prev.optInt("normalSpreadPagesCount", 0) : 0);
        int rotatedSpreadCount = (clearSpread || clearRotation) ? 0
            : (prev != null ? prev.optInt("rotatedSpreadPagesCount", 0) : 0);
        int singleVerticalCount = clearRotation ? 0
            : (prev != null ? prev.optInt("singleVerticalPagesCount", 0) : 0);
        int uncertainSpreadCount = clearSpread ? 0
            : (prev != null ? prev.optInt("uncertainSpreadPagesCount", 0) : 0);
        if (clearSpread) {
            hasSpread = false;
            spreadCount = 0;
        }
        if (clearRotation) {
            needsRot = false;
            rotCount = 0;
        }

        String finalStatus = (ocrStatus != null && !ocrStatus.trim().isEmpty())
            ? ocrStatus.trim()
            : (prev != null ? prev.optString("ocrStatus", "needs_local") : "needs_local");
        String finalNote = (note != null && !note.trim().isEmpty())
            ? note.trim()
            : (prev != null ? prev.optString("note", "") : "");

        cacheDb.saveAuditStatus(
            absPath, fileSize, mtime, pageCount,
            finalStatus, digPages, ocrPages, failPages, sampleChecked,
            hasSpread, spreadCount, needsRot, rotCount, rotChecked, finalNote,
            layoutVersion, normalSpreadCount, rotatedSpreadCount,
            singleVerticalCount, uncertainSpreadCount
        );

        JSObject out = new JSObject();
        out.put("ok", true);
        out.put("path", absPath);
        out.put("pageCount", pageCount);
        out.put("ocrStatus", finalStatus);
        out.put("digitalPages", digPages);
        out.put("ocrPages", ocrPages);
        out.put("failedPages", failPages);
        out.put("hasSpreadPages", hasSpread);
        out.put("spreadPagesCount", spreadCount);
        out.put("needsRotation", needsRot);
        out.put("rotatedPagesCount", rotCount);
        out.put("rotationChecked", rotChecked);
        out.put("layoutAuditVersion", layoutVersion);
        out.put("layoutChecked", layoutVersion >= PdfTextCacheDb.CURRENT_LAYOUT_AUDIT_VERSION);
        out.put("normalSpreadPagesCount", normalSpreadCount);
        out.put("rotatedSpreadPagesCount", rotatedSpreadCount);
        out.put("singleVerticalPagesCount", singleVerticalCount);
        out.put("uncertainSpreadPagesCount", uncertainSpreadCount);
        out.put("note", finalNote);
        return out;
    }

    public JSObject auditPdfOffline(String rawPath, boolean forceRefresh) throws Exception {
        heavyPdfLock.lock();
        try {
            return auditPdfOfflineLocked(rawPath, forceRefresh);
        } finally {
            heavyPdfLock.unlock();
        }
    }

    private JSObject auditPdfOfflineLocked(String rawPath, boolean forceRefresh) throws Exception {
        ensurePdfBoxReady();
        File file = LibraryCatalogDb.resolveReadableFile(rawPath);
        if (file == null || !file.exists() || !file.isFile()) {
            return markPdfAuditStatus(rawPath, "needs_local", "Arquivo PDF não encontrado no aparelho.", false, false);
        }
        String absPath = file.getAbsolutePath();
        long fileSize = file.length();
        long mtime = file.lastModified();

        if (!forceRefresh) {
            JSObject saved = cacheDb.getAuditStatus(absPath, mtime);
            if (saved != null && saved.optBoolean("rotationChecked", false)
                && saved.optInt("layoutAuditVersion", 0) >= PdfTextCacheDb.CURRENT_LAYOUT_AUDIT_VERSION) {
                saved.put("ok", true);
                saved.put("fromCache", true);
                return saved;
            }
        }

        int prevPrio = setLowPriority();
        PDDocument doc = null;
        ParcelFileDescriptor pfd = null;
        PdfRenderer renderer = null;

        try {
            doc = PDDocument.load(file, MemoryUsageSetting.setupTempFileOnly());
            int totalPages = Math.max(1, doc.getNumberOfPages());

            List<Integer> samplePages = pickAuditSamplePages(totalPages);
            PDFTextStripper stripper = new PDFTextStripper();
            stripper.setSortByPosition(true);

            int sampleDigital = 0;
            int orientCheckedCount = 0;
            int sampleRotatedCount = 0;
            int visualOrientChecks = 0;
            int[] rotVotes = new int[4]; // 0, 90, 180, 270
            int preferredAddCW = 0;
            java.util.Map<Integer, Integer> sampleOrientation = new java.util.HashMap<>();

            for (int p : samplePages) {
                String txt = "";
                try {
                    stripper.setStartPage(p);
                    stripper.setEndPage(p);
                    txt = normalizeText(stripper.getText(doc));
                } catch (Exception ignored) {
                }

                boolean isDigitalSample = countNonSpace(txt) >= MIN_DIGITAL_CHARS;
                if (isDigitalSample) {
                    sampleDigital++;
                }

                PdfOrientationAndLayoutHelper.OrientationResult orientRes = null;
                if (isDigitalSample) {
                    orientRes = PdfOrientationAndLayoutHelper.detectDigitalPageOrientation(doc, p);
                }

                // Se for escaneado OU se a análise digital ficou inconclusiva, confirma visualmente no Bitmap
                if ((orientRes == null || !orientRes.confident) && visualOrientChecks < MAX_AUDIT_VISUAL_ORIENT_SAMPLES) {
                    if (renderer == null) {
                        pfd = ParcelFileDescriptor.open(file, ParcelFileDescriptor.MODE_READ_ONLY);
                        renderer = openPdfRenderer(pfd);
                    }
                    TextRecognizer rec;
                    synchronized (ocrLock) {
                        rec = getRecognizerLocked();
                    }
                    orientRes = PdfOrientationAndLayoutHelper.detectScannedPageOrientation(
                        renderer, p - 1, rec, ocrLock, preferredAddCW, p <= 4
                    );
                    visualOrientChecks++;
                }

                if (orientRes != null && orientRes.confident) {
                    orientCheckedCount++;
                    rotVotes[orientRes.addClockwiseDeg / 90]++;
                    sampleOrientation.put(p, orientRes.addClockwiseDeg);
                    if (orientRes.addClockwiseDeg != 0) {
                        sampleRotatedCount++;
                        preferredAddCW = orientRes.addClockwiseDeg;
                    }
                }
            }

            // Confirmação visual extra na primeira página de corpo se o PDF digital disse 0° mas tem pouca amostra
            if (sampleRotatedCount == 0 && visualOrientChecks == 0 && totalPages >= 2) {
                int probePage = samplePages.size() >= 2 ? samplePages.get(1) : samplePages.get(0);
                try {
                    pfd = ParcelFileDescriptor.open(file, ParcelFileDescriptor.MODE_READ_ONLY);
                    renderer = openPdfRenderer(pfd);
                    TextRecognizer rec;
                    synchronized (ocrLock) {
                        rec = getRecognizerLocked();
                    }
                    PdfOrientationAndLayoutHelper.OrientationResult visCheck =
                        PdfOrientationAndLayoutHelper.detectScannedPageOrientation(renderer, probePage - 1, rec, ocrLock, 0);
                    if (visCheck.confident) {
                        orientCheckedCount++;
                        rotVotes[visCheck.addClockwiseDeg / 90]++;
                        sampleOrientation.put(probePage, visCheck.addClockwiseDeg);
                        if (visCheck.addClockwiseDeg != 0) {
                            sampleRotatedCount++;
                            preferredAddCW = visCheck.addClockwiseDeg;
                        }
                    }
                } catch (Throwable ignored) {}
            }

            int dominantNonZeroCW = 0;
            int dominantNonZeroVotes = 0;
            for (int i = 1; i < 4; i++) {
                if (rotVotes[i] > dominantNonZeroVotes) {
                    dominantNonZeroVotes = rotVotes[i];
                    dominantNonZeroCW = i * 90;
                }
            }
            boolean sidewaysDominant = (dominantNonZeroCW == 90 || dominantNonZeroCW == 270)
                && dominantNonZeroVotes >= 2
                && dominantNonZeroVotes * 2 >= Math.max(1, orientCheckedCount);
            boolean invertedDominant = dominantNonZeroCW == 180
                && dominantNonZeroVotes >= 2
                && dominantNonZeroVotes * 2 >= Math.max(1, orientCheckedCount);

            // Geometria de TODAS as folhas, mesmo com texto digital perfeito.
            // Proporção só gera candidata; quem confirma é o conteúdo das
            // duas metades + calha central, após girar a folha girada.
            int normalCandidatePages = 0;
            int rotatedCandidatePages = 0;
            int portraitPages = 0;
            for (int i = 0; i < totalPages; i++) {
                PDPage pg = doc.getPage(i);
                PDRectangle box = PdfOrientationAndLayoutHelper.getEffectiveBox(pg);
                int pageRot = PdfOrientationAndLayoutHelper.normalizeRotation(pg.getRotation());
                boolean swapped = pageRot == 90 || pageRot == 270;
                float effW = swapped ? box.getHeight() : box.getWidth();
                float effH = swapped ? box.getWidth() : box.getHeight();
                if (effW <= 1f || effH <= 1f) continue;
                float ratio = effW / effH;
                if (ratio >= DEFAULT_SPREAD_RATIO && ratio <= 1.90f) {
                    normalCandidatePages++;
                } else if (ratio <= (1f / DEFAULT_SPREAD_RATIO) && ratio >= (1f / 1.90f)) {
                    portraitPages++;
                    if (sidewaysDominant) rotatedCandidatePages++;
                }
            }

            int sampledNormalChecked = 0;
            int sampledNormalConfirmed = 0;
            int sampledRotatedChecked = 0;
            int sampledRotatedConfirmed = 0;
            int sampledSingleVertical = 0;
            String uncertainReason = "";
            // Folha de rosto girada mora nas primeiras folhas: a checagem de
            // layout inclui 1-4 além da amostra geral, sem mudar a amostra
            // de texto digital.
            java.util.List<Integer> layoutPages = new java.util.ArrayList<>(samplePages);
            for (int p = 1; p <= Math.min(4, totalPages); p++) {
                if (!layoutPages.contains(p)) layoutPages.add(p);
            }
            java.util.Collections.sort(layoutPages);
            java.util.List<int[]> sampledUncertain = new java.util.ArrayList<>();

            for (int p : layoutPages) {
                PDPage pg = doc.getPage(p - 1);
                PDRectangle box = PdfOrientationAndLayoutHelper.getEffectiveBox(pg);
                int pageRot = PdfOrientationAndLayoutHelper.normalizeRotation(pg.getRotation());
                boolean swapped = pageRot == 90 || pageRot == 270;
                float effW = swapped ? box.getHeight() : box.getWidth();
                float effH = swapped ? box.getWidth() : box.getHeight();
                if (effW <= 1f || effH <= 1f) continue;
                float ratio = effW / effH;
                Integer sampleAdd = sampleOrientation.get(p);
                boolean portraitSpreadRatio = ratio <= (1f / DEFAULT_SPREAD_RATIO)
                    && ratio >= (1f / 1.90f);
                if (sampleAdd == null && ratio < 1f) {
                    // Livro misto: sonda a orientação DESTA folha em pé.
                    // Digital primeiro; folha escaneada sem texto digital
                    // (folha de rosto girada esparsa) não confirma nada no
                    // digital — sem a sondagem VISUAL ela sumia da etapa 1
                    // e o livro caía só em "Precisa OCR", sem dúvida nem
                    // folha/motivo. Primeiras folhas ganham a sondagem
                    // visual esparsa mesmo fora da amostra geral.
                    try {
                        PdfOrientationAndLayoutHelper.OrientationResult own =
                            PdfOrientationAndLayoutHelper.detectDigitalPageOrientation(doc, p);
                        if (own != null && own.confident) {
                            sampleAdd = own.addClockwiseDeg;
                            sampleOrientation.put(p, own.addClockwiseDeg);
                        } else if (p <= 4 && portraitSpreadRatio
                            && visualOrientChecks < MAX_AUDIT_VISUAL_ORIENT_SAMPLES + 4) {
                            if (renderer == null) {
                                pfd = ParcelFileDescriptor.open(file, ParcelFileDescriptor.MODE_READ_ONLY);
                                renderer = openPdfRenderer(pfd);
                            }
                            TextRecognizer rec;
                            synchronized (ocrLock) {
                                rec = getRecognizerLocked();
                            }
                            PdfOrientationAndLayoutHelper.OrientationResult vis =
                                PdfOrientationAndLayoutHelper.detectScannedPageOrientation(
                                    renderer, p - 1, rec, ocrLock, preferredAddCW, true);
                            visualOrientChecks++;
                            if (vis != null && vis.confident) {
                                sampleAdd = vis.addClockwiseDeg;
                                sampleOrientation.put(p, vis.addClockwiseDeg);
                            }
                        }
                    } catch (Throwable ignored) {}
                }
                int addCW = sampleAdd != null ? sampleAdd : 0;
                boolean sideways = addCW == 90 || addCW == 270;
                boolean normalCandidate = ratio >= DEFAULT_SPREAD_RATIO && ratio <= 1.90f
                    && (addCW == 0 || addCW == 180 || invertedDominant);
                boolean rotatedCandidate = portraitSpreadRatio && sideways;
                if (!normalCandidate && !rotatedCandidate) {
                    if (sideways && ratio < 1f) sampledSingleVertical++;
                    // Orientação ainda desconhecida numa das primeiras
                    // folhas em pé com proporção de dupla girada: tenta a
                    // hipótese girada nos dois sentidos (tinta + OCR das
                    // metades). Confirmando, é etapa 1; mostrando conteúdo
                    // esparso dos dois lados com calha limpa sem confirmar,
                    // vira DÚVIDA com folha/motivo (elegível ao manual após
                    // a correção local) — nunca some só como Precisa OCR.
                    // Folha em pé confirmada (copyright) não entra aqui.
                    if (sampleAdd == null && p <= 4 && portraitSpreadRatio) {
                        try {
                            if (renderer == null) {
                                pfd = ParcelFileDescriptor.open(file, ParcelFileDescriptor.MODE_READ_ONLY);
                                renderer = openPdfRenderer(pfd);
                            }
                            TextRecognizer rec;
                            synchronized (ocrLock) {
                                rec = getRecognizerLocked();
                            }
                            PdfOrientationAndLayoutHelper.SpreadContentResult best = null;
                            int bestDir = 90;
                            for (int dir : new int[] { 90, 270 }) {
                                PdfOrientationAndLayoutHelper.SpreadContentResult cand =
                                    PdfOrientationAndLayoutHelper.analyzeSpreadContentAdvanced(
                                        renderer, p - 1, dir, rec, ocrLock, false);
                                if (best == null
                                    || (cand.confirmed && !best.confirmed)
                                    || (cand.confirmed == best.confirmed
                                        && Math.min(cand.leftInkShare, cand.rightInkShare)
                                            > Math.min(best.leftInkShare, best.rightInkShare))) {
                                    best = cand;
                                    bestDir = dir;
                                }
                            }
                            boolean sparseBothHalves = best != null
                                && Math.min(best.leftInkShare, best.rightInkShare) >= 0.12f
                                && best.centerInkDensity <= 0.0035f
                                && Math.min(best.leftOcrLetters, best.rightOcrLetters) >= 6;
                            // Folha de rosto girada com metade em branco:
                            // dúvida explícita com folha/motivo, nunca some
                            // só como "Precisa OCR" (a correção local decide
                            // pelo padrão retroativo do livro).
                            boolean blankHalfEvidence = best != null
                                && best.blankHalfSide >= 0
                                && best.centerInkDensity <= 0.012f
                                && Math.max(best.leftOcrLetters, best.rightOcrLetters) >= 4
                                && Math.min(best.leftOcrLetters, best.rightOcrLetters) <= 3;
                            if (best != null && best.confirmed) {
                                sampledRotatedChecked++;
                                sampledRotatedConfirmed++;
                                sampleOrientation.put(p, bestDir);
                            } else if (sparseBothHalves || blankHalfEvidence) {
                                sampledRotatedChecked++;
                                // 4º elemento = 1: direção ainda ambígua;
                                // a rechecagem com contexto não confirma
                                // sem OCR decidir o sentido do giro.
                                sampledUncertain.add(new int[] { p, bestDir, 1, 1 });
                                if (uncertainReason.isEmpty()) {
                                    uncertainReason = "folha " + p
                                        + (blankHalfEvidence && !sparseBothHalves
                                            ? ": possível folha dupla girada com uma metade em branco (folha de rosto)"
                                            : ": possível folha dupla girada esparsa; a orientação não foi confirmada com segurança");
                                }
                            }
                        } catch (Throwable ignored) {}
                    }
                    continue;
                }
                try {
                    if (renderer == null) {
                        pfd = ParcelFileDescriptor.open(file, ParcelFileDescriptor.MODE_READ_ONLY);
                        renderer = openPdfRenderer(pfd);
                    }
                    // Girar primeiro (addCW), confirmar/separar depois.
                    PdfOrientationAndLayoutHelper.SpreadContentResult content =
                        PdfOrientationAndLayoutHelper.analyzeSpreadContent(renderer, p - 1, addCW, false);
                    if (normalCandidate) {
                        sampledNormalChecked++;
                        if (content.confirmed) sampledNormalConfirmed++;
                        else {
                            sampledUncertain.add(new int[] { p, addCW, 0 });
                            if (uncertainReason.isEmpty()) uncertainReason = content.reason;
                        }
                    } else {
                        sampledRotatedChecked++;
                        if (content.confirmed) sampledRotatedConfirmed++;
                        else {
                            sampledUncertain.add(new int[] { p, addCW, 1 });
                            if (uncertainReason.isEmpty()) uncertainReason = content.reason;
                        }
                    }
                } catch (Throwable ignored) {
                    if (normalCandidate) sampledNormalChecked++;
                    else sampledRotatedChecked++;
                    if (uncertainReason.isEmpty()) {
                        uncertainReason = "não foi possível confirmar o conteúdo das duas metades";
                    }
                }
            }

            // Contexto do livro na auditoria: com alguma dupla confirmada,
            // recheca as amostradas duvidosas (metade em branco/esparsa).
            if (sampledNormalConfirmed + sampledRotatedConfirmed >= 1
                && !sampledUncertain.isEmpty() && renderer != null) {
                for (int[] cand : sampledUncertain) {
                    // Direção ambígua (sondagem esparsa): tinta com contexto
                    // não decide o sentido do giro; fica dúvida/manual.
                    if (cand.length > 3 && cand[3] == 1) continue;
                    try {
                        PdfOrientationAndLayoutHelper.SpreadContentResult content =
                            PdfOrientationAndLayoutHelper.analyzeSpreadContent(
                                renderer, cand[0] - 1, cand[1], true);
                        if (!content.confirmed) continue;
                        if (cand[2] == 1) {
                            sampledRotatedConfirmed++;
                        } else {
                            sampledNormalConfirmed++;
                        }
                    } catch (Throwable ignored) {}
                }
            }

            if (renderer != null) {
                try { renderer.close(); } catch (Exception ignored) {}
                renderer = null;
            }
            if (pfd != null) {
                try { pfd.close(); } catch (Exception ignored) {}
                pfd = null;
            }

            // Estimativas conservadoras para o livro inteiro. O separador
            // revalida folha a folha antes de cortar qualquer uma.
            int normalSpreadPagesCount = 0;
            int rotatedSpreadPagesCount = 0;
            int uncertainSpreadPagesCount = 0;
            if (normalCandidatePages > 0) {
                if (sampledNormalConfirmed > 0) {
                    normalSpreadPagesCount = Math.max(sampledNormalConfirmed,
                        Math.round(normalCandidatePages *
                            ((float) sampledNormalConfirmed / (float) Math.max(1, sampledNormalChecked))));
                    uncertainSpreadPagesCount += Math.max(0, normalCandidatePages - normalSpreadPagesCount);
                } else {
                    uncertainSpreadPagesCount += normalCandidatePages;
                }
            }
            int singleVerticalPagesCount = 0;
            if (!sidewaysDominant && sampledRotatedConfirmed > 0) {
                // Livro misto: folha girada isolada confirmada conta sem
                // extrapolar para todas as folhas em pé.
                rotatedSpreadPagesCount = sampledRotatedConfirmed;
                singleVerticalPagesCount = Math.max(0, sampledSingleVertical);
            } else if (sidewaysDominant && portraitPages > 0) {
                if (sampledRotatedConfirmed > 0) {
                    rotatedSpreadPagesCount = Math.max(sampledRotatedConfirmed,
                        Math.round(rotatedCandidatePages *
                            ((float) sampledRotatedConfirmed / (float) Math.max(1, sampledRotatedChecked))));
                    int notConfirmed = Math.max(0, rotatedCandidatePages - rotatedSpreadPagesCount);
                    // Parte pode ser página simples vertical misturada; sem
                    // prova de duas metades, não vira alvo de corte.
                    singleVerticalPagesCount += notConfirmed;
                } else {
                    singleVerticalPagesCount = portraitPages;
                }
            } else if (sampledSingleVertical > 0) {
                singleVerticalPagesCount = sampledSingleVertical;
            }

            if (sampledRotatedChecked > sampledRotatedConfirmed) {
                uncertainSpreadPagesCount += sampledRotatedChecked - sampledRotatedConfirmed;
            }
            int spreadPagesCount = normalSpreadPagesCount + rotatedSpreadPagesCount;
            boolean hasSpread = spreadPagesCount > 0;
            boolean needsRotation = rotatedSpreadPagesCount > 0;
            int estRotatedPages = rotatedSpreadPagesCount;

            JSObject cacheStats = cacheDb.getBookCacheStats(absPath, mtime);
            int cachedOcr = cacheStats.optInt("ocrPages", 0);
            int cachedDig = cacheStats.optInt("digitalPages", 0);
            int cachedFail = cacheStats.optInt("failedPages", 0);
            int cachedTotal = cacheStats.optInt("totalCachedPages", 0);

            String ocrStatus;
            String baseNote;
            boolean mostlyDigital = !samplePages.isEmpty() && (sampleDigital * 2 >= samplePages.size());

            if (cachedFail > 0) {
                ocrStatus = "needs_local";
                baseNote = "OCR off-line falhou em " + cachedFail + " página(s) com texto visual. Encaminhado para a correção local (OCR off-line).";
            } else if (mostlyDigital) {
                ocrStatus = "digital";
                baseNote = "Texto selecionável/OCR já presente no arquivo (" + sampleDigital + "/" + samplePages.size() + " amostras).";
            } else if (cachedTotal >= totalPages) {
                ocrStatus = "ocr_cached";
                baseNote = "OCR local off-line já aplicado (" + (cachedDig + cachedOcr) + "/" + totalPages + " págs.).";
            } else {
                ocrStatus = "needs_ocr";
                baseNote = sampleDigital > 0
                    ? "Texto parcial (" + sampleDigital + "/" + samplePages.size() + " amostras). Precisa de OCR off-line."
                    : (cachedTotal > 0
                        ? "Indexação parcial (" + cachedTotal + "/" + totalPages + " págs. no cache)."
                        : "PDF escaneado sem texto selecionável. Pronto para OCR local off-line.");
            }

            StringBuilder noteSb = new StringBuilder();
            if (normalSpreadPagesCount > 0) {
                noteSb.append(normalSpreadPagesCount)
                    .append(" folha(s) dupla(s) deitada(s) confirmada(s). ");
            }
            if (rotatedSpreadPagesCount > 0) {
                noteSb.append(rotatedSpreadPagesCount)
                    .append(" folha(s) dupla(s) girada(s): primeiro girar");
                if (dominantNonZeroCW == 90 || dominantNonZeroCW == 270) {
                    noteSb.append(" ").append(dominantNonZeroCW).append("°");
                }
                noteSb.append(", depois separar. ");
            }
            if (uncertainSpreadPagesCount > 0) {
                noteSb.append(uncertainSpreadPagesCount)
                    .append(" folha(s) possivelmente dupla(s), sem confirmação segura");
                if (!uncertainReason.isEmpty()) noteSb.append(" (").append(uncertainReason).append(")");
                noteSb.append("; não serão cortadas sem confirmação local/manual. ");
            }
            if (singleVerticalPagesCount > 0) {
                noteSb.append(singleVerticalPagesCount)
                    .append(" página(s) simples com texto na vertical (não é alvo de virar/cortar). ");
            }
            noteSb.append(baseNote);
            String finalNote = noteSb.toString().trim();

            cacheDb.saveAuditStatus(
                absPath, fileSize, mtime, totalPages,
                ocrStatus,
                mostlyDigital ? totalPages : cachedDig,
                cachedOcr,
                cachedFail,
                samplePages.size(),
                hasSpread,
                spreadPagesCount,
                needsRotation,
                estRotatedPages,
                true,
                finalNote,
                PdfTextCacheDb.CURRENT_LAYOUT_AUDIT_VERSION,
                normalSpreadPagesCount,
                rotatedSpreadPagesCount,
                singleVerticalPagesCount,
                uncertainSpreadPagesCount
            );

            JSObject out = new JSObject();
            out.put("ok", true);
            out.put("fromCache", false);
            out.put("path", absPath);
            out.put("fileSize", fileSize);
            out.put("fileMtime", mtime);
            out.put("pageCount", totalPages);
            out.put("ocrStatus", ocrStatus);
            out.put("digitalPages", mostlyDigital ? totalPages : cachedDig);
            out.put("ocrPages", cachedOcr);
            out.put("failedPages", cachedFail);
            out.put("sampleChecked", samplePages.size());
            out.put("sampleDigitalPages", sampleDigital);
            out.put("hasSpreadPages", hasSpread);
            out.put("spreadPagesCount", spreadPagesCount);
            out.put("needsRotation", needsRotation);
            out.put("rotatedPagesCount", estRotatedPages);
            out.put("rotationChecked", true);
            out.put("layoutAuditVersion", PdfTextCacheDb.CURRENT_LAYOUT_AUDIT_VERSION);
            out.put("layoutChecked", true);
            out.put("normalSpreadPagesCount", normalSpreadPagesCount);
            out.put("rotatedSpreadPagesCount", rotatedSpreadPagesCount);
            out.put("singleVerticalPagesCount", singleVerticalPagesCount);
            out.put("uncertainSpreadPagesCount", uncertainSpreadPagesCount);
            out.put("uncertainReason", uncertainReason);
            out.put("note", finalNote);
            return out;
        } catch (Throwable e) {
            boolean isOom = e instanceof OutOfMemoryError;
            if (isOom) {
                closeQuietly(doc);
                doc = null;
                if (renderer != null) { try { renderer.close(); } catch (Exception ignored) {} renderer = null; }
                if (pfd != null) { try { pfd.close(); } catch (Exception ignored) {} pfd = null; }
                System.gc();
            }
            String errMsg = isOom
                ? "PDF muito grande/complexo para análise off-line (memória insuficiente)."
                : userFacingMessage(e,
                    "PDF protegido ou ilegível off-line; não foi possível auditar o layout.");
            cacheDb.saveAuditStatus(
                absPath, fileSize, mtime, 0,
                "needs_local", 0, 0, 0, 0,
                false, 0, false, 0, true,
                "Falha na leitura off-line: " + errMsg,
                PdfTextCacheDb.CURRENT_LAYOUT_AUDIT_VERSION, 0, 0, 0, 0
            );
            JSObject out = new JSObject();
            out.put("ok", true);
            out.put("fromCache", false);
            out.put("path", absPath);
            out.put("pageCount", 0);
            out.put("ocrStatus", "needs_local");
            out.put("hasSpreadPages", false);
            out.put("spreadPagesCount", 0);
            out.put("needsRotation", false);
            out.put("rotatedPagesCount", 0);
            out.put("rotationChecked", true);
            out.put("layoutAuditVersion", PdfTextCacheDb.CURRENT_LAYOUT_AUDIT_VERSION);
            out.put("layoutChecked", true);
            out.put("normalSpreadPagesCount", 0);
            out.put("rotatedSpreadPagesCount", 0);
            out.put("singleVerticalPagesCount", 0);
            out.put("uncertainSpreadPagesCount", 0);
            out.put("note", "Falha na leitura off-line: " + errMsg);
            return out;
        } finally {
            if (renderer != null) try { renderer.close(); } catch (Exception ignored) {}
            if (pfd != null) try { pfd.close(); } catch (Exception ignored) {}
            closeQuietly(doc);
            restorePriority(prevPrio);
        }
    }

    // =========================================================================
    // 3. FUNÇÕES INDEPENDENTES: CORRIGIR TEXTO VERTICAL / DIVIDIR PÁGINAS DUPLAS
    // =========================================================================

    public JSObject splitDoublePagesToNewPdf(
        String rawPath,
        double minAspectRatio,
        boolean rightToLeft,
        double overlapPct,
        String customOutputDir
    ) throws Exception {
        return splitConfirmedSpreadPages(rawPath, minAspectRatio, rightToLeft, overlapPct, customOutputDir);
    }

    /**
     * Compatibilidade com a assinatura antiga. A nova diretriz é estreita:
     * este caminho NÃO vira página simples com texto vertical e NÃO corta
     * folha apenas pela proporção. Ele só separa folha dupla confirmada pelo
     * conteúdo; folha dupla girada é girada primeiro e separada depois.
     */
    public JSObject fixOrientationAndSplitPdf(
        String rawPath,
        boolean fixOrientation,
        boolean splitDoublePages,
        double minAspectRatio,
        boolean rightToLeft,
        double overlapPct,
        String customOutputDir
    ) throws Exception {
        if (!splitDoublePages) {
            JSObject out = new JSObject();
            out.put("ok", true);
            out.put("created", false);
            out.put("originalPath", rawPath == null ? "" : rawPath);
            out.put("splitSourcePages", 0);
            out.put("uncertainSpreadPages", 0);
            out.put("remainingSpreadSheets", -1);
            out.put("textLayerPages", -1);
            out.put("complete", false);
            out.put("message",
                "Página simples com texto na vertical não é virada automaticamente. " +
                "A etapa de texto na vertical trata somente folha dupla girada: girar primeiro e separar depois.");
            return out;
        }
        return splitConfirmedSpreadPages(rawPath, minAspectRatio, rightToLeft, overlapPct, customOutputDir);
    }

    /**
     * Separador conservador de páginas duplas.
     *
     * Salvaguardas que impedem repetir o corte de página simples:
     * 1) proporção é só candidatura, nunca prova;
     * 2) cada folha candidata precisa confirmar, pelo conteúdo, duas metades
     *    com texto/conteúdo e calha central quase vazia;
     * 3) folha girada só entra com orientação lateral confiante (amostra do
     *    livro ou da própria folha) e é girada antes da confirmação/corte;
     * 4) sem rotação uniforme presumida e sem virar página simples vertical;
     * 5) folha duvidosa fica inteira, é contada e reportada;
     * 6) o PDF nasce em arquivo temporário, é reaberto e validado (contagem,
     *    dimensões das metades e tamanho) antes de virar definitivo.
     * O recorte é vetorial (MediaBox/CropBox sobre a página importada), então
     * resolução, texto digital e imagens originais são preservados.
     */
    public JSObject splitConfirmedSpreadPages(
        String rawPath,
        double minAspectRatio,
        boolean rightToLeft,
        double overlapPct,
        String customOutputDir
    ) throws Exception {
        heavyPdfLock.lock();
        try {
            return splitConfirmedSpreadPagesLocked(
                rawPath, minAspectRatio, rightToLeft, overlapPct, customOutputDir);
        } finally {
            heavyPdfLock.unlock();
        }
    }

    private JSObject splitConfirmedSpreadPagesLocked(
        String rawPath,
        double minAspectRatio,
        boolean rightToLeft,
        double overlapPct,
        String customOutputDir
    ) throws Exception {
        ensurePdfBoxReady();
        File srcFile = requirePdfFile(rawPath);
        float ratioThreshold = (float) Math.max(1.16d,
            Math.min(1.60d, minAspectRatio <= 0 ? DEFAULT_SPREAD_RATIO : minAspectRatio));
        float overlap = (float) Math.max(0.0d, Math.min(0.015d, overlapPct));
        if (repairOverlapOverride >= 0f) {
            // Guiado pela análise: fatia pede menos sobreposição, texto
            // cortado na borda pede mais (sempre dentro do vão branco;
            // o corte continua limitado pelas bordas de tinta).
            overlap = Math.max(0f, Math.min(0.022f, repairOverlapOverride));
        } else if (repairAttempt >= 2) overlap = Math.max(overlap, 0.018f);
        else if (repairAttempt == 1) overlap = Math.max(overlap, 0.014f);
        final long deadlineMs = System.currentTimeMillis() + 900_000L; // precisão > velocidade
        final int maxVisualOrientChecks = 64;

        int prevPrio = setLowPriority();
        PDDocument srcDoc = null;
        PDDocument outDoc = null;
        ParcelFileDescriptor pfd = null;
        PdfRenderer renderer = null;
        File tempFile = null;
        File outFile = null;

        try {
            srcDoc = PDDocument.load(srcFile, MemoryUsageSetting.setupTempFileOnly());
            int totalPages = srcDoc.getNumberOfPages();
            if (totalPages <= 0) {
                throw new IllegalStateException("PDF sem páginas legíveis.");
            }

            // Sondagem de orientação: votos confiantes, sem fallback uniforme.
            java.util.Map<Integer, Integer> sampleOrientation = new java.util.HashMap<>();
            int[] probeVotes = new int[4];
            int probeConfident = 0;
            int visualOrientChecks = 0;
            int preferredAddCW = 0;
            // Sondagem ampliada: primeiras folhas (folha de rosto girada mora
            // no miolo inicial) + espaçadas pelo livro. Livro misto não pode
            // esconder folha girada isolada atrás da maioria em pé.
            for (int p : pickSplitProbePages(totalPages)) {
                if (System.currentTimeMillis() > deadlineMs) {
                    throw new IllegalStateException("Tempo limite excedido ao analisar a orientação do PDF.");
                }
                PdfOrientationAndLayoutHelper.OrientationResult r = null;
                try {
                    r = PdfOrientationAndLayoutHelper.detectDigitalPageOrientation(srcDoc, p);
                } catch (Throwable ignored) {}
                if ((r == null || !r.confident) && visualOrientChecks < maxVisualOrientChecks) {
                    try {
                        if (renderer == null) {
                            pfd = ParcelFileDescriptor.open(srcFile, ParcelFileDescriptor.MODE_READ_ONLY);
                            renderer = openPdfRenderer(pfd);
                        }
                        TextRecognizer rec;
                        synchronized (ocrLock) {
                            rec = getRecognizerLocked();
                        }
                        r = PdfOrientationAndLayoutHelper.detectScannedPageOrientation(
                            renderer, p - 1, rec, ocrLock, preferredAddCW, p <= 8);
                        visualOrientChecks++;
                    } catch (Throwable ignored) {}
                }
                if (r != null && r.confident) {
                    probeConfident++;
                    probeVotes[r.addClockwiseDeg / 90]++;
                    sampleOrientation.put(p, r.addClockwiseDeg);
                    if (r.addClockwiseDeg != 0) preferredAddCW = r.addClockwiseDeg;
                }
            }

            int dominantSidewaysCW = 0;
            int dominantSidewaysVotes = 0;
            for (int deg : new int[] {90, 270}) {
                if (probeVotes[deg / 90] > dominantSidewaysVotes) {
                    dominantSidewaysVotes = probeVotes[deg / 90];
                    dominantSidewaysCW = deg;
                }
            }
            boolean sidewaysDominant = dominantSidewaysVotes >= 2
                && dominantSidewaysVotes * 2 >= Math.max(1, probeConfident);
            boolean invertedDominant = probeVotes[2] >= 2
                && probeVotes[2] * 2 >= Math.max(1, probeConfident);

            int[] addCWPerPage = new int[totalPages];
            boolean[] splitPerPage = new boolean[totalPages];
            boolean[] rotatedSpreadPerPage = new boolean[totalPages];
            float[] gutterPerPage = new float[totalPages];
            float[][] trimPerPage = new float[totalPages][4];
            float[][] contentEdgesPerPage = new float[totalPages][2];
            for (int e = 0; e < totalPages; e++) {
                contentEdgesPerPage[e][0] = -1f;
                contentEdgesPerPage[e][1] = -1f;
            }
            int normalSpreadCount = 0;
            int rotatedSpreadCount = 0;
            int uncertainCount = 0;
            int singleVerticalCount = 0;
            int blankHalfCount = 0;
            String firstUncertainReason = "";
            int firstUncertainSheet = 0;
            // Candidatas não confirmadas na 1ª passada: [índice, addCW, girada?1:0]
            java.util.List<int[]> uncertainCandidates = new java.util.ArrayList<>();
            // TODAS as folhas que podem ser dupla e não separaram na 1ª
            // passada, incluindo as primeiras (antes de o padrão do livro
            // ser conhecido) e as de evidência fraca (folha de rosto
            // girada esparsa/branca, orientação ainda desconhecida). A 2ª
            // passada reavalia todas com o padrão aprendido; candidata
            // fraca só separa com padrão forte + evidência de conteúdo na
            // direção do padrão, então página simples em pé de livro misto
            // continua intacta. candidateAddCW=-1: direção a resolver pelo
            // padrão das giradas confirmadas.
            boolean[] candidatePerPage = new boolean[totalPages];
            int[] candidateAddCW = new int[totalPages];
            boolean[] candidateRotated = new boolean[totalPages];
            boolean[] candidateWeak = new boolean[totalPages];
            // Candidata fraca cuja orientação NÃO foi confirmada em pé
            // (sondagem inconclusiva): diferente de página simples
            // vertical confirmada. Maioria assim sem nenhuma dupla
            // confirmada é DÚVIDA do livro, não "sem dupla" (Resenha).
            boolean[] candidateOrientUnknown = new boolean[totalPages];
            boolean[] candidateCountedUncertain = new boolean[totalPages];
            boolean[] candidateAnalyzedWithContext = new boolean[totalPages];
            String[] candidateReason = new String[totalPages];
            PdfOrientationAndLayoutHelper.SpreadContentResult[] contentPerPage =
                new PdfOrientationAndLayoutHelper.SpreadContentResult[totalPages];
            for (int i = 0; i < totalPages; i++) {
                candidateAddCW[i] = -1;
                candidateReason[i] = "";
            }
            java.util.List<String> sheetNotes = new java.util.ArrayList<>();
            boolean anySidewaysVote = probeVotes[1] + probeVotes[3] > 0;

            for (int i = 0; i < totalPages; i++) {
                if ((i & 7) == 0 && System.currentTimeMillis() > deadlineMs) {
                    throw new IllegalStateException(
                        "Tempo limite excedido ao confirmar as folhas duplas (" + i + "/" + totalPages +
                        " págs.). Nenhum arquivo foi gerado.");
                }
                PDPage srcPage = srcDoc.getPage(i);
                PDRectangle box = PdfOrientationAndLayoutHelper.getEffectiveBox(srcPage);
                int pageRot = PdfOrientationAndLayoutHelper.normalizeRotation(srcPage.getRotation());
                boolean swapped = pageRot == 90 || pageRot == 270;
                float effW = swapped ? box.getHeight() : box.getWidth();
                float effH = swapped ? box.getWidth() : box.getHeight();
                gutterPerPage[i] = 0.50f;
                if (effW <= 1f || effH <= 1f) continue;
                float ratio = effW / effH;

                Integer sampleAdd = sampleOrientation.get(i + 1);
                int addCW = 0;
                boolean normalCandidate = false;
                boolean rotatedCandidate = false;
                PdfOrientationAndLayoutHelper.SpreadContentResult precomputedContent = null;

                if (ratio >= ratioThreshold && ratio <= 1.90f) {
                    if ((i == 0 || i == totalPages - 1) && totalPages > 4) {
                        // Capa/contracapa deitada (contracapa+capa ou capa
                        // simples paisagem legítima): nunca fatiar nem
                        // aparar — foto/texto de capa encosta na borda e o
                        // aparo comia os lados (caso real Monarquia).
                        if (sheetNotes.size() < 200) {
                            sheetNotes.add("Folha " + (i + 1)
                                + ": capa/contracapa mantida inteira, sem corte nem aparo");
                        }
                        continue;
                    }
                    if (sampleAdd != null) {
                        addCW = sampleAdd;
                        normalCandidate = addCW == 0 || addCW == 180;
                        if (!normalCandidate) {
                            // Deitada com texto lateral: página simples
                            // deitada girada; não vira nem corta.
                            singleVerticalCount++;
                            continue;
                        }
                    } else if (invertedDominant) {
                        addCW = 180;
                        normalCandidate = true;
                    } else if (!sidewaysDominant) {
                        addCW = 0;
                        normalCandidate = true;
                    } else {
                        uncertainCount++;
                        uncertainCandidates.add(new int[] { i, dominantSidewaysCW, 1 });
                        candidatePerPage[i] = true;
                        candidateAddCW[i] = dominantSidewaysCW;
                        candidateRotated[i] = true;
                        candidateCountedUncertain[i] = true;
                        candidateReason[i] = "orientação da folha deitada não confirmada";
                        if (firstUncertainReason.isEmpty()) {
                            firstUncertainReason = "orientação da folha deitada não confirmada";
                            firstUncertainSheet = i + 1;
                        }
                        continue;
                    }
                } else if (ratio <= (1f / ratioThreshold) && ratio >= (1f / 1.90f)) {
                    // Folha na vertical: candidata a dupla girada com texto
                    // lateral. Livro misto: sem dominância lateral, sonda a
                    // orientação DESTA folha (digital, depois visual com
                    // teto) — folha girada isolada não fica invisível.
                    if (sampleAdd != null && (sampleAdd == 90 || sampleAdd == 270)) {
                        addCW = sampleAdd;
                        rotatedCandidate = true;
                    } else if (sidewaysDominant) {
                        addCW = dominantSidewaysCW;
                        rotatedCandidate = true;
                    } else if (sampleAdd == null) {
                        PdfOrientationAndLayoutHelper.OrientationResult own = null;
                        try {
                            own = PdfOrientationAndLayoutHelper.detectDigitalPageOrientation(srcDoc, i + 1);
                        } catch (Throwable ignored) {}
                        if ((own == null || !own.confident) && visualOrientChecks < maxVisualOrientChecks) {
                            try {
                                if (renderer == null) {
                                    pfd = ParcelFileDescriptor.open(srcFile, ParcelFileDescriptor.MODE_READ_ONLY);
                                    renderer = openPdfRenderer(pfd);
                                }
                                TextRecognizer rec;
                                synchronized (ocrLock) {
                                    rec = getRecognizerLocked();
                                }
                                own = PdfOrientationAndLayoutHelper.detectScannedPageOrientation(
                                    renderer, i, rec, ocrLock, preferredAddCW, i < 8);
                                visualOrientChecks++;
                            } catch (Throwable ignored) {}
                        }
                        if (own != null && own.confident
                            && (own.addClockwiseDeg == 90 || own.addClockwiseDeg == 270)) {
                            addCW = own.addClockwiseDeg;
                            rotatedCandidate = true;
                            anySidewaysVote = true;
                        } else if ((own == null || !own.confident) && i < 8) {
                            // Orientação desconhecida numa das primeiras
                            // folhas (folha de rosto girada esparsa escaneada
                            // não confirma no digital nem sempre no OCR de
                            // orientação): testa a hipótese girada nos dois
                            // sentidos. Confirmando as metades, separa;
                            // conteúdo esparso dos dois lados com calha
                            // limpa sem confirmar vira dúvida com
                            // folha/motivo (manual), nunca some em silêncio.
                            // Folha em pé CONFIRMADA não passa por aqui.
                            try {
                                if (renderer == null) {
                                    pfd = ParcelFileDescriptor.open(srcFile, ParcelFileDescriptor.MODE_READ_ONLY);
                                    renderer = openPdfRenderer(pfd);
                                }
                                TextRecognizer rec;
                                synchronized (ocrLock) {
                                    rec = getRecognizerLocked();
                                }
                                PdfOrientationAndLayoutHelper.SpreadContentResult best = null;
                                int bestDir = 90;
                                for (int dir : new int[] { 90, 270 }) {
                                    PdfOrientationAndLayoutHelper.SpreadContentResult cand =
                                        PdfOrientationAndLayoutHelper.analyzeSpreadContentAdvanced(
                                            renderer, i, dir, rec, ocrLock, false);
                                    if (best == null
                                        || (cand.confirmed && !best.confirmed)
                                        || (cand.confirmed == best.confirmed
                                            && Math.min(cand.leftInkShare, cand.rightInkShare)
                                                > Math.min(best.leftInkShare, best.rightInkShare))) {
                                        best = cand;
                                        bestDir = dir;
                                    }
                                }
                                boolean sparseBothHalves = best != null
                                    && Math.min(best.leftInkShare, best.rightInkShare) >= 0.12f
                                    && best.centerInkDensity <= 0.0035f
                                    && Math.min(best.leftOcrLetters, best.rightOcrLetters) >= 6;
                                // Folha de rosto girada: uma metade em
                                // branco e título esparso na outra. Não
                                // confirma sozinha, mas NÃO some: vira
                                // dúvida contada e a 2ª passada decide
                                // pelo padrão do livro (caso real: folha 1
                                // da Resenha ficou inteira e girada).
                                boolean blankHalfEvidence = best != null
                                    && best.blankHalfSide >= 0
                                    && best.centerInkDensity <= 0.012f
                                    && Math.max(best.leftOcrLetters, best.rightOcrLetters) >= 4
                                    && Math.min(best.leftOcrLetters, best.rightOcrLetters) <= 3;
                                if (best != null && best.confirmed) {
                                    addCW = bestDir;
                                    rotatedCandidate = true;
                                    anySidewaysVote = true;
                                    precomputedContent = best;
                                } else if (sparseBothHalves || blankHalfEvidence) {
                                    String reason = blankHalfEvidence && !sparseBothHalves
                                        ? "possível folha dupla girada com uma metade em branco (folha de rosto); aguardando o padrão do livro"
                                        : "possível folha dupla girada esparsa; a orientação não foi confirmada com segurança";
                                    uncertainCount++;
                                    uncertainCandidates.add(new int[] { i, bestDir, 1 });
                                    candidatePerPage[i] = true;
                                    candidateAddCW[i] = bestDir;
                                    candidateRotated[i] = true;
                                    candidateCountedUncertain[i] = true;
                                    candidateReason[i] = reason;
                                    contentPerPage[i] = best;
                                    trimPerPage[i][0] = best.trimLeftFraction;
                                    trimPerPage[i][1] = best.trimRightFraction;
                                    trimPerPage[i][2] = best.trimTopFraction;
                                    trimPerPage[i][3] = best.trimBottomFraction;
                                    if (firstUncertainReason.isEmpty()) {
                                        firstUncertainReason = reason;
                                        firstUncertainSheet = i + 1;
                                    }
                                    if (sheetNotes.size() < 200) {
                                        sheetNotes.add("Folha " + (i + 1)
                                            + ": mantida inteira por enquanto (" + reason + ")");
                                    }
                                    continue;
                                } else {
                                    // Sem evidência agora: candidata fraca.
                                    // Se o resto do livro confirmar padrão
                                    // forte de duplas giradas com esta
                                    // geometria, a 2ª passada reavalia esta
                                    // folha na direção do padrão; sem padrão,
                                    // fica intacta e nem vira dúvida.
                                    candidatePerPage[i] = true;
                                    candidateRotated[i] = true;
                                    candidateWeak[i] = true;
                                    candidateOrientUnknown[i] = true;
                                    candidateReason[i] = "sem evidência de dupla na 1ª passada";
                                    continue;
                                }
                            } catch (Throwable ignored) {
                                candidatePerPage[i] = true;
                                candidateRotated[i] = true;
                                candidateWeak[i] = true;
                                candidateOrientUnknown[i] = true;
                                candidateReason[i] = "falha ao sondar a folha na 1ª passada";
                                continue;
                            }
                        } else {
                            // Sondagem da própria folha inconclusiva ou
                            // em pé: se o livro confirmar padrão forte de
                            // duplas giradas com esta geometria, a 2ª
                            // passada reavalia (folha de rosto esparsa
                            // pode "parecer" em pé). Sem padrão forte +
                            // evidência, intacta — mas orientação
                            // desconhecida fica marcada: maioria de
                            // folhas assim sem dupla confirmada vira
                            // dúvida contada, nunca some como simples.
                            candidatePerPage[i] = true;
                            candidateRotated[i] = true;
                            candidateWeak[i] = true;
                            candidateOrientUnknown[i] =
                                own == null || !own.confident;
                            candidateReason[i] = candidateOrientUnknown[i]
                                ? "orientação não confirmada na sondagem da própria folha"
                                : "orientação em pé na sondagem da própria folha";
                            continue;
                        }
                    } else {
                        candidatePerPage[i] = true;
                        candidateRotated[i] = true;
                        candidateWeak[i] = true;
                        candidateReason[i] = "amostrada em pé/invertida";
                        continue; // simples, salvo padrão forte contrário
                    }
                } else {
                    if (sampleAdd != null && (sampleAdd == 90 || sampleAdd == 270) && ratio < 1f) {
                        singleVerticalCount++;
                    }
                    continue;
                }

                // Girar primeiro; confirmar as duas metades depois.
                try {
                    if (renderer == null) {
                        pfd = ParcelFileDescriptor.open(srcFile, ParcelFileDescriptor.MODE_READ_ONLY);
                        renderer = openPdfRenderer(pfd);
                    }
                } catch (Exception e) {
                    uncertainCount++;
                    candidatePerPage[i] = true;
                    candidateAddCW[i] = addCW;
                    candidateRotated[i] = rotatedCandidate;
                    candidateCountedUncertain[i] = true;
                    candidateReason[i] = "não foi possível renderizar a folha para confirmação";
                    if (firstUncertainReason.isEmpty()) {
                        firstUncertainReason = "não foi possível renderizar a folha para confirmação";
                        firstUncertainSheet = i + 1;
                    }
                    continue;
                }
                TextRecognizer spreadRec;
                synchronized (ocrLock) {
                    spreadRec = getRecognizerLocked();
                }
                PdfOrientationAndLayoutHelper.SpreadContentResult content =
                    precomputedContent != null ? precomputedContent
                        : PdfOrientationAndLayoutHelper.analyzeSpreadContentAdvanced(
                            renderer, i, addCW, spreadRec, ocrLock, false);
                if (!content.confirmed && precomputedContent == null) {
                    int altCW = PdfOrientationAndLayoutHelper.normalizeRotation(addCW + 180);
                    PdfOrientationAndLayoutHelper.SpreadContentResult alt =
                        PdfOrientationAndLayoutHelper.analyzeSpreadContentAdvanced(
                            renderer, i, altCW, spreadRec, ocrLock, false);
                    if (alt.confirmed && alt.confidenceScore >= 0.80f
                        && alt.confidenceScore > content.confidenceScore + 0.08f) {
                        content = alt;
                        addCW = altCW;
                    }
                }
                if (!content.confirmed) {
                    // Não derruba o livro: guarda para a 2ª passada com
                    // contexto (metade em branco/esparsa) e segue folha a folha.
                    uncertainCandidates.add(new int[] { i, addCW, rotatedCandidate ? 1 : 0 });
                    candidatePerPage[i] = true;
                    candidateAddCW[i] = addCW;
                    candidateRotated[i] = rotatedCandidate;
                    candidateCountedUncertain[i] = true;
                    candidateReason[i] = content.reason;
                    contentPerPage[i] = content;
                    trimPerPage[i][0] = content.trimLeftFraction;
                    trimPerPage[i][1] = content.trimRightFraction;
                    trimPerPage[i][2] = content.trimTopFraction;
                    trimPerPage[i][3] = content.trimBottomFraction;
                    // Girada com orientação lateral confiante mas sem
                    // confirmação é DÚVIDA (elegível ao manual), não some
                    // como página simples vertical.
                    uncertainCount++;
                    if (firstUncertainReason.isEmpty() && !content.reason.isEmpty()) {
                        firstUncertainReason = content.reason;
                        firstUncertainSheet = i + 1;
                    }
                    if (sheetNotes.size() < 200) {
                        sheetNotes.add("Folha " + (i + 1) + ": mantida inteira (" + content.reason + ")");
                    }
                    continue;
                }

                splitPerPage[i] = true;
                rotatedSpreadPerPage[i] = rotatedCandidate;
                addCWPerPage[i] = PdfOrientationAndLayoutHelper.normalizeRotation(addCW);
                gutterPerPage[i] = content.gutterFraction;
                contentEdgesPerPage[i][0] = content.leftContentRightFraction;
                contentEdgesPerPage[i][1] = content.rightContentLeftFraction;
                trimPerPage[i][0] = content.trimLeftFraction;
                trimPerPage[i][1] = content.trimRightFraction;
                trimPerPage[i][2] = content.trimTopFraction;
                trimPerPage[i][3] = content.trimBottomFraction;
                if (content.blankHalfSide >= 0) blankHalfCount++;
                if (rotatedCandidate) rotatedSpreadCount++;
                else normalSpreadCount++;
                if (sheetNotes.size() < 200) {
                    sheetNotes.add("Folha " + (i + 1) + ": "
                        + (rotatedCandidate ? "girada e separada" : "separada")
                        + (content.blankHalfSide >= 0 ? " (uma metade em branco, preservada)" : ""));
                }
            }

            // 2ª passada RETROATIVA com contexto + PADRÃO DO LIVRO sobre
            // TODAS as candidatas não separadas — incluindo as primeiras
            // folhas, anteriores à confirmação do padrão (caso real: folha
            // 1 girada/esparsa ficou inteira enquanto as demais separaram)
            // e candidatas fracas (orientação em pé/desconhecida na
            // sondagem). Repete enquanto houver progresso, porque cada
            // folha separada fortalece o padrão das seguintes.
            // Salvaguardas: sem nenhuma dupla confirmada nada afrouxa;
            // candidata fraca exige padrão forte (≥3 giradas confirmadas
            // p/ reavaliar, evidência de conteúdo na direção do padrão);
            // padrão forte (≥8 do mesmo tipo ou ≥1/4 do livro) separa
            // folha de mesma geometria salvo evidência contrária forte
            // (texto atravessando o centro). Página simples de livro que
            // não é de duplas nunca entra: sem padrão, sem reavaliação.
            for (int pass = 0; pass < 3; pass++) {
                int confirmedSoFar = normalSpreadCount + rotatedSpreadCount;
                if (confirmedSoFar < 1 || renderer == null) break;
                boolean progressed = false;
                TextRecognizer spreadRec;
                synchronized (ocrLock) {
                    spreadRec = getRecognizerLocked();
                }
                for (int i = 0; i < totalPages; i++) {
                    if (!candidatePerPage[i] || splitPerPage[i]) continue;
                    if (System.currentTimeMillis() > deadlineMs) break;
                    boolean rotatedCandidate = candidateRotated[i];

                    // Padrão aprendido das confirmadas do mesmo tipo.
                    java.util.List<Float> ratios = new java.util.ArrayList<>();
                    java.util.List<Float> gutters = new java.util.ArrayList<>();
                    java.util.List<Float> widths = new java.util.ArrayList<>();
                    java.util.List<Float> heights = new java.util.ArrayList<>();
                    java.util.List<Float>[] trims = new java.util.List[4];
                    for (int e = 0; e < 4; e++) trims[e] = new java.util.ArrayList<>();
                    int[] patternDirVotes = new int[4];
                    for (int j = 0; j < totalPages; j++) {
                        if (!splitPerPage[j]
                            || rotatedSpreadPerPage[j] != rotatedCandidate) continue;
                        ratios.add(effectiveRatio(srcDoc.getPage(j)));
                        gutters.add(gutterPerPage[j]);
                        float[] dims = effectiveDims(srcDoc.getPage(j));
                        widths.add(dims[0]);
                        heights.add(dims[1]);
                        for (int e = 0; e < 4; e++) trims[e].add(trimPerPage[j][e]);
                        patternDirVotes[addCWPerPage[j] / 90]++;
                    }
                    int patternCount = ratios.size();
                    if (patternCount < 1) continue;
                    int patternDir = 0;
                    for (int d = 1; d < 4; d++) {
                        if (patternDirVotes[d] > patternDirVotes[patternDir]) patternDir = d;
                    }
                    int candAddCW = candidateAddCW[i] >= 0
                        ? PdfOrientationAndLayoutHelper.normalizeRotation(candidateAddCW[i])
                        : patternDir * 90;
                    // Candidata fraca só é reavaliada com padrão já forte
                    // do mesmo tipo e na direção dominante do padrão.
                    if (candidateWeak[i]
                        && (patternCount < 3 || candAddCW != patternDir * 90)) {
                        continue;
                    }
                    float candRatio = effectiveRatio(srcDoc.getPage(i));
                    float[] candDims = effectiveDims(srcDoc.getPage(i));
                    float medianRatio = medianFloat(ratios);
                    float medianW = medianFloat(widths);
                    float medianH = medianFloat(heights);
                    float ratioTol = patternCount >= 8 ? 0.07f
                        : (patternCount >= 2 ? 0.045f : 0.015f);
                    float dimTol = patternCount >= 8 ? 0.10f : 0.07f;
                    if (repairAttempt >= 1 && patternCount >= 8) {
                        ratioTol = 0.09f;
                        dimTol = 0.12f;
                    }
                    boolean sameGeometry = medianRatio > 0f && candRatio > 0f
                        && Math.abs(candRatio - medianRatio) / medianRatio <= ratioTol
                        && medianW > 0f && medianH > 0f
                        && Math.abs(candDims[0] - medianW) / medianW <= dimTol
                        && Math.abs(candDims[1] - medianH) / medianH <= dimTol;
                    if (candidateWeak[i] && !sameGeometry) continue;

                    PdfOrientationAndLayoutHelper.SpreadContentResult content =
                        contentPerPage[i];
                    if (content == null || !candidateAnalyzedWithContext[i]
                        || candidateAddCW[i] < 0) {
                        content = PdfOrientationAndLayoutHelper.analyzeSpreadContentAdvanced(
                            renderer, i, candAddCW, spreadRec, ocrLock, true);
                        contentPerPage[i] = content;
                        candidateAnalyzedWithContext[i] = true;
                        candidateAddCW[i] = candAddCW;
                        trimPerPage[i][0] = content.trimLeftFraction;
                        trimPerPage[i][1] = content.trimRightFraction;
                        trimPerPage[i][2] = content.trimTopFraction;
                        trimPerPage[i][3] = content.trimBottomFraction;
                    }

                    boolean byBookPattern = false;
                    boolean byStrongPattern = false;
                    float patternGutter = content.gutterFraction;
                    float[] patternTrim = new float[] {
                        content.trimLeftFraction, content.trimRightFraction,
                        content.trimTopFraction, content.trimBottomFraction };
                    if (!content.confirmed && sameGeometry) {
                        float minShare = Math.min(content.leftInkShare, content.rightInkShare);
                        float maxShare = Math.max(content.leftInkShare, content.rightInkShare);
                        int minOcr = Math.min(content.leftOcrLetters, content.rightOcrLetters);
                        int maxOcr = Math.max(content.leftOcrLetters, content.rightOcrLetters);
                        boolean bothHalves = minShare >= 0.16f;
                        boolean blankHalf = content.blankHalfSide >= 0 && maxShare >= 0.80f;
                        boolean gutterClean = content.centerInkDensity
                            <= (repairRelaxCrossing && patternCount >= 8 ? 0.030f
                                : patternCount >= 8 ? 0.020f
                                : (patternCount >= 2 ? 0.015f : 0.010f));
                        boolean ocrBoth = content.leftOcrLetters >= 8
                            && content.rightOcrLetters >= 8;
                        boolean ocrBlank = minOcr <= 2 && maxOcr >= 24;
                        boolean inkStrong = content.confidenceScore >= 0.62f
                            && content.centerInkDensity <= 0.007f;
                        if (gutterClean
                            && ((bothHalves && (ocrBoth || inkStrong))
                                || (blankHalf && (ocrBlank || inkStrong)))) {
                            byBookPattern = true;
                        }
                        // Padrão FORTE do livro (dezenas de duplas no caso
                        // real): mesma geometria separa salvo evidência
                        // contrária forte — texto atravessando o centro
                        // (calha densa + muitas linhas cruzando). Limiares
                        // isolados de calha/OCR não derrubam mais folhas
                        // de miolo idênticas às já separadas.
                        boolean strongPattern = patternCount >= 8
                            || patternCount * 4 >= totalPages;
                        // Ciclo analisa→refaz (caso Monarquia, folha 17+):
                        // a tentativa anterior deixou dúvidas "o conteúdo
                        // atravessa o centro" no miolo de livro com padrão
                        // forte. Aí a evidência contrária é relaxada por
                        // nível — só nesta folha de mesma geometria, não
                        // fraca, com o motivo de atravessamento; página
                        // simples de livro sem padrão continua intacta e
                        // candidata fraca continua exigindo calha limpa.
                        boolean relaxCrossingHere = repairRelaxCrossing
                            && strongPattern && !candidateWeak[i]
                            && content.reason != null
                            && content.reason.contains("atravessa o centro");
                        float contraryCenter = relaxCrossingHere
                            ? (repairAttempt >= 2 ? 0.085f : 0.065f) : 0.050f;
                        float contraryCrossing = relaxCrossingHere
                            ? (repairAttempt >= 2 ? 0.45f : 0.35f) : 0.25f;
                        float contraryCenterHard = relaxCrossingHere
                            ? (repairAttempt >= 2 ? 0.120f : 0.100f) : 0.080f;
                        float contraryCrossingHard = relaxCrossingHere
                            ? (repairAttempt >= 2 ? 0.65f : 0.55f) : 0.40f;
                        float contraryCenterSoft = relaxCrossingHere
                            ? (repairAttempt >= 2 ? 0.045f : 0.030f) : 0.020f;
                        boolean strongContrary =
                            (content.centerInkDensity > contraryCenter
                                && content.crossingRatio > contraryCrossing)
                            || content.centerInkDensity > contraryCenterHard
                            || (content.crossingRatio > contraryCrossingHard
                                && content.centerInkDensity > contraryCenterSoft);
                        // Evidência de tinta sozinha também vale com
                        // padrão forte: página de capítulo/fonte grande
                        // pode render poucas letras no OCR da metade e
                        // era vetada mesmo com duas metades cheias e
                        // calha limpa (miolo que resistia).
                        boolean strongEvidence =
                            (minShare >= 0.14f && minOcr >= 8)
                            || (minShare >= 0.18f
                                && content.centerInkDensity <= 0.020f
                                && content.crossingRatio <= 0.25f)
                            || (minShare >= 0.20f && minOcr >= 4
                                && content.centerInkDensity <= 0.030f)
                            || (content.blankHalfSide >= 0 && maxShare >= 0.75f
                                && maxOcr >= 4 && minOcr <= 3
                                && content.centerInkDensity <= 0.012f)
                            || (minShare >= 0.10f && minOcr >= 6
                                && content.centerInkDensity <= 0.008f)
                            // Refaz guiado: duas metades com conteúdo e
                            // OCR dos dois lados, mesmo com sombra de
                            // lombada atravessando parte do centro.
                            || (relaxCrossingHere && repairAttempt >= 2
                                && minShare >= 0.12f && minOcr >= 6
                                && content.centerInkDensity <= 0.045f
                                && content.crossingRatio <= 0.45f);
                        if (candidateWeak[i]) {
                            // Fraca (parecia simples/em pé): exige calha
                            // limpa de verdade, sem atravessamento.
                            strongEvidence = strongEvidence
                                && content.centerInkDensity <= 0.012f
                                && content.crossingRatio <= 0.20f;
                        }
                        if (!byBookPattern && strongPattern && !strongContrary
                            && strongEvidence) {
                            byStrongPattern = true;
                        }
                        if (byBookPattern || byStrongPattern) {
                            float medianGutter = medianFloat(gutters);
                            patternGutter = Math.abs(content.gutterFraction - medianGutter) <= 0.05f
                                ? content.gutterFraction : medianGutter;
                            for (int e = 0; e < 4; e++) {
                                // Mediana ajuda a tirar faixa que escapou,
                                // mas limitada: folha deslocada com texto
                                // perto da borda não pode ser comida.
                                patternTrim[e] = Math.max(patternTrim[e],
                                    Math.min(medianFloat(trims[e]),
                                        patternTrim[e]
                                            + (repairTrimMore ? 0.055f : 0.03f)));
                            }
                        }
                    }
                    if (!content.confirmed && !byBookPattern && !byStrongPattern) {
                        if (pass == 2 && candidateCountedUncertain[i]
                            && sheetNotes.size() < 200) {
                            sheetNotes.add("Folha " + (i + 1)
                                + ": mantida inteira mesmo com padrão de duplas no livro ("
                                + content.reason
                                + "; calha=" + Math.round(content.centerInkDensity * 1000f) / 1000f
                                + ", atravessamento=" + Math.round(content.crossingRatio * 100f) + "%"
                                + ", OCR=" + content.leftOcrLetters + "/"
                                + content.rightOcrLetters + " letras)");
                        }
                        continue;
                    }
                    splitPerPage[i] = true;
                    rotatedSpreadPerPage[i] = rotatedCandidate;
                    addCWPerPage[i] = candAddCW;
                    gutterPerPage[i] = patternGutter;
                    contentEdgesPerPage[i][0] = content.leftContentRightFraction;
                    contentEdgesPerPage[i][1] = content.rightContentLeftFraction;
                    trimPerPage[i][0] = patternTrim[0];
                    trimPerPage[i][1] = patternTrim[1];
                    trimPerPage[i][2] = patternTrim[2];
                    trimPerPage[i][3] = patternTrim[3];
                    if (content.blankHalfSide >= 0) blankHalfCount++;
                    if (rotatedCandidate) rotatedSpreadCount++;
                    else normalSpreadCount++;
                    if (candidateCountedUncertain[i] && uncertainCount > 0) uncertainCount--;
                    candidateCountedUncertain[i] = false;
                    progressed = true;
                    if (sheetNotes.size() < 200) {
                        sheetNotes.add("Folha " + (i + 1) + ": "
                            + (rotatedCandidate ? "girada e separada" : "separada")
                            + (byStrongPattern
                                ? " pelo padrão forte do livro (mesma geometria das folhas já confirmadas, sem texto atravessando o centro)"
                                : byBookPattern
                                    ? " pelo padrão do livro (mesma geometria/calha das folhas já confirmadas)"
                                    : " na 2ª passada retroativa com contexto do livro")
                            + (content.blankHalfSide >= 0 ? " (uma metade em branco, preservada)" : ""));
                    }
                }
                if (!progressed) break;
            }

            // Relatório por folha das duplas restantes, com motivo/métricas.
            // A primeira dúvida é recalculada: a da 1ª passada pode ter
            // sido separada na 2ª passada retroativa.
            firstUncertainSheet = 0;
            firstUncertainReason = "";
            for (int i = 0; i < totalPages; i++) {
                if (candidateCountedUncertain[i] && !splitPerPage[i]
                    && firstUncertainSheet == 0) {
                    firstUncertainSheet = i + 1;
                    firstUncertainReason = contentPerPage[i] != null
                        && !contentPerPage[i].reason.isEmpty()
                        ? contentPerPage[i].reason : candidateReason[i];
                }
            }
            for (int i = 0; i < totalPages; i++) {
                if (!candidateCountedUncertain[i] || splitPerPage[i]) continue;
                if (sheetNotes.size() >= 200) break;
                PdfOrientationAndLayoutHelper.SpreadContentResult c = contentPerPage[i];
                sheetNotes.add("Folha " + (i + 1) + ": dupla restante mantida inteira ("
                    + (c != null && !c.reason.isEmpty() ? c.reason : candidateReason[i])
                    + (c != null
                        ? "; calha=" + Math.round(c.centerInkDensity * 1000f) / 1000f
                            + ", atravessamento=" + Math.round(c.crossingRatio * 100f) + "%"
                            + ", OCR=" + c.leftOcrLetters + "/" + c.rightOcrLetters + " letras"
                        : "")
                    + ")");
            }
            // Gate anti-regressão (Resenha): nenhuma dupla girada
            // confirmada, mas a MAIORIA das folhas tem geometria de
            // dupla girada com orientação desconhecida (sondagem
            // inconclusiva folha a folha). Isso não é "livro sem
            // dupla": é dúvida contada com folha/motivo, para a
            // correção nunca entregar OCR sobre a folha inteira como
            // completa nem substituir versão separada anterior.
            // Página simples vertical CONFIRMADA em pé não entra
            // (candidateOrientUnknown=false) e livro comum escaneado
            // em pé continua sem dúvida.
            if (rotatedSpreadCount == 0 && totalPages >= 4) {
                int unknownWeak = 0;
                int firstUnknown = 0;
                for (int i = 0; i < totalPages; i++) {
                    if (candidatePerPage[i] && candidateWeak[i]
                        && candidateRotated[i] && candidateOrientUnknown[i]
                        && !splitPerPage[i]) {
                        unknownWeak++;
                        if (firstUnknown == 0) firstUnknown = i + 1;
                    }
                }
                if (unknownWeak >= Math.max(4, (totalPages + 1) / 2)) {
                    for (int i = 0; i < totalPages; i++) {
                        if (candidatePerPage[i] && candidateWeak[i]
                            && candidateRotated[i]
                            && candidateOrientUnknown[i]
                            && !splitPerPage[i]
                            && !candidateCountedUncertain[i]) {
                            candidateCountedUncertain[i] = true;
                            uncertainCount++;
                        }
                    }
                    if (firstUncertainSheet == 0) {
                        firstUncertainSheet = firstUnknown;
                        firstUncertainReason = "maioria das folhas com "
                            + "geometria de dupla girada e orientação não "
                            + "confirmada; sem separar, o OCR não roda "
                            + "como se fosse página simples";
                    }
                    if (sheetNotes.size() < 200) {
                        sheetNotes.add("Livro: " + unknownWeak
                            + " folha(s) com geometria de dupla girada e "
                            + "orientação não confirmada; dúvida contada "
                            + "para não gerar versão só-OCR sem separar");
                    }
                }
            }
            int remainingSpreadSheets = uncertainCount;
            int spreadSourceCount = normalSpreadCount + rotatedSpreadCount;
            if (renderer != null) {
                try { renderer.close(); } catch (Exception ignored) {}
                renderer = null;
            }
            if (pfd != null) {
                try { pfd.close(); } catch (Exception ignored) {}
                pfd = null;
            }

            if (spreadSourceCount == 0) {
                String msg = uncertainCount > 0
                    ? ("Nenhuma folha dupla foi confirmada com segurança. " + uncertainCount +
                        " folha(s) duvidosa(s) ficaram inteiras" +
                        (firstUncertainReason.isEmpty() ? ""
                            : " (primeira dúvida na folha " + firstUncertainSheet + ": "
                                + firstUncertainReason + ")") +
                        ". Ele fica elegível à correção local avançada/ferramenta manual; nenhum arquivo foi gerado.")
                    : "Nenhuma folha dupla confirmada neste PDF. Página simples com texto na vertical não é virada nem cortada; nenhum arquivo foi gerado.";
                saveSeparatorAudit(
                    srcFile, totalPages, normalSpreadCount, rotatedSpreadCount,
                    singleVerticalCount, uncertainCount, msg);
                JSObject noOp = new JSObject();
                noOp.put("ok", true);
                noOp.put("created", false);
                noOp.put("originalPath", srcFile.getAbsolutePath());
                noOp.put("originalPages", totalPages);
                noOp.put("outputPages", totalPages);
                noOp.put("rotatedPages", 0);
                noOp.put("splitSourcePages", 0);
                noOp.put("normalSpreadPages", 0);
                noOp.put("rotatedSpreadPages", 0);
                noOp.put("uncertainSpreadPages", uncertainCount);
                noOp.put("singleVerticalPages", singleVerticalCount);
                noOp.put("blankHalfPages", blankHalfCount);
                noOp.put("sheetReport", groupedReportArray(sheetNotes));
                noOp.put("sheetReportDetail", detailReportArray(sheetNotes));
                noOp.put("firstUncertainSheet", firstUncertainSheet);
                noOp.put("firstUncertainReason", firstUncertainReason);
                noOp.put("remainingSpreadSheets", remainingSpreadSheets);
                noOp.put("remainingLandscapePages", -1);
                noOp.put("textLayerPages", -1);
                noOp.put("pagesWithoutText", -1);
                noOp.put("complete", remainingSpreadSheets == 0);
                JSONArray noOpReasons = new JSONArray();
                if (remainingSpreadSheets > 0) {
                    noOpReasons.put(remainingSpreadSheets
                        + " folha(s) dupla(s) restante(s) sem confirmação segura");
                }
                noOp.put("incompleteReasons", noOpReasons);
                noOp.put("message", msg);
                return noOp;
            }

            File outDir = resolveSafeOutputDir(customOutputDir);
            String suffix = rotatedSpreadCount > 0
                ? " (Corrigido e Separado)"
                : " (Páginas Separadas)";
            outFile = buildUniqueOutputFile(outDir, srcFile.getName(), suffix);
            tempFile = new File(outDir, ".tmp-separador-" + System.currentTimeMillis() + "-" + outFile.getName());

            // Geometria coerente do livro: calha/aparo de cada grupo
            // (tipo+giro) são puxados para a mediana do grupo quando o
            // desvio é ruído de detecção — sem isso as metades saíam com
            // largura variando dezenas de pontos folha a folha.
            canonicalizeSplitGeometry(splitPerPage, rotatedSpreadPerPage,
                addCWPerPage, gutterPerPage, trimPerPage,
                repairTrimMore ? 0.055f : 0.03f);

            outDoc = new PDDocument(MemoryUsageSetting.setupTempFileOnly());
            int keptSinglePages = 0;
            for (int i = 0; i < totalPages; i++) {
                PDPage srcPage = srcDoc.getPage(i);
                if (!splitPerPage[i]) {
                    if (candidateCountedUncertain[i] && !candidateRotated[i]
                        && contentPerPage[i] != null) {
                        // Dupla restante deitada mantida inteira: apara a
                        // faixa de scanner das bordas (sem separar) e
                        // normaliza a caixa. Página simples/duvidosa
                        // girada continua cópia integral, sem virar/cortar.
                        int finalRot = PdfOrientationAndLayoutHelper.normalizeRotation(
                            srcPage.getRotation() + Math.max(0, candidateAddCW[i]));
                        PDRectangle box = PdfOrientationAndLayoutHelper.getEffectiveBox(srcPage);
                        PDRectangle keptRect = PdfOrientationAndLayoutHelper.computeVisualRect(
                            box, finalRot,
                            trimPerPage[i][0], trimPerPage[i][2],
                            1f - trimPerPage[i][1], 1f - trimPerPage[i][3]);
                        importNormalizedPage(outDoc, srcPage, keptRect, finalRot);
                    } else {
                        outDoc.importPage(srcPage);
                    }
                    keptSinglePages++;
                    continue;
                }
                int finalRot = PdfOrientationAndLayoutHelper.normalizeRotation(
                    srcPage.getRotation() + addCWPerPage[i]);
                PDRectangle box = PdfOrientationAndLayoutHelper.getEffectiveBox(srcPage);
                PDRectangle[] halves = PdfOrientationAndLayoutHelper.computeVisualLeftRightRectsSafe(
                    box, finalRot, gutterPerPage[i], overlap,
                    trimPerPage[i][0], trimPerPage[i][1], trimPerPage[i][2], trimPerPage[i][3],
                    contentEdgesPerPage[i][0], contentEdgesPerPage[i][1]);
                PDRectangle firstRect = rightToLeft ? halves[1] : halves[0];
                PDRectangle secondRect = rightToLeft ? halves[0] : halves[1];

                // Metade gerada = página retrato limpa: rotação 0, caixa
                // desde (0,0), conteúdo em pé via matriz vetorial (sem
                // rasterizar; imagem/texto originais preservados).
                importNormalizedPage(outDoc, srcPage, firstRect, finalRot);
                importNormalizedPage(outDoc, srcPage, secondRect, finalRot);
            }
            outDoc.save(tempFile);
            int expectedOutputPages = totalPages + spreadSourceCount;
            GeneratedPdfStats splitStats = validateSeparatedPdf(
                tempFile, expectedOutputPages, splitPerPage, addCWPerPage);
            if (!tempFile.renameTo(outFile)) {
                throw new IllegalStateException(
                    "O PDF separado foi validado, mas não foi possível movê-lo para o nome final na pasta de destino. Nenhum arquivo quebrado foi entregue.");
            }
            tempFile = null;
            int outputPages = expectedOutputPages;

            String msg = "PDF separado salvo em: " + outFile.getName() + " (" + outputPages +
                " págs. • " + normalSpreadCount + " dupla(s) deitada(s) • " +
                rotatedSpreadCount + " dupla(s) girada(s), giradas antes de separar" +
                (blankHalfCount > 0
                    ? " • " + blankHalfCount + " com uma metade em branco, preservada como página em branco"
                    : "") +
                (uncertainCount > 0
                    ? " • " + uncertainCount + " folha(s) duvidosa(s) mantida(s) inteira(s) para correção local/manual"
                        + (firstUncertainSheet > 0
                            ? " (primeira dúvida na folha " + firstUncertainSheet + ": "
                                + firstUncertainReason + ")"
                            : "")
                    : "") +
                (singleVerticalCount > 0
                    ? " • " + singleVerticalCount + " página(s) simples vertical(is) sem virar/cortar"
                    : "") +
                (splitStats.textLayerPages == 0
                    ? " • sem camada de texto: etapa 3 (OCR local) ainda pendente"
                    : " • " + splitStats.textLayerPages + " pág. com camada de texto") + ").";
            boolean splitComplete = remainingSpreadSheets == 0
                && splitStats.remainingLandscapePages == 0
                && splitStats.textLayerPages > 0
                && splitStats.incoherentGeometryPages == 0;
            JSONArray splitReasons = new JSONArray();
            if (remainingSpreadSheets > 0) {
                splitReasons.put(remainingSpreadSheets
                    + " folha(s) dupla(s) restante(s) mantida(s) inteira(s)");
            }
            if (splitStats.textLayerPages == 0) {
                splitReasons.put("sem camada de texto: etapa 3 (OCR local) pendente");
            }
            if (splitStats.incoherentGeometryPages > 0) {
                splitReasons.put(splitStats.incoherentGeometryPages
                    + " pág. gerada(s) fora da faixa de geometria do livro");
            }
            // Confirmadas já foram separadas; resta só a dúvida, se houver.
            saveSeparatorAudit(
                srcFile, totalPages, 0, 0,
                singleVerticalCount, uncertainCount, msg);

            JSObject out = new JSObject();
            out.put("ok", true);
            out.put("created", true);
            out.put("originalPath", srcFile.getAbsolutePath());
            out.put("outputPath", outFile.getAbsolutePath());
            out.put("fileName", outFile.getName());
            out.put("sizeBytes", outFile.length());
            out.put("originalPages", totalPages);
            out.put("outputPages", outputPages);
            out.put("rotatedPages", rotatedSpreadCount);
            out.put("splitSourcePages", spreadSourceCount);
            out.put("normalSpreadPages", normalSpreadCount);
            out.put("rotatedSpreadPages", rotatedSpreadCount);
            out.put("uncertainSpreadPages", uncertainCount);
            out.put("singleVerticalPages", singleVerticalCount);
            out.put("blankHalfPages", blankHalfCount);
            out.put("sheetReport", groupedReportArray(sheetNotes));
            out.put("sheetReportDetail", detailReportArray(sheetNotes));
            out.put("firstUncertainSheet", firstUncertainSheet);
            out.put("firstUncertainReason", firstUncertainReason);
            out.put("keptSinglePages", keptSinglePages);
            out.put("rightToLeft", rightToLeft);
            out.put("pages", outputPages);
            // Contagem do PDF GERADO real (paisagens únicas fora capa),
            // sem somar dúvida esperada + derivado + reverificado. A
            // dúvida da fonte segue em uncertainSpreadPages.
            out.put("remainingSpreadSheets", splitStats.remainingLandscapePages);
            out.put("remainingLandscapePages", splitStats.remainingLandscapePages);
            out.put("textLayerPages", splitStats.textLayerPages);
            out.put("pagesWithoutText", splitStats.pagesWithoutText);
            out.put("nonZeroRotationPages", splitStats.nonZeroRotationPages);
            out.put("incoherentGeometryPages", splitStats.incoherentGeometryPages);
            out.put("complete", splitComplete);
            out.put("incompleteReasons", splitReasons);
            out.put("validated", true);
            out.put("message", msg);
            return out;
        } catch (Throwable t) {
            if (tempFile != null && tempFile.exists()) {
                try { tempFile.delete(); } catch (Exception ignored) {}
            }
            if (outFile != null && outFile.exists() && tempFile == null
                && t instanceof IllegalStateException
                && t.getMessage() != null
                && t.getMessage().startsWith("Validação do PDF separado falhou")) {
                try { outFile.delete(); } catch (Exception ignored) {}
            }
            if (t instanceof OutOfMemoryError) {
                closeQuietly(outDoc);
                outDoc = null;
                closeQuietly(srcDoc);
                srcDoc = null;
                if (renderer != null) { try { renderer.close(); } catch (Exception ignored) {} renderer = null; }
                if (pfd != null) { try { pfd.close(); } catch (Exception ignored) {} pfd = null; }
                System.gc();
                throw new IllegalStateException("PDF muito grande/complexo (memória insuficiente para separar com segurança). Nenhum arquivo foi gerado.");
            }
            throw new IllegalStateException(userFacingMessage(t,
                "Não foi possível separar as páginas duplas deste PDF com segurança. Nenhum arquivo quebrado foi entregue e o original não foi alterado."));
        } finally {
            if (renderer != null) try { renderer.close(); } catch (Exception ignored) {}
            if (pfd != null) try { pfd.close(); } catch (Exception ignored) {}
            closeQuietly(outDoc);
            closeQuietly(srcDoc);
            restorePriority(prevPrio);
        }
    }

    private void saveSeparatorAudit(
        File srcFile,
        int totalPages,
        int normalSpreadCount,
        int rotatedSpreadCount,
        int singleVerticalCount,
        int uncertainCount,
        String note
    ) {
        try {
            String absPath = srcFile.getAbsolutePath();
            long mtime = srcFile.lastModified();
            JSObject prev = cacheDb.getAuditStatus(absPath, mtime);
            JSObject stats = cacheDb.getBookCacheStats(absPath, mtime);
            String status = prev != null ? prev.optString("ocrStatus", "needs_local") : "needs_local";
            int spreadCount = normalSpreadCount + rotatedSpreadCount;
            cacheDb.saveAuditStatus(
                absPath, srcFile.length(), mtime, totalPages,
                status,
                Math.max(stats.optInt("digitalPages", 0), prev != null ? prev.optInt("digitalPages", 0) : 0),
                Math.max(stats.optInt("ocrPages", 0), prev != null ? prev.optInt("ocrPages", 0) : 0),
                Math.max(stats.optInt("failedPages", 0), prev != null ? prev.optInt("failedPages", 0) : 0),
                prev != null ? prev.optInt("sampleChecked", 0) : 0,
                spreadCount > 0, spreadCount,
                rotatedSpreadCount > 0, rotatedSpreadCount,
                true, note,
                PdfTextCacheDb.CURRENT_LAYOUT_AUDIT_VERSION,
                normalSpreadCount, rotatedSpreadCount,
                singleVerticalCount, uncertainCount
            );
        } catch (Throwable ignored) {
        }
    }

    /** Estatísticas da validação do PDF gerado (reaberto do temporário). */
    private static class GeneratedPdfStats {
        int pages = 0;
        int textLayerPages = 0;
        int pagesWithoutText = 0;
        int remainingLandscapePages = 0;
        int nonZeroRotationPages = 0;
        int incoherentGeometryPages = 0;
    }

    /**
     * Puxa calha/aparo de cada grupo (tipo+giro, ≥3 folhas) para a mediana
     * do grupo quando o desvio é ruído de detecção. Desvio grande de
     * verdade (folha deslocada na digitalização) é preservado. Sem isso,
     * metades do mesmo livro saíam com largura variando dezenas de pontos
     * (ex.: 377-417 e 348-420 nos casos reais).
     */
    private static void canonicalizeSplitGeometry(
        boolean[] splitPerPage,
        boolean[] rotatedSpreadPerPage,
        int[] addCWPerPage,
        float[] gutterPerPage,
        float[][] trimPerPage,
        float trimInheritCap
    ) {
        java.util.Map<String, java.util.List<Integer>> groups =
            new java.util.HashMap<>();
        for (int i = 0; i < splitPerPage.length; i++) {
            if (!splitPerPage[i]) continue;
            String key = (rotatedSpreadPerPage[i] ? "rot" : "nor")
                + ":" + addCWPerPage[i];
            java.util.List<Integer> group = groups.get(key);
            if (group == null) {
                group = new java.util.ArrayList<>();
                groups.put(key, group);
            }
            group.add(i);
        }
        for (java.util.List<Integer> group : groups.values()) {
            if (group.size() < 3) continue;
            java.util.List<Float> gutters = new java.util.ArrayList<>();
            java.util.List<Float>[] trims = new java.util.List[4];
            for (int e = 0; e < 4; e++) trims[e] = new java.util.ArrayList<>();
            for (int i : group) {
                gutters.add(gutterPerPage[i]);
                for (int e = 0; e < 4; e++) trims[e].add(trimPerPage[i][e]);
            }
            float medianGutter = medianFloat(gutters);
            float gutterSnap = group.size() >= 5 ? 0.085f : 0.04f;
            float[] medianTrim = new float[4];
            for (int e = 0; e < 4; e++) medianTrim[e] = medianFloat(trims[e]);
            for (int i : group) {
                if (Math.abs(gutterPerPage[i] - medianGutter) <= gutterSnap) {
                    gutterPerPage[i] = medianGutter;
                }
                for (int e = 0; e < 4; e++) {
                    // Aparo: mediana manda dentro de 10% da folha — folha
                    // em que a faixa cinza escapou da detecção herda o
                    // aparo do livro em vez de manter a faixa.
                    if (Math.abs(trimPerPage[i][e] - medianTrim[e]) <= 0.10f) {
                        trimPerPage[i][e] = medianTrim[e] > trimPerPage[i][e]
                            ? Math.min(medianTrim[e],
                                trimPerPage[i][e] + trimInheritCap)
                            : medianTrim[e];
                    }
                }
            }
        }
    }

    /**
     * Importa {@code rect} (coordenadas do PDF de origem) como página nova
     * limpa: rotação 0, MediaBox/CropBox desde (0,0) com as dimensões já
     * giradas para leitura, conteúdo em pé por matriz de transformação
     * vetorial prependida ao fluxo original (sem rasterizar, sem refluir:
     * imagem, vetores e texto digital originais intactos). Anotações da
     * folha original não são copiadas para a metade: as coordenadas delas
     * pertencem à folha inteira e apareceriam deslocadas.
     */
    private static PDPage importNormalizedPage(
        PDDocument outDoc,
        PDPage srcPage,
        PDRectangle rect,
        int finalRot
    ) throws Exception {
        PDPage page = outDoc.importPage(srcPage);
        int rot = PdfOrientationAndLayoutHelper.normalizeRotation(finalRot);
        float llx = rect.getLowerLeftX();
        float lly = rect.getLowerLeftY();
        float w = Math.max(1f, rect.getWidth());
        float h = Math.max(1f, rect.getHeight());
        boolean swapped = rot == 90 || rot == 270;
        float outW = swapped ? h : w;
        float outH = swapped ? w : h;
        float a, b, c, d, e, f;
        if (rot == 90) {
            // X = y-lly ; Y = (llx+w)-x
            a = 0f; b = -1f; c = 1f; d = 0f; e = -lly; f = llx + w;
        } else if (rot == 180) {
            a = -1f; b = 0f; c = 0f; d = -1f; e = llx + w; f = lly + h;
        } else if (rot == 270) {
            // X = (lly+h)-y ; Y = x-llx
            a = 0f; b = 1f; c = -1f; d = 0f; e = lly + h; f = -llx;
        } else {
            a = 1f; b = 0f; c = 0f; d = 1f; e = -llx; f = -lly;
        }
        String pre = String.format(Locale.US,
            "q %.4f %.4f %.4f %.4f %.4f %.4f cm\n", a, b, c, d, e, f);
        prependAppendContentStreams(outDoc, page, pre, "\nQ\n");
        PDRectangle clean = new PDRectangle(0f, 0f, outW, outH);
        page.setRotation(0);
        page.setMediaBox(clean);
        page.setCropBox(clean);
        PdfOrientationAndLayoutHelper.clearAuxiliaryPageBoxes(page);
        if (page.getCOSObject() != null) {
            page.getCOSObject().removeItem(COSName.ANNOTS);
        }
        return page;
    }

    /** Insere fluxo antes e depois do conteúdo existente da página. */
    private static void prependAppendContentStreams(
        PDDocument doc,
        PDPage page,
        String pre,
        String post
    ) throws Exception {
        PDStream preStream = new PDStream(doc);
        OutputStream preOut = preStream.createOutputStream();
        try {
            preOut.write(pre.getBytes("ISO-8859-1"));
        } finally {
            preOut.close();
        }
        PDStream postStream = new PDStream(doc);
        OutputStream postOut = postStream.createOutputStream();
        try {
            postOut.write(post.getBytes("ISO-8859-1"));
        } finally {
            postOut.close();
        }
        COSArray contents = new COSArray();
        contents.add(preStream.getCOSObject());
        COSBase existing = page.getCOSObject().getDictionaryObject(COSName.CONTENTS);
        if (existing instanceof COSArray) {
            COSArray arr = (COSArray) existing;
            for (int i = 0; i < arr.size(); i++) contents.add(arr.get(i));
        } else if (existing != null) {
            contents.add(existing);
        }
        contents.add(postStream.getCOSObject());
        page.getCOSObject().setItem(COSName.CONTENTS, contents);
    }

    /**
     * Reabre o temporário e confere contagem, tamanho, geometria das
     * metades (retrato limpo rot0, caixa desde 0,0, largura coerente com a
     * mediana do livro), páginas paisagem restantes e camada de texto.
     * Incoerência estrutural das metades (nossa construção) reprova e nada
     * é entregue; desvio de largura e paisagem restante são contados e
     * reportados para o resultado nunca ser "completo" em silêncio.
     */
    private static GeneratedPdfStats validateSeparatedPdf(
        File tempFile,
        int expectedOutputPages,
        boolean[] splitPerPage,
        int[] addCWPerPage
    ) throws Exception {
        if (tempFile == null || !tempFile.exists() || tempFile.length() < 1024L) {
            throw new IllegalStateException("Validação do PDF separado falhou: arquivo temporário vazio ou pequeno demais. Nenhum arquivo foi gerado.");
        }
        GeneratedPdfStats stats = new GeneratedPdfStats();
        PDDocument check = null;
        try {
            check = PDDocument.load(tempFile, MemoryUsageSetting.setupTempFileOnly());
            int pages = check.getNumberOfPages();
            if (pages != expectedOutputPages) {
                throw new IllegalStateException(
                    "Validação do PDF separado falhou: esperadas " + expectedOutputPages +
                    " páginas, encontradas " + pages + ". Nenhum arquivo foi gerado.");
            }
            stats.pages = pages;
            java.util.List<Float> halfWidths = new java.util.ArrayList<>();
            int outIdx = 0;
            for (int i = 0; i < splitPerPage.length; i++) {
                int copies = splitPerPage[i] ? 2 : 1;
                for (int copy = 0; copy < copies; copy++) {
                    PDPage pg = check.getPage(outIdx++);
                    PDRectangle box = PdfOrientationAndLayoutHelper.getEffectiveBox(pg);
                    int rot = PdfOrientationAndLayoutHelper.normalizeRotation(pg.getRotation());
                    boolean swapped = rot == 90 || rot == 270;
                    float effW = swapped ? box.getHeight() : box.getWidth();
                    float effH = swapped ? box.getWidth() : box.getHeight();
                    if (effW < 80f || effH < 80f) {
                        throw new IllegalStateException(
                            "Validação do PDF separado falhou: página de saída pequena demais. Nenhum arquivo foi gerado.");
                    }
                    if (rot != 0) stats.nonZeroRotationPages++;
                    boolean coverOut = (outIdx - 1 == 0
                        || outIdx - 1 == expectedOutputPages - 1)
                        && expectedOutputPages > 4;
                    if (effW > effH * 1.16f && !coverOut) {
                        stats.remainingLandscapePages++;
                    }
                    if (splitPerPage[i]) {
                        float halfRatio = effW / effH;
                        if (halfRatio < 0.30f || halfRatio > 1.08f) {
                            throw new IllegalStateException(
                                "Validação do PDF separado falhou: metade separada com proporção incoerente (" +
                                halfRatio + "). Nenhum arquivo foi gerado.");
                        }
                        if (rot != 0
                            || Math.abs(box.getLowerLeftX()) > 1f
                            || Math.abs(box.getLowerLeftY()) > 1f) {
                            throw new IllegalStateException(
                                "Validação do PDF separado falhou: metade separada sem geometria limpa (rotação "
                                + rot + ", origem " + box.getLowerLeftX() + ","
                                + box.getLowerLeftY() + "). Nenhum arquivo foi gerado.");
                        }
                        halfWidths.add(effW);
                    }
                }
            }
            float medianHalfW = medianFloat(halfWidths);
            if (medianHalfW > 0f) {
                for (float halfW : halfWidths) {
                    if (Math.abs(halfW - medianHalfW) > Math.max(25f, medianHalfW * 0.12f)) {
                        stats.incoherentGeometryPages++;
                    }
                }
            }
            countTextLayerPages(check, stats);
            return stats;
        } finally {
            closeQuietly(check);
        }
    }

    /**
     * Conta caracteres não-espaço por página numa ÚNICA passada do
     * PDFTextStripper. O jeito anterior (setStartPage/setEndPage +
     * getText por página) reprocessava o documento página a página —
     * em livro de 159 págs. eram 159 passadas sobre o PDFBox aberto,
     * somando CPU/memória ao render de análise. writeString recebe o
     * texto já agrupado; startPage(PDPage) marca a página corrente.
     */
    private static class PageTextCharCounter extends PDFTextStripper {
        final int[] charsPerPage;
        private int currentPage = -1;

        PageTextCharCounter(int totalPages) throws IOException {
            super();
            setSortByPosition(true);
            this.charsPerPage = new int[Math.max(0, totalPages)];
        }

        @Override
        protected void startPage(PDPage page) throws IOException {
            currentPage++;
            super.startPage(page);
        }

        @Override
        protected void writeString(String text, List<TextPosition> textPositions)
            throws IOException {
            if (text != null && currentPage >= 0
                && currentPage < charsPerPage.length) {
                charsPerPage[currentPage] += countNonSpace(text);
            }
            // Sem super.writeString: não acumula o livro inteiro em memória.
        }
    }

    /** Caracteres de texto por página, 1 passada; falha = zeros. */
    private static int[] countTextCharsPerPage(PDDocument doc) {
        int total = doc.getNumberOfPages();
        int[] zeros = new int[Math.max(0, total)];
        try {
            PageTextCharCounter counter = new PageTextCharCounter(total);
            counter.getText(doc);
            return counter.charsPerPage;
        } catch (Throwable ignored) {
            return zeros;
        }
    }

    /** Conta páginas com texto extraível (≥4 caracteres não-espaço). */
    private static void countTextLayerPages(PDDocument doc, GeneratedPdfStats stats) {
        int[] chars = countTextCharsPerPage(doc);
        for (int i = 0; i < chars.length; i++) {
            if (chars[i] >= 4) stats.textLayerPages++;
            // Capa/contracapa sem texto não é pendência (revisor).
            else if (!((i == 0 || i == chars.length - 1)
                    && chars.length > 4)) {
                stats.pagesWithoutText++;
            }
        }
    }

    /**
     * Avaliação LEVE de um PDF gerado (só geometria + camada de texto,
     * sem renderizar página nenhuma): é a régua do "nunca substituir
     * versão melhor por pior" no plugin, comparando a nova versão com
     * a(s) anterior(es) do mesmo original sem somar pico de memória.
     * Paisagem exclui capa/contracapa (1ª/última folha de livro com
     * mais de 4 págs.), igual ao revisor.
     */
    public JSObject assessGeneratedPdfLight(String rawPath) throws Exception {
        ensurePdfBoxReady();
        File file = requirePdfFile(rawPath);
        PDDocument doc = null;
        try {
            doc = PDDocument.load(file, MemoryUsageSetting.setupTempFileOnly());
            int total = doc.getNumberOfPages();
            if (total <= 0) {
                throw new IllegalStateException("PDF sem páginas legíveis para avaliar.");
            }
            float[] effW = new float[total];
            float[] effH = new float[total];
            int[] rots = new int[total];
            java.util.List<Float> portraitWidths = new java.util.ArrayList<>();
            for (int i = 0; i < total; i++) {
                PDPage pg = doc.getPage(i);
                PDRectangle box = PdfOrientationAndLayoutHelper.getEffectiveBox(pg);
                int rot = PdfOrientationAndLayoutHelper.normalizeRotation(pg.getRotation());
                boolean swapped = rot == 90 || rot == 270;
                effW[i] = swapped ? box.getHeight() : box.getWidth();
                effH[i] = swapped ? box.getWidth() : box.getHeight();
                rots[i] = rot;
                if (effW[i] <= effH[i] * 1.16f) portraitWidths.add(effW[i]);
            }
            float medianW = medianFloat(portraitWidths);
            int[] textChars = countTextCharsPerPage(doc);
            int landscape = 0;
            int slice = 0;
            int incoherent = 0;
            int rotated = 0;
            int textLayer = 0;
            int withoutText = 0;
            for (int i = 0; i < total; i++) {
                boolean coverSheet = (i == 0 || i == total - 1) && total > 4;
                float ratio = effH[i] > 0f ? effW[i] / effH[i] : 0f;
                if (ratio > 1.16f && !coverSheet) landscape++;
                if (rots[i] != 0) rotated++;
                if (!coverSheet && medianW > 0f && ratio <= 1.16f) {
                    if (effW[i] < medianW * 0.55f || ratio < 0.42f) slice++;
                    else if (Math.abs(effW[i] - medianW) > medianW * 0.12f) incoherent++;
                }
                if (textChars[i] >= 4) textLayer++;
                else if (!coverSheet) withoutText++;
                // Capa/contracapa sem texto não é pendência (revisor).
            }
            int defects = landscape + slice + rotated + withoutText + incoherent;
            int score = 1000 - 10 * landscape - 8 * slice - 6 * withoutText
                - 4 * rotated - 2 * incoherent;
            JSObject out = new JSObject();
            out.put("ok", true);
            out.put("path", file.getAbsolutePath());
            out.put("pages", total);
            out.put("remainingLandscapePages", landscape);
            out.put("remainingSpreadSheets", landscape);
            out.put("slicePages", slice);
            out.put("incoherentGeometryPages", incoherent);
            out.put("rotatedPages", rotated);
            out.put("textLayerPages", textLayer);
            out.put("pagesWithoutText", withoutText);
            out.put("defects", defects);
            out.put("score", score);
            return out;
        } finally {
            closeQuietly(doc);
        }
    }

    /**
     * A versão nova está PIOR que a anterior do mesmo livro?
     * - Perda catastrófica de texto (anterior pesquisável, nova sem
     *   texto ou com menos da metade das páginas com texto): sempre
     *   pior, inclusive na edição manual — foi o caso Resenha ("OCR
     *   Local" com texto virou "Corrigido e Separado" com 0 caracteres).
     * - Pontuação menor piorando paisagem, sem-texto ou fatia: pior no
     *   automático; na edição manual exatamente como marcada o usuário
     *   pode querer o resultado mesmo com pontuação menor, então só a
     *   perda catastrófica de texto bloqueia (com aviso em pt-BR).
     * Empate/melhor: pode substituir.
     */
    static boolean isWorseThanPrevious(
        int newScore, int newLandscape, int newNoText, int newSlice, int newTextLayer,
        int prevScore, int prevLandscape, int prevNoText, int prevSlice, int prevTextLayer,
        boolean manualIntentional
    ) {
        return isWorseThanPrevious(newScore, newLandscape, newNoText,
            newSlice, newTextLayer, 0, prevScore, prevLandscape,
            prevNoText, prevSlice, prevTextLayer, 0, manualIntentional);
    }

    /**
     * Idem, com contagem de páginas: COLAPSO de páginas também é
     * regressão catastrófica. Caso Resenha: versão separada boa com
     * 52 págs. e texto foi substituída por "(OCR Local)" de 26 págs.
     * sem separar — a trava antiga não pegou porque a camada de
     * texto nova (26) era exatamente a metade da anterior (52) e o
     * critério era "< metade", e a pontuação leve da folha inteira
     * em pé era alta (paisagem=0). Nova com até 3/4 das páginas da
     * anterior pesquisável, ou camada de texto até a metade
     * inclusive, nunca substitui no automático.
     */
    static boolean isWorseThanPrevious(
        int newScore, int newLandscape, int newNoText, int newSlice,
        int newTextLayer, int newPages,
        int prevScore, int prevLandscape, int prevNoText, int prevSlice,
        int prevTextLayer, int prevPages,
        boolean manualIntentional
    ) {
        boolean textCatastrophe = prevTextLayer >= 4
            && (newTextLayer == 0 || newTextLayer * 2 <= prevTextLayer);
        if (textCatastrophe) return true;
        boolean pageCollapse = !manualIntentional
            && prevPages >= 8 && newPages > 0
            && prevTextLayer >= 4
            && newPages * 4 <= prevPages * 3;
        if (pageCollapse) return true;
        if (manualIntentional) return false;
        return newScore < prevScore
            && (newLandscape > prevLandscape
                || newNoText > prevNoText
                || newSlice > prevSlice);
    }

    /**
     * Agrupa relatório folha a folha por motivo: "motivo: N folha(s):
     * 3, 5, 9..." em vez de repetir o mesmo motivo em parede de texto.
     * Métricas entre parênteses/após ";" saem da chave do grupo (ficam
     * no relatório detalhado, campo separado). Ordem de 1ª aparição.
     */
    static java.util.List<String> groupReportLines(java.util.List<String> lines) {
        java.util.Map<String, java.util.List<Integer>> groups =
            new java.util.LinkedHashMap<>();
        java.util.List<String> ungrouped = new java.util.ArrayList<>();
        if (lines != null) {
            for (String line : lines) {
                if (line == null || line.trim().isEmpty()) continue;
                String t = line.trim();
                int colon = t.indexOf(':');
                String head = colon > 0 ? t.substring(0, colon).trim() : "";
                int sheet = -1;
                if (head.startsWith("Folha ") || head.startsWith("Página ")) {
                    try {
                        sheet = Integer.parseInt(
                            head.substring(head.indexOf(' ') + 1).trim());
                    } catch (Exception ignored) {
                        sheet = -1;
                    }
                }
                if (sheet < 0 || colon < 0) {
                    ungrouped.add(t);
                    continue;
                }
                String reason = t.substring(colon + 1).trim();
                int cut = reason.length();
                int paren = reason.indexOf(" (");
                if (paren >= 0) cut = Math.min(cut, paren);
                int semi = reason.indexOf(';');
                if (semi >= 0) cut = Math.min(cut, semi);
                reason = reason.substring(0, cut).trim();
                if (reason.isEmpty()) reason = "motivo não detalhado";
                java.util.List<Integer> sheets = groups.get(reason);
                if (sheets == null) {
                    sheets = new java.util.ArrayList<>();
                    groups.put(reason, sheets);
                }
                if (!sheets.contains(sheet)) sheets.add(sheet);
            }
        }
        java.util.List<String> out = new java.util.ArrayList<>();
        for (java.util.Map.Entry<String, java.util.List<Integer>> e
                : groups.entrySet()) {
            java.util.List<Integer> sheets = e.getValue();
            java.util.Collections.sort(sheets);
            StringBuilder sb = new StringBuilder();
            sb.append(e.getKey()).append(": ").append(sheets.size())
                .append(" folha(s)/pág.: ");
            int show = Math.min(sheets.size(), 40);
            for (int i = 0; i < show; i++) {
                if (i > 0) sb.append(", ");
                sb.append(sheets.get(i));
            }
            if (sheets.size() > show) {
                sb.append(" … (+").append(sheets.size() - show).append(")");
            }
            out.add(sb.toString());
        }
        out.addAll(ungrouped);
        return out;
    }

    static JSONArray groupedReportArray(java.util.List<String> lines) {
        JSONArray arr = new JSONArray();
        for (String line : groupReportLines(lines)) arr.put(line);
        return arr;
    }

    static JSONArray detailReportArray(java.util.List<String> lines) {
        JSONArray arr = new JSONArray();
        if (lines != null) {
            for (String line : lines) {
                if (arr.length() >= 200) break;
                arr.put(line);
            }
        }
        return arr;
    }

    private static String buildOutputSuffix(boolean hadRotations, boolean hadSpreads) {
        if (hadRotations && hadSpreads) return " (Corrigido e Separado)";
        if (hadSpreads) return " (Páginas Separadas)";
        return " (Texto Vertical Corrigido)";
    }

    /**
     * Resolve a pasta de destino dos PDFs corrigidos.
     * Sem escolha do usuário, usa o padrão Documents/EstudoBiblico/PDFs_Separados.
     * Com pasta escolhida, valida de verdade: se não existir, tenta criar; se
     * não for pasta ou não aceitar gravação, falha com mensagem clara — nunca
     * cai silenciosamente em outra pasta e nunca toca no PDF original.
     */
    private static File resolveSafeOutputDir(String customDir) {
        boolean userChosen = customDir != null && !customDir.trim().isEmpty();
        File dir;
        if (userChosen) {
            dir = LibraryCatalogDb.resolveReadableFile(customDir.trim());
            if (dir == null) {
                throw new IllegalStateException(
                    "Pasta de destino inválida: " + customDir.trim()
                        + ". Escolha outra pasta em Organizador da Biblioteca -> OCR & PDFs Off-line.");
            }
        } else {
            File docs = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOCUMENTS);
            dir = new File(docs, "EstudoBiblico/PDFs_Separados");
        }
        if (dir.exists() && !dir.isDirectory()) {
            throw new IllegalStateException(
                "A pasta de destino escolhida não é uma pasta: " + dir.getAbsolutePath()
                    + ". Escolha outra pasta em Organizador da Biblioteca -> OCR & PDFs Off-line.");
        }
        if (!dir.exists() && !dir.mkdirs() && !dir.exists()) {
            throw new IllegalStateException(
                "Não foi possível criar a pasta de destino: " + dir.getAbsolutePath()
                    + ". Verifique a permissão de arquivos ou escolha outra pasta.");
        }
        if (!dir.canWrite()) {
            throw new IllegalStateException(
                "A pasta de destino não aceita gravação: " + dir.getAbsolutePath()
                    + ". Escolha outra pasta em Organizador da Biblioteca -> OCR & PDFs Off-line.");
        }
        return dir;
    }

    private static File buildUniqueOutputFile(File outDir, String originalFileName, String suffix) {
        String name = originalFileName == null ? "livro.pdf" : originalFileName.trim();
        // Evita "(Páginas Separadas) (Páginas Separadas)": parte sempre do
        // nome-base sem sufixos gerados anteriores.
        String base = LibraryCatalogDb.stripGeneratedSuffixes(name);
        base = base.replaceAll("[\\\\/:*?\"<>|]+", "_").trim();
        if (base.isEmpty()) base = "livro";
        String safeSuffix = (suffix == null || suffix.trim().isEmpty()) ? " (Corrigido)" : suffix;

        File cand = new File(outDir, base + safeSuffix + ".pdf");
        int seq = 2;
        while (cand.exists() && seq < 999) {
            cand = new File(outDir, base + safeSuffix + " " + seq + ".pdf");
            seq++;
        }
        return cand;
    }

    // =========================================================================
    // 4. CORREÇÃO 100% LOCAL (SEM IA): OCR COM CAMADA INVISÍVEL + MANUAL
    // - A imagem/formatação original é preservada: as páginas são importadas
    //   vetorialmente e só ganham uma camada de texto invisível (renderização
    //   3 Tr) alinhada às caixas do OCR local (ML Kit Latin, no aparelho).
    // - Progresso por página via listener; pausar/parar entre páginas.
    // =========================================================================

    public interface LocalProgressListener {
        void onProgress(int page, int totalPages, String stage);
    }

    private volatile boolean localPaused = false;
    private volatile boolean localStopRequested = false;
    /**
     * Tentativa de reparo do revisor (0 = correção normal; 1..3 =
     * parâmetros progressivamente ajustados: overlap maior dentro do vão
     * branco, padrão do livro mais tolerante, OCR em maior resolução).
     * Só o revisor liga; sempre volta a 0 ao terminar.
     */
    private volatile int repairAttempt = 0;
    /**
     * Ajustes guiados pela análise da tentativa anterior (ciclo
     * analisa→refaz da correção local e reparo do revisor). Ligados só
     * para a tentativa seguinte e limpos ao terminar: relaxar a
     * evidência contrária de "conteúdo atravessa o centro" quando há
     * padrão forte de duplas e folha paisagem/dúvida restante (caso
     * Monarquia, folhas do miolo), OCR em maior resolução quando falta
     * texto, aparo de faixa mais generoso quando sobra faixa cinza e
     * sobreposição do corte menor/maior conforme fatia/texto cortado.
     */
    private volatile boolean repairRelaxCrossing = false;
    private volatile boolean repairStrongerOcr = false;
    private volatile boolean repairTrimMore = false;
    private volatile float repairOverlapOverride = -1f;

    private void resetRepairGuidance() {
        repairAttempt = 0;
        repairRelaxCrossing = false;
        repairStrongerOcr = false;
        repairTrimMore = false;
        repairOverlapOverride = -1f;
    }

    /**
     * Liga os ajustes da próxima tentativa a partir dos defeitos achados
     * na análise e devolve a descrição pt-BR do que foi ajustado (para o
     * relatório por tentativa). {@code level} 1 ou 2 = força progressiva.
     * Nunca afrouxa livro sem padrão de duplas: o relaxamento de
     * atravessamento só atua dentro da 2ª passada com padrão forte e
     * mesma geometria, e candidata fraca continua exigindo calha limpa.
     */
    private String applyRepairGuidance(
        ReviewStats stats,
        int remainingSpreadSheets,
        int failedPages,
        boolean crossingHint,
        int level
    ) {
        resetRepairGuidance();
        repairAttempt = Math.max(1, Math.min(2, level));
        int landscape = stats != null ? stats.landscapePages : 0;
        int slice = stats != null ? stats.slicePages : 0;
        int edgeCut = stats != null ? stats.edgeCutPages : 0;
        int grayBand = stats != null ? stats.grayBandPages : 0;
        int noText = stats != null ? stats.pagesWithoutText : 0;
        java.util.List<String> adjustments = new java.util.ArrayList<>();
        if (landscape > 0 || remainingSpreadSheets > 0 || crossingHint) {
            repairRelaxCrossing = true;
            adjustments.add("padrão de duplas do livro mais tolerante e evidência contrária de atravessamento do centro relaxada (nível "
                + repairAttempt + "), só em folha de mesma geometria do miolo");
        }
        if (noText > 0 || failedPages > 0) {
            repairStrongerOcr = true;
            adjustments.add("OCR local em maior resolução (nível " + repairAttempt + ")");
        }
        if (grayBand > 0) {
            repairTrimMore = true;
            adjustments.add("aparo da faixa cinza de scanner mais generoso pela mediana do livro, sem comer texto");
        }
        if (slice > 0 && edgeCut == 0) {
            repairOverlapOverride = repairAttempt >= 2 ? 0.002f : 0.006f;
            adjustments.add("sobreposição do corte reduzida para não deixar fatia da página vizinha");
        } else if (edgeCut > 0 && slice == 0) {
            repairOverlapOverride = repairAttempt >= 2 ? 0.020f : 0.016f;
            adjustments.add("sobreposição do corte aumentada dentro do vão branco para não cortar texto da borda");
        } else if (slice > 0 && edgeCut > 0) {
            repairOverlapOverride = 0.010f;
            adjustments.add("sobreposição do corte intermediária (fatia e texto na borda ao mesmo tempo)");
        }
        if (adjustments.isEmpty()) {
            adjustments.add("parâmetros progressivamente ajustados (nível " + repairAttempt
                + "): padrão do livro mais tolerante e OCR em maior resolução");
        }
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < adjustments.size(); i++) {
            if (i > 0) sb.append("; ");
            sb.append(adjustments.get(i));
        }
        return sb.toString();
    }

    /** Defeito que vale refazer do original (dúvida de verdade vai manual depois das tentativas). */
    static boolean hasRepairableDefect(
        int landscapePages, int slicePages, int pagesWithoutText,
        int edgeCutPages, int grayBandPages, int rotatedPages,
        int incoherentPages, int remainingSpreadSheets, int failedPages
    ) {
        return landscapePages > 0 || slicePages > 0 || pagesWithoutText > 0
            || edgeCutPages > 0 || grayBandPages > 0 || rotatedPages > 0
            || incoherentPages > 0 || remainingSpreadSheets > 0
            || failedPages > 0;
    }

    /**
     * Escolha da melhor versão: candidata só substitui a melhor até ali
     * se a pontuação subir SEM piorar paisagem, páginas sem texto nem
     * fatias. Empate mantém a anterior (não troca por trocar).
     */
    static boolean isBetterCandidate(
        int bestScore, int bestLandscape, int bestNoText, int bestSlice,
        int candScore, int candLandscape, int candNoText, int candSlice
    ) {
        return candScore > bestScore
            && candLandscape <= bestLandscape
            && candNoText <= bestNoText
            && candSlice <= bestSlice;
    }

    private static String defectSummaryPtBr(ReviewStats st) {
        if (st == null) return "análise página a página não concluída";
        if (st.defects == 0) return "nenhum defeito nas páginas conferidas";
        java.util.List<String> parts = new java.util.ArrayList<>();
        if (st.landscapePages > 0) parts.add(st.landscapePages + " pág. paisagem/dupla restante");
        if (st.slicePages > 0) parts.add(st.slicePages + " pág.-fatia");
        if (st.pagesWithoutText > 0) parts.add(st.pagesWithoutText + " pág. sem camada de texto");
        if (st.edgeCutPages > 0) parts.add(st.edgeCutPages + " pág. com conteúdo na borda/cortado");
        if (st.grayBandPages > 0) parts.add(st.grayBandPages + " pág. com faixa cinza de scanner");
        if (st.rotatedPages > 0) parts.add(st.rotatedPages + " pág. com rotação não normalizada");
        if (st.incoherentPages > 0) parts.add(st.incoherentPages + " pág. fora da geometria do livro");
        if (parts.isEmpty()) parts.add(st.defects + " defeito(s)");
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < parts.size(); i++) {
            if (i > 0) sb.append(", ");
            sb.append(parts.get(i));
        }
        return sb.toString();
    }

    public void setLocalCorrectionPaused(boolean paused) {
        localPaused = paused;
    }

    public void requestLocalCorrectionStop() {
        localStopRequested = true;
        localPaused = false;
    }

    public void resetLocalCorrectionControls() {
        localPaused = false;
        localStopRequested = false;
    }

    /** Pausa/parada valem entre páginas (uma página em OCR termina antes). */
    private void checkLocalControls() {
        while (localPaused && !localStopRequested) {
            try {
                Thread.sleep(250L);
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
                break;
            }
        }
        if (localStopRequested) {
            throw new IllegalStateException("LOCAL_STOPPED: Correção local interrompida pelo usuário. Nenhum arquivo parcial foi entregue.");
        }
    }

    private static class OcrPageResult {
        final List<PdfOrientationAndLayoutHelper.TextBox> boxes = new ArrayList<>();
        String text = "";
        float score = 0f;
        int letters = 0;
        float avgConfidence = 0f;
        /** Motivo pt-BR da falha de OCR, quando houve (nunca silencioso). */
        String error = "";
    }

    /**
     * Correção local com ciclo analisa→refaz (pedido do Fabio: "tentar
     * refazer o serviço duas ou três vezes até acertar, faz analisa,
     * refaz e assim por diante"). Gera, analisa o gerado página a página
     * com os critérios/pontuação do revisor e, havendo defeito reparável
     * (dupla restante/dúvida, sem texto, fatia, faixa, texto cortado),
     * refaz a partir do ORIGINAL com parâmetros ajustados pela análise,
     * até 3 gerações no total. Mantém sempre a melhor versão pela
     * pontuação (sem piorar paisagem/sem-texto/fatia); piores e
     * intermediárias são excluídas (arquivo; registro é do plugin, que
     * só registra a versão final e substitui as anteriores do livro).
     * Para ao aprovar (sem defeito) ou quando uma tentativa não melhora.
     * Pausar/parar interrompe o ciclo mantendo a melhor versão até ali.
     * Completo só sem defeito na análise; parcial nunca vira completo e
     * dúvida de verdade após as tentativas vai para a edição manual.
     */
    public JSObject correctPdfLocally(
        String rawPath,
        boolean rightToLeft,
        String customOutputDir,
        LocalProgressListener listener
    ) throws Exception {
        return correctPdfLocally(rawPath, rightToLeft, customOutputDir, listener, false);
    }

    /**
     * {@code forceSplit=true}: caminho "Separar duplas" — entra no MESMO
     * ciclo analisa→refaz (até 3 tentativas) e completa a etapa 3 (OCR
     * local) quando falta texto; separador direto sem ciclo gerou a
     * Resenha sem camada de texto substituindo a versão boa com texto.
     */
    public JSObject correctPdfLocally(
        String rawPath,
        boolean rightToLeft,
        String customOutputDir,
        LocalProgressListener listener,
        boolean forceSplit
    ) throws Exception {
        heavyPdfLock.lock();
        try {
            return correctPdfLocallyLocked(
                rawPath, rightToLeft, customOutputDir, listener, forceSplit);
        } finally {
            heavyPdfLock.unlock();
        }
    }

    private JSObject correctPdfLocallyLocked(
        String rawPath,
        boolean rightToLeft,
        String customOutputDir,
        LocalProgressListener listener,
        boolean forceSplit
    ) throws Exception {
        ensurePdfBoxReady();
        resetLocalCorrectionControls();
        resetRepairGuidance();
        File srcFile = requirePdfFile(rawPath);
        String absPath = srcFile.getAbsolutePath();
        java.util.List<String> attemptsReport = new java.util.ArrayList<>();
        JSONArray deletionFailures = new JSONArray();
        int attemptsUsed = 0;
        JSObject bestRes = null;
        ReviewStats bestStats = null;
        boolean interrupted = false;
        String pendingAdjustment = "parâmetros padrão da correção local";
        try {
            for (int attempt = 1; attempt <= 3; attempt++) {
                attemptsUsed = attempt;
                if (listener != null && attempt > 1) {
                    listener.onProgress(0, 1,
                        "Analisa→refaz: tentativa " + attempt + " de 3 a partir do original...");
                }
                JSObject candRes;
                try {
                    candRes = correctPdfLocallyOnce(
                        rawPath, rightToLeft, customOutputDir, listener, forceSplit);
                } catch (Throwable genErr) {
                    if (genErr instanceof OutOfMemoryError) System.gc();
                    resetRepairGuidance();
                    String genMsg = userFacingMessage(genErr,
                        "a geração não concluiu nesta tentativa");
                    boolean stopped = genMsg.startsWith("LOCAL_STOPPED")
                        || (genErr.getMessage() != null
                            && genErr.getMessage().startsWith("LOCAL_STOPPED"));
                    attemptsReport.add("Tentativa " + attempt + ": ajuste aplicado ("
                        + pendingAdjustment + "); " + genMsg);
                    if (bestRes != null && bestRes.optBoolean("created", false)) {
                        interrupted = stopped;
                        break;
                    }
                    if (genErr instanceof Exception) throw (Exception) genErr;
                    throw new IllegalStateException(userFacingMessage(genErr,
                        "Não foi possível concluir a correção local deste PDF. Nenhum arquivo quebrado foi entregue e o original não foi alterado."));
                }
                resetRepairGuidance();
                boolean candCreated = candRes.optBoolean("created", false);
                ReviewStats candStats = null;
                String analysisNote = "";
                if (candCreated) {
                    File candFile = new File(candRes.optString("outputPath", ""));
                    try {
                        candStats = analyzeCorrectedPdf(candFile, listener);
                    } catch (Throwable analysisErr) {
                        if (analysisErr instanceof OutOfMemoryError) System.gc();
                        String aMsg = userFacingMessage(analysisErr,
                            "análise página a página não concluiu");
                        if (aMsg.startsWith("LOCAL_STOPPED")
                            || (analysisErr.getMessage() != null
                                && analysisErr.getMessage().startsWith("LOCAL_STOPPED"))) {
                            interrupted = true;
                            analysisNote = "análise interrompida pelo usuário";
                        } else {
                            analysisNote = "análise página a página falhou (" + aMsg + ")";
                        }
                    }
                }
                int candRemaining = candRes.optInt("remainingSpreadSheets", 0);
                int candFailed = candRes.optInt("failedPages", 0);
                String found = candCreated
                    ? (candStats != null
                        ? defectSummaryPtBr(candStats)
                            + " (pontuação " + candStats.score + ")"
                        : analysisNote)
                    : (candRes.optBoolean("complete", false)
                        ? "nada a corrigir; nenhum arquivo gerado"
                        : candRemaining + " folha(s) duvidosa(s) e "
                            + candFailed + " pág. sem leitura; nenhum arquivo gerado");

                if (bestRes == null) {
                    bestRes = candRes;
                    bestStats = candStats;
                    attemptsReport.add("Tentativa " + attempt + ": análise achou "
                        + found + "; ajuste aplicado (" + pendingAdjustment + ")");
                } else {
                    boolean better;
                    boolean bestCreated = bestRes.optBoolean("created", false);
                    if (candCreated && !bestCreated) {
                        better = true;
                    } else if (!candCreated && bestCreated) {
                        better = false;
                    } else if (candCreated && candStats != null && bestStats != null) {
                        better = isBetterCandidate(
                            bestStats.score, bestStats.landscapePages,
                            bestStats.pagesWithoutText, bestStats.slicePages,
                            candStats.score, candStats.landscapePages,
                            candStats.pagesWithoutText, candStats.slicePages);
                    } else if (!candCreated) {
                        better = (candRemaining + candFailed)
                            < (bestRes.optInt("remainingSpreadSheets", 0)
                                + bestRes.optInt("failedPages", 0));
                    } else {
                        better = false;
                    }
                    attemptsReport.add("Tentativa " + attempt + ": análise achou "
                        + found + "; ajuste aplicado (" + pendingAdjustment + "); "
                        + (better
                            ? "melhorou e substituiu a versão anterior do ciclo"
                            : "não melhorou a melhor versão até ali, que foi mantida; ciclo encerrado"));
                    if (better) {
                        deleteCycleIntermediate(bestRes, absPath, deletionFailures);
                        bestRes = candRes;
                        bestStats = candStats;
                    } else {
                        deleteCycleIntermediate(candRes, absPath, deletionFailures);
                        break;
                    }
                }

                if (interrupted) break;
                boolean approvedNow = bestRes.optBoolean("complete", false)
                    && (!bestRes.optBoolean("created", false)
                        || (bestStats != null && bestStats.defects == 0));
                if (approvedNow) break;
                if (attempt >= 3) break;
                boolean repairable = bestStats != null
                    ? hasRepairableDefect(
                        bestStats.landscapePages, bestStats.slicePages,
                        bestStats.pagesWithoutText, bestStats.edgeCutPages,
                        bestStats.grayBandPages, bestStats.rotatedPages,
                        bestStats.incoherentPages,
                        bestRes.optInt("remainingSpreadSheets", 0),
                        bestRes.optInt("failedPages", 0))
                    : hasRepairableDefect(0, 0, 0, 0, 0, 0, 0,
                        bestRes.optInt("remainingSpreadSheets", 0),
                        bestRes.optInt("failedPages", 0));
                if (!repairable) break;
                if (isMemoryTightForHeavyPass()) {
                    attemptsReport.add("Tentativa " + (attempt + 1)
                        + ": " + MEMORY_SKIP_NOTE + ".");
                    break;
                }
                boolean crossingHint = bestRes.optString("firstUncertainReason", "")
                        .contains("atravessa o centro")
                    || sheetReportContains(bestRes, "atravessa o centro");
                pendingAdjustment = applyRepairGuidance(
                    bestStats,
                    bestRes.optInt("remainingSpreadSheets", 0),
                    bestRes.optInt("failedPages", 0),
                    crossingHint,
                    attempt);
            }
        } finally {
            resetRepairGuidance();
        }

        // Veredito final coerente com a análise: completo só sem defeito.
        boolean created = bestRes.optBoolean("created", false);
        // Sem análise concluída não se declara completo (exceto parada
        // do usuário, em que vale o veredito da geração + aviso no texto).
        boolean complete = bestRes.optBoolean("complete", false)
            && (!created || interrupted
                || (bestStats != null && bestStats.defects == 0));
        boolean manualEligible = !complete;
        if (!created && complete) manualEligible = false;
        String result = !created
            ? (complete ? "ok" : "failed")
            : (complete ? "ok"
                : (bestRes.optInt("remainingSpreadSheets", 0) > 0
                    || (bestStats != null && bestStats.landscapePages > 0)
                    ? "uncertain" : "partial"));
        JSONArray incompleteReasons = bestRes.optJSONArray("incompleteReasons");
        if (incompleteReasons == null) incompleteReasons = new JSONArray();
        if (created && bestStats != null && bestStats.defects > 0
            && bestRes.optBoolean("complete", false)) {
            incompleteReasons.put("análise página a página achou "
                + defectSummaryPtBr(bestStats));
        }
        if (created && bestStats == null && !interrupted
            && bestRes.optBoolean("complete", false)) {
            incompleteReasons.put("análise página a página não concluiu; completo não confirmado");
        }
        StringBuilder msg = new StringBuilder(bestRes.optString("message", ""));
        if (created && bestStats != null && bestStats.defects > 0
            && bestRes.optBoolean("complete", false)) {
            msg = new StringBuilder("Correção local parcial (não é o livro pronto): a análise página a página achou ")
                .append(defectSummaryPtBr(bestStats))
                .append(". Elegível à ferramenta manual. Original intacto no tablet.");
        } else if (created && bestStats == null && !interrupted
            && bestRes.optBoolean("complete", false)) {
            msg = new StringBuilder("Correção local gerada, mas a análise página a página não concluiu; não é livro pronto confirmado. Elegível à revisão/manual. Original intacto no tablet.");
        }
        if (attemptsUsed > 1) {
            msg.append(" Ciclo analisa→refaz: ").append(attemptsUsed)
                .append(" tentativa(s), mantida a melhor versão");
            if (complete && created) msg.append(" aprovada sem defeito na análise");
            msg.append(".");
        }
        if (interrupted) {
            msg.append(" Ciclo interrompido pelo usuário; mantida a melhor versão até ali.");
        }
        if (deletionFailures.length() > 0) {
            msg.append(" Atenção: ").append(deletionFailures.length())
                .append(" versão(ões) intermediária(s) do ciclo não puderam ser excluídas (ver relatório).");
        }
        cacheDb.recordLocalCorrectionAttempt(absPath, result, manualEligible, msg.toString());
        if (created && complete) {
            markPdfAuditStatus(absPath, "ocr_cached", msg.toString(), true, true);
        }
        bestRes.put("complete", complete);
        bestRes.put("manualEligible", manualEligible);
        bestRes.put("result", result);
        bestRes.put("incompleteReasons", incompleteReasons);
        bestRes.put("message", msg.toString());
        bestRes.put("attemptsUsed", attemptsUsed);
        JSONArray reportArr = new JSONArray();
        for (String line : attemptsReport) reportArr.put(line);
        bestRes.put("attemptsReport", reportArr);
        // Substituir anteriores já registradas é do plugin (registro na
        // Biblioteca); aqui só as intermediárias do ciclo, sem registro.
        bestRes.put("replacedPreviousCount", 0);
        bestRes.put("previousDeletionFailures", deletionFailures);
        if (bestStats != null && created) {
            // Contagens coerentes do PDF gerado real (análise da
            // melhor versão), sem somar esperado+derivado+reverificado:
            // era daí que saíam "restam 45; 11 restantes; reverificação
            // 13" para o mesmo livro.
            bestRes.put("pages", bestStats.pages);
            bestRes.put("outputPages", bestStats.pages);
            bestRes.put("score", bestStats.score);
            bestRes.put("defects", bestStats.defects);
            bestRes.put("reviewScore", bestStats.score);
            bestRes.put("reviewDefects", bestStats.defects);
            bestRes.put("remainingLandscapePages", bestStats.landscapePages);
            bestRes.put("remainingSpreadSheets", bestStats.landscapePages);
            bestRes.put("textLayerPages", bestStats.textLayerPages);
            bestRes.put("pagesWithoutText", bestStats.pagesWithoutText);
            bestRes.put("slicePages", bestStats.slicePages);
            bestRes.put("edgeCutPages", bestStats.edgeCutPages);
            bestRes.put("grayBandPages", bestStats.grayBandPages);
            JSONArray grouped = new JSONArray();
            for (String line : bestStats.report) grouped.put(line);
            bestRes.put("reviewReport", grouped);
            bestRes.put("reviewReportDetail", detailReportArray(bestStats.reportDetail));
            if (bestRes.optJSONArray("sheetReport") == null
                || bestRes.optJSONArray("sheetReport").length() == 0) {
                bestRes.put("sheetReport", grouped);
            }
        }
        bestRes.put("keptPreviousBetter", false);
        return bestRes;
    }

    private static boolean sheetReportContains(JSObject res, String needle) {
        JSONArray report = res != null ? res.optJSONArray("sheetReport") : null;
        if (report == null) return false;
        for (int i = 0; i < report.length(); i++) {
            if (report.optString(i, "").contains(needle)) return true;
        }
        return false;
    }

    /**
     * Exclui o arquivo de uma versão intermediária/pior do ciclo.
     * Travas: só arquivo gerado reconhecido, nunca o original. Falha
     * entra em {@code deletionFailures} em pt-BR, sem fingir sucesso.
     */
    private static void deleteCycleIntermediate(
        JSObject res, String originalAbsPath, JSONArray deletionFailures
    ) {
        if (res == null || !res.optBoolean("created", false)) return;
        String outPath = res.optString("outputPath", "");
        if (outPath.isEmpty()) return;
        File f = new File(outPath);
        if (!isGeneratedPdfName(f.getName())) {
            deletionFailures.put("Versão intermediária preservada por segurança (nome sem sufixo de arquivo gerado pelo app): "
                + outPath);
            return;
        }
        try {
            if (f.getCanonicalPath().equals(new File(originalAbsPath).getCanonicalPath())) {
                deletionFailures.put("Versão intermediária preservada por segurança (caminho igual ao do original): "
                    + outPath);
                return;
            }
        } catch (Exception ignored) {
        }
        boolean deleted = false;
        try {
            deleted = !f.exists() || f.delete();
        } catch (Exception ignored) {
            deleted = false;
        }
        if (!deleted || f.exists()) {
            deletionFailures.put("Não foi possível excluir a versão intermediária do ciclo "
                + f.getName() + " (" + outPath + "). Ela continua na pasta de destino.");
        }
    }

    /**
     * Exclui arquivo intermediário gerado (revisor), nunca o corrigido
     * mantido nem arquivo sem sufixo gerado. Falha vai para o relatório.
     */
    private static void deleteGeneratedIntermediate(
        File f, File keepFile, JSONArray deletionFailures
    ) {
        if (f == null || !f.exists()) return;
        if (!isGeneratedPdfName(f.getName())) {
            deletionFailures.put("Versão intermediária preservada por segurança (nome sem sufixo de arquivo gerado pelo app): "
                + f.getAbsolutePath());
            return;
        }
        try {
            if (keepFile != null
                && f.getCanonicalPath().equals(keepFile.getCanonicalPath())) {
                deletionFailures.put("Versão intermediária preservada por segurança (caminho igual ao do corrigido mantido): "
                    + f.getAbsolutePath());
                return;
            }
        } catch (Exception ignored) {
        }
        boolean deleted = false;
        try {
            deleted = f.delete();
        } catch (Exception ignored) {
            deleted = false;
        }
        if (!deleted && f.exists()) {
            deletionFailures.put("Não foi possível excluir a versão intermediária do revisor "
                + f.getName() + " (" + f.getAbsolutePath()
                + "). Ela continua na pasta de destino.");
        }
    }

    /**
     * Uma geração da correção local completa, reaproveitando a auditoria
     * já feita (não reaudita do zero): separa folhas duplas confirmadas
     * (etapas 1-2) e aplica OCR local com camada invisível nas páginas
     * sem texto (etapa 3/dúvida), num único PDF novo na pasta de
     * destino. Folha duvidosa fica inteira; persistindo a dúvida/falha,
     * o resultado marca `manualEligible=true`. Quem chama (ciclo da
     * correção local ou revisor) controla pausar/parar e os ajustes de
     * reparo; esta geração não limpa esses controles.
     */
    private JSObject correctPdfLocallyOnce(
        String rawPath,
        boolean rightToLeft,
        String customOutputDir,
        LocalProgressListener listener
    ) throws Exception {
        return correctPdfLocallyOnce(rawPath, rightToLeft, customOutputDir, listener, false);
    }

    private JSObject correctPdfLocallyOnce(
        String rawPath,
        boolean rightToLeft,
        String customOutputDir,
        LocalProgressListener listener,
        boolean forceSplit
    ) throws Exception {
        ensurePdfBoxReady();
        File srcFile = requirePdfFile(rawPath);
        String absPath = srcFile.getAbsolutePath();
        JSObject prevAudit = cacheDb.getAuditStatus(absPath, srcFile.lastModified());
        boolean hasSpread = prevAudit != null && prevAudit.optBoolean("hasSpreadPages", false);
        int uncertain = prevAudit != null ? prevAudit.optInt("uncertainSpreadPagesCount", 0) : 0;
        // Auditoria ausente/antiga não pode esconder folha dupla girada:
        // a correção local revalida folha a folha (conservador) mesmo sem
        // a auditoria ter marcado etapa 1/2 ou dúvida.
        boolean layoutOutdated = prevAudit == null
            || prevAudit.optInt("layoutAuditVersion", 0) < PdfTextCacheDb.CURRENT_LAYOUT_AUDIT_VERSION;

        File ocrSource = srcFile;
        int splitSourcePages = 0;
        int outputPagesHint = prevAudit != null ? prevAudit.optInt("pageCount", 0) : 0;
        boolean splitCreated = false;
        String splitMessage = "";
        JSONArray sheetReport = new JSONArray();
        int firstUncertainSheet = 0;
        String firstUncertainReason = "";
        int remainingSpreadSheets = uncertain;
        int splitTextLayerPages = -1;
        int generatedLandscapePages = -1;

        // ORDEM 1→2→3 IMPOSTA NO MOTOR (gate anti-regressão Resenha):
        // as etapas 1-2 rodam SEMPRE, folha a folha, antes de qualquer
        // OCR — nunca só quando a auditoria em cache marcou dupla ou
        // dúvida. Auditoria amostral/cache antigo que classificou o
        // livro só como "Precisa OCR" (hasSpread=false, uncertain=0,
        // layout atual) fazia o OCR rodar sobre as folhas duplas
        // giradas inteiras e gerar "(OCR Local)" de 26 págs. sem
        // separar, pior que a versão separada de 52 e ainda assim
        // entregue como completa/melhor. O separador é conservador
        // (proporção só candidata; corte só com conteúdo+calha
        // confirmados; simples vertical nunca virada/cortada), então
        // rodá-lo sempre não corta livro comum: sem dupla confirmada
        // ele devolve created=false e a etapa 3 segue sobre o
        // original. forceSplit/hasSpread/uncertain/layoutOutdated
        // viram só contexto de relatório, não portão.
        {
            if (listener != null) listener.onProgress(0, Math.max(1, outputPagesHint),
                "Etapas 1-2: confirmando e separando páginas duplas (local)...");
            JSObject split = splitConfirmedSpreadPages(rawPath, 0, rightToLeft, 0.01, customOutputDir);
            uncertain = split.optInt("uncertainSpreadPages", uncertain);
            remainingSpreadSheets = split.optInt("remainingSpreadSheets", uncertain);
            splitTextLayerPages = split.optInt("textLayerPages", -1);
            generatedLandscapePages = split.optInt("remainingLandscapePages", -1);
            splitSourcePages = split.optInt("splitSourcePages", 0);
            splitMessage = split.optString("message", "");
            JSONArray sr = split.optJSONArray("sheetReport");
            if (sr != null) sheetReport = sr;
            firstUncertainSheet = split.optInt("firstUncertainSheet", 0);
            firstUncertainReason = split.optString("firstUncertainReason", "");
            if (split.optBoolean("created", false)) {
                splitCreated = true;
                ocrSource = new File(split.optString("outputPath", ""));
                outputPagesHint = split.optInt("outputPages", outputPagesHint);
            }
        }
        checkLocalControls();

        // OCR local: se já separou, a camada entra no próprio PDF gerado
        // (temporário + validação + renomear); senão, nasce PDF novo.
        JSObject ocr;
        try {
            ocr = createLocalOcrLayerPdf(
                ocrSource, customOutputDir,
                splitCreated ? null : " (OCR Local)",
                null, listener);
        } catch (Throwable ocrErr) {
            if (ocrErr instanceof OutOfMemoryError) System.gc();
            if (!splitCreated) {
                if (ocrErr instanceof Exception) throw (Exception) ocrErr;
                throw new IllegalStateException(userFacingMessage(ocrErr,
                    "Não foi possível concluir o OCR local deste PDF. Nenhum arquivo parcial foi entregue e o original não foi alterado."));
            }
            // Separação já gerou PDF válido: entrega parcial em vez de
            // rejeitar e deixar arquivo órfão sem registro.
            ocr = new JSObject();
            ocr.put("created", false);
            ocr.put("pagesOcred", 0);
            ocr.put("failedPages", Math.max(1, outputPagesHint));
            ocr.put("totalPages", outputPagesHint);
            ocr.put("textLayerPages", Math.max(0, splitTextLayerPages));
            JSONArray failReport = new JSONArray();
            failReport.put("OCR local falhou após a separação: "
                + userFacingMessage(ocrErr, "erro interno de leitura"));
            ocr.put("ocrFailureReport", failReport);
            splitMessage = (splitMessage.isEmpty() ? "" : splitMessage + " ")
                + "O OCR local falhou depois da separação ("
                + userFacingMessage(ocrErr, "erro interno de leitura")
                + "); o PDF separado foi entregue mesmo assim.";
        }
        int pagesOcred = ocr.optInt("pagesOcred", 0);
        int digitalKeptPages = ocr.optInt("digitalKeptPages", 0);
        int dedupedPages = ocr.optInt("dedupedTextLayerPages", 0);
        int failedPages = ocr.optInt("failedPages", 0);
        int blankPages = ocr.optInt("blankPages", 0);
        int totalPages = ocr.optInt("totalPages", outputPagesHint);
        boolean ocrCreated = ocr.optBoolean("created", false);
        int textLayerPages = ocr.optInt("textLayerPages",
            splitTextLayerPages >= 0 ? splitTextLayerPages : 0);
        int pagesWithoutText = ocr.optInt("pagesWithoutText",
            Math.max(0, totalPages - textLayerPages));
        JSONArray ocrFailureReport = ocr.optJSONArray("ocrFailureReport");
        if (ocrFailureReport == null) ocrFailureReport = new JSONArray();
        if (ocr.has("remainingLandscapePages")) {
            generatedLandscapePages = ocr.optInt("remainingLandscapePages", generatedLandscapePages);
        }
        // Restante = paisagem/dupla única do PDF gerado real. Sem
        // gerado, resta a dúvida da fonte (uncertainSpreadPages).
        if ((splitCreated || ocrCreated) && generatedLandscapePages >= 0) {
            remainingSpreadSheets = generatedLandscapePages;
        }

        boolean created = splitCreated || ocrCreated;
        String outputPath = ocrCreated
            ? ocr.optString("outputPath", "")
            : (splitCreated ? ocrSource.getAbsolutePath() : "");
        // Completo só com: nenhuma dupla restante, nenhuma página com
        // conteúdo sem leitura e camada de texto presente. Parcial nunca
        // é apresentado como completo (nem esconde o original).
        boolean complete = remainingSpreadSheets == 0 && uncertain == 0
            && failedPages == 0
            && textLayerPages > 0
            && textLayerPages + blankPages >= totalPages;
        JSONArray incompleteReasons = new JSONArray();
        if (remainingSpreadSheets > 0) {
            incompleteReasons.put(remainingSpreadSheets
                + " folha(s) dupla(s) restante(s) mantida(s) inteira(s)");
        }
        if (failedPages > 0) {
            incompleteReasons.put(failedPages
                + " pág. com conteúdo sem leitura local confiável");
        }
        if (textLayerPages == 0) {
            incompleteReasons.put("sem camada de texto (etapa 3 não concluída)");
        }
        boolean manualEligible = !complete;
        String result = !created
            ? (complete ? "ok" : "failed")
            : (complete ? "ok" : (remainingSpreadSheets > 0 ? "uncertain" : "partial"));

        StringBuilder msg = new StringBuilder();
        if (created) {
            msg.append(complete
                ? "Correção local concluída"
                : "Correção local parcial (não é o livro pronto)");
            if (splitSourcePages > 0) msg.append(" • ").append(splitSourcePages).append(" folha(s) dupla(s) separada(s)");
            if (pagesOcred > 0) msg.append(" • OCR local em ").append(pagesOcred).append(" pág. (camada invisível, visual original preservado)");
            if (uncertain > 0) msg.append(" • ").append(uncertain).append(" folha(s) duvidosa(s) mantida(s) inteira(s), elegível(is) à ferramenta manual");
            if (failedPages > 0) msg.append(" • ").append(failedPages).append(" pág. sem leitura local confiável, elegível(is) ao OCR manual por regiões");
            msg.append(". Original intacto no tablet.");
        } else if (failedPages > 0 || uncertain > 0) {
            msg.append("A correção local não conseguiu ler este PDF com segurança (")
                .append(failedPages).append(" pág. sem leitura, ")
                .append(uncertain).append(" folha(s) duvidosa(s)). Ele fica elegível à ferramenta manual; nenhum arquivo foi gerado.");
        } else if (complete) {
            msg.append("Nada a corrigir localmente: o PDF já tem texto e nenhuma folha dupla/dúvida pendente. Nenhum arquivo foi gerado.");
            result = "ok";
            manualEligible = false;
        } else {
            msg.append("A correção local não concluiu este PDF; ele fica elegível à ferramenta manual e nenhum arquivo foi gerado.");
        }
        if (!splitMessage.isEmpty() && !splitCreated && hasSpread) {
            msg.append(" ").append(splitMessage);
        }

        // Sem registrar tentativa/marcar pronto aqui: esta é uma geração
        // intermediária do ciclo ou do revisor; quem chama registra o
        // resultado final da melhor versão (parcial nunca vira pronto
        // por uma geração descartada).

        JSObject out = new JSObject();
        out.put("ok", true);
        out.put("created", created);
        out.put("originalPath", absPath);
        out.put("outputPath", outputPath);
        out.put("fileName", outputPath.isEmpty() ? "" : new File(outputPath).getName());
        out.put("originalPages", prevAudit != null ? prevAudit.optInt("pageCount", totalPages) : totalPages);
        out.put("outputPages", totalPages);
        out.put("pagesOcred", pagesOcred);
        out.put("digitalKeptPages", digitalKeptPages);
        out.put("digitalKept", digitalKeptPages);
        out.put("dedupedTextLayerPages", dedupedPages);
        out.put("exemptPages", ocr.optInt("exemptPages", 0));
        out.put("failedPages", failedPages);
        out.put("blankPages", blankPages);
        out.put("splitSourcePages", splitSourcePages);
        out.put("uncertainSpreadPages", uncertain);
        out.put("manualEligible", manualEligible);
        out.put("remainingSpreadSheets", remainingSpreadSheets);
        out.put("textLayerPages", textLayerPages);
        out.put("pagesWithoutText", pagesWithoutText);
        out.put("complete", complete);
        out.put("incompleteReasons", incompleteReasons);
        out.put("pages", totalPages);
        out.put("remainingLandscapePages",
            generatedLandscapePages >= 0 ? generatedLandscapePages : remainingSpreadSheets);
        out.put("ocrFailureReport", ocrFailureReport);
        out.put("sheetReport", sheetReport);
        out.put("firstUncertainSheet", firstUncertainSheet);
        out.put("firstUncertainReason", firstUncertainReason);
        out.put("algorithmAttempted", true);
        // Estágios explícitos do pipeline local (ScanTailor/OCRmyPDF
        // adaptados, sem rasterizar o visual), para a UI/relatório
        // mostrar a ordem real executada no motor.
        JSONArray pipelineStages = new JSONArray();
        pipelineStages.put("1 orientação folha a folha");
        pipelineStages.put("2 divisão só de dupla confirmada (calha+conteúdo)");
        pipelineStages.put("3 deskew fino por perfil de projeção (análise/OCR)");
        pipelineStages.put("4 caixa de conteúdo e margens uniformes pela mediana do livro");
        pipelineStages.put("5 limpeza só-para-OCR (fundo/faixa, contraste local, Sauvola/Wolf)");
        pipelineStages.put("6 OCR local multipassada com consenso e camada invisível");
        out.put("pipelineStages", pipelineStages);
        out.put("layoutAuditVersionSeen",
            prevAudit != null ? prevAudit.optInt("layoutAuditVersion", 0) : 0);
        out.put("layoutAuditOutdated", layoutOutdated);
        out.put("forceSplit", forceSplit);
        out.put("result", result);
        out.put("validated", created);
        out.put("message", msg.toString());
        return out;
    }

    // =========================================================================
    // 5. REVISOR DOS CORRIGIDOS
    // Passada automática SOMENTE sobre PDF já corrigido pelo app (virar
    // duplas, duplas, OCR) — nunca sobre a biblioteca inteira nem sobre o
    // original. Confere página por página o PDF gerado; achando problema,
    // tenta reparar reprocessando a partir do original vinculado (ciclo
    // limitado, parâmetros progressivamente ajustados) e só aceita o
    // reparo se ele melhorar de verdade nas métricas objetivas. Reparo
    // pior ou igual é descartado e o corrigido anterior é mantido. O que
    // não resolver vai para edição manual com folha/motivo em pt-BR.
    // Parcial nunca vira completo: aprovado só sem defeito.
    // =========================================================================

    private static class ReviewStats {
        int pages = 0;
        int landscapePages = 0;
        int slicePages = 0;
        int incoherentPages = 0;
        int rotatedPages = 0;
        int pagesWithoutText = 0;
        int edgeCutPages = 0;
        int grayBandPages = 0;
        int blankPages = 0;
        int textLayerPages = 0;
        int defects = 0;
        int score = 0;
        /** Relatório agrupado por motivo (para a tela). */
        final java.util.List<String> report = new java.util.ArrayList<>();
        /** Detalhe página a página (log/campo separado, teto 200). */
        final java.util.List<String> reportDetail = new java.util.ArrayList<>();
    }

    private static boolean isGeneratedPdfName(String name) {
        if (name == null) return false;
        String low = name.toLowerCase(Locale.ROOT);
        return low.contains("(páginas separadas)")
            || low.contains("(paginas separadas)")
            || low.contains("(corrigido e separado)")
            || low.contains("(texto vertical corrigido)")
            || low.contains("(corrigido por ia)")
            || low.contains("(corrigido)")
            || low.contains("(ocr local)")
            || low.contains("(ocr ia)");
    }

    /** Análise página por página do PDF corrigido (geometria+texto+tinta). */
    private ReviewStats analyzeCorrectedPdf(
        File file, LocalProgressListener listener
    ) throws Exception {
        ensurePdfBoxReady();
        ReviewStats st = new ReviewStats();
        PDDocument doc = null;
        ParcelFileDescriptor pfd = null;
        PdfRenderer renderer = null;
        try {
            doc = PDDocument.load(file, MemoryUsageSetting.setupTempFileOnly());
            int total = doc.getNumberOfPages();
            if (total <= 0) {
                throw new IllegalStateException("PDF corrigido sem páginas legíveis para revisar.");
            }
            st.pages = total;
            pfd = ParcelFileDescriptor.open(file, ParcelFileDescriptor.MODE_READ_ONLY);
            renderer = openPdfRenderer(pfd);

            float[] effW = new float[total];
            float[] effH = new float[total];
            int[] rots = new int[total];
            java.util.List<Float> portraitWidths = new java.util.ArrayList<>();
            for (int i = 0; i < total; i++) {
                PDPage pg = doc.getPage(i);
                PDRectangle box = PdfOrientationAndLayoutHelper.getEffectiveBox(pg);
                int rot = PdfOrientationAndLayoutHelper.normalizeRotation(pg.getRotation());
                boolean swapped = rot == 90 || rot == 270;
                effW[i] = swapped ? box.getHeight() : box.getWidth();
                effH[i] = swapped ? box.getWidth() : box.getHeight();
                rots[i] = rot;
                if (effW[i] <= effH[i] * 1.16f) portraitWidths.add(effW[i]);
            }
            float medianW = medianFloat(portraitWidths);

            // Camada de texto por página numa única passada (sem
            // reprocessar o documento 159 vezes, página a página).
            int[] textChars = countTextCharsPerPage(doc);

            boolean[] blank = new boolean[total];
            for (int i = 0; i < total; i++) {
                checkLocalControls();
                // Progresso em lotes: notificar a cada página de livro
                // grande satura a ponte sem ganho visual.
                if (listener != null && (i % 4 == 0 || i == total - 1)) {
                    listener.onProgress(i + 1, total,
                        "Revisor: conferindo página " + (i + 1) + "/" + total + "...");
                }
                boolean coverSheet = (i == 0 || i == total - 1) && total > 4;
                float ratio = effH[i] > 0f ? effW[i] / effH[i] : 0f;
                java.util.List<String> pageIssues = new java.util.ArrayList<>();
                if (ratio > 1.16f && !coverSheet) {
                    st.landscapePages++;
                    pageIssues.add("página paisagem/dupla restante");
                }
                if (rots[i] != 0) {
                    st.rotatedPages++;
                    pageIssues.add("rotação não normalizada (" + rots[i] + " graus)");
                }
                if (!coverSheet && medianW > 0f && ratio <= 1.16f) {
                    if (effW[i] < medianW * 0.55f || ratio < 0.42f) {
                        st.slicePages++;
                        pageIssues.add("página-fatia estreita demais");
                    } else if (Math.abs(effW[i] - medianW) > medianW * 0.12f) {
                        st.incoherentPages++;
                        pageIssues.add("largura fora da geometria do livro");
                    }
                }

                // 512px basta p/ tinta/borda/faixa e corta ~metade dos
                // bytes do bitmap vs 720px em cada página analisada.
                Bitmap bmp = renderPageBitmap(renderer, i, 512);
                float inkDensity = 0f;
                boolean edgeCut = false;
                boolean grayBand = false;
                boolean imageOnly = false;
                if (bmp != null) {
                    try {
                        float[] inkStats = reviewInkStats(bmp);
                        inkDensity = inkStats[0];
                        edgeCut = inkStats[1] >= 1f;
                        grayBand = inkStats[2] >= 1f;
                        imageOnly = inkStats[3] >= 1f;
                    } finally {
                        bmp.recycle();
                    }
                }
                // Branco/pouquíssima tinta, capa/contracapa e página só
                // de imagem sem texto NÃO são pendência de OCR: não há
                // texto para ler (caso Resenha parcial por capas/brancos).
                blank[i] = inkDensity < 0.0018f;
                if (blank[i]) st.blankPages++;
                if (textChars[i] >= 4) {
                    st.textLayerPages++;
                } else if (!blank[i] && !coverSheet && !imageOnly) {
                    st.pagesWithoutText++;
                    pageIssues.add("sem camada de texto pesquisável (etapa 3 pendente)");
                }
                if (edgeCut && !coverSheet && !blank[i]) {
                    st.edgeCutPages++;
                    pageIssues.add("conteúdo encostando/cortado na borda");
                }
                if (grayBand && !coverSheet && !blank[i]) {
                    st.grayBandPages++;
                    pageIssues.add("faixa cinza de scanner na borda");
                }
                if (!pageIssues.isEmpty()) {
                    for (String issue : pageIssues) {
                        st.reportDetail.add("Página " + (i + 1) + ": " + issue);
                    }
                }
            }
            // Branco indevido: página em branco cercada de páginas com
            // conteúdo (branco de capítulo/folha de rosto é legítimo e
            // só vira aviso; defeito só se for excesso no livro).
            int suspiciousBlank = 0;
            for (int i = 1; i + 1 < total; i++) {
                if (blank[i] && !blank[i - 1] && !blank[i + 1]) suspiciousBlank++;
            }
            if (suspiciousBlank > Math.max(2, total / 10)) {
                st.reportDetail.add("Livro: " + suspiciousBlank
                    + " página(s) em branco entre páginas com conteúdo (branco indevido)");
            } else {
                suspiciousBlank = 0;
            }
            st.defects = st.landscapePages + st.slicePages + st.rotatedPages
                + st.pagesWithoutText + st.edgeCutPages + st.grayBandPages
                + st.incoherentPages + suspiciousBlank;
            st.score = 1000
                - 10 * st.landscapePages
                - 8 * st.slicePages
                - 6 * st.pagesWithoutText
                - 5 * st.edgeCutPages
                - 3 * st.grayBandPages
                - 4 * st.rotatedPages
                - 2 * st.incoherentPages
                - suspiciousBlank;
            st.report.addAll(groupReportLines(st.reportDetail));
            return st;
        } finally {
            if (renderer != null) try { renderer.close(); } catch (Exception ignored) {}
            if (pfd != null) try { pfd.close(); } catch (Exception ignored) {}
            closeQuietly(doc);
        }
    }

    /**
     * Estatísticas de tinta da página renderizada, amostradas:
     * [0]=densidade de tinta; [1]=1 se há evidência de CORTE real;
     * [2]=1 se há faixa de scanner de fato; [3]=1 se a página
     * parece só imagem (tinta contínua, sem linhas de texto).
     *
     * Calibração v2 com evidência dos arquivos reais do Fabio
     * (simulação página a página sobre os PDFs gerados, 512px):
     * Monarquia separada boa (170 págs., só capas paisagem) acusava
     * 46 "cortado na borda" + 12 "faixa cinza" no aparelho (38+12 na
     * simulação do critério anterior) e a Resenha boa separada
     * (52 págs.) também era reprovada — falso positivo persistente
     * que mandava livro bom para refaz/manual. Inspeção das páginas
     * acusadas: margem estreita legítima, fatia fina da página
     * vizinha separada do bloco de texto por vale branco, sombra de
     * lombada em gradiente (média de coluna 80-170 subindo para
     * dentro) e papel amarelado. Nada disso é defeito.
     * - CORTE real exige, ao mesmo tempo: tinta ESCURA de texto
     *   (lum<110; sombra cinza 140-170 não conta) na faixa extrema,
     *   cobertura de linhas entre 16% e 75% (muitas linhas
     *   truncadas com respiro; lombada ~100%, número de página
     *   ~0), perfil interno (1-4%) com densidade de texto e NENHUM
     *   vale branco (coluna/linha com tinta <=0,6%) nos 7% externos
     *   separando a tinta da borda do bloco principal — havendo
     *   vale, é fatia da vizinha/sombra, não texto cortado
     *   (caixa de conteúdo estilo ScanTailor: defeito é o bloco
     *   principal encostar truncado na borda).
     * - FAIXA de scanner só se MUITO escura (média <=72), larga
     *   (>=2,5%), uniforme (desvio <=22, variação das médias <=30)
     *   e com fronteira interna brusca (salto >=45 para a margem):
     *   sombra de lombada é gradiente médio 80-170 e papel
     *   amarelado/faixa leve não contam. Faixa preta de scanner
     *   continua defeito.
     * - Só imagem: tinta em bloco contínuo (muitas linhas seguidas
     *   com tinta, poucas bandas de linha de texto) sem camada de
     *   texto não é pendência de OCR.
     * Validação simulada: Monarquia 170 -> 0 corte + 0 faixa;
     * Resenha boa 52 -> 0+0; sintéticos de corte real e faixa preta
     * detectados; sombra/fatia da vizinha não acusados.
     */
    private static float[] reviewInkStats(Bitmap bmp) {
        int w = bmp.getWidth();
        int h = bmp.getHeight();
        int step = 2;
        int cols = Math.max(1, (w + step - 1) / step);
        int rows = Math.max(1, (h + step - 1) / step);
        int[] hist = new int[256];
        int sampled = 0;
        int ink = 0;
        double[] colSum = new double[cols];
        double[] colSumSq = new double[cols];
        int[] colCount = new int[cols];
        int[] colDarkInk = new int[cols];
        double[] rowSum = new double[rows];
        double[] rowSumSq = new double[rows];
        int[] rowCount = new int[rows];
        int[] rowInk = new int[rows];
        int[] rowDarkInk = new int[rows];
        int edgeX = Math.max(1, Math.round(w * 0.004f));
        int edgeY = Math.max(1, Math.round(h * 0.004f));
        boolean[][] edgeRowHit = new boolean[2][rows];
        boolean[][] edgeColHit = new boolean[2][cols];
        for (int y = 0, ry = 0; y < h; y += step, ry++) {
            for (int x = 0, cx = 0; x < w; x += step, cx++) {
                int px = bmp.getPixel(x, y);
                int lum = ((Color.red(px) * 299) + (Color.green(px) * 587)
                    + (Color.blue(px) * 114)) / 1000;
                hist[Math.max(0, Math.min(255, lum))]++;
                sampled++;
                if (lum < 155) {
                    ink++;
                    rowInk[ry]++;
                }
                boolean darkInk = lum < 110;
                if (darkInk) {
                    colDarkInk[cx]++;
                    rowDarkInk[ry]++;
                    if (x < edgeX) edgeRowHit[0][ry] = true;
                    if (x >= w - edgeX) edgeRowHit[1][ry] = true;
                    if (x > w * 0.15f && x < w * 0.85f) {
                        if (y < edgeY) edgeColHit[0][cx] = true;
                        if (y >= h - edgeY) edgeColHit[1][cx] = true;
                    }
                }
                colSum[cx] += lum;
                colSumSq[cx] += (double) lum * (double) lum;
                colCount[cx]++;
                rowSum[ry] += lum;
                rowSumSq[ry] += (double) lum * (double) lum;
                rowCount[ry]++;
            }
        }
        int paper = 255;
        long target = Math.round(sampled * 0.90d);
        long acc = 0;
        for (int i = 0; i < 256; i++) {
            acc += hist[i];
            if (acc >= target) { paper = i; break; }
        }
        float inkDensity = sampled > 0 ? (float) ink / (float) sampled : 0f;

        // Corte real (v2): ver calibração no javadoc acima.
        boolean edgeCut = false;
        for (int side = 0; side < 4 && !edgeCut; side++) {
            int hitTotal = side < 2 ? rows : cols;
            int hitCount = 0;
            for (int k = 0; k < hitTotal; k++) {
                boolean hit = side < 2
                    ? edgeRowHit[side][k] : edgeColHit[side - 2][k];
                if (hit) hitCount++;
            }
            float coverage = hitTotal > 0
                ? (float) hitCount / (float) hitTotal : 0f;
            if (coverage < 0.16f || coverage > 0.75f) continue;
            int profLen = side < 2 ? cols : rows;
            float[] prof = new float[profLen];
            for (int k = 0; k < profLen; k++) {
                int idx = (side == 1 || side == 3) ? (profLen - 1 - k) : k;
                if (side < 2) {
                    prof[k] = colCount[idx] > 0
                        ? (float) colDarkInk[idx] / (float) colCount[idx]
                        : 0f;
                } else {
                    prof[k] = rowCount[idx] > 0
                        ? (float) rowDarkInk[idx] / (float) rowCount[idx]
                        : 0f;
                }
            }
            if (profLen == 0 || prof[0] <= 0.05f) continue;
            int outer = Math.max(2, (int) (profLen * 0.07f));
            boolean valleySeparates = false;
            for (int k = 1; k < outer && k < profLen; k++) {
                if (prof[k] <= 0.006f) {
                    int beyondEnd = Math.min(profLen,
                        outer + Math.max(2, (int) (profLen * 0.05f)));
                    for (int b = k; b < beyondEnd; b++) {
                        if (prof[b] > 0.02f) {
                            valleySeparates = true;
                            break;
                        }
                    }
                    if (valleySeparates) break;
                }
            }
            if (valleySeparates) continue;
            int innerFrom = Math.max(1, (int) (profLen * 0.01f));
            int innerTo = Math.max(innerFrom + 1,
                Math.min(profLen, (int) (profLen * 0.04f)));
            float innerSum = 0f;
            for (int k = innerFrom; k < innerTo; k++) innerSum += prof[k];
            float innerMean = innerSum / (float) (innerTo - innerFrom);
            if (innerMean > 0.01f && innerMean <= 0.45f) {
                edgeCut = true;
            }
        }

        // Faixa de scanner de fato (v2): muito escura, uniforme,
        // fronteira brusca. Sombra de lombada/papel amarelado fora.
        boolean grayBand = false;
        if (paper >= 170) {
            for (int axis = 0; axis < 2 && !grayBand; axis++) {
                int total = axis == 0 ? cols : rows;
                int minRun = Math.max(3, Math.round(total * 0.025f));
                int maxRun = Math.max(1,
                    Math.round(total * (axis == 0 ? 0.20f : 0.12f)));
                for (int dir = 0; dir < 2 && !grayBand; dir++) {
                    int run = 0;
                    double minMean = Double.MAX_VALUE;
                    double maxMean = -1d;
                    double lastMean = 0d;
                    for (int k = 0; k < maxRun; k++) {
                        int idx = dir == 0 ? k : (total - 1 - k);
                        int n = Math.max(1,
                            axis == 0 ? colCount[idx] : rowCount[idx]);
                        double mean = (axis == 0 ? colSum[idx]
                            : rowSum[idx]) / n;
                        double var = Math.max(0d,
                            (axis == 0 ? colSumSq[idx] : rowSumSq[idx]) / n
                                - mean * mean);
                        double std = Math.sqrt(var);
                        if (mean > 72d || std > 22d) break;
                        run++;
                        lastMean = mean;
                        if (mean < minMean) minMean = mean;
                        if (mean > maxMean) maxMean = mean;
                    }
                    if (run < minRun || run >= total) continue;
                    int nextIdx = dir == 0 ? run : (total - 1 - run);
                    int nn = Math.max(1,
                        axis == 0 ? colCount[nextIdx] : rowCount[nextIdx]);
                    double nextMean = (axis == 0 ? colSum[nextIdx]
                        : rowSum[nextIdx]) / nn;
                    if (nextMean >= lastMean + 45d
                        && maxMean - minMean <= 30d) {
                        grayBand = true;
                    }
                }
            }
        }

        // Só imagem: bloco contínuo de tinta sem bandas de linha.
        boolean imageOnly = false;
        if (inkDensity >= 0.02f) {
            int inkRows = 0;
            int lineBands = 0;
            boolean inBand = false;
            int longestRun = 0;
            int run = 0;
            for (int ry = 0; ry < rows; ry++) {
                float rowFrac = rowCount[ry] > 0
                    ? (float) rowInk[ry] / (float) rowCount[ry] : 0f;
                boolean hasInk = rowFrac > 0.08f;
                if (hasInk) {
                    inkRows++;
                    run++;
                    longestRun = Math.max(longestRun, run);
                    if (!inBand) { lineBands++; inBand = true; }
                } else {
                    run = 0;
                    inBand = false;
                }
            }
            float inkRowFrac = rows > 0 ? (float) inkRows / (float) rows : 0f;
            float longestFrac = rows > 0
                ? (float) longestRun / (float) rows : 0f;
            imageOnly = lineBands <= 3 && longestFrac >= 0.30f
                && inkRowFrac >= 0.35f;
        }
        return new float[] {
            inkDensity, edgeCut ? 1f : 0f, grayBand ? 1f : 0f,
            imageOnly ? 1f : 0f
        };
    }

    private static void copyFileBytes(File from, File to) throws Exception {
        java.io.InputStream in = new java.io.FileInputStream(from);
        try {
            java.io.OutputStream out = new java.io.FileOutputStream(to);
            try {
                byte[] buf = new byte[65536];
                int n;
                while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
            } finally {
                out.close();
            }
        } finally {
            in.close();
        }
    }

    /**
     * Revisa um livro já corrigido e tenta reparar o que achar.
     * {@code originalPath} é o original vinculado (pode ser vazio: aí só
     * repara falta de texto com OCR sobre o próprio corrigido e o resto
     * vai para o manual). Nunca altera o original; nunca piora um
     * corrigido aceitável (reparo só entra se melhorar a pontuação sem
     * piorar paisagem/sem-texto; senão é descartado).
     */
    public JSObject reviewCorrectedPdf(
        String correctedPath,
        String originalPath,
        boolean rightToLeft,
        String customOutputDir,
        LocalProgressListener listener
    ) throws Exception {
        heavyPdfLock.lock();
        try {
            return reviewCorrectedPdfLocked(
                correctedPath, originalPath, rightToLeft, customOutputDir, listener);
        } finally {
            heavyPdfLock.unlock();
        }
    }

    private JSObject reviewCorrectedPdfLocked(
        String correctedPath,
        String originalPath,
        boolean rightToLeft,
        String customOutputDir,
        LocalProgressListener listener
    ) throws Exception {
        ensurePdfBoxReady();
        resetLocalCorrectionControls();
        resetRepairGuidance();
        File corrected = requirePdfFile(correctedPath);
        File original = null;
        if (originalPath != null && !originalPath.trim().isEmpty()) {
            File cand = LibraryCatalogDb.resolveReadableFile(originalPath.trim());
            if (cand != null && cand.exists() && cand.isFile()
                && !cand.getCanonicalPath().equals(corrected.getCanonicalPath())) {
                original = cand;
            }
        }
        int prevPrio = setLowPriority();
        try {
            ReviewStats before = analyzeCorrectedPdf(corrected, listener);
            ReviewStats after = before;
            boolean repaired = false;
            boolean interrupted = false;
            int attemptsUsed = 0;
            java.util.List<String> attemptNotes = new java.util.ArrayList<>();
            JSONArray deletionFailures = new JSONArray();

            if (before.defects > 0) {
                File bestFile = null;
                ReviewStats bestStats = null;
                // Tentativas 1-2: reprocessar do original vinculado com
                // parâmetros guiados pela análise (uma geração por
                // tentativa, sem aninhar o ciclo da correção local).
                // Tentativa 3: OCR sobre o próprio corrigido, quando o
                // defeito é falta de camada de texto. Mantém a melhor
                // versão sem piorar paisagem/sem-texto/fatia; tentativa
                // que não melhora encerra (salvo pular para o OCR quando
                // falta texto). Parar do usuário mantém a melhor até ali.
                for (int attempt = 1; attempt <= 3; attempt++) {
                    if (attempt <= 2 && original == null) continue;
                    if (attempt == 3 && before.pagesWithoutText == 0
                        && (bestStats == null || bestStats.pagesWithoutText == 0)) continue;
                    if (isMemoryTightForHeavyPass()) {
                        attemptNotes.add("Tentativa " + (attemptsUsed + 1)
                            + ": " + MEMORY_SKIP_NOTE + ".");
                        break;
                    }
                    attemptsUsed++;
                    File candidate = null;
                    ReviewStats baseStats = bestStats != null ? bestStats : before;
                    String adjustment = applyRepairGuidance(
                        baseStats, baseStats.landscapePages,
                        baseStats.pagesWithoutText,
                        baseStats.landscapePages > 0,
                        Math.min(2, attempt));
                    try {
                        if (listener != null) {
                            listener.onProgress(0, Math.max(1, before.pages),
                                "Revisor: tentativa de reparo " + attempt + " de 3...");
                        }
                        if (attempt <= 2) {
                            JSObject res;
                            try {
                                res = correctPdfLocallyOnce(original.getAbsolutePath(),
                                    rightToLeft, customOutputDir, listener);
                            } finally {
                                resetRepairGuidance();
                            }
                            if (res != null && res.optBoolean("created", false)) {
                                String outPath = res.optString("outputPath", "");
                                if (!outPath.isEmpty()
                                    && !new File(outPath).getCanonicalPath()
                                        .equals(corrected.getCanonicalPath())) {
                                    candidate = new File(outPath);
                                }
                            }
                        } else {
                            JSObject res;
                            try {
                                res = createLocalOcrLayerPdf(corrected,
                                    customOutputDir, " (OCR Local)", null, listener);
                            } finally {
                                resetRepairGuidance();
                            }
                            if (res != null && res.optBoolean("created", false)) {
                                String outPath = res.optString("outputPath", "");
                                if (!outPath.isEmpty()) candidate = new File(outPath);
                            }
                        }
                        if (candidate == null || !candidate.exists()) {
                            attemptNotes.add("Tentativa " + attemptsUsed
                                + ": análise achou " + defectSummaryPtBr(baseStats)
                                + "; ajuste aplicado (" + adjustment
                                + "); reparo não gerou PDF novo");
                            continue;
                        }
                        ReviewStats candStats = analyzeCorrectedPdf(candidate, listener);
                        boolean better = isBetterCandidate(
                            baseStats.score, baseStats.landscapePages,
                            baseStats.pagesWithoutText, baseStats.slicePages,
                            candStats.score, candStats.landscapePages,
                            candStats.pagesWithoutText, candStats.slicePages);
                        attemptNotes.add("Tentativa " + attemptsUsed
                            + ": análise achou " + defectSummaryPtBr(baseStats)
                            + "; ajuste aplicado (" + adjustment
                            + "); resultado: " + defectSummaryPtBr(candStats)
                            + " (pontuação " + candStats.score
                            + ", antes " + before.score + "); "
                            + (better
                                ? "melhorou e virou a melhor versão até ali"
                                : "não melhorou a melhor versão até ali e foi descartada"));
                        if (better) {
                            if (bestFile != null) {
                                deleteGeneratedIntermediate(bestFile, corrected,
                                    deletionFailures);
                            }
                            bestFile = candidate;
                            bestStats = candStats;
                            if (bestStats.defects == 0) break;
                        } else {
                            deleteGeneratedIntermediate(candidate, corrected,
                                deletionFailures);
                            // Não melhorou: encerra, salvo ainda caber a
                            // tentativa de OCR por falta de texto.
                            if (attempt == 1 && baseStats.pagesWithoutText > 0) {
                                attempt = 2;
                                continue;
                            }
                            break;
                        }
                    } catch (Throwable attemptErr) {
                        if (attemptErr instanceof OutOfMemoryError) System.gc();
                        resetRepairGuidance();
                        String errMsg = userFacingMessage(attemptErr,
                            "reparo não concluiu nesta tentativa");
                        attemptNotes.add("Tentativa " + attemptsUsed
                            + ": análise achou " + defectSummaryPtBr(baseStats)
                            + "; ajuste aplicado (" + adjustment + "); " + errMsg);
                        if (candidate != null && candidate.exists()) {
                            deleteGeneratedIntermediate(candidate, corrected,
                                deletionFailures);
                        }
                        if (errMsg.startsWith("LOCAL_STOPPED")
                            || (attemptErr.getMessage() != null
                                && attemptErr.getMessage().startsWith("LOCAL_STOPPED"))) {
                            interrupted = true;
                            break;
                        }
                    }
                }

                boolean improves = bestFile != null && bestStats != null
                    && isBetterCandidate(
                        before.score, before.landscapePages,
                        before.pagesWithoutText, before.slicePages,
                        bestStats.score, bestStats.landscapePages,
                        bestStats.pagesWithoutText, bestStats.slicePages);
                if (improves) {
                    // Substitui o conteúdo do corrigido mantendo nome e
                    // registro; o anterior fica em backup até concluir.
                    File parent = corrected.getParentFile();
                    File backup = new File(parent,
                        ".tmp-revisor-backup-" + System.currentTimeMillis() + ".pdf");
                    copyFileBytes(corrected, backup);
                    try {
                        copyFileBytes(bestFile, corrected);
                        // Candidato já foi analisado página a página e a
                        // cópia é byte a byte do mesmo arquivo: reusar as
                        // estatísticas dele em vez de reanalisar o livro
                        // inteiro outra vez (era mais uma passada completa
                        // de render+texto em livro de 159 págs.). Confere
                        // só o tamanho copiado; divergiu, restaura.
                        if (corrected.length() != bestFile.length()) {
                            copyFileBytes(backup, corrected);
                            after = before;
                            attemptNotes.add("Reparo descartado: cópia do reparo não conferiu; o corrigido anterior foi mantido");
                        } else {
                            after = bestStats;
                            repaired = true;
                        }
                    } catch (Throwable replaceErr) {
                        if (replaceErr instanceof OutOfMemoryError) System.gc();
                        try { copyFileBytes(backup, corrected); } catch (Throwable ignored) {}
                        after = before;
                        attemptNotes.add("Reparo descartado: "
                            + userFacingMessage(replaceErr,
                                "não foi possível aplicar o reparo; o corrigido anterior foi mantido"));
                    } finally {
                        try { backup.delete(); } catch (Exception ignored) {}
                        deleteGeneratedIntermediate(bestFile, corrected,
                            deletionFailures);
                    }
                } else if (bestFile != null) {
                    attemptNotes.add("Reparo descartado: não melhorou o corrigido anterior, que foi mantido");
                    deleteGeneratedIntermediate(bestFile, corrected,
                        deletionFailures);
                }
            }

            boolean approved = after.defects == 0;
            StringBuilder msg = new StringBuilder();
            if (approved && repaired) {
                msg.append("Revisor: problemas encontrados e reparados automaticamente; livro corrigido aprovado na revisão.");
            } else if (approved) {
                msg.append("Revisor: livro corrigido aprovado, sem defeitos nas páginas conferidas.");
            } else if (repaired) {
                msg.append("Revisor: reparo parcial aplicado (melhorou, mas ainda há pendência); não é livro pronto. Restam ")
                    .append(after.defects).append(" defeito(s) para edição manual.");
            } else {
                msg.append("Revisor: o corrigido ainda tem ")
                    .append(after.defects)
                    .append(" defeito(s) e o reparo automático não resolveu; elegível à edição manual. Não é livro pronto.");
            }
            if (attemptsUsed > 0) {
                msg.append(" Tentativas de reparo: ").append(attemptsUsed).append(".");
            }
            if (interrupted) {
                msg.append(" Revisão interrompida pelo usuário; mantida a melhor versão até ali.");
            }
            if (deletionFailures.length() > 0) {
                msg.append(" Atenção: ").append(deletionFailures.length())
                    .append(" versão(ões) intermediária(s) do revisor não puderam ser excluídas (ver relatório).");
            }
            msg.append(" Original intacto no tablet.");
            if (original != null && attemptsUsed > 0) {
                cacheDb.recordLocalCorrectionAttempt(
                    original.getAbsolutePath(),
                    approved ? "ok" : (repaired ? "partial" : "uncertain"),
                    !approved, msg.toString());
                if (approved) {
                    markPdfAuditStatus(original.getAbsolutePath(),
                        "ocr_cached", msg.toString(), true, true);
                }
            }

            JSObject out = new JSObject();
            out.put("ok", true);
            out.put("approved", approved);
            out.put("repaired", repaired);
            out.put("manualEligible", !approved);
            out.put("complete", approved);
            out.put("partial", !approved);
            out.put("created", repaired);
            out.put("outputPath", corrected.getAbsolutePath());
            out.put("originalPath", original != null ? original.getAbsolutePath() : "");
            out.put("attemptsUsed", attemptsUsed);
            out.put("score", after.score);
            out.put("defects", after.defects);
            out.put("keptPreviousBetter", !repaired && attemptsUsed > 0);
            out.put("scoreBefore", before.score);
            out.put("scoreAfter", after.score);
            out.put("defectsBefore", before.defects);
            out.put("defectsAfter", after.defects);
            out.put("pages", after.pages);
            out.put("remainingLandscapePages", after.landscapePages);
            out.put("remainingSpreadSheets", after.landscapePages);
            out.put("slicePages", after.slicePages);
            out.put("incoherentGeometryPages", after.incoherentPages);
            out.put("edgeCutPages", after.edgeCutPages);
            out.put("grayBandPages", after.grayBandPages);
            out.put("blankPages", after.blankPages);
            out.put("textLayerPages", after.textLayerPages);
            out.put("pagesWithoutText", after.pagesWithoutText);
            // Relatório agrupado por motivo p/ a tela; detalhe página
            // a página em campo separado (log), sem parede de texto.
            JSONArray report = new JSONArray();
            for (String line : after.report) report.put(line);
            out.put("reviewReport", report);
            out.put("sheetReport", report);
            out.put("reviewReportDetail", detailReportArray(after.reportDetail));
            out.put("sheetReportDetail", detailReportArray(after.reportDetail));
            JSONArray attemptsArr = new JSONArray();
            for (String line : attemptNotes) attemptsArr.put(line);
            out.put("attemptsReport", attemptsArr);
            // Substituir anteriores já registradas é do plugin.
            out.put("replacedPreviousCount", 0);
            out.put("previousDeletionFailures", deletionFailures);
            JSONArray reviewReasons = new JSONArray();
            if (!approved) {
                reviewReasons.put(after.defects + " defeito(s) restante(s): "
                    + defectSummaryPtBr(after));
            }
            out.put("incompleteReasons", reviewReasons);
            out.put("message", msg.toString());
            return out;
        } finally {
            resetRepairGuidance();
            restorePriority(prevPrio);
        }
    }

    /**
     * Gera PDF com camada de texto invisível sobre as páginas originais.
     * `suffix == null`: grava sobre o próprio arquivo gerado (separado),
     * via temporário validado. `regionsByPage != null`: OCR só nas regiões
     * marcadas (ferramenta manual). Página com texto digital bom NUNCA
     * recebe OCR por cima — nem local, nem manual, nem IA — e camada
     * invisível duplicada de geração anterior é removida ao regerar.
     */
    private JSObject createLocalOcrLayerPdf(
        File srcFile,
        String customOutputDir,
        String suffix,
        java.util.Map<Integer, List<float[]>> regionsByPage,
        LocalProgressListener listener
    ) throws Exception {
        ensurePdfBoxReady();
        int prevPrio = setLowPriority();
        PDDocument srcDoc = null;
        PDDocument outDoc = null;
        ParcelFileDescriptor pfd = null;
        PdfRenderer renderer = null;
        File tempFile = null;
        try {
            srcDoc = PDDocument.load(srcFile, MemoryUsageSetting.setupTempFileOnly());
            int totalPages = srcDoc.getNumberOfPages();
            if (totalPages <= 0) throw new IllegalStateException("PDF sem páginas legíveis.");
            pfd = ParcelFileDescriptor.open(srcFile, ParcelFileDescriptor.MODE_READ_ONLY);
            renderer = openPdfRenderer(pfd);

            outDoc = new PDDocument(MemoryUsageSetting.setupTempFileOnly());
            PDFont layerFont = loadLayerFont(outDoc);
            int pagesOcred = 0;
            int failedPages = 0;
            int digitalKept = 0;
            int blankPages = 0;
            int exemptPages = 0;
            int dedupedPages = 0;
            int skippedDigitalPages = 0;
            // Detecção digital independente de boxes, 1 passada p/ o
            // livro todo (a antiga, página a página via boxes, deixava
            // metade gerada com nativo parecer sem texto e o OCR
            // empilhava camada sobre o nativo: texto duplicado).
            DigitalPageInfo[] digitalInfos = assessDigitalPages(srcDoc);
            java.util.List<String> ocrFailureReport = new java.util.ArrayList<>();

            for (int i = 0; i < totalPages; i++) {
                checkLocalControls();
                if (listener != null) {
                    listener.onProgress(i + 1, totalPages,
                        "OCR local: página " + (i + 1) + "/" + totalPages + "...");
                }
                PDPage srcPage = srcDoc.getPage(i);
                PDPage outPage = outDoc.importPage(srcPage);
                // Regerando de corrigido com camada duplicada: remove o
                // invisível empilhado, mantendo nativo/visual intactos.
                if (dedupeInvisibleTextLayers(outPage) > 0) dedupedPages++;

                List<float[]> regions = regionsByPage != null ? regionsByPage.get(i) : null;
                boolean manualRegions = regions != null && !regions.isEmpty();
                DigitalPageInfo digitalInfo = i < digitalInfos.length
                    ? digitalInfos[i] : new DigitalPageInfo();
                boolean coverPage = (i == 0 || i == totalPages - 1)
                    && totalPages > 4;
                if (digitalInfo.isGood()) {
                    digitalKept++;
                    if (manualRegions) skippedDigitalPages++;
                    continue; // já pesquisável: nunca OCR por cima
                }
                if (digitalInfo.isSparseReal()) {
                    // Título/capa com pouco texto real: só OCR se houver
                    // tinta de corpo escaneado além do texto digital
                    // (cabeçalho digital + corpo em imagem precisa OCR).
                    float inkDensity = pageInkDensity(renderer, i);
                    if (coverPage || inkDensity < 0.02f
                        || digitalInfo.insideNonSpace >= inkDensity * 6000f) {
                        digitalKept++;
                        if (manualRegions) skippedDigitalPages++;
                        continue;
                    }
                }
                if (regionsByPage != null && !manualRegions) {
                    // Manual: página não marcada é copiada como está;
                    // sem texto digital bom ela não vira falha aqui.
                    if (digitalInfo.insideNonSpace >= 4) digitalKept++;
                    continue;
                }

                List<PdfOrientationAndLayoutHelper.TextBox> boxes = new ArrayList<>();
                String pageOcrError = "";
                if (manualRegions) {
                    for (float[] r : regions) {
                        boxes.addAll(ocrRegionBoxes(renderer, i, r));
                    }
                } else {
                    int ocrWidth = repairStrongerOcr
                        ? (repairAttempt >= 2 ? 2400 : 2200)
                        : (repairAttempt >= 2 ? 2200
                            : (repairAttempt == 1 ? 1900 : 1600));
                    Bitmap bmp = renderPageBitmap(renderer, i, ocrWidth);
                    OcrPageResult res;
                    try {
                        res = bmp != null ? ocrBitmapMultiPass(bmp) : new OcrPageResult();
                    } finally {
                        // Libera o bitmap da 1ª passada ANTES de renderizar
                        // o maior da 2ª: os dois vivos + cópias do ML Kit
                        // eram o pico de memória do OCR.
                        if (bmp != null) bmp.recycle();
                    }
                    if (res.letters < MIN_VALID_OCR_ALNUM
                        && !isMemoryTightForHeavyPass()) {
                        // Segunda passada em maior resolução antes de
                        // declarar a página sem leitura (etapa 3 não
                        // pode falhar em silêncio nem desistir cedo) —
                        // pulada com memória apertada, relatada na falha.
                        Bitmap big = renderPageBitmap(renderer, i,
                            repairStrongerOcr ? 2600 : 2400);
                        if (big != null) {
                            try {
                                OcrPageResult retry = ocrBitmapMultiPass(big);
                                if (retry.letters > res.letters) res = retry;
                            } finally {
                                big.recycle();
                            }
                        }
                    }
                    boxes = res.boxes;
                    pageOcrError = res.error;
                    if (res.letters < MIN_VALID_OCR_ALNUM) {
                        // Reaproveita texto já salvo localmente (OCR/IA
                        // anterior) só como reserva, sem enviar nada.
                        List<PdfOrientationAndLayoutHelper.TextBox> cached =
                            cachedBoxesForPage(srcFile, i + 1);
                        if (countBoxesLetters(cached) > res.letters) boxes = cached;
                    }
                }

                if (countBoxesLetters(boxes) >= 4) {
                    addInvisibleTextLayer(outDoc, outPage, boxes, layerFont);
                    pagesOcred++;
                    cacheDb.putCachedPage(srcFile.getAbsolutePath(), srcFile.lastModified(),
                        i + 1, "ocr", normalizeText(
                            PdfOrientationAndLayoutHelper.joinBoxesToPlainText(
                                PdfOrientationAndLayoutHelper.reorderBoxesInReadingOrder(boxes))),
                        serializeBoxes(boxes).toString());
                } else if (!manualRegions && isExemptNoTextPage(renderer, i, coverPage)) {
                    // Capa/contracapa, branco/pouca tinta ou só imagem:
                    // sem texto para ler não é falha nem pendência.
                    blankPages++;
                    exemptPages++;
                } else if (manualRegions || pageHasInk(renderer, i)) {
                    failedPages++;
                    if (ocrFailureReport.size() < 200) {
                        ocrFailureReport.add("Página " + (i + 1) + ": "
                            + (manualRegions
                                ? "OCR local não leu as regiões marcadas com segurança"
                                : "página com conteúdo visual sem leitura local confiável")
                            + (pageOcrError.isEmpty() ? "" : " (" + pageOcrError + ")")
                            + " — elegível ao OCR manual por regiões");
                    }
                } else {
                    blankPages++;
                }
            }

            JSObject out = new JSObject();
            out.put("ok", true);
            out.put("pages", totalPages);
            out.put("totalPages", totalPages);
            out.put("pagesOcred", pagesOcred);
            out.put("failedPages", failedPages);
            out.put("digitalKeptPages", digitalKept);
            out.put("blankPages", blankPages);
            out.put("pagesOcredOrDigital", pagesOcred + digitalKept);
            out.put("digitalKept", digitalKept);
            out.put("skippedDigitalPages", skippedDigitalPages);
            out.put("dedupedTextLayerPages", dedupedPages);
            out.put("exemptPages", exemptPages);
            out.put("ocrFailureReport", new JSONArray(ocrFailureReport));
            // Sem arquivo novo, a camada existente é a digital já presente.
            out.put("textLayerPages", digitalKept);
            out.put("pagesWithoutText", Math.max(0, totalPages - digitalKept));
            out.put("complete", failedPages == 0);

            if (pagesOcred == 0 && dedupedPages == 0) {
                out.put("created", false);
                out.put("outputPath", "");
                out.put("message", failedPages > 0
                    ? "OCR local não leu nenhuma página com segurança; nenhum arquivo foi gerado."
                    : (skippedDigitalPages > 0
                        ? "As páginas marcadas já têm texto digital bom; nenhum OCR foi aplicado por cima para não duplicar a camada."
                        : "Todas as páginas já têm texto; nenhuma camada nova foi necessária."));
                return out;
            }

            File outDir = suffix == null
                ? (srcFile.getParentFile() != null
                    ? srcFile.getParentFile() : resolveSafeOutputDir(customOutputDir))
                : resolveSafeOutputDir(customOutputDir);
            File outFile = suffix == null
                ? srcFile
                : buildUniqueOutputFile(outDir, srcFile.getName(), suffix);
            tempFile = new File(outDir, ".tmp-ocr-local-" + System.currentTimeMillis() + "-" + outFile.getName());
            outDoc.save(tempFile);
            // Etapa 3 sobre as páginas GERADAS, com prova: a camada tem
            // que ser extraível nas páginas OCRizadas + digitais mantidas.
            GeneratedPdfStats ocrStats = validateGeneratedPdf(
                tempFile, totalPages, pagesOcred + digitalKept);
            if (outFile.exists() && suffix == null) {
                // Arquivo gerado pelo app (separado): substituição atômica
                // pelo temporário já validado, mantendo o mesmo nome.
                File backup = new File(outDir, ".tmp-ocr-backup-" + System.currentTimeMillis() + ".pdf");
                if (!outFile.renameTo(backup)) {
                    throw new IllegalStateException("Não foi possível atualizar o PDF gerado com a camada de OCR. O arquivo anterior foi preservado.");
                }
                if (!tempFile.renameTo(outFile)) {
                    backup.renameTo(outFile);
                    throw new IllegalStateException("Não foi possível concluir a camada de OCR no PDF gerado. O arquivo anterior foi preservado.");
                }
                backup.delete();
            } else if (!tempFile.renameTo(outFile)) {
                throw new IllegalStateException("O PDF com OCR local foi validado, mas não foi possível movê-lo para o nome final na pasta de destino.");
            }
            tempFile = null;
            out.put("created", true);
            out.put("outputPath", outFile.getAbsolutePath());
            out.put("fileName", outFile.getName());
            out.put("textLayerPages", ocrStats.textLayerPages);
            out.put("pagesWithoutText", ocrStats.pagesWithoutText);
            out.put("remainingLandscapePages", ocrStats.remainingLandscapePages);
            out.put("nonZeroRotationPages", ocrStats.nonZeroRotationPages);
            out.put("message", (pagesOcred > 0
                    ? "OCR local aplicado em " + pagesOcred + " pág. com camada invisível sobre o visual original."
                    : "Nenhuma camada nova de OCR foi necessária.")
                + (digitalKept > 0
                    ? " " + digitalKept + " pág. com texto digital bom mantida(s) sem OCR por cima."
                    : "")
                + (dedupedPages > 0
                    ? " Camada de texto duplicada removida em " + dedupedPages + " pág."
                    : "")
                + (failedPages > 0
                    ? " " + failedPages + " pág. sem leitura local confiável (ver relatório por página)."
                    : ""));
            return out;
        } catch (Throwable t) {
            if (tempFile != null && tempFile.exists()) {
                try { tempFile.delete(); } catch (Exception ignored) {}
            }
            throw new IllegalStateException(userFacingMessage(t,
                "Não foi possível concluir o OCR local deste PDF. Nenhum arquivo parcial foi entregue e o original não foi alterado."));
        } finally {
            if (renderer != null) try { renderer.close(); } catch (Exception ignored) {}
            if (pfd != null) try { pfd.close(); } catch (Exception ignored) {}
            closeQuietly(outDoc);
            closeQuietly(srcDoc);
            restorePriority(prevPrio);
        }
    }

    /**
     * Contrato manual — duplas: aplica exatamente o recorte/giro/separação
     * marcados pelo usuário, folha a folha. `specsJson`: lista de
     * {pageIndex (0-based), mode:"rotated"|"spread", crop:{x,y,w,h}
     * normalizado 0-1 na folha como exibida, gutterX normalizado dentro do
     * crop, rotateDirection:"cw"|"ccw"|null, topHalf:"left"|"right"|null}.
     * Folhas não marcadas são copiadas inteiras, sem girar/cortar.
     */
    public JSObject applyManualSpreadFix(
        String rawPath,
        String specsJson,
        boolean rightToLeft,
        String customOutputDir,
        LocalProgressListener listener
    ) throws Exception {
        heavyPdfLock.lock();
        try {
            return applyManualSpreadFixLocked(rawPath, specsJson, rightToLeft, customOutputDir, listener);
        } finally {
            heavyPdfLock.unlock();
        }
    }

    private JSObject applyManualSpreadFixLocked(
        String rawPath,
        String specsJson,
        boolean rightToLeft,
        String customOutputDir,
        LocalProgressListener listener
    ) throws Exception {
        ensurePdfBoxReady();
        resetLocalCorrectionControls();
        resetRepairGuidance();
        File srcFile = requirePdfFile(rawPath);
        JSONArray specs;
        try {
            specs = new JSONArray(specsJson == null || specsJson.trim().isEmpty() ? "[]" : specsJson);
        } catch (Exception e) {
            throw new IllegalArgumentException(
                "Marcação manual inválida; marque as folhas novamente e tente outra vez.");
        }
        if (specs.length() == 0) {
            throw new IllegalArgumentException("Nenhuma folha marcada para correção manual.");
        }
        java.util.Map<Integer, JSONObject> byPage = new java.util.HashMap<>();
        for (int i = 0; i < specs.length(); i++) {
            JSONObject spec = specs.optJSONObject(i);
            if (spec == null || !spec.has("pageIndex")) {
                throw new IllegalArgumentException("Marcação manual inválida na folha " + (i + 1) + ".");
            }
            byPage.put(spec.optInt("pageIndex", -1), spec);
        }

        int prevPrio = setLowPriority();
        PDDocument srcDoc = null;
        PDDocument outDoc = null;
        File tempFile = null;
        try {
            srcDoc = PDDocument.load(srcFile, MemoryUsageSetting.setupTempFileOnly());
            int totalPages = srcDoc.getNumberOfPages();
            for (Integer idx : byPage.keySet()) {
                if (idx == null || idx < 0 || idx >= totalPages) {
                    throw new IllegalArgumentException("Folha marcada fora do PDF (índice " + idx + " de " + totalPages + " pág.).");
                }
            }
            outDoc = new PDDocument(MemoryUsageSetting.setupTempFileOnly());
            boolean anyRotated = false;
            for (int i = 0; i < totalPages; i++) {
                checkLocalControls();
                if (listener != null) listener.onProgress(i + 1, totalPages,
                    "Correção manual: folha " + (i + 1) + "/" + totalPages + "...");
                PDPage srcPage = srcDoc.getPage(i);
                JSONObject spec = byPage.get(i);
                if (spec == null) {
                    outDoc.importPage(srcPage);
                    continue;
                }
                JSONObject cropObj = spec.optJSONObject("crop");
                float cx = cropObj != null ? (float) cropObj.optDouble("x", 0) : 0f;
                float cy = cropObj != null ? (float) cropObj.optDouble("y", 0) : 0f;
                float cw = cropObj != null ? (float) cropObj.optDouble("w", 1) : 1f;
                float ch = cropObj != null ? (float) cropObj.optDouble("h", 1) : 1f;
                cx = Math.max(0f, Math.min(0.98f, cx));
                cy = Math.max(0f, Math.min(0.98f, cy));
                cw = Math.max(0.05f, Math.min(1f - cx, cw));
                ch = Math.max(0.05f, Math.min(1f - cy, ch));
                float gutter = (float) spec.optDouble("gutterX", 0.5);
                gutter = Math.max(0.05f, Math.min(0.95f, gutter));
                String mode = spec.optString("mode", "spread");
                String dir = spec.isNull("rotateDirection") ? "" : spec.optString("rotateDirection", "");
                String topHalf = spec.isNull("topHalf") ? "" : spec.optString("topHalf", "");
                boolean rotate = "rotated".equals(mode) || "cw".equals(dir) || "ccw".equals(dir);
                int addCW = "ccw".equals(dir) ? 270 : (rotate ? 90 : 0);
                if (rotate) anyRotated = true;

                // Sub-retângulos na folha como exibida (antes do giro).
                float[] first;
                float[] second;
                if (!rotate) {
                    float[] left = new float[] { cx, cy, cw * gutter, ch };
                    float[] right = new float[] { cx + cw * gutter, cy, cw * (1f - gutter), ch };
                    first = rightToLeft ? right : left;
                    second = rightToLeft ? left : right;
                } else {
                    // Girar primeiro: a metade de cima vira um lado e a de
                    // baixo o outro. A leitura começa pela metade de cima,
                    // salvo se o usuário marcou topHalf indicando o contrário
                    // do giro (aí a ordem segue a marcação dele).
                    float topH = ch * (addCW == 90 ? (1f - gutter) : gutter);
                    float[] top = new float[] { cx, cy, cw, topH };
                    float[] bottom = new float[] { cx, cy + topH, cw, ch - topH };
                    boolean topIsLeft = "left".equals(topHalf)
                        || (topHalf.isEmpty() && addCW == 270);
                    boolean topFirst = topIsLeft != rightToLeft;
                    first = topFirst ? top : bottom;
                    second = topFirst ? bottom : top;
                }

                int pageRot = PdfOrientationAndLayoutHelper.normalizeRotation(srcPage.getRotation());
                int finalRot = PdfOrientationAndLayoutHelper.normalizeRotation(pageRot + addCW);
                PDRectangle box = PdfOrientationAndLayoutHelper.getEffectiveBox(srcPage);
                for (float[] rect : new float[][] { first, second }) {
                    PDRectangle userRect = visualRectToUserRect(box, pageRot, rect);
                    importNormalizedPage(outDoc, srcPage, userRect, finalRot);
                }
            }

            int expectedPages = totalPages + byPage.size();
            File outDir = resolveSafeOutputDir(customOutputDir);
            File outFile = buildUniqueOutputFile(outDir, srcFile.getName(),
                anyRotated ? " (Corrigido e Separado)" : " (Páginas Separadas)");
            tempFile = new File(outDir, ".tmp-manual-" + System.currentTimeMillis() + "-" + outFile.getName());
            outDoc.save(tempFile);
            GeneratedPdfStats manualStats = validateGeneratedPdf(tempFile, expectedPages);
            if (!tempFile.renameTo(outFile)) {
                throw new IllegalStateException("O PDF da correção manual foi validado, mas não foi possível movê-lo para o nome final na pasta de destino.");
            }
            tempFile = null;
            String msg = "Correção manual aplicada em " + byPage.size() + " folha(s): " +
                outFile.getName() + " (" + expectedPages + " pág.). Original intacto no tablet.";
            cacheDb.recordLocalCorrectionAttempt(srcFile.getAbsolutePath(), "manual_ok", false, msg);
            JSObject out = new JSObject();
            out.put("ok", true);
            out.put("created", true);
            out.put("originalPath", srcFile.getAbsolutePath());
            out.put("outputPath", outFile.getAbsolutePath());
            out.put("fileName", outFile.getName());
            out.put("originalPages", totalPages);
            out.put("outputPages", expectedPages);
            out.put("manualPages", byPage.size());
            out.put("pages", expectedPages);
            out.put("remainingSpreadSheets", manualStats.remainingLandscapePages);
            out.put("remainingLandscapePages", manualStats.remainingLandscapePages);
            out.put("defects", manualStats.remainingLandscapePages
                + manualStats.pagesWithoutText + manualStats.nonZeroRotationPages);
            out.put("score", 1000 - 10 * manualStats.remainingLandscapePages
                - 6 * manualStats.pagesWithoutText
                - 4 * manualStats.nonZeroRotationPages);
            out.put("textLayerPages", manualStats.textLayerPages);
            out.put("pagesWithoutText", manualStats.pagesWithoutText);
            // Manual trata só as folhas marcadas: nunca declara o livro
            // inteiro completo sem conferir as restantes/etapa 3.
            out.put("complete", false);
            JSONArray manualReasons = new JSONArray();
            manualReasons.put("correção manual aplicada só às folhas marcadas; conferir folhas restantes e camada de texto");
            out.put("incompleteReasons", manualReasons);
            out.put("validated", true);
            out.put("message", msg);
            return out;
        } catch (Throwable t) {
            if (tempFile != null && tempFile.exists()) {
                try { tempFile.delete(); } catch (Exception ignored) {}
            }
            throw new IllegalStateException(userFacingMessage(t,
                "Não foi possível aplicar a correção manual neste PDF. Nenhum arquivo parcial foi entregue e o original não foi alterado."));
        } finally {
            closeQuietly(outDoc);
            closeQuietly(srcDoc);
            restorePriority(prevPrio);
        }
    }

    /**
     * Contrato manual — OCR por regiões: roda OCR local só nas regiões
     * marcadas e gera PDF com camada invisível sobre a imagem original.
     * `regionsJson`: [{pageIndex (0-based), regions:[{x,y,w,h} normalizado]}].
     */
    public JSObject applyManualOcrRegions(
        String rawPath,
        String regionsJson,
        String customOutputDir,
        LocalProgressListener listener
    ) throws Exception {
        heavyPdfLock.lock();
        try {
            return applyManualOcrRegionsLocked(rawPath, regionsJson, customOutputDir, listener);
        } finally {
            heavyPdfLock.unlock();
        }
    }

    private JSObject applyManualOcrRegionsLocked(
        String rawPath,
        String regionsJson,
        String customOutputDir,
        LocalProgressListener listener
    ) throws Exception {
        resetLocalCorrectionControls();
        resetRepairGuidance();
        File srcFile = requirePdfFile(rawPath);
        JSONArray arr;
        try {
            arr = new JSONArray(regionsJson == null || regionsJson.trim().isEmpty() ? "[]" : regionsJson);
        } catch (Exception e) {
            throw new IllegalArgumentException(
                "Marcação manual inválida; marque as regiões novamente e tente outra vez.");
        }
        java.util.Map<Integer, List<float[]>> byPage = new java.util.HashMap<>();
        for (int i = 0; i < arr.length(); i++) {
            JSONObject item = arr.optJSONObject(i);
            if (item == null || !item.has("pageIndex")) continue;
            int pageIndex = item.optInt("pageIndex", -1);
            JSONArray regions = item.optJSONArray("regions");
            if (pageIndex < 0 || regions == null) continue;
            List<float[]> list = byPage.get(pageIndex);
            if (list == null) {
                list = new ArrayList<>();
                byPage.put(pageIndex, list);
            }
            for (int r = 0; r < regions.length(); r++) {
                JSONObject reg = regions.optJSONObject(r);
                if (reg == null) continue;
                float x = Math.max(0f, Math.min(0.99f, (float) reg.optDouble("x", 0)));
                float y = Math.max(0f, Math.min(0.99f, (float) reg.optDouble("y", 0)));
                float w = Math.max(0.01f, Math.min(1f - x, (float) reg.optDouble("w", 0)));
                float h = Math.max(0.01f, Math.min(1f - y, (float) reg.optDouble("h", 0)));
                list.add(new float[] { x, y, w, h });
            }
        }
        if (byPage.isEmpty()) {
            throw new IllegalArgumentException("Nenhuma região marcada para OCR manual.");
        }
        JSObject ocr = createLocalOcrLayerPdf(srcFile, customOutputDir, " (OCR Local)", byPage, listener);
        boolean created = ocr.optBoolean("created", false);
        int pagesOcred = ocr.optInt("pagesOcred", 0);
        int digitalKeptPages = ocr.optInt("digitalKeptPages", 0);
        int dedupedPages = ocr.optInt("dedupedTextLayerPages", 0);
        int skippedDigital = ocr.optInt("skippedDigitalPages", 0);
        String msg = created
            ? "OCR manual aplicado em " + pagesOcred + " pág. (camada invisível sobre o visual original)."
                + (skippedDigital > 0
                    ? " " + skippedDigital + " pág. marcada(s) já tinha(m) texto digital bom e não recebeu(ram) OCR por cima."
                    : "")
                + " Original intacto no tablet."
            : (skippedDigital > 0 && ocr.optInt("failedPages", 0) == 0
                ? "As páginas marcadas já têm texto digital bom; nenhum OCR foi aplicado por cima para não duplicar a camada. Original intacto no tablet."
                : "O OCR local não leu as regiões marcadas com segurança; nenhum arquivo foi gerado. Tente marcar regiões maiores ou com mais contraste.");
        cacheDb.recordLocalCorrectionAttempt(srcFile.getAbsolutePath(),
            created ? "manual_ok" : "failed", !created, msg);
        JSObject out = new JSObject();
        out.put("ok", created || skippedDigital > 0);
        out.put("created", created);
        out.put("skippedDigitalPages", skippedDigital);
        out.put("digitalKeptPages", ocr.optInt("digitalKeptPages", 0));
        out.put("originalPath", srcFile.getAbsolutePath());
        out.put("outputPath", ocr.optString("outputPath", ""));
        out.put("fileName", ocr.optString("fileName", ""));
        out.put("pagesOcred", pagesOcred);
        out.put("digitalKeptPages", digitalKeptPages);
        out.put("digitalKept", digitalKeptPages);
        out.put("dedupedTextLayerPages", dedupedPages);
        out.put("exemptPages", ocr.optInt("exemptPages", 0));
        out.put("failedPages", ocr.optInt("failedPages", 0));
        out.put("pages", ocr.optInt("totalPages", 0));
        out.put("outputPages", ocr.optInt("totalPages", 0));
        out.put("remainingLandscapePages", ocr.optInt("remainingLandscapePages", 0));
        out.put("remainingSpreadSheets", ocr.optInt("remainingLandscapePages", 0));
        out.put("textLayerPages", ocr.optInt("textLayerPages", 0));
        out.put("pagesWithoutText", ocr.optInt("pagesWithoutText", 0));
        out.put("ocrFailureReport", ocr.optJSONArray("ocrFailureReport") != null
            ? ocr.optJSONArray("ocrFailureReport") : new JSONArray());
        out.put("complete", false);
        JSONArray manualOcrReasons = new JSONArray();
        manualOcrReasons.put("OCR manual aplicado só às regiões marcadas; conferir o restante do livro");
        out.put("incompleteReasons", manualOcrReasons);
        out.put("message", msg);
        return out;
    }

    private static PDRectangle visualRectToUserRect(PDRectangle box, int pageRot, float[] v) {
        float llx = box.getLowerLeftX();
        float lly = box.getLowerLeftY();
        float w = box.getWidth();
        float h = box.getHeight();
        float vx = v[0], vy = v[1], vw = v[2], vh = v[3];
        float ux, uy, uw, uh;
        int rot = PdfOrientationAndLayoutHelper.normalizeRotation(pageRot);
        if (rot == 90) {
            ux = llx + vy * w;
            uy = lly + vx * h;
            uw = vh * w;
            uh = vw * h;
        } else if (rot == 180) {
            ux = llx + (1f - vx - vw) * w;
            uy = lly + vy * h;
            uw = vw * w;
            uh = vh * h;
        } else if (rot == 270) {
            ux = llx + (1f - vy - vh) * w;
            uy = lly + (1f - vx - vw) * h;
            uw = vh * w;
            uh = vw * h;
        } else {
            ux = llx + vx * w;
            uy = lly + (1f - vy - vh) * h;
            uw = vw * w;
            uh = vh * h;
        }
        PDRectangle r = new PDRectangle();
        r.setLowerLeftX(ux);
        r.setLowerLeftY(uy);
        r.setUpperRightX(ux + Math.max(1f, uw));
        r.setUpperRightY(uy + Math.max(1f, uh));
        return r;
    }

    private static GeneratedPdfStats validateGeneratedPdf(
        File tempFile, int expectedPages
    ) throws Exception {
        return validateGeneratedPdf(tempFile, expectedPages, 0);
    }

    /**
     * Validação forte do PDF gerado: contagem, dimensões mínimas, rotação/
     * paisagem restantes contadas e — quando a etapa 3 era esperada —
     * camada de texto extraível em pelo menos {@code minTextLayerPages}
     * páginas. Sem a camada esperada, reprova em pt-BR em vez de entregar
     * "sucesso" sem texto (caso real: livro separado com zero texto).
     */
    private static GeneratedPdfStats validateGeneratedPdf(
        File tempFile, int expectedPages, int minTextLayerPages
    ) throws Exception {
        if (tempFile == null || !tempFile.exists() || tempFile.length() < 1024L) {
            throw new IllegalStateException("Validação do PDF gerado falhou: arquivo temporário vazio ou pequeno demais. Nenhum arquivo foi gerado.");
        }
        GeneratedPdfStats stats = new GeneratedPdfStats();
        PDDocument check = null;
        try {
            check = PDDocument.load(tempFile, MemoryUsageSetting.setupTempFileOnly());
            if (check.getNumberOfPages() != expectedPages) {
                throw new IllegalStateException("Validação do PDF gerado falhou: esperadas " +
                    expectedPages + " páginas, encontradas " + check.getNumberOfPages() +
                    ". Nenhum arquivo foi gerado.");
            }
            stats.pages = expectedPages;
            for (int i = 0; i < expectedPages; i++) {
                PDPage pg = check.getPage(i);
                PDRectangle box = PdfOrientationAndLayoutHelper.getEffectiveBox(pg);
                if (box.getWidth() < 50f || box.getHeight() < 50f) {
                    throw new IllegalStateException("Validação do PDF gerado falhou: página " +
                        (i + 1) + " pequena demais. Nenhum arquivo foi gerado.");
                }
                int rot = PdfOrientationAndLayoutHelper.normalizeRotation(pg.getRotation());
                boolean swapped = rot == 90 || rot == 270;
                float effW = swapped ? box.getHeight() : box.getWidth();
                float effH = swapped ? box.getWidth() : box.getHeight();
                if (rot != 0) stats.nonZeroRotationPages++;
                boolean coverSheet = (i == 0 || i == expectedPages - 1)
                    && expectedPages > 4;
                if (effW > effH * 1.16f && !coverSheet) {
                    stats.remainingLandscapePages++;
                }
            }
            countTextLayerPages(check, stats);
            if (minTextLayerPages > 0 && stats.textLayerPages < minTextLayerPages) {
                throw new IllegalStateException(
                    "Validação do PDF gerado falhou: camada de texto esperada em "
                    + minTextLayerPages + " pág., mas só " + stats.textLayerPages
                    + " pág. têm texto extraível. Nenhum arquivo foi gerado.");
            }
            return stats;
        } finally {
            closeQuietly(check);
        }
    }

    private PDFont loadLayerFont(PDDocument doc) {
        // Fonte embutida com subconjunto (latim/grego/hebraico da Liberation
        // Serif já presente nos assets); sem ela, Helvetica padrão do PDF.
        InputStream in = null;
        try {
            in = appContext.getAssets().open("fonts/LiberationSerif-Regular.ttf");
            return PDType0Font.load(doc, in, true);
        } catch (Throwable ignored) {
            return PDType1Font.HELVETICA;
        } finally {
            if (in != null) try { in.close(); } catch (Exception ignored) {}
        }
    }

    /**
     * Camada invisível (3 Tr): texto pesquisável/selecionável alinhado às
     * caixas do OCR, sem alterar nada do visual original.
     */
    private void addInvisibleTextLayer(
        PDDocument doc,
        PDPage page,
        List<PdfOrientationAndLayoutHelper.TextBox> boxes,
        PDFont font
    ) throws Exception {
        PDRectangle box = PdfOrientationAndLayoutHelper.getEffectiveBox(page);
        int rot = PdfOrientationAndLayoutHelper.normalizeRotation(page.getRotation());
        float pageW = box.getWidth();
        float pageH = box.getHeight();
        float dispW = (rot == 90 || rot == 270) ? pageH : pageW;
        float dispH = (rot == 90 || rot == 270) ? pageW : pageH;
        double angleRad = Math.toRadians(rot);
        float cos = (float) Math.cos(angleRad);
        float sin = (float) Math.sin(angleRad);

        PDPageContentStream cs = new PDPageContentStream(
            doc, page, PDPageContentStream.AppendMode.APPEND, true, true);
        try {
            cs.beginText();
            cs.appendRawCommands("3 Tr\n"); // invisível, mas pesquisável
            for (PdfOrientationAndLayoutHelper.TextBox b : boxes) {
                String text = sanitizeLayerText(b.text);
                if (text.isEmpty()) continue;
                float fontSize = Math.max(4f, Math.min(72f, b.h * dispH * 0.82f));
                // Linha de base no rodapé da caixa visual.
                float[] base = visualPointToUser(box, rot, b.x, b.y + b.h * 0.86f);
                cs.setFont(font, fontSize);
                try {
                    float natural = font.getStringWidth(text) / 1000f * fontSize;
                    float target = Math.max(1f, b.w * dispW);
                    float scaling = natural > 0f
                        ? Math.max(25f, Math.min(320f, target / natural * 100f)) : 100f;
                    cs.setHorizontalScaling(scaling);
                } catch (Exception ignored) {
                    cs.setHorizontalScaling(100f);
                }
                cs.setTextMatrix(new com.tom_roush.pdfbox.util.Matrix(
                    cos, sin, -sin, cos, base[0], base[1]));
                try {
                    cs.showText(text);
                } catch (Exception glyphErr) {
                    // Caractere fora da fonte: tenta só o subconjunto seguro.
                    String safe = text.replaceAll("[^\\u0020-\\u024F\\u0370-\\u03FF\\u0590-\\u05FF\\u2010-\\u2027]", " ");
                    if (!safe.trim().isEmpty()) {
                        try { cs.showText(safe); } catch (Exception ignored) {}
                    }
                }
            }
            cs.endText();
        } finally {
            cs.close();
        }
    }

    /** Ponto visual normalizado (topo-esquerda) -> ponto do usuário do PDF. */
    private static float[] visualPointToUser(PDRectangle box, int pageRot, float vx, float vy) {
        float llx = box.getLowerLeftX();
        float lly = box.getLowerLeftY();
        float w = box.getWidth();
        float h = box.getHeight();
        int rot = PdfOrientationAndLayoutHelper.normalizeRotation(pageRot);
        if (rot == 90) return new float[] { llx + vy * w, lly + vx * h };
        if (rot == 180) return new float[] { llx + (1f - vx) * w, lly + vy * h };
        if (rot == 270) return new float[] { llx + (1f - vy) * w, lly + (1f - vx) * h };
        return new float[] { llx + vx * w, lly + (1f - vy) * h };
    }

    private static String sanitizeLayerText(String raw) {
        if (raw == null) return "";
        return raw.replaceAll("[\\r\\n\\t\\f\\x0B]+", " ").replaceAll(" {2,}", " ").trim();
    }

    private List<PdfOrientationAndLayoutHelper.TextBox> cachedBoxesForPage(File srcFile, int pageNum1Based) {
        List<PdfOrientationAndLayoutHelper.TextBox> out = new ArrayList<>();
        try {
            JSObject cached = cacheDb.getCachedPage(
                srcFile.getAbsolutePath(), srcFile.lastModified(), pageNum1Based);
            if (cached == null) return out;
            JSONArray arr = cached.optJSONArray("boxes");
            if (arr == null) return out;
            for (int i = 0; i < arr.length(); i++) {
                JSONObject o = arr.optJSONObject(i);
                if (o == null) continue;
                PdfOrientationAndLayoutHelper.TextBox b = new PdfOrientationAndLayoutHelper.TextBox();
                b.text = o.optString("t", "");
                b.x = clamp01((float) o.optDouble("x", 0));
                b.y = clamp01((float) o.optDouble("y", 0));
                b.w = clamp01((float) o.optDouble("w", 0));
                b.h = clamp01((float) o.optDouble("h", 0));
                if (!b.text.trim().isEmpty() && b.w > 0.002f && b.h > 0.002f) out.add(b);
            }
        } catch (Exception ignored) {
        }
        return out;
    }

    private static int countBoxesLetters(List<PdfOrientationAndLayoutHelper.TextBox> boxes) {
        int n = 0;
        if (boxes != null) {
            for (PdfOrientationAndLayoutHelper.TextBox b : boxes) {
                n += countLettersAndDigits(b.text);
            }
        }
        return n;
    }

    /** Densidade de tinta da página (render pequeno), p/ decisão esparsa. */
    private float pageInkDensity(PdfRenderer renderer, int pageIdx0Based) {
        Bitmap bmp = renderPageBitmap(renderer, pageIdx0Based, 384);
        try {
            return bmp != null ? reviewInkStats(bmp)[0] : 0f;
        } finally {
            if (bmp != null) bmp.recycle();
        }
    }

    /**
     * Página sem leitura que NÃO é pendência: capa/contracapa com
     * pouca tinta, branco/pouquíssima tinta ou só imagem contínua.
     */
    private boolean isExemptNoTextPage(
        PdfRenderer renderer, int pageIdx0Based, boolean coverPage
    ) {
        Bitmap bmp = renderPageBitmap(renderer, pageIdx0Based, 512);
        if (bmp == null) return false;
        try {
            float[] stats = reviewInkStats(bmp);
            if (coverPage) return true; // capa/contracapa sem texto
            if (stats[0] < 0.0018f) return true;
            return stats[3] >= 1f; // só imagem
        } finally {
            bmp.recycle();
        }
    }

    private boolean pageHasInk(PdfRenderer renderer, int pageIdx0Based) {
        Bitmap bmp = renderPageBitmap(renderer, pageIdx0Based, 720);
        try {
            return bmp != null && hasVisualInkContent(bmp);
        } finally {
            if (bmp != null) bmp.recycle();
        }
    }

    // Se o PdfRenderer recusar o arquivo, o descritor fecha aqui:
    // sem isto, cada nova tentativa sobrescrevia o pfd e vazava FD.
    private static PdfRenderer openPdfRenderer(ParcelFileDescriptor pfd) throws IOException {
        try {
            return new PdfRenderer(pfd);
        } catch (Throwable t) {
            try { pfd.close(); } catch (Exception ignored) {}
            if (t instanceof IOException) throw (IOException) t;
            if (t instanceof RuntimeException) throw (RuntimeException) t;
            if (t instanceof Error) throw (Error) t;
            throw new IOException(t);
        }
    }

    private Bitmap renderPageBitmap(PdfRenderer renderer, int pageIdx0Based, int targetWidth) {
        if (renderer == null || pageIdx0Based < 0 || pageIdx0Based >= renderer.getPageCount()) {
            return null;
        }
        PdfRenderer.Page page = null;
        Bitmap bmp = null;
        try {
            page = renderer.openPage(pageIdx0Based);
            int ptW = Math.max(1, page.getWidth());
            int ptH = Math.max(1, page.getHeight());
            float scale = (float) targetWidth / (float) ptW;
            int bmpW = Math.max(1, Math.round(ptW * scale));
            int bmpH = Math.max(1, Math.round(ptH * scale));
            int maxH = 2600;
            if (bmpH > maxH) {
                float down = (float) maxH / (float) bmpH;
                bmpW = Math.max(1, Math.round(bmpW * down));
                bmpH = maxH;
            }
            bmp = Bitmap.createBitmap(bmpW, bmpH, Bitmap.Config.ARGB_8888);
            Canvas canvas = new Canvas(bmp);
            canvas.drawColor(Color.WHITE);
            page.render(bmp, null, null, PdfRenderer.Page.RENDER_MODE_FOR_PRINT);
            Bitmap out = bmp;
            bmp = null;
            return out;
        } catch (Exception e) {
            if (bmp != null) bmp.recycle();
            return null;
        } finally {
            if (page != null) try { page.close(); } catch (Exception ignored) {}
        }
    }

    /** OCR de uma região marcada, com caixas mapeadas de volta à página. */
    private List<PdfOrientationAndLayoutHelper.TextBox> ocrRegionBoxes(
        PdfRenderer renderer,
        int pageIdx0Based,
        float[] region
    ) {
        List<PdfOrientationAndLayoutHelper.TextBox> out = new ArrayList<>();
        Bitmap full = renderPageBitmap(renderer, pageIdx0Based, 2400);
        if (full == null) return out;
        Bitmap crop = null;
        Bitmap work = null;
        try {
            int x = Math.round(region[0] * full.getWidth());
            int y = Math.round(region[1] * full.getHeight());
            int w = Math.max(40, Math.round(region[2] * full.getWidth()));
            int h = Math.max(24, Math.round(region[3] * full.getHeight()));
            x = Math.max(0, Math.min(full.getWidth() - 1, x));
            y = Math.max(0, Math.min(full.getHeight() - 1, y));
            w = Math.min(full.getWidth() - x, w);
            h = Math.min(full.getHeight() - y, h);
            crop = Bitmap.createBitmap(full, x, y, w, h);
            // Região pequena: amplia para o ML Kit enxergar os caracteres.
            work = crop;
            if (w < 1100) {
                float up = Math.min(3f, 1100f / (float) w);
                work = Bitmap.createScaledBitmap(crop,
                    Math.round(w * up), Math.round(h * up), true);
            }
            OcrPageResult res = ocrBitmapMultiPass(work);
            for (PdfOrientationAndLayoutHelper.TextBox b : res.boxes) {
                PdfOrientationAndLayoutHelper.TextBox mapped =
                    new PdfOrientationAndLayoutHelper.TextBox();
                mapped.text = b.text;
                mapped.x = clamp01(region[0] + b.x * region[2]);
                mapped.y = clamp01(region[1] + b.y * region[3]);
                mapped.w = clamp01(b.w * region[2]);
                mapped.h = clamp01(b.h * region[3]);
                out.add(mapped);
            }
            return out;
        } catch (Exception e) {
            return out;
        } finally {
            if (work != null && work != crop) work.recycle();
            if (crop != null) crop.recycle();
            full.recycle();
        }
    }

    /**
     * OCR local em várias passadas com VOTAÇÃO/CONSENSO (pipeline
     * local estilo ScanTailor Advanced + OCRmyPDF, sem rasterizar o
     * visual: tudo aqui é só para a camada invisível):
     * 1) original em alta escala; 2) limpeza só-para-OCR com caixa
     * de conteúdo + binarização adaptativa Sauvola; 3) limpeza
     * só-para-OCR com remoção de fundo (achatamento) + contraste
     * local (CLAHE-lite por blocos), em cinza; 4) Wolf quando a
     * leitura segue fraca; 5) deskew fino por perfil de projeção;
     * 6) giros 90/270/180 só se a leitura em pé for fraca.
     * Caixas concordantes entre passadas reforçam a leitura;
     * divergentes escolhem o texto de melhor qualidade pt-BR;
     * caixa boa só de uma passada entra (recall) sem duplicar.
     * Pós-correção pt-BR conservadora no texto de cada passada.
     */
    private OcrPageResult ocrBitmapMultiPass(Bitmap src) {
        OcrPageResult best = ocrBitmapOnce(src);
        // Memória apertada: fica só a passada original (sem cópias
        // binarizada/deskew/girada somando ao bitmap fonte + ML Kit).
        if (isMemoryTightForHeavyPass()) {
            if (best.letters < 4 && best.error.isEmpty()) {
                best.error = "OCR local não encontrou texto legível nesta página";
            }
            List<PdfOrientationAndLayoutHelper.TextBox> orderedTight =
                PdfOrientationAndLayoutHelper.reorderBoxesInReadingOrder(best.boxes);
            best.boxes.clear();
            best.boxes.addAll(orderedTight);
            best.text = normalizeText(PdfOrientationAndLayoutHelper.joinBoxesToPlainText(orderedTight));
            return best;
        }
        Bitmap binarized = null;
        Bitmap deskewed = null;
        try {
            // Passadas de limpeza só-para-OCR, uma de cada vez
            // (bitmap reciclado antes da próxima: pico de memória
            // continua sendo fonte + 1 cópia + ML Kit).
            int[] cleanModes = new int[] { 0, 2, 1 };
            for (int mode : cleanModes) {
                if (mode == 1 && best.letters >= 120
                    && best.avgConfidence >= 0.75f) {
                    continue; // Wolf só quando a leitura segue fraca
                }
                binarized = preprocessForOcr(src, mode);
                if (binarized == null) continue;
                OcrPageResult alt = ocrBitmapOnce(binarized);
                binarized.recycle();
                binarized = null;
                if (alt.letters >= 4) {
                    if (alt.score > best.score * 1.15f) {
                        // Vantagem clara: a passada limpa vira a base
                        // e o consenso absorve o que a anterior tinha
                        // de bom e ela perdeu.
                        mergeOcrConsensus(alt, best);
                        best = alt;
                    } else {
                        mergeOcrConsensus(best, alt);
                    }
                }
            }
            float skew = estimateSkewDegrees(src);
            if (Math.abs(skew) >= 0.4f) {
                deskewed = rotateBitmap(src, -skew);
                if (deskewed != null) {
                    OcrPageResult alt = ocrBitmapOnce(deskewed);
                    deskewed.recycle();
                    deskewed = null;
                    if (alt.letters >= 4) {
                        remapBoxesAfterRotation(alt.boxes, skew);
                        if (alt.score > best.score * 1.15f) {
                            mergeOcrConsensus(alt, best);
                            best = alt;
                        } else {
                            mergeOcrConsensus(best, alt);
                        }
                    }
                }
            }
            if (best.letters < 60) {
                // Texto talvez deitado/invertido: testa giros e só troca com
                // vantagem clara, para não virar página simples por engano.
                for (int deg : new int[] { 90, 270, 180 }) {
                    Bitmap rotated = rotateBitmap(src, deg);
                    if (rotated == null) continue;
                    try {
                        OcrPageResult alt = ocrBitmapOnce(rotated);
                        if (alt.score > best.score * 1.30f && alt.letters >= MIN_VALID_OCR_ALNUM) {
                            remapBoxesFromRotated(alt.boxes, deg);
                            best = alt;
                        }
                    } finally {
                        rotated.recycle();
                    }
                }
            }
        } finally {
            if (binarized != null) binarized.recycle();
            if (deskewed != null) deskewed.recycle();
        }
        if (best.letters < 4 && best.error.isEmpty()) {
            best.error = "OCR local não encontrou texto legível nesta página";
        }
        List<PdfOrientationAndLayoutHelper.TextBox> ordered =
            PdfOrientationAndLayoutHelper.reorderBoxesInReadingOrder(best.boxes);
        best.boxes.clear();
        best.boxes.addAll(ordered);
        best.text = normalizeText(PdfOrientationAndLayoutHelper.joinBoxesToPlainText(ordered));
        return best;
    }

    /** Qualidade pt-BR de uma caixa: fração de letras em palavra conhecida. */
    private static float ocrBoxQuality(String text) {
        if (text == null || text.trim().isEmpty()) return 0f;
        int wordLetters = 0;
        int knownLetters = 0;
        int rtlLetters = 0;
        for (int i = 0; i < text.length(); i++) {
            char c = text.charAt(i);
            if ((c >= '\u0590' && c <= '\u05FF')
                || (c >= '\u0600' && c <= '\u06FF')) {
                rtlLetters++;
            }
        }
        for (String word : text.split("\\s+")) {
            String w = word.replaceAll("^[^\\p{L}]+|[^\\p{L}]+$", "");
            if (w.length() >= 2) {
                wordLetters += w.length();
                if (isKnownPtBr(w.toLowerCase(Locale.ROOT))) {
                    knownLetters += w.length();
                }
            }
        }
        if (wordLetters == 0) return 0f;
        // Hebraico/árabe (RTL): dicionário pt-BR não julga; qualidade
        // neutra alta para o consenso não descartar a caixa.
        if (rtlLetters * 2 >= wordLetters) return 0.8f;
        return (float) knownLetters / (float) wordLetters;
    }

    private static float boxIou(
        PdfOrientationAndLayoutHelper.TextBox a,
        PdfOrientationAndLayoutHelper.TextBox b
    ) {
        float x0 = Math.max(a.x, b.x);
        float y0 = Math.max(a.y, b.y);
        float x1 = Math.min(a.x + a.w, b.x + b.w);
        float y1 = Math.min(a.y + a.h, b.y + b.h);
        if (x1 <= x0 || y1 <= y0) return 0f;
        float inter = (x1 - x0) * (y1 - y0);
        float union = a.w * a.h + b.w * b.h - inter;
        return union > 0f ? inter / union : 0f;
    }

    /**
     * Votação/consenso entre duas passadas de OCR da mesma página e
     * orientação: caixa da passada {@code alt} que casa com uma da
     * base (IoU>=0,45) reforça a base — texto divergente só troca
     * se a qualidade pt-BR for claramente maior; caixa boa sem par
     * entra na base (recall de linha que só uma limpeza enxergou),
     * sem duplicar o que já existe. Recalcula letras/pontuação.
     */
    private static void mergeOcrConsensus(
        OcrPageResult base, OcrPageResult alt
    ) {
        if (base == null || alt == null || alt.boxes.isEmpty()) return;
        for (PdfOrientationAndLayoutHelper.TextBox ab : alt.boxes) {
            if (ab.text == null || ab.text.trim().isEmpty()) continue;
            PdfOrientationAndLayoutHelper.TextBox match = null;
            float bestIou = 0f;
            for (PdfOrientationAndLayoutHelper.TextBox bb : base.boxes) {
                float iou = boxIou(bb, ab);
                if (iou > bestIou) {
                    bestIou = iou;
                    match = bb;
                }
            }
            if (match != null && bestIou >= 0.45f) {
                float baseQ = ocrBoxQuality(match.text);
                float altQ = ocrBoxQuality(ab.text);
                int baseLetters = countBoxesLetters(
                    java.util.Collections.singletonList(match));
                int altLetters = countBoxesLetters(
                    java.util.Collections.singletonList(ab));
                boolean altBetter = altQ > baseQ + 0.15f
                    && altLetters >= Math.max(2, baseLetters / 2);
                boolean altMuchLonger = altLetters > baseLetters * 1.4f
                    && altQ >= baseQ;
                if (altBetter || altMuchLonger) {
                    match.text = ab.text;
                }
            } else if (bestIou < 0.20f) {
                int altLetters = countBoxesLetters(
                    java.util.Collections.singletonList(ab));
                if (altLetters >= 3 && ocrBoxQuality(ab.text) >= 0.25f) {
                    PdfOrientationAndLayoutHelper.TextBox copy =
                        new PdfOrientationAndLayoutHelper.TextBox();
                    copy.text = ab.text;
                    copy.x = ab.x;
                    copy.y = ab.y;
                    copy.w = ab.w;
                    copy.h = ab.h;
                    base.boxes.add(copy);
                }
            }
        }
        base.letters = countBoxesLetters(base.boxes);
        if (alt.avgConfidence > base.avgConfidence) {
            base.avgConfidence = (base.avgConfidence
                + alt.avgConfidence) / 2f;
        }
        base.score = scoreOcrResult(base);
    }

    private OcrPageResult ocrBitmapOnce(Bitmap bmp) {
        OcrPageResult out = new OcrPageResult();
        if (bmp == null) return out;
        try {
            Text result;
            synchronized (ocrLock) {
                TextRecognizer rec = getRecognizerLocked();
                result = Tasks.await(
                    rec.process(InputImage.fromBitmap(bmp, 0)),
                    OCR_TIMEOUT_SEC, TimeUnit.SECONDS);
            }
            if (result == null) return out;
            int bmpW = Math.max(1, bmp.getWidth());
            int bmpH = Math.max(1, bmp.getHeight());
            float confSum = 0f;
            int confCount = 0;
            for (Text.TextBlock block : result.getTextBlocks()) {
                for (Text.Line line : block.getLines()) {
                    String lt = line.getText() != null
                        ? line.getText().replaceAll("\\s+", " ").trim() : "";
                    if (lt.isEmpty()) continue;
                    Rect rect = line.getBoundingBox();
                    if (rect == null || rect.width() <= 0 || rect.height() <= 0) continue;
                    PdfOrientationAndLayoutHelper.TextBox tb =
                        new PdfOrientationAndLayoutHelper.TextBox();
                    tb.text = postCorrectPtBr(lt);
                    tb.x = clamp01(rect.left / (float) bmpW);
                    tb.y = clamp01(rect.top / (float) bmpH);
                    tb.w = clamp01(rect.width() / (float) bmpW);
                    tb.h = clamp01(rect.height() / (float) bmpH);
                    out.boxes.add(tb);
                    float conf = line.getConfidence();
                    if (conf > 0.01f) {
                        confSum += Math.min(1f, conf);
                        confCount++;
                    }
                }
            }
            out.letters = countBoxesLetters(out.boxes);
            out.avgConfidence = confCount > 0 ? confSum / confCount : 0.55f;
            out.score = scoreOcrResult(out);
            return out;
        } catch (OutOfMemoryError oom) {
            System.gc();
            throw new IllegalStateException(
                "PDF muito grande/complexo (memória insuficiente para o OCR local com segurança). Nenhum arquivo parcial foi entregue e o original não foi alterado.");
        } catch (Throwable e) {
            // Falha reportada, não silenciosa: quem chama registra página
            // e motivo em pt-BR no relatório da correção.
            String detail = String.valueOf(e);
            out.error = (detail.contains("Timeout") || detail.contains("timed out"))
                ? "tempo limite do OCR local excedido nesta página"
                : "falha do OCR local nesta página";
            Log.e(TAG, "OCR local falhou [detalhe técnico: " + e + "]", e);
            return out;
        }
    }

    /**
     * Pontuação multi-passada: letras x confiança x qualidade pt-BR.
     * Palavra conhecida do dicionário pesa mais que só ter vogal: uma
     * passada que lê "resenha/mas/uma" vence outra com o mesmo nº de
     * letras lendo "resenba/mnas/umna", mesmo com confiança parecida.
     */
    private static float scoreOcrResult(OcrPageResult res) {
        if (res.letters <= 0) return 0f;
        int wordLetters = 0;
        int knownLetters = 0;
        int vowelWordLetters = 0;
        int symbols = 0;
        for (PdfOrientationAndLayoutHelper.TextBox b : res.boxes) {
            String t = b.text == null ? "" : b.text;
            for (int i = 0; i < t.length(); i++) {
                char c = t.charAt(i);
                if (!Character.isLetterOrDigit(c) && !Character.isWhitespace(c)
                    && ".,;:!?()[]'\"-–—/".indexOf(c) < 0) {
                    symbols++;
                }
            }
            for (String word : t.split("\\s+")) {
                String w = word.replaceAll("^[^\\p{L}]+|[^\\p{L}]+$", "");
                if (w.length() >= 2) {
                    wordLetters += w.length();
                    if (isKnownPtBr(w.toLowerCase(Locale.ROOT))) {
                        knownLetters += w.length();
                    } else if (w.matches(".*[aeiouáéíóúâêôãõàAEIOUÁÉÍÓÚÂÊÔÃÕÀ].*")) {
                        vowelWordLetters += w.length();
                    }
                }
            }
        }
        int rtlLetters = 0;
        for (PdfOrientationAndLayoutHelper.TextBox b : res.boxes) {
            String t = b.text == null ? "" : b.text;
            for (int i = 0; i < t.length(); i++) {
                char c = t.charAt(i);
                if ((c >= '\u0590' && c <= '\u05FF')
                    || (c >= '\u0600' && c <= '\u06FF')) {
                    rtlLetters++;
                }
            }
        }
        float knownFrac = wordLetters > 0
            ? (float) knownLetters / (float) wordLetters : 0f;
        // Página hebraica/RTL: dicionário pt-BR não penaliza.
        if (wordLetters > 0 && rtlLetters * 2 >= wordLetters) {
            knownFrac = Math.max(knownFrac, 0.8f);
        }
        float vowelFrac = wordLetters > 0
            ? (float) vowelWordLetters / (float) wordLetters : 0f;
        float quality = 0.45f + 0.85f * knownFrac + 0.25f * vowelFrac;
        float symbolPenalty = Math.max(0.4f, 1f - (float) symbols / Math.max(1, res.letters));
        return res.letters * (0.30f + 0.70f * res.avgConfidence) * quality * symbolPenalty;
    }

    /**
     * Limpeza SÓ-PARA-OCR (nunca altera o visual do PDF; a camada é
     * invisível sobre a imagem original), estilo OCRmyPDF
     * remove-background/clean + ScanTailor select-content:
     * caixa de conteúdo por projeção de tinta escura (fora dela —
     * moldura, faixa de scanner, sombra de lombada, fatia da
     * vizinha — vira branco), remoção de moldura escura das bordas
     * e, conforme o modo:
     * 0 = Sauvola (binarização adaptativa, janela via integral);
     * 1 = Wolf (variante com contraste global, melhor em sombra/
     *     papel amarelado com tinta fraca);
     * 2 = cinza limpo: achatamento de fundo (divisão pela média
     *     local larga) + contraste local por blocos (CLAHE-lite),
     *     sem binarizar — foto/ilustração e tinta cinza sobrevivem.
     * O original continua sendo uma das passadas do consenso.
     */
    private static Bitmap preprocessForOcr(Bitmap src, int mode) {
        Bitmap scaled = null;
        try {
            // Teto de tamanho: a imagem integral de página gigante estouraria
            // a memória. As caixas são normalizadas, então reduzir não afeta
            // o alinhamento da camada invisível.
            Bitmap work = src;
            if (src.getWidth() > 1200) {
                float down = 1200f / (float) src.getWidth();
                scaled = Bitmap.createScaledBitmap(src, 1200,
                    Math.max(1, Math.round(src.getHeight() * down)), true);
                work = scaled;
            }
            int w = work.getWidth();
            int h = work.getHeight();
            if (w < 80 || h < 60) return null;
            int[] pixels = new int[w * h];
            work.getPixels(pixels, 0, w, 0, 0, w, h);
            int[] gray = new int[w * h];
            int[] hist = new int[256];
            for (int i = 0; i < pixels.length; i++) {
                int px = pixels[i];
                int lum = ((Color.red(px) * 299) + (Color.green(px) * 587)
                    + (Color.blue(px) * 114)) / 1000;
                gray[i] = lum;
                hist[lum]++;
            }
            // Contraste: corta 0,5% das caudas do histograma.
            int cut = Math.max(1, pixels.length / 200);
            int lo = 0, hi = 255, acc = 0;
            while (lo < 255 && acc + hist[lo] < cut) { acc += hist[lo]; lo++; }
            acc = 0;
            while (hi > 0 && acc + hist[hi] < cut) { acc += hist[hi]; hi--; }
            if (hi - lo >= 40) {
                for (int i = 0; i < gray.length; i++) {
                    int v = (gray[i] - lo) * 255 / (hi - lo);
                    gray[i] = Math.max(0, Math.min(255, v));
                }
            }
            // Moldura escura de escaneamento: clareia faixas de borda quase
            // totalmente escuras (até 3% de cada lado).
            int bandX = Math.max(1, Math.round(w * 0.03f));
            int bandY = Math.max(1, Math.round(h * 0.03f));
            for (int y = 0; y < h; y++) {
                for (int x = 0; x < w; x++) {
                    if (x < bandX || x >= w - bandX || y < bandY || y >= h - bandY) {
                        if (gray[y * w + x] < 90) gray[y * w + x] = 255;
                    }
                }
            }
            // Caixa de conteúdo (select-content): projeção de tinta
            // escura; fora da caixa (com folga de 1%) vira branco.
            // Só apaga se a caixa for bem menor que a página e tiver
            // tinta de verdade — página de foto cheia não é cortada.
            {
                int minX = w, minY = h, maxX = -1, maxY = -1;
                int[] colDarkCount = new int[w];
                int[] rowDarkCount = new int[h];
                for (int y = 0; y < h; y++) {
                    for (int x = 0; x < w; x++) {
                        if (gray[y * w + x] < 110) {
                            colDarkCount[x]++;
                            rowDarkCount[y]++;
                        }
                    }
                }
                int colNeed = Math.max(2, h / 200);
                int rowNeed = Math.max(2, w / 200);
                for (int x = 0; x < w; x++) {
                    if (colDarkCount[x] >= colNeed) {
                        if (x < minX) minX = x;
                        if (x > maxX) maxX = x;
                    }
                }
                for (int y = 0; y < h; y++) {
                    if (rowDarkCount[y] >= rowNeed) {
                        if (y < minY) minY = y;
                        if (y > maxY) maxY = y;
                    }
                }
                if (maxX > minX && maxY > minY) {
                    int padX = Math.max(2, w / 100);
                    int padY = Math.max(2, h / 100);
                    int bx0 = Math.max(0, minX - padX);
                    int bx1 = Math.min(w - 1, maxX + padX);
                    int by0 = Math.max(0, minY - padY);
                    int by1 = Math.min(h - 1, maxY + padY);
                    boolean boxSmaller = (bx1 - bx0) < w * 0.98f
                        || (by1 - by0) < h * 0.98f;
                    if (boxSmaller) {
                        for (int y = 0; y < h; y++) {
                            for (int x = 0; x < w; x++) {
                                if (x < bx0 || x > bx1
                                    || y < by0 || y > by1) {
                                    gray[y * w + x] = 255;
                                }
                            }
                        }
                    }
                }
            }
            // Integral (soma e soma dos quadrados) p/ Sauvola/Wolf e
            // para o achatamento de fundo do modo cinza limpo.
            int win = Math.max(15, Math.min(51, Math.min(w, h) / 24)) | 1;
            int half = win / 2;
            long[] integral = new long[(w + 1) * (h + 1)];
            long[] integralSq = new long[(w + 1) * (h + 1)];
            for (int y = 0; y < h; y++) {
                long rowSum = 0;
                long rowSq = 0;
                for (int x = 0; x < w; x++) {
                    int v = gray[y * w + x];
                    rowSum += v;
                    rowSq += (long) v * v;
                    integral[(y + 1) * (w + 1) + x + 1] =
                        integral[y * (w + 1) + x + 1] + rowSum;
                    integralSq[(y + 1) * (w + 1) + x + 1] =
                        integralSq[y * (w + 1) + x + 1] + rowSq;
                }
            }
            int[] outPixels = new int[w * h];
            final double k = mode == 1 ? 0.5 : 0.22;
            final double r = 128.0;
            // Wolf: mínimo e desvio máximo globais da página.
            int globalMin = 255;
            double globalMaxStd = 1d;
            if (mode == 1) {
                for (int v : gray) {
                    if (v < globalMin) globalMin = v;
                }
            }
            // CLAHE-lite: histograma por bloco 8x8 com corte, para o
            // modo cinza limpo (contraste local sem estourar fundo).
            int tilesX = 8;
            int tilesY = 8;
            int[][] tileLo = new int[tilesY][tilesX];
            int[][] tileHi = new int[tilesY][tilesX];
            if (mode == 2) {
                for (int ty = 0; ty < tilesY; ty++) {
                    for (int tx = 0; tx < tilesX; tx++) {
                        int[] th = new int[256];
                        int x0 = tx * w / tilesX;
                        int x1 = Math.max(x0 + 1, (tx + 1) * w / tilesX);
                        int y0 = ty * h / tilesY;
                        int y1 = Math.max(y0 + 1, (ty + 1) * h / tilesY);
                        int cnt = 0;
                        for (int y = y0; y < y1 && y < h; y++) {
                            for (int x = x0; x < x1 && x < w; x++) {
                                th[gray[y * w + x]]++;
                                cnt++;
                            }
                        }
                        int cutT = Math.max(1, cnt / 100);
                        int loT = 0, hiT = 255, accT = 0;
                        while (loT < 255 && accT + th[loT] < cutT) {
                            accT += th[loT];
                            loT++;
                        }
                        accT = 0;
                        while (hiT > 0 && accT + th[hiT] < cutT) {
                            accT += th[hiT];
                            hiT--;
                        }
                        tileLo[ty][tx] = loT;
                        tileHi[ty][tx] = Math.max(loT + 20, hiT);
                    }
                }
            }
            if (mode == 1) {
                // Desvio máximo global (amostrado) antes da varredura:
                // o limiar de Wolf não pode depender da ordem.
                for (int y = 0; y < h; y += 4) {
                    int y0 = Math.max(0, y - half);
                    int y1 = Math.min(h - 1, y + half);
                    for (int x = 0; x < w; x += 4) {
                        int x0 = Math.max(0, x - half);
                        int x1 = Math.min(w - 1, x + half);
                        int n = (x1 - x0 + 1) * (y1 - y0 + 1);
                        long sum = rectSum(integral, w, x0, y0, x1, y1);
                        long sumSq = rectSum(integralSq, w, x0, y0, x1, y1);
                        double mean = (double) sum / n;
                        double var = Math.max(0d,
                            (double) sumSq / n - mean * mean);
                        double std = Math.sqrt(var);
                        if (std > globalMaxStd) globalMaxStd = std;
                    }
                }
            }
            for (int y = 0; y < h; y++) {
                int y0 = Math.max(0, y - half);
                int y1 = Math.min(h - 1, y + half);
                for (int x = 0; x < w; x++) {
                    int x0 = Math.max(0, x - half);
                    int x1 = Math.min(w - 1, x + half);
                    int n = (x1 - x0 + 1) * (y1 - y0 + 1);
                    long sum = rectSum(integral, w, x0, y0, x1, y1);
                    long sumSq = rectSum(integralSq, w, x0, y0, x1, y1);
                    double mean = (double) sum / n;
                    double var = Math.max(0, (double) sumSq / n - mean * mean);
                    double std = Math.sqrt(var);
                    int g = gray[y * w + x];
                    int v;
                    if (mode == 2) {
                        // Fundo achatado: divide pela média local
                        // larga (mean da janela) e aplica contraste
                        // do bloco; resultado em cinza, sem binarizar.
                        double flat = mean > 1d
                            ? g * 255d / Math.max(mean, 120d) : g;
                        int tx = Math.min(tilesX - 1, x * tilesX / w);
                        int ty = Math.min(tilesY - 1, y * tilesY / h);
                        int loT = tileLo[ty][tx];
                        int hiT = tileHi[ty][tx];
                        double stretched = (flat - loT) * 255d
                            / Math.max(20, hiT - loT);
                        v = (int) Math.max(0d, Math.min(255d,
                            (flat + stretched) / 2d));
                    } else if (mode == 1) {
                        double threshold = (1d - k) * mean
                            + k * globalMin
                            + k * (std / Math.max(1d, globalMaxStd))
                                * (mean - globalMin);
                        v = g < threshold ? 0 : 255;
                    } else {
                        double threshold = mean * (1 + k * (std / r - 1));
                        v = g < threshold ? 0 : 255;
                    }
                    outPixels[y * w + x] = Color.rgb(v, v, v);
                }
            }
            Bitmap out = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888);
            out.setPixels(outPixels, 0, w, 0, 0, w, h);
            return out;
        } catch (Throwable t) {
            return null;
        } finally {
            if (scaled != null) scaled.recycle();
        }
    }

    private static long rectSum(long[] integral, int w, int x0, int y0, int x1, int y1) {
        int stride = w + 1;
        return integral[(y1 + 1) * stride + x1 + 1]
            - integral[y0 * stride + x1 + 1]
            - integral[(y1 + 1) * stride + x0]
            + integral[y0 * stride + x0];
    }

    /** Inclinação estimada por perfil de projeção (-3°..3°, passo 0,5°). */
    private static float estimateSkewDegrees(Bitmap src) {
        try {
            int w = src.getWidth();
            int h = src.getHeight();
            int step = Math.max(2, Math.min(w, h) / 420);
            java.util.List<int[]> inkPoints = new ArrayList<>();
            for (int y = step; y < h - step; y += step) {
                for (int x = step; x < w - step; x += step) {
                    int px = src.getPixel(x, y);
                    int lum = ((Color.red(px) * 299) + (Color.green(px) * 587)
                        + (Color.blue(px) * 114)) / 1000;
                    if (lum < 170) inkPoints.add(new int[] { x, y });
                }
            }
            if (inkPoints.size() < 400) return 0f;
            float bestAngle = 0f;
            double bestScore = -1;
            for (float angle = -3f; angle <= 3.01f; angle += 0.5f) {
                double rad = Math.toRadians(angle);
                double sin = Math.sin(rad);
                double cos = Math.cos(rad);
                java.util.Map<Integer, Integer> rows = new java.util.HashMap<>();
                for (int[] pt : inkPoints) {
                    int row = (int) Math.round((-pt[0] * sin + pt[1] * cos) / step);
                    Integer cur = rows.get(row);
                    rows.put(row, cur == null ? 1 : cur + 1);
                }
                double score = 0;
                for (Integer count : rows.values()) {
                    score += (double) count * count;
                }
                if (score > bestScore) {
                    bestScore = score;
                    bestAngle = angle;
                }
            }
            return bestAngle;
        } catch (Throwable t) {
            return 0f;
        }
    }

    private static Bitmap rotateBitmap(Bitmap src, float degreesClockwise) {
        try {
            Matrix m = new Matrix();
            m.postRotate(degreesClockwise);
            return Bitmap.createBitmap(src, 0, 0, src.getWidth(), src.getHeight(), m, true);
        } catch (Throwable t) {
            return null;
        }
    }

    /** Caixas da imagem girada (90/180/270 horário) de volta à original. */
    private static void remapBoxesFromRotated(
        List<PdfOrientationAndLayoutHelper.TextBox> boxes, int degClockwise) {
        for (PdfOrientationAndLayoutHelper.TextBox b : boxes) {
            float x = b.x, y = b.y, w = b.w, h = b.h;
            if (degClockwise == 90) {
                b.x = y; b.y = 1f - x - w; b.w = h; b.h = w;
            } else if (degClockwise == 270) {
                b.x = 1f - y - h; b.y = x; b.w = h; b.h = w;
            } else if (degClockwise == 180) {
                b.x = 1f - x - w; b.y = 1f - y - h;
            }
            b.x = clamp01(b.x);
            b.y = clamp01(b.y);
            b.w = clamp01(b.w);
            b.h = clamp01(b.h);
        }
    }

    /** Ajuste fino das caixas após deskew (gira os centros de volta). */
    private static void remapBoxesAfterRotation(
        List<PdfOrientationAndLayoutHelper.TextBox> boxes, float skewDegrees) {
        double rad = Math.toRadians(skewDegrees);
        double cos = Math.cos(rad);
        double sin = Math.sin(rad);
        for (PdfOrientationAndLayoutHelper.TextBox b : boxes) {
            double cx = b.x + b.w / 2.0 - 0.5;
            double cy = b.y + b.h / 2.0 - 0.5;
            double rx = cx * cos - cy * sin;
            double ry = cx * sin + cy * cos;
            b.x = clamp01((float) (rx + 0.5 - b.w / 2.0));
            b.y = clamp01((float) (ry + 0.5 - b.h / 2.0));
        }
    }

    /**
     * Dicionário pt-BR frequente + termos teológicos/bíblicos: base da
     * pós-correção conservadora (só corrige para palavra conhecida) e
     * do score multi-passada (premia palavra conhecida). Não é lista de
     * "todas as palavras": fora dela, na dúvida, o OCR é mantido.
     */
    private static final java.util.Set<String> PT_BR_KNOWN = buildPtBrKnown();
    private static final java.util.Map<String, String> PT_BR_BY_UNACCENTED =
        buildPtBrByUnaccented();

    private static java.util.Set<String> buildPtBrKnown() {
        String words = "a o e de do da dos das em no na nos nas por pelo pela pelos pelas para com sem que se como mas mais muito muita muitos muitas ao aos à às um uma uns umas meu minha seu sua seus suas este esta estes estas esse essa isso isto aquele aquela aquilo eu tu ele ela nós eles elas você vocês quem qual quais quando onde porque pois porém contudo todavia entretanto assim então também já ainda só apenas mesmo até após antes depois entre sobre sob contra desde durante mediante segundo conforme não sim talvez sempre nunca jamais agora hoje ontem amanhã aqui ali lá cá bem mal melhor pior maior menor grande pequeno novo nova primeiro primeira última último outro outra outros outras todo toda todos todas cada qualquer algum alguma nenhum nenhuma certo certa próprio própria mesma tal tais tanto tanta quanto quanta vários várias poucos poucas ser é são era eram foi foram seja sejam sendo sido estar está estão estava estavam esteve estiveram há havia houve ter tem têm tinha tinham teve tiveram haver fazer faz fazem fez fizeram feito dizer diz dizem disse disseram dito poder pode podem podia pôde puderam querer quer querem quis saber sabe sabem soube conhecer conhece conheceram ver vê veem viu viram vir vem vêm veio vieram ir vai vão dar dá dão deu deram receber recebe recebeu falar fala falam falou falaram pensar pensa pensou acreditar acredita acreditou crer crê creem creu creram viver vive viveu morrer morre morreu morte vida vivo viva amar ama amou amor amarás abordar aborda abordam abordou abordada abordado abordadas abordados abordagem resenha resenhas crítica críticas critica criticam criticou análise análises analise ação ações nação nações coração corações oração orações salvação redenção aliança alianças igreja igrejas deus jesus cristo espírito santo santa santos santas bíblia bíblico bíblica capítulo capítulos versículo versículos livro livros texto textos palavra palavras história histórias teologia teológico teológica doutrina doutrinas fé graça misericórdia justiça paciência obediência sabedoria conhecimento princípio começo fim profecia profecias profeta profetas apóstolo apóstolos discípulo discípulos evangelho evangelhos reino reinos céu céus terra terras mundo mundos homem homens mulher mulheres povo povos geração gerações filho filhos filha filhas pai mãe irmão irmãos irmã irmãs senhor senhora senhores rei reis rainha príncipe sacerdotes sacerdote templo templos altar altares sacrifício sacrifícios oferta ofertas lei leis mandamento mandamentos pecado pecados perdão perdoar arrependimento batismo ceia cruz ressurreição eterna eternidade glória honra louvor adoração culto cultos pregação pregador pastor pastores missionário missão missões ministério ministérios obra obras israel judá jerusalém egito babilônia assíria pérsia grécia roma galileia judeia samaria moisés abraão isaque jacó josé davi salomão paulo pedro joão maria tiago andré felipe tomé mateus marcos lucas gênesis êxodo levítico números deuteronômio josué juízes rute samuel crônicas esdras neemias ester jó salmos provérbios eclesiastes cantares isaías jeremias lamentações ezequiel daniel oseias joel amós obadias jonas miqueias naum habacuque sofonias ageu zacarias malaquias romanos coríntios gálatas efésios filipenses colossenses tessalonicenses timóteo tito filemom hebreus apocalipse monarquia monarquias império impérios guerra guerras batalha exército exércitos cidade cidades tempo tempos ano anos dia dias noite noites manhã tarde século séculos época épocas período períodos parte partes forma formas modo modos maneira caso casos fato fatos questão questões problema problemas ponto pontos lado lados lugar lugares nome nomes número página páginas autor autores estudo estudos leitura leituras interpretação interpretações sentido sentidos significado significados verdade verdades mentira erro erros acerto dúvida dúvidas certeza certezas razão razões causa causas efeito efeitos resultado resultados consequência consequências origem origens desenvolvimento processo processos relação relações diferença diferenças semelhança importância valor valores ideia ideias pensamento pensamentos conceito conceitos teoria teorias prática práticas método métodos sistema sistemas estrutura estruturas organização sociedade cultura culturas religião religiões religioso religiosa cristão cristã cristãos judeu judia judeus grego grega gregos romano romana hebreu hebraico hebraica aramaico língua línguas idioma tradução traduções versão versões original originais manuscrito manuscritos documento documentos fonte fontes referência referências citação citações nota notas introdução conclusão conclusões resumo resumos tema temas assunto assuntos título títulos seção seções parágrafo parágrafos frase frases termo termos expressão expressões necessário necessária necessários possível possíveis impossível difícil fácil importante importantes diferente diferentes igual iguais semelhante semelhantes comum comuns especial especiais geral gerais particular particulares público pública privado social sociais político política histórico histórica históricos antigos antiga antigo moderno moderna contemporâneo humano humana humanos divino divina natural naturais espiritual espirituais moral morais bom boa bons boas mau má verdadeira verdadeiro falso falsa errada errado claro clara evidente óbvio simples complexo completa completo parcial total totais principal principais central centrais fundamental fundamentais essencial essenciais mostrar mostra mostram mostrou apresentar apresenta apresentou explicar explica explicou considerar considera considerou observar observa observou notar notou perceber percebeu entender entende entendeu compreender compreende compreendeu concluir conclui concluiu afirmar afirma afirmou negar nega negou defender defende defendeu argumentar argumenta descrever descreve descreveu relatar relata relatou narrar narra narrou contar conta contou escrever escreve escreveu escrito escritos ler lê leem leu leram começar começa começou terminar termina terminou continuar continua continuou seguir segue seguiu chegar chega chegou sair sai saiu entrar entra entrou voltar volta voltou ficar fica ficou levar leva levou trazer traz trouxe deixar deixa deixou colocar coloca colocou tirar tira tirou criar cria criou criação criador formar formou surgir surge surgiu aparecer aparece apareceu existir existe existem existiu existência permanecer permanece permaneceu mudar muda mudou mudança mudanças crescer cresce cresceu aumentar aumenta aumentou diminuir diminui diminuiu desenvolver desenvolve produzir produz produziu causar causou provocar provoca provocou resultar resulta resultou permitir permite permitiu impedir impede impediu obrigar obriga obrigou exigir exige exigiu buscar busca buscou encontrar encontra encontrou perder perde perdeu ganhar ganha ganhou entregar entrega entregou oferecer oferece ofereceu aceitar aceita aceitou recusar recusa recusou escolher escolhe escolheu decidir decide decidiu resolver resolve resolveu tentar tenta tentou conseguir consegue conseguiu alcançar alcança alcançou obter obtém obteve manter mantém manteve guardar guarda guardou proteger protege protegeu salvar salva salvou libertar liberta libertou liberdade livre livres escravo escravos escravidão cativeiro exílio retorno regresso viagem viagens caminho caminhos estrada estradas porta portas casa casas morada moradas habitação habitações tenda tendas palácio palácios campo campos montanha montanhas monte montes rio rios mar mares lago lagos deserto desertos vale vales planície planícies costa costas ilha ilhas fronteira fronteiras limite limites água águas fogo fogos vento ventos chuva chuvas nuvem nuvens sol lua estrela estrelas árvore árvores fruto frutos semente sementes planta plantas animal animais ovelha ovelhas cordeiro cordeiros pão pães vinho vinhos óleo óleos leite mel trigo trigos cevada azeite ouro prata bronze ferro cobre pedra pedras madeira madeiras tecido tecidos veste vestes mão mãos pé pés olho olhos ouvido ouvidos boca bocas cabeça cabeças rosto rostos corpo corpos alma almas sangue sangues osso ossos carne carnes pele peles cabelo cabelos força forças poderes autoridade autoridades domínio domínios governo governos justo justa justos injusto injustiça juízo juízos juiz julgamento julgamentos castigo castigos punição recompensa recompensas bênção bênçãos maldição maldições promessa promessas juramento juramentos voto votos pacto pactos acordo acordos sonho sonhos visão visões sinal sinais milagre milagres maravilha maravilhas prodígio prodígios anjo anjos demônio demônios satanás diabo espíritos mortes morto mortos ressuscitar ressuscitou túmulo túmulos sepultura";
        java.util.Set<String> set = new java.util.HashSet<>();
        for (String w : words.split(" ")) {
            if (!w.isEmpty()) set.add(w);
        }
        return set;
    }

    private static String stripPtBrAccents(String w) {
        if (w == null) return "";
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < w.length(); i++) {
            char c = w.charAt(i);
            switch (c) {
                case 'á': case 'à': case 'â': case 'ã': case 'ä': sb.append('a'); break;
                case 'é': case 'è': case 'ê': case 'ë': sb.append('e'); break;
                case 'í': case 'ì': case 'î': case 'ï': sb.append('i'); break;
                case 'ó': case 'ò': case 'ô': case 'õ': case 'ö': sb.append('o'); break;
                case 'ú': case 'ù': case 'û': case 'ü': sb.append('u'); break;
                case 'ç': sb.append('c'); break;
                case 'ñ': sb.append('n'); break;
                default: sb.append(c); break;
            }
        }
        return sb.toString();
    }

    private static java.util.Map<String, String> buildPtBrByUnaccented() {
        java.util.Map<String, String> map = new java.util.HashMap<>();
        for (String w : PT_BR_KNOWN) {
            String key = stripPtBrAccents(w);
            if (key.equals(w)) continue;
            String prev = map.get(key);
            if (prev == null) {
                map.put(key, w);
            } else if (!prev.equals(w)) {
                map.put(key, ""); // ambíguo: não corrige só pelo acento
            }
        }
        return map;
    }

    /** Palavra conhecida pt-BR (exata, ou derivação produtiva comum). */
    private static boolean isKnownPtBr(String lower) {
        if (lower == null || lower.isEmpty()) return false;
        if (PT_BR_KNOWN.contains(lower)) return true;
        // Derivações produtivas de radical conhecido: não "corrigir"
        // palavra válida só porque a forma flexionada não está na lista.
        String[] suffixes = {
            "mente", "ções", "ção", "dades", "dade", "ismos", "ismo",
            "istas", "ista", "áveis", "ível", "ável", "ando", "endo",
            "indo", "ados", "adas", "ado", "ada", "aram", "eram", "iram",
            "aria", "eria", "iria", "asse", "esse", "isse", "ava", "eva",
            "iva", "ou", "eu", "iu", "amos", "emos", "imos", "ais", "eis",
            "ares", "eres", "ires", "ar", "er", "ir", "es", "s"
        };
        for (String suf : suffixes) {
            if (lower.length() > suf.length() + 2 && lower.endsWith(suf)) {
                String stem = lower.substring(0, lower.length() - suf.length());
                if (PT_BR_KNOWN.contains(stem)
                    || PT_BR_KNOWN.contains(stem + "r")
                    || PT_BR_KNOWN.contains(stem + "a")
                    || PT_BR_KNOWN.contains(stem + "o")
                    || PT_BR_KNOWN.contains(stem + "e")) {
                    return true;
                }
            }
        }
        return false;
    }

    private static final java.util.Map<String, String> PT_BR_FIXES = buildPtBrFixes();

    private static java.util.Map<String, String> buildPtBrFixes() {
        java.util.Map<String, String> m = new java.util.HashMap<>();
        String[][] pairs = {
            {"nao", "não"}, {"tambem", "também"}, {"entao", "então"},
            {"atraves", "através"}, {"apos", "após"}, {"ate", "até"},
            {"ja", "já"}, {"so", "só"}, {"voce", "você"}, {"voces", "vocês"},
            {"biblia", "Bíblia"}, {"jesus", "Jesus"}, {"cristo", "Cristo"},
            {"deus", "Deus"}, {"espirito", "Espírito"}, {"igreja", "igreja"},
            {"capitulo", "capítulo"}, {"versiculo", "versículo"},
            {"historia", "história"}, {"teologia", "teologia"},
            {"profecia", "profecia"}, {"alianca", "aliança"},
            {"salvacao", "salvação"}, {"redencao", "redenção"},
            {"oracao", "oração"}, {"fe", "fé"}, {"graca", "graça"},
            {"misericordia", "misericórdia"}, {"justica", "justiça"},
            {"paciencia", "paciência"}, {"obediencia", "obediência"},
            {"sabedoria", "sabedoria"}, {"conhecimento", "conhecimento"},
            {"principio", "princípio"}, {"comeco", "começo"},
            {"ultimo", "último"}, {"primeiro", "primeiro"},
            {"numero", "número"}, {"pagina", "página"},
            {"publico", "público"}, {"proprio", "próprio"},
            {"possivel", "possível"}, {"dificil", "difícil"},
            {"facil", "fácil"}, {"necessario", "necessário"},
            {"importante", "importante"}, {"diferenca", "diferença"},
            {"experiencia", "experiência"}, {"consciencia", "consciência"},
            {"existencia", "existência"}, {"presenca", "presença"},
            {"forca", "força"}, {"cabeca", "cabeça"}, {"coracao", "coração"},
            {"mao", "mão"}, {"maos", "mãos"}, {"irmao", "irmão"},
            {"irmaos", "irmãos"}, {"ceu", "céu"}, {"ceus", "céus"},
            {"agua", "água"}, {"arvore", "árvore"}, {"fruto", "fruto"}
        };
        for (String[] pair : pairs) m.put(pair[0], pair[1]);
        return m;
    }

    /**
     * Pós-correção pt-BR conservadora e local, com contexto da linha:
     * ligaduras, acento de palavra conhecida e confusões reais de OCR
     * (h/b, rn/m, mn/m, n/m, i/l/1, t/r final, letra comida/duplicada).
     * Só corrige quando o candidato é palavra conhecida E o original
     * não é (ou o contexto é inequívoco, ex.: "as Sões" -> "as ações",
     * "a criica" -> "a crítica"). Empate de candidatos, nome próprio,
     * número e referência bíblica ficam como o OCR leu: correção
     * insegura não é inventada.
     */
    private static String postCorrectPtBr(String raw) {
        if (raw == null) return "";
        String s = raw
            .replace("ﬁ", "fi").replace("ﬂ", "fl")
            .replace("ﬀ", "ff").replace("ﬃ", "ffi").replace("ﬄ", "ffl")
            .replace("“", "\"").replace("”", "\"")
            .replace("‘", "'").replace("’", "'");
        String[] tokens = s.split("(?<=\\s)|(?=\\s)");
        StringBuilder sb = new StringBuilder();
        String prevCoreLower = "";
        for (String token : tokens) {
            String fixed = fixPtBrToken(token, prevCoreLower);
            sb.append(fixed);
            String core = fixed.replaceAll("^[^\\p{L}]+|[^\\p{L}]+$", "");
            if (!core.isEmpty()) prevCoreLower = core.toLowerCase(Locale.ROOT);
        }
        return sb.toString().replaceAll(" {2,}", " ").trim();
    }

    private static String fixPtBrToken(String token, String prevCoreLower) {
        if (token == null || token.trim().isEmpty()) return token == null ? "" : token;
        // Hebraico/árabe (RTL) e grego: pós-correção pt-BR nunca toca
        // (termo em língua original fica exatamente como lido).
        for (int i = 0; i < token.length(); i++) {
            char c = token.charAt(i);
            if ((c >= '\u0590' && c <= '\u05FF')
                || (c >= '\u0600' && c <= '\u06FF')
                || (c >= '\u0370' && c <= '\u03FF')) {
                return token;
            }
        }
        String core = token;
        String prefix = "";
        String suffix = "";
        while (!core.isEmpty() && !Character.isLetterOrDigit(core.charAt(0))) {
            prefix += core.charAt(0);
            core = core.substring(1);
        }
        while (!core.isEmpty() && !Character.isLetterOrDigit(core.charAt(core.length() - 1))) {
            suffix = core.charAt(core.length() - 1) + suffix;
            core = core.substring(0, core.length() - 1);
        }
        if (core.length() < 2) return token;
        String lower = core.toLowerCase(Locale.ROOT);

        // Contexto inequívoco antes de qualquer regra genérica.
        boolean prevArticle = "a o as os uma um umas uns da do das dos na no nas nos pela pelo".contains(" " + prevCoreLower + " ")
            || prevCoreLower.equals("a") || prevCoreLower.equals("o")
            || prevCoreLower.equals("as") || prevCoreLower.equals("os");
        if ((lower.equals("sões") || lower.equals("soes") || lower.equals("sães"))
            && (prevCoreLower.equals("as") || prevCoreLower.equals("das")
                || prevCoreLower.equals("nas") || prevCoreLower.equals("pelas")
                || prevCoreLower.equals("suas") || prevCoreLower.equals("estas")
                || prevCoreLower.equals("essas"))) {
            return prefix + matchCase(core, "ações") + suffix;
        }
        if (lower.equals("sao")
            && (prevCoreLower.equals("eles") || prevCoreLower.equals("elas")
                || prevCoreLower.equals("que") || prevCoreLower.equals("não")
                || prevCoreLower.equals("nao"))) {
            return prefix + matchCase(core, "são") + suffix;
        }
        // Substantivo com artigo: "a critica/analise" é o substantivo
        // acentuado; sem artigo, a forma verbal também é válida e fica.
        if (prevArticle && lower.equals("critica")) {
            return prefix + matchCase(core, "crítica") + suffix;
        }
        if (prevArticle && lower.equals("analise")) {
            return prefix + matchCase(core, "análise") + suffix;
        }

        // Números e referências (3:16, 1Co, 1948) intactos. Dígito
        // dentro de palavra só vira letra se o resultado for conhecido.
        boolean hasDigit = core.matches(".*\\d.*");
        if (hasDigit) {
            String digitFixed = bestKnownCandidate(
                lower.replace('1', 'l').replace('0', 'o'), prevArticle);
            if (digitFixed == null) {
                digitFixed = bestKnownCandidate(
                    lower.replace('1', 'i').replace('0', 'o'), prevArticle);
            }
            if (digitFixed == null) return token;
            return prefix + matchCase(core, digitFixed) + suffix;
        }

        // Palavra já conhecida (inclusive nome próprio/teológico da
        // lista): não mexe, salvo acento inequívoco da lista fixa.
        String mapped = PT_BR_FIXES.get(lower);
        if (isKnownPtBr(lower)) {
            if (mapped != null && !mapped.equalsIgnoreCase(core)
                && stripPtBrAccents(mapped.toLowerCase(Locale.ROOT)).equals(lower)) {
                return prefix + matchCase(core, mapped) + suffix;
            }
            return token;
        }
        if (mapped != null) {
            return prefix + matchCase(core, mapped) + suffix;
        }
        String candidate = bestKnownCandidate(lower, prevArticle);
        if (candidate == null) return token;
        return prefix + matchCase(core, candidate) + suffix;
    }

    /** Preserva caixa do original (MAIÚSCULA/Capitalizada/minúscula). */
    private static String matchCase(String original, String candidate) {
        if (candidate == null || candidate.isEmpty()) return candidate;
        boolean allUpper = original.equals(original.toUpperCase(Locale.ROOT))
            && !original.equals(original.toLowerCase(Locale.ROOT));
        if (allUpper) return candidate.toUpperCase(Locale.ROOT);
        if (!original.isEmpty() && Character.isUpperCase(original.charAt(0))
            && Character.isLowerCase(candidate.charAt(0))) {
            return Character.toUpperCase(candidate.charAt(0))
                + candidate.substring(1);
        }
        return candidate;
    }

    /**
     * Melhor candidato conhecido para palavra desconhecida, ou null se
     * nenhum/empate (inseguro). Custos: acento 1, confusão OCR 2,
     * transposição/duplicada 3, letra comida/inserida 4, troca genérica
     * 6 (só palavra longa). Ex.: resenba->resenha (b/h), mnas->mas e
     * umna->uma (mn/m), abordat->abordar (t/r final), criica->crítica
     * com artigo (t comida + acento), anáise->análise (l comida).
     */
    private static String bestKnownCandidate(String lower, boolean prevArticle) {
        if (lower == null || lower.length() < 2) return null;
        if (isKnownPtBr(lower)) return lower;
        java.util.Map<String, Integer> candidates = new java.util.HashMap<>();
        addKnownCandidate(candidates, lower, 0, prevArticle);
        // Acento restaurado de forma única.
        String accented = PT_BR_BY_UNACCENTED.get(lower);
        if (accented != null && !accented.isEmpty()) {
            addKnownCandidate(candidates, accented, 1, prevArticle);
        }
        int len = lower.length();
        // Confusões de um caractere.
        String[][] confusions = {
            {"h", "b"}, {"b", "h"}, {"n", "m"}, {"m", "n"},
            {"i", "l"}, {"l", "i"}, {"c", "e"}, {"e", "c"}
        };
        for (int i = 0; i < len; i++) {
            for (String[] pair : confusions) {
                if (lower.substring(i, i + 1).equals(pair[0])) {
                    addKnownCandidate(candidates,
                        lower.substring(0, i) + pair[1] + lower.substring(i + 1),
                        2, prevArticle);
                }
            }
        }
        // t/r só no fim (abordat -> abordar; t interno é comum demais).
        if (lower.endsWith("t")) {
            addKnownCandidate(candidates,
                lower.substring(0, len - 1) + "r", 2, prevArticle);
        }
        // Dígrafos confundidos: rn/m, mn/m, cl/d.
        String[][] digraphs = {
            {"rn", "m"}, {"m", "rn"}, {"mn", "m"}, {"cl", "d"}
        };
        for (String[] pair : digraphs) {
            int from = 0;
            while (true) {
                int idx = lower.indexOf(pair[0], from);
                if (idx < 0) break;
                addKnownCandidate(candidates,
                    lower.substring(0, idx) + pair[1]
                        + lower.substring(idx + pair[0].length()),
                    2, prevArticle);
                from = idx + 1;
            }
        }
        if (len >= 4) {
            // Letra duplicada/comida a mais: apaga uma.
            for (int i = 0; i < len; i++) {
                addKnownCandidate(candidates,
                    lower.substring(0, i) + lower.substring(i + 1),
                    3, prevArticle);
            }
            // Transposição de vizinhas.
            for (int i = 0; i + 1 < len; i++) {
                addKnownCandidate(candidates,
                    lower.substring(0, i) + lower.charAt(i + 1)
                        + lower.charAt(i) + lower.substring(i + 2),
                    3, prevArticle);
            }
            // Letra comida: insere uma (alfabeto + ç).
            String letters = "abcdefghijklmnopqrstuvwxyzçáéíóúâêôãõ";
            for (int i = 0; i <= len; i++) {
                for (int j = 0; j < letters.length(); j++) {
                    addKnownCandidate(candidates,
                        lower.substring(0, i) + letters.charAt(j)
                            + lower.substring(i),
                        4, prevArticle);
                }
            }
        }
        if (len >= 7) {
            // Troca genérica só em palavra longa e se for única.
            String letters = "abcdefghijklmnopqrstuvwxyzç";
            for (int i = 0; i < len; i++) {
                for (int j = 0; j < letters.length(); j++) {
                    if (letters.charAt(j) == lower.charAt(i)) continue;
                    addKnownCandidate(candidates,
                        lower.substring(0, i) + letters.charAt(j)
                            + lower.substring(i + 1),
                        6, prevArticle);
                }
            }
        }
        String best = null;
        int bestCost = Integer.MAX_VALUE;
        boolean tie = false;
        for (java.util.Map.Entry<String, Integer> entry : candidates.entrySet()) {
            String cand = entry.getKey();
            int cost = entry.getValue();
            if (cand.equals(lower)) continue;
            if (cost < bestCost) {
                best = cand;
                bestCost = cost;
                tie = false;
            } else if (cost == bestCost && !cand.equals(best)) {
                tie = true;
            }
        }
        if (best == null || tie) return null;
        // Teto de custo por tamanho: palavra curta exige confusão clara.
        int maxCost = len <= 3 ? 2 : (len <= 6 ? 5 : 6);
        return bestCost <= maxCost ? best : null;
    }

    private static void addKnownCandidate(
        java.util.Map<String, Integer> candidates,
        String form,
        int cost,
        boolean prevArticle
    ) {
        if (form == null || form.isEmpty()) return;
        if (isKnownPtBr(form)) {
            // Com artigo, a forma sem acento perde para o substantivo
            // acentuado de mesmo custo (a criica -> a crítica).
            String accentedAlt = PT_BR_BY_UNACCENTED.get(form);
            int effectiveCost = cost + (prevArticle
                && accentedAlt != null && !accentedAlt.isEmpty()
                && !accentedAlt.equals(form) ? 1 : 0);
            Integer prev = candidates.get(form);
            if (prev == null || effectiveCost < prev) {
                candidates.put(form, effectiveCost);
            }
        }
        // Forma gerada sem acento pode ser o substantivo acentuado:
        // com artigo ele vence a forma verbal de mesmo custo
        // (a criica -> a crítica, não "a critica").
        String accented = PT_BR_BY_UNACCENTED.get(form);
        if (accented != null && !accented.isEmpty()
            && !accented.equals(form)) {
            int accentedCost = cost + (prevArticle ? 0 : 1);
            Integer prev = candidates.get(accented);
            if (prev == null || accentedCost < prev) {
                candidates.put(accented, accentedCost);
            }
        }
    }

    // =========================================================================
    // UTILITÁRIOS INTERNOS
    // =========================================================================

    /** Proporção visual (largura/altura como exibida) da folha. */
    private static float effectiveRatio(PDPage page) {
        if (page == null) return 0f;
        PDRectangle box = PdfOrientationAndLayoutHelper.getEffectiveBox(page);
        int rot = PdfOrientationAndLayoutHelper.normalizeRotation(page.getRotation());
        boolean swapped = rot == 90 || rot == 270;
        float effW = swapped ? box.getHeight() : box.getWidth();
        float effH = swapped ? box.getWidth() : box.getHeight();
        if (effW <= 1f || effH <= 1f) return 0f;
        return effW / effH;
    }

    /** Dimensões visuais [largura, altura] da folha como exibida. */
    private static float[] effectiveDims(PDPage page) {
        if (page == null) return new float[] { 0f, 0f };
        PDRectangle box = PdfOrientationAndLayoutHelper.getEffectiveBox(page);
        int rot = PdfOrientationAndLayoutHelper.normalizeRotation(page.getRotation());
        boolean swapped = rot == 90 || rot == 270;
        return swapped
            ? new float[] { box.getHeight(), box.getWidth() }
            : new float[] { box.getWidth(), box.getHeight() };
    }

    private static float medianFloat(java.util.List<Float> values) {
        if (values == null || values.isEmpty()) return 0f;
        java.util.List<Float> sorted = new java.util.ArrayList<>(values);
        java.util.Collections.sort(sorted);
        int mid = sorted.size() / 2;
        if (sorted.size() % 2 == 1) return sorted.get(mid);
        return (sorted.get(mid - 1) + sorted.get(mid)) * 0.5f;
    }

    private static File requirePdfFile(String rawPath) {
        File file = LibraryCatalogDb.resolveReadableFile(rawPath);
        if (file == null || !file.exists() || !file.isFile()) {
            throw new IllegalArgumentException("Arquivo PDF não encontrado no aparelho: " + rawPath);
        }
        return file;
    }

    /**
     * Prioriza páginas do corpo do livro (evitando depender de capa/folha em branco na pág. 1).
     */
    private static List<Integer> pickAuditSamplePages(int totalPages) {
        List<Integer> list = new ArrayList<>();
        if (totalPages <= 6) {
            for (int i = 1; i <= totalPages; i++) list.add(i);
            return list;
        }
        int[] candidates = new int[] {
            Math.min(totalPages, 2),
            Math.min(totalPages, 4),
            Math.min(totalPages, Math.max(5, totalPages / 5)),
            Math.min(totalPages, Math.max(6, totalPages / 2)),
            Math.min(totalPages, Math.max(7, (totalPages * 3) / 4)),
            Math.min(totalPages, Math.max(8, totalPages - 1))
        };
        for (int p : candidates) {
            if (p >= 1 && p <= totalPages && !list.contains(p)) list.add(p);
        }
        return list;
    }

    /**
     * Sondagem de orientação do separador: primeiras 8 folhas (frontispício
     * girado) + até 16 espaçadas pelo livro. Precisão > velocidade: livro
     * misto com folha girada isolada precisa ser enxergado.
     */
    private static List<Integer> pickSplitProbePages(int totalPages) {
        List<Integer> list = new ArrayList<>();
        for (int p = 1; p <= Math.min(8, totalPages); p++) list.add(p);
        if (totalPages > 8) {
            int steps = 16;
            for (int s = 0; s < steps; s++) {
                int p = 1 + (int) Math.round((double) s * (totalPages - 1) / (steps - 1));
                if (p >= 1 && p <= totalPages && !list.contains(p)) list.add(p);
            }
        }
        java.util.Collections.sort(list);
        return list;
    }

    private static PageExtraction makeEmptyExtraction() {
        PageExtraction e = new PageExtraction();
        e.method = "empty";
        e.text = "";
        e.boxes = new JSONArray();
        return e;
    }

    private static JSONArray serializeBoxes(List<PdfOrientationAndLayoutHelper.TextBox> list) {
        JSONArray arr = new JSONArray();
        if (list == null) return arr;
        for (PdfOrientationAndLayoutHelper.TextBox b : list) {
            try {
                JSONObject o = new JSONObject();
                o.put("t", b.text);
                o.put("x", round4(b.x));
                o.put("y", round4(b.y));
                o.put("w", round4(b.w));
                o.put("h", round4(b.h));
                arr.put(o);
            } catch (Exception ignored) {
            }
        }
        return arr;
    }

    private static double round4(float v) {
        return Math.round(v * 10000.0d) / 10000.0d;
    }

    private static float clamp01(float v) {
        if (Float.isNaN(v) || Float.isInfinite(v)) return 0f;
        return Math.max(0f, Math.min(1f, v));
    }

    private static String normalizeText(String raw) {
        if (raw == null) return "";
        return raw
            .replace("\r\n", "\n")
            .replace('\r', '\n')
            .replaceAll("[ \\t\\f\\x0B]+", " ")
            .replaceAll(" *\\n *", "\n")
            .replaceAll("\\n{3,}", "\n\n")
            .trim();
    }

    private static int countNonSpace(String s) {
        if (s == null || s.isEmpty()) return 0;
        int c = 0;
        for (int i = 0; i < s.length(); i++) {
            if (!Character.isWhitespace(s.charAt(i))) c++;
        }
        return c;
    }

    private static int countLettersAndDigits(String s) {
        if (s == null || s.isEmpty()) return 0;
        int c = 0;
        for (int i = 0; i < s.length(); i++) {
            if (Character.isLetterOrDigit(s.charAt(i))) c++;
        }
        return c;
    }

    /**
     * Mensagem para a tela, sempre em pt-BR com contexto. Exceção técnica
     * crua (ex.: IllegalArgumentException de ordenação, IOException do
     * PDFBox em inglês) nunca sobe para o JS: o detalhe vai só para o log
     * e o usuário recebe o motivo em português. Mensagens nossas já em
     * pt-BR (prefixos conhecidos) passam intactas.
     */
    static String userFacingMessage(Throwable t, String contextPtBr) {
        String m = t == null ? null : t.getMessage();
        if (m != null && isPtBrUserMessage(m.trim())) return m.trim();
        Log.e(TAG, contextPtBr + " [detalhe técnico: " + t + "]", t);
        return contextPtBr;
    }

    private static boolean isPtBrUserMessage(String m) {
        if (m == null || m.isEmpty()) return false;
        String[] prefixes = {
            "LOCAL_STOPPED", "Pasta de destino", "A pasta de destino",
            "PDF ", "Arquivo PDF", "Nenhuma ", "Nenhum ", "Folha ",
            "Tempo limite", "Validação do PDF", "Não foi possível",
            "Correção ", "OCR local", "O OCR", "O PDF", "Página ",
            "Informe ", "Marcação manual", "Erro de leitura",
            "Erro no OCR", "Falha na", "Falha ao", "PDF muito grande",
            "PDF protegido", "PDF sem páginas", "Memória insuficiente",
            "Versão nova descartada"
        };
        for (String p : prefixes) {
            if (m.startsWith(p)) return true;
        }
        return false;
    }

    private static void closeQuietly(PDDocument doc) {
        if (doc != null) {
            try { doc.close(); } catch (Exception ignored) {}
        }
    }

    private static int setLowPriority() {
        try {
            int prev = Process.getThreadPriority(Process.myTid());
            Process.setThreadPriority(Process.THREAD_PRIORITY_BACKGROUND);
            return prev;
        } catch (Exception ignored) {
            return Process.THREAD_PRIORITY_DEFAULT;
        }
    }

    private static void restorePriority(int prev) {
        try {
            Process.setThreadPriority(prev);
        } catch (Exception ignored) {
        }
    }
}

// FIM PdfGeometryAndSpreadEngine.java

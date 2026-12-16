package com.fabio.estudobiblico.plugins;

import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Rect;
import android.graphics.pdf.PdfRenderer;
import android.os.Environment;
import android.os.ParcelFileDescriptor;
import android.os.Process;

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
import com.tom_roush.pdfbox.pdmodel.common.PDRectangle;
import com.tom_roush.pdfbox.text.PDFTextStripper;
import com.tom_roush.pdfbox.text.TextPosition;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.io.IOException;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.concurrent.TimeUnit;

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
 *    Na dúvida, a folha fica inteira e o caso é reportado para revisão/IA.
 *    O novo PDF é vetorial (recorte das caixas, sem rasterizar), validado em
 *    arquivo temporário antes de virar definitivo; o original nunca muda.
 */
public class PdfGeometryAndSpreadEngine {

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
                boolean canReuse = !("empty".equals(cachedMethod) && useOcrFallback);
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
                        renderer = new PdfRenderer(pfd);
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
                nextStatus = "needs_ai";
                note = "OCR off-line falhou em " + totFail + " página(s) com texto visual (" +
                    (totDig + totOcr) + "/" + totalPages + " págs. lidas). Encaminhado para Enviar p/ IA.";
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
            String errMsg = e.getMessage() != null && !e.getMessage().trim().isEmpty()
                ? e.getMessage().trim()
                : "Erro de leitura durante o OCR off-line.";
            markPdfAuditStatus(absPath, "needs_ai", "Erro no OCR off-line: " + errMsg, false, false);
            throw e;
        } finally {
            if (renderer != null) try { renderer.close(); } catch (Exception ignored) {}
            if (pfd != null) try { pfd.close(); } catch (Exception ignored) {}
            closeQuietly(doc);
            restorePriority(prevPrio);
        }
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
        if (countNonSpace(digital.text) >= MIN_DIGITAL_CHARS && digital.boxes.length() > 0) {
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
                localRenderer = new PdfRenderer(localPfd);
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
        try {
            BoxCapturingStripper stripper = new BoxCapturingStripper();
            stripper.setStartPage(pageNum1Based);
            stripper.setEndPage(pageNum1Based);
            String rawText = stripper.getText(doc);

            List<PdfOrientationAndLayoutHelper.TextBox> ordered =
                PdfOrientationAndLayoutHelper.reorderBoxesInReadingOrder(stripper.boxes);
            String orderedText = normalizeText(PdfOrientationAndLayoutHelper.joinBoxesToPlainText(ordered));
            String finalText = countNonSpace(orderedText) >= Math.max(10, countNonSpace(rawText) / 2)
                ? orderedText
                : normalizeText(rawText);

            out.text = finalText;
            out.boxes = serializeBoxes(ordered);
            if (countNonSpace(finalText) > 0) {
                out.method = "digital";
            }
        } catch (Exception ignored) {
        }
        return out;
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
        PdfOrientationAndLayoutHelper.TextBox b = new PdfOrientationAndLayoutHelper.TextBox();
        b.text = clean;
        b.x = clamp01(minX / pageW);
        b.y = clamp01(minY / pageH);
        b.w = clamp01((maxX - minX) / pageW);
        b.h = clamp01((maxY - minY) / pageH);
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
            InputImage image = InputImage.fromBitmap(bmp, 0);
            Text result;
            synchronized (ocrLock) {
                TextRecognizer rec = getRecognizerLocked();
                result = Tasks.await(rec.process(image), OCR_TIMEOUT_SEC, TimeUnit.SECONDS);
            }

            List<PdfOrientationAndLayoutHelper.TextBox> rawBoxes = new ArrayList<>();
            if (result != null) {
                for (Text.TextBlock block : result.getTextBlocks()) {
                    for (Text.Line line : block.getLines()) {
                        String lt = line.getText() != null ? line.getText().replaceAll("\\s+", " ").trim() : "";
                        if (lt.isEmpty()) continue;

                        Rect rect = line.getBoundingBox();
                        if (rect != null && rect.width() > 0 && rect.height() > 0) {
                            PdfOrientationAndLayoutHelper.TextBox tb = new PdfOrientationAndLayoutHelper.TextBox();
                            tb.text = lt;
                            tb.x = clamp01(rect.left / (float) bmpW);
                            tb.y = clamp01(rect.top / (float) bmpH);
                            tb.w = clamp01(rect.width() / (float) bmpW);
                            tb.h = clamp01(rect.height() / (float) bmpH);
                            rawBoxes.add(tb);
                        }
                    }
                }
            }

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
            : (prev != null ? prev.optString("ocrStatus", "needs_ai") : "needs_ai");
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
        ensurePdfBoxReady();
        File file = LibraryCatalogDb.resolveReadableFile(rawPath);
        if (file == null || !file.exists() || !file.isFile()) {
            return markPdfAuditStatus(rawPath, "needs_ai", "Arquivo PDF não encontrado no aparelho.", false, false);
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
                        renderer = new PdfRenderer(pfd);
                    }
                    TextRecognizer rec;
                    synchronized (ocrLock) {
                        rec = getRecognizerLocked();
                    }
                    orientRes = PdfOrientationAndLayoutHelper.detectScannedPageOrientation(
                        renderer, p - 1, rec, ocrLock, preferredAddCW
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
                    renderer = new PdfRenderer(pfd);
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

            for (int p : samplePages) {
                PDPage pg = doc.getPage(p - 1);
                PDRectangle box = PdfOrientationAndLayoutHelper.getEffectiveBox(pg);
                int pageRot = PdfOrientationAndLayoutHelper.normalizeRotation(pg.getRotation());
                boolean swapped = pageRot == 90 || pageRot == 270;
                float effW = swapped ? box.getHeight() : box.getWidth();
                float effH = swapped ? box.getWidth() : box.getHeight();
                if (effW <= 1f || effH <= 1f) continue;
                float ratio = effW / effH;
                Integer sampleAdd = sampleOrientation.get(p);
                int addCW = sampleAdd != null ? sampleAdd : 0;
                boolean sideways = addCW == 90 || addCW == 270;
                boolean normalCandidate = ratio >= DEFAULT_SPREAD_RATIO && ratio <= 1.90f
                    && (addCW == 0 || addCW == 180 || invertedDominant);
                boolean rotatedCandidate = ratio <= (1f / DEFAULT_SPREAD_RATIO)
                    && ratio >= (1f / 1.90f) && sideways;
                if (!normalCandidate && !rotatedCandidate) {
                    if (sideways && ratio < 1f) sampledSingleVertical++;
                    continue;
                }
                try {
                    if (renderer == null) {
                        pfd = ParcelFileDescriptor.open(file, ParcelFileDescriptor.MODE_READ_ONLY);
                        renderer = new PdfRenderer(pfd);
                    }
                    // Girar primeiro (addCW), confirmar/separar depois.
                    PdfOrientationAndLayoutHelper.SpreadContentResult content =
                        PdfOrientationAndLayoutHelper.analyzeSpreadContent(renderer, p - 1, addCW);
                    if (normalCandidate) {
                        sampledNormalChecked++;
                        if (content.confirmed) sampledNormalConfirmed++;
                        else if (uncertainReason.isEmpty()) uncertainReason = content.reason;
                    } else {
                        sampledRotatedChecked++;
                        if (content.confirmed) sampledRotatedConfirmed++;
                        else {
                            sampledSingleVertical++;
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
            if (sidewaysDominant && portraitPages > 0) {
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
                ocrStatus = "needs_ai";
                baseNote = "OCR off-line falhou em " + cachedFail + " página(s) com texto visual. Encaminhado para Enviar p/ IA.";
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
                    .append(" folha(s) dupla(s) girada(s): primeiro girar ")
                    .append(dominantNonZeroCW).append("°, depois separar. ");
            }
            if (uncertainSpreadPagesCount > 0) {
                noteSb.append(uncertainSpreadPagesCount)
                    .append(" folha(s) possivelmente dupla(s), sem confirmação segura");
                if (!uncertainReason.isEmpty()) noteSb.append(" (").append(uncertainReason).append(")");
                noteSb.append("; não serão cortadas sem revisão/IA. ");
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
                : (e.getMessage() != null ? e.getMessage() : "PDF protegido ou ilegível off-line.");
            cacheDb.saveAuditStatus(
                absPath, fileSize, mtime, 0,
                "needs_ai", 0, 0, 0, 0,
                false, 0, false, 0, true,
                "Falha na leitura off-line: " + errMsg,
                PdfTextCacheDb.CURRENT_LAYOUT_AUDIT_VERSION, 0, 0, 0, 0
            );
            JSObject out = new JSObject();
            out.put("ok", true);
            out.put("fromCache", false);
            out.put("path", absPath);
            out.put("pageCount", 0);
            out.put("ocrStatus", "needs_ai");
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
        ensurePdfBoxReady();
        File srcFile = requirePdfFile(rawPath);
        float ratioThreshold = (float) Math.max(1.16d,
            Math.min(1.60d, minAspectRatio <= 0 ? DEFAULT_SPREAD_RATIO : minAspectRatio));
        float overlap = (float) Math.max(0.0d, Math.min(0.015d, overlapPct));
        final long deadlineMs = System.currentTimeMillis() + 180_000L;
        final int maxVisualOrientChecks = 24;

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
            for (int p : pickAuditSamplePages(totalPages)) {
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
                            renderer = new PdfRenderer(pfd);
                        }
                        TextRecognizer rec;
                        synchronized (ocrLock) {
                            rec = getRecognizerLocked();
                        }
                        r = PdfOrientationAndLayoutHelper.detectScannedPageOrientation(
                            renderer, p - 1, rec, ocrLock, preferredAddCW);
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
            int normalSpreadCount = 0;
            int rotatedSpreadCount = 0;
            int uncertainCount = 0;
            int singleVerticalCount = 0;
            String firstUncertainReason = "";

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

                if (ratio >= ratioThreshold && ratio <= 1.90f) {
                    // Folha deitada: só é dupla normal se o texto estiver em
                    // pé (ou invertido 180°, caso em que gira e separa).
                    if (sampleAdd != null) {
                        addCW = sampleAdd;
                        normalCandidate = addCW == 0 || addCW == 180;
                    } else if (invertedDominant) {
                        addCW = 180;
                        normalCandidate = true;
                    } else if (!sidewaysDominant) {
                        addCW = 0;
                        normalCandidate = true;
                    } else {
                        uncertainCount++;
                        if (firstUncertainReason.isEmpty()) {
                            firstUncertainReason = "orientação da folha deitada não confirmada";
                        }
                        continue;
                    }
                } else if (ratio <= (1f / ratioThreshold) && ratio >= (1f / 1.90f)) {
                    // Folha na vertical: só é candidata a dupla girada com
                    // texto lateral confiante. Sem isso, é página simples.
                    if (sampleAdd != null && (sampleAdd == 90 || sampleAdd == 270)) {
                        addCW = sampleAdd;
                        rotatedCandidate = true;
                    } else if (sidewaysDominant) {
                        addCW = dominantSidewaysCW;
                        rotatedCandidate = true;
                    } else if (sampleAdd != null && (sampleAdd == 90 || sampleAdd == 270)) {
                        singleVerticalCount++;
                        continue;
                    } else {
                        continue;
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
                        renderer = new PdfRenderer(pfd);
                    }
                } catch (Exception e) {
                    uncertainCount++;
                    if (firstUncertainReason.isEmpty()) {
                        firstUncertainReason = "não foi possível renderizar a folha para confirmação";
                    }
                    continue;
                }
                PdfOrientationAndLayoutHelper.SpreadContentResult content =
                    PdfOrientationAndLayoutHelper.analyzeSpreadContent(renderer, i, addCW);
                if (!content.confirmed) {
                    if (rotatedCandidate) {
                        // Sem duas metades confirmadas, trata como página
                        // simples com texto vertical: não vira e não corta.
                        singleVerticalCount++;
                    } else {
                        uncertainCount++;
                    }
                    if (firstUncertainReason.isEmpty() && !content.reason.isEmpty()) {
                        firstUncertainReason = content.reason;
                    }
                    continue;
                }

                splitPerPage[i] = true;
                rotatedSpreadPerPage[i] = rotatedCandidate;
                addCWPerPage[i] = PdfOrientationAndLayoutHelper.normalizeRotation(addCW);
                gutterPerPage[i] = content.gutterFraction;
                if (rotatedCandidate) rotatedSpreadCount++;
                else normalSpreadCount++;
            }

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
                        (firstUncertainReason.isEmpty() ? "" : " (" + firstUncertainReason + ")") +
                        ". Encaminhe para revisão ou para a IA gratuita; nenhum arquivo foi gerado.")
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
                noOp.put("message", msg);
                return noOp;
            }

            File outDir = resolveSafeOutputDir(customOutputDir);
            String suffix = rotatedSpreadCount > 0
                ? " (Corrigido e Separado)"
                : " (Páginas Separadas)";
            outFile = buildUniqueOutputFile(outDir, srcFile.getName(), suffix);
            tempFile = new File(outDir, ".tmp-separador-" + System.currentTimeMillis() + "-" + outFile.getName());

            outDoc = new PDDocument(MemoryUsageSetting.setupTempFileOnly());
            int keptSinglePages = 0;
            for (int i = 0; i < totalPages; i++) {
                PDPage srcPage = srcDoc.getPage(i);
                if (!splitPerPage[i]) {
                    // Página simples/duvidosa/vertical: cópia integral, sem
                    // girar e sem cortar.
                    outDoc.importPage(srcPage);
                    keptSinglePages++;
                    continue;
                }
                int finalRot = PdfOrientationAndLayoutHelper.normalizeRotation(
                    srcPage.getRotation() + addCWPerPage[i]);
                PDRectangle box = PdfOrientationAndLayoutHelper.getEffectiveBox(srcPage);
                PDRectangle[] halves = PdfOrientationAndLayoutHelper.computeVisualLeftRightRects(
                    box, finalRot, gutterPerPage[i], overlap);
                PDRectangle firstRect = rightToLeft ? halves[1] : halves[0];
                PDRectangle secondRect = rightToLeft ? halves[0] : halves[1];

                PDPage p1 = outDoc.importPage(srcPage);
                p1.setRotation(finalRot);
                p1.setMediaBox(firstRect);
                p1.setCropBox(firstRect);
                PdfOrientationAndLayoutHelper.clearAuxiliaryPageBoxes(p1);

                PDPage p2 = outDoc.importPage(srcPage);
                p2.setRotation(finalRot);
                p2.setMediaBox(secondRect);
                p2.setCropBox(secondRect);
                PdfOrientationAndLayoutHelper.clearAuxiliaryPageBoxes(p2);
            }
            outDoc.save(tempFile);
            int expectedOutputPages = totalPages + spreadSourceCount;
            validateSeparatedPdf(tempFile, expectedOutputPages, splitPerPage, addCWPerPage);
            if (!tempFile.renameTo(outFile)) {
                throw new IllegalStateException(
                    "O PDF separado foi validado, mas não foi possível movê-lo para o nome final na pasta de destino. Nenhum arquivo quebrado foi entregue.");
            }
            tempFile = null;
            int outputPages = expectedOutputPages;

            String msg = "PDF separado salvo em: " + outFile.getName() + " (" + outputPages +
                " págs. • " + normalSpreadCount + " dupla(s) deitada(s) • " +
                rotatedSpreadCount + " dupla(s) girada(s), giradas antes de separar" +
                (uncertainCount > 0
                    ? " • " + uncertainCount + " folha(s) duvidosa(s) mantida(s) inteira(s) para revisão/IA"
                    : "") +
                (singleVerticalCount > 0
                    ? " • " + singleVerticalCount + " página(s) simples vertical(is) sem virar/cortar"
                    : "") + ").";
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
            out.put("keptSinglePages", keptSinglePages);
            out.put("rightToLeft", rightToLeft);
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
            if (t instanceof Exception) {
                throw (Exception) t;
            }
            throw new IllegalStateException(t.getMessage() != null ? t.getMessage() : "Erro interno ao separar páginas duplas.");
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
            String status = prev != null ? prev.optString("ocrStatus", "needs_ai") : "needs_ai";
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

    /**
     * Reabre o temporário e confere contagem, tamanho e dimensões. As metades
     * separadas precisam ficar em proporção de página simples; qualquer
     * incoerência apaga o temporário (quem chama) e nada é entregue.
     */
    private static void validateSeparatedPdf(
        File tempFile,
        int expectedOutputPages,
        boolean[] splitPerPage,
        int[] addCWPerPage
    ) throws Exception {
        if (tempFile == null || !tempFile.exists() || tempFile.length() < 1024L) {
            throw new IllegalStateException("Validação do PDF separado falhou: arquivo temporário vazio ou pequeno demais. Nenhum arquivo foi gerado.");
        }
        PDDocument check = null;
        try {
            check = PDDocument.load(tempFile, MemoryUsageSetting.setupTempFileOnly());
            int pages = check.getNumberOfPages();
            if (pages != expectedOutputPages) {
                throw new IllegalStateException(
                    "Validação do PDF separado falhou: esperadas " + expectedOutputPages +
                    " páginas, encontradas " + pages + ". Nenhum arquivo foi gerado.");
            }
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
                    if (splitPerPage[i]) {
                        float halfRatio = effW / effH;
                        if (halfRatio < 0.34f || halfRatio > 0.92f) {
                            throw new IllegalStateException(
                                "Validação do PDF separado falhou: metade separada com proporção incoerente (" +
                                halfRatio + "). Nenhum arquivo foi gerado.");
                        }
                    }
                }
            }
        } finally {
            closeQuietly(check);
        }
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
    // UTILITÁRIOS INTERNOS
    // =========================================================================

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

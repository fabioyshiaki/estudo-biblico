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
 * 3. Operações totalmente separáveis:
 *    - Corrigir Texto Vertical / Orientação (somente rotação -> novo PDF em pé)
 *    - Dividir Páginas Duplas (detecção real da calha central -> novo PDF em páginas simples,
 *      limpando TrimBox/BleedBox/ArtBox sem nunca alterar o arquivo original).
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

        String finalStatus = (ocrStatus != null && !ocrStatus.trim().isEmpty())
            ? ocrStatus.trim()
            : (prev != null ? prev.optString("ocrStatus", "needs_ai") : "needs_ai");
        String finalNote = (note != null && !note.trim().isEmpty())
            ? note.trim()
            : (prev != null ? prev.optString("note", "") : "");

        cacheDb.saveAuditStatus(
            absPath, fileSize, mtime, pageCount,
            finalStatus, digPages, ocrPages, failPages, sampleChecked,
            hasSpread, spreadCount, needsRot, rotCount, rotChecked, finalNote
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
            if (saved != null && saved.optBoolean("rotationChecked", false)) {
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
                    if (visCheck.confident && visCheck.addClockwiseDeg != 0) {
                        orientCheckedCount++;
                        sampleRotatedCount++;
                        rotVotes[visCheck.addClockwiseDeg / 90]++;
                        preferredAddCW = visCheck.addClockwiseDeg;
                    }
                } catch (Throwable ignored) {}
            }

            if (renderer != null) {
                try { renderer.close(); } catch (Exception ignored) {}
                renderer = null;
            }
            if (pfd != null) {
                try { pfd.close(); } catch (Exception ignored) {}
                pfd = null;
            }

            int dominantNonZeroCW = 0;
            int dominantNonZeroVotes = 0;
            for (int i = 1; i < 4; i++) {
                if (rotVotes[i] > dominantNonZeroVotes) {
                    dominantNonZeroVotes = rotVotes[i];
                    dominantNonZeroCW = i * 90;
                }
            }

            boolean needsRotation = sampleRotatedCount > 0;
            int estRotatedPages = 0;
            if (needsRotation) {
                if (orientCheckedCount > 0 && sampleRotatedCount == orientCheckedCount) {
                    estRotatedPages = totalPages;
                } else if (orientCheckedCount > 0) {
                    estRotatedPages = Math.max(
                        sampleRotatedCount,
                        Math.round(((float) sampleRotatedCount / (float) orientCheckedCount) * totalPages)
                    );
                } else {
                    estRotatedPages = sampleRotatedCount;
                }
            }

            // Detecta páginas duplas avaliando a proporção atual (e também pós-rotação se o livro inteiro está deitado)
            int projectedAddCW = (dominantNonZeroVotes > 0 && dominantNonZeroVotes * 2 >= Math.max(1, orientCheckedCount))
                ? dominantNonZeroCW
                : 0;

            int spreadPagesCount = 0;
            for (int i = 0; i < totalPages; i++) {
                PDPage pg = doc.getPage(i);
                int curRot = PdfOrientationAndLayoutHelper.normalizeRotation(pg.getRotation());
                int effRot = PdfOrientationAndLayoutHelper.normalizeRotation(curRot + projectedAddCW);
                if (PdfOrientationAndLayoutHelper.isSpreadPageWithRotation(pg, effRot, DEFAULT_SPREAD_RATIO)) {
                    spreadPagesCount++;
                }
            }
            boolean hasSpread = spreadPagesCount >= 2 || (totalPages <= 3 && spreadPagesCount >= 1);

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
            if (needsRotation) {
                noteSb.append("Texto vertical/girado (~").append(estRotatedPages).append(" pág.");
                if (dominantNonZeroCW != 0) noteSb.append(", girar ").append(dominantNonZeroCW).append("°");
                noteSb.append("). ");
            }
            if (hasSpread) {
                noteSb.append(spreadPagesCount).append(" folha(s) em página dupla. ");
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
                finalNote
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
                "Falha na leitura off-line: " + errMsg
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
        return fixOrientationAndSplitPdf(rawPath, false, true, minAspectRatio, rightToLeft, overlapPct, customOutputDir);
    }

    public JSObject fixOrientationAndSplitPdf(
        String rawPath,
        boolean fixOrientation,
        boolean splitDoublePages,
        double minAspectRatio,
        boolean rightToLeft,
        double overlapPct,
        String customOutputDir
    ) throws Exception {
        ensurePdfBoxReady();
        File srcFile = requirePdfFile(rawPath);
        float ratioThreshold = (float) Math.max(1.05d, Math.min(2.2d, minAspectRatio <= 0 ? DEFAULT_SPREAD_RATIO : minAspectRatio));
        float overlap = (float) Math.max(0.0d, Math.min(0.04d, overlapPct));

        final long deadlineMs = System.currentTimeMillis() + 120_000L; // limite de 2 min por arquivo
        final int maxVisualChecksPerPdf = 24;

        int prevPrio = setLowPriority();
        PDDocument srcDoc = null;
        PDDocument outDoc = null;
        ParcelFileDescriptor pfd = null;
        PdfRenderer renderer = null;
        File outFile = null;

        try {
            srcDoc = PDDocument.load(srcFile, MemoryUsageSetting.setupTempFileOnly());
            int totalPages = srcDoc.getNumberOfPages();
            if (totalPages <= 0) {
                throw new IllegalStateException("PDF sem páginas legíveis.");
            }

            int[] addCWPerPage = new int[totalPages];
            boolean[] spreadPerPage = new boolean[totalPages];
            float[] gutterPerPage = new float[totalPages];
            int rotatedPagesCount = 0;
            int spreadSourceCount = 0;
            int visualChecksDone = 0;

            // 1. Pré-sondagem de orientação (apenas quando fixOrientation == true)
            int preferredAddCW = 0;
            int uniformFallbackCW = 0;
            if (fixOrientation) {
                List<Integer> probePages = pickAuditSamplePages(totalPages);
                int[] probeVotes = new int[4];
                int probeConfident = 0;
                for (int p : probePages) {
                    if (System.currentTimeMillis() > deadlineMs) {
                        throw new IllegalStateException("Tempo limite excedido ao analisar orientação do PDF.");
                    }
                    PdfOrientationAndLayoutHelper.OrientationResult r = null;
                    try {
                        r = PdfOrientationAndLayoutHelper.detectDigitalPageOrientation(srcDoc, p);
                    } catch (Throwable ignored) {}
                    if ((r == null || !r.confident) && visualChecksDone < maxVisualChecksPerPdf) {
                        try {
                            if (renderer == null) {
                                pfd = ParcelFileDescriptor.open(srcFile, ParcelFileDescriptor.MODE_READ_ONLY);
                                renderer = new PdfRenderer(pfd);
                            }
                            TextRecognizer rec;
                            synchronized (ocrLock) {
                                rec = getRecognizerLocked();
                            }
                            r = PdfOrientationAndLayoutHelper.detectScannedPageOrientation(renderer, p - 1, rec, ocrLock, preferredAddCW);
                            visualChecksDone++;
                        } catch (Throwable ignored) {}
                    }
                    if (r != null && r.confident) {
                        probeConfident++;
                        probeVotes[r.addClockwiseDeg / 90]++;
                        if (r.addClockwiseDeg != 0) preferredAddCW = r.addClockwiseDeg;
                    }
                }
                for (int k = 1; k < 4; k++) {
                    if (probeConfident >= 2 && probeVotes[k] * 2 >= probeConfident && probeVotes[k] >= 2) {
                        uniformFallbackCW = k * 90;
                        preferredAddCW = uniformFallbackCW;
                        break;
                    }
                }
            }

            // 2. Avalia cada página (orientação e/ou página dupla + calha central real)
            for (int i = 0; i < totalPages; i++) {
                if ((i & 7) == 0 && System.currentTimeMillis() > deadlineMs) {
                    throw new IllegalStateException("Tempo limite excedido ao processar PDF (" + i + "/" + totalPages + " págs.).");
                }

                PDPage srcPage = srcDoc.getPage(i);
                int addCW = 0;

                if (fixOrientation) {
                    PdfOrientationAndLayoutHelper.OrientationResult res = null;
                    try {
                        res = PdfOrientationAndLayoutHelper.detectDigitalPageOrientation(srcDoc, i + 1);
                    } catch (Throwable ignored) {}
                    if ((res == null || !res.confident) && visualChecksDone < maxVisualChecksPerPdf) {
                        try {
                            if (renderer == null) {
                                pfd = ParcelFileDescriptor.open(srcFile, ParcelFileDescriptor.MODE_READ_ONLY);
                                renderer = new PdfRenderer(pfd);
                            }
                            TextRecognizer rec;
                            synchronized (ocrLock) {
                                rec = getRecognizerLocked();
                            }
                            res = PdfOrientationAndLayoutHelper.detectScannedPageOrientation(renderer, i, rec, ocrLock, preferredAddCW);
                            visualChecksDone++;
                        } catch (Throwable ignored) {}
                    }
                    if (res != null && res.confident) {
                        addCW = res.addClockwiseDeg;
                        if (addCW != 0) preferredAddCW = addCW;
                    } else if (uniformFallbackCW != 0) {
                        addCW = uniformFallbackCW;
                    }
                }

                addCWPerPage[i] = PdfOrientationAndLayoutHelper.normalizeRotation(addCW);
                if (addCWPerPage[i] != 0) rotatedPagesCount++;

                int finalRot = PdfOrientationAndLayoutHelper.normalizeRotation(srcPage.getRotation() + addCWPerPage[i]);
                boolean isSpread = splitDoublePages &&
                    PdfOrientationAndLayoutHelper.isSpreadPageWithRotation(srcPage, finalRot, ratioThreshold);
                spreadPerPage[i] = isSpread;
                gutterPerPage[i] = 0.50f;

                if (isSpread) {
                    spreadSourceCount++;
                    // Detecta a calha central real da folha quando a página está na orientação atual do PdfRenderer
                    if (addCWPerPage[i] == 0) {
                        try {
                            if (renderer == null) {
                                pfd = ParcelFileDescriptor.open(srcFile, ParcelFileDescriptor.MODE_READ_ONLY);
                                renderer = new PdfRenderer(pfd);
                            }
                            gutterPerPage[i] = PdfOrientationAndLayoutHelper.detectVisualGutterFraction(renderer, i);
                        } catch (Throwable ignored) {
                            gutterPerPage[i] = 0.50f;
                        }
                    }
                }
            }

            // Libera renderer/pfd antes de gravar o novo PDF para reduzir uso de RAM
            if (renderer != null) {
                try { renderer.close(); } catch (Exception ignored) {}
                renderer = null;
            }
            if (pfd != null) {
                try { pfd.close(); } catch (Exception ignored) {}
                pfd = null;
            }

            if (rotatedPagesCount == 0 && spreadSourceCount == 0) {
                String noOpMsg = (fixOrientation && !splitDoublePages)
                    ? "Nenhuma página com texto vertical/rotacionado foi encontrada neste PDF."
                    : ((!fixOrientation && splitDoublePages)
                        ? "Nenhuma página dupla foi detectada neste PDF."
                        : "Orientação e páginas já estão corretas (nenhum ajuste necessário).");
                markPdfAuditStatus(
                    srcFile.getAbsolutePath(),
                    null,
                    noOpMsg,
                    splitDoublePages,
                    fixOrientation
                );
                JSObject noOp = new JSObject();
                noOp.put("ok", true);
                noOp.put("created", false);
                noOp.put("originalPath", srcFile.getAbsolutePath());
                noOp.put("originalPages", totalPages);
                noOp.put("rotatedPages", 0);
                noOp.put("splitSourcePages", 0);
                noOp.put("message", noOpMsg);
                return noOp;
            }

            File outDir = resolveSafeOutputDir(customOutputDir);
            String suffix = buildOutputSuffix(rotatedPagesCount > 0, spreadSourceCount > 0);
            outFile = buildUniqueOutputFile(outDir, srcFile.getName(), suffix);

            int keptSinglePages = 0;
            int outputPages = totalPages;

            if (spreadSourceCount == 0) {
                // Otimização crítica anti-OOM: sem páginas duplas, aplica a rotação diretamente
                // em srcDoc (aberto em disco via setupTempFileOnly) e salva como novo arquivo,
                // preservando 100% o arquivo original sem duplicar o documento na RAM.
                for (int i = 0; i < totalPages; i++) {
                    if (addCWPerPage[i] != 0) {
                        PDPage srcPage = srcDoc.getPage(i);
                        int finalRot = PdfOrientationAndLayoutHelper.normalizeRotation(srcPage.getRotation() + addCWPerPage[i]);
                        srcPage.setRotation(finalRot);
                    }
                    keptSinglePages++;
                }
                srcDoc.save(outFile);
                outputPages = srcDoc.getNumberOfPages();
            } else {
                outDoc = new PDDocument(MemoryUsageSetting.setupTempFileOnly());
                for (int i = 0; i < totalPages; i++) {
                    PDPage srcPage = srcDoc.getPage(i);
                    int finalRot = PdfOrientationAndLayoutHelper.normalizeRotation(srcPage.getRotation() + addCWPerPage[i]);

                    if (!spreadPerPage[i]) {
                        PDPage single = outDoc.importPage(srcPage);
                        if (addCWPerPage[i] != 0) {
                            single.setRotation(finalRot);
                        }
                        keptSinglePages++;
                        continue;
                    }

                    PDRectangle box = PdfOrientationAndLayoutHelper.getEffectiveBox(srcPage);
                    PDRectangle[] halves = PdfOrientationAndLayoutHelper.computeVisualLeftRightRects(
                        box, finalRot, gutterPerPage[i], overlap
                    );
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
                outDoc.save(outFile);
                outputPages = outDoc.getNumberOfPages();
            }

            markPdfAuditStatus(
                srcFile.getAbsolutePath(),
                null,
                "PDF salvo em: " + outFile.getName() + " (" + outputPages + " págs. • " +
                    rotatedPagesCount + " girada(s) • " + spreadSourceCount + " dupla(s)).",
                splitDoublePages,
                fixOrientation
            );

            JSObject out = new JSObject();
            out.put("ok", true);
            out.put("created", true);
            out.put("originalPath", srcFile.getAbsolutePath());
            out.put("outputPath", outFile.getAbsolutePath());
            out.put("fileName", outFile.getName());
            out.put("sizeBytes", outFile.length());
            out.put("originalPages", totalPages);
            out.put("outputPages", outputPages);
            out.put("rotatedPages", rotatedPagesCount);
            out.put("splitSourcePages", spreadSourceCount);
            out.put("keptSinglePages", keptSinglePages);
            out.put("rightToLeft", rightToLeft);
            return out;
        } catch (Throwable t) {
            if (outFile != null && outFile.exists()) {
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
                throw new IllegalStateException("PDF muito grande/complexo (memória insuficiente para regravar).");
            }
            if (t instanceof Exception) {
                throw (Exception) t;
            }
            throw new IllegalStateException(t.getMessage() != null ? t.getMessage() : "Erro interno ao processar PDF.");
        } finally {
            if (renderer != null) try { renderer.close(); } catch (Exception ignored) {}
            if (pfd != null) try { pfd.close(); } catch (Exception ignored) {}
            closeQuietly(outDoc);
            closeQuietly(srcDoc);
            restorePriority(prevPrio);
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
        String base = name.toLowerCase(Locale.ROOT).endsWith(".pdf")
            ? name.substring(0, name.length() - 4)
            : name;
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

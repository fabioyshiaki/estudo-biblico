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
 * Motor nativo complementar 100% OFF-LINE (0 tokens) para PDFs da Biblioteca (v6.2):
 * 1. Extração de texto com coordenadas normalizadas (0..1) e ordenação automática de 2 colunas
 *    via PdfBox (`TextPosition`) ou ML Kit OCR v2 (`boundingBox`), permitindo seleção e busca limpas.
 * 2. Encaminhamento automático para "Enviar p/ IA" (`needs_ai`) quando >= 1 página com tinta
 *    visual falhar no OCR off-line ou ocorrer erro de leitura.
 * 3. Auditoria off-line completa de OCR, orientação incorreta (páginas simples ou duplas deitadas)
 *    e páginas duplas ("livro aberto") avaliadas já com a orientação corrigida.
 * 4. Correção de orientação + divisão de páginas duplas na ordem correta em 1 passo, salvando
 *    um NOVO PDF em Documents/EstudoBiblico/PDFs_Separados/ sem nunca alterar o arquivo original.
 */
public class PdfGeometryAndSpreadEngine {

    private static final int MIN_DIGITAL_CHARS = 35;
    private static final int MIN_VALID_OCR_ALNUM = 18;
    private static final float DEFAULT_SPREAD_RATIO = 1.18f;
    private static final int DEFAULT_OCR_WIDTH = 1360;
    private static final int MAX_OCR_HEIGHT = 2400;
    private static final long OCR_TIMEOUT_SEC = 28L;
    private static final int MAX_AUDIT_SCANNED_ORIENT_SAMPLES = 4;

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
            // Tolera sobrescritos de notas de rodapé (1, 2, 3...) na mesma linha sem quebrar a caixa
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
    // 2. DETECTOR GEOMÉTRICO DE ORIENTAÇÃO EM PDF DIGITAL (VIA getX()/getY() NA TELA)
    // =========================================================================

    private static class DisplayVectorOrientationStripper extends PDFTextStripper {
        final int[] votes = new int[4]; // 0->0°(L->R), 1->90°CW(B->T), 2->180°(R->L), 3->270°CW(T->B)
        int totalPairs = 0;

        DisplayVectorOrientationStripper() throws IOException {
            super();
            setSortByPosition(false);
        }

        @Override
        protected void writeString(String text, List<TextPosition> textPositions) throws IOException {
            if (textPositions != null && textPositions.size() >= 2) {
                TextPosition prev = null;
                for (TextPosition cur : textPositions) {
                    if (cur == null) continue;
                    String u = cur.getUnicode();
                    if (u == null || u.isEmpty() || !isLtrLetterOrDigit(u.charAt(0))) {
                        prev = null;
                        continue;
                    }
                    if (prev != null) {
                        float dx = cur.getX() - prev.getX();
                        float dy = cur.getY() - prev.getY();
                        float dist = (float) Math.hypot(dx, dy);
                        float maxStep = Math.max(18f, Math.max(cur.getFontSizeInPt(), 10f) * 3.5f);
                        if (dist >= 1.2f && dist <= maxStep) {
                            if (Math.abs(dx) >= Math.abs(dy) * 1.4f) {
                                // dx > 0: normal (add 0°); dx < 0: invertido (add 180°)
                                votes[dx > 0f ? 0 : 2]++;
                                totalPairs++;
                            } else if (Math.abs(dy) >= Math.abs(dx) * 1.4f) {
                                // dy > 0: texto desce (girado +90°CW -> precisa +270°CW)
                                // dy < 0: texto sobe  (girado -90°CW -> precisa +90°CW)
                                votes[dy > 0f ? 3 : 1]++;
                                totalPairs++;
                            }
                        }
                    }
                    prev = cur;
                }
            }
            super.writeString(text, textPositions);
        }
    }

    private static boolean isLtrLetterOrDigit(char ch) {
        if (!Character.isLetterOrDigit(ch)) return false;
        byte dir = Character.getDirectionality(ch);
        return dir == Character.DIRECTIONALITY_LEFT_TO_RIGHT || dir == Character.DIRECTIONALITY_EUROPEAN_NUMBER;
    }

    private static PdfOrientationAndLayoutHelper.OrientationResult detectDigitalPageOrientationSafe(
        PDDocument doc,
        int pageNum1Based
    ) {
        try {
            DisplayVectorOrientationStripper stripper = new DisplayVectorOrientationStripper();
            stripper.setStartPage(pageNum1Based);
            stripper.setEndPage(pageNum1Based);
            stripper.getText(doc);

            if (stripper.totalPairs < 14) {
                return new PdfOrientationAndLayoutHelper.OrientationResult(0, stripper.totalPairs, false);
            }

            int bestIdx = 0;
            int bestVotes = stripper.votes[0];
            for (int i = 1; i < 4; i++) {
                if (stripper.votes[i] > bestVotes) {
                    bestVotes = stripper.votes[i];
                    bestIdx = i;
                }
            }

            float ratio = (float) bestVotes / (float) stripper.totalPairs;
            if (bestIdx != 0 && ratio >= 0.72f) {
                return new PdfOrientationAndLayoutHelper.OrientationResult(bestIdx * 90, stripper.totalPairs, true);
            }
            return new PdfOrientationAndLayoutHelper.OrientationResult(0, stripper.totalPairs, ratio >= 0.65f);
        } catch (Exception ignored) {
            return new PdfOrientationAndLayoutHelper.OrientationResult(0, 0, false);
        }
    }

    // =========================================================================
    // 3. AUDITORIA OFF-LINE COMPLETA (OCR + ORIENTAÇÃO + PÁGINAS DUPLAS PÓS-ROTAÇÃO)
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
            // Só reaproveita cache se a orientação também já tiver sido verificada (v6.2)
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
            int scannedOrientChecks = 0;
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
                    PdfOrientationAndLayoutHelper.OrientationResult digOrient = detectDigitalPageOrientationSafe(doc, p);
                    if (digOrient.confident) {
                        orientCheckedCount++;
                        rotVotes[digOrient.addClockwiseDeg / 90]++;
                        if (digOrient.addClockwiseDeg != 0) {
                            sampleRotatedCount++;
                            preferredAddCW = digOrient.addClockwiseDeg;
                        }
                    }
                } else if (scannedOrientChecks < MAX_AUDIT_SCANNED_ORIENT_SAMPLES) {
                    if (renderer == null) {
                        pfd = ParcelFileDescriptor.open(file, ParcelFileDescriptor.MODE_READ_ONLY);
                        renderer = new PdfRenderer(pfd);
                    }
                    TextRecognizer rec;
                    synchronized (ocrLock) {
                        rec = getRecognizerLocked();
                    }
                    PdfOrientationAndLayoutHelper.OrientationResult scanOrient =
                        PdfOrientationAndLayoutHelper.detectScannedPageOrientation(renderer, p - 1, rec, ocrLock, preferredAddCW);
                    scannedOrientChecks++;
                    if (scanOrient.confident) {
                        orientCheckedCount++;
                        rotVotes[scanOrient.addClockwiseDeg / 90]++;
                        if (scanOrient.addClockwiseDeg != 0) {
                            sampleRotatedCount++;
                            preferredAddCW = scanOrient.addClockwiseDeg;
                        }
                    }
                }
            }

            // Calcula ângulo dominante de correção para estimar orientação e páginas duplas já em pé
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

            // Se a maioria das amostras está girada pelo mesmo ângulo, projeta a rotação antes de checar páginas duplas
            int projectedAddCW = (dominantNonZeroVotes > 0 && dominantNonZeroVotes * 2 >= Math.max(1, orientCheckedCount))
                ? dominantNonZeroCW
                : 0;

            int spreadPagesCount = 0;
            for (int i = 0; i < totalPages; i++) {
                PDPage pg = doc.getPage(i);
                int effRot = PdfOrientationAndLayoutHelper.normalizeRotation(pg.getRotation() + projectedAddCW);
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
                noteSb.append("Orientação incorreta detectada (~").append(estRotatedPages).append(" pág.");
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
        } catch (Exception e) {
            String errMsg = e.getMessage() != null ? e.getMessage() : "PDF protegido ou ilegível off-line.";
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
    // 4. CORRIGIR ORIENTAÇÃO + SEPARAR PÁGINAS DUPLAS -> NOVO PDF VERTICAL
    // =========================================================================

    public JSObject splitDoublePagesToNewPdf(
        String rawPath,
        double minAspectRatio,
        boolean rightToLeft,
        double overlapPct,
        String customOutputDir
    ) throws Exception {
        return fixOrientationAndSplitPdf(rawPath, true, true, minAspectRatio, rightToLeft, overlapPct, customOutputDir);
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

        int prevPrio = setLowPriority();
        PDDocument srcDoc = null;
        PDDocument outDoc = null;
        ParcelFileDescriptor pfd = null;
        PdfRenderer renderer = null;

        try {
            srcDoc = PDDocument.load(srcFile, MemoryUsageSetting.setupTempFileOnly());
            int totalPages = srcDoc.getNumberOfPages();
            if (totalPages <= 0) {
                throw new IllegalStateException("PDF sem páginas legíveis.");
            }

            int[] addCWPerPage = new int[totalPages];
            boolean[] spreadPerPage = new boolean[totalPages];
            int rotatedPagesCount = 0;
            int spreadSourceCount = 0;

            // 1. Pré-amostra para descobrir se o livro tem rotação uniforme (acelera muito livros escaneados)
            int preferredAddCW = 0;
            int uniformFallbackCW = 0;
            if (fixOrientation) {
                List<Integer> probePages = pickAuditSamplePages(totalPages);
                int[] probeVotes = new int[4];
                int probeConfident = 0;
                for (int p : probePages) {
                    PdfOrientationAndLayoutHelper.OrientationResult r = detectDigitalPageOrientationSafe(srcDoc, p);
                    if (!r.confident) {
                        if (renderer == null) {
                            pfd = ParcelFileDescriptor.open(srcFile, ParcelFileDescriptor.MODE_READ_ONLY);
                            renderer = new PdfRenderer(pfd);
                        }
                        TextRecognizer rec;
                        synchronized (ocrLock) {
                            rec = getRecognizerLocked();
                        }
                        r = PdfOrientationAndLayoutHelper.detectScannedPageOrientation(renderer, p - 1, rec, ocrLock, preferredAddCW);
                    }
                    if (r.confident) {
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

            // 2. Determina orientação final + detecção de página dupla (pós-rotação) para cada página
            for (int i = 0; i < totalPages; i++) {
                PDPage srcPage = srcDoc.getPage(i);
                int addCW = 0;

                if (fixOrientation) {
                    PdfOrientationAndLayoutHelper.OrientationResult res = detectDigitalPageOrientationSafe(srcDoc, i + 1);
                    if (!res.confident) {
                        if (renderer == null) {
                            pfd = ParcelFileDescriptor.open(srcFile, ParcelFileDescriptor.MODE_READ_ONLY);
                            renderer = new PdfRenderer(pfd);
                        }
                        TextRecognizer rec;
                        synchronized (ocrLock) {
                            rec = getRecognizerLocked();
                        }
                        res = PdfOrientationAndLayoutHelper.detectScannedPageOrientation(renderer, i, rec, ocrLock, preferredAddCW);
                    }
                    if (res.confident) {
                        addCW = res.addClockwiseDeg;
                        if (addCW != 0) preferredAddCW = addCW;
                    } else if (uniformFallbackCW != 0) {
                        // Páginas em branco ou ilustrações dentro de um livro uniformemente deitado acompanham a rotação
                        addCW = uniformFallbackCW;
                    }
                }

                addCWPerPage[i] = PdfOrientationAndLayoutHelper.normalizeRotation(addCW);
                if (addCWPerPage[i] != 0) rotatedPagesCount++;

                int finalRot = PdfOrientationAndLayoutHelper.normalizeRotation(srcPage.getRotation() + addCWPerPage[i]);
                boolean isSpread = splitDoublePages &&
                    PdfOrientationAndLayoutHelper.isSpreadPageWithRotation(srcPage, finalRot, ratioThreshold);
                spreadPerPage[i] = isSpread;
                if (isSpread) spreadSourceCount++;
            }

            if (rotatedPagesCount == 0 && spreadSourceCount == 0) {
                markPdfAuditStatus(
                    srcFile.getAbsolutePath(),
                    null,
                    "Orientação e páginas já estão corretas (nenhum ajuste necessário).",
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
                noOp.put("message", "Nenhuma página rotacionada ou página dupla foi detectada neste PDF.");
                return noOp;
            }

            File outDir = resolveSafeOutputDir(customOutputDir);
            String suffix = buildOutputSuffix(rotatedPagesCount > 0, spreadSourceCount > 0);
            File outFile = buildUniqueOutputFile(outDir, srcFile.getName(), suffix);

            outDoc = new PDDocument();
            int keptSinglePages = 0;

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
                PDRectangle[] halves = PdfOrientationAndLayoutHelper.computeVisualLeftRightRects(box, finalRot, overlap);
                PDRectangle firstRect = rightToLeft ? halves[1] : halves[0];
                PDRectangle secondRect = rightToLeft ? halves[0] : halves[1];

                PDPage p1 = outDoc.importPage(srcPage);
                p1.setRotation(finalRot);
                p1.setMediaBox(firstRect);
                p1.setCropBox(firstRect);

                PDPage p2 = outDoc.importPage(srcPage);
                p2.setRotation(finalRot);
                p2.setMediaBox(secondRect);
                p2.setCropBox(secondRect);
            }

            outDoc.save(outFile);
            int outputPages = outDoc.getNumberOfPages();

            // Remove o original das filas de orientação e páginas duplas sem tocar no arquivo original
            markPdfAuditStatus(
                srcFile.getAbsolutePath(),
                null,
                "PDF corrigido salvo em: " + outFile.getName() + " (" + outputPages + " págs. • " +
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
        } finally {
            if (renderer != null) try { renderer.close(); } catch (Exception ignored) {}
            if (pfd != null) try { pfd.close(); } catch (Exception ignored) {}
            // Ordem crítica no PdfBox 2.0: fechar outDoc antes de srcDoc
            closeQuietly(outDoc);
            closeQuietly(srcDoc);
            restorePriority(prevPrio);
        }
    }

    private static String buildOutputSuffix(boolean hadRotations, boolean hadSpreads) {
        if (hadRotations && hadSpreads) return " (Corrigido e Separado)";
        if (hadSpreads) return " (Páginas Separadas)";
        return " (Orientação Corrigida)";
    }

    private static File resolveSafeOutputDir(String customDir) {
        File dir = null;
        if (customDir != null && !customDir.trim().isEmpty()) {
            File cand = LibraryCatalogDb.resolveReadableFile(customDir);
            if (cand != null) dir = cand;
        }
        if (dir == null) {
            File docs = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOCUMENTS);
            dir = new File(docs, "EstudoBiblico/PDFs_Separados");
        }
        if (!dir.exists() && !dir.mkdirs()) {
            throw new IllegalStateException("Não foi possível criar a pasta de saída: " + dir.getAbsolutePath());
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

    private static List<Integer> pickAuditSamplePages(int totalPages) {
        List<Integer> list = new ArrayList<>();
        if (totalPages <= 6) {
            for (int i = 1; i <= totalPages; i++) list.add(i);
            return list;
        }
        int[] candidates = new int[] {
            1,
            Math.min(totalPages, 3),
            Math.min(totalPages, Math.max(2, totalPages / 5)),
            Math.min(totalPages, Math.max(3, totalPages / 2)),
            Math.min(totalPages, Math.max(4, (totalPages * 3) / 4)),
            Math.min(totalPages, Math.max(5, totalPages - 1))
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

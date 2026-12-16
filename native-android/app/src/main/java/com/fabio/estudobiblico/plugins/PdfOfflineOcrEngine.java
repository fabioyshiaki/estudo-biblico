package com.fabio.estudobiblico.plugins;

import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.ColorMatrix;
import android.graphics.ColorMatrixColorFilter;
import android.graphics.Matrix;
import android.graphics.Paint;
import android.graphics.pdf.PdfRenderer;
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
import com.tom_roush.pdfbox.multipdf.Splitter;
import com.tom_roush.pdfbox.pdmodel.PDDocument;
import com.tom_roush.pdfbox.pdmodel.PDDocumentInformation;
import com.tom_roush.pdfbox.pdmodel.PDPage;
import com.tom_roush.pdfbox.pdmodel.interactive.action.PDAction;
import com.tom_roush.pdfbox.pdmodel.interactive.action.PDActionGoTo;
import com.tom_roush.pdfbox.pdmodel.interactive.documentnavigation.destination.PDDestination;
import com.tom_roush.pdfbox.pdmodel.interactive.documentnavigation.destination.PDPageDestination;
import com.tom_roush.pdfbox.pdmodel.interactive.documentnavigation.outline.PDDocumentOutline;
import com.tom_roush.pdfbox.pdmodel.interactive.documentnavigation.outline.PDOutlineItem;
import com.tom_roush.pdfbox.text.PDFTextStripper;

import java.io.File;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.TimeUnit;

/**
 * Motor nativo SOMENTE LEITURA para:
 * 1. Extração rápida de texto digital via PdfBox-Android.
 * 2. OCR local 100% off-line via Google ML Kit Text Recognition v2 (Latin) em páginas escaneadas.
 * 3. Leitura do sumário nativo (PDDocumentOutline) com número de página.
 * 4. Análise de tamanho/tokens e divisão em arquivos PDF temporários (somente em cacheDir/pdf_chunks/),
 *    sem nunca alterar o arquivo original do usuário.
 */
public class PdfOfflineOcrEngine {

    private static final String CHUNKS_DIR_NAME = "pdf_chunks";
    private static final int MIN_DIGITAL_CHARS_PER_PAGE = 35;
    private static final int MAX_OUTLINE_ITEMS = 600;
    private static final int MAX_OUTLINE_DEPTH = 4;
    private static final int DEFAULT_OCR_WIDTH = 1280;
    private static final int MAX_OCR_HEIGHT = 2400;
    private static final long OCR_TIMEOUT_SEC = 25L;

    private final Context appContext;
    private final Object ocrLock = new Object();
    private volatile boolean pdfBoxInitialized = false;
    private TextRecognizer textRecognizer = null;

    public PdfOfflineOcrEngine(Context context) {
        this.appContext = context.getApplicationContext();
    }

    private void ensurePdfBoxReady() {
        if (!pdfBoxInitialized) {
            synchronized (this) {
                if (!pdfBoxInitialized) {
                    PDFBoxResourceLoader.init(appContext);
                    pdfBoxInitialized = true;
                }
            }
        }
    }

    private TextRecognizer getOrCreateRecognizerLocked() {
        if (textRecognizer == null) {
            textRecognizer = TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS);
        }
        return textRecognizer;
    }

    public void close() {
        synchronized (ocrLock) {
            if (textRecognizer != null) {
                try { textRecognizer.close(); } catch (Exception ignored) {}
                textRecognizer = null;
            }
        }
    }

    // =========================================================================
    // 1. SUMÁRIO NATIVO (OUTLINE) + METADADOS BÁSICOS DO PDF
    // =========================================================================

    public JSObject extractPdfOutline(String rawPath) throws Exception {
        ensurePdfBoxReady();
        File file = requirePdfFile(rawPath);

        int prevPrio = setLowPriority();
        PDDocument doc = null;
        try {
            doc = PDDocument.load(file, MemoryUsageSetting.setupTempFileOnly());
            int pageCount = doc.getNumberOfPages();
            JSArray items = new JSArray();

            if (doc.getDocumentCatalog() != null) {
                PDDocumentOutline outline = doc.getDocumentCatalog().getDocumentOutline();
                if (outline != null) {
                    collectOutlineItems(doc, outline.getFirstChild(), 0, items);
                }
            }

            JSObject infoObj = readDocumentInfo(doc);

            JSObject out = new JSObject();
            out.put("ok", true);
            out.put("path", file.getAbsolutePath());
            out.put("fileName", file.getName());
            out.put("fileSize", file.length());
            out.put("pageCount", pageCount);
            out.put("hasOutline", items.length() > 0);
            out.put("outlineCount", items.length());
            out.put("items", items);
            out.put("info", infoObj);
            return out;
        } finally {
            closeQuietly(doc);
            restorePriority(prevPrio);
        }
    }

    private void collectOutlineItems(PDDocument doc, PDOutlineItem first, int level, JSArray out) {
        if (first == null || level > MAX_OUTLINE_DEPTH || out.length() >= MAX_OUTLINE_ITEMS) return;
        PDOutlineItem cur = first;
        int guard = 0;
        while (cur != null && out.length() < MAX_OUTLINE_ITEMS && guard++ < MAX_OUTLINE_ITEMS) {
            String title = cur.getTitle() != null
                ? cur.getTitle().replaceAll("[\\r\\n\\t]+", " ").replaceAll("\\s+", " ").trim()
                : "";
            int pageNum = resolveOutlinePageNumber(doc, cur);
            if (!title.isEmpty()) {
                JSObject node = new JSObject();
                node.put("title", title);
                node.put("level", level);
                node.put("pageNumber", pageNum);
                node.put("source", "native");
                out.put(node);
            }
            if (cur.getFirstChild() != null && level < MAX_OUTLINE_DEPTH) {
                collectOutlineItems(doc, cur.getFirstChild(), level + 1, out);
            }
            cur = cur.getNextSibling();
        }
    }

    private int resolveOutlinePageNumber(PDDocument doc, PDOutlineItem item) {
        try {
            PDPage targetPage = item.findDestinationPage(doc);
            if (targetPage != null) {
                int idx = doc.getPages().indexOf(targetPage);
                if (idx >= 0) return idx + 1;
            }
        } catch (Exception ignored) {
        }
        try {
            PDDestination dest = item.getDestination();
            if (dest == null) {
                PDAction action = item.getAction();
                if (action instanceof PDActionGoTo) {
                    dest = ((PDActionGoTo) action).getDestination();
                }
            }
            if (dest instanceof PDPageDestination) {
                int idx = ((PDPageDestination) dest).retrievePageNumber();
                if (idx >= 0) return idx + 1;
            }
        } catch (Exception ignored) {
        }
        return 0;
    }

    private JSObject readDocumentInfo(PDDocument doc) {
        JSObject obj = new JSObject();
        try {
            PDDocumentInformation info = doc.getDocumentInformation();
            if (info != null) {
                obj.put("title", safeStr(info.getTitle()));
                obj.put("author", safeStr(info.getAuthor()));
                obj.put("subject", safeStr(info.getSubject()));
                obj.put("keywords", safeStr(info.getKeywords()));
                obj.put("creator", safeStr(info.getCreator()));
                obj.put("producer", safeStr(info.getProducer()));
            }
        } catch (Exception ignored) {
        }
        return obj;
    }

    // =========================================================================
    // 2. EXTRAÇÃO HÍBRIDA DE TEXTO (PDFBOX DIGITAL + ML KIT OCR OFF-LINE)
    // =========================================================================

    public JSObject extractPdfTextPages(
        String rawPath,
        int startPage,
        int endPage,
        boolean useOcrFallback,
        int ocrMaxWidth
    ) throws Exception {
        ensurePdfBoxReady();
        File file = requirePdfFile(rawPath);
        int targetOcrW = Math.max(800, Math.min(1800, ocrMaxWidth <= 0 ? DEFAULT_OCR_WIDTH : ocrMaxWidth));

        int prevPrio = setLowPriority();
        PDDocument doc = null;
        ParcelFileDescriptor pfd = null;
        PdfRenderer renderer = null;

        try {
            doc = PDDocument.load(file, MemoryUsageSetting.setupTempFileOnly());
            int totalPages = doc.getNumberOfPages();
            if (totalPages <= 0) {
                throw new IllegalStateException("PDF sem páginas legíveis.");
            }

            int safeStart = Math.max(1, Math.min(totalPages, startPage <= 0 ? 1 : startPage));
            int safeEnd = Math.max(safeStart, Math.min(totalPages, endPage <= 0 ? Math.min(totalPages, safeStart + 19) : endPage));

            PDFTextStripper stripper = new PDFTextStripper();
            stripper.setSortByPosition(true);

            JSArray pagesArr = new JSArray();
            StringBuilder combined = new StringBuilder();
            int digitalCount = 0;
            int ocrCount = 0;
            int emptyCount = 0;
            int totalChars = 0;

            for (int p = safeStart; p <= safeEnd; p++) {
                String digitalText = extractDigitalPageText(doc, stripper, p);
                String finalText = digitalText;
                String method = "digital";

                if (countNonSpaceChars(digitalText) < MIN_DIGITAL_CHARS_PER_PAGE) {
                    if (useOcrFallback) {
                        if (renderer == null) {
                            pfd = ParcelFileDescriptor.open(file, ParcelFileDescriptor.MODE_READ_ONLY);
                            renderer = new PdfRenderer(pfd);
                        }
                        String ocrText = runOfflineOcrOnPage(renderer, p - 1, targetOcrW);
                        if (countNonSpaceChars(ocrText) > countNonSpaceChars(digitalText)) {
                            finalText = ocrText;
                            method = "ocr";
                        } else if (countNonSpaceChars(digitalText) == 0) {
                            finalText = "";
                            method = "empty";
                        }
                    } else if (countNonSpaceChars(digitalText) == 0) {
                        finalText = "";
                        method = "empty";
                    }
                }

                if ("digital".equals(method)) digitalCount++;
                else if ("ocr".equals(method)) ocrCount++;
                else emptyCount++;

                int chars = finalText.length();
                totalChars += chars;

                JSObject pageObj = new JSObject();
                pageObj.put("pageNumber", p);
                pageObj.put("method", method);
                pageObj.put("charCount", chars);
                pageObj.put("text", finalText);
                pagesArr.put(pageObj);

                if (chars > 0) {
                    if (combined.length() > 0) combined.append("\n\n");
                    combined.append("[Página ").append(p).append("]\n").append(finalText);
                }
            }

            JSObject out = new JSObject();
            out.put("ok", true);
            out.put("path", file.getAbsolutePath());
            out.put("fileName", file.getName());
            out.put("fileSize", file.length());
            out.put("pageCount", totalPages);
            out.put("startPage", safeStart);
            out.put("endPage", safeEnd);
            out.put("digitalPages", digitalCount);
            out.put("ocrPages", ocrCount);
            out.put("emptyPages", emptyCount);
            out.put("totalChars", totalChars);
            out.put("estimatedTokens", Math.max(1, Math.round(totalChars / 3.8f)));
            out.put("text", combined.toString());
            out.put("pages", pagesArr);
            return out;
        } finally {
            if (renderer != null) try { renderer.close(); } catch (Exception ignored) {}
            if (pfd != null) try { pfd.close(); } catch (Exception ignored) {}
            closeQuietly(doc);
            restorePriority(prevPrio);
        }
    }

    private String extractDigitalPageText(PDDocument doc, PDFTextStripper stripper, int pageNum1Based) {
        try {
            stripper.setStartPage(pageNum1Based);
            stripper.setEndPage(pageNum1Based);
            String raw = stripper.getText(doc);
            return normalizeExtractedText(raw);
        } catch (Exception e) {
            return "";
        }
    }

    private String runOfflineOcrOnPage(PdfRenderer renderer, int pageIdx0Based, int targetMaxW) {
        if (renderer == null || pageIdx0Based < 0 || pageIdx0Based >= renderer.getPageCount()) {
            return "";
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

            // OCR local em passadas: original; se a leitura for fraca,
            // contraste reforçado e orientações giradas, ficando com a
            // melhor. Tudo no aparelho (ML Kit Latin), sem enviar nada.
            String best = ocrBitmapText(bmp);
            if (countNonSpaceChars(best) < 80) {
                Bitmap contrast = contrastBitmap(bmp);
                if (contrast != null) {
                    try {
                        String alt = ocrBitmapText(contrast);
                        if (countNonSpaceChars(alt) > countNonSpaceChars(best) * 1.15f) best = alt;
                    } finally {
                        contrast.recycle();
                    }
                }
            }
            if (countNonSpaceChars(best) < 40) {
                for (int deg : new int[] { 90, 270, 180 }) {
                    Bitmap rotated = null;
                    try {
                        Matrix m = new Matrix();
                        m.postRotate(deg);
                        rotated = Bitmap.createBitmap(bmp, 0, 0, bmp.getWidth(), bmp.getHeight(), m, true);
                        String alt = ocrBitmapText(rotated);
                        if (countNonSpaceChars(alt) > Math.max(40, countNonSpaceChars(best) * 1.3f)) {
                            best = alt;
                        }
                    } catch (Exception ignored) {
                    } finally {
                        if (rotated != null) rotated.recycle();
                    }
                }
            }
            return best;
        } catch (Exception e) {
            return "";
        } finally {
            if (bmp != null) bmp.recycle();
            if (page != null) try { page.close(); } catch (Exception ignored) {}
        }
    }

    private String ocrBitmapText(Bitmap bmp) {
        try {
            Text result;
            synchronized (ocrLock) {
                TextRecognizer recognizer = getOrCreateRecognizerLocked();
                result = Tasks.await(
                    recognizer.process(InputImage.fromBitmap(bmp, 0)),
                    OCR_TIMEOUT_SEC, TimeUnit.SECONDS);
            }
            return result != null ? normalizeExtractedText(result.getText()) : "";
        } catch (Exception e) {
            return "";
        }
    }

    /** Cinza + contraste reforçado para escaneamento fraco/amarelado. */
    private static Bitmap contrastBitmap(Bitmap src) {
        try {
            Bitmap out = Bitmap.createBitmap(src.getWidth(), src.getHeight(), Bitmap.Config.ARGB_8888);
            Canvas canvas = new Canvas(out);
            canvas.drawColor(Color.WHITE);
            ColorMatrix matrix = new ColorMatrix();
            matrix.setSaturation(0f);
            float contrast = 1.45f;
            float translate = (-0.5f * contrast + 0.5f) * 255f;
            ColorMatrix contrastMatrix = new ColorMatrix(new float[] {
                contrast, 0, 0, 0, translate,
                0, contrast, 0, 0, translate,
                0, 0, contrast, 0, translate,
                0, 0, 0, 1, 0
            });
            matrix.postConcat(contrastMatrix);
            Paint paint = new Paint();
            paint.setColorFilter(new ColorMatrixColorFilter(matrix));
            canvas.drawBitmap(src, 0, 0, paint);
            return out;
        } catch (Exception e) {
            return null;
        }
    }

    // =========================================================================
    // 3. ANÁLISE DE TAMANHO/TOKENS E PLANO INTELIGENTE DE DIVISÃO
    // =========================================================================

    public JSObject analyzePdfForChunking(
        String rawPath,
        int targetChunkTokens,
        int maxPartBytes
    ) throws Exception {
        ensurePdfBoxReady();
        File file = requirePdfFile(rawPath);

        int safeTargetTokens = Math.max(8000, Math.min(120000, targetChunkTokens <= 0 ? 45000 : targetChunkTokens));
        long safeMaxBytes = Math.max(2_000_000L, Math.min(45_000_000L, maxPartBytes <= 0 ? 15_000_000L : (long) maxPartBytes));

        int prevPrio = setLowPriority();
        PDDocument doc = null;
        try {
            doc = PDDocument.load(file, MemoryUsageSetting.setupTempFileOnly());
            int totalPages = Math.max(1, doc.getNumberOfPages());
            long fileSize = file.length();

            List<Integer> samplePages = pickSamplePages(totalPages);
            PDFTextStripper stripper = new PDFTextStripper();
            stripper.setSortByPosition(true);

            int sampleDigitalPages = 0;
            int sampleChars = 0;
            for (int p : samplePages) {
                String txt = extractDigitalPageText(doc, stripper, p);
                int nonWs = countNonSpaceChars(txt);
                if (nonWs >= MIN_DIGITAL_CHARS_PER_PAGE) {
                    sampleDigitalPages++;
                }
                sampleChars += txt.length();
            }

            boolean likelyScanned = samplePages.size() > 0 && (sampleDigitalPages * 2 < samplePages.size());
            int avgCharsPerPage = sampleDigitalPages > 0
                ? Math.max(600, sampleChars / sampleDigitalPages)
                : 1800; // estimativa conservadora por página quando escaneado

            long estTotalChars = (long) avgCharsPerPage * totalPages;
            long estTotalTokens = Math.max(1L, Math.round(estTotalChars / 3.8d));

            int pagesByTokens = Math.max(4, (int) Math.floor((safeTargetTokens * 3.8d) / Math.max(400, avgCharsPerPage)));
            long avgBytesPerPage = Math.max(4096L, fileSize / totalPages);
            int pagesByBytes = Math.max(4, (int) Math.floor((double) safeMaxBytes / (double) avgBytesPerPage));
            int pagesPerPart = Math.max(4, Math.min(80, Math.min(pagesByTokens, pagesByBytes)));

            int partCount = (int) Math.ceil((double) totalPages / (double) pagesPerPart);
            boolean needsSplit = partCount > 1 || fileSize > safeMaxBytes;

            JSArray ranges = new JSArray();
            int partIdx = 1;
            for (int s = 1; s <= totalPages; s += pagesPerPart) {
                int e = Math.min(totalPages, s + pagesPerPart - 1);
                JSObject r = new JSObject();
                r.put("partIndex", partIdx++);
                r.put("startPage", s);
                r.put("endPage", e);
                r.put("pageSpan", e - s + 1);
                ranges.put(r);
            }

            int outlineCount = 0;
            if (doc.getDocumentCatalog() != null && doc.getDocumentCatalog().getDocumentOutline() != null) {
                JSArray tmpOutline = new JSArray();
                collectOutlineItems(doc, doc.getDocumentCatalog().getDocumentOutline().getFirstChild(), 0, tmpOutline);
                outlineCount = tmpOutline.length();
            }

            JSObject out = new JSObject();
            out.put("ok", true);
            out.put("path", file.getAbsolutePath());
            out.put("fileName", file.getName());
            out.put("fileSize", fileSize);
            out.put("pageCount", totalPages);
            out.put("likelyScanned", likelyScanned);
            out.put("samplePagesChecked", samplePages.size());
            out.put("sampleDigitalPages", sampleDigitalPages);
            out.put("estimatedChars", estTotalChars);
            out.put("estimatedTokens", estTotalTokens);
            out.put("hasOutline", outlineCount > 0);
            out.put("outlineCount", outlineCount);
            out.put("needsSplit", needsSplit);
            out.put("recommendedPagesPerPart", pagesPerPart);
            out.put("recommendedParts", ranges.length());
            out.put("ranges", ranges);
            out.put("info", readDocumentInfo(doc));
            return out;
        } finally {
            closeQuietly(doc);
            restorePriority(prevPrio);
        }
    }

    private List<Integer> pickSamplePages(int totalPages) {
        List<Integer> list = new ArrayList<>();
        int[] candidates = new int[] {
            1,
            Math.min(totalPages, 3),
            Math.min(totalPages, Math.max(1, totalPages / 4)),
            Math.min(totalPages, Math.max(1, totalPages / 2)),
            Math.min(totalPages, Math.max(1, (totalPages * 3) / 4))
        };
        for (int p : candidates) {
            if (p >= 1 && p <= totalPages && !list.contains(p)) {
                list.add(p);
            }
        }
        return list;
    }

    // =========================================================================
    // 4. DIVISÃO TEMPORÁRIA DE PDF (SOMENTE EM CACHE PRIVADA — ORIGINAL INTOCADO)
    // =========================================================================

    public JSObject splitPdfToTempParts(
        String rawPath,
        int pagesPerPart,
        int maxPartBytes,
        int startPage,
        int endPage
    ) throws Exception {
        ensurePdfBoxReady();
        File file = requirePdfFile(rawPath);

        long safeMaxBytes = Math.max(2_000_000L, Math.min(45_000_000L, maxPartBytes <= 0 ? 15_000_000L : (long) maxPartBytes));
        String sessionId = "sess_" + System.currentTimeMillis() + "_" + UUID.randomUUID().toString().substring(0, 6);
        File rootCache = new File(appContext.getCacheDir(), CHUNKS_DIR_NAME);
        File sessionDir = new File(rootCache, sessionId);
        if (!sessionDir.exists() && !sessionDir.mkdirs()) {
            throw new IllegalStateException("Não foi possível criar pasta temporária de divisão no cache.");
        }

        int prevPrio = setLowPriority();
        PDDocument srcDoc = null;
        try {
            srcDoc = PDDocument.load(file, MemoryUsageSetting.setupTempFileOnly());
            int totalPages = srcDoc.getNumberOfPages();
            if (totalPages <= 0) {
                throw new IllegalStateException("PDF sem páginas para dividir.");
            }

            int safeStart = Math.max(1, Math.min(totalPages, startPage <= 0 ? 1 : startPage));
            int safeEnd = Math.max(safeStart, Math.min(totalPages, endPage <= 0 ? totalPages : endPage));
            int step = Math.max(2, Math.min(120, pagesPerPart <= 0 ? 40 : pagesPerPart));

            JSArray partsArr = new JSArray();
            int[] partCounter = new int[] { 0 };

            for (int s = safeStart; s <= safeEnd; s += step) {
                int e = Math.min(safeEnd, s + step - 1);
                writeTempChunkWithSizeGuard(srcDoc, sessionDir, s, e, safeMaxBytes, partCounter, partsArr);
            }

            JSObject out = new JSObject();
            out.put("ok", true);
            out.put("sessionId", sessionId);
            out.put("originalPath", file.getAbsolutePath());
            out.put("pageCount", totalPages);
            out.put("startPage", safeStart);
            out.put("endPage", safeEnd);
            out.put("partCount", partsArr.length());
            out.put("parts", partsArr);
            return out;
        } catch (Exception e) {
            deleteDirectoryRecursive(sessionDir);
            throw e;
        } finally {
            closeQuietly(srcDoc);
            restorePriority(prevPrio);
        }
    }

    private void writeTempChunkWithSizeGuard(
        PDDocument srcDoc,
        File sessionDir,
        int startPage,
        int endPage,
        long maxPartBytes,
        int[] partCounter,
        JSArray partsArr
    ) throws Exception {
        int nextIdx = partCounter[0] + 1;
        File outFile = new File(sessionDir, String.format("part_%03d_p%d-%d.pdf", nextIdx, startPage, endPage));

        Splitter splitter = new Splitter();
        splitter.setStartPage(startPage);
        splitter.setEndPage(endPage);
        splitter.setSplitAtPage(endPage - startPage + 1);

        List<PDDocument> docs = splitter.split(srcDoc);
        try {
            if (docs == null || docs.isEmpty()) return;
            docs.get(0).save(outFile);
        } finally {
            if (docs != null) {
                for (PDDocument d : docs) closeQuietly(d);
            }
        }

        long len = outFile.length();
        // Se um bloco com muitas imagens ultrapassar o teto em MB, divide ao meio automaticamente
        if (len > maxPartBytes && (endPage - startPage) >= 1) {
            //noinspection ResultOfMethodCallIgnored
            outFile.delete();
            int mid = startPage + ((endPage - startPage) / 2);
            writeTempChunkWithSizeGuard(srcDoc, sessionDir, startPage, mid, maxPartBytes, partCounter, partsArr);
            writeTempChunkWithSizeGuard(srcDoc, sessionDir, mid + 1, endPage, maxPartBytes, partCounter, partsArr);
            return;
        }

        partCounter[0] = nextIdx;
        JSObject partObj = new JSObject();
        partObj.put("partIndex", nextIdx);
        partObj.put("startPage", startPage);
        partObj.put("endPage", endPage);
        partObj.put("pageSpan", endPage - startPage + 1);
        partObj.put("filePath", outFile.getAbsolutePath());
        partObj.put("fileName", outFile.getName());
        partObj.put("sizeBytes", len);
        partsArr.put(partObj);
    }

    public JSObject cleanupTempPdfChunks(String sessionId) {
        File rootCache = new File(appContext.getCacheDir(), CHUNKS_DIR_NAME);
        int deletedFiles = 0;

        if (rootCache.exists() && rootCache.isDirectory()) {
            String cleanId = sessionId != null ? sessionId.trim() : "";
            if (!cleanId.isEmpty() && !cleanId.contains("/") && !cleanId.contains("..")) {
                File target = new File(rootCache, cleanId);
                deletedFiles = deleteDirectoryRecursive(target);
            } else {
                File[] children = rootCache.listFiles();
                if (children != null) {
                    for (File child : children) {
                        deletedFiles += deleteDirectoryRecursive(child);
                    }
                }
            }
        }

        JSObject out = new JSObject();
        out.put("ok", true);
        out.put("deletedFiles", deletedFiles);
        return out;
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

    private static int deleteDirectoryRecursive(File target) {
        if (target == null || !target.exists()) return 0;
        int count = 0;
        if (target.isDirectory()) {
            File[] children = target.listFiles();
            if (children != null) {
                for (File c : children) {
                    count += deleteDirectoryRecursive(c);
                }
            }
        } else {
            count = 1;
        }
        //noinspection ResultOfMethodCallIgnored
        target.delete();
        return count;
    }

    private static String normalizeExtractedText(String raw) {
        if (raw == null) return "";
        return raw
            .replace("\r\n", "\n")
            .replace('\r', '\n')
            .replaceAll("[ \\t\\f\\x0B]+", " ")
            .replaceAll(" *\\n *", "\n")
            .replaceAll("\\n{3,}", "\n\n")
            .trim();
    }

    private static int countNonSpaceChars(String text) {
        if (text == null || text.isEmpty()) return 0;
        int c = 0;
        for (int i = 0; i < text.length(); i++) {
            if (!Character.isWhitespace(text.charAt(i))) c++;
        }
        return c;
    }

    private static String safeStr(String s) {
        return s == null ? "" : s.trim();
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

// FIM PdfOfflineOcrEngine.java

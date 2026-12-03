package com.fabio.estudobiblico.plugins;

import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.pdf.PdfRenderer;
import android.os.ParcelFileDescriptor;
import android.util.Base64;
import android.util.Xml;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;

import org.xmlpull.v1.XmlPullParser;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.InputStream;
import java.io.RandomAccessFile;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.text.Normalizer;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.zip.ZipEntry;
import java.util.zip.ZipFile;

/**
 * Motor nativo SOMENTE LEITURA para renderização de PDF (PdfRenderer),
 * leitura/sumário/busca de EPUB (ZipFile + OPF + NCX/NAV) e extração
 * progressiva de metadados + páginas iniciais (até a página 7) para a IA.
 */
public class EpubPdfEngine {

    private static final int MAX_INLINE_IMG_BYTES = 1_500_000;
    private static final int MAX_TOTAL_IMG_BYTES = 4_000_000;
    private static final int MAX_AI_EXCERPT_CHARS = 4200;
    private static final int MAX_AI_SCAN_PAGE = 7;

    private static final Pattern BODY_PATTERN = Pattern.compile("(?is)<body[^>]*>(.*?)</body>");
    private static final Pattern SCRIPT_PATTERN = Pattern.compile("(?is)<script[^>]*>.*?</script>");
    private static final Pattern STYLE_TAG_PATTERN = Pattern.compile("(?is)<style[^>]*>.*?</style>");
    private static final Pattern IMG_SRC_PATTERN = Pattern.compile("(?i)(<(?:img|image)\\b[^>]*?\\b(?:src|xlink:href|href)\\s*=\\s*)([\"'])([^\"']+)\\2");
    private static final Pattern LINK_HREF_PATTERN = Pattern.compile("(?i)(<a\\b[^>]*?\\bhref\\s*=\\s*)([\"'])([^\"']+)\\2");
    private static final Pattern HTML_TAG_PATTERN = Pattern.compile("<[^>]+>");
    private static final Pattern TITLE_TAG_PATTERN = Pattern.compile("(?is)<(?:h1|h2|title)[^>]*>(.*?)</(?:h1|h2|title)>");
    private static final Pattern OCTAL_ESCAPE_PATTERN = Pattern.compile("\\\\([0-3][0-7]{2})");

    private final Object pdfLock = new Object();
    private String activePdfPath = "";
    private ParcelFileDescriptor activePdfPfd = null;
    private PdfRenderer activePdfRenderer = null;

    private final Object epubLock = new Object();
    private final LinkedHashMap<String, EpubBookMeta> epubCache = new LinkedHashMap<String, EpubBookMeta>(4, 0.75f, true) {
        @Override
        protected boolean removeEldestEntry(Map.Entry<String, EpubBookMeta> eldest) {
            return size() > 4;
        }
    };

    private static class ManifestItem {
        String id;
        String fullPath;
        String mediaType;
        String properties;
    }

    private static class TocEntry {
        String label;
        String href;
        String fragment;
        int chapterIndex;
        int level;
    }

    private static class EpubBookMeta {
        String canonicalPath;
        String title = "";
        String author = "";
        String publisher = "";
        String pubDate = "";
        String language = "";
        String subject = "";
        String description = "";
        String coverEntryPath = "";
        List<String> spinePaths = new ArrayList<>();
        Map<String, Integer> pathToSpineIndex = new HashMap<>();
        List<TocEntry> toc = new ArrayList<>();
    }

    // =========================================================================
    // MOTOR PDF (PdfRenderer nativo)
    // =========================================================================

    public void closeActivePdf() {
        synchronized (pdfLock) {
            if (activePdfRenderer != null) {
                try { activePdfRenderer.close(); } catch (Exception ignored) {}
                activePdfRenderer = null;
            }
            if (activePdfPfd != null) {
                try { activePdfPfd.close(); } catch (Exception ignored) {}
                activePdfPfd = null;
            }
            activePdfPath = "";
        }
    }

    private PdfRenderer ensurePdfOpenLocked(String rawPath) throws Exception {
        File file = LibraryCatalogDb.resolveReadableFile(rawPath);
        if (file == null || !file.exists() || !file.isFile()) {
            throw new IllegalArgumentException("Arquivo PDF não encontrado no aparelho: " + rawPath);
        }
        String abs = file.getAbsolutePath();
        if (activePdfRenderer != null && abs.equals(activePdfPath)) {
            return activePdfRenderer;
        }
        closeActivePdf();
        ParcelFileDescriptor pfd = ParcelFileDescriptor.open(file, ParcelFileDescriptor.MODE_READ_ONLY);
        try {
            PdfRenderer renderer = new PdfRenderer(pfd);
            activePdfPfd = pfd;
            activePdfRenderer = renderer;
            activePdfPath = abs;
            return renderer;
        } catch (Exception e) {
            try { pfd.close(); } catch (Exception ignored) {}
            throw e;
        }
    }

    public JSObject openPdf(String rawPath) throws Exception {
        synchronized (pdfLock) {
            File file = LibraryCatalogDb.resolveReadableFile(rawPath);
            PdfRenderer renderer = ensurePdfOpenLocked(rawPath);
            JSObject out = new JSObject();
            out.put("ok", true);
            out.put("path", file.getAbsolutePath());
            out.put("fileName", file.getName());
            out.put("fileSize", file.length());
            out.put("pageCount", renderer.getPageCount());
            return out;
        }
    }

    public JSObject renderPdfPage(String rawPath, int pageIndex, int maxWidth, int quality) throws Exception {
        int targetMaxW = Math.max(240, Math.min(2200, maxWidth <= 0 ? 1150 : maxWidth));
        int jpegQual = Math.max(55, Math.min(95, quality <= 0 ? 85 : quality));

        synchronized (pdfLock) {
            PdfRenderer renderer = ensurePdfOpenLocked(rawPath);
            int total = renderer.getPageCount();
            if (total <= 0) throw new IllegalStateException("PDF sem páginas legíveis.");

            int safeIdx = Math.max(0, Math.min(total - 1, pageIndex));
            PdfRenderer.Page page = renderer.openPage(safeIdx);
            Bitmap bmp = null;
            try {
                int ptW = Math.max(1, page.getWidth());
                int ptH = Math.max(1, page.getHeight());
                float scale = (float) targetMaxW / (float) ptW;
                int bmpW = Math.max(1, Math.round(ptW * scale));
                int bmpH = Math.max(1, Math.round(ptH * scale));
                if (bmpH > 3400) {
                    float down = 3400f / (float) bmpH;
                    bmpW = Math.max(1, Math.round(bmpW * down));
                    bmpH = 3400;
                }

                bmp = Bitmap.createBitmap(bmpW, bmpH, Bitmap.Config.ARGB_8888);
                Canvas canvas = new Canvas(bmp);
                canvas.drawColor(Color.WHITE);
                page.render(bmp, null, null, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY);

                ByteArrayOutputStream baos = new ByteArrayOutputStream();
                bmp.compress(Bitmap.CompressFormat.JPEG, jpegQual, baos);
                String b64 = Base64.encodeToString(baos.toByteArray(), Base64.NO_WRAP);

                JSObject out = new JSObject();
                out.put("ok", true);
                out.put("pageIndex", safeIdx);
                out.put("pageCount", total);
                out.put("width", bmpW);
                out.put("height", bmpH);
                out.put("dataUrl", "data:image/jpeg;base64," + b64);
                return out;
            } finally {
                if (bmp != null) bmp.recycle();
                page.close();
            }
        }
    }

    // =========================================================================
    // INSPEÇÃO PROGRESSIVA PARA ORGANIZADOR IA (METADADOS + PÁGINAS 1..7)
    // =========================================================================

    public JSObject inspectBookForAi(String rawPath, String format, int maxPages) throws Exception {
        int endP = Math.max(1, Math.min(MAX_AI_SCAN_PAGE, maxPages <= 0 ? 2 : maxPages));
        return inspectBookForAi(rawPath, format, 1, endP);
    }

    public JSObject inspectBookForAi(String rawPath, String format, int startPage, int endPage) throws Exception {
        File file = LibraryCatalogDb.resolveReadableFile(rawPath);
        if (file == null || !file.exists() || !file.isFile()) {
            throw new IllegalArgumentException("Arquivo não encontrado no aparelho: " + rawPath);
        }

        String fmt = format == null ? "" : format.toLowerCase(Locale.ROOT).trim();
        if (fmt.isEmpty()) {
            String low = file.getName().toLowerCase(Locale.ROOT);
            fmt = low.endsWith(".epub") ? "epub" : (low.endsWith(".pdf") ? "pdf" : "");
        }

        int safeStart = Math.max(1, Math.min(MAX_AI_SCAN_PAGE, startPage <= 0 ? 1 : startPage));
        int safeEnd = Math.max(safeStart, Math.min(MAX_AI_SCAN_PAGE, endPage <= 0 ? safeStart : endPage));
        File parent = file.getParentFile();

        JSObject out = new JSObject();
        out.put("ok", true);
        out.put("format", fmt);
        out.put("path", file.getAbsolutePath());
        out.put("fileName", file.getName());
        out.put("parentPath", parent != null ? parent.getAbsolutePath() : "");
        out.put("fileSize", file.length());
        out.put("startPage", safeStart);

        if ("epub".equals(fmt)) {
            EpubBookMeta meta = loadEpubMeta(file);
            int totalSections = meta.spinePaths.size();
            int idxStart = Math.max(0, safeStart - 1);
            int idxEndExclusive = Math.min(totalSections, safeEnd);

            out.put("metaTitle", meta.title);
            out.put("metaAuthor", meta.author);
            out.put("metaPublisher", meta.publisher);
            out.put("metaDate", meta.pubDate);
            out.put("metaLanguage", meta.language);
            out.put("metaSubject", meta.subject);
            out.put("metaDescription", meta.description.length() > 600 ? meta.description.substring(0, 600) : meta.description);
            out.put("pageCount", totalSections);
            out.put("endPage", idxEndExclusive);
            out.put("hasMorePages", idxEndExclusive < totalSections && idxEndExclusive < MAX_AI_SCAN_PAGE);

            StringBuilder excerpt = new StringBuilder();
            if (idxStart < idxEndExclusive) {
                try (ZipFile zf = new ZipFile(file)) {
                    for (int i = idxStart; i < idxEndExclusive && excerpt.length() < MAX_AI_EXCERPT_CHARS; i++) {
                        ZipEntry ze = findZipEntryFlexible(zf, meta.spinePaths.get(i));
                        if (ze == null) continue;
                        String rawHtml = readZipEntryText(zf, ze);
                        String body = SCRIPT_PATTERN.matcher(rawHtml).replaceAll(" ");
                        body = STYLE_TAG_PATTERN.matcher(body).replaceAll(" ");
                        String plain = HTML_TAG_PATTERN.matcher(body).replaceAll(" ")
                            .replace("&nbsp;", " ")
                            .replace("&amp;", "&")
                            .replace("&quot;", "\"")
                            .replaceAll("\\s+", " ")
                            .trim();
                        if (plain.isEmpty()) continue;
                        if (excerpt.length() > 0) excerpt.append("\n---\n");
                        String header = "[Seção " + (i + 1) + "] ";
                        int remaining = MAX_AI_EXCERPT_CHARS - excerpt.length();
                        if (remaining <= header.length()) break;
                        excerpt.append(header);
                        int bodyAvail = remaining - header.length();
                        if (plain.length() > bodyAvail) {
                            excerpt.append(plain, 0, bodyAvail);
                        } else {
                            excerpt.append(plain);
                        }
                    }
                }
            }

            out.put("textExcerpt", excerpt.toString());
            out.put("pageImages", new JSArray());
            return out;
        }

        if ("pdf".equals(fmt)) {
            Map<String, String> pdfMeta = safeStart == 1 ? extractPdfHeaderMetadata(file) : Collections.emptyMap();
            out.put("metaTitle", pdfMeta.containsKey("title") ? pdfMeta.get("title") : "");
            out.put("metaAuthor", pdfMeta.containsKey("author") ? pdfMeta.get("author") : "");
            out.put("metaPublisher", pdfMeta.containsKey("publisher") ? pdfMeta.get("publisher") : "");
            out.put("metaDate", pdfMeta.containsKey("date") ? pdfMeta.get("date") : "");
            out.put("metaLanguage", "");
            out.put("metaSubject", pdfMeta.containsKey("subject") ? pdfMeta.get("subject") : "");
            out.put("metaDescription", "");
            out.put("textExcerpt", "");

            JSArray pageImages = new JSArray();
            int totalPages = 0;
            int renderedUpTo = safeStart - 1;

            ParcelFileDescriptor pfd = null;
            PdfRenderer renderer = null;
            try {
                pfd = ParcelFileDescriptor.open(file, ParcelFileDescriptor.MODE_READ_ONLY);
                renderer = new PdfRenderer(pfd);
                totalPages = renderer.getPageCount();
                int idxStart = Math.max(0, safeStart - 1);
                int idxEndExclusive = Math.min(totalPages, safeEnd);

                for (int i = idxStart; i < idxEndExclusive; i++) {
                    PdfRenderer.Page page = null;
                    Bitmap bmp = null;
                    try {
                        page = renderer.openPage(i);
                        int ptW = Math.max(1, page.getWidth());
                        int ptH = Math.max(1, page.getHeight());
                        int targetW = 820;
                        float scale = (float) targetW / (float) ptW;
                        int bmpW = Math.max(1, Math.round(ptW * scale));
                        int bmpH = Math.max(1, Math.round(ptH * scale));
                        if (bmpH > 1420) {
                            float down = 1420f / (float) bmpH;
                            bmpW = Math.max(1, Math.round(bmpW * down));
                            bmpH = 1420;
                        }
                        bmp = Bitmap.createBitmap(bmpW, bmpH, Bitmap.Config.ARGB_8888);
                        Canvas c = new Canvas(bmp);
                        c.drawColor(Color.WHITE);
                        page.render(bmp, null, null, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY);

                        ByteArrayOutputStream baos = new ByteArrayOutputStream();
                        bmp.compress(Bitmap.CompressFormat.JPEG, 72, baos);
                        String b64 = Base64.encodeToString(baos.toByteArray(), Base64.NO_WRAP);

                        JSObject imgObj = new JSObject();
                        imgObj.put("pageNumber", i + 1);
                        imgObj.put("mimeType", "image/jpeg");
                        imgObj.put("data", b64);
                        pageImages.put(imgObj);
                        renderedUpTo = i + 1;
                    } finally {
                        if (bmp != null) bmp.recycle();
                        if (page != null) try { page.close(); } catch (Exception ignored) {}
                    }
                }
            } finally {
                if (renderer != null) try { renderer.close(); } catch (Exception ignored) {}
                if (pfd != null) try { pfd.close(); } catch (Exception ignored) {}
            }

            out.put("pageCount", totalPages);
            out.put("endPage", renderedUpTo);
            out.put("hasMorePages", renderedUpTo < totalPages && renderedUpTo < MAX_AI_SCAN_PAGE);
            out.put("pageImages", pageImages);
            return out;
        }

        throw new IllegalArgumentException("Formato não suportado para inspeção: " + fmt);
    }

    private static Map<String, String> extractPdfHeaderMetadata(File file) {
        Map<String, String> out = new HashMap<>();
        try (RandomAccessFile raf = new RandomAccessFile(file, "r")) {
            long len = raf.length();
            int chunk = (int) Math.min(len, 65536L);
            byte[] headBytes = new byte[chunk];
            raf.seek(0);
            raf.readFully(headBytes);
            StringBuilder raw = new StringBuilder(new String(headBytes, StandardCharsets.ISO_8859_1));

            if (len > chunk) {
                int tailLen = (int) Math.min(len - chunk, 65536L);
                byte[] tailBytes = new byte[tailLen];
                raf.seek(len - tailLen);
                raf.readFully(tailBytes);
                raw.append('\n').append(new String(tailBytes, StandardCharsets.ISO_8859_1));
            }

            String text = raw.toString();
            putIfEmpty(out, "title", extractXmpTag(text, "dc:title"));
            putIfEmpty(out, "author", extractXmpTag(text, "dc:creator"));
            putIfEmpty(out, "publisher", extractXmpTag(text, "dc:publisher"));
            putIfEmpty(out, "subject", extractXmpTag(text, "dc:subject"));
            putIfEmpty(out, "title", extractPdfInfoField(text, "Title"));
            putIfEmpty(out, "author", extractPdfInfoField(text, "Author"));
            putIfEmpty(out, "subject", extractPdfInfoField(text, "Subject"));
            putIfEmpty(out, "date", extractPdfInfoField(text, "CreationDate"));
        } catch (Exception ignored) {
        }
        return out;
    }

    private static void putIfEmpty(Map<String, String> map, String key, String val) {
        if (val == null || val.trim().isEmpty()) return;
        if (!map.containsKey(key) || map.get(key).isEmpty()) {
            map.put(key, val.trim());
        }
    }

    private static String extractXmpTag(String text, String tagName) {
        try {
            Matcher m = Pattern.compile("(?is)<" + Pattern.quote(tagName) + "\\b[^>]*>(.*?)</" + Pattern.quote(tagName) + ">").matcher(text);
            if (m.find()) {
                String clean = HTML_TAG_PATTERN.matcher(m.group(1)).replaceAll(" ").replaceAll("\\s+", " ").trim();
                if (clean.length() >= 2 && clean.length() <= 240) return clean;
            }
        } catch (Exception ignored) {
        }
        return "";
    }

    private static String extractPdfInfoField(String text, String fieldName) {
        try {
            Matcher m = Pattern.compile("/" + fieldName + "\\s*\\(([^()]{2,220})\\)").matcher(text);
            if (m.find()) {
                String decoded = unescapePdfLiteral(m.group(1));
                if (decoded.length() >= 2 && decoded.length() <= 220) return decoded;
            }
        } catch (Exception ignored) {
        }
        return "";
    }

    private static String unescapePdfLiteral(String raw) {
        if (raw == null || raw.isEmpty()) return "";
        if (raw.startsWith("\u00FE\u00FF") || raw.startsWith("\u00FF\u00FE")) return "";
        Matcher m = OCTAL_ESCAPE_PATTERN.matcher(raw);
        StringBuffer sb = new StringBuffer();
        while (m.find()) {
            try {
                int code = Integer.parseInt(m.group(1), 8);
                char ch = (code >= 32 && code <= 255) ? (char) code : ' ';
                m.appendReplacement(sb, Matcher.quoteReplacement(String.valueOf(ch)));
            } catch (Exception ignored) {
                m.appendReplacement(sb, " ");
            }
        }
        m.appendTail(sb);
        return sb.toString()
            .replace("\\(", "(")
            .replace("\\)", ")")
            .replace("\\\\", "\\")
            .replaceAll("[\\x00-\\x1F]+", " ")
            .replaceAll("\\s+", " ")
            .trim();
    }

    // =========================================================================
    // CAPAS (Miniatura rápida para PDF, EPUB ou imagem salva)
    // =========================================================================

    public JSObject renderCoverThumbnail(String rawBookPath, String format, String savedCoverPath, int maxWidth) {
        int targetW = Math.max(120, Math.min(480, maxWidth <= 0 ? 220 : maxWidth));
        JSObject out = new JSObject();

        if (savedCoverPath != null && !savedCoverPath.trim().isEmpty()) {
            File covFile = LibraryCatalogDb.resolveReadableFile(savedCoverPath);
            if (covFile != null && covFile.exists() && covFile.isFile()) {
                String dataUrl = decodeFileToJpegDataUrl(covFile, targetW);
                if (dataUrl != null) {
                    out.put("ok", true);
                    out.put("dataUrl", dataUrl);
                    return out;
                }
            }
        }

        File bookFile = LibraryCatalogDb.resolveReadableFile(rawBookPath);
        if (bookFile == null || !bookFile.exists() || !bookFile.isFile()) {
            out.put("ok", false);
            return out;
        }

        String fmt = format == null ? "" : format.toLowerCase(Locale.ROOT).trim();
        if ("pdf".equals(fmt)) {
            ParcelFileDescriptor pfd = null;
            PdfRenderer renderer = null;
            PdfRenderer.Page page = null;
            Bitmap bmp = null;
            try {
                pfd = ParcelFileDescriptor.open(bookFile, ParcelFileDescriptor.MODE_READ_ONLY);
                renderer = new PdfRenderer(pfd);
                if (renderer.getPageCount() > 0) {
                    page = renderer.openPage(0);
                    int ptW = Math.max(1, page.getWidth());
                    int ptH = Math.max(1, page.getHeight());
                    float scale = (float) targetW / (float) ptW;
                    int bmpW = Math.max(1, Math.round(ptW * scale));
                    int bmpH = Math.max(1, Math.min(targetW * 2, Math.round(ptH * scale)));
                    bmp = Bitmap.createBitmap(bmpW, bmpH, Bitmap.Config.ARGB_8888);
                    Canvas c = new Canvas(bmp);
                    c.drawColor(Color.WHITE);
                    page.render(bmp, null, null, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY);
                    ByteArrayOutputStream baos = new ByteArrayOutputStream();
                    bmp.compress(Bitmap.CompressFormat.JPEG, 76, baos);
                    out.put("ok", true);
                    out.put("dataUrl", "data:image/jpeg;base64," + Base64.encodeToString(baos.toByteArray(), Base64.NO_WRAP));
                    return out;
                }
            } catch (Exception ignored) {
            } finally {
                if (bmp != null) bmp.recycle();
                if (page != null) try { page.close(); } catch (Exception ignored) {}
                if (renderer != null) try { renderer.close(); } catch (Exception ignored) {}
                if (pfd != null) try { pfd.close(); } catch (Exception ignored) {}
            }
        } else if ("epub".equals(fmt)) {
            try {
                EpubBookMeta meta = loadEpubMeta(bookFile);
                if (meta != null && meta.coverEntryPath != null && !meta.coverEntryPath.isEmpty()) {
                    try (ZipFile zf = new ZipFile(bookFile)) {
                        ZipEntry ze = findZipEntryFlexible(zf, meta.coverEntryPath);
                        if (ze != null) {
                            byte[] bytes = readZipBytes(zf, ze, 2_500_000);
                            if (bytes != null) {
                                String dataUrl = decodeBytesToJpegDataUrl(bytes, targetW);
                                if (dataUrl != null) {
                                    out.put("ok", true);
                                    out.put("dataUrl", dataUrl);
                                    return out;
                                }
                            }
                        }
                    }
                }
            } catch (Exception ignored) {
            }
        }

        out.put("ok", false);
        return out;
    }

    private static String decodeFileToJpegDataUrl(File f, int maxW) {
        try {
            BitmapFactory.Options opts = new BitmapFactory.Options();
            opts.inJustDecodeBounds = true;
            BitmapFactory.decodeFile(f.getAbsolutePath(), opts);
            if (opts.outWidth <= 0 || opts.outHeight <= 0) return null;
            opts.inSampleSize = computeSampleSize(opts.outWidth, maxW);
            opts.inJustDecodeBounds = false;
            Bitmap bmp = BitmapFactory.decodeFile(f.getAbsolutePath(), opts);
            if (bmp == null) return null;
            try {
                return bitmapToJpegDataUrl(bmp, maxW);
            } finally {
                bmp.recycle();
            }
        } catch (Exception e) {
            return null;
        }
    }

    private static String decodeBytesToJpegDataUrl(byte[] bytes, int maxW) {
        try {
            BitmapFactory.Options opts = new BitmapFactory.Options();
            opts.inJustDecodeBounds = true;
            BitmapFactory.decodeByteArray(bytes, 0, bytes.length, opts);
            if (opts.outWidth <= 0 || opts.outHeight <= 0) return null;
            opts.inSampleSize = computeSampleSize(opts.outWidth, maxW);
            opts.inJustDecodeBounds = false;
            Bitmap bmp = BitmapFactory.decodeByteArray(bytes, 0, bytes.length, opts);
            if (bmp == null) return null;
            try {
                return bitmapToJpegDataUrl(bmp, maxW);
            } finally {
                bmp.recycle();
            }
        } catch (Exception e) {
            return null;
        }
    }

    private static int computeSampleSize(int rawW, int targetW) {
        int s = 1;
        while ((rawW / s) > targetW * 2) s *= 2;
        return s;
    }

    private static String bitmapToJpegDataUrl(Bitmap bmp, int maxW) {
        Bitmap toUse = bmp;
        boolean createdScaled = false;
        if (bmp.getWidth() > maxW && maxW > 0) {
            int newH = Math.max(1, Math.round(bmp.getHeight() * ((float) maxW / (float) bmp.getWidth())));
            toUse = Bitmap.createScaledBitmap(bmp, maxW, newH, true);
            createdScaled = true;
        }
        try {
            ByteArrayOutputStream baos = new ByteArrayOutputStream();
            toUse.compress(Bitmap.CompressFormat.JPEG, 78, baos);
            return "data:image/jpeg;base64," + Base64.encodeToString(baos.toByteArray(), Base64.NO_WRAP);
        } finally {
            if (createdScaled && toUse != null) toUse.recycle();
        }
    }

    // =========================================================================
    // MOTOR EPUB (ZipFile + OPF + Sumário + Capítulos HTML + Busca)
    // =========================================================================

    public JSObject openEpub(String rawPath) throws Exception {
        File file = LibraryCatalogDb.resolveReadableFile(rawPath);
        if (file == null || !file.exists() || !file.isFile()) {
            throw new IllegalArgumentException("Arquivo EPUB não encontrado no aparelho: " + rawPath);
        }

        EpubBookMeta meta = loadEpubMeta(file);
        JSArray tocArr = new JSArray();
        for (TocEntry t : meta.toc) {
            JSObject obj = new JSObject();
            obj.put("label", t.label);
            obj.put("href", t.href);
            obj.put("fragment", t.fragment);
            obj.put("chapterIndex", t.chapterIndex);
            obj.put("level", t.level);
            tocArr.put(obj);
        }

        JSObject out = new JSObject();
        out.put("ok", true);
        out.put("path", file.getAbsolutePath());
        out.put("fileName", file.getName());
        out.put("title", meta.title);
        out.put("author", meta.author);
        out.put("chapterCount", meta.spinePaths.size());
        out.put("toc", tocArr);
        return out;
    }

    public JSObject getEpubChapter(String rawPath, int chapterIndex) throws Exception {
        File file = LibraryCatalogDb.resolveReadableFile(rawPath);
        if (file == null || !file.exists() || !file.isFile()) {
            throw new IllegalArgumentException("Arquivo EPUB não encontrado: " + rawPath);
        }

        EpubBookMeta meta = loadEpubMeta(file);
        int total = meta.spinePaths.size();
        if (total <= 0) throw new IllegalStateException("EPUB sem capítulos legíveis no spine.");

        int safeIdx = Math.max(0, Math.min(total - 1, chapterIndex));
        String chapterPath = meta.spinePaths.get(safeIdx);
        String chapterDir = getParentDir(chapterPath);

        try (ZipFile zf = new ZipFile(file)) {
            ZipEntry entry = findZipEntryFlexible(zf, chapterPath);
            if (entry == null) {
                throw new IllegalStateException("Capítulo não encontrado dentro do EPUB: " + chapterPath);
            }
            String rawHtml = readZipEntryText(zf, entry);

            String chapterTitle = findTocLabelForChapter(meta, safeIdx);
            if (chapterTitle.isEmpty()) {
                Matcher tm = TITLE_TAG_PATTERN.matcher(rawHtml);
                if (tm.find()) {
                    chapterTitle = HTML_TAG_PATTERN.matcher(tm.group(1)).replaceAll(" ").replaceAll("\\s+", " ").trim();
                }
            }
            if (chapterTitle.isEmpty()) {
                chapterTitle = "Capítulo " + (safeIdx + 1);
            }

            Matcher bm = BODY_PATTERN.matcher(rawHtml);
            String bodyHtml = bm.find() ? bm.group(1) : rawHtml;
            bodyHtml = SCRIPT_PATTERN.matcher(bodyHtml).replaceAll("");
            bodyHtml = STYLE_TAG_PATTERN.matcher(bodyHtml).replaceAll("");

            int[] totalImgBytes = new int[] { 0 };
            Matcher im = IMG_SRC_PATTERN.matcher(bodyHtml);
            StringBuffer imgSb = new StringBuffer();
            while (im.find()) {
                String prefix = im.group(1);
                String quote = im.group(2);
                String src = im.group(3);
                String replacement = im.group(0);

                if (src != null && !src.startsWith("data:") && !src.startsWith("http://") && !src.startsWith("https://")) {
                    String resolved = resolveRelativeZipPath(chapterDir, src);
                    ZipEntry imgEntry = findZipEntryFlexible(zf, resolved);
                    if (imgEntry != null && totalImgBytes[0] < MAX_TOTAL_IMG_BYTES) {
                        byte[] imgBytes = readZipBytes(zf, imgEntry, MAX_INLINE_IMG_BYTES);
                        if (imgBytes != null) {
                            totalImgBytes[0] += imgBytes.length;
                            String mime = guessImageMime(resolved);
                            String b64 = Base64.encodeToString(imgBytes, Base64.NO_WRAP);
                            replacement = prefix + quote + "data:" + mime + ";base64," + b64 + quote;
                        }
                    }
                }
                im.appendReplacement(imgSb, Matcher.quoteReplacement(replacement));
            }
            im.appendTail(imgSb);
            bodyHtml = imgSb.toString();

            Matcher lm = LINK_HREF_PATTERN.matcher(bodyHtml);
            StringBuffer linkSb = new StringBuffer();
            while (lm.find()) {
                String prefix = lm.group(1);
                String quote = lm.group(2);
                String href = lm.group(3);
                String replacement = lm.group(0);

                if (href != null && !href.startsWith("http://") && !href.startsWith("https://") && !href.startsWith("mailto:")) {
                    int hash = href.indexOf('#');
                    String filePart = hash >= 0 ? href.substring(0, hash) : href;
                    String frag = hash >= 0 ? href.substring(hash + 1) : "";
                    String targetPath = filePart.isEmpty() ? chapterPath : resolveRelativeZipPath(chapterDir, filePart);
                    Integer targetIdx = findSpineIndex(meta, targetPath);
                    if (targetIdx != null) {
                        replacement = prefix + quote + "#" + quote +
                            " data-epub-chapter=\"" + targetIdx + "\"" +
                            (frag.isEmpty() ? "" : " data-epub-frag=\"" + escapeAttr(frag) + "\"");
                    }
                }
                lm.appendReplacement(linkSb, Matcher.quoteReplacement(replacement));
            }
            lm.appendTail(linkSb);
            bodyHtml = linkSb.toString();

            JSObject out = new JSObject();
            out.put("ok", true);
            out.put("chapterIndex", safeIdx);
            out.put("chapterCount", total);
            out.put("title", chapterTitle);
            out.put("href", chapterPath);
            out.put("html", bodyHtml);
            return out;
        }
    }

    public JSObject searchInEpub(String rawPath, String query, int maxResults) throws Exception {
        File file = LibraryCatalogDb.resolveReadableFile(rawPath);
        if (file == null || !file.exists() || !file.isFile()) {
            throw new IllegalArgumentException("Arquivo EPUB não encontrado: " + rawPath);
        }
        String cleanQ = normalizeForSearch(query);
        int limit = Math.max(5, Math.min(80, maxResults <= 0 ? 40 : maxResults));
        JSArray hits = new JSArray();
        if (cleanQ.length() < 2) {
            JSObject out = new JSObject();
            out.put("ok", true);
            out.put("hits", hits);
            return out;
        }

        EpubBookMeta meta = loadEpubMeta(file);
        try (ZipFile zf = new ZipFile(file)) {
            for (int i = 0; i < meta.spinePaths.size() && hits.length() < limit; i++) {
                ZipEntry ze = findZipEntryFlexible(zf, meta.spinePaths.get(i));
                if (ze == null) continue;
                String html = readZipEntryText(zf, ze);
                String plain = HTML_TAG_PATTERN.matcher(html).replaceAll(" ").replaceAll("\\s+", " ").trim();
                String normPlain = normalizeForSearch(plain);
                int pos = normPlain.indexOf(cleanQ);
                if (pos >= 0) {
                    int start = Math.max(0, pos - 65);
                    int end = Math.min(plain.length(), pos + cleanQ.length() + 95);
                    String snippet = (start > 0 ? "…" : "") + plain.substring(start, Math.min(end, plain.length())).trim() + (end < plain.length() ? "…" : "");
                    String label = findTocLabelForChapter(meta, i);
                    if (label.isEmpty()) label = "Capítulo " + (i + 1);

                    JSObject item = new JSObject();
                    item.put("chapterIndex", i);
                    item.put("chapterTitle", label);
                    item.put("snippet", snippet);
                    hits.put(item);
                }
            }
        }

        JSObject out = new JSObject();
        out.put("ok", true);
        out.put("query", query);
        out.put("hits", hits);
        return out;
    }

    private EpubBookMeta loadEpubMeta(File file) throws Exception {
        String abs = file.getAbsolutePath();
        synchronized (epubLock) {
            EpubBookMeta cached = epubCache.get(abs);
            if (cached != null) return cached;
        }

        EpubBookMeta meta = new EpubBookMeta();
        meta.canonicalPath = abs;

        try (ZipFile zf = new ZipFile(file)) {
            String opfPath = findOpfPath(zf);
            if (opfPath.isEmpty()) {
                throw new IllegalStateException("Arquivo .opf não encontrado dentro do EPUB.");
            }
            String opfDir = getParentDir(opfPath);

            Map<String, ManifestItem> manifestById = new HashMap<>();
            List<String> spineIdRefs = new ArrayList<>();
            String coverMetaId = "";
            String ncxId = "";
            String navFullPath = "";

            ZipEntry opfEntry = findZipEntryFlexible(zf, opfPath);
            if (opfEntry == null) {
                throw new IllegalStateException("Entrada OPF inacessível: " + opfPath);
            }

            try (InputStream is = zf.getInputStream(opfEntry)) {
                XmlPullParser p = Xml.newPullParser();
                p.setFeature(XmlPullParser.FEATURE_PROCESS_NAMESPACES, false);
                p.setInput(is, "UTF-8");

                int ev = p.getEventType();
                while (ev != XmlPullParser.END_DOCUMENT) {
                    if (ev == XmlPullParser.START_TAG) {
                        String tag = localTagName(p.getName());
                        if ("title".equals(tag) && meta.title.isEmpty()) {
                            try { meta.title = p.nextText().trim(); } catch (Exception ignored) {}
                        } else if ("creator".equals(tag) && meta.author.isEmpty()) {
                            try { meta.author = p.nextText().trim(); } catch (Exception ignored) {}
                        } else if ("publisher".equals(tag) && meta.publisher.isEmpty()) {
                            try { meta.publisher = p.nextText().trim(); } catch (Exception ignored) {}
                        } else if ("date".equals(tag) && meta.pubDate.isEmpty()) {
                            try { meta.pubDate = p.nextText().trim(); } catch (Exception ignored) {}
                        } else if ("language".equals(tag) && meta.language.isEmpty()) {
                            try { meta.language = p.nextText().trim(); } catch (Exception ignored) {}
                        } else if ("subject".equals(tag)) {
                            try {
                                String subj = p.nextText().trim();
                                if (!subj.isEmpty()) {
                                    meta.subject = meta.subject.isEmpty() ? subj : (meta.subject + "; " + subj);
                                }
                            } catch (Exception ignored) {}
                        } else if ("description".equals(tag) && meta.description.isEmpty()) {
                            try {
                                String rawDesc = p.nextText().trim();
                                meta.description = HTML_TAG_PATTERN.matcher(rawDesc).replaceAll(" ").replaceAll("\\s+", " ").trim();
                            } catch (Exception ignored) {}
                        } else if ("meta".equals(tag)) {
                            String mName = p.getAttributeValue(null, "name");
                            String mContent = p.getAttributeValue(null, "content");
                            if ("cover".equalsIgnoreCase(mName) && mContent != null) {
                                coverMetaId = mContent.trim();
                            }
                        } else if ("item".equals(tag)) {
                            String id = p.getAttributeValue(null, "id");
                            String href = p.getAttributeValue(null, "href");
                            String mediaType = p.getAttributeValue(null, "media-type");
                            String props = p.getAttributeValue(null, "properties");
                            if (id != null && href != null) {
                                ManifestItem mi = new ManifestItem();
                                mi.id = id;
                                mi.fullPath = resolveRelativeZipPath(opfDir, href);
                                mi.mediaType = mediaType != null ? mediaType : "";
                                mi.properties = props != null ? props : "";
                                manifestById.put(id, mi);

                                if (mi.properties.contains("cover-image") && meta.coverEntryPath.isEmpty()) {
                                    meta.coverEntryPath = mi.fullPath;
                                }
                                if (mi.properties.contains("nav") && navFullPath.isEmpty()) {
                                    navFullPath = mi.fullPath;
                                }
                                if ("application/x-dtbncx+xml".equalsIgnoreCase(mi.mediaType) && ncxId.isEmpty()) {
                                    ncxId = id;
                                }
                            }
                        } else if ("spine".equals(tag)) {
                            String tocAttr = p.getAttributeValue(null, "toc");
                            if (tocAttr != null && !tocAttr.trim().isEmpty()) ncxId = tocAttr.trim();
                        } else if ("itemref".equals(tag)) {
                            String idref = p.getAttributeValue(null, "idref");
                            if (idref != null && !idref.trim().isEmpty()) {
                                spineIdRefs.add(idref.trim());
                            }
                        }
                    }
                    ev = p.next();
                }
            }

            if (meta.coverEntryPath.isEmpty() && !coverMetaId.isEmpty()) {
                ManifestItem covItem = manifestById.get(coverMetaId);
                if (covItem != null) meta.coverEntryPath = covItem.fullPath;
            }

            for (String idref : spineIdRefs) {
                ManifestItem mi = manifestById.get(idref);
                if (mi != null && mi.fullPath != null && !mi.fullPath.isEmpty()) {
                    int idx = meta.spinePaths.size();
                    meta.spinePaths.add(mi.fullPath);
                    meta.pathToSpineIndex.put(mi.fullPath.toLowerCase(Locale.ROOT), idx);
                }
            }

            if (!ncxId.isEmpty() && manifestById.containsKey(ncxId)) {
                parseNcxToc(zf, manifestById.get(ncxId).fullPath, meta);
            }
            if (meta.toc.isEmpty() && !navFullPath.isEmpty()) {
                parseNavToc(zf, navFullPath, meta);
            }
            if (meta.toc.isEmpty()) {
                for (int i = 0; i < meta.spinePaths.size(); i++) {
                    TocEntry te = new TocEntry();
                    te.label = "Capítulo " + (i + 1);
                    te.href = meta.spinePaths.get(i);
                    te.fragment = "";
                    te.chapterIndex = i;
                    te.level = 0;
                    meta.toc.add(te);
                }
            }
        }

        synchronized (epubLock) {
            epubCache.put(abs, meta);
        }
        return meta;
    }

    private String findOpfPath(ZipFile zf) {
        ZipEntry container = findZipEntryFlexible(zf, "META-INF/container.xml");
        if (container != null) {
            try (InputStream is = zf.getInputStream(container)) {
                XmlPullParser p = Xml.newPullParser();
                p.setFeature(XmlPullParser.FEATURE_PROCESS_NAMESPACES, false);
                p.setInput(is, "UTF-8");
                int ev = p.getEventType();
                while (ev != XmlPullParser.END_DOCUMENT) {
                    if (ev == XmlPullParser.START_TAG && "rootfile".equals(localTagName(p.getName()))) {
                        String fp = p.getAttributeValue(null, "full-path");
                        if (fp != null && !fp.trim().isEmpty()) return fp.trim();
                    }
                    ev = p.next();
                }
            } catch (Exception ignored) {
            }
        }
        java.util.Enumeration<? extends ZipEntry> en = zf.entries();
        while (en.hasMoreElements()) {
            ZipEntry ze = en.nextElement();
            if (!ze.isDirectory() && ze.getName().toLowerCase(Locale.ROOT).endsWith(".opf")) {
                return ze.getName();
            }
        }
        return "";
    }

    private void parseNcxToc(ZipFile zf, String ncxPath, EpubBookMeta meta) {
        ZipEntry entry = findZipEntryFlexible(zf, ncxPath);
        if (entry == null) return;
        String ncxDir = getParentDir(ncxPath);
        try (InputStream is = zf.getInputStream(entry)) {
            XmlPullParser p = Xml.newPullParser();
            p.setFeature(XmlPullParser.FEATURE_PROCESS_NAMESPACES, false);
            p.setInput(is, "UTF-8");

            int depth = -1;
            String curLabel = "";
            boolean inNavLabel = false;
            int ev = p.getEventType();

            while (ev != XmlPullParser.END_DOCUMENT) {
                if (ev == XmlPullParser.START_TAG) {
                    String tag = localTagName(p.getName());
                    if ("navpoint".equals(tag)) {
                        depth++;
                        curLabel = "";
                    } else if ("navlabel".equals(tag)) {
                        inNavLabel = true;
                    } else if ("text".equals(tag) && inNavLabel) {
                        try { curLabel = p.nextText().trim(); } catch (Exception ignored) {}
                    } else if ("content".equals(tag)) {
                        String src = p.getAttributeValue(null, "src");
                        if (src != null && !src.trim().isEmpty()) {
                            addTocItem(meta, curLabel, ncxDir, src.trim(), Math.max(0, depth));
                        }
                    }
                } else if (ev == XmlPullParser.END_TAG) {
                    String tag = localTagName(p.getName());
                    if ("navlabel".equals(tag)) inNavLabel = false;
                    else if ("navpoint".equals(tag)) depth = Math.max(-1, depth - 1);
                }
                ev = p.next();
            }
        } catch (Exception ignored) {
        }
    }

    private void parseNavToc(ZipFile zf, String navPath, EpubBookMeta meta) {
        ZipEntry entry = findZipEntryFlexible(zf, navPath);
        if (entry == null) return;
        String navDir = getParentDir(navPath);
        try {
            String html = readZipEntryText(zf, entry);
            Matcher m = Pattern.compile("(?is)<a\\b[^>]*href\\s*=\\s*[\"']([^\"']+)[\"'][^>]*>(.*?)</a>").matcher(html);
            while (m.find() && meta.toc.size() < 400) {
                String href = m.group(1);
                String label = HTML_TAG_PATTERN.matcher(m.group(2)).replaceAll(" ").replaceAll("\\s+", " ").trim();
                if (!label.isEmpty() && href != null && !href.startsWith("http")) {
                    addTocItem(meta, label, navDir, href.trim(), 0);
                }
            }
        } catch (Exception ignored) {
        }
    }

    private void addTocItem(EpubBookMeta meta, String label, String baseDir, String rawHref, int level) {
        int hash = rawHref.indexOf('#');
        String filePart = hash >= 0 ? rawHref.substring(0, hash) : rawHref;
        String frag = hash >= 0 ? rawHref.substring(hash + 1) : "";
        String resolved = resolveRelativeZipPath(baseDir, filePart);
        Integer spineIdx = findSpineIndex(meta, resolved);
        if (spineIdx == null) return;

        TocEntry te = new TocEntry();
        te.label = (label == null || label.isEmpty()) ? ("Seção " + (meta.toc.size() + 1)) : label;
        te.href = resolved;
        te.fragment = frag;
        te.chapterIndex = spineIdx;
        te.level = Math.min(3, level);
        meta.toc.add(te);
    }

    private static Integer findSpineIndex(EpubBookMeta meta, String targetPath) {
        if (targetPath == null) return null;
        String low = targetPath.toLowerCase(Locale.ROOT);
        if (meta.pathToSpineIndex.containsKey(low)) return meta.pathToSpineIndex.get(low);
        try {
            String decoded = URLDecoder.decode(low, "UTF-8");
            if (meta.pathToSpineIndex.containsKey(decoded)) return meta.pathToSpineIndex.get(decoded);
        } catch (Exception ignored) {}
        return null;
    }

    private static String findTocLabelForChapter(EpubBookMeta meta, int chapterIdx) {
        for (TocEntry t : meta.toc) {
            if (t.chapterIndex == chapterIdx && t.label != null && !t.label.isEmpty()) {
                return t.label;
            }
        }
        return "";
    }

    private static String localTagName(String raw) {
        if (raw == null) return "";
        int colon = raw.indexOf(':');
        String s = colon >= 0 ? raw.substring(colon + 1) : raw;
        return s.toLowerCase(Locale.ROOT);
    }

    private static String getParentDir(String path) {
        if (path == null) return "";
        int idx = path.lastIndexOf('/');
        return idx > 0 ? path.substring(0, idx) : "";
    }

    private static String resolveRelativeZipPath(String baseDir, String relHref) {
        String clean = relHref == null ? "" : relHref.trim();
        int q = clean.indexOf('?');
        if (q >= 0) clean = clean.substring(0, q);
        try {
            clean = URLDecoder.decode(clean, "UTF-8");
        } catch (Exception ignored) {}

        String combined = (baseDir == null || baseDir.isEmpty() || clean.startsWith("/"))
            ? clean.replaceFirst("^/+", "")
            : (baseDir + "/" + clean);

        String[] segs = combined.split("/");
        List<String> stack = new ArrayList<>();
        for (String seg : segs) {
            if (seg.isEmpty() || ".".equals(seg)) continue;
            if ("..".equals(seg)) {
                if (!stack.isEmpty()) stack.remove(stack.size() - 1);
            } else {
                stack.add(seg);
            }
        }
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < stack.size(); i++) {
            if (i > 0) sb.append('/');
            sb.append(stack.get(i));
        }
        return sb.toString();
    }

    private static ZipEntry findZipEntryFlexible(ZipFile zf, String path) {
        if (zf == null || path == null || path.isEmpty()) return null;
        ZipEntry ze = zf.getEntry(path);
        if (ze != null) return ze;
        String low = path.toLowerCase(Locale.ROOT);
        java.util.Enumeration<? extends ZipEntry> en = zf.entries();
        while (en.hasMoreElements()) {
            ZipEntry cand = en.nextElement();
            if (cand.getName().toLowerCase(Locale.ROOT).equals(low)) return cand;
        }
        return null;
    }

    private static byte[] readZipBytes(ZipFile zf, ZipEntry entry, int maxBytes) {
        if (entry == null || entry.getSize() > maxBytes) return null;
        try (InputStream is = zf.getInputStream(entry);
             ByteArrayOutputStream baos = new ByteArrayOutputStream()) {
            byte[] buf = new byte[8192];
            int total = 0;
            int n;
            while ((n = is.read(buf)) > 0) {
                total += n;
                if (total > maxBytes) return null;
                baos.write(buf, 0, n);
            }
            return baos.toByteArray();
        } catch (Exception e) {
            return null;
        }
    }

    private static String readZipEntryText(ZipFile zf, ZipEntry entry) throws Exception {
        byte[] bytes = readZipBytes(zf, entry, 6_000_000);
        return bytes != null ? new String(bytes, StandardCharsets.UTF_8) : "";
    }

    private static String guessImageMime(String path) {
        String low = path == null ? "" : path.toLowerCase(Locale.ROOT);
        if (low.endsWith(".png")) return "image/png";
        if (low.endsWith(".gif")) return "image/gif";
        if (low.endsWith(".webp")) return "image/webp";
        if (low.endsWith(".svg")) return "image/svg+xml";
        return "image/jpeg";
    }

    private static String escapeAttr(String s) {
        return s.replace("&", "&amp;").replace("\"", "&quot;").replace("<", "&lt;").replace(">", "&gt;");
    }

    private static String normalizeForSearch(String s) {
        if (s == null) return "";
        return Normalizer.normalize(s, Normalizer.Form.NFD)
            .replaceAll("\\p{InCombiningDiacriticalMarks}+", "")
            .toLowerCase(Locale.ROOT)
            .trim();
    }
}

// FIM EpubPdfEngine.java

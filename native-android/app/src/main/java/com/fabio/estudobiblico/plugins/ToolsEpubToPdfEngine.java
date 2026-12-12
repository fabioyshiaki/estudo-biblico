package com.fabio.estudobiblico.plugins;

import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.RectF;
import android.graphics.Typeface;
import android.graphics.pdf.PdfDocument;
import android.util.Base64;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.tom_roush.pdfbox.android.PDFBoxResourceLoader;
import com.tom_roush.pdfbox.io.MemoryUsageSetting;
import com.tom_roush.pdfbox.pdmodel.PDDocument;
import com.tom_roush.pdfbox.pdmodel.PDDocumentInformation;
import com.tom_roush.pdfbox.pdmodel.PDPage;
import com.tom_roush.pdfbox.pdmodel.interactive.documentnavigation.destination.PDPageFitWidthDestination;
import com.tom_roush.pdfbox.pdmodel.interactive.documentnavigation.outline.PDDocumentOutline;
import com.tom_roush.pdfbox.pdmodel.interactive.documentnavigation.outline.PDOutlineItem;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.zip.ZipEntry;
import java.util.zip.ZipFile;

/**
 * Motor Editorial Nativo EPUB -> PDF v2 (Padrão Calibre / PDF de Fábrica — 100% Local).
 * - Parser DOM real via Jsoup (EpubDomParser) preservando negrito, itálico, sobrescrito,
 *   subscrito, sublinhado, tachado, código, citações, listas ordenadas/não ordenadas,
 *   tabelas reais, legendas, notas de rodapé, imagens proporcionais e alinhamentos.
 * - Tipografia editorial em 2 passagens com hifenização em português (PortugueseHyphenator),
 *   justificação equilibrada sem rios brancos, controle de viúvas/órfãs (widows/orphans >= 2),
 *   keep-with-next em títulos e perfis prontos de editora.
 * - Injeção nativa de Metadados PDF (/Title, /Author) e Bookmarks clicáveis (PDF Outline)
 *   via PdfBox-Android, funcionando 100% em segundo plano e com tela desligada.
 */
public final class ToolsEpubToPdfEngine {

    private static final int MAX_IMAGE_BYTES = 10 * 1024 * 1024;
    private static volatile boolean pdfBoxInitialized = false;

    private ToolsEpubToPdfEngine() {}

    // =========================================================================
    // MODELOS PÚBLICOS (PRESERVA 100% COMPATIBILIDADE COM MYWORD & TRADUTOR)
    // =========================================================================

    enum BlockType {
        H1, H2, H3, PARAGRAPH, BLOCKQUOTE, LIST_ITEM, HR, IMAGE,
        TABLE, CODE_BLOCK, CAPTION, FOOTNOTE
    }

    static final class ContentBlock {
        final BlockType type;
        final String text;
        final String imageZipPath;
        final List<EpubDomParser.TextRun> runs;
        final EpubDomParser.TextAlign align;
        String listMarker = "•";
        int listDepth = 1;
        List<List<String>> tableRows = null;
        boolean tableHasHeader = false;
        boolean noIndent = false;
        boolean forceIndent = false;
        float leftMarginPt = 0f;

        ContentBlock(BlockType type, String text, String imageZipPath) {
            this(type, text, imageZipPath, null, EpubDomParser.TextAlign.INHERIT);
        }

        ContentBlock(
            BlockType type,
            String text,
            String imageZipPath,
            List<EpubDomParser.TextRun> runs,
            EpubDomParser.TextAlign align
        ) {
            this.type = type;
            this.text = text != null ? text : "";
            this.imageZipPath = imageZipPath != null ? imageZipPath : "";
            this.runs = runs;
            this.align = align != null ? align : EpubDomParser.TextAlign.INHERIT;
        }
    }

    static final class ParsedChapter {
        String title = "";
        String zipPath = "";
        final List<ContentBlock> blocks = new ArrayList<>();
        int wordCount = 0;
        int startPage = 0;
        boolean hadHeadingTagInHtml = false;
        boolean includeInToc = false;
        boolean renderChapterBanner = false;
    }

    static final class ParsedBook {
        String title = "";
        String author = "";
        String publisher = "";
        String language = "";
        String coverZipPath = "";
        final List<ParsedChapter> chapters = new ArrayList<>();
        int totalWords = 0;
    }

    // =========================================================================
    // CONFIGURAÇÃO COM PERFIS EDITORIAIS PRONTOS (PADRÃO CALIBRE)
    // =========================================================================

    static final class BookConfig {
        String preset = "publisher";     // publisher | tablet_y700 | comfort_cream | large_print | academic_a4
        String pageSize = "16x23";       // 16x23 | a5 | a4 | 14x21 | 12x18
        String paperStyle = "white";     // white | cream
        float fontSizePt = 10.8f;
        float lineHeightMult = 1.44f;
        float marginScale = 1.0f;
        boolean mirroredMargins = false;
        boolean includeCover = true;
        boolean includeTitlePage = true;
        boolean includeToc = true;
        boolean includeImages = true;
        boolean runningHeader = true;
        boolean pageNumbers = true;
        boolean justifyText = true;
        boolean hyphenate = true;
        String overrideTitle = "";
        String overrideAuthor = "";
        String overridePublisher = "";

        int pageWidthPt() {
            String k = pageSize == null ? "16x23" : pageSize.toLowerCase(Locale.ROOT).trim();
            if ("a4".equals(k)) return 595;    // 21.0 cm
            if ("16x23".equals(k)) return 454; // 16.0 cm
            if ("a5".equals(k)) return 420;    // 14.8 cm
            if ("12x18".equals(k)) return 340; // 12.0 cm
            return 397;                        // 14.0 cm
        }

        int pageHeightPt() {
            String k = pageSize == null ? "16x23" : pageSize.toLowerCase(Locale.ROOT).trim();
            if ("a4".equals(k)) return 842;    // 29.7 cm
            if ("16x23".equals(k)) return 652; // 23.0 cm
            if ("a5".equals(k)) return 595;    // 21.0 cm
            if ("12x18".equals(k)) return 510; // 18.0 cm
            return 595;                        // 21.0 cm
        }

        void applyPreset(String presetId) {
            String p = presetId == null ? "publisher" : presetId.toLowerCase(Locale.ROOT).trim();
            this.preset = p;
            if ("tablet_y700".equals(p)) {
                this.pageSize = "a5";
                this.paperStyle = "white";
                this.fontSizePt = 11.2f;
                this.lineHeightMult = 1.46f;
                this.marginScale = 0.78f;
                this.mirroredMargins = false;
            } else if ("comfort_cream".equals(p)) {
                this.pageSize = "16x23";
                this.paperStyle = "cream";
                this.fontSizePt = 11.5f;
                this.lineHeightMult = 1.50f;
                this.marginScale = 0.95f;
                this.mirroredMargins = false;
            } else if ("large_print".equals(p)) {
                this.pageSize = "16x23";
                this.paperStyle = "white";
                this.fontSizePt = 13.0f;
                this.lineHeightMult = 1.52f;
                this.marginScale = 0.85f;
                this.mirroredMargins = false;
            } else if ("academic_a4".equals(p)) {
                this.pageSize = "a4";
                this.paperStyle = "white";
                this.fontSizePt = 11.0f;
                this.lineHeightMult = 1.48f;
                this.marginScale = 1.0f;
                this.mirroredMargins = false;
            } else {
                // publisher (padrão editorial de fábrica)
                this.preset = "publisher";
                this.pageSize = "16x23";
                this.paperStyle = "white";
                this.fontSizePt = 10.8f;
                this.lineHeightMult = 1.44f;
                this.marginScale = 1.0f;
                this.mirroredMargins = false;
            }
        }

        static BookConfig fromOptions(JSObject opts) {
            BookConfig cfg = new BookConfig();
            if (opts == null) {
                cfg.applyPreset("publisher");
                return cfg;
            }
            String preset = opts.optString("preset", "").trim();
            if (!preset.isEmpty()) {
                cfg.applyPreset(preset);
            } else {
                cfg.applyPreset("publisher");
                // Compatibilidade retroativa se algum caller enviar opções manuais
                if (opts.has("pageSize")) cfg.pageSize = opts.optString("pageSize", cfg.pageSize).trim();
                if (opts.has("paperStyle")) {
                    String ps = opts.optString("paperStyle", "white").trim();
                    cfg.paperStyle = "cream".equalsIgnoreCase(ps) ? "cream" : "white";
                }
                if (opts.has("fontSizePt")) {
                    cfg.fontSizePt = (float) Math.max(9.0d, Math.min(15.0d, opts.optDouble("fontSizePt", cfg.fontSizePt)));
                }
                if (opts.has("lineHeightMult")) {
                    cfg.lineHeightMult = (float) Math.max(1.25d, Math.min(1.75d, opts.optDouble("lineHeightMult", cfg.lineHeightMult)));
                }
            }
            cfg.includeCover = opts.optBoolean("includeCover", cfg.includeCover);
            cfg.includeTitlePage = opts.optBoolean("includeTitlePage", cfg.includeTitlePage);
            cfg.includeToc = opts.optBoolean("includeToc", cfg.includeToc);
            cfg.includeImages = opts.optBoolean("includeImages", cfg.includeImages);
            cfg.runningHeader = opts.optBoolean("runningHeader", cfg.runningHeader);
            cfg.pageNumbers = opts.optBoolean("pageNumbers", cfg.pageNumbers);
            cfg.justifyText = opts.optBoolean("justifyText", cfg.justifyText);
            cfg.hyphenate = opts.optBoolean("hyphenate", cfg.hyphenate);
            cfg.overrideTitle = opts.optString("title", "").trim();
            cfg.overrideAuthor = opts.optString("author", "").trim();
            cfg.overridePublisher = opts.optString("publisher", "").trim();
            return cfg;
        }
    }

    // =========================================================================
    // 1. INSPEÇÃO RÁPIDA DE EPUB (METADADOS, CAPA E LISTA DE CAPÍTULOS)
    // =========================================================================

    public static JSObject inspectEpub(String epubPath) throws Exception {
        File epubFile = new File(epubPath == null ? "" : epubPath.trim());
        if (!epubFile.exists() || !epubFile.isFile()) {
            throw new IllegalArgumentException("Arquivo EPUB não encontrado: " + epubPath);
        }

        try (ZipFile zip = new ZipFile(epubFile)) {
            ParsedBook book = parseEpubStructure(zip, epubFile.getName(), true);

            JSArray chaptersArr = new JSArray();
            for (int i = 0; i < book.chapters.size(); i++) {
                ParsedChapter ch = book.chapters.get(i);
                JSObject cObj = new JSObject();
                cObj.put("index", i + 1);
                cObj.put("title", (ch.title != null && !ch.title.isEmpty()) ? ch.title : ("Seção " + (i + 1)));
                cObj.put("wordCount", ch.wordCount);
                cObj.put("blockCount", ch.blocks.size());
                chaptersArr.put(cObj);
            }

            String coverDataUrl = "";
            if (!book.coverZipPath.isEmpty()) {
                Bitmap cov = decodeZipBitmap(zip, book.coverZipPath, 340);
                if (cov != null) {
                    try {
                        coverDataUrl = bitmapToJpegDataUrl(cov, 88);
                    } finally {
                        cov.recycle();
                    }
                }
            }

            int estPages = Math.max(2, (book.totalWords / 290) + book.chapters.size() + 3);

            JSObject ret = new JSObject();
            ret.put("ok", true);
            ret.put("path", epubFile.getAbsolutePath());
            ret.put("fileName", epubFile.getName());
            ret.put("sizeBytes", epubFile.length());
            ret.put("title", book.title);
            ret.put("author", book.author);
            ret.put("publisher", book.publisher);
            ret.put("language", book.language);
            ret.put("hasCover", !book.coverZipPath.isEmpty());
            ret.put("coverDataUrl", coverDataUrl);
            ret.put("chapterCount", book.chapters.size());
            ret.put("totalWords", book.totalWords);
            ret.put("estimatedPages", estPages);
            ret.put("chapters", chaptersArr);
            return ret;
        }
    }

    static ParsedBook parseEpubStructure(ZipFile zip, String fallbackFileName, boolean includeImages) throws Exception {
        return EpubDomParser.parse(zip, fallbackFileName, includeImages);
    }

    // =========================================================================
    // 2. CONVERSÃO PRINCIPAL: EPUB -> PDF EDITORIAL DE FÁBRICA
    // =========================================================================

    public static JSObject convertEpubToPdf(
        Context ctx,
        String epubPath,
        String outputPath,
        JSObject options
    ) throws Exception {
        long t0 = System.currentTimeMillis();

        File epubFile = new File(epubPath == null ? "" : epubPath.trim());
        if (!epubFile.exists() || !epubFile.isFile()) {
            throw new IllegalArgumentException("Arquivo EPUB não encontrado: " + epubPath);
        }

        BookConfig cfg = BookConfig.fromOptions(options);

        try (ZipFile zip = new ZipFile(epubFile)) {
            ParsedBook book = parseEpubStructure(zip, epubFile.getName(), cfg.includeImages);
            if (book.chapters.isEmpty()) {
                throw new IllegalStateException("Nenhum texto legível encontrado dentro deste arquivo EPUB.");
            }

            if (!cfg.overrideTitle.isEmpty()) book.title = cfg.overrideTitle;
            if (!cfg.overrideAuthor.isEmpty()) book.author = cfg.overrideAuthor;
            if (!cfg.overridePublisher.isEmpty()) book.publisher = cfg.overridePublisher;

            File outFile = resolveOutputPdfFile(outputPath, book.title, epubFile);
            File parentDir = outFile.getParentFile();
            if (parentDir != null && !parentDir.exists() && !parentDir.mkdirs()) {
                throw new IllegalStateException("Não foi possível criar a pasta de saída: " + parentDir.getAbsolutePath());
            }

            // Pré-calcula proporção (altura/largura) das imagens internas uma única vez
            Map<String, Float> imageAspectCache = new HashMap<>();
            if (cfg.includeImages) {
                for (ParsedChapter ch : book.chapters) {
                    for (ContentBlock blk : ch.blocks) {
                        if (blk.type == BlockType.IMAGE && !blk.imageZipPath.isEmpty()
                            && !imageAspectCache.containsKey(blk.imageZipPath)) {
                            imageAspectCache.put(blk.imageZipPath, readZipImageAspectRatio(zip, blk.imageZipPath));
                        }
                    }
                }
            }

            // Passagem 1 (dryRun = true): calcula exatamente páginas do Sumário e página real de cada capítulo
            EditorialBookTypesetter dryTypesetter = new EditorialBookTypesetter(ctx, book, cfg, zip, imageAspectCache, true);
            int tocPagesNeeded = dryTypesetter.measureTocPageCount();
            dryTypesetter.typesetFullBook(tocPagesNeeded);

            // Passagem 2 (dryRun = false): gera o PDF vetorial definitivo com Sumário sincronizado
            EditorialBookTypesetter realTypesetter = new EditorialBookTypesetter(ctx, book, cfg, zip, imageAspectCache, false);
            int totalPages;
            int tocStartPage;
            boolean hasCoverPage;
            File rawTmpFile = new File(parentDir, outFile.getName() + ".raw.tmp");
            File finalTmpFile = new File(parentDir, outFile.getName() + ".converting.tmp");

            try {
                totalPages = realTypesetter.typesetFullBook(tocPagesNeeded);
                tocStartPage = realTypesetter.tocStartPage;
                hasCoverPage = realTypesetter.renderedCoverPage;
                try (FileOutputStream fos = new FileOutputStream(rawTmpFile)) {
                    realTypesetter.writeTo(fos);
                    fos.flush();
                }
            } finally {
                realTypesetter.release();
            }

            // Etapa 3: Injeta Metadados PDF (/Title, /Author) e Bookmarks clicáveis (PDF Outline) via PdfBox-Android
            File fileToCommit = rawTmpFile;
            if (injectPdfMetadataAndBookmarks(ctx, rawTmpFile, finalTmpFile, book, hasCoverPage, tocStartPage)) {
                rawTmpFile.delete();
                fileToCommit = finalTmpFile;
            } else {
                if (finalTmpFile.exists()) finalTmpFile.delete();
            }

            if (outFile.exists()) {
                outFile.delete();
            }
            if (!fileToCommit.renameTo(outFile)) {
                fileToCommit.delete();
                throw new IllegalStateException("Falha ao finalizar o arquivo PDF em: " + outFile.getAbsolutePath());
            }

            long elapsedMs = System.currentTimeMillis() - t0;

            JSObject ret = new JSObject();
            ret.put("ok", true);
            ret.put("sourcePath", epubFile.getAbsolutePath());
            ret.put("outputPath", outFile.getAbsolutePath());
            ret.put("fileName", outFile.getName());
            ret.put("title", book.title);
            ret.put("author", book.author);
            ret.put("preset", cfg.preset);
            ret.put("chapterCount", book.chapters.size());
            ret.put("pageCount", totalPages);
            ret.put("sizeBytes", outFile.length());
            ret.put("elapsedMs", elapsedMs);
            return ret;
        }
    }

    /**
     * Pós-processamento nativo com PdfBox-Android: grava Título/Autor oficiais e o índice lateral
     * clicável (Bookmarks / PDF Outline) exatamente como PDFs de fábrica / Calibre.
     */
    private static boolean injectPdfMetadataAndBookmarks(
        Context ctx,
        File sourcePdf,
        File destPdf,
        ParsedBook book,
        boolean hasCoverPage,
        int tocStartPage
    ) {
        if (ctx == null || sourcePdf == null || !sourcePdf.exists()) return false;
        try {
            if (!pdfBoxInitialized) {
                PDFBoxResourceLoader.init(ctx.getApplicationContext());
                pdfBoxInitialized = true;
            }
            try (PDDocument doc = PDDocument.load(sourcePdf, MemoryUsageSetting.setupTempFileOnly())) {
                int pageCount = doc.getNumberOfPages();
                if (pageCount <= 0) return false;

                PDDocumentInformation info = doc.getDocumentInformation();
                if (info == null) info = new PDDocumentInformation();
                if (book.title != null && !book.title.isEmpty()) info.setTitle(book.title);
                if (book.author != null && !book.author.isEmpty()) info.setAuthor(book.author);
                info.setCreator("Bíblia de Estudo Digital — Conversor Editorial");
                info.setProducer("Motor Editorial PDF v2");
                doc.setDocumentInformation(info);

                boolean isEnglish = isEnglishBook(book);
                PDDocumentOutline outline = new PDDocumentOutline();
                if (hasCoverPage && pageCount >= 1) {
                    addOutlineEntry(doc, outline, isEnglish ? "Cover" : "Capa", 1);
                }
                if (tocStartPage >= 1 && tocStartPage <= pageCount) {
                    addOutlineEntry(doc, outline, isEnglish ? "Contents" : "Sumário", tocStartPage);
                }
                for (ParsedChapter ch : book.chapters) {
                    if (ch.includeInToc && ch.startPage >= 1 && ch.startPage <= pageCount
                        && ch.title != null && !ch.title.isEmpty()) {
                        addOutlineEntry(doc, outline, ch.title, ch.startPage);
                    }
                }
                if (outline.getFirstChild() != null) {
                    doc.getDocumentCatalog().setDocumentOutline(outline);
                }

                doc.save(destPdf);
                return destPdf.exists() && destPdf.length() > 128;
            }
        } catch (Throwable ignored) {
            return false;
        }
    }

    private static boolean isEnglishBook(ParsedBook book) {
        if (book == null) return false;
        String lang = book.language == null ? "" : book.language.trim().toLowerCase(Locale.ROOT);
        if (lang.startsWith("en")) return true;
        if (lang.startsWith("pt")) return false;
        return detectPortugueseVsEnglish(book) < 0;
    }

    private static boolean isPortugueseBook(ParsedBook book) {
        if (book == null) return false;
        String lang = book.language == null ? "" : book.language.trim().toLowerCase(Locale.ROOT);
        if (lang.startsWith("pt") || lang.startsWith("por")) return true;
        if (!lang.isEmpty()) return false;
        return detectPortugueseVsEnglish(book) > 0;
    }

    /**
     * Retorna > 0 se o texto for claramente português, < 0 se inglês, 0 se indeterminado.
     */
    private static int detectPortugueseVsEnglish(ParsedBook book) {
        if (book == null || book.chapters.isEmpty()) return 0;
        StringBuilder sample = new StringBuilder();
        for (ParsedChapter ch : book.chapters) {
            for (ContentBlock blk : ch.blocks) {
                if (blk.text != null && !blk.text.isEmpty()) {
                    sample.append(' ').append(blk.text);
                    if (sample.length() >= 3500) break;
                }
            }
            if (sample.length() >= 3500) break;
        }
        String low = " " + sample.toString().toLowerCase(Locale.ROOT) + " ";
        int ptHits = countOccurrences(low, " que ") + countOccurrences(low, " para ")
            + countOccurrences(low, " não ") + countOccurrences(low, " uma ")
            + countOccurrences(low, " com ") + countOccurrences(low, " dos ")
            + countOccurrences(low, " das ") + countOccurrences(low, " pela ");
        int enHits = countOccurrences(low, " the ") + countOccurrences(low, " and ")
            + countOccurrences(low, " that ") + countOccurrences(low, " with ")
            + countOccurrences(low, " this ") + countOccurrences(low, " from ")
            + countOccurrences(low, " have ") + countOccurrences(low, " which ");
        return ptHits - enHits;
    }

    private static int countOccurrences(String haystack, String needle) {
        int count = 0;
        int idx = 0;
        while ((idx = haystack.indexOf(needle, idx)) >= 0) {
            count++;
            idx += needle.length();
        }
        return count;
    }

    private static void addOutlineEntry(PDDocument doc, PDDocumentOutline outline, String title, int pageOneBased) {
        int idx = Math.max(0, Math.min(doc.getNumberOfPages() - 1, pageOneBased - 1));
        PDPage targetPage = doc.getPage(idx);
        PDPageFitWidthDestination dest = new PDPageFitWidthDestination();
        dest.setPage(targetPage);
        PDOutlineItem item = new PDOutlineItem();
        item.setTitle(title);
        item.setDestination(dest);
        outline.addLast(item);
    }

    private static File resolveOutputPdfFile(String rawOutputPath, String bookTitle, File epubFile) {
        String cleanOut = rawOutputPath == null ? "" : rawOutputPath.trim();
        if (!cleanOut.isEmpty()) {
            File cand = new File(cleanOut);
            if (cand.isDirectory()) {
                String name = sanitizePdfFileName(bookTitle, epubFile.getName());
                return ensureUniqueFile(cand, name);
            }
            if (!cand.getName().toLowerCase(Locale.ROOT).endsWith(".pdf")) {
                cand = new File(cand.getParentFile(), cand.getName() + ".pdf");
            }
            return cand;
        }

        File exportsDir = new File(AppWorkspaceStorage.getRootDir(), "Exportacoes");
        if (!exportsDir.exists()) exportsDir.mkdirs();
        String baseName = sanitizePdfFileName(bookTitle, epubFile.getName());
        return ensureUniqueFile(exportsDir, baseName);
    }

    private static String sanitizePdfFileName(String title, String fallbackEpubName) {
        String raw = (title != null && !title.trim().isEmpty())
            ? title.trim()
            : stripExtension(fallbackEpubName);
        String safe = raw
            .replaceAll("[\\\\/:*?\"<>|\\r\\n]+", " ")
            .replaceAll("\\s+", " ")
            .trim();
        if (safe.isEmpty()) safe = "Livro_Convertido";
        if (safe.length() > 95) safe = safe.substring(0, 95).trim();
        return safe + ".pdf";
    }

    private static File ensureUniqueFile(File dir, String fileName) {
        File cand = new File(dir, fileName);
        if (!cand.exists()) return cand;
        int dot = fileName.lastIndexOf('.');
        String base = dot > 0 ? fileName.substring(0, dot) : fileName;
        String ext = dot > 0 ? fileName.substring(dot) : ".pdf";
        for (int i = 1; i < 999; i++) {
            File next = new File(dir, base + " (" + i + ")" + ext);
            if (!next.exists()) return next;
        }
        return new File(dir, base + "_" + System.currentTimeMillis() + ext);
    }

    static Bitmap decodeZipBitmap(ZipFile zip, String zipPath, int maxWidth) {
        if (zip == null || zipPath == null || zipPath.isEmpty()) return null;
        ZipEntry ze = EpubDomParser.findZipEntryCaseInsensitive(zip, zipPath);
        if (ze == null) return null;
        try (InputStream is = zip.getInputStream(ze);
             ByteArrayOutputStream baos = new ByteArrayOutputStream()) {
            byte[] buf = new byte[8192];
            int total = 0;
            int n;
            while ((n = is.read(buf)) > 0) {
                total += n;
                if (total > MAX_IMAGE_BYTES) return null;
                baos.write(buf, 0, n);
            }
            byte[] bytes = baos.toByteArray();
            BitmapFactory.Options opts = new BitmapFactory.Options();
            opts.inJustDecodeBounds = true;
            BitmapFactory.decodeByteArray(bytes, 0, bytes.length, opts);
            if (opts.outWidth <= 0 || opts.outHeight <= 0) return null;

            int sample = 1;
            while ((opts.outWidth / sample) > maxWidth * 2) sample *= 2;
            opts.inSampleSize = sample;
            opts.inJustDecodeBounds = false;
            Bitmap bmp = BitmapFactory.decodeByteArray(bytes, 0, bytes.length, opts);
            if (bmp == null) return null;
            if (bmp.getWidth() > maxWidth) {
                int newH = Math.max(1, Math.round(bmp.getHeight() * ((float) maxWidth / (float) bmp.getWidth())));
                Bitmap scaled = Bitmap.createScaledBitmap(bmp, maxWidth, newH, true);
                if (scaled != bmp) bmp.recycle();
                return scaled;
            }
            return bmp;
        } catch (Exception e) {
            return null;
        }
    }

    private static float readZipImageAspectRatio(ZipFile zip, String zipPath) {
        ZipEntry ze = EpubDomParser.findZipEntryCaseInsensitive(zip, zipPath);
        if (ze == null) return 0f;
        try (InputStream is = zip.getInputStream(ze);
             ByteArrayOutputStream baos = new ByteArrayOutputStream()) {
            byte[] buf = new byte[8192];
            int total = 0;
            int n;
            while ((n = is.read(buf)) > 0) {
                total += n;
                if (total > MAX_IMAGE_BYTES) return 0f;
                baos.write(buf, 0, n);
            }
            byte[] bytes = baos.toByteArray();
            BitmapFactory.Options opts = new BitmapFactory.Options();
            opts.inJustDecodeBounds = true;
            BitmapFactory.decodeByteArray(bytes, 0, bytes.length, opts);
            if (opts.outWidth <= 0 || opts.outHeight <= 0) return 0f;
            return (float) opts.outHeight / (float) opts.outWidth;
        } catch (Exception e) {
            return 0f;
        }
    }

    private static String bitmapToJpegDataUrl(Bitmap bmp, int quality) {
        try {
            ByteArrayOutputStream baos = new ByteArrayOutputStream();
            if (!bmp.compress(Bitmap.CompressFormat.JPEG, quality, baos)) return "";
            return "data:image/jpeg;base64," + Base64.encodeToString(baos.toByteArray(), Base64.NO_WRAP);
        } catch (Exception e) {
            return "";
        }
    }

    private static String stripExtension(String name) {
        if (name == null) return "Livro";
        int dot = name.lastIndexOf('.');
        return dot > 0 ? name.substring(0, dot) : name;
    }

    // =========================================================================
    // 3. DIAGRAMADOR EDITORIAL RICH-TEXT (PADRÃO CALIBRE / 2 PASSAGENS)
    // =========================================================================

    private static final class StyledFragment {
        final String text;
        final EpubDomParser.InlineStyle style;
        final float width;

        StyledFragment(String text, EpubDomParser.InlineStyle style, float width) {
            this.text = text;
            this.style = style;
            this.width = width;
        }
    }

    private static final class StyledWord {
        final List<StyledFragment> fragments = new ArrayList<>();
        float width = 0f;
        boolean isLineBreak = false;

        void add(StyledFragment f) {
            fragments.add(f);
            width += f.width;
        }

        String plainText() {
            StringBuilder sb = new StringBuilder();
            for (StyledFragment f : fragments) sb.append(f.text);
            return sb.toString();
        }
    }

    private static final class StyledLine {
        final List<StyledWord> words = new ArrayList<>();
        float wordsWidth = 0f;
        float indentX = 0f;
        boolean hardEnd = false;
    }

    private static final class EditorialBookTypesetter {
        private final ParsedBook book;
        private final BookConfig cfg;
        private final ZipFile zip;
        private final Map<String, Float> imageAspectCache;
        private final boolean dryRun;

        private final int pageW;
        private final int pageH;
        private final float innerMargin;
        private final float outerMargin;
        private final float topMargin;
        private final float bottomMargin;
        private final float contentWidth;
        private final float contentTop;
        private final float contentBottom;
        private final float lineLeading;
        private final float firstLineIndent;

        private final int inkColor;
        private final int mutedInk;
        private final int ruleColor;
        private final int tintBgColor;

        private static volatile Typeface cachedSerifNormal = null;
        private static volatile Typeface cachedSerifBold = null;
        private static volatile Typeface cachedSerifItalic = null;
        private static volatile Typeface cachedSerifBoldItalic = null;
        private static volatile Typeface cachedMonoNormal = null;

        private final Typeface tfNormal;
        private final Typeface tfBold;
        private final Typeface tfItalic;
        private final Typeface tfBoldItalic;
        private final Typeface tfMono;
        private final boolean allowPortugueseHyphenation;
        private final boolean isEnglish;

        private final Paint workPaint;
        private final Paint h1Paint;
        private final Paint h2Paint;
        private final Paint h3Paint;
        private final Paint headerPaint;
        private final Paint pageNumPaint;
        private final Paint rulePaint;
        private final Paint quoteBarPaint;
        private final Paint tableHeaderBgPaint;
        private final Paint tableBorderPaint;
        private final Paint codeBgPaint;
        private final Paint tocTitlePaint;
        private final Paint tocEntryPaint;
        private final Paint tocDotPaint;
        private final Paint titlePageTitlePaint;
        private final Paint titlePageAuthorPaint;
        private final Paint titlePagePubPaint;

        private PdfDocument pdf;
        private PdfDocument.Page currentPage;
        private Canvas currentCanvas;

        private int pageNumber = 0;
        private float cursorY = 0f;
        private boolean isPageEmpty = true;
        private String activeRunningChapter = "";

        int tocStartPage = 0;
        boolean renderedCoverPage = false;

        private static Typeface loadBundledTypeface(Context ctx, String assetPath, String systemFallbackPath, Typeface defaultTf) {
            if (ctx != null) {
                try {
                    Typeface tf = Typeface.createFromAsset(ctx.getAssets(), assetPath);
                    if (tf != null) return tf;
                } catch (Throwable ignored) {
                }
            }
            if (systemFallbackPath != null && !systemFallbackPath.isEmpty()) {
                try {
                    File f = new File(systemFallbackPath);
                    if (f.exists() && f.isFile()) {
                        Typeface tf = Typeface.createFromFile(f);
                        if (tf != null) return tf;
                    }
                } catch (Throwable ignored) {
                }
            }
            return defaultTf;
        }

        EditorialBookTypesetter(
            Context ctx,
            ParsedBook book,
            BookConfig cfg,
            ZipFile zip,
            Map<String, Float> imageAspectCache,
            boolean dryRun
        ) {
            this.book = book;
            this.cfg = cfg;
            this.zip = zip;
            this.imageAspectCache = imageAspectCache;
            this.dryRun = dryRun;
            this.isEnglish = isEnglishBook(book);
            this.allowPortugueseHyphenation = cfg.hyphenate && isPortugueseBook(book);

            this.pageW = cfg.pageWidthPt();
            this.pageH = cfg.pageHeightPt();

            float scaleW = pageW / 454f;
            float scaleH = pageH / 652f;
            float baseSide = 48f * scaleW * cfg.marginScale;
            this.innerMargin = Math.round(cfg.mirroredMargins ? baseSide * 1.15f : baseSide);
            this.outerMargin = Math.round(cfg.mirroredMargins ? baseSide * 0.85f : baseSide);
            this.topMargin = Math.round(52f * scaleH * cfg.marginScale);
            this.bottomMargin = Math.round(48f * scaleH * cfg.marginScale);
            this.contentWidth = pageW - innerMargin - outerMargin;
            this.contentTop = topMargin;
            this.contentBottom = pageH - bottomMargin;
            this.lineLeading = cfg.fontSizePt * cfg.lineHeightMult;
            this.firstLineIndent = cfg.fontSizePt * 1.55f;

            boolean isCream = "cream".equalsIgnoreCase(cfg.paperStyle);
            this.inkColor = isCream ? Color.rgb(34, 31, 27) : Color.rgb(22, 24, 28);
            this.mutedInk = isCream ? Color.rgb(108, 99, 86) : Color.rgb(102, 108, 118);
            this.ruleColor = isCream ? Color.argb(90, 110, 96, 76) : Color.argb(72, 60, 68, 80);
            this.tintBgColor = isCream ? Color.rgb(241, 235, 220) : Color.rgb(244, 246, 249);

            // Carrega família Liberation Serif embutida no APK (garante serifa editorial real e aspas/apóstrofos
            // corretos em qualquer ROM Android, inclusive ROMs chinesas onde Typeface.SERIF cai para CJK full-width)
            if (cachedSerifNormal == null) {
                cachedSerifNormal = loadBundledTypeface(ctx, "fonts/LiberationSerif-Regular.ttf", "/system/fonts/NotoSerif-Regular.ttf", Typeface.create(Typeface.SERIF, Typeface.NORMAL));
                cachedSerifBold = loadBundledTypeface(ctx, "fonts/LiberationSerif-Bold.ttf", "/system/fonts/NotoSerif-Bold.ttf", Typeface.create(Typeface.SERIF, Typeface.BOLD));
                cachedSerifItalic = loadBundledTypeface(ctx, "fonts/LiberationSerif-Italic.ttf", "/system/fonts/NotoSerif-Italic.ttf", Typeface.create(Typeface.SERIF, Typeface.ITALIC));
                cachedSerifBoldItalic = loadBundledTypeface(ctx, "fonts/LiberationSerif-BoldItalic.ttf", "/system/fonts/NotoSerif-BoldItalic.ttf", Typeface.create(Typeface.SERIF, Typeface.BOLD_ITALIC));
                cachedMonoNormal = loadBundledTypeface(ctx, "fonts/LiberationMono-Regular.ttf", "/system/fonts/DroidSansMono.ttf", Typeface.create(Typeface.MONOSPACE, Typeface.NORMAL));
            }
            this.tfNormal = cachedSerifNormal;
            this.tfBold = cachedSerifBold;
            this.tfItalic = cachedSerifItalic;
            this.tfBoldItalic = cachedSerifBoldItalic;
            this.tfMono = cachedMonoNormal;

            this.workPaint = makePaint(tfNormal, cfg.fontSizePt, inkColor);
            this.h1Paint = makePaint(tfBold, cfg.fontSizePt * 1.56f, inkColor);
            this.h2Paint = makePaint(tfBold, cfg.fontSizePt * 1.22f, inkColor);
            this.h3Paint = makePaint(tfBoldItalic, cfg.fontSizePt * 1.08f, inkColor);
            this.headerPaint = makePaint(tfItalic, Math.max(7.6f, cfg.fontSizePt * 0.74f), mutedInk);
            this.pageNumPaint = makePaint(tfNormal, Math.max(8.2f, cfg.fontSizePt * 0.80f), mutedInk);
            this.tocTitlePaint = makePaint(tfBold, cfg.fontSizePt * 1.46f, inkColor);
            this.tocEntryPaint = makePaint(tfNormal, Math.max(9.0f, cfg.fontSizePt * 0.92f), inkColor);
            this.tocDotPaint = makePaint(tfNormal, Math.max(8.0f, cfg.fontSizePt * 0.82f), mutedInk);
            this.titlePageTitlePaint = makePaint(tfBold, cfg.fontSizePt * 2.00f, inkColor);
            this.titlePageAuthorPaint = makePaint(tfItalic, cfg.fontSizePt * 1.18f, mutedInk);
            this.titlePagePubPaint = makePaint(tfNormal, Math.max(8.5f, cfg.fontSizePt * 0.88f), mutedInk);

            this.rulePaint = new Paint(Paint.ANTI_ALIAS_FLAG);
            this.rulePaint.setColor(ruleColor);
            this.rulePaint.setStrokeWidth(0.6f);

            this.quoteBarPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
            this.quoteBarPaint.setColor(isCream ? Color.rgb(168, 152, 128) : Color.rgb(160, 170, 184));
            this.quoteBarPaint.setStrokeWidth(1.8f);

            this.tableHeaderBgPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
            this.tableHeaderBgPaint.setColor(tintBgColor);
            this.tableHeaderBgPaint.setStyle(Paint.Style.FILL);

            this.tableBorderPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
            this.tableBorderPaint.setColor(ruleColor);
            this.tableBorderPaint.setStyle(Paint.Style.STROKE);
            this.tableBorderPaint.setStrokeWidth(0.55f);

            this.codeBgPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
            this.codeBgPaint.setColor(tintBgColor);
            this.codeBgPaint.setStyle(Paint.Style.FILL);

            if (!dryRun) {
                this.pdf = new PdfDocument();
            }
        }

        private static Paint makePaint(Typeface tf, float sizePt, int color) {
            Paint p = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.SUBPIXEL_TEXT_FLAG);
            p.setTypeface(tf);
            p.setTextSize(sizePt);
            p.setColor(color);
            return p;
        }

        private void configurePaintForStyle(Paint p, EpubDomParser.InlineStyle st, float baseSize, int baseColor) {
            boolean bold = st != null && st.bold;
            boolean italic = st != null && st.italic;
            boolean code = st != null && st.code;
            boolean sup = st != null && st.sup;
            boolean sub = st != null && st.sub;
            boolean small = st != null && st.small;

            if (code) {
                p.setTypeface(tfMono);
            } else if (bold && italic) {
                p.setTypeface(tfBoldItalic);
            } else if (bold) {
                p.setTypeface(tfBold);
            } else if (italic) {
                p.setTypeface(tfItalic);
            } else {
                p.setTypeface(tfNormal);
            }

            float sz = baseSize;
            if (sup || sub) sz = Math.max(6.2f, baseSize * 0.68f);
            else if (code) sz = Math.max(7.4f, baseSize * 0.88f);
            else if (small) sz = Math.max(7.2f, baseSize * 0.86f);

            p.setTextSize(sz);
            p.setColor(baseColor);
            p.setUnderlineText(st != null && st.underline);
            p.setStrikeThruText(st != null && st.strike);
        }

        private float currentLeftMargin() {
            if (!cfg.mirroredMargins) return innerMargin;
            return (pageNumber % 2 == 1) ? innerMargin : outerMargin;
        }

        private float currentRightEdge() {
            return currentLeftMargin() + contentWidth;
        }

        private void startNewPage(boolean showRunningHeader, boolean showPageNumber, boolean isFrontClean) {
            finishCurrentPage();
            pageNumber++;
            cursorY = contentTop;
            isPageEmpty = true;

            if (dryRun) return;

            PdfDocument.PageInfo info = new PdfDocument.PageInfo.Builder(pageW, pageH, pageNumber).create();
            currentPage = pdf.startPage(info);
            currentCanvas = currentPage.getCanvas();

            int bg = "cream".equalsIgnoreCase(cfg.paperStyle)
                ? Color.rgb(250, 246, 236)
                : Color.rgb(255, 255, 255);
            currentCanvas.drawColor(bg);

            if (!isFrontClean) {
                if (showRunningHeader && cfg.runningHeader) {
                    drawRunningHeader();
                }
                if (showPageNumber && cfg.pageNumbers) {
                    drawFooterPageNumber();
                }
            }
        }

        private void finishCurrentPage() {
            if (!dryRun && currentPage != null) {
                pdf.finishPage(currentPage);
                currentPage = null;
                currentCanvas = null;
            }
        }

        private void drawRunningHeader() {
            if (currentCanvas == null) return;
            String rawText = (pageNumber % 2 == 0) ? book.title : activeRunningChapter;
            if (rawText == null || rawText.trim().isEmpty()) {
                rawText = book.title;
            }
            if (rawText == null || rawText.trim().isEmpty()) return;

            String clipped = ellipsizeToWidth(rawText.trim(), headerPaint, contentWidth * 0.88f);
            float yBase = topMargin - 18f;
            float leftX = currentLeftMargin();
            float rightX = currentRightEdge();
            float w = headerPaint.measureText(clipped);
            float drawX = (pageNumber % 2 == 0) ? leftX : Math.max(leftX, rightX - w);

            currentCanvas.drawText(clipped, drawX, yBase, headerPaint);
            currentCanvas.drawLine(leftX, yBase + 5.5f, rightX, yBase + 5.5f, rulePaint);
        }

        private void drawFooterPageNumber() {
            if (currentCanvas == null) return;
            String numStr = String.valueOf(pageNumber);
            float w = pageNumPaint.measureText(numStr);
            float x = currentLeftMargin() + (contentWidth - w) / 2f;
            float y = pageH - (bottomMargin * 0.44f);
            currentCanvas.drawText(numStr, x, y, pageNumPaint);
        }

        private List<ParsedChapter> getTocChapters() {
            List<ParsedChapter> list = new ArrayList<>();
            for (ParsedChapter ch : book.chapters) {
                if (ch.includeInToc && ch.title != null && !ch.title.trim().isEmpty()) {
                    list.add(ch);
                }
            }
            return list;
        }

        int measureTocPageCount() {
            List<ParsedChapter> tocList = getTocChapters();
            if (!cfg.includeToc || tocList.size() <= 1) return 0;
            float y = contentTop + 56f;
            float rowStep = tocEntryPaint.getTextSize() * 1.66f;
            int pages = 1;
            for (int i = 0; i < tocList.size(); i++) {
                if (y + rowStep > contentBottom) {
                    pages++;
                    y = contentTop + 8f;
                }
                y += rowStep;
            }
            return pages;
        }

        int typesetFullBook(int tocPagesReserved) {
            if (cfg.includeCover && !book.coverZipPath.isEmpty()) {
                renderCoverPage();
            }
            if (cfg.includeTitlePage) {
                renderTitlePage();
            }
            if (cfg.includeToc && tocPagesReserved > 0 && getTocChapters().size() > 1) {
                renderTocPages(tocPagesReserved);
            }
            for (int i = 0; i < book.chapters.size(); i++) {
                renderChapter(book.chapters.get(i));
            }
            finishCurrentPage();
            return pageNumber;
        }

        private void renderCoverPage() {
            renderedCoverPage = true;
            startNewPage(false, false, true);
            if (dryRun || currentCanvas == null) return;

            Bitmap cov = decodeZipBitmap(zip, book.coverZipPath, 1400);
            if (cov == null) return;
            try {
                float availW = pageW;
                float availH = pageH;
                float scale = Math.min(availW / cov.getWidth(), availH / cov.getHeight());
                float dstW = cov.getWidth() * scale;
                float dstH = cov.getHeight() * scale;
                float left = (pageW - dstW) / 2f;
                float top = (pageH - dstH) / 2f;
                Paint imgPaint = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.FILTER_BITMAP_FLAG);
                currentCanvas.drawBitmap(cov, null, new RectF(left, top, left + dstW, top + dstH), imgPaint);
            } finally {
                cov.recycle();
            }
        }

        private void renderTitlePage() {
            startNewPage(false, false, true);
            if (dryRun || currentCanvas == null) return;

            float leftX = currentLeftMargin();
            float centerX = leftX + contentWidth / 2f;
            float y = pageH * 0.29f;

            currentCanvas.drawLine(centerX - 40f, y - 24f, centerX + 40f, y - 24f, rulePaint);

            List<String> titleLines = wrapSimple(book.title, titlePageTitlePaint, contentWidth * 0.92f);
            float titleStep = titlePageTitlePaint.getTextSize() * 1.28f;
            for (String ln : titleLines) {
                float w = titlePageTitlePaint.measureText(ln);
                currentCanvas.drawText(ln, centerX - w / 2f, y, titlePageTitlePaint);
                y += titleStep;
            }

            y += 12f;
            currentCanvas.drawLine(centerX - 26f, y, centerX + 26f, y, rulePaint);
            y += 28f;

            if (!book.author.isEmpty()) {
                List<String> authLines = wrapSimple(book.author, titlePageAuthorPaint, contentWidth * 0.86f);
                float authStep = titlePageAuthorPaint.getTextSize() * 1.35f;
                for (String ln : authLines) {
                    float w = titlePageAuthorPaint.measureText(ln);
                    currentCanvas.drawText(ln, centerX - w / 2f, y, titlePageAuthorPaint);
                    y += authStep;
                }
            }

            if (!book.publisher.isEmpty()) {
                String clippedPub = ellipsizeToWidth(book.publisher, titlePagePubPaint, contentWidth * 0.85f);
                float pw = titlePagePubPaint.measureText(clippedPub);
                currentCanvas.drawText(clippedPub, centerX - pw / 2f, pageH - bottomMargin - 10f, titlePagePubPaint);
            }
        }

        private void renderTocPages(int reservedPages) {
            List<ParsedChapter> tocList = getTocChapters();
            activeRunningChapter = isEnglish ? "Contents" : "Sumário";
            startNewPage(false, true, false);
            tocStartPage = pageNumber;
            int tocPagesUsed = 1;

            float leftX = currentLeftMargin();
            float centerX = leftX + contentWidth / 2f;
            cursorY = contentTop + 26f;

            if (!dryRun && currentCanvas != null) {
                String heading = isEnglish ? "CONTENTS" : "SUMÁRIO";
                float hw = tocTitlePaint.measureText(heading);
                currentCanvas.drawText(heading, centerX - hw / 2f, cursorY, tocTitlePaint);
                currentCanvas.drawLine(centerX - 34f, cursorY + 10f, centerX + 34f, cursorY + 10f, rulePaint);
            }
            cursorY += 30f;

            float rowStep = tocEntryPaint.getTextSize() * 1.66f;
            float dotGridStep = 5.5f;

            for (int i = 0; i < tocList.size(); i++) {
                ParsedChapter ch = tocList.get(i);
                if (cursorY + rowStep > contentBottom) {
                    startNewPage(true, true, false);
                    tocPagesUsed++;
                    cursorY = contentTop + 8f;
                }

                if (!dryRun && currentCanvas != null) {
                    float lx = currentLeftMargin();
                    float rx = currentRightEdge();
                    String numStr = ch.startPage > 0 ? String.valueOf(ch.startPage) : "";
                    float numW = tocEntryPaint.measureText(numStr);
                    float maxTitleW = contentWidth - numW - 34f;
                    String titleStr = ellipsizeToWidth(ch.title, tocEntryPaint, maxTitleW);
                    float titleW = tocEntryPaint.measureText(titleStr);

                    currentCanvas.drawText(titleStr, lx, cursorY, tocEntryPaint);
                    currentCanvas.drawText(numStr, rx - numW, cursorY, tocEntryPaint);

                    // Pontos alinhados em grade vertical fixa (padrão editorial de fábrica)
                    float dotsStart = lx + titleW + 8f;
                    float dotsEnd = rx - numW - 8f;
                    float firstDotX = (float) (Math.ceil(dotsStart / dotGridStep) * dotGridStep);
                    for (float dx = firstDotX; dx <= dotsEnd; dx += dotGridStep) {
                        currentCanvas.drawText(".", dx, cursorY, tocDotPaint);
                    }
                }
                cursorY += rowStep;
            }

            while (tocPagesUsed < reservedPages) {
                startNewPage(false, false, true);
                tocPagesUsed++;
            }
        }

        private void renderChapter(ParsedChapter chapter) {
            activeRunningChapter = (chapter.title != null && !chapter.title.isEmpty())
                ? chapter.title
                : book.title;
            startNewPage(false, true, false);
            if (dryRun) {
                chapter.startPage = pageNumber;
            }

            if (chapter.renderChapterBanner && chapter.title != null && !chapter.title.isEmpty()) {
                float chapterTopDrop = Math.round(pageH * 0.085f);
                cursorY = contentTop + chapterTopDrop;

                List<String> titleLines = wrapSimple(chapter.title, h1Paint, contentWidth * 0.92f);
                float h1Step = h1Paint.getTextSize() * 1.28f;
                for (String ln : titleLines) {
                    if (!dryRun && currentCanvas != null) {
                        float w = h1Paint.measureText(ln);
                        float cx = currentLeftMargin() + (contentWidth - w) / 2f;
                        currentCanvas.drawText(ln, cx, cursorY, h1Paint);
                    }
                    cursorY += h1Step;
                }

                if (!dryRun && currentCanvas != null) {
                    float cx = currentLeftMargin() + contentWidth / 2f;
                    currentCanvas.drawLine(cx - 26f, cursorY + 4f, cx + 26f, cursorY + 4f, rulePaint);
                }
                cursorY += Math.round(lineLeading * 1.35f);
                isPageEmpty = false;
            } else {
                // Seção pré-textual / sem título de capítulo: começa limpa no topo útil da página
                cursorY = contentTop + Math.round(lineLeading * 0.55f);
                isPageEmpty = true;
            }

            boolean prevWasProseParagraph = false;

            for (int bIdx = 0; bIdx < chapter.blocks.size(); bIdx++) {
                ContentBlock blk = chapter.blocks.get(bIdx);

                if (blk.type == BlockType.H1 || blk.type == BlockType.H2) {
                    renderSubheading(blk.text, h2Paint, lineLeading * 1.12f, lineLeading * 0.50f, blk.align);
                    prevWasProseParagraph = false;
                } else if (blk.type == BlockType.H3) {
                    renderSubheading(blk.text, h3Paint, lineLeading * 0.88f, lineLeading * 0.38f, blk.align);
                    prevWasProseParagraph = false;
                } else if (blk.type == BlockType.HR) {
                    renderOrnamentalBreak();
                    prevWasProseParagraph = false;
                } else if (blk.type == BlockType.IMAGE) {
                    renderInlineImage(blk.imageZipPath, blk.text);
                    prevWasProseParagraph = false;
                } else if (blk.type == BlockType.TABLE) {
                    renderTable(blk);
                    prevWasProseParagraph = false;
                } else if (blk.type == BlockType.CODE_BLOCK) {
                    renderCodeBlock(blk.text);
                    prevWasProseParagraph = false;
                } else if (blk.type == BlockType.CAPTION) {
                    renderRichParagraph(
                        blk,
                        Math.max(8.2f, cfg.fontSizePt * 0.86f),
                        mutedInk,
                        Math.max(8.2f, cfg.fontSizePt * 0.86f) * 1.35f,
                        12f, 12f,
                        0f,
                        EpubDomParser.TextAlign.CENTER,
                        lineLeading * 0.15f,
                        lineLeading * 0.55f,
                        false
                    );
                    prevWasProseParagraph = false;
                } else if (blk.type == BlockType.FOOTNOTE) {
                    renderRichParagraph(
                        blk,
                        Math.max(8.0f, cfg.fontSizePt * 0.84f),
                        mutedInk,
                        Math.max(8.0f, cfg.fontSizePt * 0.84f) * 1.36f,
                        6f, 0f,
                        0f,
                        EpubDomParser.TextAlign.LEFT,
                        lineLeading * 0.25f,
                        lineLeading * 0.25f,
                        false
                    );
                    prevWasProseParagraph = false;
                } else if (blk.type == BlockType.BLOCKQUOTE) {
                    renderBlockquote(blk);
                    prevWasProseParagraph = false;
                } else if (blk.type == BlockType.LIST_ITEM) {
                    renderListItem(blk);
                    prevWasProseParagraph = false;
                } else {
                    float leftInset = blk.leftMarginPt > 0f
                        ? Math.min(contentWidth * 0.42f, blk.leftMarginPt)
                        : 0f;
                    boolean isShortStandalone = blk.text.length() < 75 && !blk.text.contains("\n")
                        && !blk.text.endsWith(".") && !blk.text.endsWith("!”")
                        && !blk.text.endsWith("?”") && !blk.text.endsWith(".”")
                        && !blk.text.endsWith("\"") && !blk.text.endsWith("!");
                    boolean isProseBlock = !isShortStandalone
                        && blk.align != EpubDomParser.TextAlign.CENTER
                        && blk.align != EpubDomParser.TextAlign.RIGHT
                        && leftInset <= 0.5f;

                    boolean applyIndent = !blk.noIndent
                        && leftInset <= 0.5f
                        && blk.align != EpubDomParser.TextAlign.CENTER
                        && blk.align != EpubDomParser.TextAlign.RIGHT
                        && (blk.forceIndent || (prevWasProseParagraph && isProseBlock));

                    EpubDomParser.TextAlign resolvedAlign = blk.align != EpubDomParser.TextAlign.INHERIT
                        ? blk.align
                        : ((cfg.justifyText && isProseBlock)
                            ? EpubDomParser.TextAlign.JUSTIFY
                            : EpubDomParser.TextAlign.LEFT);

                    renderRichParagraph(
                        blk,
                        cfg.fontSizePt,
                        inkColor,
                        lineLeading,
                        leftInset, 0f,
                        applyIndent ? firstLineIndent : 0f,
                        resolvedAlign,
                        0f,
                        isShortStandalone ? (lineLeading * 0.14f) : (lineLeading * 0.24f),
                        false
                    );
                    prevWasProseParagraph = isProseBlock;
                }
            }
        }

        private void ensureSpace(float neededHeight) {
            if (cursorY + neededHeight > contentBottom) {
                startNewPage(true, true, false);
            }
        }

        private void renderSubheading(
            String text,
            Paint paint,
            float spaceBefore,
            float spaceAfter,
            EpubDomParser.TextAlign align
        ) {
            List<String> lines = wrapSimple(text, paint, contentWidth);
            if (lines.isEmpty()) return;

            float step = paint.getTextSize() * 1.30f;
            // keepWithNext: garante espaço para o título + pelo menos 2 linhas do parágrafo seguinte
            float totalNeeded = (isPageEmpty ? 0f : spaceBefore) + (lines.size() * step) + spaceAfter + (lineLeading * 2.15f);
            if (!isPageEmpty && cursorY + totalNeeded > contentBottom) {
                startNewPage(true, true, false);
            } else if (!isPageEmpty) {
                cursorY += spaceBefore;
            }

            for (String ln : lines) {
                ensureSpace(step);
                if (!dryRun && currentCanvas != null) {
                    float drawX = currentLeftMargin();
                    if (align == EpubDomParser.TextAlign.CENTER) {
                        float w = paint.measureText(ln);
                        drawX = currentLeftMargin() + Math.max(0f, (contentWidth - w) / 2f);
                    } else if (align == EpubDomParser.TextAlign.RIGHT) {
                        float w = paint.measureText(ln);
                        drawX = Math.max(currentLeftMargin(), currentRightEdge() - w);
                    }
                    currentCanvas.drawText(ln, drawX, cursorY, paint);
                }
                cursorY += step;
                isPageEmpty = false;
            }
            cursorY += spaceAfter;
        }

        private void renderOrnamentalBreak() {
            float needed = lineLeading * 1.8f;
            if (!isPageEmpty && cursorY + needed > contentBottom) {
                startNewPage(true, true, false);
                return;
            }
            cursorY += lineLeading * 0.65f;
            if (!dryRun && currentCanvas != null) {
                String ornament = "*   *   *";
                float w = pageNumPaint.measureText(ornament);
                float cx = currentLeftMargin() + (contentWidth - w) / 2f;
                currentCanvas.drawText(ornament, cx, cursorY, pageNumPaint);
            }
            cursorY += lineLeading * 0.90f;
            isPageEmpty = false;
        }

        private void renderInlineImage(String imageZipPath, String caption) {
            Float aspectObj = imageAspectCache.get(imageZipPath);
            float aspect = aspectObj != null ? aspectObj : 0f;
            if (aspect <= 0f) return;

            float maxW = contentWidth * 0.90f;
            float maxH = (contentBottom - contentTop) * 0.68f;
            float dstW = maxW;
            float dstH = dstW * aspect;
            if (dstH > maxH) {
                dstH = maxH;
                dstW = dstH / aspect;
            }

            float capFontSize = Math.max(8.2f, cfg.fontSizePt * 0.85f);
            float capStep = capFontSize * 1.34f;
            List<String> capLines = (caption != null && !caption.trim().isEmpty())
                ? wrapSimple(caption.trim(), headerPaint, contentWidth * 0.86f)
                : new ArrayList<>();
            float capHeight = capLines.isEmpty() ? 0f : (8f + capLines.size() * capStep);

            float totalNeeded = dstH + capHeight + lineLeading * 0.9f;
            if (!isPageEmpty && cursorY + totalNeeded > contentBottom) {
                startNewPage(true, true, false);
            }

            float imgTop = cursorY + (isPageEmpty ? 2f : 6f);
            if (!dryRun && currentCanvas != null) {
                Bitmap bmp = decodeZipBitmap(zip, imageZipPath, 1400);
                if (bmp != null) {
                    try {
                        float left = currentLeftMargin() + (contentWidth - dstW) / 2f;
                        Paint imgPaint = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.FILTER_BITMAP_FLAG);
                        currentCanvas.drawBitmap(bmp, null, new RectF(left, imgTop, left + dstW, imgTop + dstH), imgPaint);
                    } finally {
                        bmp.recycle();
                    }
                }
            }

            cursorY = imgTop + dstH;
            if (!capLines.isEmpty()) {
                cursorY += 11f;
                for (String ln : capLines) {
                    if (!dryRun && currentCanvas != null) {
                        float w = headerPaint.measureText(ln);
                        float cx = currentLeftMargin() + (contentWidth - w) / 2f;
                        currentCanvas.drawText(ln, cx, cursorY, headerPaint);
                    }
                    cursorY += capStep;
                }
            }
            cursorY += lineLeading * 0.70f;
            isPageEmpty = false;
        }

        private void renderBlockquote(ContentBlock blk) {
            float quoteSize = Math.max(8.8f, cfg.fontSizePt * 0.94f);
            float quoteLeading = quoteSize * Math.max(1.36f, cfg.lineHeightMult - 0.04f);
            EpubDomParser.TextAlign qAlign = blk.align != EpubDomParser.TextAlign.INHERIT
                ? blk.align
                : (cfg.justifyText ? EpubDomParser.TextAlign.JUSTIFY : EpubDomParser.TextAlign.LEFT);

            renderRichParagraph(
                blk,
                quoteSize,
                inkColor,
                quoteLeading,
                18f, 12f,
                0f,
                qAlign,
                lineLeading * 0.35f,
                lineLeading * 0.40f,
                true
            );
        }

        private void renderListItem(ContentBlock blk) {
            float leftPad = 14f + (Math.max(1, blk.listDepth) - 1) * 12f;
            String marker = (blk.listMarker != null && !blk.listMarker.isEmpty()) ? blk.listMarker : "•";
            EpubDomParser.TextAlign lAlign = cfg.justifyText
                ? EpubDomParser.TextAlign.JUSTIFY
                : EpubDomParser.TextAlign.LEFT;

            List<StyledWord> words = tokenizeBlock(blk, cfg.fontSizePt, inkColor);
            if (words.isEmpty()) return;

            float availW = Math.max(60f, contentWidth - leftPad);
            List<StyledLine> lines = layoutWords(words, availW, 0f, cfg.fontSizePt);
            if (lines.isEmpty()) return;

            // Evita item de lista solto no fim da página
            if (!isPageEmpty && cursorY + (Math.min(2, lines.size()) * lineLeading) > contentBottom) {
                startNewPage(true, true, false);
            }

            float markerX = currentLeftMargin() + Math.max(0f, leftPad - 13f);
            if (!dryRun && currentCanvas != null) {
                configurePaintForStyle(workPaint, null, cfg.fontSizePt, inkColor);
                currentCanvas.drawText(marker, markerX, cursorY, workPaint);
            }

            drawLaidOutLines(lines, cfg.fontSizePt, inkColor, lineLeading, leftPad, availW, lAlign, false);
            cursorY += lineLeading * 0.18f;
        }

        private void renderCodeBlock(String codeText) {
            if (codeText == null || codeText.trim().isEmpty()) return;
            float codeSize = Math.max(7.8f, cfg.fontSizePt * 0.84f);
            float step = codeSize * 1.38f;
            Paint cp = makePaint(tfMono, codeSize, inkColor);

            List<String> lines = new ArrayList<>();
            for (String rawLn : codeText.split("\\n")) {
                if (rawLn.isEmpty()) {
                    lines.add("");
                } else {
                    lines.addAll(wrapSimple(rawLn, cp, contentWidth - 16f));
                }
            }
            if (lines.isEmpty()) return;

            if (!isPageEmpty) cursorY += lineLeading * 0.35f;
            if (!isPageEmpty && cursorY + (Math.min(3, lines.size()) * step + 12f) > contentBottom) {
                startNewPage(true, true, false);
            }

            for (int i = 0; i < lines.size(); i++) {
                ensureSpace(step + 4f);
                if (!dryRun && currentCanvas != null) {
                    float lx = currentLeftMargin();
                    currentCanvas.drawRect(lx, cursorY - step + 2f, lx + contentWidth, cursorY + 4f, codeBgPaint);
                    currentCanvas.drawText(lines.get(i), lx + 8f, cursorY, cp);
                }
                cursorY += step;
                isPageEmpty = false;
            }
            cursorY += lineLeading * 0.45f;
        }

        private void renderTable(ContentBlock blk) {
            if (blk.tableRows == null || blk.tableRows.isEmpty()) return;

            int colCount = 0;
            for (List<String> row : blk.tableRows) {
                if (row.size() > colCount) colCount = row.size();
            }
            if (colCount <= 0) return;

            float cellFontSize = Math.max(7.6f, Math.min(cfg.fontSizePt * 0.88f, colCount >= 5 ? 8.2f : 9.4f));
            float cellLeading = cellFontSize * 1.30f;
            float cellPadX = 5f;
            float cellPadY = 4.5f;

            Paint cellNorm = makePaint(tfNormal, cellFontSize, inkColor);
            Paint cellBold = makePaint(tfBold, cellFontSize, inkColor);

            // Calcula larguras proporcionais por coluna com base no comprimento médio
            float[] colWeights = new float[colCount];
            float totalWeight = 0f;
            for (int c = 0; c < colCount; c++) {
                float maxLen = 6f;
                for (List<String> row : blk.tableRows) {
                    if (c < row.size()) {
                        maxLen = Math.max(maxLen, Math.min(48f, row.get(c).length() + 4f));
                    }
                }
                colWeights[c] = maxLen;
                totalWeight += maxLen;
            }
            float[] colWidths = new float[colCount];
            for (int c = 0; c < colCount; c++) {
                colWidths[c] = Math.max(28f, (colWeights[c] / Math.max(1f, totalWeight)) * contentWidth);
            }
            // Normaliza para caber exatamente em contentWidth
            float sumW = 0f;
            for (float w : colWidths) sumW += w;
            if (sumW > 0f) {
                float ratio = contentWidth / sumW;
                for (int c = 0; c < colCount; c++) colWidths[c] *= ratio;
            }

            if (!isPageEmpty) cursorY += lineLeading * 0.45f;

            for (int r = 0; r < blk.tableRows.size(); r++) {
                List<String> row = blk.tableRows.get(r);
                boolean isHeader = (r == 0 && blk.tableHasHeader);
                Paint pUse = isHeader ? cellBold : cellNorm;

                List<List<String>> wrappedCells = new ArrayList<>();
                int maxLines = 1;
                for (int c = 0; c < colCount; c++) {
                    String val = c < row.size() ? row.get(c) : "";
                    List<String> wl = wrapSimple(val, pUse, Math.max(16f, colWidths[c] - cellPadX * 2f));
                    wrappedCells.add(wl);
                    if (wl.size() > maxLines) maxLines = wl.size();
                }

                float rowH = (maxLines * cellLeading) + (cellPadY * 2f);
                if (!isPageEmpty && cursorY + rowH > contentBottom) {
                    startNewPage(true, true, false);
                }

                float rowTop = cursorY - cellLeading * 0.72f;
                if (!dryRun && currentCanvas != null) {
                    float lx = currentLeftMargin();
                    if (isHeader) {
                        currentCanvas.drawRect(lx, rowTop, lx + contentWidth, rowTop + rowH, tableHeaderBgPaint);
                    }
                    float cx = lx;
                    for (int c = 0; c < colCount; c++) {
                        float cw = colWidths[c];
                        currentCanvas.drawRect(cx, rowTop, cx + cw, rowTop + rowH, tableBorderPaint);
                        List<String> wl = wrappedCells.get(c);
                        float ty = rowTop + cellPadY + cellFontSize * 0.88f;
                        for (String ln : wl) {
                            currentCanvas.drawText(ln, cx + cellPadX, ty, pUse);
                            ty += cellLeading;
                        }
                        cx += cw;
                    }
                }
                cursorY = rowTop + rowH + cellLeading * 0.72f;
                isPageEmpty = false;
            }

            cursorY += lineLeading * 0.40f;
        }

        private void renderRichParagraph(
            ContentBlock blk,
            float fontSize,
            int color,
            float leading,
            float leftInset,
            float rightInset,
            float firstIndent,
            EpubDomParser.TextAlign align,
            float spaceBefore,
            float spaceAfter,
            boolean drawQuoteBar
        ) {
            List<StyledWord> words = tokenizeBlock(blk, fontSize, color);
            if (words.isEmpty()) return;

            float availW = Math.max(60f, contentWidth - leftInset - rightInset);
            List<StyledLine> lines = layoutWords(words, availW, firstIndent, fontSize);
            if (lines.isEmpty()) return;

            if (!isPageEmpty && spaceBefore > 0f) {
                cursorY += spaceBefore;
            }

            drawLaidOutLines(lines, fontSize, color, leading, leftInset, availW, align, drawQuoteBar);
            cursorY += spaceAfter;
        }

        /**
         * Desenha linhas já compostas aplicando controle rigoroso de viúvas e órfãs (widows=2, orphans=2).
         */
        private void drawLaidOutLines(
            List<StyledLine> lines,
            float fontSize,
            int color,
            float leading,
            float leftInset,
            float availW,
            EpubDomParser.TextAlign align,
            boolean drawQuoteBar
        ) {
            int total = lines.size();
            if (total == 0) return;

            // Controle de órfãs (início de parágrafo): não começar parágrafo de >=2 linhas com só 1 linha no pé da página
            if (!isPageEmpty && total >= 2 && (cursorY + leading * 2f) > contentBottom) {
                startNewPage(true, true, false);
            }

            configurePaintForStyle(workPaint, null, fontSize, color);
            float baseSpaceW = Math.max(2.2f, workPaint.measureText(" "));

            for (int i = 0; i < total; i++) {
                int remaining = total - i;

                // Controle de viúvas (fim de parágrafo): se restam exatamente 2 linhas e só cabe 1 nesta página,
                // move ambas juntas para a próxima página!
                if (!isPageEmpty && remaining == 2
                    && (cursorY + leading) <= contentBottom
                    && (cursorY + leading * 2f) > contentBottom) {
                    startNewPage(true, true, false);
                } else {
                    ensureSpace(leading);
                }

                StyledLine ln = lines.get(i);
                if (!dryRun && currentCanvas != null) {
                    float baseX = currentLeftMargin() + leftInset;
                    if (drawQuoteBar) {
                        float barX = currentLeftMargin() + Math.max(4f, leftInset - 9f);
                        currentCanvas.drawLine(barX, cursorY - leading * 0.78f, barX, cursorY + leading * 0.24f, quoteBarPaint);
                    }

                    float lineAvail = Math.max(20f, availW - ln.indentX);
                    float drawX = baseX + ln.indentX;
                    int gaps = ln.words.size() - 1;
                    float spaceW = baseSpaceW;

                    boolean canJustify = (align == EpubDomParser.TextAlign.JUSTIFY)
                        && !ln.hardEnd
                        && gaps > 0;

                    if (canJustify) {
                        float extra = lineAvail - ln.wordsWidth;
                        float candSpace = extra / gaps;
                        // Limite editorial anti-rios-brancos (máx 2.25x espaço normal)
                        if (candSpace >= baseSpaceW * 0.75f && candSpace <= baseSpaceW * 2.25f) {
                            spaceW = candSpace;
                        }
                    } else if (align == EpubDomParser.TextAlign.CENTER) {
                        float totalLineW = ln.wordsWidth + (gaps > 0 ? gaps * baseSpaceW : 0f);
                        drawX = baseX + Math.max(0f, (availW - totalLineW) / 2f);
                    } else if (align == EpubDomParser.TextAlign.RIGHT) {
                        float totalLineW = ln.wordsWidth + (gaps > 0 ? gaps * baseSpaceW : 0f);
                        drawX = baseX + Math.max(0f, availW - totalLineW);
                    }

                    float curX = drawX;
                    for (int wIdx = 0; wIdx < ln.words.size(); wIdx++) {
                        StyledWord word = ln.words.get(wIdx);
                        for (StyledFragment frag : word.fragments) {
                            configurePaintForStyle(workPaint, frag.style, fontSize, color);
                            float yOffset = 0f;
                            if (frag.style != null && frag.style.sup) yOffset = -fontSize * 0.34f;
                            else if (frag.style != null && frag.style.sub) yOffset = fontSize * 0.20f;
                            currentCanvas.drawText(frag.text, curX, cursorY + yOffset, workPaint);
                            curX += frag.width;
                        }
                        if (wIdx < gaps) curX += spaceW;
                    }
                }

                cursorY += leading;
                isPageEmpty = false;
            }
        }

        private List<StyledWord> tokenizeBlock(ContentBlock blk, float fontSize, int color) {
            List<StyledWord> words = new ArrayList<>();
            List<EpubDomParser.TextRun> runs = blk.runs;
            if (runs == null || runs.isEmpty()) {
                runs = new ArrayList<>();
                runs.add(new EpubDomParser.TextRun(blk.text, new EpubDomParser.InlineStyle()));
            }

            StyledWord currentWord = null;
            for (EpubDomParser.TextRun run : runs) {
                if (run == null || run.text.isEmpty()) continue;
                if ("\n".equals(run.text)) {
                    if (currentWord != null && !currentWord.fragments.isEmpty()) {
                        words.add(currentWord);
                        currentWord = null;
                    }
                    StyledWord br = new StyledWord();
                    br.isLineBreak = true;
                    words.add(br);
                    continue;
                }

                configurePaintForStyle(workPaint, run.style, fontSize, color);
                String t = run.text;
                int len = t.length();
                int idx = 0;
                while (idx < len) {
                    char c = t.charAt(idx);
                    if (c == '\n') {
                        if (currentWord != null && !currentWord.fragments.isEmpty()) {
                            words.add(currentWord);
                            currentWord = null;
                        }
                        StyledWord br = new StyledWord();
                        br.isLineBreak = true;
                        words.add(br);
                        idx++;
                        continue;
                    }
                    if (c == ' ' || c == '\t') {
                        if (currentWord != null && !currentWord.fragments.isEmpty()) {
                            words.add(currentWord);
                            currentWord = null;
                        }
                        while (idx < len && (t.charAt(idx) == ' ' || t.charAt(idx) == '\t')) idx++;
                        continue;
                    }
                    int start = idx;
                    while (idx < len && t.charAt(idx) != ' ' && t.charAt(idx) != '\t' && t.charAt(idx) != '\n') {
                        idx++;
                    }
                    String piece = t.substring(start, idx).replace('\u00A0', ' ');
                    float w = workPaint.measureText(piece);
                    if (currentWord == null) currentWord = new StyledWord();
                    currentWord.add(new StyledFragment(piece, run.style, w));
                }
            }

            if (currentWord != null && !currentWord.fragments.isEmpty()) {
                words.add(currentWord);
            }
            return words;
        }

        private List<StyledLine> layoutWords(
            List<StyledWord> words,
            float availW,
            float firstLineIndent,
            float fontSize
        ) {
            List<StyledLine> out = new ArrayList<>();
            configurePaintForStyle(workPaint, null, fontSize, inkColor);
            float spaceW = Math.max(2.2f, workPaint.measureText(" "));

            StyledLine cur = new StyledLine();
            cur.indentX = firstLineIndent;
            float curMaxW = Math.max(30f, availW - cur.indentX);
            float curUsedW = 0f;

            int idx = 0;
            while (idx < words.size()) {
                StyledWord w = words.get(idx);
                if (w.isLineBreak) {
                    cur.hardEnd = true;
                    if (!cur.words.isEmpty()) out.add(cur);
                    cur = new StyledLine();
                    cur.indentX = 0f;
                    curMaxW = availW;
                    curUsedW = 0f;
                    idx++;
                    continue;
                }

                float needed = cur.words.isEmpty() ? w.width : (curUsedW + spaceW + w.width);
                if (needed <= curMaxW) {
                    cur.words.add(w);
                    cur.wordsWidth += w.width;
                    curUsedW = needed;
                    idx++;
                    continue;
                }

                // Aplica hifenização em português APENAS quando o livro for em português
                if (allowPortugueseHyphenation && w.fragments.size() == 1 && !cur.words.isEmpty()) {
                    float remainingW = curMaxW - curUsedW - spaceW;
                    StyledWord[] split = tryHyphenateWord(w, remainingW, fontSize);
                    if (split != null) {
                        cur.words.add(split[0]);
                        cur.wordsWidth += split[0].width;
                        cur.hardEnd = false;
                        out.add(cur);

                        cur = new StyledLine();
                        cur.indentX = 0f;
                        curMaxW = availW;
                        cur.words.add(split[1]);
                        cur.wordsWidth += split[1].width;
                        curUsedW = split[1].width;
                        idx++;
                        continue;
                    }
                }

                if (!cur.words.isEmpty()) {
                    cur.hardEnd = false;
                    out.add(cur);
                    cur = new StyledLine();
                    cur.indentX = 0f;
                    curMaxW = availW;
                    curUsedW = 0f;
                    continue;
                }

                // Palavra isolada maior que a linha inteira: coloca na linha para nunca entrar em loop infinito
                cur.words.add(w);
                cur.wordsWidth += w.width;
                cur.hardEnd = true;
                out.add(cur);
                cur = new StyledLine();
                cur.indentX = 0f;
                curMaxW = availW;
                curUsedW = 0f;
                idx++;
            }

            if (!cur.words.isEmpty()) {
                cur.hardEnd = true;
                out.add(cur);
            }
            return out;
        }

        private StyledWord[] tryHyphenateWord(StyledWord word, float remainingW, float fontSize) {
            if (remainingW < fontSize * 1.8f || word.fragments.size() != 1) return null;
            StyledFragment frag = word.fragments.get(0);
            String raw = frag.text;
            if (raw.length() < 6) return null;

            // Separa pontuação eventual no fim da palavra (ex.: "responsabilidade," -> "responsabilidade" + ",")
            int alphaEnd = raw.length();
            while (alphaEnd > 0 && !Character.isLetter(raw.charAt(alphaEnd - 1))) alphaEnd--;
            String core = raw.substring(0, alphaEnd);
            String trail = raw.substring(alphaEnd);
            if (core.length() < 6) return null;

            List<Integer> pts = PortugueseHyphenator.findBreakPoints(core);
            if (pts.isEmpty()) return null;

            configurePaintForStyle(workPaint, frag.style, fontSize, inkColor);
            int bestSplit = -1;
            float bestLeftW = 0f;

            for (int k : pts) {
                String leftPart = core.substring(0, k) + "-";
                float lw = workPaint.measureText(leftPart);
                if (lw <= remainingW) {
                    bestSplit = k;
                    bestLeftW = lw;
                } else {
                    break;
                }
            }
            if (bestSplit < 0) return null;

            String leftTxt = core.substring(0, bestSplit) + "-";
            String rightTxt = core.substring(bestSplit) + trail;
            float rightW = workPaint.measureText(rightTxt);

            StyledWord wLeft = new StyledWord();
            wLeft.add(new StyledFragment(leftTxt, frag.style, bestLeftW));
            StyledWord wRight = new StyledWord();
            wRight.add(new StyledFragment(rightTxt, frag.style, rightW));
            return new StyledWord[]{ wLeft, wRight };
        }

        private List<String> wrapSimple(String text, Paint paint, float maxWidth) {
            List<String> out = new ArrayList<>();
            if (text == null || text.trim().isEmpty()) return out;
            String[] words = text.trim().split("\\s+");
            StringBuilder cur = new StringBuilder();
            for (String w : words) {
                if (cur.length() == 0) {
                    cur.append(w);
                } else {
                    String cand = cur + " " + w;
                    if (paint.measureText(cand) <= maxWidth) {
                        cur.append(' ').append(w);
                    } else {
                        out.add(cur.toString());
                        cur.setLength(0);
                        cur.append(w);
                    }
                }
            }
            if (cur.length() > 0) out.add(cur.toString());
            return out;
        }

        private String ellipsizeToWidth(String text, Paint paint, float maxWidth) {
            if (text == null || text.isEmpty()) return "";
            if (paint.measureText(text) <= maxWidth) return text;
            String ell = "…";
            float ellW = paint.measureText(ell);
            int lo = 0;
            int hi = text.length();
            while (lo < hi) {
                int mid = (lo + hi + 1) >>> 1;
                if (paint.measureText(text, 0, mid) + ellW <= maxWidth) lo = mid;
                else hi = mid - 1;
            }
            return text.substring(0, Math.max(0, lo)).trim() + ell;
        }

        void writeTo(FileOutputStream fos) throws Exception {
            if (pdf != null) {
                pdf.writeTo(fos);
            }
        }

        void release() {
            finishCurrentPage();
            if (pdf != null) {
                try { pdf.close(); } catch (Exception ignored) {}
                pdf = null;
            }
        }
    }
}
// FIM ToolsEpubToPdfEngine.java

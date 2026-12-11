package com.fabio.estudobiblico.plugins;

import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.BitmapShader;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.LinearGradient;
import android.graphics.Paint;
import android.graphics.RectF;
import android.graphics.Shader;
import android.graphics.Typeface;
import android.graphics.pdf.PdfDocument;
import android.util.Base64;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Enumeration;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Random;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.zip.ZipEntry;
import java.util.zip.ZipFile;

/**
 * Motor nativo de conversão EPUB -> PDF com diagramação editorial de livro físico (Fase 17B).
 * - Extrai estrutura real do EPUB (OPF, spine, NCX/NAV, metadados, capa e blocos semânticos).
 * - Recompõe integralmente em formato de livro impresso / digitalizado (14x21, 16x23, A5, 12x18),
 *   com margens espelhadas de lombada, tipografia serifada justificada, recuo de 1ª linha,
 *   capitular (Drop Cap), cabeçalho corrente, numeração e sumário com páginas reais em 2 passagens.
 */
public final class ToolsEpubToPdfEngine {

    private static final int MAX_HTML_BYTES = 4 * 1024 * 1024;
    private static final int MAX_IMAGE_BYTES = 8 * 1024 * 1024;

    private static final Pattern RE_ATTR = Pattern.compile(
        "([a-zA-Z0-9_:-]+)\\s*=\\s*(?:\"([^\"]*)\"|'([^']*)')"
    );
    private static final Pattern RE_ITEM_TAG = Pattern.compile(
        "<(?:[a-zA-Z0-9_-]+:)?item\\b([^>]*)>", Pattern.CASE_INSENSITIVE
    );
    private static final Pattern RE_ITEMREF_TAG = Pattern.compile(
        "<(?:[a-zA-Z0-9_-]+:)?itemref\\b([^>]*)>", Pattern.CASE_INSENSITIVE
    );
    private static final Pattern RE_META_TAG = Pattern.compile(
        "<(?:[a-zA-Z0-9_-]+:)?meta\\b([^>]*)>", Pattern.CASE_INSENSITIVE
    );
    private static final Pattern RE_NAVPOINT = Pattern.compile(
        "<(?:[a-zA-Z0-9_-]+:)?navPoint\\b[^>]*>([\\s\\S]*?)</(?:[a-zA-Z0-9_-]+:)?navPoint>",
        Pattern.CASE_INSENSITIVE
    );
    private static final Pattern RE_NAV_LINK = Pattern.compile(
        "<a\\b[^>]*href\\s*=\\s*[\"']([^\"']+)[\"'][^>]*>([\\s\\S]*?)</a>",
        Pattern.CASE_INSENSITIVE
    );
    private static final Pattern RE_BODY = Pattern.compile(
        "<body\\b[^>]*>([\\s\\S]*?)</body>", Pattern.CASE_INSENSITIVE
    );
    private static final Pattern RE_BLOCK = Pattern.compile(
        "<(h1|h2|h3|h4|p|blockquote|li|div|hr|img|svg)\\b([^>]*)>(?:([\\s\\S]*?)</\\1>)?",
        Pattern.CASE_INSENSITIVE
    );
    private static final Pattern RE_NUMERIC_ENTITY = Pattern.compile("&#(x?[0-9a-fA-F]+);");

    private ToolsEpubToPdfEngine() {}

    // =========================================================================
    // MODELOS INTERNOS DE DOCUMENTO E CONFIGURAÇÃO EDITORIAL
    // =========================================================================

    static final class BookConfig {
        String pageSize = "14x21";       // 14x21 | 16x23 | a5 | 12x18
        String paperStyle = "scanned";   // white | cream | scanned
        float fontSizePt = 10.5f;        // 9.0 .. 13.5 pt
        float lineHeightMult = 1.42f;    // 1.25 .. 1.65
        boolean mirroredMargins = true;
        boolean includeCover = true;
        boolean includeTitlePage = true;
        boolean includeToc = true;
        boolean includeImages = true;
        boolean dropCap = true;
        boolean runningHeader = true;
        boolean pageNumbers = true;
        boolean justifyText = true;
        boolean startChaptersRight = false;
        String overrideTitle = "";
        String overrideAuthor = "";
        String overridePublisher = "";

        int pageWidthPt() {
            String k = pageSize == null ? "14x21" : pageSize.toLowerCase(Locale.ROOT).trim();
            if ("16x23".equals(k)) return 454; // 16.0 cm
            if ("a5".equals(k)) return 420;    // 14.8 cm
            if ("12x18".equals(k)) return 340; // 12.0 cm
            return 397;                        // 14.0 cm
        }

        int pageHeightPt() {
            String k = pageSize == null ? "14x21" : pageSize.toLowerCase(Locale.ROOT).trim();
            if ("16x23".equals(k)) return 652; // 23.0 cm
            if ("a5".equals(k)) return 595;    // 21.0 cm
            if ("12x18".equals(k)) return 510; // 18.0 cm
            return 595;                        // 21.0 cm
        }

        static BookConfig fromOptions(JSObject opts) {
            BookConfig cfg = new BookConfig();
            if (opts == null) return cfg;
            cfg.pageSize = opts.optString("pageSize", "14x21").trim();
            cfg.paperStyle = opts.optString("paperStyle", "scanned").trim();
            double fs = opts.optDouble("fontSizePt", 10.5d);
            cfg.fontSizePt = (float) Math.max(8.5d, Math.min(14.5d, fs));
            double lh = opts.optDouble("lineHeightMult", 1.42d);
            cfg.lineHeightMult = (float) Math.max(1.20d, Math.min(1.75d, lh));
            cfg.mirroredMargins = opts.optBoolean("mirroredMargins", true);
            cfg.includeCover = opts.optBoolean("includeCover", true);
            cfg.includeTitlePage = opts.optBoolean("includeTitlePage", true);
            cfg.includeToc = opts.optBoolean("includeToc", true);
            cfg.includeImages = opts.optBoolean("includeImages", true);
            cfg.dropCap = opts.optBoolean("dropCap", true);
            cfg.runningHeader = opts.optBoolean("runningHeader", true);
            cfg.pageNumbers = opts.optBoolean("pageNumbers", true);
            cfg.justifyText = opts.optBoolean("justifyText", true);
            cfg.startChaptersRight = opts.optBoolean("startChaptersRight", false);
            cfg.overrideTitle = opts.optString("title", "").trim();
            cfg.overrideAuthor = opts.optString("author", "").trim();
            cfg.overridePublisher = opts.optString("publisher", "").trim();
            return cfg;
        }
    }

    enum BlockType {
        H1, H2, H3, PARAGRAPH, BLOCKQUOTE, LIST_ITEM, HR, IMAGE
    }

    static final class ContentBlock {
        final BlockType type;
        final String text;
        final String imageZipPath;

        ContentBlock(BlockType type, String text, String imageZipPath) {
            this.type = type;
            this.text = text != null ? text : "";
            this.imageZipPath = imageZipPath != null ? imageZipPath : "";
        }
    }

    static final class ParsedChapter {
        String title = "";
        String zipPath = "";
        final List<ContentBlock> blocks = new ArrayList<>();
        int wordCount = 0;
        int startPage = 0;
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

    static final class ManifestItem {
        String id = "";
        String href = "";
        String mediaType = "";
        String properties = "";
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
                cObj.put("title", ch.title);
                cObj.put("wordCount", ch.wordCount);
                cObj.put("blockCount", ch.blocks.size());
                chaptersArr.put(cObj);
            }

            String coverDataUrl = "";
            if (!book.coverZipPath.isEmpty()) {
                Bitmap cov = decodeZipBitmap(zip, book.coverZipPath, 320);
                if (cov != null) {
                    try {
                        coverDataUrl = bitmapToJpegDataUrl(cov, 86);
                    } finally {
                        cov.recycle();
                    }
                }
            }

            int estPages = Math.max(2, (book.totalWords / 255) + book.chapters.size() + 3);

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

    // =========================================================================
    // 2. PARSER ESTRUTURAL DE EPUB (OPF + SPINE + NCX/NAV + BLOCOS SEMÂNTICOS)
    // =========================================================================

    static ParsedBook parseEpubStructure(ZipFile zip, String fallbackFileName, boolean includeImages) throws Exception {
        ParsedBook book = new ParsedBook();

        String opfPath = findOpfPath(zip);
        String opfDir = getParentDir(opfPath);
        String opfXml = "";
        if (opfPath != null) {
            ZipEntry opfEntry = zip.getEntry(opfPath);
            if (opfEntry != null) {
                opfXml = readZipEntryUtf8(zip, opfEntry, 2 * 1024 * 1024);
            }
        }

        book.title = extractXmlTagText(opfXml, "title");
        if (book.title.isEmpty()) {
            book.title = stripExtension(fallbackFileName);
        }
        book.author = extractXmlTagText(opfXml, "creator");
        book.publisher = extractXmlTagText(opfXml, "publisher");
        book.language = extractXmlTagText(opfXml, "language");

        Map<String, ManifestItem> manifestById = new HashMap<>();
        List<ManifestItem> manifestAll = new ArrayList<>();
        String ncxPath = "";
        String navPath = "";
        String coverManifestId = findCoverMetaId(opfXml);

        Matcher mItem = RE_ITEM_TAG.matcher(opfXml);
        while (mItem.find()) {
            Map<String, String> attrs = parseAttributes(mItem.group(1));
            ManifestItem it = new ManifestItem();
            it.id = attrs.getOrDefault("id", "").trim();
            it.href = decodeHref(attrs.getOrDefault("href", "").trim());
            it.mediaType = attrs.getOrDefault("media-type", "").trim().toLowerCase(Locale.ROOT);
            it.properties = attrs.getOrDefault("properties", "").trim().toLowerCase(Locale.ROOT);
            if (!it.id.isEmpty()) manifestById.put(it.id, it);
            manifestAll.add(it);

            String resolved = resolveZipPath(opfDir, it.href);
            if (it.properties.contains("cover-image") && book.coverZipPath.isEmpty()) {
                book.coverZipPath = resolved;
            }
            if (it.properties.contains("nav") && navPath.isEmpty()) {
                navPath = resolved;
            }
            if ((it.mediaType.contains("dtbncx") || it.href.toLowerCase(Locale.ROOT).endsWith(".ncx")) && ncxPath.isEmpty()) {
                ncxPath = resolved;
            }
        }

        if (book.coverZipPath.isEmpty() && !coverManifestId.isEmpty()) {
            ManifestItem covItem = manifestById.get(coverManifestId);
            if (covItem != null && !covItem.href.isEmpty()) {
                book.coverZipPath = resolveZipPath(opfDir, covItem.href);
            }
        }
        if (book.coverZipPath.isEmpty()) {
            book.coverZipPath = findFallbackCoverInZip(zip);
        }

        // Mapeia títulos reais dos capítulos a partir de toc.ncx e/ou nav.xhtml
        Map<String, String> tocTitlesByPath = new HashMap<>();
        if (!ncxPath.isEmpty()) {
            parseNcxTitles(zip, ncxPath, tocTitlesByPath);
        }
        if (!navPath.isEmpty()) {
            parseNavTitles(zip, navPath, tocTitlesByPath);
        }

        // Monta a ordem exata de leitura via <spine>
        List<String> spinePaths = new ArrayList<>();
        Set<String> seenPaths = new HashSet<>();
        Matcher mRef = RE_ITEMREF_TAG.matcher(opfXml);
        while (mRef.find()) {
            Map<String, String> attrs = parseAttributes(mRef.group(1));
            String idref = attrs.getOrDefault("idref", "").trim();
            String linear = attrs.getOrDefault("linear", "yes").trim().toLowerCase(Locale.ROOT);
            if ("no".equals(linear)) continue;
            ManifestItem mi = manifestById.get(idref);
            if (mi == null || mi.href.isEmpty()) continue;
            String resolved = resolveZipPath(opfDir, mi.href);
            if (resolved.equalsIgnoreCase(navPath)) continue;
            if (seenPaths.add(resolved.toLowerCase(Locale.ROOT))) {
                spinePaths.add(resolved);
            }
        }

        // Fallback caso o OPF não tenha spine válido
        if (spinePaths.isEmpty()) {
            for (ManifestItem mi : manifestAll) {
                String low = mi.href.toLowerCase(Locale.ROOT);
                if (mi.mediaType.contains("html") || low.endsWith(".xhtml") || low.endsWith(".html") || low.endsWith(".htm")) {
                    String resolved = resolveZipPath(opfDir, mi.href);
                    if (seenPaths.add(resolved.toLowerCase(Locale.ROOT))) {
                        spinePaths.add(resolved);
                    }
                }
            }
        }

        int chapterIndex = 0;
        for (int sIdx = 0; sIdx < spinePaths.size(); sIdx++) {
            String entryPath = spinePaths.get(sIdx);
            ZipEntry ze = findZipEntryCaseInsensitive(zip, entryPath);
            if (ze == null) continue;

            String html = readZipEntryUtf8(zip, ze, MAX_HTML_BYTES);
            if (html.trim().isEmpty()) continue;

            String tocTitle = lookupTocTitle(tocTitlesByPath, entryPath);
            ParsedChapter ch = parseHtmlChapter(
                html,
                entryPath,
                tocTitle,
                book.coverZipPath,
                includeImages,
                sIdx == 0
            );
            if (ch == null || ch.blocks.isEmpty()) continue;

            // Ignora folha de capa HTML isolada (sem texto real) para não duplicar a capa
            if (sIdx == 0 && ch.wordCount < 12 && isCoverLikePath(entryPath, tocTitle)) {
                continue;
            }

            chapterIndex++;
            if (ch.title.isEmpty()) {
                ch.title = "Capítulo " + chapterIndex;
            }
            book.chapters.add(ch);
            book.totalWords += ch.wordCount;
        }

        return book;
    }

    private static ParsedChapter parseHtmlChapter(
        String rawHtml,
        String entryPath,
        String tocTitle,
        String coverZipPath,
        boolean includeImages,
        boolean isFirstSpineItem
    ) {
        String html = rawHtml;
        Matcher bodyMatcher = RE_BODY.matcher(html);
        if (bodyMatcher.find()) {
            html = bodyMatcher.group(1);
        }

        // Remove scripts, estilos, comentários HTML e notas de cabeçalho não imprimíveis
        html = html
            .replaceAll("(?is)<script\\b[^>]*>[\\s\\S]*?</script>", " ")
            .replaceAll("(?is)<style\\b[^>]*>[\\s\\S]*?</style>", " ")
            .replaceAll("(?is)<head\\b[^>]*>[\\s\\S]*?</head>", " ")
            .replaceAll("(?s)<!--.*?-->", " ");

        ParsedChapter chapter = new ParsedChapter();
        chapter.zipPath = entryPath;
        chapter.title = cleanInlineText(tocTitle);
        String entryDir = getParentDir(entryPath);

        // Primeiro, quebra <br> em espaço controlado dentro de parágrafos e normaliza tags semânticas
        String prepared = html.replaceAll("(?i)<br\\s*/?>", "\n");

        // Extrai blocos em ordem de aparição no documento
        Matcher bm = RE_BLOCK.matcher(prepared);
        int matchedBlocks = 0;

        while (bm.find()) {
            String tag = bm.group(1).toLowerCase(Locale.ROOT);
            String attrsStr = bm.group(2) != null ? bm.group(2) : "";
            String inner = bm.group(3) != null ? bm.group(3) : "";

            // Se for <div> container com tags de bloco aninhadas, ignora o wrapper para ler os filhos
            if ("div".equals(tag)) {
                if (inner.matches("(?is).*<(?:p|h1|h2|h3|h4|blockquote|div|ul|ol|li|table)\\b.*")) {
                    continue;
                }
            }

            if ("hr".equals(tag)) {
                chapter.blocks.add(new ContentBlock(BlockType.HR, "* * *", ""));
                matchedBlocks++;
                continue;
            }

            if ("img".equals(tag) || "svg".equals(tag)) {
                if (!includeImages) continue;
                String imgHref = extractImageHref(tag, attrsStr, inner);
                if (!imgHref.isEmpty()) {
                    String resolvedImg = resolveZipPath(entryDir, imgHref);
                    if (isFirstSpineItem && resolvedImg.equalsIgnoreCase(coverZipPath)) {
                        continue;
                    }
                    chapter.blocks.add(new ContentBlock(BlockType.IMAGE, "", resolvedImg));
                    matchedBlocks++;
                }
                continue;
            }

            // Verifica se dentro de um <p> existe apenas uma imagem
            if (includeImages && ("p".equals(tag) || "div".equals(tag)) && inner.toLowerCase(Locale.ROOT).contains("<img")) {
                Matcher imgInside = Pattern.compile("<img\\b([^>]*)>", Pattern.CASE_INSENSITIVE).matcher(inner);
                if (imgInside.find()) {
                    String imgHref = extractImageHref("img", imgInside.group(1), "");
                    String strippedCheck = cleanInlineText(inner);
                    if (!imgHref.isEmpty() && strippedCheck.length() < 6) {
                        String resolvedImg = resolveZipPath(entryDir, imgHref);
                        if (!(isFirstSpineItem && resolvedImg.equalsIgnoreCase(coverZipPath))) {
                            chapter.blocks.add(new ContentBlock(BlockType.IMAGE, "", resolvedImg));
                            matchedBlocks++;
                        }
                        continue;
                    }
                }
            }

            String text = cleanBlockText(inner);
            if (text.isEmpty()) continue;

            BlockType bType;
            if ("h1".equals(tag)) {
                bType = BlockType.H1;
                if (chapter.title.isEmpty()) chapter.title = text;
            } else if ("h2".equals(tag)) {
                bType = BlockType.H2;
                if (chapter.title.isEmpty() && chapter.blocks.isEmpty()) chapter.title = text;
            } else if ("h3".equals(tag) || "h4".equals(tag)) {
                bType = BlockType.H3;
            } else if ("blockquote".equals(tag)) {
                bType = BlockType.BLOCKQUOTE;
            } else if ("li".equals(tag)) {
                bType = BlockType.LIST_ITEM;
            } else {
                bType = BlockType.PARAGRAPH;
            }

            // Evita repetir o título do capítulo se o primeiro H1/H2 for idêntico ao título do TOC
            if ((bType == BlockType.H1 || bType == BlockType.H2)
                && chapter.blocks.isEmpty()
                && !chapter.title.isEmpty()
                && normalizeTitleCompare(text).equals(normalizeTitleCompare(chapter.title))) {
                matchedBlocks++;
                continue;
            }

            chapter.blocks.add(new ContentBlock(bType, text, ""));
            chapter.wordCount += countWords(text);
            matchedBlocks++;
        }

        // Fallback: se o XHTML não usar tags padrão de bloco, divide por quebras de linha
        if (matchedBlocks == 0) {
            String fallback = cleanBlockText(prepared);
            if (!fallback.isEmpty()) {
                for (String para : fallback.split("\\n+")) {
                    String cleanP = para.trim();
                    if (!cleanP.isEmpty()) {
                        chapter.blocks.add(new ContentBlock(BlockType.PARAGRAPH, cleanP, ""));
                        chapter.wordCount += countWords(cleanP);
                    }
                }
            }
        }

        return chapter;
    }

    private static String extractImageHref(String tag, String attrsStr, String inner) {
        if ("img".equals(tag)) {
            Map<String, String> attrs = parseAttributes(attrsStr);
            String src = attrs.getOrDefault("src", "").trim();
            if (!src.isEmpty()) return decodeHref(src);
        } else if ("svg".equals(tag)) {
            Matcher m = Pattern.compile("(?:xlink:)?href\\s*=\\s*[\"']([^\"']+)[\"']", Pattern.CASE_INSENSITIVE).matcher(inner);
            if (m.find()) return decodeHref(m.group(1).trim());
        }
        return "";
    }

    private static void parseNcxTitles(ZipFile zip, String ncxPath, Map<String, String> out) {
        try {
            ZipEntry ze = findZipEntryCaseInsensitive(zip, ncxPath);
            if (ze == null) return;
            String xml = readZipEntryUtf8(zip, ze, 1024 * 1024);
            String ncxDir = getParentDir(ncxPath);

            Matcher m = RE_NAVPOINT.matcher(xml);
            while (m.find()) {
                String block = m.group(1);
                String label = extractXmlTagText(block, "text");
                Matcher srcM = Pattern.compile("<(?:[a-zA-Z0-9_-]+:)?content\\b[^>]*src\\s*=\\s*[\"']([^\"']+)[\"']", Pattern.CASE_INSENSITIVE).matcher(block);
                if (srcM.find() && !label.isEmpty()) {
                    String resolved = resolveZipPath(ncxDir, decodeHref(srcM.group(1)));
                    String key = resolved.toLowerCase(Locale.ROOT);
                    if (!out.containsKey(key)) {
                        out.put(key, label);
                    }
                }
            }
        } catch (Exception ignored) {
        }
    }

    private static void parseNavTitles(ZipFile zip, String navPath, Map<String, String> out) {
        try {
            ZipEntry ze = findZipEntryCaseInsensitive(zip, navPath);
            if (ze == null) return;
            String html = readZipEntryUtf8(zip, ze, 1024 * 1024);
            String navDir = getParentDir(navPath);

            Matcher m = RE_NAV_LINK.matcher(html);
            while (m.find()) {
                String href = decodeHref(m.group(1));
                String label = cleanInlineText(m.group(2));
                if (href.isEmpty() || label.isEmpty()) continue;
                String resolved = resolveZipPath(navDir, href);
                String key = resolved.toLowerCase(Locale.ROOT);
                if (!out.containsKey(key)) {
                    out.put(key, label);
                }
            }
        } catch (Exception ignored) {
        }
    }

    private static String lookupTocTitle(Map<String, String> tocMap, String entryPath) {
        if (tocMap == null || entryPath == null) return "";
        String exact = tocMap.get(entryPath.toLowerCase(Locale.ROOT));
        if (exact != null && !exact.isEmpty()) return exact;
        String base = new File(entryPath).getName().toLowerCase(Locale.ROOT);
        for (Map.Entry<String, String> e : tocMap.entrySet()) {
            if (e.getKey().endsWith("/" + base) || e.getKey().equals(base)) {
                return e.getValue();
            }
        }
        return "";
    }

    private static String findOpfPath(ZipFile zip) {
        try {
            ZipEntry container = zip.getEntry("META-INF/container.xml");
            if (container != null) {
                String xml = readZipEntryUtf8(zip, container, 64 * 1024);
                Matcher m = Pattern.compile("full-path\\s*=\\s*[\"']([^\"']+)[\"']", Pattern.CASE_INSENSITIVE).matcher(xml);
                if (m.find()) return decodeHref(m.group(1).trim());
            }
            Enumeration<? extends ZipEntry> entries = zip.entries();
            while (entries.hasMoreElements()) {
                ZipEntry ze = entries.nextElement();
                if (!ze.isDirectory() && ze.getName().toLowerCase(Locale.ROOT).endsWith(".opf")) {
                    return ze.getName();
                }
            }
        } catch (Exception ignored) {
        }
        return null;
    }

    private static String findCoverMetaId(String opfXml) {
        if (opfXml == null || opfXml.isEmpty()) return "";
        Matcher m = RE_META_TAG.matcher(opfXml);
        while (m.find()) {
            Map<String, String> attrs = parseAttributes(m.group(1));
            if ("cover".equalsIgnoreCase(attrs.getOrDefault("name", ""))) {
                String c = attrs.getOrDefault("content", "").trim();
                if (!c.isEmpty()) return c;
            }
        }
        return "";
    }

    private static String findFallbackCoverInZip(ZipFile zip) {
        Enumeration<? extends ZipEntry> entries = zip.entries();
        while (entries.hasMoreElements()) {
            ZipEntry ze = entries.nextElement();
            if (ze.isDirectory()) continue;
            String low = ze.getName().toLowerCase(Locale.ROOT);
            if (low.contains("cover") && (low.endsWith(".jpg") || low.endsWith(".jpeg") || low.endsWith(".png") || low.endsWith(".webp"))) {
                return ze.getName();
            }
        }
        return "";
    }

    private static boolean isCoverLikePath(String path, String tocTitle) {
        String lowP = path == null ? "" : path.toLowerCase(Locale.ROOT);
        String lowT = tocTitle == null ? "" : tocTitle.toLowerCase(Locale.ROOT);
        return lowP.contains("cover") || lowP.contains("capa") || lowT.equals("cover") || lowT.equals("capa");
    }

    private static Map<String, String> parseAttributes(String attrText) {
        Map<String, String> map = new HashMap<>();
        if (attrText == null || attrText.isEmpty()) return map;
        Matcher m = RE_ATTR.matcher(attrText);
        while (m.find()) {
            String key = m.group(1).toLowerCase(Locale.ROOT);
            String val = m.group(2) != null ? m.group(2) : (m.group(3) != null ? m.group(3) : "");
            map.put(key, val);
        }
        return map;
    }

    private static String extractXmlTagText(String xml, String localTag) {
        if (xml == null || xml.isEmpty()) return "";
        Matcher m = Pattern.compile(
            "<(?:[a-zA-Z0-9_-]+:)?" + localTag + "\\b[^>]*>([\\s\\S]*?)</(?:[a-zA-Z0-9_-]+:)?" + localTag + ">",
            Pattern.CASE_INSENSITIVE
        ).matcher(xml);
        if (!m.find()) return "";
        return cleanInlineText(m.group(1));
    }

    private static String cleanInlineText(String raw) {
        if (raw == null || raw.isEmpty()) return "";
        String s = raw.replaceAll("<[^>]*>", " ");
        s = decodeHtmlEntities(s);
        return s.replaceAll("\\s+", " ").trim();
    }

    private static String cleanBlockText(String raw) {
        if (raw == null || raw.isEmpty()) return "";
        String s = raw.replaceAll("<[^>]*>", " ");
        s = decodeHtmlEntities(s);
        // Mantém quebras de linha intencionais de <br>, normalizando espaços em cada linha
        String[] lines = s.split("\\n");
        StringBuilder sb = new StringBuilder();
        for (String ln : lines) {
            String c = ln.replaceAll("[\\t\\r ]+", " ").trim();
            if (!c.isEmpty()) {
                if (sb.length() > 0) sb.append('\n');
                sb.append(c);
            }
        }
        return sb.toString().trim();
    }

    private static String decodeHtmlEntities(String input) {
        if (input == null || input.isEmpty()) return "";
        String s = input
            .replace("&nbsp;", " ")
            .replace("&amp;", "&")
            .replace("&lt;", "<")
            .replace("&gt;", ">")
            .replace("&quot;", "\"")
            .replace("&apos;", "'")
            .replace("&#39;", "'")
            .replace("&mdash;", "—")
            .replace("&ndash;", "–")
            .replace("&hellip;", "…")
            .replace("&lsquo;", "‘")
            .replace("&rsquo;", "’")
            .replace("&ldquo;", "“")
            .replace("&rdquo;", "”")
            .replace("&laquo;", "«")
            .replace("&raquo;", "»")
            .replace("&copy;", "©")
            .replace("&reg;", "®")
            .replace("&sect;", "§")
            .replace("&middot;", "·")
            .replace("&bull;", "•");

        Matcher m = RE_NUMERIC_ENTITY.matcher(s);
        if (!m.find()) return s;
        m.reset();
        StringBuffer sb = new StringBuffer();
        while (m.find()) {
            String code = m.group(1);
            String repl = m.group(0);
            try {
                int cp = (code.startsWith("x") || code.startsWith("X"))
                    ? Integer.parseInt(code.substring(1), 16)
                    : Integer.parseInt(code, 10);
                if (cp > 0 && cp <= 0x10FFFF) {
                    repl = new String(Character.toChars(cp));
                }
            } catch (Exception ignored) {
            }
            m.appendReplacement(sb, Matcher.quoteReplacement(repl));
        }
        m.appendTail(sb);
        return sb.toString();
    }

    private static String decodeHref(String raw) {
        if (raw == null) return "";
        String clean = raw.trim();
        int hash = clean.indexOf('#');
        if (hash >= 0) clean = clean.substring(0, hash);
        int q = clean.indexOf('?');
        if (q >= 0) clean = clean.substring(0, q);
        try {
            clean = URLDecoder.decode(clean, "UTF-8");
        } catch (Exception ignored) {
        }
        return clean.replace('\\', '/').trim();
    }

    private static String getParentDir(String zipPath) {
        if (zipPath == null || zipPath.isEmpty()) return "";
        int slash = zipPath.lastIndexOf('/');
        return slash >= 0 ? zipPath.substring(0, slash + 1) : "";
    }

    private static String resolveZipPath(String baseDir, String relativeHref) {
        if (relativeHref == null || relativeHref.isEmpty()) return "";
        String combined = relativeHref.startsWith("/")
            ? relativeHref.substring(1)
            : (baseDir == null ? "" : baseDir) + relativeHref;

        String[] parts = combined.split("/");
        List<String> stack = new ArrayList<>();
        for (String p : parts) {
            if (p.isEmpty() || ".".equals(p)) continue;
            if ("..".equals(p)) {
                if (!stack.isEmpty()) stack.remove(stack.size() - 1);
            } else {
                stack.add(p);
            }
        }
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < stack.size(); i++) {
            if (i > 0) sb.append('/');
            sb.append(stack.get(i));
        }
        return sb.toString();
    }

    private static ZipEntry findZipEntryCaseInsensitive(ZipFile zip, String path) {
        if (zip == null || path == null || path.isEmpty()) return null;
        ZipEntry exact = zip.getEntry(path);
        if (exact != null) return exact;
        String targetLow = path.toLowerCase(Locale.ROOT);
        Enumeration<? extends ZipEntry> en = zip.entries();
        while (en.hasMoreElements()) {
            ZipEntry ze = en.nextElement();
            if (ze.getName().toLowerCase(Locale.ROOT).equals(targetLow)) {
                return ze;
            }
        }
        return null;
    }

    private static String readZipEntryUtf8(ZipFile zip, ZipEntry entry, int maxBytes) throws Exception {
        try (InputStream is = zip.getInputStream(entry);
             ByteArrayOutputStream baos = new ByteArrayOutputStream()) {
            byte[] buf = new byte[8192];
            int total = 0;
            int n;
            while ((n = is.read(buf)) > 0) {
                total += n;
                if (total > maxBytes) break;
                baos.write(buf, 0, n);
            }
            return baos.toString(StandardCharsets.UTF_8.name());
        }
    }

    static Bitmap decodeZipBitmap(ZipFile zip, String zipPath, int maxWidth) {
        if (zip == null || zipPath == null || zipPath.isEmpty()) return null;
        ZipEntry ze = findZipEntryCaseInsensitive(zip, zipPath);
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

    private static String bitmapToJpegDataUrl(Bitmap bmp, int quality) {
        try {
            ByteArrayOutputStream baos = new ByteArrayOutputStream();
            if (!bmp.compress(Bitmap.CompressFormat.JPEG, quality, baos)) return "";
            return "data:image/jpeg;base64," + Base64.encodeToString(baos.toByteArray(), Base64.NO_WRAP);
        } catch (Exception e) {
            return "";
        }
    }

    private static int countWords(String text) {
        if (text == null || text.trim().isEmpty()) return 0;
        return text.trim().split("\\s+").length;
    }

    private static String stripExtension(String name) {
        if (name == null) return "Livro";
        int dot = name.lastIndexOf('.');
        return dot > 0 ? name.substring(0, dot) : name;
    }

    private static String normalizeTitleCompare(String s) {
        if (s == null) return "";
        return s.toLowerCase(Locale.ROOT).replaceAll("[^\\p{L}\\p{N}]+", " ").trim();
    }

// =========================================================================
    // 3. CONVERSÃO PRINCIPAL: EPUB -> PDF COM APARÊNCIA DE LIVRO FÍSICO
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

            // Pré-calcula a proporção (altura/largura) das imagens embutidas uma única vez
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

            // Passagem 1 (dryRun = true): calcula páginas do Sumário e página inicial real de cada capítulo
            BookTypesetter dryTypesetter = new BookTypesetter(book, cfg, zip, imageAspectCache, true);
            int tocPagesNeeded = dryTypesetter.measureTocPageCount();
            dryTypesetter.typesetFullBook(tocPagesNeeded);

            // Passagem 2 (dryRun = false): renderiza o PDF vetorial definitivo com Sumário preenchido
            BookTypesetter realTypesetter = new BookTypesetter(book, cfg, zip, imageAspectCache, false);
            int totalPages;
            File tmpFile = new File(parentDir, outFile.getName() + ".converting.tmp");
            try {
                totalPages = realTypesetter.typesetFullBook(tocPagesNeeded);
                try (FileOutputStream fos = new FileOutputStream(tmpFile)) {
                    realTypesetter.writeTo(fos);
                    fos.flush();
                }
            } finally {
                realTypesetter.release();
            }

            if (outFile.exists()) {
                outFile.delete();
            }
            if (!tmpFile.renameTo(outFile)) {
                tmpFile.delete();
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
            ret.put("chapterCount", book.chapters.size());
            ret.put("pageCount", totalPages);
            ret.put("sizeBytes", outFile.length());
            ret.put("elapsedMs", elapsedMs);
            return ret;
        }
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
        if (safe.length() > 90) safe = safe.substring(0, 90).trim();
        return safe + " (Livro Fisico).pdf";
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

    private static float readZipImageAspectRatio(ZipFile zip, String zipPath) {
        ZipEntry ze = findZipEntryCaseInsensitive(zip, zipPath);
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

    // =========================================================================
    // 4. DIAGRAMADOR EDITORIAL DE LIVRO FÍSICO (2 PASSAGENS)
    // =========================================================================

    private static final class BookTypesetter {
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

        private final Paint bodyPaint;
        private final Paint quotePaint;
        private final Paint dropCapPaint;
        private final Paint h1Paint;
        private final Paint h2Paint;
        private final Paint h3Paint;
        private final Paint headerPaint;
        private final Paint pageNumPaint;
        private final Paint rulePaint;
        private final Paint tocEntryPaint;
        private final Paint tocTitlePaint;
        private final Paint titlePageTitlePaint;
        private final Paint titlePageAuthorPaint;
        private final Paint titlePagePubPaint;

        private PdfDocument pdf;
        private PdfDocument.Page currentPage;
        private Canvas currentCanvas;
        private Bitmap paperNoiseTile;
        private Paint paperNoisePaint;

        private int pageNumber = 0;
        private float cursorY = 0f;
        private boolean isPageEmpty = true;
        private String activeRunningChapter = "";

        BookTypesetter(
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

            this.pageW = cfg.pageWidthPt();
            this.pageH = cfg.pageHeightPt();

            // Proporções editoriais clássicas: margem de lombada (interna) maior que a externa
            float scaleW = pageW / 397f;
            float scaleH = pageH / 595f;
            this.innerMargin = Math.round((cfg.mirroredMargins ? 54f : 44f) * scaleW);
            this.outerMargin = Math.round((cfg.mirroredMargins ? 38f : 44f) * scaleW);
            this.topMargin = Math.round(54f * scaleH);
            this.bottomMargin = Math.round(52f * scaleH);
            this.contentWidth = pageW - innerMargin - outerMargin;
            this.contentTop = topMargin;
            this.contentBottom = pageH - bottomMargin;
            this.lineLeading = cfg.fontSizePt * cfg.lineHeightMult;
            this.firstLineIndent = cfg.fontSizePt * 1.65f;

            int inkColor = resolveInkColor(cfg.paperStyle);
            int mutedInk = resolveMutedInkColor(cfg.paperStyle);
            int ruleColor = resolveRuleColor(cfg.paperStyle);

            Typeface serifNorm = Typeface.create(Typeface.SERIF, Typeface.NORMAL);
            Typeface serifBold = Typeface.create(Typeface.SERIF, Typeface.BOLD);
            Typeface serifItalic = Typeface.create(Typeface.SERIF, Typeface.ITALIC);

            bodyPaint = makePaint(serifNorm, cfg.fontSizePt, inkColor);
            quotePaint = makePaint(serifItalic, Math.max(8.5f, cfg.fontSizePt - 0.7f), inkColor);
            dropCapPaint = makePaint(serifBold, cfg.fontSizePt * 3.05f, inkColor);
            h1Paint = makePaint(serifBold, cfg.fontSizePt * 1.62f, inkColor);
            h2Paint = makePaint(serifBold, cfg.fontSizePt * 1.24f, inkColor);
            h3Paint = makePaint(serifItalic, cfg.fontSizePt * 1.08f, inkColor);
            headerPaint = makePaint(serifItalic, Math.max(7.4f, cfg.fontSizePt * 0.74f), mutedInk);
            pageNumPaint = makePaint(serifNorm, Math.max(8.0f, cfg.fontSizePt * 0.82f), mutedInk);
            tocTitlePaint = makePaint(serifBold, cfg.fontSizePt * 1.50f, inkColor);
            tocEntryPaint = makePaint(serifNorm, Math.max(8.8f, cfg.fontSizePt * 0.94f), inkColor);
            titlePageTitlePaint = makePaint(serifBold, cfg.fontSizePt * 2.05f, inkColor);
            titlePageAuthorPaint = makePaint(serifItalic, cfg.fontSizePt * 1.18f, mutedInk);
            titlePagePubPaint = makePaint(serifNorm, Math.max(8.5f, cfg.fontSizePt * 0.88f), mutedInk);

            rulePaint = new Paint(Paint.ANTI_ALIAS_FLAG);
            rulePaint.setColor(ruleColor);
            rulePaint.setStrokeWidth(0.75f);

            if (!dryRun) {
                pdf = new PdfDocument();
                if ("scanned".equalsIgnoreCase(cfg.paperStyle)) {
                    paperNoiseTile = createPaperGrainTile();
                    paperNoisePaint = new Paint(Paint.ANTI_ALIAS_FLAG);
                    paperNoisePaint.setShader(new BitmapShader(
                        paperNoiseTile,
                        Shader.TileMode.REPEAT,
                        Shader.TileMode.REPEAT
                    ));
                }
            }
        }

        private static Paint makePaint(Typeface tf, float sizePt, int color) {
            Paint p = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.SUBPIXEL_TEXT_FLAG);
            p.setTypeface(tf);
            p.setTextSize(sizePt);
            p.setColor(color);
            return p;
        }

        private static int resolvePaperColor(String style) {
            if ("white".equalsIgnoreCase(style)) return Color.rgb(255, 255, 255);
            if ("cream".equalsIgnoreCase(style)) return Color.rgb(250, 246, 236);
            return Color.rgb(245, 239, 224); // scanned (papel pólen envelhecido suave)
        }

        private static int resolveInkColor(String style) {
            if ("white".equalsIgnoreCase(style)) return Color.rgb(24, 24, 26);
            if ("cream".equalsIgnoreCase(style)) return Color.rgb(34, 31, 27);
            return Color.rgb(36, 32, 28); // tinta editorial macia
        }

        private static int resolveMutedInkColor(String style) {
            if ("white".equalsIgnoreCase(style)) return Color.rgb(98, 98, 104);
            return Color.rgb(104, 96, 84);
        }

        private static int resolveRuleColor(String style) {
            if ("white".equalsIgnoreCase(style)) return Color.argb(72, 40, 40, 44);
            return Color.argb(86, 92, 78, 58);
        }

        private static Bitmap createPaperGrainTile() {
            int sz = 96;
            Bitmap bmp = Bitmap.createBitmap(sz, sz, Bitmap.Config.ARGB_8888);
            Random rnd = new Random(17072026L);
            for (int y = 0; y < sz; y++) {
                for (int x = 0; x < sz; x++) {
                    int v = rnd.nextInt(100);
                    if (v < 14) {
                        bmp.setPixel(x, y, Color.argb(11, 118, 98, 68));
                    } else if (v > 92) {
                        bmp.setPixel(x, y, Color.argb(10, 255, 252, 244));
                    } else {
                        bmp.setPixel(x, y, Color.TRANSPARENT);
                    }
                }
            }
            return bmp;
        }

        private float currentLeftMargin() {
            if (!cfg.mirroredMargins) return innerMargin;
            // Páginas ímpares (frente/direita): lombada à esquerda; pares (verso/esquerda): lombada à direita
            return (pageNumber % 2 == 1) ? innerMargin : outerMargin;
        }

        private float currentRightEdge() {
            return currentLeftMargin() + contentWidth;
        }

        private void startNewPage(boolean showRunningHeader, boolean showPageNumber, boolean isBlankSpineFill) {
            finishCurrentPage();
            pageNumber++;
            cursorY = contentTop;
            isPageEmpty = true;

            if (dryRun) return;

            PdfDocument.PageInfo info = new PdfDocument.PageInfo.Builder(pageW, pageH, pageNumber).create();
            currentPage = pdf.startPage(info);
            currentCanvas = currentPage.getCanvas();

            drawPaperBackground();

            if (!isBlankSpineFill) {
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

        private void drawPaperBackground() {
            if (currentCanvas == null) return;
            currentCanvas.drawColor(resolvePaperColor(cfg.paperStyle));

            if ("scanned".equalsIgnoreCase(cfg.paperStyle)) {
                if (paperNoisePaint != null) {
                    currentCanvas.drawRect(0, 0, pageW, pageH, paperNoisePaint);
                }

                // Sombra sutil da curvatura da lombada no lado interno da folha
                float gutterW = Math.max(18f, pageW * 0.068f);
                Paint shadePaint = new Paint(Paint.ANTI_ALIAS_FLAG);
                boolean spineOnLeft = !cfg.mirroredMargins || (pageNumber % 2 == 1);
                if (spineOnLeft) {
                    shadePaint.setShader(new LinearGradient(
                        0f, 0f, gutterW, 0f,
                        Color.argb(30, 52, 40, 26),
                        Color.TRANSPARENT,
                        Shader.TileMode.CLAMP
                    ));
                    currentCanvas.drawRect(0f, 0f, gutterW, pageH, shadePaint);
                } else {
                    shadePaint.setShader(new LinearGradient(
                        pageW - gutterW, 0f, pageW, 0f,
                        Color.TRANSPARENT,
                        Color.argb(30, 52, 40, 26),
                        Shader.TileMode.CLAMP
                    ));
                    currentCanvas.drawRect(pageW - gutterW, 0f, pageW, pageH, shadePaint);
                }

                // Vinheta quase imperceptível na borda externa simulando digitalização de livro físico
                float outerEdgeW = Math.max(10f, pageW * 0.025f);
                Paint outerShade = new Paint(Paint.ANTI_ALIAS_FLAG);
                if (spineOnLeft) {
                    outerShade.setShader(new LinearGradient(
                        pageW - outerEdgeW, 0f, pageW, 0f,
                        Color.TRANSPARENT,
                        Color.argb(14, 70, 56, 38),
                        Shader.TileMode.CLAMP
                    ));
                    currentCanvas.drawRect(pageW - outerEdgeW, 0f, pageW, pageH, outerShade);
                } else {
                    outerShade.setShader(new LinearGradient(
                        0f, 0f, outerEdgeW, 0f,
                        Color.argb(14, 70, 56, 38),
                        Color.TRANSPARENT,
                        Shader.TileMode.CLAMP
                    ));
                    currentCanvas.drawRect(0f, 0f, outerEdgeW, pageH, outerShade);
                }
            }
        }

        private void drawRunningHeader() {
            if (currentCanvas == null) return;
            String rawText = (pageNumber % 2 == 0) ? book.title : activeRunningChapter;
            if (rawText == null || rawText.trim().isEmpty()) return;

            String clipped = ellipsizeToWidth(rawText.trim(), headerPaint, contentWidth * 0.88f);
            float yBase = topMargin - 20f;
            float leftX = currentLeftMargin();
            float rightX = currentRightEdge();

            float w = headerPaint.measureText(clipped);
            float drawX = (pageNumber % 2 == 0)
                ? leftX
                : Math.max(leftX, rightX - w);

            currentCanvas.drawText(clipped, drawX, yBase, headerPaint);
            currentCanvas.drawLine(leftX, yBase + 6f, rightX, yBase + 6f, rulePaint);
        }

        private void drawFooterPageNumber() {
            if (currentCanvas == null) return;
            String numStr = String.valueOf(pageNumber);
            float w = pageNumPaint.measureText(numStr);
            float x = currentLeftMargin() + (contentWidth - w) / 2f;
            float y = pageH - (bottomMargin * 0.45f);
            currentCanvas.drawText(numStr, x, y, pageNumPaint);
        }

        int measureTocPageCount() {
            if (!cfg.includeToc || book.chapters.size() <= 1) return 0;
            float y = contentTop + 56f; // Espaço do título "SUMÁRIO"
            float rowStep = tocEntryPaint.getTextSize() * 1.68f;
            int pages = 1;
            for (int i = 0; i < book.chapters.size(); i++) {
                if (y + rowStep > contentBottom) {
                    pages++;
                    y = contentTop + 8f;
                }
                y += rowStep;
            }
            return pages;
        }

        int typesetFullBook(int tocPagesReserved) {
            // 1. Capa (se existir no EPUB e estiver ativada)
            if (cfg.includeCover && !book.coverZipPath.isEmpty()) {
                renderCoverPage();
            }

            // 2. Folha de rosto editorial clássica
            if (cfg.includeTitlePage) {
                renderTitlePage();
            }

            // 3. Sumário editorial (na passagem 1 apenas reserva exatamente tocPagesReserved páginas;
            //    na passagem 2 preenche com os números reais ch.startPage)
            if (cfg.includeToc && book.chapters.size() > 1 && tocPagesReserved > 0) {
                renderTocPages(tocPagesReserved);
            }

            // 4. Capítulos do livro
            for (int i = 0; i < book.chapters.size(); i++) {
                renderChapter(book.chapters.get(i), i + 1);
            }

            finishCurrentPage();
            return pageNumber;
        }

        private void renderCoverPage() {
            startNewPage(false, false, true);
            if (dryRun || currentCanvas == null) return;

            Bitmap cov = decodeZipBitmap(zip, book.coverZipPath, 960);
            if (cov == null) return;
            try {
                float pad = 16f;
                float availW = pageW - (pad * 2f);
                float availH = pageH - (pad * 2f);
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
            float y = pageH * 0.28f;

            // Filete superior clássico
            currentCanvas.drawLine(centerX - 42f, y - 24f, centerX + 42f, y - 24f, rulePaint);

            // Título centralizado com quebra elegante
            List<String> titleLines = wrapSimple(book.title, titlePageTitlePaint, contentWidth * 0.92f);
            float titleStep = titlePageTitlePaint.getTextSize() * 1.28f;
            for (String ln : titleLines) {
                float w = titlePageTitlePaint.measureText(ln);
                currentCanvas.drawText(ln, centerX - w / 2f, y, titlePageTitlePaint);
                y += titleStep;
            }

            // Ornamento separador
            y += 12f;
            currentCanvas.drawLine(centerX - 28f, y, centerX + 28f, y, rulePaint);
            y += 28f;

            // Autor
            if (!book.author.isEmpty()) {
                List<String> authLines = wrapSimple(book.author, titlePageAuthorPaint, contentWidth * 0.86f);
                float authStep = titlePageAuthorPaint.getTextSize() * 1.35f;
                for (String ln : authLines) {
                    float w = titlePageAuthorPaint.measureText(ln);
                    currentCanvas.drawText(ln, centerX - w / 2f, y, titlePageAuthorPaint);
                    y += authStep;
                }
            }

            // Rodapé da folha de rosto (editora / nota editorial)
            String footerText = !book.publisher.isEmpty() ? book.publisher : "Edição Diagramada";
            String clippedPub = ellipsizeToWidth(footerText, titlePagePubPaint, contentWidth * 0.85f);
            float pw = titlePagePubPaint.measureText(clippedPub);
            currentCanvas.drawText(clippedPub, centerX - pw / 2f, pageH - bottomMargin - 12f, titlePagePubPaint);
        }

        private void renderTocPages(int reservedPages) {
            activeRunningChapter = "Sumário";
            startNewPage(false, true, false);
            int tocPagesUsed = 1;

            float leftX = currentLeftMargin();
            float centerX = leftX + contentWidth / 2f;
            cursorY = contentTop + 26f;

            if (!dryRun && currentCanvas != null) {
                String heading = "SUMÁRIO";
                float hw = tocTitlePaint.measureText(heading);
                currentCanvas.drawText(heading, centerX - hw / 2f, cursorY, tocTitlePaint);
                currentCanvas.drawLine(centerX - 36f, cursorY + 10f, centerX + 36f, cursorY + 10f, rulePaint);
            }
            cursorY += 30f;

            float rowStep = tocEntryPaint.getTextSize() * 1.68f;
            float dotW = Math.max(2.5f, tocEntryPaint.measureText(" ."));

            for (int i = 0; i < book.chapters.size(); i++) {
                ParsedChapter ch = book.chapters.get(i);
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
                    float maxTitleW = contentWidth - numW - 22f;
                    String titleStr = ellipsizeToWidth(ch.title, tocEntryPaint, maxTitleW);
                    float titleW = tocEntryPaint.measureText(titleStr);

                    currentCanvas.drawText(titleStr, lx, cursorY, tocEntryPaint);
                    currentCanvas.drawText(numStr, rx - numW, cursorY, tocEntryPaint);

                    // Pontilhado editorial conectando título ao número da página
                    float dotsStart = lx + titleW + 6f;
                    float dotsEnd = rx - numW - 6f;
                    if (dotsEnd > dotsStart + dotW) {
                        StringBuilder dots = new StringBuilder();
                        int count = (int) ((dotsEnd - dotsStart) / dotW);
                        for (int d = 0; d < count; d++) dots.append(" .");
                        currentCanvas.drawText(dots.toString(), dotsStart, cursorY, headerPaint);
                    }
                }
                cursorY += rowStep;
            }

            // Garante sincronia exata entre Passagem 1 e Passagem 2
            while (tocPagesUsed < reservedPages) {
                startNewPage(false, false, true);
                tocPagesUsed++;
            }
        }

        private void renderChapter(ParsedChapter chapter, int chapterOrdinal) {
            activeRunningChapter = chapter.title;

            // Se configurado para abrir capítulos na página direita (ímpar), insere folha em branco se necessário
            if (cfg.startChaptersRight && pageNumber > 0 && (pageNumber % 2 == 1)) {
                startNewPage(false, false, true);
            }

            // Abertura de capítulo: sem cabeçalho corrente, com número de página no rodapé
            startNewPage(false, true, false);
            if (dryRun) {
                chapter.startPage = pageNumber;
            }

            // Espaço editorial clássico no topo da abertura de capítulo (~16% da página)
            float chapterTopDrop = Math.round(pageH * 0.11f);
            cursorY = contentTop + chapterTopDrop;

            // Título do capítulo centralizado + filete ornamental
            List<String> titleLines = wrapSimple(chapter.title, h1Paint, contentWidth * 0.90f);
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
                currentCanvas.drawLine(cx - 28f, cursorY + 4f, cx + 28f, cursorY + 4f, rulePaint);
            }
            cursorY += Math.round(lineLeading * 1.45f);
            isPageEmpty = false;

            boolean dropCapPending = cfg.dropCap;
            boolean suppressIndentNext = true;

            for (int bIdx = 0; bIdx < chapter.blocks.size(); bIdx++) {
                ContentBlock blk = chapter.blocks.get(bIdx);

                if (blk.type == BlockType.H1 || blk.type == BlockType.H2) {
                    renderSubheading(blk.text, h2Paint, lineLeading * 1.15f, lineLeading * 0.55f);
                    suppressIndentNext = true;
                } else if (blk.type == BlockType.H3) {
                    renderSubheading(blk.text, h3Paint, lineLeading * 0.90f, lineLeading * 0.42f);
                    suppressIndentNext = true;
                } else if (blk.type == BlockType.HR) {
                    renderOrnamentalBreak();
                    suppressIndentNext = true;
                } else if (blk.type == BlockType.IMAGE) {
                    renderInlineImage(blk.imageZipPath);
                    suppressIndentNext = true;
                } else if (blk.type == BlockType.BLOCKQUOTE) {
                    renderBlockquote(blk.text);
                    suppressIndentNext = true;
                } else if (blk.type == BlockType.LIST_ITEM) {
                    renderListItem(blk.text);
                    suppressIndentNext = false;
                } else {
                    boolean applyDrop = dropCapPending && canUseDropCap(blk.text);
                    if (applyDrop) {
                        renderDropCapParagraph(blk.text);
                        dropCapPending = false;
                    } else {
                        renderBodyParagraph(blk.text, !suppressIndentNext);
                        if (blk.text.length() >= 25) {
                            dropCapPending = false;
                        }
                    }
                    suppressIndentNext = false;
                }
            }
        }

        private void ensureSpace(float neededHeight) {
            if (cursorY + neededHeight > contentBottom) {
                startNewPage(true, true, false);
            }
        }

        private void renderSubheading(String text, Paint paint, float spaceBefore, float spaceAfter) {
            List<String> lines = wrapSimple(text, paint, contentWidth);
            if (lines.isEmpty()) return;

            float step = paint.getTextSize() * 1.32f;
            // Evita título órfão no pé da página (garante espaço para o título + 2 linhas de corpo)
            float totalNeeded = (isPageEmpty ? 0f : spaceBefore) + (lines.size() * step) + spaceAfter + (lineLeading * 2.1f);
            if (!isPageEmpty && cursorY + totalNeeded > contentBottom) {
                startNewPage(true, true, false);
            } else if (!isPageEmpty) {
                cursorY += spaceBefore;
            }

            for (String ln : lines) {
                ensureSpace(step);
                if (!dryRun && currentCanvas != null) {
                    currentCanvas.drawText(ln, currentLeftMargin(), cursorY, paint);
                }
                cursorY += step;
                isPageEmpty = false;
            }
            cursorY += spaceAfter;
        }

        private void renderOrnamentalBreak() {
            float needed = lineLeading * 2.0f;
            if (cursorY + needed > contentBottom) {
                startNewPage(true, true, false);
                return;
            }
            cursorY += lineLeading * 0.75f;
            if (!dryRun && currentCanvas != null) {
                String orn = "*   *   *";
                float w = bodyPaint.measureText(orn);
                currentCanvas.drawText(orn, currentLeftMargin() + (contentWidth - w) / 2f, cursorY, bodyPaint);
            }
            cursorY += lineLeading * 1.15f;
            isPageEmpty = false;
        }

        private void renderInlineImage(String zipPath) {
            Float ratioObj = imageAspectCache.get(zipPath);
            float ratio = ratioObj != null ? ratioObj : 0f;
            if (ratio <= 0f) return;

            float maxW = contentWidth * 0.90f;
            float maxH = (contentBottom - contentTop) * 0.62f;
            float drawW = maxW;
            float drawH = drawW * ratio;
            if (drawH > maxH) {
                drawH = maxH;
                drawW = drawH / ratio;
            }

            float padV = lineLeading * 0.7f;
            if (!isPageEmpty && cursorY + padV + drawH + padV > contentBottom) {
                startNewPage(true, true, false);
            } else if (!isPageEmpty) {
                cursorY += padV;
            }

            if (!dryRun && currentCanvas != null) {
                Bitmap bmp = decodeZipBitmap(zip, zipPath, 820);
                if (bmp != null) {
                    try {
                        float left = currentLeftMargin() + (contentWidth - drawW) / 2f;
                        Paint p = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.FILTER_BITMAP_FLAG);
                        currentCanvas.drawBitmap(bmp, null, new RectF(left, cursorY, left + drawW, cursorY + drawH), p);
                    } finally {
                        bmp.recycle();
                    }
                }
            }

            cursorY += drawH + padV;
            isPageEmpty = false;
        }

        private void renderBlockquote(String text) {
            float indentL = 18f;
            float indentR = 12f;
            float availW = Math.max(80f, contentWidth - indentL - indentR);
            float qStep = quotePaint.getTextSize() * cfg.lineHeightMult;

            String[] subLines = text.split("\\n");
            if (!isPageEmpty) cursorY += lineLeading * 0.50f;

            for (String sub : subLines) {
                List<String> lines = wrapParagraphLines(sub.trim(), quotePaint, availW, availW);
                for (int i = 0; i < lines.size(); i++) {
                    ensureSpace(qStep);
                    boolean isLast = (i == lines.size() - 1);
                    if (!dryRun && currentCanvas != null) {
                        float x = currentLeftMargin() + indentL;
                        // Filete vertical clássico da citação
                        currentCanvas.drawLine(x - 8f, cursorY - qStep + 3f, x - 8f, cursorY + 3f, rulePaint);
                        if (cfg.justifyText && !isLast) {
                            drawJustifiedLine(lines.get(i), x, cursorY, availW, quotePaint);
                        } else {
                            currentCanvas.drawText(lines.get(i), x, cursorY, quotePaint);
                        }
                    }
                    cursorY += qStep;
                    isPageEmpty = false;
                }
            }
            cursorY += lineLeading * 0.50f;
        }

        private void renderListItem(String text) {
            float bulletIndent = 14f;
            float availW = Math.max(80f, contentWidth - bulletIndent);
            List<String> lines = wrapParagraphLines(text.replace('\n', ' '), bodyPaint, availW, availW);
            for (int i = 0; i < lines.size(); i++) {
                ensureSpace(lineLeading);
                boolean isLast = (i == lines.size() - 1);
                if (!dryRun && currentCanvas != null) {
                    float lx = currentLeftMargin();
                    if (i == 0) {
                        currentCanvas.drawText("•", lx + 2f, cursorY, bodyPaint);
                    }
                    if (cfg.justifyText && !isLast) {
                        drawJustifiedLine(lines.get(i), lx + bulletIndent, cursorY, availW, bodyPaint);
                    } else {
                        currentCanvas.drawText(lines.get(i), lx + bulletIndent, cursorY, bodyPaint);
                    }
                }
                cursorY += lineLeading;
                isPageEmpty = false;
            }
            cursorY += lineLeading * 0.16f;
        }

        private boolean canUseDropCap(String text) {
            if (text == null) return false;
            String t = text.trim();
            return t.length() >= 45 && Character.isLetter(t.charAt(0));
        }

        private void renderDropCapParagraph(String rawText) {
            String text = rawText.replace('\n', ' ').trim();
            if (text.length() < 2) {
                renderBodyParagraph(rawText, false);
                return;
            }

            String firstLetter = text.substring(0, 1).toUpperCase(Locale.getDefault());
            String remainder = text.substring(1).trim();

            float dropW = dropCapPaint.measureText(firstLetter) + 5.5f;
            float narrowedW = Math.max(80f, contentWidth - dropW);

            // Garante que as 3 linhas da capitular não quebrem no meio entre duas páginas
            if (cursorY + (lineLeading * 3.1f) > contentBottom) {
                startNewPage(true, true, false);
            }

            List<String> lines = wrapDropCapLines(remainder, bodyPaint, narrowedW, contentWidth, 3);
            if (lines.isEmpty()) return;

            float dropStartY = cursorY;
            if (!dryRun && currentCanvas != null) {
                // Posiciona a capitular alinhada à base da 3ª linha (aproximação editorial clássica)
                float dropBaseline = dropStartY + (lineLeading * 2.0f);
                currentCanvas.drawText(firstLetter, currentLeftMargin(), dropBaseline, dropCapPaint);
            }

            for (int i = 0; i < lines.size(); i++) {
                ensureSpace(lineLeading);
                boolean inDropZone = (i < 3);
                boolean isLast = (i == lines.size() - 1);
                float lineX = currentLeftMargin() + (inDropZone ? dropW : 0f);
                float availW = inDropZone ? narrowedW : contentWidth;

                if (!dryRun && currentCanvas != null) {
                    if (cfg.justifyText && !isLast) {
                        drawJustifiedLine(lines.get(i), lineX, cursorY, availW, bodyPaint);
                    } else {
                        currentCanvas.drawText(lines.get(i), lineX, cursorY, bodyPaint);
                    }
                }
                cursorY += lineLeading;
                isPageEmpty = false;
            }

            // Garante que o cursor passe da altura da capitular mesmo se o parágrafo for curto
            float minAfterDropY = dropStartY + (lineLeading * 3.0f);
            if (cursorY < minAfterDropY) {
                cursorY = minAfterDropY;
            }
        }

        private void renderBodyParagraph(String rawText, boolean withIndent) {
            String[] manualBreaks = rawText.split("\\n");
            for (int m = 0; m < manualBreaks.length; m++) {
                String clean = manualBreaks[m].trim();
                if (clean.isEmpty()) continue;

                boolean indentThis = withIndent && (m == 0);
                float firstW = indentThis ? Math.max(60f, contentWidth - firstLineIndent) : contentWidth;
                List<String> lines = wrapParagraphLines(clean, bodyPaint, firstW, contentWidth);
                if (lines.isEmpty()) continue;

                // Controle básico de órfã: se sobrar espaço apenas para 1 linha e o parágrafo tiver >= 2, passa para a próxima página
                if (lines.size() >= 2 && !isPageEmpty && (cursorY + lineLeading * 2.05f > contentBottom)) {
                    startNewPage(true, true, false);
                }

                for (int i = 0; i < lines.size(); i++) {
                    ensureSpace(lineLeading);
                    boolean isFirst = (i == 0);
                    boolean isLast = (i == lines.size() - 1);
                    float lineX = currentLeftMargin() + (isFirst && indentThis ? firstLineIndent : 0f);
                    float availW = (isFirst && indentThis) ? firstW : contentWidth;

                    if (!dryRun && currentCanvas != null) {
                        if (cfg.justifyText && !isLast) {
                            drawJustifiedLine(lines.get(i), lineX, cursorY, availW, bodyPaint);
                        } else {
                            currentCanvas.drawText(lines.get(i), lineX, cursorY, bodyPaint);
                        }
                    }
                    cursorY += lineLeading;
                    isPageEmpty = false;
                }
            }
        }

        private void drawJustifiedLine(String line, float x, float y, float targetWidth, Paint paint) {
            if (currentCanvas == null || line == null || line.isEmpty()) return;
            String trimmed = line.trim();
            String[] words = trimmed.split("\\s+");
            if (words.length <= 1) {
                currentCanvas.drawText(trimmed, x, y, paint);
                return;
            }

            float naturalW = paint.measureText(trimmed);
            if (naturalW < targetWidth * 0.68f || naturalW >= targetWidth) {
                currentCanvas.drawText(trimmed, x, y, paint);
                return;
            }

            float wordsOnlyW = 0f;
            for (String w : words) wordsOnlyW += paint.measureText(w);
            int gaps = words.length - 1;
            float spaceW = (targetWidth - wordsOnlyW) / (float) gaps;
            float normalSpace = paint.measureText(" ");

            // Evita "rios" tipográficos se a linha tiver poucas palavras longas
            if (spaceW > normalSpace * 2.65f) {
                currentCanvas.drawText(trimmed, x, y, paint);
                return;
            }

            float curX = x;
            for (int i = 0; i < words.length; i++) {
                currentCanvas.drawText(words[i], curX, y, paint);
                curX += paint.measureText(words[i]) + spaceW;
            }
        }

        private List<String> wrapSimple(String text, Paint paint, float maxWidth) {
            return wrapParagraphLines(text == null ? "" : text.replace('\n', ' ').trim(), paint, maxWidth, maxWidth);
        }

        private List<String> wrapDropCapLines(String text, Paint paint, float narrowWidth, float fullWidth, int narrowCount) {
            List<String> out = new ArrayList<>();
            if (text == null || text.isEmpty()) return out;
            String[] words = text.split("\\s+");
            StringBuilder line = new StringBuilder();

            for (String word : words) {
                if (word.isEmpty()) continue;
                float limit = (out.size() < narrowCount) ? narrowWidth : fullWidth;
                if (line.length() == 0) {
                    if (paint.measureText(word) <= limit) {
                        line.append(word);
                    } else {
                        appendHardBrokenWord(word, paint, limit, out, line);
                    }
                } else {
                    String candidate = line + " " + word;
                    if (paint.measureText(candidate) <= limit) {
                        line.append(' ').append(word);
                    } else {
                        out.add(line.toString());
                        line.setLength(0);
                        float nextLimit = (out.size() < narrowCount) ? narrowWidth : fullWidth;
                        if (paint.measureText(word) <= nextLimit) {
                            line.append(word);
                        } else {
                            appendHardBrokenWord(word, paint, nextLimit, out, line);
                        }
                    }
                }
            }
            if (line.length() > 0) out.add(line.toString());
            return out;
        }

        private List<String> wrapParagraphLines(String text, Paint paint, float firstLineMaxW, float otherLinesMaxW) {
            List<String> out = new ArrayList<>();
            if (text == null || text.isEmpty()) return out;

            String[] words = text.split("\\s+");
            StringBuilder line = new StringBuilder();

            for (String word : words) {
                if (word.isEmpty()) continue;
                float limit = out.isEmpty() ? firstLineMaxW : otherLinesMaxW;
                if (line.length() == 0) {
                    if (paint.measureText(word) <= limit) {
                        line.append(word);
                    } else {
                        appendHardBrokenWord(word, paint, limit, out, line);
                    }
                } else {
                    String candidate = line + " " + word;
                    if (paint.measureText(candidate) <= limit) {
                        line.append(' ').append(word);
                    } else {
                        out.add(line.toString());
                        line.setLength(0);
                        float nextLimit = otherLinesMaxW;
                        if (paint.measureText(word) <= nextLimit) {
                            line.append(word);
                        } else {
                            appendHardBrokenWord(word, paint, nextLimit, out, line);
                        }
                    }
                }
            }
            if (line.length() > 0) out.add(line.toString());
            return out;
        }

        private void appendHardBrokenWord(String word, Paint paint, float limit, List<String> out, StringBuilder curLine) {
            int start = 0;
            int len = word.length();
            while (start < len) {
                int count = paint.breakText(word, start, len, true, limit, null);
                if (count <= 0) count = 1;
                String slice = word.substring(start, start + count);
                start += count;
                if (start < len) {
                    out.add(slice);
                } else {
                    curLine.append(slice);
                }
            }
        }

        private String ellipsizeToWidth(String text, Paint paint, float maxWidth) {
            if (text == null || text.isEmpty()) return "";
            if (paint.measureText(text) <= maxWidth) return text;
            String ellipsis = "…";
            float ellW = paint.measureText(ellipsis);
            int count = paint.breakText(text, true, Math.max(10f, maxWidth - ellW), null);
            if (count <= 0) return ellipsis;
            return text.substring(0, count).trim() + ellipsis;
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
            if (paperNoiseTile != null && !paperNoiseTile.isRecycled()) {
                try { paperNoiseTile.recycle(); } catch (Exception ignored) {}
                paperNoiseTile = null;
            }
        }
    }
}

// FIM ToolsEpubToPdfEngine.java

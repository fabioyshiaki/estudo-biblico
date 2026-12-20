package com.fabio.estudobiblico.plugins;

import org.jsoup.Jsoup;
import org.jsoup.nodes.Document;
import org.jsoup.nodes.Element;
import org.jsoup.nodes.Node;
import org.jsoup.nodes.TextNode;
import org.jsoup.parser.Parser;
import org.jsoup.select.Elements;

import java.io.ByteArrayOutputStream;
import java.io.File;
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
import java.util.Set;
import java.util.zip.ZipEntry;
import java.util.zip.ZipFile;

/**
 * Parser DOM completo de EPUB 2 / EPUB 3 usando Jsoup.
 * Preserva a estrutura semântica e toda a formatação inline (negrito, itálico, sobrescrito,
 * subscrito, sublinhado, tachado, código, citações, listas ordenadas/não ordenadas, tabelas,
 * legendas, notas de rodapé, imagens e alinhamentos), sem nunca perder texto em <div> aninhados.
 */
final class EpubDomParser {

    private static final int MAX_HTML_BYTES = 5 * 1024 * 1024;

    private EpubDomParser() {}

    static final class InlineStyle {
        boolean bold;
        boolean italic;
        boolean underline;
        boolean strike;
        boolean sup;
        boolean sub;
        boolean code;
        boolean small;

        InlineStyle copy() {
            InlineStyle s = new InlineStyle();
            s.bold = this.bold;
            s.italic = this.italic;
            s.underline = this.underline;
            s.strike = this.strike;
            s.sup = this.sup;
            s.sub = this.sub;
            s.code = this.code;
            s.small = this.small;
            return s;
        }

        boolean sameAs(InlineStyle o) {
            if (o == null) return false;
            return bold == o.bold && italic == o.italic && underline == o.underline
                && strike == o.strike && sup == o.sup && sub == o.sub
                && code == o.code && small == o.small;
        }
    }

    static final class TextRun {
        final String text;
        final InlineStyle style;

        TextRun(String text, InlineStyle style) {
            this.text = text != null ? text : "";
            this.style = style != null ? style.copy() : new InlineStyle();
        }
    }

    enum TextAlign {
        INHERIT, LEFT, CENTER, RIGHT, JUSTIFY
    }

    private static final class ManifestItem {
        String id = "";
        String href = "";
        String mediaType = "";
        String properties = "";
    }

    static ToolsEpubToPdfEngine.ParsedBook parse(
        ZipFile zip,
        String fallbackFileName,
        boolean includeImages
    ) throws Exception {
        ToolsEpubToPdfEngine.ParsedBook book = new ToolsEpubToPdfEngine.ParsedBook();

        String opfPath = findOpfPath(zip);
        String opfDir = getParentDir(opfPath);
        String opfXml = "";
        if (opfPath != null) {
            ZipEntry opfEntry = findZipEntryCaseInsensitive(zip, opfPath);
            if (opfEntry != null) {
                opfXml = readZipEntryUtf8(zip, opfEntry, 2 * 1024 * 1024);
            }
        }

        Document opfDoc = parseXmlSafely(opfXml);

        book.title = firstNonEmptyText(opfDoc, "dc|title, title");
        if (book.title.isEmpty()) {
            book.title = stripExtension(fallbackFileName);
        }
        book.author = firstNonEmptyText(opfDoc, "dc|creator, creator");
        book.publisher = firstNonEmptyText(opfDoc, "dc|publisher, publisher");
        book.language = firstNonEmptyText(opfDoc, "dc|language, language");

        String coverMetaId = "";
        for (Element meta : opfDoc.select("meta")) {
            if ("cover".equalsIgnoreCase(meta.attr("name").trim())) {
                String c = meta.attr("content").trim();
                if (!c.isEmpty()) {
                    coverMetaId = c;
                    break;
                }
            }
        }

        Map<String, ManifestItem> manifestById = new HashMap<>();
        List<ManifestItem> manifestAll = new ArrayList<>();
        String ncxPath = "";
        String navPath = "";

        for (Element itemEl : opfDoc.select("manifest > item, item")) {
            ManifestItem it = new ManifestItem();
            it.id = itemEl.attr("id").trim();
            it.href = decodeHref(itemEl.attr("href").trim());
            it.mediaType = itemEl.attr("media-type").trim().toLowerCase(Locale.ROOT);
            it.properties = itemEl.attr("properties").trim().toLowerCase(Locale.ROOT);
            if (!it.id.isEmpty() && !manifestById.containsKey(it.id)) {
                manifestById.put(it.id, it);
            }
            if (!it.href.isEmpty()) {
                manifestAll.add(it);
            }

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

        if (book.coverZipPath.isEmpty() && !coverMetaId.isEmpty()) {
            ManifestItem covItem = manifestById.get(coverMetaId);
            if (covItem != null && !covItem.href.isEmpty()) {
                book.coverZipPath = resolveZipPath(opfDir, covItem.href);
            }
        }
        if (book.coverZipPath.isEmpty()) {
            book.coverZipPath = findFallbackCoverInZip(zip);
        }

        Map<String, String> tocTitlesByPath = new HashMap<>();
        if (!ncxPath.isEmpty()) {
            parseNcxTitles(zip, ncxPath, tocTitlesByPath);
        }
        if (!navPath.isEmpty()) {
            parseNavTitles(zip, navPath, tocTitlesByPath);
        }

        List<String> spinePaths = new ArrayList<>();
        Set<String> seenPaths = new HashSet<>();
        for (Element refEl : opfDoc.select("spine > itemref, itemref")) {
            String idref = refEl.attr("idref").trim();
            String linear = refEl.attr("linear").trim().toLowerCase(Locale.ROOT);
            if ("no".equals(linear)) continue;
            ManifestItem mi = manifestById.get(idref);
            if (mi == null || mi.href.isEmpty()) continue;
            String resolved = resolveZipPath(opfDir, mi.href);
            if (resolved.equalsIgnoreCase(navPath)) continue;
            if (seenPaths.add(resolved.toLowerCase(Locale.ROOT))) {
                spinePaths.add(resolved);
            }
        }

        if (spinePaths.isEmpty()) {
            for (ManifestItem mi : manifestAll) {
                String low = mi.href.toLowerCase(Locale.ROOT);
                if (mi.mediaType.contains("html") || low.endsWith(".xhtml") || low.endsWith(".html") || low.endsWith(".htm")) {
                    String resolved = resolveZipPath(opfDir, mi.href);
                    if (resolved.equalsIgnoreCase(navPath)) continue;
                    if (seenPaths.add(resolved.toLowerCase(Locale.ROOT))) {
                        spinePaths.add(resolved);
                    }
                }
            }
        }

        Map<String, String> cssFileCache = new HashMap<>();
        for (int sIdx = 0; sIdx < spinePaths.size(); sIdx++) {
            String entryPath = spinePaths.get(sIdx);
            ZipEntry ze = findZipEntryCaseInsensitive(zip, entryPath);
            if (ze == null) continue;

            String html = readZipEntryUtf8(zip, ze, MAX_HTML_BYTES);
            if (html.trim().isEmpty()) continue;

            String tocTitle = lookupTocTitle(tocTitlesByPath, entryPath);
            ToolsEpubToPdfEngine.ParsedChapter ch = parseHtmlChapter(
                zip,
                html,
                entryPath,
                tocTitle,
                book.coverZipPath,
                includeImages,
                sIdx == 0,
                cssFileCache
            );
            if (ch == null || ch.blocks.isEmpty()) continue;

            // Ignora folha de capa HTML isolada sem texto real para não duplicar a capa
            if (sIdx == 0 && ch.wordCount < 12 && isCoverLikePath(entryPath, tocTitle)) {
                continue;
            }

            // Nunca inventa "Capítulo N" para seções pré-textuais/anônimas!
            // Só mostra banner de capítulo se houver título explícito e não for front-matter puro.
            boolean hasRealTitle = !ch.title.isEmpty();
            boolean isFrontMatterOnly = isFrontOrBackMatterTitle(ch.title, entryPath)
                && !ch.hadHeadingTagInHtml;
            ch.includeInToc = hasRealTitle && !isCoverLikePath(entryPath, ch.title);
            ch.renderChapterBanner = hasRealTitle && !isFrontMatterOnly;

            book.chapters.add(ch);
            book.totalWords += ch.wordCount;
        }

        return book;
    }

    private static boolean isFrontOrBackMatterTitle(String title, String path) {
        String t = title == null ? "" : title.trim().toLowerCase(Locale.ROOT);
        String p = path == null ? "" : path.trim().toLowerCase(Locale.ROOT);
        if (t.equals("cover") || t.equals("capa") || t.equals("title") || t.equals("title page")
            || t.equals("half title") || t.equals("copyright") || t.equals("colophon")
            || t.equals("dedication") || t.equals("dedicatória") || t.equals("epigraph")
            || t.equals("back") || t.equals("back cover") || t.equals("newsletter")
            || t.equals("praise") || t.equals("endorsements")) {
            return true;
        }
        return p.contains("cover") || p.contains("title") || p.contains("copy")
            || p.contains("dedic") || p.contains("praise") || p.contains("endorse")
            || p.contains("newsletter") || p.contains("front") || p.contains("back");
    }

    private static ToolsEpubToPdfEngine.ParsedChapter parseHtmlChapter(
        ZipFile zip,
        String rawHtml,
        String entryPath,
        String tocTitle,
        String coverZipPath,
        boolean includeImages,
        boolean isFirstSpineItem,
        Map<String, String> cssFileCache
    ) {
        Document doc = Jsoup.parse(rawHtml);
        String entryDir = getParentDir(entryPath);

        // Carrega TODAS as folhas de estilo externas (<link rel="stylesheet">) e <style> inline ANTES de removê-las
        EpubCssRules cssRules = EpubCssRules.loadForDocument(zip, doc, entryDir, cssFileCache);

        doc.select("script, style, head, link, meta, noscript, audio, video, form, input, button").remove();

        Element body = doc.body();
        if (body == null) return null;

        ToolsEpubToPdfEngine.ParsedChapter chapter = new ToolsEpubToPdfEngine.ParsedChapter();
        chapter.zipPath = entryPath;
        chapter.title = normalizeSpaces(tocTitle);

        ParseContext ctx = new ParseContext(
            chapter, entryDir, coverZipPath, includeImages, isFirstSpineItem, cssRules
        );
        walkBlockChildren(body, ctx, TextAlign.INHERIT, 0);

        return chapter;
    }

    private static final class ParseContext {
        final ToolsEpubToPdfEngine.ParsedChapter chapter;
        final String entryDir;
        final String coverZipPath;
        final boolean includeImages;
        final boolean isFirstSpineItem;
        final EpubCssRules cssRules;

        ParseContext(
            ToolsEpubToPdfEngine.ParsedChapter chapter,
            String entryDir,
            String coverZipPath,
            boolean includeImages,
            boolean isFirstSpineItem,
            EpubCssRules cssRules
        ) {
            this.chapter = chapter;
            this.entryDir = entryDir;
            this.coverZipPath = coverZipPath != null ? coverZipPath : "";
            this.includeImages = includeImages;
            this.isFirstSpineItem = isFirstSpineItem;
            this.cssRules = cssRules != null ? cssRules : new EpubCssRules();
        }
    }

    private static void walkBlockChildren(
        Element container,
        ParseContext ctx,
        TextAlign inheritedAlign,
        int listDepth
    ) {
        List<Node> pendingInline = new ArrayList<>();

        for (Node child : container.childNodes()) {
            if (child instanceof Element) {
                Element el = (Element) child;
                if (isHiddenElement(el, ctx.cssRules)) continue;

                String tag = el.tagName().toLowerCase(Locale.ROOT);
                if (isBlockElement(tag)) {
                    flushInlineNodesAsParagraph(pendingInline, ctx, inheritedAlign);
                    handleBlockElement(el, tag, ctx, inheritedAlign, listDepth);
                } else {
                    pendingInline.add(el);
                }
            } else if (child instanceof TextNode) {
                String txt = ((TextNode) child).text();
                if (!txt.trim().isEmpty() || !pendingInline.isEmpty()) {
                    pendingInline.add(child);
                }
            }
        }

        flushInlineNodesAsParagraph(pendingInline, ctx, inheritedAlign);
    }

    private static void handleBlockElement(
        Element el,
        String tag,
        ParseContext ctx,
        TextAlign inheritedAlign,
        int listDepth
    ) {
        EpubCssRules.RuleStyle blockCss = ctx.cssRules.resolveForElement(el);
        TextAlign align = resolveElementAlign(el, inheritedAlign, blockCss);

        if ("hr".equals(tag)) {
            ctx.chapter.blocks.add(new ToolsEpubToPdfEngine.ContentBlock(
                ToolsEpubToPdfEngine.BlockType.HR, "* * *", ""
            ));
            return;
        }

        if ("img".equals(tag) || "svg".equals(tag)) {
            addImageElement(el, tag, ctx, "");
            return;
        }

        if ("figure".equals(tag)) {
            Element imgEl = el.selectFirst("img, svg");
            Element capEl = el.selectFirst("figcaption");
            String capText = capEl != null ? normalizeSpaces(capEl.text()) : "";
            if (imgEl != null) {
                addImageElement(imgEl, imgEl.tagName().toLowerCase(Locale.ROOT), ctx, capText);
                return;
            }
            walkBlockChildren(el, ctx, align, listDepth);
            return;
        }

        if ("figcaption".equals(tag)) {
            List<TextRun> runs = collectInlineRuns(el, new InlineStyle(), ctx.cssRules);
            String plain = runsToPlainText(runs);
            if (!plain.isEmpty()) {
                ToolsEpubToPdfEngine.ContentBlock blk = new ToolsEpubToPdfEngine.ContentBlock(
                    ToolsEpubToPdfEngine.BlockType.CAPTION, plain, "", runs, TextAlign.CENTER
                );
                ctx.chapter.blocks.add(blk);
                ctx.chapter.wordCount += countWords(plain);
            }
            return;
        }

        if ("table".equals(tag)) {
            addTableElement(el, ctx);
            return;
        }

        if ("pre".equals(tag)) {
            String rawCode = el.text();
            if (rawCode != null && !rawCode.trim().isEmpty()) {
                ToolsEpubToPdfEngine.ContentBlock blk = new ToolsEpubToPdfEngine.ContentBlock(
                    ToolsEpubToPdfEngine.BlockType.CODE_BLOCK, rawCode.replace("\r\n", "\n").trim(), ""
                );
                ctx.chapter.blocks.add(blk);
                ctx.chapter.wordCount += countWords(blk.text);
            }
            return;
        }

        if ("ul".equals(tag) || "ol".equals(tag)) {
            boolean ordered = "ol".equals(tag);
            int idx = 1;
            String startAttr = el.attr("start").trim();
            if (ordered && !startAttr.isEmpty()) {
                try { idx = Math.max(1, Integer.parseInt(startAttr)); } catch (Exception ignored) {}
            }
            for (Element child : el.children()) {
                if ("li".equalsIgnoreCase(child.tagName())) {
                    String marker = ordered ? (idx + ".") : "•";
                    addListItem(child, ctx, marker, listDepth + 1, align);
                    idx++;
                }
            }
            return;
        }

        if ("li".equals(tag)) {
            addListItem(el, ctx, "•", Math.max(1, listDepth), align);
            return;
        }

        if ("blockquote".equals(tag)) {
            // Se tiver vários parágrafos internos, preserva cada um como BLOCKQUOTE
            if (hasDirectBlockChildren(el)) {
                for (Element sub : el.children()) {
                    if (isHiddenElement(sub, ctx.cssRules)) continue;
                    EpubCssRules.RuleStyle subCss = ctx.cssRules.resolveForElement(sub);
                    List<TextRun> runs = collectInlineRuns(sub, new InlineStyle(), ctx.cssRules);
                    String plain = runsToPlainText(runs);
                    if (!plain.isEmpty()) {
                        ToolsEpubToPdfEngine.ContentBlock blk = new ToolsEpubToPdfEngine.ContentBlock(
                            ToolsEpubToPdfEngine.BlockType.BLOCKQUOTE, plain, "", runs,
                            resolveElementAlign(sub, align, subCss)
                        );
                        applyBlockCssMetrics(blk, subCss);
                        ctx.chapter.blocks.add(blk);
                        ctx.chapter.wordCount += countWords(plain);
                    }
                }
            } else {
                List<TextRun> runs = collectInlineRuns(el, new InlineStyle(), ctx.cssRules);
                String plain = runsToPlainText(runs);
                if (!plain.isEmpty()) {
                    ToolsEpubToPdfEngine.ContentBlock blk = new ToolsEpubToPdfEngine.ContentBlock(
                        ToolsEpubToPdfEngine.BlockType.BLOCKQUOTE, plain, "", runs, align
                    );
                    applyBlockCssMetrics(blk, blockCss);
                    ctx.chapter.blocks.add(blk);
                    ctx.chapter.wordCount += countWords(plain);
                }
            }
            return;
        }

        if ("aside".equals(tag) && isFootnoteElement(el)) {
            List<TextRun> runs = collectInlineRuns(el, new InlineStyle(), ctx.cssRules);
            String plain = runsToPlainText(runs);
            if (!plain.isEmpty()) {
                ToolsEpubToPdfEngine.ContentBlock blk = new ToolsEpubToPdfEngine.ContentBlock(
                    ToolsEpubToPdfEngine.BlockType.FOOTNOTE, plain, "", runs, TextAlign.LEFT
                );
                ctx.chapter.blocks.add(blk);
                ctx.chapter.wordCount += countWords(plain);
            }
            return;
        }

        if ("h1".equals(tag) || "h2".equals(tag) || "h3".equals(tag) || "h4".equals(tag) || "h5".equals(tag) || "h6".equals(tag)) {
            List<TextRun> runs = collectInlineRuns(el, new InlineStyle(), ctx.cssRules);
            String plain = runsToPlainText(runs);
            if (plain.isEmpty()) return;

            ToolsEpubToPdfEngine.BlockType bType;
            if ("h1".equals(tag)) {
                bType = ToolsEpubToPdfEngine.BlockType.H1;
                if (ctx.chapter.title.isEmpty()) ctx.chapter.title = plain;
                if (ctx.chapter.blocks.isEmpty()) ctx.chapter.hadHeadingTagInHtml = true;
            } else if ("h2".equals(tag)) {
                bType = ToolsEpubToPdfEngine.BlockType.H2;
                if (ctx.chapter.title.isEmpty() && ctx.chapter.blocks.isEmpty()) {
                    ctx.chapter.title = plain;
                    ctx.chapter.hadHeadingTagInHtml = true;
                }
            } else {
                bType = ToolsEpubToPdfEngine.BlockType.H3;
            }

            // Evita duplicar o título do capítulo se o primeiro H1/H2 for idêntico ao título do TOC
            if ((bType == ToolsEpubToPdfEngine.BlockType.H1 || bType == ToolsEpubToPdfEngine.BlockType.H2)
                && ctx.chapter.blocks.isEmpty()
                && !ctx.chapter.title.isEmpty()
                && normalizeTitleCompare(plain).equals(normalizeTitleCompare(ctx.chapter.title))) {
                ctx.chapter.hadHeadingTagInHtml = true;
                return;
            }

            ToolsEpubToPdfEngine.ContentBlock blk = new ToolsEpubToPdfEngine.ContentBlock(
                bType, plain, "", runs, align
            );
            ctx.chapter.blocks.add(blk);
            ctx.chapter.wordCount += countWords(plain);
            return;
        }

        // Containers estruturais (div, section, article, main, header, footer, dl, dt, dd...)
        if ("div".equals(tag) || "section".equals(tag) || "article".equals(tag) || "main".equals(tag)
            || "header".equals(tag) || "footer".equals(tag) || "aside".equals(tag)
            || "dl".equals(tag) || "nav".equals(tag)) {
            if (hasDirectBlockChildren(el)) {
                walkBlockChildren(el, ctx, align, listDepth);
                return;
            }
        }

        // Parágrafo ou bloco folha (<p>, <div> folha, <dt>, <dd>)
        // Verifica se contém apenas uma imagem (com ou sem legenda curta)
        if (ctx.includeImages) {
            Element onlyImg = el.selectFirst("img, svg");
            if (onlyImg != null) {
                String textWithoutImg = normalizeSpaces(el.text());
                if (textWithoutImg.length() < 8) {
                    addImageElement(onlyImg, onlyImg.tagName().toLowerCase(Locale.ROOT), ctx, "");
                    return;
                }
            }
        }

        InlineStyle baseStyle = extractElementInlineStyle(el, new InlineStyle(), ctx.cssRules);
        if ("dt".equals(tag)) baseStyle.bold = true;
        List<TextRun> runs = collectInlineRuns(el, baseStyle, ctx.cssRules);
        String plain = runsToPlainText(runs);
        if (plain.isEmpty()) return;

        ToolsEpubToPdfEngine.BlockType type = isFootnoteElement(el)
            ? ToolsEpubToPdfEngine.BlockType.FOOTNOTE
            : ToolsEpubToPdfEngine.BlockType.PARAGRAPH;

        ToolsEpubToPdfEngine.ContentBlock blk = new ToolsEpubToPdfEngine.ContentBlock(
            type, plain, "", runs, align
        );
        applyBlockCssMetrics(blk, blockCss);
        ctx.chapter.blocks.add(blk);
        ctx.chapter.wordCount += countWords(plain);
    }

    private static void applyBlockCssMetrics(ToolsEpubToPdfEngine.ContentBlock blk, EpubCssRules.RuleStyle css) {
        if (blk == null || css == null) return;
        if (Boolean.TRUE.equals(css.noIndent)) blk.noIndent = true;
        if (Boolean.TRUE.equals(css.forceIndent)) blk.forceIndent = true;
        if (css.leftIndentPt > 0f) blk.leftMarginPt = css.leftIndentPt;
    }

    private static void addListItem(
        Element li,
        ParseContext ctx,
        String marker,
        int depth,
        TextAlign inheritedAlign
    ) {
        // Extrai apenas o conteúdo direto do <li> (deixando <ul>/<ol> aninhados para depois)
        List<Node> directInline = new ArrayList<>();
        List<Element> nestedLists = new ArrayList<>();
        for (Node child : li.childNodes()) {
            if (child instanceof Element) {
                Element cel = (Element) child;
                String ct = cel.tagName().toLowerCase(Locale.ROOT);
                if ("ul".equals(ct) || "ol".equals(ct)) {
                    nestedLists.add(cel);
                    continue;
                }
            }
            directInline.add(child);
        }

        List<TextRun> runs = new ArrayList<>();
        InlineStyle st = extractElementInlineStyle(li, new InlineStyle(), ctx.cssRules);
        for (Node n : directInline) {
            collectInlineFromNode(n, st, runs, ctx.cssRules);
        }
        runs = compactRuns(runs);
        String plain = runsToPlainText(runs);
        if (!plain.isEmpty()) {
            ToolsEpubToPdfEngine.ContentBlock blk = new ToolsEpubToPdfEngine.ContentBlock(
                ToolsEpubToPdfEngine.BlockType.LIST_ITEM, plain, "", runs, inheritedAlign
            );
            blk.listMarker = marker;
            blk.listDepth = Math.max(1, Math.min(4, depth));
            ctx.chapter.blocks.add(blk);
            ctx.chapter.wordCount += countWords(plain);
        }

        for (Element nested : nestedLists) {
            handleBlockElement(nested, nested.tagName().toLowerCase(Locale.ROOT), ctx, inheritedAlign, depth);
        }
    }

    private static void addTableElement(Element table, ParseContext ctx) {
        List<List<String>> rows = new ArrayList<>();
        boolean hasHeader = false;
        Elements trs = table.select("tr");
        for (int r = 0; r < trs.size(); r++) {
            Element tr = trs.get(r);
            Elements cells = tr.select("> th, > td");
            if (cells.isEmpty()) continue;
            List<String> rowVals = new ArrayList<>();
            boolean rowHasTh = false;
            for (Element cell : cells) {
                if ("th".equalsIgnoreCase(cell.tagName())) rowHasTh = true;
                rowVals.add(normalizeSpaces(cell.text()));
            }
            if (r == 0 && (rowHasTh || tr.parent() != null && "thead".equalsIgnoreCase(tr.parent().tagName()))) {
                hasHeader = true;
            }
            rows.add(rowVals);
        }

        if (rows.isEmpty()) return;

        StringBuilder plainSummary = new StringBuilder();
        for (List<String> row : rows) {
            for (int c = 0; c < row.size(); c++) {
                if (c > 0) plainSummary.append(" | ");
                plainSummary.append(row.get(c));
            }
            plainSummary.append('\n');
        }

        ToolsEpubToPdfEngine.ContentBlock blk = new ToolsEpubToPdfEngine.ContentBlock(
            ToolsEpubToPdfEngine.BlockType.TABLE, plainSummary.toString().trim(), ""
        );
        blk.tableRows = rows;
        blk.tableHasHeader = hasHeader;
        ctx.chapter.blocks.add(blk);
        ctx.chapter.wordCount += countWords(blk.text);
    }

    private static void addImageElement(Element el, String tag, ParseContext ctx, String captionText) {
        if (!ctx.includeImages) return;
        String href = "";
        if ("img".equals(tag)) {
            href = decodeHref(el.attr("src").trim());
        } else if ("svg".equals(tag)) {
            Element imgChild = el.selectFirst("image");
            if (imgChild != null) {
                href = decodeHref(imgChild.attr("xlink:href").trim());
                if (href.isEmpty()) href = decodeHref(imgChild.attr("href").trim());
            }
        }
        if (href.isEmpty() || href.startsWith("data:") || href.startsWith("http://") || href.startsWith("https://")) {
            return;
        }
        String resolved = resolveZipPath(ctx.entryDir, href);
        if (resolved.isEmpty()) return;
        if (ctx.isFirstSpineItem && resolved.equalsIgnoreCase(ctx.coverZipPath)) {
            return;
        }

        ToolsEpubToPdfEngine.ContentBlock blk = new ToolsEpubToPdfEngine.ContentBlock(
            ToolsEpubToPdfEngine.BlockType.IMAGE, captionText != null ? captionText : "", resolved
        );
        ctx.chapter.blocks.add(blk);
    }

    private static void flushInlineNodesAsParagraph(
        List<Node> pendingInline,
        ParseContext ctx,
        TextAlign align
    ) {
        if (pendingInline.isEmpty()) return;
        List<TextRun> runs = new ArrayList<>();
        InlineStyle st = new InlineStyle();
        for (Node n : pendingInline) {
            collectInlineFromNode(n, st, runs, ctx.cssRules);
        }
        pendingInline.clear();
        runs = compactRuns(runs);
        String plain = runsToPlainText(runs);
        if (plain.isEmpty()) return;

        ToolsEpubToPdfEngine.ContentBlock blk = new ToolsEpubToPdfEngine.ContentBlock(
            ToolsEpubToPdfEngine.BlockType.PARAGRAPH, plain, "", runs, align
        );
        ctx.chapter.blocks.add(blk);
        ctx.chapter.wordCount += countWords(plain);
    }

    private static List<TextRun> collectInlineRuns(Element el, InlineStyle baseStyle, EpubCssRules cssRules) {
        List<TextRun> runs = new ArrayList<>();
        InlineStyle st = extractElementInlineStyle(el, baseStyle, cssRules);
        for (Node child : el.childNodes()) {
            collectInlineFromNode(child, st, runs, cssRules);
        }
        return compactRuns(runs);
    }

    private static void collectInlineFromNode(Node node, InlineStyle inherited, List<TextRun> out, EpubCssRules cssRules) {
        if (node instanceof TextNode) {
            String raw = ((TextNode) node).text();
            if (raw == null || raw.isEmpty()) return;
            // Preserva espaços não-quebráveis (\u00A0) convertendo apenas tabs/quebras/múltiplos espaços comuns
            String norm = raw.replaceAll("[\\r\\n\\t ]+", " ");
            if (!norm.isEmpty()) {
                out.add(new TextRun(norm, inherited));
            }
            return;
        }
        if (node instanceof Element) {
            Element el = (Element) node;
            if (isHiddenElement(el, cssRules)) return;
            String tag = el.tagName().toLowerCase(Locale.ROOT);
            if ("br".equals(tag)) {
                out.add(new TextRun("\n", inherited));
                return;
            }
            if ("img".equals(tag) || "svg".equals(tag)) return;

            InlineStyle next = extractElementInlineStyle(el, inherited, cssRules);
            for (Node child : el.childNodes()) {
                collectInlineFromNode(child, next, out, cssRules);
            }
        }
    }

    private static InlineStyle extractElementInlineStyle(Element el, InlineStyle base, EpubCssRules cssRules) {
        InlineStyle st = base != null ? base.copy() : new InlineStyle();
        String tag = el.tagName().toLowerCase(Locale.ROOT);
        if ("b".equals(tag) || "strong".equals(tag)) st.bold = true;
        else if ("i".equals(tag) || "em".equals(tag) || "cite".equals(tag) || "dfn".equals(tag)) st.italic = true;
        else if ("u".equals(tag) || "ins".equals(tag)) st.underline = true;
        else if ("s".equals(tag) || "del".equals(tag) || "strike".equals(tag)) st.strike = true;
        else if ("sup".equals(tag)) st.sup = true;
        else if ("sub".equals(tag)) st.sub = true;
        else if ("code".equals(tag) || "kbd".equals(tag) || "samp".equals(tag) || "tt".equals(tag)) st.code = true;
        else if ("small".equals(tag)) st.small = true;

        // Aplica regras do CSS externo (.css do EPUB) + <style> + inline style=""
        if (cssRules != null) {
            EpubCssRules.RuleStyle rs = cssRules.resolveForElement(el);
            if (rs.bold != null) st.bold = rs.bold;
            if (rs.italic != null) st.italic = rs.italic;
            if (rs.underline != null) st.underline = rs.underline;
            if (rs.strike != null) st.strike = rs.strike;
            if (rs.sup != null) st.sup = rs.sup;
            if (rs.sub != null) st.sub = rs.sub;
            if (rs.small != null) st.small = rs.small;
        }

        // Heurística auxiliar para nomes de classes clássicos quando sem CSS explícito
        String cls = el.className().toLowerCase(Locale.ROOT);
        if (!cls.isEmpty()) {
            for (String tok : cls.split("\\s+")) {
                if (tok.equals("italic") || tok.equals("italico") || tok.equals("ital") || tok.equals("em") || tok.equals("i")) {
                    st.italic = true;
                }
                if (tok.equals("bold") || tok.equals("negrito") || tok.equals("strong") || tok.equals("b")) {
                    st.bold = true;
                }
                if (tok.equals("superscript") || tok.equals("sup")) {
                    st.sup = true;
                }
            }
        }
        return st;
    }

    private static List<TextRun> compactRuns(List<TextRun> raw) {
        List<TextRun> out = new ArrayList<>();
        for (TextRun r : raw) {
            if (r == null || r.text.isEmpty()) continue;
            if (!out.isEmpty()) {
                TextRun prev = out.get(out.size() - 1);
                if (prev.style.sameAs(r.style) && !"\n".equals(prev.text) && !"\n".equals(r.text)) {
                    String merged = prev.text + r.text;
                    merged = merged.replaceAll(" {2,}", " ");
                    out.set(out.size() - 1, new TextRun(merged, prev.style));
                    continue;
                }
            }
            out.add(r);
        }
        // Remove espaços soltos nas pontas do bloco
        while (!out.isEmpty() && out.get(0).text.replace('\u00A0', ' ').trim().isEmpty()) {
            out.remove(0);
        }
        while (!out.isEmpty() && out.get(out.size() - 1).text.replace('\u00A0', ' ').trim().isEmpty()) {
            out.remove(out.size() - 1);
        }
        if (!out.isEmpty()) {
            TextRun first = out.get(0);
            String trimmedL = first.text.replaceAll("^ +", "");
            if (!trimmedL.equals(first.text)) out.set(0, new TextRun(trimmedL, first.style));
            TextRun last = out.get(out.size() - 1);
            String trimmedR = last.text.replaceAll(" +$", "");
            if (!trimmedR.equals(last.text)) out.set(out.size() - 1, new TextRun(trimmedR, last.style));
        }
        return out;
    }

    private static String runsToPlainText(List<TextRun> runs) {
        if (runs == null || runs.isEmpty()) return "";
        StringBuilder sb = new StringBuilder();
        for (TextRun r : runs) {
            sb.append(r.text);
        }
        return sb.toString().replace('\u00A0', ' ').replaceAll("[ \\t]+", " ").trim();
    }

    private static boolean isBlockElement(String tag) {
        switch (tag) {
            case "p":
            case "div":
            case "section":
            case "article":
            case "main":
            case "header":
            case "footer":
            case "aside":
            case "nav":
            case "h1":
            case "h2":
            case "h3":
            case "h4":
            case "h5":
            case "h6":
            case "blockquote":
            case "ul":
            case "ol":
            case "li":
            case "dl":
            case "dt":
            case "dd":
            case "table":
            case "pre":
            case "figure":
            case "figcaption":
            case "hr":
            case "img":
            case "svg":
                return true;
            default:
                return false;
        }
    }

    private static boolean hasDirectBlockChildren(Element el) {
        for (Element child : el.children()) {
            String ct = child.tagName().toLowerCase(Locale.ROOT);
            if (isBlockElement(ct) && !"img".equals(ct) && !"svg".equals(ct)) {
                return true;
            }
        }
        return false;
    }

    private static boolean isHiddenElement(Element el, EpubCssRules cssRules) {
        if (el.hasAttr("hidden")) return true;
        String st = el.attr("style").toLowerCase(Locale.ROOT).replace(" ", "");
        if (st.contains("display:none") || st.contains("visibility:hidden")) return true;
        if (cssRules != null) {
            EpubCssRules.RuleStyle rs = cssRules.resolveForElement(el);
            if (Boolean.TRUE.equals(rs.hidden)) return true;
        }
        return false;
    }

    private static boolean isFootnoteElement(Element el) {
        String epubType = el.attr("epub:type").toLowerCase(Locale.ROOT);
        if (epubType.contains("footnote") || epubType.contains("endnote") || epubType.contains("rearnote")) {
            return true;
        }
        String cls = el.className().toLowerCase(Locale.ROOT);
        return cls.contains("footnote") || cls.contains("rodape") || cls.contains("nota-rodape");
    }

    private static TextAlign resolveElementAlign(
        Element el,
        TextAlign inherited,
        EpubCssRules.RuleStyle blockCss
    ) {
        if (blockCss != null && blockCss.align != null) {
            return blockCss.align;
        }
        String alignAttr = el.attr("align").toLowerCase(Locale.ROOT).trim();
        if ("center".equals(alignAttr)) return TextAlign.CENTER;
        if ("right".equals(alignAttr)) return TextAlign.RIGHT;
        if ("justify".equals(alignAttr)) return TextAlign.JUSTIFY;
        if ("left".equals(alignAttr)) return TextAlign.LEFT;

        String cls = el.className().toLowerCase(Locale.ROOT).trim();
        if (!cls.isEmpty()) {
            for (String token : cls.split("\\s+")) {
                if (token.equals("center") || token.equals("centered") || token.equals("centrado")
                    || token.equals("epigraph") || token.equals("epigrafe")
                    || token.contains("halftitle") || token.contains("half-title")
                    || token.contains("dedic")) {
                    return TextAlign.CENTER;
                }
                if (token.equals("right") || token.equals("direita") || token.equals("signature") || token.equals("assinatura")) {
                    return TextAlign.RIGHT;
                }
            }
        }
        return inherited;
    }


    // jsoup xmlParser sem teto de profundidade: XML forjado muito aninhado
    // consome heap sem controle (CVE-2026-75140). Rejeita antes do parse.
    private static Document parseXmlSafely(String xml) {
        String safe = xml == null ? "" : xml;
        int depth = 0;
        for (int i = 0; i < safe.length(); i++) {
            if (safe.charAt(i) != '<') continue;
            if (safe.startsWith("<!--", i) || safe.startsWith("<![CDATA[", i) || safe.startsWith("<?", i) || safe.startsWith("<!", i)) continue;
            if (safe.startsWith("</", i)) { depth = Math.max(0, depth - 1); continue; }
            int end = safe.indexOf('>', i);
            if (end < 0) break;
            if (end > i && safe.charAt(end - 1) != '/') {
                depth++;
                if (depth > 200) throw new IllegalArgumentException("XML do EPUB aninhado demais.");
            }
            i = end;
        }
        return Jsoup.parse(safe, "", Parser.xmlParser());
    }

    private static void parseNcxTitles(ZipFile zip, String ncxPath, Map<String, String> out) {
        try {
            ZipEntry ze = findZipEntryCaseInsensitive(zip, ncxPath);
            if (ze == null) return;
            String xml = readZipEntryUtf8(zip, ze, 1024 * 1024);
            String ncxDir = getParentDir(ncxPath);
            Document doc = parseXmlSafely(xml);
            for (Element np : doc.select("navPoint")) {
                Element lbl = np.selectFirst("> navLabel > text, navLabel > text");
                Element content = np.selectFirst("> content, content");
                if (lbl == null || content == null) continue;
                String label = normalizeSpaces(lbl.text());
                String src = decodeHref(content.attr("src"));
                if (label.isEmpty() || src.isEmpty()) continue;
                String resolved = resolveZipPath(ncxDir, src).toLowerCase(Locale.ROOT);
                if (!out.containsKey(resolved)) {
                    out.put(resolved, label);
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
            Document doc = Jsoup.parse(html);
            Elements links = doc.select("nav a[href], a[href]");
            for (Element a : links) {
                String href = decodeHref(a.attr("href"));
                String label = normalizeSpaces(a.text());
                if (href.isEmpty() || label.isEmpty()) continue;
                String resolved = resolveZipPath(navDir, href).toLowerCase(Locale.ROOT);
                if (!out.containsKey(resolved)) {
                    out.put(resolved, label);
                }
            }
        } catch (Exception ignored) {
        }
    }

    private static String firstNonEmptyText(Document doc, String cssQuery) {
        for (Element el : doc.select(cssQuery)) {
            String t = normalizeSpaces(el.text());
            if (!t.isEmpty()) return t;
        }
        return "";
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
            ZipEntry container = findZipEntryCaseInsensitive(zip, "META-INF/container.xml");
            if (container != null) {
                String xml = readZipEntryUtf8(zip, container, 64 * 1024);
                Document d = parseXmlSafely(xml);
                Element rf = d.selectFirst("rootfile[full-path]");
                if (rf != null) {
                    String fp = decodeHref(rf.attr("full-path").trim());
                    if (!fp.isEmpty()) return fp;
                }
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

    static ZipEntry findZipEntryCaseInsensitive(ZipFile zip, String path) {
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

    static String readZipEntryUtf8(ZipFile zip, ZipEntry entry, int maxBytes) throws Exception {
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

    static String decodeHref(String raw) {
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

    static String resolveZipPath(String baseDir, String relativeHref) {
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

    private static String normalizeSpaces(String s) {
        if (s == null || s.isEmpty()) return "";
        return s.replace('\u00A0', ' ').replaceAll("\\s+", " ").trim();
    }

    private static String normalizeTitleCompare(String s) {
        if (s == null) return "";
        return s.toLowerCase(Locale.ROOT).replaceAll("[^\\p{L}\\p{N}]+", " ").trim();
    }

    private static String stripExtension(String name) {
        if (name == null) return "Livro";
        int dot = name.lastIndexOf('.');
        return dot > 0 ? name.substring(0, dot) : name;
    }

    private static int countWords(String text) {
        if (text == null || text.trim().isEmpty()) return 0;
        return text.trim().split("\\s+").length;
    }
}

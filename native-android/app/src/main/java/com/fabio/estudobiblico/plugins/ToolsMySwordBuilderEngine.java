package com.fabio.estudobiblico.plugins;

import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.tom_roush.pdfbox.android.PDFBoxResourceLoader;
import com.tom_roush.pdfbox.io.MemoryUsageSetting;
import com.tom_roush.pdfbox.pdmodel.PDDocument;
import com.tom_roush.pdfbox.text.PDFTextStripper;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.text.Normalizer;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.Date;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Iterator;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.zip.ZipEntry;
import java.util.zip.ZipFile;

/**
 * Motor nativo do Criador de Módulos MySword (Fase 17C).
 * - Gerencia projetos/rascunhos salvos continuamente em disco (EstudoBiblico/Backups/MySwordBuilder).
 * - Importa conteúdo a partir de PDF (PDFBox), EPUB, JSON, CSV/TSV e bancos SQLite (.db/.mybible).
 * - Executa validação dupla (pré-compilação + auditoria SQLite pós-gravação com PRAGMA integrity_check).
 * - Compila módulos SQLite MySword (.bbl.mybible, .cmt.mybible, .dct.mybible e .bok.mybible) de forma atômica.
 */
public final class ToolsMySwordBuilderEngine {

    private static final int MAX_IMPORT_FILE_BYTES = 24 * 1024 * 1024;
    private static final int DEFAULT_IMPORT_LIMIT = 8000;
    private static volatile boolean pdfBoxInitialized = false;

    private static final Pattern RE_BIBLE_REF_LINE = Pattern.compile(
        "^\\s*((?:[1-3]\\s*)?[A-Za-zÀ-ÖØ-öø-ÿ]{2,22})\\.?\\s+(\\d{1,3})\\s*[:.,]\\s*(\\d{1,3})(?:\\s*[-–—]\\s*(\\d{1,3}))?\\s*(?:[-–—:|]\\s*)?(.*)$"
    );
    private static final Pattern RE_BIBLE_CHAP_LINE = Pattern.compile(
        "^\\s*((?:[1-3]\\s*)?[A-Za-zÀ-ÖØ-öø-ÿ]{2,22})\\.?\\s+(?:cap[ií]tulo\\s+|cap\\.?\\s+)?(\\d{1,3})\\s*(?:[-–—:|]\\s*)?(.*)$",
        Pattern.CASE_INSENSITIVE
    );
    private static final Pattern RE_DICT_SPLIT = Pattern.compile(
        "^\\s*([^:\\-–—]{2,80})\\s*(?::|—|–|\\s-\\s)\\s*(.{4,})$"
    );

    private static final Map<String, Integer> BOOK_LOOKUP = buildBookLookupMap();

    private ToolsMySwordBuilderEngine() {}

    // =========================================================================
    // 1. PERSISTÊNCIA CONTÍNUA DE PROJETOS / RASCUNHOS (ESCRITA ATÔMICA)
    // =========================================================================

    public static File getDraftsDir() {
        File dir = new File(AppWorkspaceStorage.getRootDir(), "Backups/MySwordBuilder");
        if (!dir.exists()) {
            dir.mkdirs();
        }
        return dir;
    }

    public static File getStagingDir() {
        File dir = new File(getDraftsDir(), "Staging");
        if (!dir.exists()) {
            dir.mkdirs();
        }
        return dir;
    }

    public static boolean isInsideStagingDir(String rawPath) {
        if (rawPath == null || rawPath.trim().isEmpty()) return false;
        try {
            File f = new File(rawPath.trim()).getCanonicalFile();
            File staging = getStagingDir().getCanonicalFile();
            String fPath = f.getAbsolutePath();
            String sPath = staging.getAbsolutePath();
            return (fPath.equals(sPath) || fPath.startsWith(sPath + File.separator))
                && f.isFile()
                && fPath.toLowerCase(Locale.ROOT).endsWith(".mybible");
        } catch (Exception e) {
            return false;
        }
    }

    public static JSObject listProjects() throws Exception {
        File dir = getDraftsDir();
        File[] files = dir.listFiles();
        List<JSObject> items = new ArrayList<>();

        if (files != null) {
            for (File f : files) {
                if (f == null || !f.isFile()) continue;
                String name = f.getName().toLowerCase(Locale.ROOT);
                if (!name.endsWith(".json") || name.endsWith(".tmp")) continue;

                try {
                    String raw = readFileUtf8(f, MAX_IMPORT_FILE_BYTES);
                    JSONObject obj = new JSONObject(raw);
                    JSONObject meta = obj.optJSONObject("meta");
                    JSONArray entries = obj.optJSONArray("entries");

                    JSObject summary = new JSObject();
                    summary.put("id", obj.optString("id", stripExt(f.getName())));
                    summary.put("kind", normalizeKind(obj.optString("kind", "dictionary")));
                    summary.put("title", meta != null ? meta.optString("title", "") : "");
                    summary.put("abbreviation", meta != null ? meta.optString("abbreviation", "") : "");
                    summary.put("description", meta != null ? meta.optString("description", "") : "");
                    summary.put("language", meta != null ? meta.optString("language", "PT") : "PT");
                    summary.put("entryCount", entries != null ? entries.length() : 0);
                    summary.put("updatedAt", obj.optLong("updatedAt", f.lastModified()));
                    summary.put("createdAt", obj.optLong("createdAt", f.lastModified()));
                    summary.put("lastCompiledPath", obj.optString("lastCompiledPath", ""));
                    summary.put("lastCompiledAt", obj.optLong("lastCompiledAt", 0L));
                    summary.put("sizeBytes", f.length());
                    items.add(summary);
                } catch (Exception ignored) {
                }
            }
        }

        Collections.sort(items, new Comparator<JSObject>() {
            @Override
            public int compare(JSObject a, JSObject b) {
                return Long.compare(b.optLong("updatedAt", 0L), a.optLong("updatedAt", 0L));
            }
        });

        JSArray arr = new JSArray();
        for (JSObject it : items) arr.put(it);

        JSObject ret = new JSObject();
        ret.put("ok", true);
        ret.put("draftsDir", dir.getAbsolutePath());
        ret.put("projects", arr);
        return ret;
    }

    public static JSObject loadProject(String projectId) throws Exception {
        String safeId = sanitizeProjectId(projectId);
        if (safeId.isEmpty()) {
            throw new IllegalArgumentException("ID do projeto inválido.");
        }
        File f = new File(getDraftsDir(), safeId + ".json");
        if (!f.exists() || !f.isFile()) {
            throw new IllegalArgumentException("Projeto não encontrado: " + safeId);
        }

        String raw = readFileUtf8(f, MAX_IMPORT_FILE_BYTES);
        JSObject project = new JSObject(raw);
        JSObject ret = new JSObject();
        ret.put("ok", true);
        ret.put("project", project);
        ret.put("filePath", f.getAbsolutePath());
        return ret;
    }

    public static JSObject saveProject(JSObject project) throws Exception {
        if (project == null) {
            throw new IllegalArgumentException("Dados do projeto não informados.");
        }

        String rawId = project.optString("id", "").trim();
        String safeId = sanitizeProjectId(rawId);
        if (safeId.isEmpty()) {
            safeId = "msproj_" + System.currentTimeMillis();
        }

        long now = System.currentTimeMillis();
        project.put("id", safeId);
        project.put("kind", normalizeKind(project.optString("kind", "dictionary")));
        if (project.optLong("createdAt", 0L) <= 0L) {
            project.put("createdAt", now);
        }
        project.put("updatedAt", now);

        File dir = getDraftsDir();
        File target = new File(dir, safeId + ".json");
        writeFileUtf8Atomically(target, project.toString());

        JSONArray entries = project.optJSONArray("entries");
        JSObject ret = new JSObject();
        ret.put("ok", true);
        ret.put("id", safeId);
        ret.put("updatedAt", now);
        ret.put("entryCount", entries != null ? entries.length() : 0);
        ret.put("filePath", target.getAbsolutePath());
        ret.put("sizeBytes", target.length());
        return ret;
    }

    public static JSObject deleteProject(String projectId) throws Exception {
        String safeId = sanitizeProjectId(projectId);
        if (safeId.isEmpty()) {
            throw new IllegalArgumentException("ID do projeto inválido.");
        }
        File f = new File(getDraftsDir(), safeId + ".json");
        boolean deleted = !f.exists() || f.delete();
        JSObject ret = new JSObject();
        ret.put("ok", deleted);
        ret.put("id", safeId);
        ret.put("deleted", deleted);
        return ret;
    }

    // =========================================================================
    // 2. IMPORTAÇÃO DE FONTES (PDF, EPUB, JSON, CSV/TSV E BANCO SQLITE)
    // =========================================================================

    public static JSObject importFromFile(
        Context ctx,
        String filePath,
        String moduleKind,
        JSObject options
    ) throws Exception {
        File file = new File(filePath == null ? "" : filePath.trim());
        if (!file.exists() || !file.isFile() || !file.canRead()) {
            throw new IllegalArgumentException("Arquivo não encontrado ou sem leitura: " + filePath);
        }

        String kind = normalizeKind(moduleKind);
        String ext = getExtensionLower(file.getName());
        int maxEntries = options != null
            ? Math.max(50, Math.min(40000, options.optInt("maxEntries", DEFAULT_IMPORT_LIMIT)))
            : DEFAULT_IMPORT_LIMIT;
        int pdfStartPage = options != null ? Math.max(1, options.optInt("startPage", 1)) : 1;
        int pdfEndPage = options != null ? Math.max(0, options.optInt("endPage", 0)) : 0;

        if ("epub".equals(ext)) {
            return importFromEpub(file, kind, maxEntries);
        }
        if ("pdf".equals(ext)) {
            return importFromPdf(ctx, file, kind, maxEntries, pdfStartPage, pdfEndPage);
        }
        if ("json".equals(ext)) {
            return importFromJson(file, kind, maxEntries);
        }
        if ("csv".equals(ext) || "tsv".equals(ext) || "txt".equals(ext)) {
            return importFromDelimitedOrText(file, kind, ext, maxEntries);
        }
        if ("db".equals(ext) || "sqlite".equals(ext) || "sqlite3".equals(ext) || "mybible".equals(ext)) {
            return importFromSqlite(file, kind, maxEntries);
        }

        throw new IllegalArgumentException(
            "Formato não suportado para importação: ." + ext + " (use PDF, EPUB, JSON, CSV, TXT ou SQLite/MySword)."
        );
    }

    private static JSObject importFromEpub(File epubFile, String kind, int maxEntries) throws Exception {
        try (ZipFile zip = new ZipFile(epubFile)) {
            ToolsEpubToPdfEngine.ParsedBook book =
                ToolsEpubToPdfEngine.parseEpubStructure(zip, epubFile.getName(), false);

            JSArray entries = new JSArray();
            List<String> notes = new ArrayList<>();
            int detectedRefs = 0;

            if ("bible".equals(kind) || "commentary".equals(kind)) {
                // Tenta extrair entradas por referências bíblicas ao longo dos capítulos
                List<String> allLines = new ArrayList<>();
                for (ToolsEpubToPdfEngine.ParsedChapter ch : book.chapters) {
                    if (!ch.title.isEmpty()) allLines.add(ch.title);
                    for (ToolsEpubToPdfEngine.ContentBlock blk : ch.blocks) {
                        if (!blk.text.isEmpty()) {
                            for (String ln : blk.text.split("\\n")) {
                                if (!ln.trim().isEmpty()) allLines.add(ln.trim());
                            }
                        }
                    }
                }
                detectedRefs = extractScriptureEntriesFromLines(allLines, kind, entries, maxEntries);
                if (detectedRefs == 0) {
                    notes.add("Nenhuma referência bíblica explícita foi detectada automaticamente; os capítulos foram importados em sequência para você revisar.");
                    int idx = 0;
                    for (ToolsEpubToPdfEngine.ParsedChapter ch : book.chapters) {
                        if (entries.length() >= maxEntries) break;
                        String html = chapterBlocksToHtml(ch.blocks);
                        if (html.isEmpty()) continue;
                        idx++;
                        entries.put(makeSequentialFallbackEntry(kind, idx, ch.title, html));
                    }
                }
            } else {
                // Dicionário ou Livro: cada capítulo (ou subtítulo H1/H2 se houver poucos capítulos) vira uma entrada
                for (int i = 0; i < book.chapters.size() && entries.length() < maxEntries; i++) {
                    ToolsEpubToPdfEngine.ParsedChapter ch = book.chapters.get(i);
                    String html = chapterBlocksToHtml(ch.blocks);
                    if (html.isEmpty()) continue;

                    String entryTitle = ch.title.isEmpty() ? ("Seção " + (i + 1)) : ch.title;
                    entries.put(makeTopicOrDictEntry(kind, entryTitle, html, entries.length() + 1));
                }
            }

            JSObject meta = new JSObject();
            meta.put("title", book.title);
            meta.put("author", book.author);
            meta.put("publisher", book.publisher);
            meta.put("language", book.language.isEmpty() ? "PT" : book.language.toUpperCase(Locale.ROOT));

            return buildImportResult("epub", epubFile.getName(), kind, meta, entries, notes, 0);
        }
    }

    private static JSObject importFromPdf(
        Context ctx,
        File pdfFile,
        String kind,
        int maxEntries,
        int reqStartPage,
        int reqEndPage
    ) throws Exception {
        ensurePdfBoxReady(ctx);

        try (PDDocument doc = PDDocument.load(pdfFile, MemoryUsageSetting.setupTempFileOnly())) {
            int totalPages = doc.getNumberOfPages();
            if (totalPages <= 0) {
                throw new IllegalStateException("Este PDF não possui páginas legíveis.");
            }

            int start = Math.max(1, Math.min(totalPages, reqStartPage));
            int end = (reqEndPage > 0) ? Math.min(totalPages, reqEndPage) : Math.min(totalPages, start + 149);
            if (end < start) end = start;

            List<String> notes = new ArrayList<>();
            if (reqEndPage <= 0 && totalPages > end) {
                notes.add("PDF grande (" + totalPages + " páginas): importado o bloco de páginas " + start + " a " + end + ". Você pode importar as páginas seguintes em lotes e ir salvando.");
            }

            PDFTextStripper stripper = new PDFTextStripper();
            stripper.setSortByPosition(true);

            JSArray entries = new JSArray();
            List<String> allLines = new ArrayList<>();
            List<String> pageTexts = new ArrayList<>();

            for (int p = start; p <= end; p++) {
                stripper.setStartPage(p);
                stripper.setEndPage(p);
                String pageRaw = stripper.getText(doc);
                String cleaned = normalizeExtractedText(pageRaw);
                pageTexts.add(cleaned);
                if (!cleaned.isEmpty()) {
                    for (String ln : cleaned.split("\\n")) {
                        if (!ln.trim().isEmpty()) allLines.add(ln.trim());
                    }
                }
            }

            if (allLines.isEmpty()) {
                notes.add("Nenhum texto selecionável foi encontrado neste intervalo do PDF (pode ser um PDF digitalizado apenas com imagens).");
            } else if ("bible".equals(kind) || "commentary".equals(kind)) {
                int found = extractScriptureEntriesFromLines(allLines, kind, entries, maxEntries);
                if (found == 0) {
                    notes.add("Referências bíblicas não detectadas automaticamente; cada página foi importada como rascunho para ajuste.");
                    for (int i = 0; i < pageTexts.size() && entries.length() < maxEntries; i++) {
                        String pt = pageTexts.get(i);
                        if (pt.isEmpty()) continue;
                        int pageNum = start + i;
                        entries.put(makeSequentialFallbackEntry(kind, pageNum, "Página " + pageNum, plainTextToHtml(pt)));
                    }
                }
            } else if ("dictionary".equals(kind)) {
                int dictHits = extractDictionaryEntriesFromLines(allLines, entries, maxEntries);
                if (dictHits == 0) {
                    notes.add("Padrão \"Verbete: definição\" não detectado; páginas importadas como tópicos editáveis.");
                    for (int i = 0; i < pageTexts.size() && entries.length() < maxEntries; i++) {
                        String pt = pageTexts.get(i);
                        if (pt.isEmpty()) continue;
                        int pageNum = start + i;
                        entries.put(makeTopicOrDictEntry(kind, "Página " + pageNum, plainTextToHtml(pt), entries.length() + 1));
                    }
                }
            } else {
                // Livro (.bok): cada página vira seção editável (ou agrupável)
                for (int i = 0; i < pageTexts.size() && entries.length() < maxEntries; i++) {
                    String pt = pageTexts.get(i);
                    if (pt.isEmpty()) continue;
                    int pageNum = start + i;
                    String firstLine = pt.split("\\n")[0].trim();
                    String heading = (firstLine.length() >= 3 && firstLine.length() <= 75)
                        ? firstLine
                        : ("Página " + pageNum);
                    entries.put(makeTopicOrDictEntry(kind, heading, plainTextToHtml(pt), entries.length() + 1));
                }
            }

            JSObject meta = new JSObject();
            String docTitle = "";
            String docAuthor = "";
            try {
                if (doc.getDocumentInformation() != null) {
                    docTitle = safeStr(doc.getDocumentInformation().getTitle());
                    docAuthor = safeStr(doc.getDocumentInformation().getAuthor());
                }
            } catch (Exception ignored) {
            }
            if (docTitle.isEmpty()) docTitle = stripExt(pdfFile.getName());
            meta.put("title", docTitle);
            meta.put("author", docAuthor);
            meta.put("language", "PT");

            return buildImportResult("pdf", pdfFile.getName(), kind, meta, entries, notes, totalPages);
        }
    }

    private static JSObject importFromJson(File jsonFile, String kind, int maxEntries) throws Exception {
        String raw = readFileUtf8(jsonFile, MAX_IMPORT_FILE_BYTES).trim();
        if (raw.isEmpty()) {
            throw new IllegalArgumentException("Arquivo JSON vazio.");
        }

        JSArray entries = new JSArray();
        List<String> notes = new ArrayList<>();
        JSObject meta = new JSObject();
        meta.put("title", stripExt(jsonFile.getName()));

        if (raw.startsWith("[")) {
            JSONArray arr = new JSONArray(raw);
            importJsonArray(arr, kind, entries, maxEntries);
        } else if (raw.startsWith("{")) {
            JSONObject root = new JSONObject(raw);
            if (root.has("meta") && root.optJSONObject("meta") != null) {
                JSONObject m = root.optJSONObject("meta");
                meta.put("title", m.optString("title", meta.optString("title", "")));
                meta.put("abbreviation", m.optString("abbreviation", ""));
                meta.put("description", m.optString("description", ""));
                meta.put("author", m.optString("author", ""));
                meta.put("language", m.optString("language", "PT"));
            }

            JSONArray arr = root.optJSONArray("entries");
            if (arr == null) arr = root.optJSONArray("items");
            if (arr == null) arr = root.optJSONArray("verses");
            if (arr == null) arr = root.optJSONArray("records");
            if (arr == null) arr = root.optJSONArray("data");

            if (arr != null) {
                importJsonArray(arr, kind, entries, maxEntries);
            } else {
                // Mapa chave -> valor (ideal para dicionários ou tópicos)
                Iterator<String> keys = root.keys();
                while (keys.hasNext() && entries.length() < maxEntries) {
                    String k = keys.next();
                    Object val = root.opt(k);
                    if (val instanceof String) {
                        String text = ((String) val).trim();
                        if (!text.isEmpty()) {
                            entries.put(makeTopicOrDictEntry(kind, k.trim(), text, entries.length() + 1));
                        }
                    }
                }
            }
        } else {
            throw new IllegalArgumentException("Estrutura JSON não reconhecida.");
        }

        return buildImportResult("json", jsonFile.getName(), kind, meta, entries, notes, 0);
    }

    private static void importJsonArray(JSONArray arr, String kind, JSArray out, int maxEntries) {
        for (int i = 0; i < arr.length() && out.length() < maxEntries; i++) {
            JSONObject o = arr.optJSONObject(i);
            if (o == null) continue;

            if ("bible".equals(kind)) {
                int b = parseBookFlexible(o.opt("book"), o.opt("Book"), o.opt("livro"));
                int c = optIntAny(o, 1, "chapter", "Chapter", "capitulo", "cap");
                int v = optIntAny(o, 1, "verse", "Verse", "versiculo", "v");
                String txt = optStrAny(o, "scripture", "Scripture", "text", "texto", "data", "content");
                if (b > 0 && !txt.isEmpty()) {
                    JSObject item = new JSObject();
                    item.put("book", b);
                    item.put("chapter", Math.max(1, c));
                    item.put("verse", Math.max(1, v));
                    item.put("text", txt);
                    out.put(item);
                }
            } else if ("commentary".equals(kind)) {
                int b = parseBookFlexible(o.opt("book"), o.opt("Book"), o.opt("livro"));
                int c = optIntAny(o, 1, "chapter", "Chapter", "capitulo", "cap");
                int fv = optIntAny(o, 1, "fromVerse", "FromVerse", "verse", "Verse", "versiculo");
                int tv = optIntAny(o, fv, "toVerse", "ToVerse", "endVerse", "ateVersiculo");
                String txt = optStrAny(o, "data", "Data", "text", "texto", "comment", "content");
                if (b > 0 && !txt.isEmpty()) {
                    JSObject item = new JSObject();
                    item.put("book", b);
                    item.put("chapter", Math.max(0, c));
                    item.put("fromVerse", Math.max(0, fv));
                    item.put("toVerse", Math.max(fv, tv));
                    item.put("text", txt);
                    out.put(item);
                }
            } else {
                String key = optStrAny(o, "word", "Word", "title", "Title", "term", "verbete", "topico", "name");
                String txt = optStrAny(o, "data", "Data", "content", "Content", "text", "texto", "definition", "definicao");
                if (!key.isEmpty() && !txt.isEmpty()) {
                    out.put(makeTopicOrDictEntry(kind, key, txt, out.length() + 1));
                }
            }
        }
    }

    private static JSObject importFromDelimitedOrText(File file, String kind, String ext, int maxEntries) throws Exception {
        String raw = readFileUtf8(file, MAX_IMPORT_FILE_BYTES);
        JSArray entries = new JSArray();
        List<String> notes = new ArrayList<>();
        JSObject meta = new JSObject();
        meta.put("title", stripExt(file.getName()));

        if ("txt".equals(ext)) {
            List<String> lines = new ArrayList<>();
            for (String ln : raw.replace("\r\n", "\n").replace('\r', '\n').split("\\n")) {
                if (!ln.trim().isEmpty()) lines.add(ln.trim());
            }
            if ("bible".equals(kind) || "commentary".equals(kind)) {
                int hits = extractScriptureEntriesFromLines(lines, kind, entries, maxEntries);
                if (hits == 0 && !raw.trim().isEmpty()) {
                    notes.add("Nenhuma referência bíblica detectada no TXT; texto importado como bloco único editável.");
                    entries.put(makeSequentialFallbackEntry(kind, 1, stripExt(file.getName()), plainTextToHtml(raw.trim())));
                }
            } else {
                int hits = extractDictionaryEntriesFromLines(lines, entries, maxEntries);
                if (hits == 0 && !raw.trim().isEmpty()) {
                    entries.put(makeTopicOrDictEntry(kind, stripExt(file.getName()), plainTextToHtml(raw.trim()), 1));
                }
            }
            return buildImportResult("txt", file.getName(), kind, meta, entries, notes, 0);
        }

        // CSV ou TSV
        char delimiter = "tsv".equals(ext) ? '\t' : detectCsvDelimiter(raw);
        List<List<String>> rows = parseCsvRows(raw, delimiter, maxEntries + 2);
        if (rows.isEmpty()) {
            throw new IllegalArgumentException("Arquivo CSV/TSV vazio.");
        }

        Map<String, Integer> headerIdx = detectCsvHeaderIndices(rows.get(0));
        int startRow = headerIdx.isEmpty() ? 0 : 1;

        for (int r = startRow; r < rows.size() && entries.length() < maxEntries; r++) {
            List<String> cols = rows.get(r);
            if (cols.isEmpty()) continue;

            if ("bible".equals(kind)) {
                int bIdx = headerIdx.getOrDefault("book", 0);
                int cIdx = headerIdx.getOrDefault("chapter", 1);
                int vIdx = headerIdx.getOrDefault("verse", 2);
                int tIdx = headerIdx.getOrDefault("text", 3);
                int b = parseBookFlexible(getCol(cols, bIdx));
                int c = parseIntSafe(getCol(cols, cIdx), 1);
                int v = parseIntSafe(getCol(cols, vIdx), 1);
                String txt = getCol(cols, tIdx).trim();
                if (b > 0 && !txt.isEmpty()) {
                    JSObject item = new JSObject();
                    item.put("book", b);
                    item.put("chapter", Math.max(1, c));
                    item.put("verse", Math.max(1, v));
                    item.put("text", txt);
                    entries.put(item);
                }
            } else if ("commentary".equals(kind)) {
                int bIdx = headerIdx.getOrDefault("book", 0);
                int cIdx = headerIdx.getOrDefault("chapter", 1);
                int fvIdx = headerIdx.getOrDefault("fromverse", headerIdx.getOrDefault("verse", 2));
                int tvIdx = headerIdx.getOrDefault("toverse", cols.size() >= 5 ? 3 : fvIdx);
                int tIdx = headerIdx.getOrDefault("text", cols.size() >= 5 ? 4 : 3);
                int b = parseBookFlexible(getCol(cols, bIdx));
                int c = parseIntSafe(getCol(cols, cIdx), 1);
                int fv = parseIntSafe(getCol(cols, fvIdx), 1);
                int tv = parseIntSafe(getCol(cols, tvIdx), fv);
                String txt = getCol(cols, tIdx).trim();
                if (b > 0 && !txt.isEmpty()) {
                    JSObject item = new JSObject();
                    item.put("book", b);
                    item.put("chapter", Math.max(0, c));
                    item.put("fromVerse", Math.max(0, fv));
                    item.put("toVerse", Math.max(fv, tv));
                    item.put("text", txt);
                    entries.put(item);
                }
            } else {
                int wIdx = headerIdx.getOrDefault("word", 0);
                int tIdx = headerIdx.getOrDefault("text", 1);
                String key = getCol(cols, wIdx).trim();
                String txt = getCol(cols, tIdx).trim();
                if (!key.isEmpty() && !txt.isEmpty()) {
                    entries.put(makeTopicOrDictEntry(kind, key, txt, entries.length() + 1));
                }
            }
        }

        return buildImportResult("csv", file.getName(), kind, meta, entries, notes, 0);
    }

    private static JSObject importFromSqlite(File dbFile, String kind, int maxEntries) throws Exception {
        SQLiteDatabase db = null;
        try {
            db = SQLiteDatabase.openDatabase(
                dbFile.getAbsolutePath(),
                null,
                SQLiteDatabase.OPEN_READONLY | SQLiteDatabase.NO_LOCALIZED_COLLATORS
            );

            Set<String> tables = new HashSet<>();
            try (Cursor tc = db.rawQuery("SELECT name FROM sqlite_master WHERE type='table'", null)) {
                while (tc.moveToNext()) {
                    String n = tc.getString(0);
                    if (n != null) tables.add(n.toLowerCase(Locale.ROOT));
                }
            }

            JSObject meta = readSqliteDetailsMeta(db, tables, stripExt(dbFile.getName()));
            JSArray entries = new JSArray();
            List<String> notes = new ArrayList<>();

            if (tables.contains("bible")) {
                try (Cursor c = db.rawQuery("SELECT Book, Chapter, Verse, Scripture FROM Bible ORDER BY Book, Chapter, Verse LIMIT ?", new String[]{ String.valueOf(maxEntries) })) {
                    while (c.moveToNext()) {
                        JSObject item = new JSObject();
                        item.put("book", c.getInt(0));
                        item.put("chapter", c.getInt(1));
                        item.put("verse", c.getInt(2));
                        item.put("text", safeStr(c.getString(3)));
                        entries.put(item);
                    }
                }
                kind = "bible";
            } else if (tables.contains("commentary")) {
                try (Cursor c = db.rawQuery("SELECT Book, Chapter, FromVerse, ToVerse, Data FROM Commentary ORDER BY Book, Chapter, FromVerse LIMIT ?", new String[]{ String.valueOf(maxEntries) })) {
                    while (c.moveToNext()) {
                        JSObject item = new JSObject();
                        item.put("book", c.getInt(0));
                        item.put("chapter", c.getInt(1));
                        item.put("fromVerse", c.getInt(2));
                        item.put("toVerse", c.getInt(3));
                        item.put("text", safeStr(c.getString(4)));
                        entries.put(item);
                    }
                }
                kind = "commentary";
            } else if (tables.contains("dictionary")) {
                try (Cursor c = db.rawQuery("SELECT Word, Data FROM Dictionary LIMIT ?", new String[]{ String.valueOf(maxEntries) })) {
                    while (c.moveToNext()) {
                        String w = safeStr(c.getString(0)).trim();
                        String d = safeStr(c.getString(1));
                        if (!w.isEmpty()) {
                            entries.put(makeTopicOrDictEntry("dictionary", w, d, entries.length() + 1));
                        }
                    }
                }
                kind = "dictionary";
            } else if (tables.contains("book") || tables.contains("journal")) {
                String tbl = tables.contains("book") ? "Book" : "Journal";
                try (Cursor c = db.rawQuery("SELECT * FROM " + tbl + " LIMIT ?", new String[]{ String.valueOf(maxEntries) })) {
                    int titleIdx = findColumnIndex(c, "title", "topic", "word", "name");
                    int dataIdx = findColumnIndex(c, "content", "data", "text", "body");
                    while (c.moveToNext()) {
                        String t = titleIdx >= 0 ? safeStr(c.getString(titleIdx)).trim() : ("Tópico " + (entries.length() + 1));
                        String d = dataIdx >= 0 ? safeStr(c.getString(dataIdx)) : "";
                        if (!t.isEmpty() || !d.isEmpty()) {
                            entries.put(makeTopicOrDictEntry("book", t, d, entries.length() + 1));
                        }
                    }
                }
                kind = "book";
            } else {
                // Tenta importar da primeira tabela de usuário disponível
                String firstTable = "";
                try (Cursor tc = db.rawQuery("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND LOWER(name) != 'details' LIMIT 1", null)) {
                    if (tc.moveToFirst()) firstTable = safeStr(tc.getString(0));
                }
                if (firstTable.isEmpty()) {
                    throw new IllegalStateException("Nenhuma tabela de dados encontrada neste banco SQLite.");
                }
                notes.add("Tabela genérica importada: \"" + firstTable + "\". Revise os campos antes de compilar.");
                try (Cursor c = db.rawQuery("SELECT * FROM \"" + firstTable.replace("\"", "\"\"") + "\" LIMIT ?", new String[]{ String.valueOf(maxEntries) })) {
                    int colCount = c.getColumnCount();
                    while (c.moveToNext()) {
                        String col0 = colCount > 0 ? safeStr(c.getString(0)).trim() : ("Registro " + (entries.length() + 1));
                        String col1 = colCount > 1 ? safeStr(c.getString(1)) : col0;
                        entries.put(makeTopicOrDictEntry(kind, col0, col1, entries.length() + 1));
                    }
                }
            }

            if (entries.length() >= maxEntries) {
                notes.add("Limite de importação de " + maxEntries + " registros atingido para manter o editor fluido.");
            }
            return buildImportResult("sqlite", dbFile.getName(), kind, meta, entries, notes, 0);
        } finally {
            if (db != null) {
                try { db.close(); } catch (Exception ignored) {}
            }
        }
    }

    private static JSObject readSqliteDetailsMeta(SQLiteDatabase db, Set<String> tables, String fallbackTitle) {
        JSObject meta = new JSObject();
        meta.put("title", fallbackTitle);
        meta.put("language", "PT");
        if (!tables.contains("details")) return meta;

        try (Cursor c = db.rawQuery("SELECT * FROM Details LIMIT 1", null)) {
            if (c.moveToFirst()) {
                int tIdx = findColumnIndex(c, "title", "description");
                int dIdx = findColumnIndex(c, "description", "title");
                int aIdx = findColumnIndex(c, "abbreviation", "abbr");
                int cIdx = findColumnIndex(c, "comments");
                int auIdx = findColumnIndex(c, "author", "creator");
                int pIdx = findColumnIndex(c, "publisher");
                int lIdx = findColumnIndex(c, "language");
                if (tIdx >= 0 && !safeStr(c.getString(tIdx)).trim().isEmpty()) meta.put("title", safeStr(c.getString(tIdx)).trim());
                if (dIdx >= 0) meta.put("description", safeStr(c.getString(dIdx)).trim());
                if (aIdx >= 0) meta.put("abbreviation", safeStr(c.getString(aIdx)).trim());
                if (cIdx >= 0) meta.put("comments", safeStr(c.getString(cIdx)).trim());
                if (auIdx >= 0) meta.put("author", safeStr(c.getString(auIdx)).trim());
                if (pIdx >= 0) meta.put("publisher", safeStr(c.getString(pIdx)).trim());
                if (lIdx >= 0 && !safeStr(c.getString(lIdx)).trim().isEmpty()) meta.put("language", safeStr(c.getString(lIdx)).trim());
            }
        } catch (Exception ignored) {
        }
        return meta;
    }

    private static int findColumnIndex(Cursor c, String... names) {
        for (String n : names) {
            for (int i = 0; i < c.getColumnCount(); i++) {
                if (n.equalsIgnoreCase(c.getColumnName(i))) return i;
            }
        }
        return -1;
    }

    private static synchronized void ensurePdfBoxReady(Context ctx) {
        if (!pdfBoxInitialized && ctx != null) {
            PDFBoxResourceLoader.init(ctx.getApplicationContext());
            pdfBoxInitialized = true;
        }
    }

    // =========================================================================
    // HELPERS DE EXTRAÇÃO DE REFERÊNCIAS BÍBLICAS, VERBETES E CSV
    // =========================================================================

    private static int extractScriptureEntriesFromLines(List<String> lines, String kind, JSArray out, int maxEntries) {
        int added = 0;
        JSObject current = null;
        StringBuilder curText = new StringBuilder();

        for (String rawLine : lines) {
            String line = rawLine.trim();
            if (line.isEmpty()) continue;

            Matcher mRef = RE_BIBLE_REF_LINE.matcher(line);
            if (mRef.matches()) {
                int bookId = parseBookFlexible(mRef.group(1));
                if (bookId > 0) {
                    if (current != null && curText.length() > 0 && out.length() < maxEntries) {
                        current.put("text", curText.toString().trim());
                        out.put(current);
                        added++;
                    }
                    int chap = parseIntSafe(mRef.group(2), 1);
                    int v1 = parseIntSafe(mRef.group(3), 1);
                    int v2 = mRef.group(4) != null ? parseIntSafe(mRef.group(4), v1) : v1;
                    String rest = safeStr(mRef.group(5)).trim();

                    current = new JSObject();
                    current.put("book", bookId);
                    current.put("chapter", Math.max(1, chap));
                    if ("bible".equals(kind)) {
                        current.put("verse", Math.max(1, v1));
                    } else {
                        current.put("fromVerse", Math.max(1, v1));
                        current.put("toVerse", Math.max(v1, v2));
                    }
                    curText.setLength(0);
                    if (!rest.isEmpty()) curText.append(rest);
                    continue;
                }
            }

            if ("commentary".equals(kind)) {
                Matcher mChap = RE_BIBLE_CHAP_LINE.matcher(line);
                if (mChap.matches()) {
                    int bookId = parseBookFlexible(mChap.group(1));
                    if (bookId > 0) {
                        if (current != null && curText.length() > 0 && out.length() < maxEntries) {
                            current.put("text", curText.toString().trim());
                            out.put(current);
                            added++;
                        }
                        int chap = parseIntSafe(mChap.group(2), 1);
                        String rest = safeStr(mChap.group(3)).trim();
                        current = new JSObject();
                        current.put("book", bookId);
                        current.put("chapter", Math.max(1, chap));
                        current.put("fromVerse", 0);
                        current.put("toVerse", 0);
                        curText.setLength(0);
                        if (!rest.isEmpty()) curText.append(rest);
                        continue;
                    }
                }
            }

            if (current != null) {
                if (curText.length() > 0) curText.append("\n");
                curText.append(line);
            }
        }

        if (current != null && curText.length() > 0 && out.length() < maxEntries) {
            current.put("text", curText.toString().trim());
            out.put(current);
            added++;
        }
        return added;
    }

    private static int extractDictionaryEntriesFromLines(List<String> lines, JSArray out, int maxEntries) {
        int added = 0;
        for (String line : lines) {
            if (out.length() >= maxEntries) break;
            Matcher m = RE_DICT_SPLIT.matcher(line);
            if (m.matches()) {
                String word = m.group(1).trim();
                String body = m.group(2).trim();
                if (word.length() >= 2 && word.length() <= 72 && body.length() >= 4) {
                    out.put(makeTopicOrDictEntry("dictionary", word, body, out.length() + 1));
                    added++;
                }
            }
        }
        return added;
    }

    private static JSObject makeTopicOrDictEntry(String kind, String titleOrWord, String body, int order) {
        JSObject obj = new JSObject();
        if ("book".equals(kind)) {
            obj.put("title", titleOrWord);
            obj.put("parentId", 0);
            obj.put("relativeOrder", order);
            obj.put("text", body);
        } else {
            obj.put("word", titleOrWord);
            obj.put("text", body);
        }
        return obj;
    }

    private static JSObject makeSequentialFallbackEntry(String kind, int index, String heading, String html) {
        JSObject obj = new JSObject();
        obj.put("book", 1);
        obj.put("chapter", Math.max(1, index));
        if ("bible".equals(kind)) {
            obj.put("verse", 1);
            obj.put("text", (heading != null && !heading.isEmpty() ? "<TS>" + heading + "<Ts>" : "") + html);
        } else {
            obj.put("fromVerse", 0);
            obj.put("toVerse", 0);
            obj.put("text", (heading != null && !heading.isEmpty() ? "<h3>" + escapeHtmlSimple(heading) + "</h3>" : "") + html);
        }
        return obj;
    }

    private static JSObject buildImportResult(
        String format,
        String fileName,
        String detectedKind,
        JSObject meta,
        JSArray entries,
        List<String> notes,
        int totalPages
    ) {
        JSArray notesArr = new JSArray();
        for (String n : notes) notesArr.put(n);

        JSObject ret = new JSObject();
        ret.put("ok", true);
        ret.put("sourceFormat", format);
        ret.put("fileName", fileName);
        ret.put("detectedKind", detectedKind);
        ret.put("meta", meta);
        ret.put("entries", entries);
        ret.put("importedCount", entries.length());
        ret.put("totalPages", totalPages);
        ret.put("notes", notesArr);
        return ret;
    }

    private static String chapterBlocksToHtml(List<ToolsEpubToPdfEngine.ContentBlock> blocks) {
        StringBuilder sb = new StringBuilder();
        for (ToolsEpubToPdfEngine.ContentBlock b : blocks) {
            if (b == null || b.text == null || b.text.trim().isEmpty()) continue;
            String esc = escapeHtmlSimple(b.text.trim()).replace("\n", "<br/>");
            if (b.type == ToolsEpubToPdfEngine.BlockType.H1 || b.type == ToolsEpubToPdfEngine.BlockType.H2) {
                sb.append("<h3>").append(esc).append("</h3>");
            } else if (b.type == ToolsEpubToPdfEngine.BlockType.H3) {
                sb.append("<h4>").append(esc).append("</h4>");
            } else if (b.type == ToolsEpubToPdfEngine.BlockType.BLOCKQUOTE) {
                sb.append("<blockquote>").append(esc).append("</blockquote>");
            } else if (b.type == ToolsEpubToPdfEngine.BlockType.HR) {
                sb.append("<hr/>");
            } else {
                sb.append("<p>").append(esc).append("</p>");
            }
        }
        return sb.toString();
    }

    private static String plainTextToHtml(String text) {
        if (text == null || text.trim().isEmpty()) return "";
        String[] paras = text.replace("\r\n", "\n").replace('\r', '\n').split("\\n\\s*\\n");
        StringBuilder sb = new StringBuilder();
        for (String p : paras) {
            String clean = p.trim();
            if (clean.isEmpty()) continue;
            sb.append("<p>").append(escapeHtmlSimple(clean).replace("\n", "<br/>")).append("</p>");
        }
        return sb.toString();
    }

    private static String normalizeExtractedText(String raw) {
        if (raw == null) return "";
        return raw.replace("\r\n", "\n").replace('\r', '\n').replaceAll("[\\t ]+", " ").trim();
    }

    private static char detectCsvDelimiter(String raw) {
        String firstLine = raw.split("\\r?\\n", 2)[0];
        int commas = countChar(firstLine, ',');
        int semis = countChar(firstLine, ';');
        int tabs = countChar(firstLine, '\t');
        if (tabs >= semis && tabs >= commas && tabs > 0) return '\t';
        if (semis >= commas && semis > 0) return ';';
        return ',';
    }

    private static int countChar(String s, char ch) {
        int c = 0;
        for (int i = 0; i < s.length(); i++) {
            if (s.charAt(i) == ch) c++;
        }
        return c;
    }

    private static List<List<String>> parseCsvRows(String raw, char sep, int maxRows) {
        List<List<String>> rows = new ArrayList<>();
        List<String> curRow = new ArrayList<>();
        StringBuilder cell = new StringBuilder();
        boolean inQuotes = false;

        int len = raw.length();
        for (int i = 0; i < len && rows.size() < maxRows; i++) {
            char ch = raw.charAt(i);
            if (inQuotes) {
                if (ch == '"') {
                    if (i + 1 < len && raw.charAt(i + 1) == '"') {
                        cell.append('"');
                        i++;
                    } else {
                        inQuotes = false;
                    }
                } else {
                    cell.append(ch);
                }
            } else {
                if (ch == '"') {
                    inQuotes = true;
                } else if (ch == sep) {
                    curRow.add(cell.toString());
                    cell.setLength(0);
                } else if (ch == '\n' || ch == '\r') {
                    if (ch == '\r' && i + 1 < len && raw.charAt(i + 1) == '\n') i++;
                    curRow.add(cell.toString());
                    cell.setLength(0);
                    if (!isRowEmpty(curRow)) rows.add(curRow);
                    curRow = new ArrayList<>();
                } else {
                    cell.append(ch);
                }
            }
        }
        if (cell.length() > 0 || !curRow.isEmpty()) {
            curRow.add(cell.toString());
            if (!isRowEmpty(curRow) && rows.size() < maxRows) rows.add(curRow);
        }
        return rows;
    }

    private static boolean isRowEmpty(List<String> row) {
        for (String s : row) {
            if (s != null && !s.trim().isEmpty()) return false;
        }
        return true;
    }

    private static Map<String, Integer> detectCsvHeaderIndices(List<String> firstRow) {
        Map<String, Integer> map = new HashMap<>();
        for (int i = 0; i < firstRow.size(); i++) {
            String k = normalizeKey(firstRow.get(i));
            if (k.equals("book") || k.equals("livro")) map.put("book", i);
            else if (k.equals("chapter") || k.equals("capitulo") || k.equals("cap")) map.put("chapter", i);
            else if (k.equals("verse") || k.equals("versiculo") || k.equals("v")) map.put("verse", i);
            else if (k.equals("fromverse") || k.equals("deversiculo")) map.put("fromverse", i);
            else if (k.equals("toverse") || k.equals("ateversiculo")) map.put("toverse", i);
            else if (k.equals("word") || k.equals("verbete") || k.equals("termo") || k.equals("title") || k.equals("titulo") || k.equals("topico")) map.put("word", i);
            else if (k.equals("scripture") || k.equals("data") || k.equals("text") || k.equals("texto") || k.equals("content") || k.equals("definicao")) map.put("text", i);
        }
        return map;
    }

    private static String getCol(List<String> cols, int idx) {
        if (idx < 0 || idx >= cols.size()) return "";
        return cols.get(idx) != null ? cols.get(idx) : "";
    }

// =========================================================================
    // 3. VALIDAÇÃO DUPLA — PASSADA 1 (PRÉ-COMPILAÇÃO)
    // =========================================================================

    public static JSObject validateProject(JSObject project) {
        JSObject out = new JSObject();
        JSArray errors = new JSArray();
        JSArray warnings = new JSArray();

        if (project == null) {
            errors.put("Dados do projeto ausentes.");
            out.put("ok", false);
            out.put("valid", false);
            out.put("errorCount", 1);
            out.put("warningCount", 0);
            out.put("errors", errors);
            out.put("warnings", warnings);
            return out;
        }

        String kind = normalizeKind(project.optString("kind", "dictionary"));
        JSONObject meta = project.optJSONObject("meta");
        JSONArray entries = project.optJSONArray("entries");

        String title = meta != null ? meta.optString("title", "").trim() : "";
        String abbr = meta != null ? meta.optString("abbreviation", "").trim() : "";
        String language = meta != null ? meta.optString("language", "PT").trim() : "PT";

        if (title.isEmpty()) {
            errors.put("Metadados: informe o Título do módulo.");
        } else if (title.length() > 140) {
            warnings.put("Metadados: o título está muito longo (" + title.length() + " caracteres).");
        }

        if (abbr.isEmpty()) {
            errors.put("Metadados: informe a Abreviação do módulo (ex.: NVI, COM_EST, DIC_TEOL).");
        } else {
            String cleanAbbr = sanitizeFileBase(abbr);
            if (cleanAbbr.length() < 2) {
                errors.put("Metadados: a abreviação precisa ter pelo menos 2 caracteres alfanuméricos.");
            } else if (abbr.length() > 24) {
                warnings.put("Metadados: abreviação acima de 24 caracteres pode ficar cortada no menu.");
            }
        }

        if (language.isEmpty()) {
            warnings.put("Metadados: idioma não informado (será usado PT por padrão).");
        }

        int totalEntries = entries != null ? entries.length() : 0;
        int validEntries = 0;
        int emptyTextCount = 0;
        int duplicateCount = 0;
        int tagWarningCount = 0;
        Set<String> seenKeys = new HashSet<>();

        if (totalEntries == 0) {
            errors.put("O módulo ainda não possui nenhuma entrada/registro para compilar.");
        } else {
            for (int i = 0; i < totalEntries; i++) {
                JSONObject item = entries.optJSONObject(i);
                int rowNum = i + 1;
                if (item == null) {
                    if (errors.length() < 40) errors.put("Registro #" + rowNum + ": formato inválido.");
                    continue;
                }

                String text = item.optString("text", "").trim();
                if (text.isEmpty()) {
                    emptyTextCount++;
                    if (errors.length() < 40) {
                        errors.put("Registro #" + rowNum + ": o texto/conteúdo está vazio.");
                    }
                    continue;
                }

                if ("bible".equals(kind)) {
                    int b = item.optInt("book", 0);
                    int c = item.optInt("chapter", 0);
                    int v = item.optInt("verse", 0);
                    if (b < 1 || b > 73) {
                        if (errors.length() < 40) errors.put("Registro #" + rowNum + ": livro inválido (" + b + "). Use 1 a 73.");
                        continue;
                    }
                    if (c < 1 || c > 151) {
                        if (errors.length() < 40) errors.put("Registro #" + rowNum + ": capítulo inválido (" + c + ").");
                        continue;
                    }
                    if (v < 1 || v > 176) {
                        if (errors.length() < 40) errors.put("Registro #" + rowNum + ": versículo inválido (" + v + ").");
                        continue;
                    }
                    String key = b + ":" + c + ":" + v;
                    if (!seenKeys.add(key)) {
                        duplicateCount++;
                        if (warnings.length() < 35) {
                            warnings.put("Versículo duplicado no registro #" + rowNum + " (Livro " + b + ", " + c + ":" + v + ") — a última versão prevalecerá.");
                        }
                    }
                } else if ("commentary".equals(kind)) {
                    int b = item.optInt("book", 0);
                    int c = item.optInt("chapter", 0);
                    int fv = item.optInt("fromVerse", 0);
                    int tv = item.optInt("toVerse", fv);
                    if (b < 1 || b > 73) {
                        if (errors.length() < 40) errors.put("Registro #" + rowNum + ": livro inválido (" + b + "). Use 1 a 73.");
                        continue;
                    }
                    if (c < 0 || c > 151) {
                        if (errors.length() < 40) errors.put("Registro #" + rowNum + ": capítulo inválido (" + c + ").");
                        continue;
                    }
                    if (fv < 0 || tv < fv) {
                        if (errors.length() < 40) errors.put("Registro #" + rowNum + ": intervalo de versículos inválido (" + fv + "-" + tv + ").");
                        continue;
                    }
                    String key = b + ":" + c + ":" + fv + ":" + tv;
                    if (!seenKeys.add(key)) {
                        duplicateCount++;
                        if (warnings.length() < 35) {
                            warnings.put("Comentário duplicado no registro #" + rowNum + " (Livro " + b + ", cap. " + c + ", v. " + fv + "-" + tv + ").");
                        }
                    }
                } else if ("dictionary".equals(kind)) {
                    String word = item.optString("word", "").trim();
                    if (word.isEmpty()) {
                        if (errors.length() < 40) errors.put("Registro #" + rowNum + ": o verbete (Word) está vazio.");
                        continue;
                    }
                    String key = word.toLowerCase(Locale.ROOT);
                    if (!seenKeys.add(key)) {
                        duplicateCount++;
                        if (warnings.length() < 35) {
                            warnings.put("Verbete duplicado no registro #" + rowNum + ": \"" + word + "\".");
                        }
                    }
                } else {
                    String topTitle = item.optString("title", "").trim();
                    if (topTitle.isEmpty()) {
                        if (errors.length() < 40) errors.put("Registro #" + rowNum + ": o título do tópico está vazio.");
                        continue;
                    }
                }

                String tagIssue = checkTagBalance(text);
                if (!tagIssue.isEmpty()) {
                    tagWarningCount++;
                    if (warnings.length() < 35) {
                        warnings.put("Registro #" + rowNum + ": " + tagIssue);
                    }
                }
                validEntries++;
            }
        }

        if (duplicateCount > 35) {
            warnings.put("Total de chaves duplicadas detectadas: " + duplicateCount + ".");
        }
        if (tagWarningCount > 0 && warnings.length() >= 35) {
            warnings.put("Total de registros com aviso de tags HTML/MySword: " + tagWarningCount + ".");
        }

        boolean isValid = errors.length() == 0 && validEntries > 0;
        String suggestedFileName = buildSuggestedFileName(abbr, title, kind);

        out.put("ok", true);
        out.put("valid", isValid);
        out.put("kind", kind);
        out.put("totalEntries", totalEntries);
        out.put("validEntries", validEntries);
        out.put("uniqueEntries", seenKeys.size());
        out.put("emptyTextCount", emptyTextCount);
        out.put("duplicateCount", duplicateCount);
        out.put("tagWarningCount", tagWarningCount);
        out.put("errorCount", errors.length());
        out.put("warningCount", warnings.length());
        out.put("errors", errors);
        out.put("warnings", warnings);
        out.put("suggestedFileName", suggestedFileName);
        return out;
    }

    private static String checkTagBalance(String text) {
        if (text == null || text.indexOf('<') < 0) return "";

        // 1. Tags pareadas específicas do MySword (case-sensitive)
        String[][] msPairs = new String[][] {
            { "<FR>", "<Fr>" },
            { "<TS>", "<Ts>" },
            { "<RF>", "<Rf>" },
            { "<FI>", "<Fi>" },
            { "<FO>", "<Fo>" }
        };
        for (String[] pair : msPairs) {
            int opens = countOccurrences(text, pair[0]);
            int closes = countOccurrences(text, pair[1]);
            if (opens != closes) {
                return "tag MySword desbalanceada " + pair[0] + "/" + pair[1] + " (" + opens + " aberta(s), " + closes + " fechada(s)).";
            }
        }

        // 2. Tags HTML comuns
        String[] htmlTags = new String[] { "b", "i", "u", "p", "div", "blockquote" };
        for (String t : htmlTags) {
            int opens = countRegex(text, "(?i)<" + t + "(?:\\s[^>]*)?>");
            int closes = countRegex(text, "(?i)</" + t + "\\s*>");
            if (opens != closes) {
                return "tag HTML <" + t + "> desbalanceada (" + opens + " aberta(s), " + closes + " fechada(s)).";
            }
        }
        return "";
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

    private static int countRegex(String text, String regex) {
        int count = 0;
        Matcher m = Pattern.compile(regex).matcher(text);
        while (m.find()) count++;
        return count;
    }

    // =========================================================================
    // 4. COMPILADOR SQLITE MYSWORD + PASSADA 2 (AUDITORIA PÓS-GRAVAÇÃO)
    // =========================================================================

    public static JSObject compileProject(
        JSObject project,
        String customOutputDir,
        boolean overwrite
    ) throws Exception {
        long t0 = System.currentTimeMillis();

        // PASSADA 1: Validação completa antes de tocar no disco
        JSObject validation = validateProject(project);
        if (!validation.optBoolean("valid", false)) {
            JSObject fail = new JSObject();
            fail.put("ok", false);
            fail.put("stage", "validation");
            fail.put("validation", validation);
            fail.put("message", "Corrija os " + validation.optInt("errorCount", 0) + " erro(s) encontrados antes de compilar.");
            return fail;
        }

        String kind = normalizeKind(project.optString("kind", "dictionary"));
        JSONObject meta = project.optJSONObject("meta");
        JSONArray rawEntries = project.optJSONArray("entries");
        String introduction = project.optString("introduction", "").trim();

        String title = meta != null ? meta.optString("title", "").trim() : "Modulo";
        String abbr = meta != null ? meta.optString("abbreviation", "").trim() : "MOD";
        String description = meta != null ? meta.optString("description", "").trim() : "";
        if (description.isEmpty()) description = title;
        String comments = meta != null ? meta.optString("comments", "").trim() : "";
        String author = meta != null ? meta.optString("author", "").trim() : "";
        String publisher = meta != null ? meta.optString("publisher", "").trim() : "";
        String language = meta != null ? meta.optString("language", "PT").trim().toUpperCase(Locale.ROOT) : "PT";
        if (language.isEmpty()) language = "PT";
        String version = meta != null ? meta.optString("version", "1.0").trim() : "1.0";
        if (version.isEmpty()) version = "1.0";
        boolean rtl = meta != null && meta.optBoolean("rightToLeft", false);
        boolean isStagingTarget = customOutputDir != null && "STAGING".equalsIgnoreCase(customOutputDir.trim());

        File destDir = resolveDestinationDir(kind, customOutputDir);
        if (!destDir.exists() && !destDir.mkdirs()) {
            throw new IllegalStateException("Não foi possível criar pasta de destino: " + destDir.getAbsolutePath());
        }

        String fileName = buildSuggestedFileName(abbr, title, kind);
        File finalFile = overwrite
            ? new File(destDir, fileName)
            : ensureUniqueModuleFile(destDir, fileName);

        File tmpFile = new File(destDir, finalFile.getName() + ".building_" + System.currentTimeMillis() + ".tmp");
        deleteSqliteSidecars(tmpFile);

        String nowIso = new SimpleDateFormat("yyyy-MM-dd HH:mm:ss", Locale.US).format(new Date());
        String pubYear = new SimpleDateFormat("yyyy", Locale.US).format(new Date());

        int expectedRows = 0;
        SQLiteDatabase db = null;
        try {
            db = SQLiteDatabase.openOrCreateDatabase(tmpFile, null);
            try (Cursor c = db.rawQuery("PRAGMA journal_mode=DELETE", null)) {
                c.moveToFirst();
            }
            try (Cursor c = db.rawQuery("PRAGMA synchronous=NORMAL", null)) {
                c.moveToFirst();
            }

            db.beginTransaction();
            try {
                if ("bible".equals(kind)) {
                    expectedRows = writeBibleDatabase(
                        db, rawEntries, title, description, abbr, comments, introduction, author, publisher, language, version, nowIso, pubYear, rtl
                    );
                } else if ("commentary".equals(kind)) {
                    expectedRows = writeCommentaryDatabase(
                        db, rawEntries, title, description, abbr, comments, author, publisher, language, version, nowIso, pubYear, rtl
                    );
                } else if ("dictionary".equals(kind)) {
                    expectedRows = writeDictionaryDatabase(
                        db, rawEntries, title, description, abbr, comments, author, publisher, language, version, nowIso, pubYear, rtl
                    );
                } else {
                    expectedRows = writeBookDatabase(
                        db, rawEntries, title, description, abbr, comments, author, publisher, language, version, nowIso, pubYear, rtl
                    );
                }
                db.setTransactionSuccessful();
            } finally {
                db.endTransaction();
            }
        } catch (Exception e) {
            if (db != null) {
                try { db.close(); } catch (Exception ignored) {}
                db = null;
            }
            deleteSqliteSidecars(tmpFile);
            throw e;
        } finally {
            if (db != null) {
                try { db.close(); } catch (Exception ignored) {}
            }
        }

        // Remove eventuais arquivos auxiliares (-journal) deixados antes da auditoria
        new File(tmpFile.getAbsolutePath() + "-journal").delete();
        new File(tmpFile.getAbsolutePath() + "-wal").delete();
        new File(tmpFile.getAbsolutePath() + "-shm").delete();

        // PASSADA 2: Auditoria independente pós-gravação no arquivo SQLite gerado
        JSObject audit = auditCompiledSqlite(tmpFile, kind, expectedRows);
        if (!audit.optBoolean("ok", false)) {
            deleteSqliteSidecars(tmpFile);
            throw new IllegalStateException(
                "Auditoria pós-compilação reprovou o banco SQLite: " + audit.optString("error", "falha de integridade")
            );
        }

        if (finalFile.exists()) {
            deleteSqliteSidecars(finalFile);
        }
        if (!tmpFile.renameTo(finalFile)) {
            deleteSqliteSidecars(tmpFile);
            throw new IllegalStateException("Falha ao mover o módulo compilado para: " + finalFile.getAbsolutePath());
        }

        // Atualiza rascunho local registrando o caminho final compilado
        String projId = sanitizeProjectId(project.optString("id", ""));
        if (!projId.isEmpty()) {
            try {
                if (isStagingTarget) {
                    project.put("stagingPath", finalFile.getAbsolutePath());
                    project.put("stagingCompiledAt", System.currentTimeMillis());
                } else {
                    project.put("lastCompiledPath", finalFile.getAbsolutePath());
                    project.put("lastCompiledAt", System.currentTimeMillis());
                }
                saveProject(project);
            } catch (Exception ignored) {
            }
        }

        long elapsedMs = System.currentTimeMillis() - t0;

        JSObject ret = new JSObject();
        ret.put("ok", true);
        ret.put("kind", kind);
        ret.put("isStaging", isStagingTarget);
        ret.put("destinationKey", isStagingTarget ? "staging" : resolveDestinationKey(kind));
        ret.put("outputPath", finalFile.getAbsolutePath());
        ret.put("fileName", finalFile.getName());
        ret.put("insertedCount", expectedRows);
        ret.put("sizeBytes", finalFile.length());
        ret.put("integrityOk", true);
        ret.put("validation", validation);
        ret.put("audit", audit);
        ret.put("elapsedMs", elapsedMs);
        return ret;
    }

    private static int writeBibleDatabase(
        SQLiteDatabase db,
        JSONArray rawEntries,
        String title,
        String description,
        String abbr,
        String comments,
        String introduction,
        String author,
        String publisher,
        String language,
        String version,
        String nowIso,
        String pubYear,
        boolean rtl
    ) {
        db.execSQL(
            "CREATE TABLE Details (" +
            "Description NVARCHAR(255), " +
            "Abbreviation NVARCHAR(50), " +
            "Comments TEXT, " +
            "Version TEXT, " +
            "VersionDate DATETIME, " +
            "PublishDate NVARCHAR(50), " +
            "RightToLeft BOOL, " +
            "OT BOOL, " +
            "NT BOOL, " +
            "Strong BOOL, " +
            "Language NVARCHAR(10), " +
            "Author NVARCHAR(255), " +
            "Publisher NVARCHAR(255))"
        );
        db.execSQL(
            "CREATE TABLE Bible (" +
            "Book INT, " +
            "Chapter INT, " +
            "Verse INT, " +
            "Scripture TEXT)"
        );
        db.execSQL("CREATE UNIQUE INDEX idx_bible_bcv ON Bible (Book, Chapter, Verse)");

        List<JSONObject> sorted = new ArrayList<>();
        boolean hasOT = false;
        boolean hasNT = false;
        boolean hasStrong = false;
        Pattern strongPat = Pattern.compile("<W[HG]\\d+>", Pattern.CASE_INSENSITIVE);

        for (int i = 0; i < rawEntries.length(); i++) {
            JSONObject o = rawEntries.optJSONObject(i);
            if (o == null) continue;
            int b = o.optInt("book", 0);
            int c = o.optInt("chapter", 0);
            int v = o.optInt("verse", 0);
            String txt = o.optString("text", "").trim();
            if (b < 1 || b > 73 || c < 1 || v < 1 || txt.isEmpty()) continue;
            if (b <= 39 || b >= 67) hasOT = true;
            if (b >= 40 && b <= 66) hasNT = true;
            if (!hasStrong && strongPat.matcher(txt).find()) hasStrong = true;
            sorted.add(o);
        }

        Collections.sort(sorted, new Comparator<JSONObject>() {
            @Override
            public int compare(JSONObject a, JSONObject b) {
                int cmp = Integer.compare(a.optInt("book", 0), b.optInt("book", 0));
                if (cmp != 0) return cmp;
                cmp = Integer.compare(a.optInt("chapter", 0), b.optInt("chapter", 0));
                if (cmp != 0) return cmp;
                return Integer.compare(a.optInt("verse", 0), b.optInt("verse", 0));
            }
        });

        String cleanIntro = introduction == null ? "" : introduction.replaceAll("(?i)</?R[Ff](?:\\s+[^>]*)?>", "").trim();
        String finalComments = comments == null ? "" : comments.trim();
        if (!cleanIntro.isEmpty() && !finalComments.contains(cleanIntro)) {
            finalComments = finalComments.isEmpty()
                ? ("Introdução:\n" + cleanIntro)
                : (finalComments + "\n\nIntrodução:\n" + cleanIntro);
        }

        ContentValues det = new ContentValues();
        det.put("Description", description);
        det.put("Abbreviation", abbr);
        det.put("Comments", finalComments);
        det.put("Version", version);
        det.put("VersionDate", nowIso);
        det.put("PublishDate", pubYear);
        det.put("RightToLeft", rtl ? 1 : 0);
        det.put("OT", hasOT ? 1 : 0);
        det.put("NT", hasNT ? 1 : 0);
        det.put("Strong", hasStrong ? 1 : 0);
        det.put("Language", language);
        det.put("Author", author);
        det.put("Publisher", publisher);
        db.insertOrThrow("Details", null, det);

        Set<String> uniqueWritten = new HashSet<>();
        boolean introAttached = false;
        for (JSONObject o : sorted) {
            int b = o.optInt("book", 0);
            int c = o.optInt("chapter", 0);
            int v = o.optInt("verse", 0);
            String txt = o.optString("text", "").trim();
            if (!introAttached && !cleanIntro.isEmpty()) {
                txt = "<RF q=\"Introdução\">" + cleanIntro + "<Rf>" + txt;
                introAttached = true;
            }

            ContentValues row = new ContentValues();
            row.put("Book", b);
            row.put("Chapter", c);
            row.put("Verse", v);
            row.put("Scripture", txt);
            db.insertWithOnConflict("Bible", null, row, SQLiteDatabase.CONFLICT_REPLACE);
            uniqueWritten.add(b + ":" + c + ":" + v);
        }
        return uniqueWritten.size();
    }

    private static int writeCommentaryDatabase(
        SQLiteDatabase db,
        JSONArray rawEntries,
        String title,
        String description,
        String abbr,
        String comments,
        String author,
        String publisher,
        String language,
        String version,
        String nowIso,
        String pubYear,
        boolean rtl
    ) {
        db.execSQL(
            "CREATE TABLE Details (" +
            "Title NVARCHAR(255), " +
            "Description NVARCHAR(255), " +
            "Abbreviation NVARCHAR(50), " +
            "Comments TEXT, " +
            "Version TEXT, " +
            "VersionDate DATETIME, " +
            "PublishDate NVARCHAR(50), " +
            "Author NVARCHAR(255), " +
            "Publisher NVARCHAR(255), " +
            "Language NVARCHAR(10), " +
            "RightToLeft BOOL)"
        );
        db.execSQL(
            "CREATE TABLE Commentary (" +
            "Book INT, " +
            "Chapter INT, " +
            "FromVerse INT, " +
            "ToVerse INT, " +
            "Data TEXT)"
        );
        db.execSQL("CREATE INDEX idx_cmt_bcv ON Commentary (Book, Chapter, FromVerse, ToVerse)");

        ContentValues det = new ContentValues();
        det.put("Title", title);
        det.put("Description", description);
        det.put("Abbreviation", abbr);
        det.put("Comments", comments);
        det.put("Version", version);
        det.put("VersionDate", nowIso);
        det.put("PublishDate", pubYear);
        det.put("Author", author);
        det.put("Publisher", publisher);
        det.put("Language", language);
        det.put("RightToLeft", rtl ? 1 : 0);
        db.insertOrThrow("Details", null, det);

        List<JSONObject> sorted = new ArrayList<>();
        for (int i = 0; i < rawEntries.length(); i++) {
            JSONObject o = rawEntries.optJSONObject(i);
            if (o == null) continue;
            int b = o.optInt("book", 0);
            int c = o.optInt("chapter", 0);
            int fv = o.optInt("fromVerse", 0);
            int tv = Math.max(fv, o.optInt("toVerse", fv));
            String txt = o.optString("text", "").trim();
            if (b < 1 || b > 73 || c < 0 || fv < 0 || txt.isEmpty()) continue;
            sorted.add(o);
        }

        Collections.sort(sorted, new Comparator<JSONObject>() {
            @Override
            public int compare(JSONObject a, JSONObject b) {
                int cmp = Integer.compare(a.optInt("book", 0), b.optInt("book", 0));
                if (cmp != 0) return cmp;
                cmp = Integer.compare(a.optInt("chapter", 0), b.optInt("chapter", 0));
                if (cmp != 0) return cmp;
                cmp = Integer.compare(a.optInt("fromVerse", 0), b.optInt("fromVerse", 0));
                if (cmp != 0) return cmp;
                return Integer.compare(a.optInt("toVerse", 0), b.optInt("toVerse", 0));
            }
        });

        int count = 0;
        for (JSONObject o : sorted) {
            int b = o.optInt("book", 0);
            int c = o.optInt("chapter", 0);
            int fv = o.optInt("fromVerse", 0);
            int tv = Math.max(fv, o.optInt("toVerse", fv));
            String txt = o.optString("text", "").trim();

            ContentValues row = new ContentValues();
            row.put("Book", b);
            row.put("Chapter", c);
            row.put("FromVerse", fv);
            row.put("ToVerse", tv);
            row.put("Data", txt);
            db.insertOrThrow("Commentary", null, row);
            count++;
        }
        return count;
    }

    private static int writeDictionaryDatabase(
        SQLiteDatabase db,
        JSONArray rawEntries,
        String title,
        String description,
        String abbr,
        String comments,
        String author,
        String publisher,
        String language,
        String version,
        String nowIso,
        String pubYear,
        boolean rtl
    ) {
        db.execSQL(
            "CREATE TABLE Details (" +
            "Title NVARCHAR(255), " +
            "Description NVARCHAR(255), " +
            "Abbreviation NVARCHAR(50), " +
            "Comments TEXT, " +
            "Version TEXT, " +
            "VersionDate DATETIME, " +
            "PublishDate NVARCHAR(50), " +
            "Author NVARCHAR(255), " +
            "Publisher NVARCHAR(255), " +
            "Language NVARCHAR(10), " +
            "Strong BOOL, " +
            "RightToLeft BOOL)"
        );
        db.execSQL(
            "CREATE TABLE Dictionary (" +
            "Word NVARCHAR(255), " +
            "Data TEXT)"
        );
        db.execSQL("CREATE INDEX idx_dict_word ON Dictionary (Word COLLATE NOCASE)");

        Map<String, JSONObject> mergedByWord = new HashMap<>();
        List<JSONObject> sorted = new ArrayList<>();
        boolean hasStrong = false;
        Pattern strongWord = Pattern.compile("^[HG]\\d+$", Pattern.CASE_INSENSITIVE);

        for (int i = 0; i < rawEntries.length(); i++) {
            JSONObject o = rawEntries.optJSONObject(i);
            if (o == null) continue;
            String word = o.optString("word", "").trim();
            String txt = o.optString("text", "").trim();
            if (word.isEmpty() || txt.isEmpty()) continue;
            if (!hasStrong && strongWord.matcher(word).matches()) hasStrong = true;
            String key = word.toLowerCase(Locale.ROOT);
            JSONObject existing = mergedByWord.get(key);
            if (existing == null) {
                try {
                    JSONObject copy = new JSONObject();
                    copy.put("word", word);
                    copy.put("text", txt);
                    mergedByWord.put(key, copy);
                    sorted.add(copy);
                } catch (Exception ignored) {
                }
            } else {
                String prevTxt = existing.optString("text", "");
                if (!prevTxt.contains(txt)) {
                    try {
                        existing.put("text", prevTxt + "<br/><br/>" + txt);
                    } catch (Exception ignored) {
                    }
                }
            }
        }

        Collections.sort(sorted, new Comparator<JSONObject>() {
            @Override
            public int compare(JSONObject a, JSONObject b) {
                String wa = a.optString("word", "");
                String wb = b.optString("word", "");
                boolean introA = "introdução".equalsIgnoreCase(wa) || "introducao".equalsIgnoreCase(wa);
                boolean introB = "introdução".equalsIgnoreCase(wb) || "introducao".equalsIgnoreCase(wb);
                if (introA && !introB) return -1;
                if (introB && !introA) return 1;
                return PtTextOrder.compare(wa, wb);
            }
        });

        ContentValues det = new ContentValues();
        det.put("Title", title);
        det.put("Description", description);
        det.put("Abbreviation", abbr);
        det.put("Comments", comments);
        det.put("Version", version);
        det.put("VersionDate", nowIso);
        det.put("PublishDate", pubYear);
        det.put("Author", author);
        det.put("Publisher", publisher);
        det.put("Language", language);
        det.put("Strong", hasStrong ? 1 : 0);
        det.put("RightToLeft", rtl ? 1 : 0);
        db.insertOrThrow("Details", null, det);

        int count = 0;
        for (JSONObject o : sorted) {
            ContentValues row = new ContentValues();
            row.put("Word", o.optString("word", "").trim());
            row.put("Data", o.optString("text", "").trim());
            db.insertOrThrow("Dictionary", null, row);
            count++;
        }
        return count;
    }

    private static int writeBookDatabase(
        SQLiteDatabase db,
        JSONArray rawEntries,
        String title,
        String description,
        String abbr,
        String comments,
        String author,
        String publisher,
        String language,
        String version,
        String nowIso,
        String pubYear,
        boolean rtl
    ) {
        db.execSQL(
            "CREATE TABLE Details (" +
            "Title NVARCHAR(255), " +
            "Description NVARCHAR(255), " +
            "Abbreviation NVARCHAR(50), " +
            "Comments TEXT, " +
            "Version TEXT, " +
            "VersionDate DATETIME, " +
            "PublishDate NVARCHAR(50), " +
            "Author NVARCHAR(255), " +
            "Publisher NVARCHAR(255), " +
            "Language NVARCHAR(10), " +
            "RightToLeft BOOL)"
        );
        db.execSQL(
            "CREATE TABLE Book (" +
            "Id INTEGER PRIMARY KEY, " +
            "ParentId INT, " +
            "Title NVARCHAR(255), " +
            "RelativeOrder INT, " +
            "Content TEXT)"
        );
        db.execSQL("CREATE INDEX idx_book_parent ON Book (ParentId, RelativeOrder)");

        ContentValues det = new ContentValues();
        det.put("Title", title);
        det.put("Description", description);
        det.put("Abbreviation", abbr);
        det.put("Comments", comments);
        det.put("Version", version);
        det.put("VersionDate", nowIso);
        det.put("PublishDate", pubYear);
        det.put("Author", author);
        det.put("Publisher", publisher);
        det.put("Language", language);
        det.put("RightToLeft", rtl ? 1 : 0);
        db.insertOrThrow("Details", null, det);

        int count = 0;
        for (int i = 0; i < rawEntries.length(); i++) {
            JSONObject o = rawEntries.optJSONObject(i);
            if (o == null) continue;
            String topTitle = o.optString("title", "").trim();
            String txt = o.optString("text", "").trim();
            if (topTitle.isEmpty() || txt.isEmpty()) continue;

            count++;
            ContentValues row = new ContentValues();
            row.put("Id", count);
            row.put("ParentId", Math.max(0, o.optInt("parentId", 0)));
            row.put("Title", topTitle);
            row.put("RelativeOrder", o.optInt("relativeOrder", count));
            row.put("Content", txt);
            db.insertOrThrow("Book", null, row);
        }
        return count;
    }

    private static JSObject auditCompiledSqlite(File dbFile, String kind, int expectedRows) {
        JSObject out = new JSObject();
        SQLiteDatabase db = null;
        try {
            db = SQLiteDatabase.openDatabase(
                dbFile.getAbsolutePath(),
                null,
                SQLiteDatabase.OPEN_READONLY | SQLiteDatabase.NO_LOCALIZED_COLLATORS
            );

            String integrity = "";
            try (Cursor c = db.rawQuery("PRAGMA integrity_check", null)) {
                if (c.moveToFirst()) integrity = safeStr(c.getString(0)).trim();
            }

            long detailsCount = 0L;
            try (Cursor c = db.rawQuery("SELECT COUNT(*) FROM Details", null)) {
                if (c.moveToFirst()) detailsCount = c.getLong(0);
            }

            String dataTable = "bible".equals(kind) ? "Bible"
                : ("commentary".equals(kind) ? "Commentary"
                    : ("dictionary".equals(kind) ? "Dictionary" : "Book"));

            long actualRows = 0L;
            try (Cursor c = db.rawQuery("SELECT COUNT(*) FROM " + dataTable, null)) {
                if (c.moveToFirst()) actualRows = c.getLong(0);
            }

            boolean integrityOk = "ok".equalsIgnoreCase(integrity);
            boolean detailsOk = detailsCount == 1L;
            boolean countOk = actualRows == expectedRows && actualRows > 0L;

            out.put("ok", integrityOk && detailsOk && countOk);
            out.put("integrity", integrity);
            out.put("detailsCount", detailsCount);
            out.put("dataTable", dataTable);
            out.put("expectedRows", expectedRows);
            out.put("actualRows", actualRows);
            if (!integrityOk) out.put("error", "PRAGMA integrity_check retornou: " + integrity);
            else if (!detailsOk) out.put("error", "Tabela Details com contagem inesperada: " + detailsCount);
            else if (!countOk) out.put("error", "Contagem divergente em " + dataTable + ": esperado " + expectedRows + ", gravado " + actualRows);
            return out;
        } catch (Exception e) {
            out.put("ok", false);
            out.put("error", e.getMessage());
            return out;
        } finally {
            if (db != null) {
                try { db.close(); } catch (Exception ignored) {}
            }
        }
    }

    public static JSObject extractRawDocument(Context ctx, String filePath) throws Exception {
        File file = new File(filePath == null ? "" : filePath.trim());
        if (!file.exists() || !file.isFile() || !file.canRead()) {
            throw new IllegalArgumentException("Arquivo não encontrado ou sem permissão de leitura: " + filePath);
        }
        String ext = getExtensionLower(file.getName());
        JSObject meta = new JSObject();
        meta.put("title", stripExt(file.getName()));
        meta.put("author", "");
        meta.put("publisher", "");
        meta.put("language", "PT");
        JSArray pages = new JSArray();

        if ("epub".equals(ext)) {
            try (ZipFile zip = new ZipFile(file)) {
                ToolsEpubToPdfEngine.ParsedBook book =
                    ToolsEpubToPdfEngine.parseEpubStructure(zip, file.getName(), false);
                if (!book.title.isEmpty()) meta.put("title", book.title);
                if (!book.author.isEmpty()) meta.put("author", book.author);
                if (!book.publisher.isEmpty()) meta.put("publisher", book.publisher);
                if (!book.language.isEmpty()) meta.put("language", book.language.toUpperCase(Locale.ROOT));

                int pNum = 0;
                for (ToolsEpubToPdfEngine.ParsedChapter ch : book.chapters) {
                    StringBuilder sb = new StringBuilder();
                    for (ToolsEpubToPdfEngine.ContentBlock blk : ch.blocks) {
                        if (blk != null && blk.text != null && !blk.text.trim().isEmpty()) {
                            if (sb.length() > 0) sb.append("\n");
                            sb.append(blk.text.trim());
                        }
                    }
                    String text = sb.toString().trim();
                    if (text.isEmpty() && ch.title.isEmpty()) continue;
                    pNum++;
                    JSObject pg = new JSObject();
                    pg.put("pageNumber", pNum);
                    pg.put("title", ch.title != null ? ch.title.trim() : "");
                    pg.put("text", text);
                    pg.put("method", "digital");
                    pg.put("chars", text.length());
                    pages.put(pg);
                }
            }
        } else if ("docx".equals(ext)) {
            String fullText = extractDocxPlainText(file);
            appendSplitTextPages(fullText, pages, 3600);
        } else if ("html".equals(ext) || "htm".equals(ext)) {
            String raw = readFileUtf8(file, MAX_IMPORT_FILE_BYTES);
            String plain = stripHtmlToPlainLines(raw);
            appendSplitTextPages(plain, pages, 3600);
        } else if ("txt".equals(ext) || "md".equals(ext) || "csv".equals(ext) || "tsv".equals(ext)) {
            String raw = readFileUtf8(file, MAX_IMPORT_FILE_BYTES);
            appendSplitTextPages(raw.replace("\r\n", "\n").replace('\r', '\n'), pages, 3600);
        } else {
            throw new IllegalArgumentException("Formato não suportado por extractRawDocument: ." + ext);
        }

        JSObject out = new JSObject();
        out.put("ok", true);
        out.put("format", ext);
        out.put("path", file.getAbsolutePath());
        out.put("fileName", file.getName());
        out.put("fileSize", file.length());
        out.put("pageCount", pages.length());
        out.put("meta", meta);
        out.put("pages", pages);
        return out;
    }

    private static String extractDocxPlainText(File docxFile) throws Exception {
        try (ZipFile zf = new ZipFile(docxFile)) {
            ZipEntry docXml = zf.getEntry("word/document.xml");
            if (docXml == null) {
                throw new IllegalStateException("Arquivo DOCX inválido (word/document.xml não encontrado).");
            }
            ByteArrayOutputStream baos = new ByteArrayOutputStream();
            try (InputStream is = zf.getInputStream(docXml)) {
                byte[] buf = new byte[8192];
                int n;
                int total = 0;
                while ((n = is.read(buf)) > 0) {
                    total += n;
                    if (total > MAX_IMPORT_FILE_BYTES) break;
                    baos.write(buf, 0, n);
                }
            }
            String xml = baos.toString(StandardCharsets.UTF_8.name());
            String withBreaks = xml
                .replaceAll("(?i)<w:tab\\s*/>", "\t")
                .replaceAll("(?i)<w:br[^>]*/>", "\n")
                .replaceAll("(?i)</w:p>", "\n")
                .replaceAll("(?i)</w:tr>", "\n")
                .replaceAll("(?i)<w:tc[^>]*>", " ");
            String noTags = withBreaks.replaceAll("<[^>]+>", "");
            return decodeBasicXmlEntities(noTags)
                .replaceAll("[ \\t]+\\n", "\n")
                .replaceAll("\\n{3,}", "\n\n")
                .trim();
        }
    }

    private static String stripHtmlToPlainLines(String rawHtml) {
        if (rawHtml == null) return "";
        String cleaned = rawHtml
            .replaceAll("(?is)<script[^>]*>.*?</script>", "")
            .replaceAll("(?is)<style[^>]*>.*?</style>", "")
            .replaceAll("(?i)<br\\s*/?>", "\n")
            .replaceAll("(?i)</(?:p|div|li|tr|h[1-6]|blockquote|section|article)>", "\n")
            .replaceAll("<[^>]+>", " ");
        return decodeBasicXmlEntities(cleaned)
            .replaceAll("[ \\t]+\\n", "\n")
            .replaceAll("\\n[ \\t]+", "\n")
            .replaceAll("\\n{3,}", "\n\n")
            .trim();
    }

    private static String decodeBasicXmlEntities(String s) {
        if (s == null) return "";
        return s
            .replace("&nbsp;", " ")
            .replace("&amp;", "&")
            .replace("&lt;", "<")
            .replace("&gt;", ">")
            .replace("&quot;", "\"")
            .replace("&apos;", "'")
            .replace("&#39;", "'")
            .replace("&mdash;", "—")
            .replace("&ndash;", "–")
            .replace("&ldquo;", "“")
            .replace("&rdquo;", "”")
            .replace("&lsquo;", "‘")
            .replace("&rsquo;", "’")
            .replace("&hellip;", "…");
    }

    private static void appendSplitTextPages(String fullText, JSArray pages, int maxCharsPerPage) {
        if (fullText == null || fullText.trim().isEmpty()) return;
        String[] paragraphs = fullText.split("\\n");
        StringBuilder cur = new StringBuilder();
        int pNum = 0;
        for (String p : paragraphs) {
            String line = p.trim();
            if (line.isEmpty()) {
                if (cur.length() > 0 && cur.charAt(cur.length() - 1) != '\n') cur.append("\n");
                continue;
            }
            if (cur.length() > 0 && (cur.length() + line.length() + 1) > maxCharsPerPage) {
                pNum++;
                JSObject pg = new JSObject();
                String txt = cur.toString().trim();
                pg.put("pageNumber", pNum);
                pg.put("title", "");
                pg.put("text", txt);
                pg.put("method", "digital");
                pg.put("chars", txt.length());
                pages.put(pg);
                cur.setLength(0);
            }
            if (cur.length() > 0) cur.append("\n");
            cur.append(line);
        }
        if (cur.length() > 0) {
            pNum++;
            JSObject pg = new JSObject();
            String txt = cur.toString().trim();
            pg.put("pageNumber", pNum);
            pg.put("title", "");
            pg.put("text", txt);
            pg.put("method", "digital");
            pg.put("chars", txt.length());
            pages.put(pg);
        }
    }

    public static JSObject installCompiledModule(String stagingPath, String moduleKind, boolean overwrite) throws Exception {
        File src = new File(stagingPath == null ? "" : stagingPath.trim());
        if (!src.exists() || !src.isFile() || !src.canRead()) {
            throw new IllegalArgumentException("Arquivo compilado não encontrado para instalação: " + stagingPath);
        }
        String kind = normalizeKind(moduleKind);

        // Valida integridade SQLite antes de instalar
        SQLiteDatabase checkDb = null;
        try {
            checkDb = SQLiteDatabase.openDatabase(
                src.getAbsolutePath(),
                null,
                SQLiteDatabase.OPEN_READONLY | SQLiteDatabase.NO_LOCALIZED_COLLATORS
            );
            String integrity = "";
            try (Cursor c = checkDb.rawQuery("PRAGMA integrity_check", null)) {
                if (c.moveToFirst()) integrity = safeStr(c.getString(0)).trim();
            }
            if (!"ok".equalsIgnoreCase(integrity)) {
                throw new IllegalStateException("O módulo falhou na verificação de integridade SQLite: " + integrity);
            }
        } finally {
            if (checkDb != null) {
                try { checkDb.close(); } catch (Exception ignored) {}
            }
        }

        File destDir = resolveDestinationDir(kind, "");
        if (!destDir.exists() && !destDir.mkdirs()) {
            throw new IllegalStateException("Não foi possível criar pasta de módulos: " + destDir.getAbsolutePath());
        }

        File finalFile = overwrite
            ? new File(destDir, src.getName())
            : ensureUniqueModuleFile(destDir, src.getName());
        File tmpFile = new File(destDir, finalFile.getName() + ".installing_" + System.currentTimeMillis() + ".tmp");

        try (FileInputStream fis = new FileInputStream(src);
             FileOutputStream fos = new FileOutputStream(tmpFile)) {
            byte[] buf = new byte[16384];
            int n;
            while ((n = fis.read(buf)) > 0) {
                fos.write(buf, 0, n);
            }
            fos.flush();
        } catch (Exception e) {
            tmpFile.delete();
            throw e;
        }

        if (finalFile.exists()) {
            deleteSqliteSidecars(finalFile);
        }
        if (!tmpFile.renameTo(finalFile)) {
            tmpFile.delete();
            throw new IllegalStateException("Falha ao concluir instalação do módulo em: " + finalFile.getAbsolutePath());
        }

        JSObject out = new JSObject();
        out.put("ok", true);
        out.put("kind", kind);
        out.put("destinationKey", resolveDestinationKey(kind));
        out.put("installedPath", finalFile.getAbsolutePath());
        out.put("fileName", finalFile.getName());
        out.put("sizeBytes", finalFile.length());
        return out;
    }

    private static File resolveDestinationDir(String kind, String customOutputDir) {
        if (customOutputDir != null && !customOutputDir.trim().isEmpty()) {
            if ("STAGING".equalsIgnoreCase(customOutputDir.trim())) {
                return getStagingDir();
            }
            return new File(customOutputDir.trim());
        }
        String subPath;
        if ("bible".equals(kind)) subPath = "Modulos/Biblias";
        else if ("commentary".equals(kind)) subPath = "Modulos/Comentarios";
        else if ("dictionary".equals(kind)) subPath = "Modulos/Dicionarios";
        else subPath = "Modulos/Exegese";
        return new File(AppWorkspaceStorage.getRootDir(), subPath);
    }

    private static String resolveDestinationKey(String kind) {
        if ("bible".equals(kind)) return "modulesBibles";
        if ("commentary".equals(kind)) return "modulesCommentaries";
        if ("dictionary".equals(kind)) return "modulesDictionaries";
        return "modulesExegesis";
    }

    private static String resolveModuleExtension(String kind) {
        if ("bible".equals(kind)) return ".bbl.mybible";
        if ("commentary".equals(kind)) return ".cmt.mybible";
        if ("dictionary".equals(kind)) return ".dct.mybible";
        return ".bok.mybible";
    }

    private static String buildSuggestedFileName(String abbr, String title, String kind) {
        String base = sanitizeFileBase(!abbr.isEmpty() ? abbr : title);
        if (base.isEmpty()) base = "Modulo_" + System.currentTimeMillis();
        return base + resolveModuleExtension(kind);
    }

    private static File ensureUniqueModuleFile(File dir, String fileName) {
        File cand = new File(dir, fileName);
        if (!cand.exists()) return cand;
        String suffix = "";
        String lower = fileName.toLowerCase(Locale.ROOT);
        int idx = lower.indexOf(".bbl.mybible");
        if (idx < 0) idx = lower.indexOf(".cmt.mybible");
        if (idx < 0) idx = lower.indexOf(".dct.mybible");
        if (idx < 0) idx = lower.indexOf(".bok.mybible");
        String base = idx > 0 ? fileName.substring(0, idx) : stripExt(fileName);
        suffix = idx > 0 ? fileName.substring(idx) : ".mybible";

        for (int i = 2; i < 999; i++) {
            File next = new File(dir, base + "_" + i + suffix);
            if (!next.exists()) return next;
        }
        return new File(dir, base + "_" + System.currentTimeMillis() + suffix);
    }

    private static void deleteSqliteSidecars(File baseFile) {
        if (baseFile == null) return;
        String p = baseFile.getAbsolutePath();
        baseFile.delete();
        new File(p + "-journal").delete();
        new File(p + "-wal").delete();
        new File(p + "-shm").delete();
    }

    // =========================================================================
    // 5. HELPERS GERAIS E MAPA DOS 73 LIVROS BÍBLICOS (PT + EN)
    // =========================================================================

    private static String readFileUtf8(File file, int maxBytes) throws Exception {
        try (FileInputStream fis = new FileInputStream(file);
             ByteArrayOutputStream baos = new ByteArrayOutputStream()) {
            byte[] buf = new byte[8192];
            int total = 0;
            int n;
            while ((n = fis.read(buf)) > 0) {
                total += n;
                if (total > maxBytes) {
                    throw new IllegalStateException("Arquivo excede o limite de " + (maxBytes / (1024 * 1024)) + " MB.");
                }
                baos.write(buf, 0, n);
            }
            return baos.toString(StandardCharsets.UTF_8.name());
        }
    }

    private static void writeFileUtf8Atomically(File target, String content) throws Exception {
        File parent = target.getParentFile();
        if (parent != null && !parent.exists() && !parent.mkdirs()) {
            throw new IllegalStateException("Falha ao criar pasta: " + parent.getAbsolutePath());
        }
        File tmp = new File(parent, target.getName() + "." + Thread.currentThread().getId() + ".tmp");
        try (FileOutputStream fos = new FileOutputStream(tmp)) {
            fos.write(content.getBytes(StandardCharsets.UTF_8));
            fos.flush();
        } catch (Exception e) {
            tmp.delete();
            throw e;
        }
        if (target.exists()) target.delete();
        if (!tmp.renameTo(target)) {
            tmp.delete();
            throw new IllegalStateException("Falha ao salvar projeto em: " + target.getAbsolutePath());
        }
    }

    private static String normalizeKind(String raw) {
        String k = raw == null ? "" : raw.trim().toLowerCase(Locale.ROOT);
        if ("bible".equals(k) || "bbl".equals(k) || "biblia".equals(k)) return "bible";
        if ("commentary".equals(k) || "cmt".equals(k) || "comentario".equals(k)) return "commentary";
        if ("book".equals(k) || "bok".equals(k) || "livro".equals(k)) return "book";
        return "dictionary";
    }

    private static String sanitizeProjectId(String raw) {
        if (raw == null) return "";
        return raw.trim().replaceAll("[^a-zA-Z0-9_-]", "");
    }

    private static String sanitizeFileBase(String raw) {
        if (raw == null) return "";
        String norm = Normalizer.normalize(raw.trim(), Normalizer.Form.NFD)
            .replaceAll("\\p{InCombiningDiacriticalMarks}+", "");
        String safe = norm
            .replaceAll("[^a-zA-Z0-9._-]+", "_")
            .replaceAll("_+", "_")
            .replaceAll("^[_.-]+|[_.-]+$", "");
        return safe.length() > 48 ? safe.substring(0, 48) : safe;
    }

    private static String getExtensionLower(String name) {
        if (name == null) return "";
        int dot = name.lastIndexOf('.');
        if (dot <= 0 || dot >= name.length() - 1) return "";
        return name.substring(dot + 1).toLowerCase(Locale.ROOT);
    }

    private static String stripExt(String name) {
        if (name == null) return "";
        int dot = name.lastIndexOf('.');
        return dot > 0 ? name.substring(0, dot) : name;
    }

    private static String safeStr(String s) {
        return s != null ? s : "";
    }

    private static String escapeHtmlSimple(String s) {
        if (s == null) return "";
        return s.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;");
    }

    private static String normalizeKey(String raw) {
        if (raw == null) return "";
        String n = Normalizer.normalize(raw, Normalizer.Form.NFD)
            .replaceAll("\\p{InCombiningDiacriticalMarks}+", "");
        return n.toLowerCase(Locale.ROOT).replaceAll("[^a-z0-9]", "");
    }

    private static int parseIntSafe(String raw, int fallback) {
        if (raw == null || raw.trim().isEmpty()) return fallback;
        try {
            return Integer.parseInt(raw.trim().replaceAll("[^0-9-]", ""));
        } catch (Exception e) {
            return fallback;
        }
    }

    private static int optIntAny(JSONObject o, int fallback, String... keys) {
        for (String k : keys) {
            if (o.has(k) && !o.isNull(k)) {
                Object val = o.opt(k);
                if (val instanceof Number) return ((Number) val).intValue();
                int parsed = parseIntSafe(String.valueOf(val), Integer.MIN_VALUE);
                if (parsed != Integer.MIN_VALUE) return parsed;
            }
        }
        return fallback;
    }

    private static String optStrAny(JSONObject o, String... keys) {
        for (String k : keys) {
            if (o.has(k) && !o.isNull(k)) {
                String s = safeStr(o.optString(k, "")).trim();
                if (!s.isEmpty()) return s;
            }
        }
        return "";
    }

    private static int parseBookFlexible(Object... candidates) {
        for (Object cand : candidates) {
            if (cand == null || cand == JSONObject.NULL) continue;
            if (cand instanceof Number) {
                int n = ((Number) cand).intValue();
                if (n >= 1 && n <= 73) return n;
                continue;
            }
            String s = String.valueOf(cand).trim();
            if (s.isEmpty()) continue;
            if (s.matches("^\\d{1,2}$")) {
                int n = parseIntSafe(s, 0);
                if (n >= 1 && n <= 73) return n;
            }
            String key = normalizeKey(s);
            Integer mapped = BOOK_LOOKUP.get(key);
            if (mapped != null) return mapped;
        }
        return 0;
    }

    private static void addBookAliases(Map<String, Integer> map, int id, String... aliases) {
        for (String a : aliases) {
            String k = normalizeKey(a);
            if (!k.isEmpty()) map.put(k, id);
        }
    }

    private static Map<String, Integer> buildBookLookupMap() {
        Map<String, Integer> m = new HashMap<>();
        addBookAliases(m, 1, "gn", "gen", "genesis");
        addBookAliases(m, 2, "ex", "exo", "exod", "exodo", "exodus");
        addBookAliases(m, 3, "lv", "lev", "levitico", "leviticus");
        addBookAliases(m, 4, "nm", "num", "numeros", "numbers");
        addBookAliases(m, 5, "dt", "deut", "deu", "deuteronomio", "deuteronomy");
        addBookAliases(m, 6, "js", "jos", "josh", "josue", "joshua");
        addBookAliases(m, 7, "jz", "jdg", "judg", "juizes", "judges");
        addBookAliases(m, 8, "rt", "rut", "rute", "ruth");
        addBookAliases(m, 9, "1sm", "1sam", "1samuel");
        addBookAliases(m, 10, "2sm", "2sam", "2samuel");
        addBookAliases(m, 11, "1rs", "1re", "1reis", "1ki", "1kgs", "1kings");
        addBookAliases(m, 12, "2rs", "2re", "2reis", "2ki", "2kgs", "2kings");
        addBookAliases(m, 13, "1cr", "1cronicas", "1ch", "1chr", "1chronicles");
        addBookAliases(m, 14, "2cr", "2cronicas", "2ch", "2chr", "2chronicles");
        addBookAliases(m, 15, "ed", "esd", "esdras", "ezr", "ezra");
        addBookAliases(m, 16, "ne", "neh", "neemias", "nehemiah");
        addBookAliases(m, 17, "et", "est", "ester", "esther");
        addBookAliases(m, 18, "jo", "job");
        addBookAliases(m, 19, "sl", "sal", "salmo", "salmos", "ps", "psa", "psalm", "psalms");
        addBookAliases(m, 20, "pv", "pro", "prov", "proverbios", "proverbs");
        addBookAliases(m, 21, "ec", "ecl", "ecc", "eclesiastes", "ecclesiastes");
        addBookAliases(m, 22, "ct", "cant", "canticos", "cantares", "sng", "song", "songofsolomon");
        addBookAliases(m, 23, "is", "isa", "isaias", "isaiah");
        addBookAliases(m, 24, "jr", "jer", "jeremias", "jeremiah");
        addBookAliases(m, 25, "lm", "lam", "lamentacoes", "lamentations");
        addBookAliases(m, 26, "ez", "eze", "ezek", "ezequiel", "ezekiel");
        addBookAliases(m, 27, "dn", "dan", "daniel");
        addBookAliases(m, 28, "os", "hos", "oseias", "hosea");
        addBookAliases(m, 29, "jl", "joe", "joel");
        addBookAliases(m, 30, "am", "amo", "amos");
        addBookAliases(m, 31, "ob", "oba", "obad", "obadias", "obadiah", "abdias");
        addBookAliases(m, 32, "jn", "jon", "jonas", "jonah");
        addBookAliases(m, 33, "mq", "mic", "miqueias", "micah");
        addBookAliases(m, 34, "na", "nah", "naum", "nahum");
        addBookAliases(m, 35, "hc", "hab", "habacuque", "habakkuk");
        addBookAliases(m, 36, "sf", "sof", "sofonias", "zep", "zeph", "zephaniah");
        addBookAliases(m, 37, "ag", "ageu", "hag", "haggai");
        addBookAliases(m, 38, "zc", "zac", "zacarias", "zec", "zech", "zechariah");
        addBookAliases(m, 39, "ml", "mal", "malaquias", "malachi");
        addBookAliases(m, 40, "mt", "mat", "matt", "mateus", "matthew");
        addBookAliases(m, 41, "mc", "mar", "mrk", "marcos", "mark");
        addBookAliases(m, 42, "lc", "luc", "luk", "lucas", "luke");
        addBookAliases(m, 43, "joao", "jhn", "john");
        addBookAliases(m, 44, "at", "ato", "atos", "act", "acts");
        addBookAliases(m, 45, "rm", "rom", "romanos", "romans");
        addBookAliases(m, 46, "1co", "1cor", "1corintios", "1corinthians");
        addBookAliases(m, 47, "2co", "2cor", "2corintios", "2corinthians");
        addBookAliases(m, 48, "gl", "gal", "galatas", "galatians");
        addBookAliases(m, 49, "ef", "efe", "efesios", "eph", "ephesians");
        addBookAliases(m, 50, "fp", "fil", "filipenses", "php", "phil", "philippians");
        addBookAliases(m, 51, "cl", "col", "colossenses", "colossians");
        addBookAliases(m, 52, "1ts", "1tes", "1tessalonicenses", "1th", "1thess", "1thessalonians");
        addBookAliases(m, 53, "2ts", "2tes", "2tessalonicenses", "2th", "2thess", "2thessalonians");
        addBookAliases(m, 54, "1tm", "1tim", "1timoteo", "1timothy");
        addBookAliases(m, 55, "2tm", "2tim", "2timoteo", "2timothy");
        addBookAliases(m, 56, "tt", "tit", "tito", "titus");
        addBookAliases(m, 57, "fm", "flm", "filemom", "filemon", "phm", "phlm", "philemon");
        addBookAliases(m, 58, "hb", "heb", "hebreus", "hebrews");
        addBookAliases(m, 59, "tg", "tia", "tiago", "jas", "jam", "james");
        addBookAliases(m, 60, "1pe", "1ped", "1pedro", "1pt", "1pet", "1peter");
        addBookAliases(m, 61, "2pe", "2ped", "2pedro", "2pt", "2pet", "2peter");
        addBookAliases(m, 62, "1jo", "1joao", "1jn", "1john");
        addBookAliases(m, 63, "2jo", "2joao", "2jn", "2john");
        addBookAliases(m, 64, "3jo", "3joao", "3jn", "3john");
        addBookAliases(m, 65, "jd", "jud", "judas", "jude");
        addBookAliases(m, 66, "ap", "apo", "apoc", "apocalipse", "rev", "revelation");
        // Deuterocanônicos (mesmos IDs 67..73 do canon/app.js)
        addBookAliases(m, 67, "tb", "tob", "tobias", "tobit");
        addBookAliases(m, 68, "jt", "jdt", "judite", "judith");
        addBookAliases(m, 69, "sb", "sab", "sabedoria", "wis", "wisdom");
        addBookAliases(m, 70, "eclo", "sir", "eclesiastico", "sirac", "siracide", "sirach", "ecclesiasticus");
        addBookAliases(m, 71, "br", "bar", "baruc", "baruque", "baruch");
        addBookAliases(m, 72, "1mc", "1mac", "1macabeus", "1macc", "1maccabees");
        addBookAliases(m, 73, "2mc", "2mac", "2macabeus", "2macc", "2maccabees");
        return m;
    }
}

// FIM ToolsMySwordBuilderEngine.java

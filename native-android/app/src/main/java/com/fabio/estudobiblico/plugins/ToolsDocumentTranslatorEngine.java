package com.fabio.estudobiblico.plugins;

import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.pdf.PdfRenderer;
import android.os.ParcelFileDescriptor;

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
import java.nio.charset.StandardCharsets;
import java.text.Normalizer;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.List;
import java.util.Locale;
import java.util.UUID;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.zip.CRC32;
import java.util.zip.ZipEntry;
import java.util.zip.ZipFile;
import java.util.zip.ZipOutputStream;

/**
 * Motor nativo do Tradutor de PDF e EPUB por IA (Fase 17D).
 * - Extrai livros inteiros em EPUB ou PDF preservando capítulos, subtítulos, citações e parágrafos.
 * - Divide automaticamente em blocos (chunks) dimensionados para a janela de saída da IA.
 * - Persiste cada trabalho de forma atômica em EstudoBiblico/Backups/DocTranslator/ para pausa e retomada.
 * - Remonta o livro traduzido em EPUB único válido (EPUB 2/3) ou PDF de livro físico (via ToolsEpubToPdfEngine).
 */
public final class ToolsDocumentTranslatorEngine {

    private static final int MAX_JOB_FILE_BYTES = 48 * 1024 * 1024;
    private static final int DEFAULT_MAX_CHUNK_CHARS = 3600;
    private static final int MIN_CHUNK_CHARS = 1200;
    private static final int MAX_CHUNK_CHARS = 9000;
    private static volatile boolean pdfBoxReady = false;

    private static final Pattern RE_CHAPTER_HEADING = Pattern.compile(
        "^(?:cap[ií]tulo|chapter|parte|part|livro|book|se[çc][ãa]o|section|pr[óo]logo|prologue|ep[íi]logo|epilogue|introdu[çc][ãa]o|introduction|pref[áa]cio|preface|ap[êe]ndice|appendix)\\b.{0,80}$",
        Pattern.CASE_INSENSITIVE
    );

    private ToolsDocumentTranslatorEngine() {}

    // =========================================================================
    // 1. DIRETÓRIOS E LISTAGEM / CARREGAMENTO DE TRABALHOS RETOMÁVEIS
    // =========================================================================

    public static File getJobsDir() {
        File dir = new File(AppWorkspaceStorage.getRootDir(), "Backups/DocTranslator");
        if (!dir.exists()) {
            dir.mkdirs();
        }
        return dir;
    }

    private static File getCoversDir() {
        File dir = new File(getJobsDir(), "covers");
        if (!dir.exists()) {
            dir.mkdirs();
        }
        return dir;
    }

    public static JSObject listJobs() throws Exception {
        File dir = getJobsDir();
        File[] files = dir.listFiles();
        List<JSObject> items = new ArrayList<>();

        if (files != null) {
            for (File f : files) {
                if (f == null || !f.isFile()) continue;
                String low = f.getName().toLowerCase(Locale.ROOT);
                if (!low.endsWith(".json") || low.endsWith(".tmp")) continue;
                try {
                    String raw = readFileUtf8(f, MAX_JOB_FILE_BYTES);
                    JSONObject job = new JSONObject(raw);
                    items.add(buildJobSummary(job, f));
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
        ret.put("jobsDir", dir.getAbsolutePath());
        ret.put("jobs", arr);
        return ret;
    }

    public static JSObject loadJob(String jobId) throws Exception {
        String safeId = sanitizeId(jobId);
        if (safeId.isEmpty()) {
            throw new IllegalArgumentException("ID do trabalho de tradução inválido.");
        }
        File f = new File(getJobsDir(), safeId + ".json");
        if (!f.exists() || !f.isFile()) {
            throw new IllegalArgumentException("Trabalho de tradução não encontrado: " + safeId);
        }
        String raw = readFileUtf8(f, MAX_JOB_FILE_BYTES);
        JSObject job = new JSObject(raw);

        JSObject ret = new JSObject();
        ret.put("ok", true);
        ret.put("job", job);
        ret.put("filePath", f.getAbsolutePath());
        return ret;
    }

    public static JSObject deleteJob(String jobId) throws Exception {
        String safeId = sanitizeId(jobId);
        if (safeId.isEmpty()) {
            throw new IllegalArgumentException("ID do trabalho inválido.");
        }
        File f = new File(getJobsDir(), safeId + ".json");
        File cov = new File(getCoversDir(), safeId + ".jpg");
        boolean deleted = !f.exists() || f.delete();
        if (cov.exists()) cov.delete();

        JSObject ret = new JSObject();
        ret.put("ok", deleted);
        ret.put("id", safeId);
        ret.put("deleted", deleted);
        return ret;
    }

    // =========================================================================
    // 2. CRIAÇÃO DE TRABALHO A PARTIR DE EPUB OU PDF (FATIAMENTO EM BLOCOS)
    // =========================================================================

    public static JSObject createJobFromFile(
        Context ctx,
        String filePath,
        JSObject options
    ) throws Exception {
        File sourceFile = new File(filePath == null ? "" : filePath.trim());
        if (!sourceFile.exists() || !sourceFile.isFile() || !sourceFile.canRead()) {
            throw new IllegalArgumentException("Arquivo não encontrado ou sem leitura: " + filePath);
        }

        String ext = getExtensionLower(sourceFile.getName());
        if (!"epub".equals(ext) && !"pdf".equals(ext)) {
            throw new IllegalArgumentException("Selecione um arquivo .epub ou .pdf para traduzir.");
        }

        int maxChunkChars = options != null
            ? Math.max(MIN_CHUNK_CHARS, Math.min(MAX_CHUNK_CHARS, options.optInt("maxChunkChars", DEFAULT_MAX_CHUNK_CHARS)))
            : DEFAULT_MAX_CHUNK_CHARS;
        String sourceLang = options != null ? options.optString("sourceLang", "auto").trim() : "auto";
        String customLang = options != null ? options.optString("customLang", "").trim() : "";
        String targetLang = options != null ? options.optString("targetLang", "pt-BR").trim() : "pt-BR";
        if (targetLang.isEmpty()) targetLang = "pt-BR";
        int startPage = options != null ? Math.max(1, options.optInt("startPage", 1)) : 1;
        int endPage = options != null ? Math.max(0, options.optInt("endPage", 0)) : 0;

        String jobId = "dt_" + System.currentTimeMillis();
        long now = System.currentTimeMillis();

        List<ExtractedChapter> chapters;
        String title;
        String author = "";
        String publisher = "";
        String coverSavedPath = "";
        int sourcePageCount = 0;

        if ("epub".equals(ext)) {
            try (ZipFile zip = new ZipFile(sourceFile)) {
                ToolsEpubToPdfEngine.ParsedBook book =
                    ToolsEpubToPdfEngine.parseEpubStructure(zip, sourceFile.getName(), false);
                if (book.chapters.isEmpty()) {
                    throw new IllegalStateException("Nenhum texto legível encontrado dentro deste EPUB.");
                }
                title = book.title.isEmpty() ? stripExt(sourceFile.getName()) : book.title;
                author = book.author;
                publisher = book.publisher;

                if (!book.coverZipPath.isEmpty()) {
                    Bitmap covBmp = ToolsEpubToPdfEngine.decodeZipBitmap(zip, book.coverZipPath, 900);
                    if (covBmp != null) {
                        try {
                            coverSavedPath = saveCoverBitmap(jobId, covBmp);
                        } finally {
                            covBmp.recycle();
                        }
                    }
                }

                chapters = new ArrayList<>();
                for (ToolsEpubToPdfEngine.ParsedChapter ch : book.chapters) {
                    ExtractedChapter ec = new ExtractedChapter();
                    ec.title = ch.title;
                    for (ToolsEpubToPdfEngine.ContentBlock blk : ch.blocks) {
                        if (blk == null) continue;
                        if (blk.type == ToolsEpubToPdfEngine.BlockType.IMAGE) continue;
                        if (blk.type == ToolsEpubToPdfEngine.BlockType.HR) {
                            ec.blocks.add(new SemanticPara("hr", "* * *"));
                            continue;
                        }
                        String clean = blk.text != null ? blk.text.trim() : "";
                        if (clean.isEmpty()) continue;
                        String bType = "p";
                        if (blk.type == ToolsEpubToPdfEngine.BlockType.H1 || blk.type == ToolsEpubToPdfEngine.BlockType.H2) {
                            bType = "h2";
                        } else if (blk.type == ToolsEpubToPdfEngine.BlockType.H3) {
                            bType = "h3";
                        } else if (blk.type == ToolsEpubToPdfEngine.BlockType.BLOCKQUOTE) {
                            bType = "blockquote";
                        } else if (blk.type == ToolsEpubToPdfEngine.BlockType.LIST_ITEM) {
                            bType = "li";
                        }
                        ec.blocks.add(new SemanticPara(bType, clean));
                    }
                    if (!ec.blocks.isEmpty()) {
                        chapters.add(ec);
                    }
                }
            }
        } else {
            // PDF via PDFBox Android
            ensurePdfBoxReady(ctx);
            PdfExtractBundle pdfBundle = extractPdfIntoChapters(sourceFile, startPage, endPage);
            chapters = pdfBundle.chapters;
            title = pdfBundle.title.isEmpty() ? stripExt(sourceFile.getName()) : pdfBundle.title;
            author = pdfBundle.author;
            sourcePageCount = pdfBundle.totalPages;

            if (chapters.isEmpty()) {
                throw new IllegalStateException(
                    "Nenhum texto selecionável foi encontrado neste PDF. Se for um PDF digitalizado apenas com imagens, aplique OCR primeiro."
                );
            }

            // Captura a página 1 como imagem de capa para manter identidade visual no EPUB/PDF traduzido
            coverSavedPath = renderPdfCoverPage(sourceFile, jobId);
        }

        // Converte os capítulos em blocos (chunks) respeitando o limite maxChunkChars
        JSArray chunksArr = new JSArray();
        int totalParagraphs = 0;
        int totalChars = 0;

        for (int cIdx = 0; cIdx < chapters.size(); cIdx++) {
            ExtractedChapter ch = chapters.get(cIdx);
            List<List<SemanticPara>> grouped = sliceChapterIntoChunks(ch.blocks, maxChunkChars);
            for (int part = 0; part < grouped.size(); part++) {
                List<SemanticPara> paras = grouped.get(part);
                JSArray pArr = new JSArray();
                int chunkChars = 0;
                for (SemanticPara sp : paras) {
                    JSObject pObj = new JSObject();
                    pObj.put("type", sp.type);
                    pObj.put("text", sp.text);
                    pArr.put(pObj);
                    chunkChars += sp.text.length();
                    totalParagraphs++;
                }
                totalChars += chunkChars;

                JSObject chunkObj = new JSObject();
                chunkObj.put("index", chunksArr.length());
                chunkObj.put("chapterIndex", cIdx);
                chunkObj.put("chapterTitle", ch.title);
                chunkObj.put("isChapterStart", part == 0);
                chunkObj.put("paragraphs", pArr);
                chunkObj.put("charCount", chunkChars);
                chunkObj.put("status", "pending");
                chunkObj.put("translatedChapterTitle", "");
                chunkObj.put("translatedParagraphs", new JSArray());
                chunkObj.put("error", "");
                chunkObj.put("modelId", "");
                chunkObj.put("updatedAt", 0L);
                chunksArr.put(chunkObj);
            }
        }

        if (chunksArr.length() == 0) {
            throw new IllegalStateException("Não foi possível segmentar texto traduzível neste documento.");
        }

        JSObject job = new JSObject();
        job.put("id", jobId);
        job.put("sourcePath", sourceFile.getAbsolutePath());
        job.put("sourceFileName", sourceFile.getName());
        job.put("sourceFormat", ext);
        job.put("sourceSizeBytes", sourceFile.length());
        job.put("sourcePageCount", sourcePageCount);
        job.put("title", title);
        job.put("translatedTitle", "");
        job.put("author", author);
        job.put("publisher", publisher);
        job.put("coverPath", coverSavedPath);
        job.put("sourceLang", sourceLang);
        job.put("customLang", customLang);
        job.put("targetLang", targetLang);
        job.put("maxChunkChars", maxChunkChars);
        job.put("chapterCount", chapters.size());
        job.put("totalChunks", chunksArr.length());
        job.put("completedChunks", 0);
        job.put("totalParagraphs", totalParagraphs);
        job.put("totalChars", totalChars);
        job.put("contextSummary", "");
        job.put("glossary", new JSArray());
        job.put("chunks", chunksArr);
        job.put("lastOutputPath", "");
        job.put("lastOutputFormat", "");
        job.put("createdAt", now);
        job.put("updatedAt", now);

        File targetFile = new File(getJobsDir(), jobId + ".json");
        writeFileUtf8Atomically(targetFile, job.toString());

        JSObject ret = new JSObject();
        ret.put("ok", true);
        ret.put("job", job);
        ret.put("filePath", targetFile.getAbsolutePath());
        return ret;
    }

    // =========================================================================
    // HELPERS INTERNOS DE EXTRAÇÃO E FATIAMENTO
    // =========================================================================

    private static final class SemanticPara {
        final String type;
        final String text;

        SemanticPara(String type, String text) {
            this.type = type != null ? type : "p";
            this.text = text != null ? text : "";
        }
    }

    private static final class ExtractedChapter {
        String title = "";
        final List<SemanticPara> blocks = new ArrayList<>();
    }

    private static final class PdfExtractBundle {
        String title = "";
        String author = "";
        int totalPages = 0;
        final List<ExtractedChapter> chapters = new ArrayList<>();
    }

    private static PdfExtractBundle extractPdfIntoChapters(File pdfFile, int reqStart, int reqEnd) throws Exception {
        PdfExtractBundle bundle = new PdfExtractBundle();

        try (PDDocument doc = PDDocument.load(pdfFile, MemoryUsageSetting.setupTempFileOnly())) {
            int totalPages = doc.getNumberOfPages();
            bundle.totalPages = totalPages;
            if (totalPages <= 0) return bundle;

            try {
                if (doc.getDocumentInformation() != null) {
                    bundle.title = safeStr(doc.getDocumentInformation().getTitle()).trim();
                    bundle.author = safeStr(doc.getDocumentInformation().getAuthor()).trim();
                }
            } catch (Exception ignored) {
            }

            int start = Math.max(1, Math.min(totalPages, reqStart));
            int end = reqEnd > 0 ? Math.min(totalPages, reqEnd) : totalPages;
            if (end < start) end = start;

            PDFTextStripper stripper = new PDFTextStripper();
            stripper.setSortByPosition(true);

            ExtractedChapter currentChapter = null;
            int sectionOrdinal = 0;
            int pagesInCurrentSection = 0;

            for (int p = start; p <= end; p++) {
                stripper.setStartPage(p);
                stripper.setEndPage(p);
                String rawPage = stripper.getText(doc);
                List<String> paras = reconstructPdfParagraphs(rawPage);
                if (paras.isEmpty()) continue;

                // Detecta se a primeira linha da página inicia um novo capítulo explícito
                String firstPara = paras.get(0);
                boolean looksLikeChapter = firstPara.length() <= 95 && RE_CHAPTER_HEADING.matcher(firstPara).matches();

                if (looksLikeChapter) {
                    sectionOrdinal++;
                    currentChapter = new ExtractedChapter();
                    currentChapter.title = firstPara;
                    bundle.chapters.add(currentChapter);
                    pagesInCurrentSection = 1;
                    for (int i = 1; i < paras.size(); i++) {
                        currentChapter.blocks.add(new SemanticPara("p", paras.get(i)));
                    }
                    continue;
                }

                // Se não houver marcadores explícitos de capítulo, agrupa em seções de até 12 páginas
                if (currentChapter == null || pagesInCurrentSection >= 12) {
                    sectionOrdinal++;
                    currentChapter = new ExtractedChapter();
                    int endRange = Math.min(end, p + 11);
                    currentChapter.title = (start == 1 && end == totalPages && totalPages <= 12)
                        ? (bundle.title.isEmpty() ? stripExt(pdfFile.getName()) : bundle.title)
                        : ("Seção " + sectionOrdinal + " (p. " + p + "–" + endRange + ")");
                    bundle.chapters.add(currentChapter);
                    pagesInCurrentSection = 0;
                }

                pagesInCurrentSection++;
                for (String para : paras) {
                    currentChapter.blocks.add(new SemanticPara("p", para));
                }
            }
        }

        // Remove capítulos eventualmente vazios
        List<ExtractedChapter> nonEmpty = new ArrayList<>();
        for (ExtractedChapter ch : bundle.chapters) {
            if (!ch.blocks.isEmpty()) nonEmpty.add(ch);
        }
        bundle.chapters.clear();
        bundle.chapters.addAll(nonEmpty);
        return bundle;
    }

    private static List<String> reconstructPdfParagraphs(String rawPage) {
        List<String> out = new ArrayList<>();
        if (rawPage == null || rawPage.trim().isEmpty()) return out;

        String normalized = rawPage.replace("\r\n", "\n").replace('\r', '\n');
        String[] rawLines = normalized.split("\n");
        StringBuilder cur = new StringBuilder();

        for (String rLine : rawLines) {
            String line = rLine.replaceAll("[\\t ]+", " ").trim();
            if (line.isEmpty()) {
                if (cur.length() > 0) {
                    out.add(cur.toString().trim());
                    cur.setLength(0);
                }
                continue;
            }
            // Ignora número isolado de página no topo/rodapé
            if (line.matches("^\\d{1,4}$")) continue;

            if (cur.length() == 0) {
                cur.append(line);
            } else {
                String prev = cur.toString();
                // Junta hifenização de quebra de linha ("teolo-\ngia" -> "teologia")
                if (prev.endsWith("-") && !prev.endsWith(" -") && Character.isLowerCase(line.charAt(0))) {
                    cur.setLength(cur.length() - 1);
                    cur.append(line);
                } else {
                    boolean prevEndedSentence = prev.endsWith(".") || prev.endsWith("!") || prev.endsWith("?")
                        || prev.endsWith(":") || prev.endsWith("”") || prev.endsWith("\"");
                    boolean looksNewHeading = line.length() <= 80 && RE_CHAPTER_HEADING.matcher(line).matches();
                    if (looksNewHeading || (prevEndedSentence && prev.length() >= 180 && Character.isUpperCase(line.charAt(0)))) {
                        out.add(prev.trim());
                        cur.setLength(0);
                        cur.append(line);
                    } else {
                        cur.append(' ').append(line);
                    }
                }
            }
        }
        if (cur.length() > 0) {
            out.add(cur.toString().trim());
        }
        return out;
    }

    private static List<List<SemanticPara>> sliceChapterIntoChunks(List<SemanticPara> blocks, int maxChars) {
        List<List<SemanticPara>> chunks = new ArrayList<>();
        List<SemanticPara> current = new ArrayList<>();
        int curChars = 0;

        for (SemanticPara sp : blocks) {
            if (sp == null) continue;
            // Se um único parágrafo for maior que maxChars, fatia por frases para não estourar o limite
            if (sp.text.length() > maxChars) {
                if (!current.isEmpty()) {
                    chunks.add(current);
                    current = new ArrayList<>();
                    curChars = 0;
                }
                for (String piece : splitOversizedParagraph(sp.text, maxChars)) {
                    List<SemanticPara> single = new ArrayList<>();
                    single.add(new SemanticPara(sp.type, piece));
                    chunks.add(single);
                }
                continue;
            }

            if (!current.isEmpty() && (curChars + sp.text.length() > maxChars || current.size() >= 18)) {
                chunks.add(current);
                current = new ArrayList<>();
                curChars = 0;
            }
            current.add(sp);
            curChars += sp.text.length() + 24;
        }

        if (!current.isEmpty()) {
            chunks.add(current);
        }
        return chunks;
    }

    private static List<String> splitOversizedParagraph(String text, int maxChars) {
        List<String> out = new ArrayList<>();
        String remaining = text.trim();
        while (remaining.length() > maxChars) {
            int cut = remaining.lastIndexOf(". ", maxChars);
            if (cut < maxChars / 2) cut = remaining.lastIndexOf(' ', maxChars);
            if (cut < maxChars / 3) cut = maxChars;
            else cut += 1;
            out.add(remaining.substring(0, cut).trim());
            remaining = remaining.substring(cut).trim();
        }
        if (!remaining.isEmpty()) out.add(remaining);
        return out;
    }

    private static String saveCoverBitmap(String jobId, Bitmap bmp) {
        try {
            File out = new File(getCoversDir(), sanitizeId(jobId) + ".jpg");
            try (FileOutputStream fos = new FileOutputStream(out)) {
                if (bmp.compress(Bitmap.CompressFormat.JPEG, 88, fos)) {
                    fos.flush();
                    return out.getAbsolutePath();
                }
            }
        } catch (Exception ignored) {
        }
        return "";
    }

    private static String renderPdfCoverPage(File pdfFile, String jobId) {
        ParcelFileDescriptor pfd = null;
        PdfRenderer renderer = null;
        PdfRenderer.Page page = null;
        Bitmap bmp = null;
        try {
            pfd = ParcelFileDescriptor.open(pdfFile, ParcelFileDescriptor.MODE_READ_ONLY);
            renderer = new PdfRenderer(pfd);
            if (renderer.getPageCount() <= 0) return "";
            page = renderer.openPage(0);
            int targetW = Math.min(840, Math.max(420, page.getWidth()));
            int targetH = Math.max(1, Math.round(page.getHeight() * ((float) targetW / (float) Math.max(1, page.getWidth()))));
            bmp = Bitmap.createBitmap(targetW, targetH, Bitmap.Config.ARGB_8888);
            Canvas c = new Canvas(bmp);
            c.drawColor(Color.WHITE);
            page.render(bmp, null, null, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY);
            return saveCoverBitmap(jobId, bmp);
        } catch (Exception ignored) {
            return "";
        } finally {
            if (bmp != null) try { bmp.recycle(); } catch (Exception ignored) {}
            if (page != null) try { page.close(); } catch (Exception ignored) {}
            if (renderer != null) try { renderer.close(); } catch (Exception ignored) {}
            if (pfd != null) try { pfd.close(); } catch (Exception ignored) {}
        }
    }

    private static JSObject buildJobSummary(JSONObject job, File file) {
        JSObject s = new JSObject();
        s.put("id", job.optString("id", stripExt(file.getName())));
        s.put("title", job.optString("title", ""));
        s.put("translatedTitle", job.optString("translatedTitle", ""));
        s.put("author", job.optString("author", ""));
        s.put("sourceFileName", job.optString("sourceFileName", ""));
        s.put("sourceFormat", job.optString("sourceFormat", ""));
        s.put("sourceLang", job.optString("sourceLang", "auto"));
        s.put("targetLang", job.optString("targetLang", "pt-BR"));
        s.put("chapterCount", job.optInt("chapterCount", 0));
        s.put("totalChunks", job.optInt("totalChunks", 0));
        s.put("completedChunks", job.optInt("completedChunks", 0));
        s.put("lastOutputPath", job.optString("lastOutputPath", ""));
        s.put("lastOutputFormat", job.optString("lastOutputFormat", ""));
        s.put("updatedAt", job.optLong("updatedAt", file.lastModified()));
        s.put("createdAt", job.optLong("createdAt", file.lastModified()));
        s.put("sizeBytes", file.length());
        return s;
    }

    private static synchronized void ensurePdfBoxReady(Context ctx) {
        if (!pdfBoxReady && ctx != null) {
            PDFBoxResourceLoader.init(ctx.getApplicationContext());
            pdfBoxReady = true;
        }
    }

// =========================================================================
    // 3. SALVAMENTO INCREMENTAL POR BLOCO, CONTEXTO E GLOSSÁRIO
    // =========================================================================

    public static JSObject saveChunkProgress(String jobId, int chunkIndex, JSObject payload) throws Exception {
        String safeId = sanitizeId(jobId);
        if (safeId.isEmpty()) {
            throw new IllegalArgumentException("ID do trabalho de tradução inválido.");
        }
        File targetFile = new File(getJobsDir(), safeId + ".json");
        if (!targetFile.exists() || !targetFile.isFile()) {
            throw new IllegalArgumentException("Trabalho de tradução não encontrado: " + safeId);
        }

        String raw = readFileUtf8(targetFile, MAX_JOB_FILE_BYTES);
        JSObject job = new JSObject(raw);
        JSONArray chunks = job.optJSONArray("chunks");
        if (chunks == null) {
            chunks = new JSONArray();
            job.put("chunks", chunks);
        }

        long now = System.currentTimeMillis();

        if (payload != null) {
            // Reabre todos os blocos com erro para nova tentativa, se solicitado
            if (payload.optBoolean("resetErrors", false)) {
                for (int i = 0; i < chunks.length(); i++) {
                    JSONObject ch = chunks.optJSONObject(i);
                    if (ch != null && "error".equals(ch.optString("status", ""))) {
                        ch.put("status", "pending");
                        ch.put("error", "");
                    }
                }
            }

            // Atualiza um bloco específico (quando chunkIndex >= 0)
            if (chunkIndex >= 0 && chunkIndex < chunks.length()) {
                JSONObject ch = chunks.optJSONObject(chunkIndex);
                if (ch != null) {
                    if (payload.has("status")) {
                        ch.put("status", safeStr(payload.optString("status", "pending")).trim());
                    }
                    if (payload.has("translatedChapterTitle")) {
                        ch.put("translatedChapterTitle", safeStr(payload.optString("translatedChapterTitle", "")).trim());
                    }
                    if (payload.has("translatedParagraphs")) {
                        JSONArray trParas = payload.optJSONArray("translatedParagraphs");
                        ch.put("translatedParagraphs", trParas != null ? trParas : new JSONArray());
                    }
                    if (payload.has("error")) {
                        ch.put("error", safeStr(payload.optString("error", "")));
                    }
                    if (payload.has("modelId")) {
                        ch.put("modelId", safeStr(payload.optString("modelId", "")));
                    }
                    ch.put("updatedAt", now);
                }
            }

            // Atualiza metadados globais do livro, contexto contínuo e glossário
            if (payload.has("translatedTitle")) {
                job.put("translatedTitle", safeStr(payload.optString("translatedTitle", "")).trim());
            }
            if (payload.has("author")) {
                job.put("author", safeStr(payload.optString("author", "")).trim());
            }
            if (payload.has("publisher")) {
                job.put("publisher", safeStr(payload.optString("publisher", "")).trim());
            }
            if (payload.has("contextSummary")) {
                job.put("contextSummary", safeStr(payload.optString("contextSummary", "")).trim());
            }
            if (payload.has("glossary")) {
                JSONArray gloss = payload.optJSONArray("glossary");
                job.put("glossary", gloss != null ? gloss : new JSONArray());
            }
            if (payload.has("sourceLang")) {
                job.put("sourceLang", safeStr(payload.optString("sourceLang", "auto")).trim());
            }
            if (payload.has("customLang")) {
                job.put("customLang", safeStr(payload.optString("customLang", "")).trim());
            }
            if (payload.has("targetLang")) {
                job.put("targetLang", safeStr(payload.optString("targetLang", "pt-BR")).trim());
            }
        }

        int completed = 0;
        int errorCount = 0;
        for (int i = 0; i < chunks.length(); i++) {
            JSONObject ch = chunks.optJSONObject(i);
            if (ch == null) continue;
            String st = ch.optString("status", "pending");
            if ("done".equals(st)) completed++;
            else if ("error".equals(st)) errorCount++;
        }

        job.put("totalChunks", chunks.length());
        job.put("completedChunks", completed);
        job.put("errorChunks", errorCount);
        job.put("updatedAt", now);

        writeFileUtf8Atomically(targetFile, job.toString());

        JSObject ret = new JSObject();
        ret.put("ok", true);
        ret.put("id", safeId);
        ret.put("completedChunks", completed);
        ret.put("totalChunks", chunks.length());
        ret.put("errorChunks", errorCount);
        ret.put("updatedAt", now);
        return ret;
    }

    // =========================================================================
    // 4. REMONTAGEM EM ARQUIVO ÚNICO (EPUB VÁLIDO E/OU PDF DE LIVRO FÍSICO)
    // =========================================================================

    private static final class AssembledChapter {
        String title = "";
        final List<SemanticPara> blocks = new ArrayList<>();
    }

    public static JSObject exportTranslatedBook(
        Context ctx,
        String jobId,
        String outputFormat,
        String outputDirPath,
        JSObject pdfOptions
    ) throws Exception {
        long t0 = System.currentTimeMillis();

        String safeId = sanitizeId(jobId);
        if (safeId.isEmpty()) {
            throw new IllegalArgumentException("ID do trabalho de tradução inválido.");
        }
        File jobFile = new File(getJobsDir(), safeId + ".json");
        if (!jobFile.exists() || !jobFile.isFile()) {
            throw new IllegalArgumentException("Trabalho de tradução não encontrado: " + safeId);
        }

        String raw = readFileUtf8(jobFile, MAX_JOB_FILE_BYTES);
        JSObject job = new JSObject(raw);
        JSONArray chunks = job.optJSONArray("chunks");
        if (chunks == null || chunks.length() == 0) {
            throw new IllegalStateException("Este trabalho não possui blocos para remontagem.");
        }

        String fmt = outputFormat == null ? "epub" : outputFormat.trim().toLowerCase(Locale.ROOT);
        if (!"epub".equals(fmt) && !"pdf".equals(fmt) && !"both".equals(fmt)) {
            fmt = "epub";
        }

        // Consolida os blocos de volta na estrutura original de capítulos
        java.util.TreeMap<Integer, AssembledChapter> chapterMap = new java.util.TreeMap<>();
        int translatedChunksCount = 0;

        for (int i = 0; i < chunks.length(); i++) {
            JSONObject ch = chunks.optJSONObject(i);
            if (ch == null) continue;

            int chapIdx = ch.optInt("chapterIndex", 0);
            AssembledChapter targetChap = chapterMap.get(chapIdx);
            if (targetChap == null) {
                targetChap = new AssembledChapter();
                targetChap.title = safeStr(ch.optString("chapterTitle", "")).trim();
                chapterMap.put(chapIdx, targetChap);
            }

            boolean isDone = "done".equals(ch.optString("status", ""));
            if (isDone) {
                translatedChunksCount++;
                String trTitle = safeStr(ch.optString("translatedChapterTitle", "")).trim();
                if (!trTitle.isEmpty() && (ch.optBoolean("isChapterStart", false) || targetChap.title.isEmpty())) {
                    targetChap.title = trTitle;
                }
            }

            JSONArray origParas = ch.optJSONArray("paragraphs");
            JSONArray trParas = isDone ? ch.optJSONArray("translatedParagraphs") : null;
            if (origParas == null) continue;

            for (int p = 0; p < origParas.length(); p++) {
                JSONObject pObj = origParas.optJSONObject(p);
                if (pObj == null) continue;
                String pType = safeStr(pObj.optString("type", "p")).trim();
                String origText = safeStr(pObj.optString("text", "")).trim();
                String finalText = origText;

                if (trParas != null && p < trParas.length()) {
                    String cand = safeStr(trParas.optString(p, "")).trim();
                    if (!cand.isEmpty()) {
                        finalText = cand;
                    }
                }

                if ("hr".equals(pType) || !finalText.isEmpty()) {
                    targetChap.blocks.add(new SemanticPara(pType, finalText));
                }
            }
        }

        List<AssembledChapter> chapters = new ArrayList<>();
        int seq = 0;
        for (AssembledChapter ac : chapterMap.values()) {
            if (ac.blocks.isEmpty()) continue;
            seq++;
            if (ac.title.isEmpty()) {
                ac.title = "Capítulo " + seq;
            }
            chapters.add(ac);
        }

        if (chapters.isEmpty()) {
            throw new IllegalStateException("Nenhum conteúdo válido encontrado para gerar o arquivo traduzido.");
        }

        String finalTitle = safeStr(job.optString("translatedTitle", "")).trim();
        if (finalTitle.isEmpty()) {
            finalTitle = safeStr(job.optString("title", "")).trim();
        }
        if (finalTitle.isEmpty()) {
            finalTitle = stripExt(job.optString("sourceFileName", "Livro_Traduzido"));
        }
        String finalAuthor = safeStr(job.optString("author", "")).trim();
        String finalPublisher = safeStr(job.optString("publisher", "")).trim();
        String targetLang = safeStr(job.optString("targetLang", "pt-BR")).trim();
        if (targetLang.isEmpty()) targetLang = "pt-BR";
        String coverPath = safeStr(job.optString("coverPath", "")).trim();

        File destDir = resolveExportDir(outputDirPath, job.optString("sourcePath", ""));
        if (!destDir.exists() && !destDir.mkdirs()) {
            throw new IllegalStateException("Não foi possível criar pasta de saída: " + destDir.getAbsolutePath());
        }

        String baseName = sanitizeFileName(finalTitle, "Livro_Traduzido") + " (PT-BR)";
        String epubPath = "";
        String pdfPath = "";
        int pdfPages = 0;
        long mainSizeBytes = 0L;
        String mainOutputPath = "";
        String mainFileName = "";

        if ("epub".equals(fmt) || "both".equals(fmt)) {
            File outEpub = ensureUniqueFile(destDir, baseName + ".epub");
            buildValidEpubFile(outEpub, finalTitle, finalAuthor, finalPublisher, targetLang, coverPath, chapters);
            epubPath = outEpub.getAbsolutePath();
            mainOutputPath = epubPath;
            mainFileName = outEpub.getName();
            mainSizeBytes = outEpub.length();
        }

        if ("pdf".equals(fmt) || "both".equals(fmt)) {
            File inputEpubForPdf;
            boolean deleteTempEpub = false;
            if (!epubPath.isEmpty()) {
                inputEpubForPdf = new File(epubPath);
            } else {
                inputEpubForPdf = new File(getJobsDir(), safeId + "_tmp_export.epub");
                buildValidEpubFile(inputEpubForPdf, finalTitle, finalAuthor, finalPublisher, targetLang, coverPath, chapters);
                deleteTempEpub = true;
            }

            try {
                File outPdf = ensureUniqueFile(destDir, baseName + " (Livro Fisico).pdf");
                JSObject effectivePdfOpts = new JSObject();
                if (pdfOptions != null) {
                    java.util.Iterator<String> it = pdfOptions.keys();
                    while (it.hasNext()) {
                        String k = it.next();
                        effectivePdfOpts.put(k, pdfOptions.opt(k));
                    }
                }
                effectivePdfOpts.put("title", finalTitle);
                if (!finalAuthor.isEmpty()) effectivePdfOpts.put("author", finalAuthor);
                if (!finalPublisher.isEmpty()) effectivePdfOpts.put("publisher", finalPublisher);

                JSObject pdfRes = ToolsEpubToPdfEngine.convertEpubToPdf(
                    ctx,
                    inputEpubForPdf.getAbsolutePath(),
                    outPdf.getAbsolutePath(),
                    effectivePdfOpts
                );
                pdfPath = pdfRes.optString("outputPath", outPdf.getAbsolutePath());
                pdfPages = pdfRes.optInt("pageCount", 0);
                File pdfFileObj = new File(pdfPath);
                mainOutputPath = pdfPath;
                mainFileName = pdfFileObj.getName();
                mainSizeBytes = pdfFileObj.length();
            } finally {
                if (deleteTempEpub && inputEpubForPdf.exists()) {
                    inputEpubForPdf.delete();
                }
            }
        }

        // Persiste o último arquivo gerado no registro do trabalho
        job.put("lastOutputPath", mainOutputPath);
        job.put("lastOutputFormat", fmt);
        job.put("updatedAt", System.currentTimeMillis());
        writeFileUtf8Atomically(jobFile, job.toString());

        long elapsedMs = System.currentTimeMillis() - t0;

        JSObject ret = new JSObject();
        ret.put("ok", true);
        ret.put("jobId", safeId);
        ret.put("format", fmt);
        ret.put("title", finalTitle);
        ret.put("outputPath", mainOutputPath);
        ret.put("fileName", mainFileName);
        ret.put("epubPath", epubPath);
        ret.put("pdfPath", pdfPath);
        ret.put("pdfPages", pdfPages);
        ret.put("chapterCount", chapters.size());
        ret.put("translatedChunks", translatedChunksCount);
        ret.put("totalChunks", chunks.length());
        ret.put("sizeBytes", mainSizeBytes);
        ret.put("elapsedMs", elapsedMs);
        return ret;
    }

    private static void buildValidEpubFile(
        File outFile,
        String title,
        String author,
        String publisher,
        String lang,
        String coverPath,
        List<AssembledChapter> chapters
    ) throws Exception {
        File parent = outFile.getParentFile();
        if (parent != null && !parent.exists() && !parent.mkdirs()) {
            throw new IllegalStateException("Não foi possível criar pasta: " + parent.getAbsolutePath());
        }

        File tmpFile = new File(parent, outFile.getName() + ".building_" + System.currentTimeMillis() + ".tmp");
        String bookUuid = "urn:uuid:" + UUID.randomUUID().toString();
        String safeLang = (lang == null || lang.trim().isEmpty()) ? "pt-BR" : lang.trim();

        byte[] coverBytes = null;
        if (coverPath != null && !coverPath.isEmpty()) {
            File covFile = new File(coverPath);
            if (covFile.exists() && covFile.isFile() && covFile.canRead()) {
                coverBytes = readFileBytes(covFile, 8 * 1024 * 1024);
            }
        }
        boolean hasCover = coverBytes != null && coverBytes.length > 0;

        try (FileOutputStream fos = new FileOutputStream(tmpFile);
             ZipOutputStream zos = new ZipOutputStream(fos)) {

            // 1. mimetype MUST be the first ZIP entry, STORED (uncompressed)
            byte[] mimeBytes = "application/epub+zip".getBytes(StandardCharsets.US_ASCII);
            CRC32 crc = new CRC32();
            crc.update(mimeBytes);
            ZipEntry mimeEntry = new ZipEntry("mimetype");
            mimeEntry.setMethod(ZipEntry.STORED);
            mimeEntry.setSize(mimeBytes.length);
            mimeEntry.setCompressedSize(mimeBytes.length);
            mimeEntry.setCrc(crc.getValue());
            zos.putNextEntry(mimeEntry);
            zos.write(mimeBytes);
            zos.closeEntry();

            // 2. META-INF/container.xml
            String containerXml =
                "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n" +
                "<container version=\"1.0\" xmlns=\"urn:oasis:names:tc:opendocument:xmlns:container\">\n" +
                "  <rootfiles>\n" +
                "    <rootfile full-path=\"OEBPS/content.opf\" media-type=\"application/oebps-package+xml\"/>\n" +
                "  </rootfiles>\n" +
                "</container>\n";
            writeZipUtf8(zos, "META-INF/container.xml", containerXml);

            // 3. OEBPS/style.css
            String css =
                "body { font-family: Georgia, serif; line-height: 1.65; margin: 5%; color: #1f1d1a; }\n" +
                "h1 { font-size: 1.55em; text-align: center; margin: 1.4em 0 1em; page-break-after: avoid; }\n" +
                "h2 { font-size: 1.22em; margin: 1.2em 0 0.6em; page-break-after: avoid; }\n" +
                "h3 { font-size: 1.06em; font-style: italic; margin: 1em 0 0.45em; page-break-after: avoid; }\n" +
                "p { text-align: justify; text-indent: 1.4em; margin: 0 0 0.45em; }\n" +
                "h1 + p, h2 + p, h3 + p { text-indent: 0; }\n" +
                "blockquote { margin: 0.9em 1.2em; padding-left: 0.9em; border-left: 2px solid #8a7e6e; font-style: italic; }\n" +
                "hr { border: 0; text-align: center; margin: 1.2em 0; }\n" +
                "li { margin: 0.25em 0; }\n" +
                ".cover-wrap { text-align: center; margin: 0; padding: 0; }\n" +
                ".cover-wrap img { max-width: 100%; max-height: 98vh; }\n";
            writeZipUtf8(zos, "OEBPS/style.css", css);

            // 4. Capa opcional (cover.jpg + cover.xhtml)
            if (hasCover) {
                ZipEntry covEntry = new ZipEntry("OEBPS/cover.jpg");
                zos.putNextEntry(covEntry);
                zos.write(coverBytes);
                zos.closeEntry();

                String coverXhtml =
                    "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n" +
                    "<!DOCTYPE html>\n" +
                    "<html xmlns=\"http://www.w3.org/1999/xhtml\" xml:lang=\"" + escapeXml(safeLang) + "\">\n" +
                    "<head><title>Capa</title><link rel=\"stylesheet\" type=\"text/css\" href=\"style.css\"/></head>\n" +
                    "<body><div class=\"cover-wrap\"><img src=\"cover.jpg\" alt=\"Capa\"/></div></body>\n" +
                    "</html>\n";
                writeZipUtf8(zos, "OEBPS/cover.xhtml", coverXhtml);
            }

            // 5. Capítulos em XHTML limpo + entradas para OPF, NCX e NAV
            StringBuilder manifestSb = new StringBuilder();
            StringBuilder spineSb = new StringBuilder();
            StringBuilder ncxNavSb = new StringBuilder();
            StringBuilder navListSb = new StringBuilder();

            manifestSb.append("    <item id=\"ncx\" href=\"toc.ncx\" media-type=\"application/x-dtbncx+xml\"/>\n");
            manifestSb.append("    <item id=\"nav\" href=\"nav.xhtml\" media-type=\"application/xhtml+xml\" properties=\"nav\"/>\n");
            manifestSb.append("    <item id=\"css\" href=\"style.css\" media-type=\"text/css\"/>\n");

            if (hasCover) {
                manifestSb.append("    <item id=\"cover-image\" href=\"cover.jpg\" media-type=\"image/jpeg\" properties=\"cover-image\"/>\n");
                manifestSb.append("    <item id=\"cover-page\" href=\"cover.xhtml\" media-type=\"application/xhtml+xml\"/>\n");
                spineSb.append("    <itemref idref=\"cover-page\"/>\n");
            }

            int playOrder = 1;
            for (int i = 0; i < chapters.size(); i++) {
                AssembledChapter ch = chapters.get(i);
                String chId = String.format(Locale.US, "ch_%03d", i + 1);
                String chFile = chId + ".xhtml";

                manifestSb.append("    <item id=\"").append(chId).append("\" href=\"").append(chFile)
                    .append("\" media-type=\"application/xhtml+xml\"/>\n");
                spineSb.append("    <itemref idref=\"").append(chId).append("\"/>\n");

                String escTitle = escapeXml(ch.title);
                ncxNavSb.append("    <navPoint id=\"navPoint-").append(playOrder)
                    .append("\" playOrder=\"").append(playOrder).append("\">\n")
                    .append("      <navLabel><text>").append(escTitle).append("</text></navLabel>\n")
                    .append("      <content src=\"").append(chFile).append("\"/>\n")
                    .append("    </navPoint>\n");
                navListSb.append("      <li><a href=\"").append(chFile).append("\">")
                    .append(escTitle).append("</a></li>\n");
                playOrder++;

                StringBuilder chHtml = new StringBuilder();
                chHtml.append("<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n")
                    .append("<!DOCTYPE html>\n")
                    .append("<html xmlns=\"http://www.w3.org/1999/xhtml\" xml:lang=\"").append(escapeXml(safeLang)).append("\">\n")
                    .append("<head>\n")
                    .append("  <meta charset=\"UTF-8\"/>\n")
                    .append("  <title>").append(escTitle).append("</title>\n")
                    .append("  <link rel=\"stylesheet\" type=\"text/css\" href=\"style.css\"/>\n")
                    .append("</head>\n")
                    .append("<body>\n")
                    .append("  <h1>").append(escTitle).append("</h1>\n");

                for (SemanticPara sp : ch.blocks) {
                    if ("hr".equals(sp.type)) {
                        chHtml.append("  <hr/>\n");
                        continue;
                    }
                    String bodyEsc = escapeXml(sp.text).replace("\n", "<br/>");
                    if ("h2".equals(sp.type)) {
                        chHtml.append("  <h2>").append(bodyEsc).append("</h2>\n");
                    } else if ("h3".equals(sp.type)) {
                        chHtml.append("  <h3>").append(bodyEsc).append("</h3>\n");
                    } else if ("blockquote".equals(sp.type)) {
                        chHtml.append("  <blockquote><p>").append(bodyEsc).append("</p></blockquote>\n");
                    } else if ("li".equals(sp.type)) {
                        chHtml.append("  <p>• ").append(bodyEsc).append("</p>\n");
                    } else {
                        chHtml.append("  <p>").append(bodyEsc).append("</p>\n");
                    }
                }

                chHtml.append("</body>\n</html>\n");
                writeZipUtf8(zos, "OEBPS/" + chFile, chHtml.toString());
            }

            // 6. OEBPS/nav.xhtml (EPUB 3)
            String navXhtml =
                "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n" +
                "<!DOCTYPE html>\n" +
                "<html xmlns=\"http://www.w3.org/1999/xhtml\" xmlns:epub=\"http://www.idpf.org/2007/ops\" xml:lang=\"" + escapeXml(safeLang) + "\">\n" +
                "<head><meta charset=\"UTF-8\"/><title>Sumário</title><link rel=\"stylesheet\" type=\"text/css\" href=\"style.css\"/></head>\n" +
                "<body>\n" +
                "  <nav epub:type=\"toc\" id=\"toc\">\n" +
                "    <h1>Sumário</h1>\n" +
                "    <ol>\n" +
                navListSb.toString() +
                "    </ol>\n" +
                "  </nav>\n" +
                "</body>\n" +
                "</html>\n";
            writeZipUtf8(zos, "OEBPS/nav.xhtml", navXhtml);

            // 7. OEBPS/toc.ncx (EPUB 2 compat)
            String ncxXml =
                "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n" +
                "<ncx xmlns=\"http://www.daisy.org/z3986/2005/ncx/\" version=\"2005-1\">\n" +
                "  <head>\n" +
                "    <meta name=\"dtb:uid\" content=\"" + escapeXml(bookUuid) + "\"/>\n" +
                "    <meta name=\"dtb:depth\" content=\"1\"/>\n" +
                "    <meta name=\"dtb:totalPageCount\" content=\"0\"/>\n" +
                "    <meta name=\"dtb:maxPageNumber\" content=\"0\"/>\n" +
                "  </head>\n" +
                "  <docTitle><text>" + escapeXml(title) + "</text></docTitle>\n" +
                "  <navMap>\n" +
                ncxNavSb.toString() +
                "  </navMap>\n" +
                "</ncx>\n";
            writeZipUtf8(zos, "OEBPS/toc.ncx", ncxXml);

            // 8. OEBPS/content.opf
            StringBuilder opf = new StringBuilder();
            opf.append("<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n")
                .append("<package xmlns=\"http://www.idpf.org/2007/opf\" version=\"2.0\" unique-identifier=\"BookId\">\n")
                .append("  <metadata xmlns:dc=\"http://purl.org/dc/elements/1.1/\" xmlns:opf=\"http://www.idpf.org/2007/opf\">\n")
                .append("    <dc:identifier id=\"BookId\">").append(escapeXml(bookUuid)).append("</dc:identifier>\n")
                .append("    <dc:title>").append(escapeXml(title)).append("</dc:title>\n")
                .append("    <dc:language>").append(escapeXml(safeLang)).append("</dc:language>\n");
            if (author != null && !author.isEmpty()) {
                opf.append("    <dc:creator>").append(escapeXml(author)).append("</dc:creator>\n");
            }
            if (publisher != null && !publisher.isEmpty()) {
                opf.append("    <dc:publisher>").append(escapeXml(publisher)).append("</dc:publisher>\n");
            }
            if (hasCover) {
                opf.append("    <meta name=\"cover\" content=\"cover-image\"/>\n");
            }
            opf.append("  </metadata>\n")
                .append("  <manifest>\n")
                .append(manifestSb)
                .append("  </manifest>\n")
                .append("  <spine toc=\"ncx\">\n")
                .append(spineSb)
                .append("  </spine>\n")
                .append("</package>\n");
            writeZipUtf8(zos, "OEBPS/content.opf", opf.toString());

            zos.finish();
            fos.flush();
        } catch (Exception e) {
            tmpFile.delete();
            throw e;
        }

        if (outFile.exists()) outFile.delete();
        if (!tmpFile.renameTo(outFile)) {
            tmpFile.delete();
            throw new IllegalStateException("Falha ao finalizar o EPUB traduzido em: " + outFile.getAbsolutePath());
        }
    }

    private static void writeZipUtf8(ZipOutputStream zos, String entryName, String content) throws Exception {
        ZipEntry entry = new ZipEntry(entryName);
        zos.putNextEntry(entry);
        zos.write(content.getBytes(StandardCharsets.UTF_8));
        zos.closeEntry();
    }

    private static File resolveExportDir(String customDir, String sourcePath) {
        String clean = customDir == null ? "" : customDir.trim();
        if ("library".equalsIgnoreCase(clean)) {
            return new File(AppWorkspaceStorage.getRootDir(), "Modulos/Biblioteca");
        }
        if ("same".equalsIgnoreCase(clean) && sourcePath != null && !sourcePath.trim().isEmpty()) {
            File parent = new File(sourcePath.trim()).getParentFile();
            if (parent != null && parent.exists() && parent.isDirectory()) {
                return parent;
            }
        }
        if (!clean.isEmpty() && !"exports".equalsIgnoreCase(clean)) {
            return new File(clean);
        }
        return new File(AppWorkspaceStorage.getRootDir(), "Exportacoes");
    }

    // =========================================================================
    // 5. HELPERS DE ARQUIVO, SANITIZAÇÃO E XML
    // =========================================================================

    private static String readFileUtf8(File file, int maxBytes) throws Exception {
        byte[] bytes = readFileBytes(file, maxBytes);
        return new String(bytes, StandardCharsets.UTF_8);
    }

    private static byte[] readFileBytes(File file, int maxBytes) throws Exception {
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
            return baos.toByteArray();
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
            throw new IllegalStateException("Falha ao salvar trabalho em: " + target.getAbsolutePath());
        }
    }

    private static File ensureUniqueFile(File dir, String fileName) {
        File cand = new File(dir, fileName);
        if (!cand.exists()) return cand;
        int dot = fileName.lastIndexOf('.');
        String base = dot > 0 ? fileName.substring(0, dot) : fileName;
        String ext = dot > 0 ? fileName.substring(dot) : "";
        for (int i = 2; i < 999; i++) {
            File next = new File(dir, base + " (" + i + ")" + ext);
            if (!next.exists()) return next;
        }
        return new File(dir, base + "_" + System.currentTimeMillis() + ext);
    }

    private static String sanitizeId(String raw) {
        if (raw == null) return "";
        return raw.trim().replaceAll("[^a-zA-Z0-9_-]", "");
    }

    private static String sanitizeFileName(String raw, String fallback) {
        String s = raw == null ? "" : raw.trim();
        if (s.isEmpty()) return fallback;
        String norm = Normalizer.normalize(s, Normalizer.Form.NFD)
            .replaceAll("\\p{InCombiningDiacriticalMarks}+", "");
        String safe = norm
            .replaceAll("[\\\\/:*?\"<>|\\r\\n]+", " ")
            .replaceAll("\\s+", " ")
            .trim();
        if (safe.isEmpty()) return fallback;
        return safe.length() > 85 ? safe.substring(0, 85).trim() : safe;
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

    private static String escapeXml(String raw) {
        if (raw == null || raw.isEmpty()) return "";
        StringBuilder sb = new StringBuilder(raw.length() + 16);
        for (int i = 0; i < raw.length(); i++) {
            char c = raw.charAt(i);
            if (c == '&') sb.append("&amp;");
            else if (c == '<') sb.append("&lt;");
            else if (c == '>') sb.append("&gt;");
            else if (c == '"') sb.append("&quot;");
            else if (c == '\'') sb.append("&apos;");
            else if (c >= 0x20 || c == '\n' || c == '\r' || c == '\t') sb.append(c);
        }
        return sb.toString();
    }
}

// FIM ToolsDocumentTranslatorEngine.java

package com.fabio.estudobiblico.plugins;

import android.content.ContentValues;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import android.os.Environment;
import android.os.Process;
import android.util.Log;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.PriorityBlockingQueue;
import java.util.concurrent.ThreadFactory;
import java.util.concurrent.ThreadPoolExecutor;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicLong;

/**
 * Plugin Capacitor da Biblioteca (v6.7 — 4 Pools Dedicados com Fila Prioritária para PDF +
 * Capas em Alta Qualidade até 640px + Extração PDF / Google Imagens Interativo / Análise Visual Off-line).
 */
@CapacitorPlugin(name = "LibraryReader")
public class LibraryReaderPlugin extends Plugin {

    private LibraryCatalogDb catalogDb;
    private EpubPdfEngine engine;
    private PdfOfflineOcrEngine pdfOcrEngine;
    private PdfTextCacheDb pdfTextCacheDb;
    private PdfGeometryAndSpreadEngine pdfGeoEngine;

    private ExecutorService dbExecutor;
    private ThreadPoolExecutor pdfRenderExecutor;
    private ExecutorService coverExecutor;
    private ExecutorService heavyExecutor;
    /** Fila ÚNICA do trabalho pesado de PDF (auditoria/separador/
     * correção/revisor/manuais): serializar evita dois picos de
     * PdfRenderer+PDFBox+ML Kit ao mesmo tempo matando o processo
     * por memória e fechando o app sem exceção para capturar. */
    private ExecutorService pdfHeavyExecutor;

    private final AtomicLong renderTaskSeq = new AtomicLong(0L);
    private final AtomicLong latestPdfGeneration = new AtomicLong(0L);

    @Override
    public void load() {
        super.load();
        this.catalogDb = new LibraryCatalogDb(getContext());
        this.engine = new EpubPdfEngine(getContext());
        this.pdfOcrEngine = new PdfOfflineOcrEngine(getContext());
        this.pdfTextCacheDb = new PdfTextCacheDb(getContext());
        this.pdfGeoEngine = new PdfGeometryAndSpreadEngine(getContext(), this.pdfTextCacheDb);
        initExecutors();
        // Liga corrigidos legados ao original único (oculta o original nas
        // listas sem apagar arquivo nem registro). Fora da fila do banco
        // para nunca atrasar a abertura da estante (getSummary/queryBooks).
        heavyExecutor.execute(() -> {
            try { catalogDb.linkLegacyCorrectedBooks(); } catch (Exception ignored) {}
        });
    }

    private void initExecutors() {
        if (dbExecutor == null || dbExecutor.isShutdown()) {
            dbExecutor = Executors.newFixedThreadPool(
                3,
                createThreadFactory("lib-db", Process.THREAD_PRIORITY_DEFAULT)
            );
        }
        if (pdfRenderExecutor == null || pdfRenderExecutor.isShutdown()) {
            pdfRenderExecutor = new ThreadPoolExecutor(
                1,
                1,
                0L,
                TimeUnit.MILLISECONDS,
                new PriorityBlockingQueue<Runnable>(),
                createThreadFactory("lib-pdf", Process.THREAD_PRIORITY_DISPLAY)
            );
        }
        if (coverExecutor == null || coverExecutor.isShutdown()) {
            coverExecutor = Executors.newFixedThreadPool(
                4,
                createThreadFactory("lib-cover", Process.THREAD_PRIORITY_BACKGROUND)
            );
        }
        if (heavyExecutor == null || heavyExecutor.isShutdown()) {
            heavyExecutor = Executors.newFixedThreadPool(
                2,
                createThreadFactory("lib-heavy", Process.THREAD_PRIORITY_LOWEST)
            );
        }
        if (pdfHeavyExecutor == null || pdfHeavyExecutor.isShutdown()) {
            pdfHeavyExecutor = Executors.newSingleThreadExecutor(
                createThreadFactory("lib-pdf-heavy", Process.THREAD_PRIORITY_LOWEST)
            );
        }
    }

    private static ThreadFactory createThreadFactory(final String prefix, final int androidPriority) {
        final AtomicInteger counter = new AtomicInteger(1);
        return new ThreadFactory() {
            @Override
            public Thread newThread(final Runnable r) {
                Thread t = new Thread(new Runnable() {
                    @Override
                    public void run() {
                        try {
                            Process.setThreadPriority(androidPriority);
                        } catch (Exception ignored) {
                        }
                        r.run();
                    }
                }, prefix + "-" + counter.getAndIncrement());
                t.setDaemon(true);
                return t;
            }
        };
    }

    @Override
    protected void handleOnDestroy() {
        if (engine != null) {
            engine.closeActivePdf();
        }
        if (pdfOcrEngine != null) {
            pdfOcrEngine.close();
        }
        if (pdfGeoEngine != null) {
            pdfGeoEngine.close();
        }
        shutdownExecutor(pdfRenderExecutor);
        pdfRenderExecutor = null;
        shutdownExecutor(coverExecutor);
        coverExecutor = null;
        shutdownExecutor(dbExecutor);
        dbExecutor = null;
        shutdownExecutor(heavyExecutor);
        heavyExecutor = null;
        shutdownExecutor(pdfHeavyExecutor);
        pdfHeavyExecutor = null;
        if (pdfTextCacheDb != null) {
            try { pdfTextCacheDb.close(); } catch (Exception ignored) {}
        }
        if (catalogDb != null) {
            try { catalogDb.close(); } catch (Exception ignored) {}
        }
        super.handleOnDestroy();
    }

    private static void shutdownExecutor(ExecutorService exec) {
        if (exec != null) {
            try { exec.shutdownNow(); } catch (Exception ignored) {}
        }
    }

    private void runOnPool(ExecutorService pool, PluginCall call, Runnable task) {
        initExecutors();
        ExecutorService target = pool != null ? pool : dbExecutor;
        target.execute(() -> {
            try {
                task.run();
            } catch (OutOfMemoryError oom) {
                System.gc();
                Log.e("LibraryReader", "Memória insuficiente [detalhe técnico: " + oom + "]", oom);
                call.reject("Memória insuficiente para processar este arquivo; a operação foi interrompida com segurança, nenhum arquivo anterior foi apagado por esta falha e o aplicativo continua aberto. Tente de novo com menos aplicativos abertos.");
            } catch (Throwable t) {
                call.reject(userFacingReject(t,
                    "Não foi possível concluir esta operação na Biblioteca. Nenhum arquivo anterior foi apagado por esta falha."));
            }
        });
    }

    private void runDb(PluginCall call, Runnable task) {
        initExecutors();
        runOnPool(dbExecutor, call, task);
    }

    private void runCover(PluginCall call, Runnable task) {
        initExecutors();
        runOnPool(coverExecutor, call, task);
    }

    private void runHeavy(PluginCall call, Runnable task) {
        initExecutors();
        runOnPool(heavyExecutor, call, task);
    }

    /** Trabalho pesado de PDF: um de cada vez, sempre. */
    private void runPdfHeavy(PluginCall call, Runnable task) {
        initExecutors();
        runOnPool(pdfHeavyExecutor, call, task);
    }

    private void runPdfPriority(int priority, long generation, PluginCall call, Runnable task) {
        initExecutors();
        if (priority <= 1 && generation > 0L) {
            updateLatestGeneration(generation);
        }
        pdfRenderExecutor.execute(new PriorityRenderTask(
            priority,
            renderTaskSeq.incrementAndGet(),
            generation,
            call,
            task
        ));
    }

    private void updateLatestGeneration(long nextGen) {
        while (true) {
            long prev = latestPdfGeneration.get();
            if (nextGen <= prev) return;
            if (latestPdfGeneration.compareAndSet(prev, nextGen)) return;
        }
    }

    private final class PriorityRenderTask implements Runnable, Comparable<PriorityRenderTask> {
        private final int priority;
        private final long seq;
        private final long generation;
        private final PluginCall call;
        private final Runnable task;

        PriorityRenderTask(int priority, long seq, long generation, PluginCall call, Runnable task) {
            this.priority = priority;
            this.seq = seq;
            this.generation = generation;
            this.call = call;
            this.task = task;
        }

        @Override
        public int compareTo(PriorityRenderTask other) {
            int cmp = Integer.compare(this.priority, other.priority);
            if (cmp != 0) return cmp;
            return Long.compare(this.seq, other.seq);
        }

        @Override
        public void run() {
            if (priority >= 5 && generation > 0L && generation < latestPdfGeneration.get()) {
                JSObject cancelled = new JSObject();
                cancelled.put("ok", false);
                cancelled.put("cancelled", true);
                call.resolve(cancelled);
                return;
            }
            try {
                task.run();
            } catch (Throwable t) {
                String msg = t.getMessage();
                call.reject(msg != null && !msg.trim().isEmpty() ? msg : "Erro ao renderizar PDF.");
            }
        }
    }

    private void saveBookCoverPathInDb(long bookId, String coverPath) {
        if (bookId <= 0 || catalogDb == null) return;
        SQLiteDatabase db = catalogDb.getWritableDatabase();
        ContentValues cv = new ContentValues();
        cv.put("cover_path", coverPath != null ? coverPath.trim() : "");
        db.update("library_books", cv, "id=?", new String[] { String.valueOf(bookId) });
    }

    private JSObject registerBookFileInCatalog(File f, String categoryPath) {
        return registerBookFileInCatalog(f, categoryPath, "");
    }

    private JSObject registerBookFileInCatalog(File f, String categoryPath, String correctedFromPath) {
        String low = f.getName().toLowerCase(Locale.ROOT);
        String fmt = low.endsWith(".pdf") ? "pdf" : (low.endsWith(".epub") ? "epub" : "");
        if (fmt.isEmpty()) {
            throw new IllegalArgumentException("Apenas arquivos .pdf e .epub são suportados.");
        }

        String abs = f.getAbsolutePath();
        String lowerKey = abs.startsWith("/storage/emulated/0/")
            ? ("/sdcard/" + abs.substring("/storage/emulated/0/".length())).toLowerCase(Locale.ROOT)
            : abs.toLowerCase(Locale.ROOT);

        String normCat = LibraryCatalogDb.normalizeCategoryPath(categoryPath);
        SQLiteDatabase db = catalogDb.getWritableDatabase();
        if ((correctedFromPath != null && !correctedFromPath.trim().isEmpty())
            || LibraryCatalogDb.isGeneratedCorrectedFileName(f.getName())) {
            // Regenerar após reset/substituição: desfaz exclusão antiga
            // deste caminho (inclusive corrigida parcial sem vínculo).
            try {
                db.delete("library_excluded_paths", "lower_path=?", new String[] { lowerKey });
            } catch (Exception ignored) {
            }
        }
        if (normCat.isEmpty()) {
            normCat = catalogDb.lookupPendingCategoryForFile(db, f, lowerKey);
        }
        int slash = normCat.indexOf('/');
        String grp = slash >= 0 ? normCat.substring(0, slash).trim() : normCat;
        String sub = slash >= 0 ? normCat.substring(slash + 1).trim() : "";

        String fileName = f.getName();
        int dot = fileName.lastIndexOf('.');
        String title = dot > 0 ? fileName.substring(0, dot).trim() : fileName;

        long existingId = -1;
        try (Cursor c = db.rawQuery("SELECT id FROM library_books WHERE lower_path=?", new String[] { lowerKey })) {
            if (c.moveToFirst()) existingId = c.getLong(0);
        }

        long bookId;
        if (existingId > 0) {
            bookId = existingId;
            ContentValues upd = new ContentValues();
            upd.put("file_size", f.length());
            upd.put("is_hidden", 0);
            if (correctedFromPath != null && !correctedFromPath.trim().isEmpty()) {
                upd.put("corrected_from_lower_path", LibraryCatalogDb.canonicalPathKey(correctedFromPath));
            }
            db.update("library_books", upd, "id=?", new String[] { String.valueOf(bookId) });
            if (!normCat.isEmpty()) {
                catalogDb.updateBookMeta(bookId, null, null, null, null, null, null, normCat, null, null, null, null);
            }
        } else {
            long now = System.currentTimeMillis();
            ContentValues cv = new ContentValues();
            cv.put("path", abs);
            cv.put("lower_path", lowerKey);
            cv.put("file_name", fileName);
            cv.put("title", title);
            cv.put("author", "");
            cv.put("description", "");
            cv.put("format", fmt);
            cv.put("category_path", normCat);
            cv.put("all_categories", normCat.isEmpty() ? "" : ("\n" + normCat + "\n"));
            cv.put("group_name", grp);
            cv.put("subgroup_name", sub);
            cv.put("genres", "");
            cv.put("series", "");
            cv.put("book_genre", "");
            cv.put("subject", "");
            cv.put("publisher", "");
            cv.put("pub_year", 0);
            cv.put("cover_path", "");
            cv.put("is_favorite", 0);
            cv.put("is_pinned", 0);
            cv.put("pinned_order", 0);
            cv.put("custom_sort", 0);
            cv.put("rating", 0);
            cv.put("added_at", now);
            cv.put("last_opened_at", 0);
            cv.put("current_page", 0);
            cv.put("total_pages", 0);
            cv.put("current_chapter", 0);
            cv.put("progress_pct", 0);
            cv.put("raw_position", "");
            cv.put("used_time_ms", 0);
            cv.put("meta_source", "");
            cv.put("meta_updated_at", 0);
            cv.put("meta_ai_note", "");
            cv.put("file_size", f.length());
            cv.put("is_hidden", 0);
            cv.put("corrected_from_lower_path",
                (correctedFromPath == null || correctedFromPath.trim().isEmpty())
                    ? "" : LibraryCatalogDb.canonicalPathKey(correctedFromPath));
            bookId = db.insertWithOnConflict("library_books", null, cv, SQLiteDatabase.CONFLICT_REPLACE);
            if (!normCat.isEmpty()) {
                catalogDb.createGroup(normCat);
            }
        }

        JSObject out = new JSObject();
        out.put("ok", bookId > 0);
        out.put("id", bookId);
        out.put("title", title);
        out.put("format", fmt);
        out.put("path", abs);
        out.put("fileName", fileName);
        out.put("fileSize", f.length());
        out.put("categoryPath", normCat);
        return out;
    }

    // =========================================================================
    // UM ÚNICO CORRIGIDO POR LIVRO (substituição automática)
    // Todo caminho que gera e registra uma nova versão corrigida passa
    // por aqui: registra a nova primeiro e depois exclui arquivo +
    // registro das anteriores do mesmo original (LibraryBookActions,
    // sem confirmação: pedido do Fabio "se criar mais de um, exclua o
    // anterior"). Falha de exclusão é relatada em pt-BR no retorno
    // (previousDeletionFailures) e na mensagem, sem fingir sucesso e
    // sem derrubar a nova versão já registrada.
    // =========================================================================

    private List<String> replacementOutputDirs(String outputDir) {
        List<String> dirs = new ArrayList<>();
        if (outputDir != null && !outputDir.trim().isEmpty()) {
            dirs.add(outputDir.trim());
        }
        File docs = Environment.getExternalStoragePublicDirectory(
            Environment.DIRECTORY_DOCUMENTS);
        if (docs != null) {
            dirs.add(new File(docs, "EstudoBiblico/PDFs_Separados").getAbsolutePath());
        }
        return dirs;
    }

    /** Mescla o resultado da substituição no retorno e na mensagem. */
    private void mergeReplacementInto(JSObject res, JSObject replacement) {
        if (res == null || replacement == null) return;
        int replaced = replacement.optInt("replacedPreviousCount", 0);
        res.put("replacedPreviousCount",
            res.optInt("replacedPreviousCount", 0) + replaced);
        JSONArray mergedFailures = res.optJSONArray("previousDeletionFailures");
        if (mergedFailures == null) mergedFailures = new JSONArray();
        JSONArray newFailures = replacement.optJSONArray("previousDeletionFailures");
        if (newFailures != null) {
            for (int i = 0; i < newFailures.length(); i++) {
                mergedFailures.put(newFailures.optString(i, ""));
            }
        }
        res.put("previousDeletionFailures", mergedFailures);
        StringBuilder msg = new StringBuilder(res.optString("message", ""));
        if (replaced > 0) {
            msg.append(" Versão(ões) anterior(es) do mesmo livro excluída(s): ")
                .append(replaced)
                .append(" (arquivo e registro), restando só esta corrigida.");
        }
        if (newFailures != null && newFailures.length() > 0) {
            msg.append(" Atenção: não foi possível excluir ")
                .append(newFailures.length())
                .append(" versão(ões) anterior(es); ela(s) continua(m) na Biblioteca/pasta (ver relatório).");
        }
        res.put("message", msg.toString());
    }

    /** Garante os campos do contrato em caminhos sem ciclo de refaz. */
    private void ensureAttemptContract(JSObject res, String singleAttemptNote) {
        if (res == null) return;
        if (!res.has("attemptsUsed")) res.put("attemptsUsed", 1);
        if (!res.has("attemptsReport")) {
            JSONArray report = new JSONArray();
            report.put(singleAttemptNote);
            res.put("attemptsReport", report);
        }
        if (!res.has("replacedPreviousCount")) res.put("replacedPreviousCount", 0);
        if (!res.has("previousDeletionFailures")) {
            res.put("previousDeletionFailures", new JSONArray());
        }
        if (!res.has("keptPreviousBetter")) res.put("keptPreviousBetter", false);
    }

    /**
     * Versões corrigidas anteriores do mesmo original (vinculadas no
     * catálogo ou arquivo gerado de mesmo nome-base nas pastas de
     * destino), excluindo a recém-gerada e o próprio original. É a
     * lista da trava "nunca substituir melhor por pior": sem ela, o
     * separador direto apagou a Resenha boa com texto ("OCR Local") e
     * deixou a versão sem texto ("Corrigido e Separado", 0 caracteres).
     */
    private List<File> findPreviousCorrectedFiles(
        String originalPath, File generated, String outputDir
    ) {
        java.util.Map<String, File> found = new LinkedHashMap<>();
        String generatedKey = generated == null ? ""
            : LibraryCatalogDb.canonicalPathKey(generated.getAbsolutePath());
        String originalKey = (originalPath == null || originalPath.trim().isEmpty())
            ? "" : LibraryCatalogDb.canonicalPathKey(originalPath.trim());
        String baseSource = !originalKey.isEmpty()
            ? new File(originalPath.trim()).getName()
            : (generated != null ? generated.getName() : "");
        String baseKey = LibraryCatalogDb.stripGeneratedSuffixes(baseSource)
            .toLowerCase(Locale.ROOT);
        if (baseKey.isEmpty()) return new ArrayList<>(found.values());
        try {
            SQLiteDatabase db = catalogDb.getReadableDatabase();
            if (!originalKey.isEmpty()) {
                try (Cursor c = db.rawQuery(
                    "SELECT path, file_name FROM library_books "
                        + "WHERE corrected_from_lower_path=?",
                    new String[] { originalKey })) {
                    while (c.moveToNext()) {
                        String path = c.getString(0);
                        String fileName = c.getString(1);
                        if (path == null || fileName == null) continue;
                        if (!LibraryCatalogDb.isGeneratedCorrectedFileName(fileName)) continue;
                        String key = LibraryCatalogDb.canonicalPathKey(path);
                        if (key.equals(generatedKey) || key.equals(originalKey)) continue;
                        File f = new File(path);
                        if (f.exists() && f.isFile()) found.put(key, f);
                    }
                }
            }
        } catch (Throwable ignored) {
        }
        // Homônimo: outro original de mesmo nome-base torna a varredura
        // de pasta ambígua (pode ser corrigida de outro livro); nesse
        // caso só as vinculadas acima contam para a comparação.
        boolean ambiguousBase = false;
        try {
            SQLiteDatabase db = catalogDb.getReadableDatabase();
            String likeBase = LibraryCatalogDb.stripGeneratedSuffixes(baseSource)
                .replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_");
            int otherOriginals = 0;
            try (Cursor c = db.rawQuery(
                "SELECT file_name, lower_path FROM library_books "
                    + "WHERE format='pdf' AND file_name LIKE ? ESCAPE '\\'",
                new String[] { likeBase + "%" })) {
                while (c.moveToNext()) {
                    String fileName = c.getString(0);
                    String lowerPath = c.getString(1);
                    if (fileName == null) continue;
                    if (LibraryCatalogDb.isGeneratedCorrectedFileName(fileName)) continue;
                    String refBase = LibraryCatalogDb.stripGeneratedSuffixes(fileName)
                        .toLowerCase(Locale.ROOT);
                    if (!refBase.equals(baseKey)) continue;
                    if (lowerPath != null
                        && LibraryCatalogDb.canonicalPathKey(lowerPath).equals(originalKey)) {
                        continue;
                    }
                    otherOriginals++;
                }
            }
            ambiguousBase = otherOriginals > 0;
        } catch (Throwable ignored) {
        }
        for (String dirPath : ambiguousBase
                ? new ArrayList<String>() : replacementOutputDirs(outputDir)) {
            File dir = new File(dirPath);
            File[] files = dir.isDirectory() ? dir.listFiles() : null;
            if (files == null) continue;
            for (File f : files) {
                if (f == null || !f.isFile()) continue;
                if (!LibraryCatalogDb.isGeneratedCorrectedFileName(f.getName())) continue;
                String fBase = LibraryCatalogDb.stripGeneratedSuffixes(f.getName())
                    .toLowerCase(Locale.ROOT);
                if (!fBase.equals(baseKey)) continue;
                String key = LibraryCatalogDb.canonicalPathKey(f.getAbsolutePath());
                if (key.equals(generatedKey) || key.equals(originalKey)) continue;
                found.put(key, f);
            }
        }
        // A fonte pode já ser uma corrigida (manual/refazer sobre ela):
        // ela mesma é anterior candidata à comparação.
        if (!originalKey.isEmpty()) {
            File src = new File(originalPath.trim());
            if (src.exists() && src.isFile()
                && LibraryCatalogDb.isGeneratedCorrectedFileName(src.getName())
                && !originalKey.equals(generatedKey)) {
                found.put(originalKey, src);
            }
        }
        return new ArrayList<>(found.values());
    }

    /**
     * Trava nunca-pior: avalia (leve, sem render) a nova versão e a
     * melhor anterior; se a nova estiver pior, descarta a nova,
     * mantém a anterior e relata em pt-BR em {@code res}
     * (keptPreviousBetter=true, created=false, outputPath=anterior).
     * Manual exatamente como marcado só é bloqueado por perda
     * catastrófica de texto (decisão documentada em AGENTS.md §4.7).
     * Devolve true se a nova pode seguir (registrar/substituir).
     */
    private boolean guardNeverWorse(
        JSObject res, File generated, String originalPath,
        String outputDir, boolean manualIntentional
    ) {
        res.put("keptPreviousBetter", false);
        if (generated == null || !generated.exists()) return true;
        List<File> previous = findPreviousCorrectedFiles(originalPath, generated, outputDir);
        if (previous.isEmpty()) return true;
        JSObject newStats;
        try {
            newStats = pdfGeoEngine.assessGeneratedPdfLight(generated.getAbsolutePath());
        } catch (Throwable assessErr) {
            if (assessErr instanceof OutOfMemoryError) System.gc();
            // Sem conseguir avaliar a nova com anterior existente, o
            // seguro é manter a anterior conhecida.
            return discardWorseGenerated(res, generated, previous.get(0), null, null,
                "não foi possível avaliar a versão nova com segurança");
        }
        File bestPrev = null;
        JSObject bestPrevStats = null;
        for (File prev : previous) {
            try {
                JSObject st = pdfGeoEngine.assessGeneratedPdfLight(prev.getAbsolutePath());
                if (bestPrevStats == null
                    || st.optInt("score", 0) > bestPrevStats.optInt("score", 0)
                    || (st.optInt("score", 0) == bestPrevStats.optInt("score", 0)
                        && st.optInt("textLayerPages", 0)
                            > bestPrevStats.optInt("textLayerPages", 0))) {
                    bestPrev = prev;
                    bestPrevStats = st;
                }
            } catch (Throwable ignored) {
                if (ignored instanceof OutOfMemoryError) System.gc();
            }
        }
        if (bestPrev == null || bestPrevStats == null) return true;
        boolean worse = PdfGeometryAndSpreadEngine.isWorseThanPrevious(
            newStats.optInt("score", 0),
            newStats.optInt("remainingLandscapePages", 0),
            newStats.optInt("pagesWithoutText", 0),
            newStats.optInt("slicePages", 0),
            newStats.optInt("textLayerPages", 0),
            bestPrevStats.optInt("score", 0),
            bestPrevStats.optInt("remainingLandscapePages", 0),
            bestPrevStats.optInt("pagesWithoutText", 0),
            bestPrevStats.optInt("slicePages", 0),
            bestPrevStats.optInt("textLayerPages", 0),
            manualIntentional);
        if (!worse) {
            if (!res.has("score")) res.put("score", newStats.optInt("score", 0));
            if (!res.has("defects")) res.put("defects", newStats.optInt("defects", 0));
            return true;
        }
        String reason = bestPrevStats.optInt("textLayerPages", 0) >= 4
                && newStats.optInt("textLayerPages", 0) * 2
                    < bestPrevStats.optInt("textLayerPages", 0)
            ? "a nova perdeu a camada de texto ("
                + newStats.optInt("textLayerPages", 0) + " pág. com texto contra "
                + bestPrevStats.optInt("textLayerPages", 0) + " da anterior)"
            : "pontuação " + newStats.optInt("score", 0)
                + " contra " + bestPrevStats.optInt("score", 0) + " da anterior";
        return discardWorseGenerated(res, generated, bestPrev, newStats, bestPrevStats, reason);
    }

    private boolean discardWorseGenerated(
        JSObject res, File generated, File keptPrevious,
        JSObject newStats, JSObject prevStats, String reason
    ) {
        String discardedPath = generated.getAbsolutePath();
        boolean deleted = false;
        try {
            deleted = !generated.exists() || generated.delete();
        } catch (Throwable ignored) {
            deleted = false;
        }
        res.put("keptPreviousBetter", true);
        res.put("created", false);
        res.put("discardedWorseOutputPath", discardedPath);
        res.put("keptPreviousPath", keptPrevious.getAbsolutePath());
        res.put("outputPath", keptPrevious.getAbsolutePath());
        res.put("fileName", keptPrevious.getName());
        res.put("replacedPreviousCount", 0);
        if (prevStats != null) {
            res.put("pages", prevStats.optInt("pages", 0));
            res.put("outputPages", prevStats.optInt("pages", 0));
            res.put("score", prevStats.optInt("score", 0));
            res.put("defects", prevStats.optInt("defects", 0));
            res.put("remainingLandscapePages",
                prevStats.optInt("remainingLandscapePages", 0));
            res.put("remainingSpreadSheets",
                prevStats.optInt("remainingLandscapePages", 0));
            res.put("textLayerPages", prevStats.optInt("textLayerPages", 0));
            res.put("pagesWithoutText", prevStats.optInt("pagesWithoutText", 0));
            res.put("complete", prevStats.optInt("defects", 1) == 0);
            res.put("manualEligible", prevStats.optInt("defects", 1) != 0);
        }
        res.put("message",
            "Versão nova descartada por estar pior que a anterior ("
            + reason + "); a versão anterior foi mantida: "
            + keptPrevious.getName() + ". Original intacto no tablet."
            + (deleted ? "" : " Atenção: o arquivo da versão descartada não pôde ser excluído da pasta de destino."));
        return false;
    }

    /**
     * Registra a nova versão e substitui as anteriores do mesmo livro.
     * {@code correctedFromPath} pode vir vazio (parcial: original segue
     * visível), mas a substituição usa {@code originalPath} mesmo assim.
     * Antes de excluir qualquer anterior, a trava nunca-pior compara
     * a nova com a melhor anterior: pior é descartada e a anterior
     * fica (devolve false; {@code res} já relata em pt-BR).
     */
    private boolean registerGeneratedAndReplacePrevious(
        JSObject res,
        File generated,
        String categoryPath,
        String correctedFromPath,
        String originalPath,
        String outputDir,
        boolean manualIntentional
    ) {
        if (!guardNeverWorse(res, generated, originalPath, outputDir, manualIntentional)) {
            return false;
        }
        JSObject reg = registerBookFileInCatalog(generated, categoryPath, correctedFromPath);
        res.put("registeredBook", reg);
        try {
            JSObject replacement = LibraryBookActions.replacePreviousCorrectedVersions(
                getContext(), catalogDb, pdfTextCacheDb,
                originalPath, generated.getAbsolutePath(),
                replacementOutputDirs(outputDir));
            mergeReplacementInto(res, replacement);
        } catch (Throwable replacementErr) {
            if (replacementErr instanceof OutOfMemoryError) System.gc();
            JSONArray failures = res.optJSONArray("previousDeletionFailures");
            if (failures == null) failures = new JSONArray();
            failures.put("Não foi possível verificar/excluir versões anteriores deste livro; a nova versão foi registrada e mantida.");
            res.put("previousDeletionFailures", failures);
            res.put("message", res.optString("message", "")
                + " Atenção: versões anteriores não puderam ser verificadas/excluídas (ver relatório).");
        }
        return true;
    }

    // =========================================================================
    // NAVEGADOR DE ARMAZENAMENTO (MEMÓRIA INTERNA + CARTÃO SD EXTERNO)
    // =========================================================================

    @PluginMethod
    public void getStorageRoots(PluginCall call) {
        runDb(call, () -> {
            Map<String, String> roots = new LinkedHashMap<>();

            File primary = Environment.getExternalStorageDirectory();
            if (primary != null && primary.exists() && primary.canRead()) {
                roots.put(primary.getAbsolutePath(), "Armazenamento Interno");
            }

            File[] extDirs = getContext().getExternalFilesDirs(null);
            if (extDirs != null) {
                for (File ext : extDirs) {
                    if (ext == null) continue;
                    String p = ext.getAbsolutePath();
                    int marker = p.indexOf("/Android/data/");
                    if (marker > 0) {
                        String rootPath = p.substring(0, marker);
                        if (!roots.containsKey(rootPath)) {
                            File rf = new File(rootPath);
                            if (rf.exists() && rf.isDirectory() && rf.canRead()) {
                                roots.put(rootPath, "Cartão SD (" + rf.getName() + ")");
                            }
                        }
                    }
                }
            }

            File storageDir = new File("/storage");
            File[] mounted = storageDir.listFiles();
            if (mounted != null) {
                for (File m : mounted) {
                    if (m == null || !m.isDirectory()) continue;
                    String name = m.getName();
                    if ("emulated".equals(name) || "self".equals(name)) continue;
                    String abs = m.getAbsolutePath();
                    if (!roots.containsKey(abs) && m.canRead()) {
                        roots.put(abs, "Cartão SD (" + name + ")");
                    }
                }
            }

            JSArray arr = new JSArray();
            for (Map.Entry<String, String> e : roots.entrySet()) {
                JSObject item = new JSObject();
                item.put("path", e.getKey());
                item.put("name", e.getValue());
                arr.put(item);
            }

            JSObject out = new JSObject();
            out.put("roots", arr);
            call.resolve(out);
        });
    }

    @PluginMethod
    public void listDirectory(PluginCall call) {
        final String rawPath = call.getString("path", "");
        final String filterMode = call.getString("filter", "all").toLowerCase(Locale.ROOT).trim();

        runDb(call, () -> {
            File dir = rawPath == null || rawPath.trim().isEmpty()
                ? Environment.getExternalStorageDirectory()
                : LibraryCatalogDb.resolveReadableFile(rawPath);

            if (dir == null || !dir.exists() || !dir.isDirectory()) {
                call.reject("Pasta não encontrada ou sem permissão de leitura: " + rawPath);
                return;
            }

            File[] children = dir.listFiles();
            List<File> subDirs = new ArrayList<>();
            List<File> matchedFiles = new ArrayList<>();

            if (children != null) {
                for (File f : children) {
                    if (f == null || f.isHidden() || f.getName().startsWith(".")) continue;
                    if (f.isDirectory()) {
                        subDirs.add(f);
                    } else if (f.isFile()) {
                        String low = f.getName().toLowerCase(Locale.ROOT);
                        if ("backup".equals(filterMode)) {
                            if (low.endsWith(".eblib") || low.endsWith(".db")) matchedFiles.add(f);
                        } else if ("books".equals(filterMode)) {
                            if (low.endsWith(".pdf") || low.endsWith(".epub")) matchedFiles.add(f);
                        } else if ("folders".equals(filterMode)) {
                            // Apenas pastas
                        } else {
                            if (low.endsWith(".pdf") || low.endsWith(".epub") || low.endsWith(".eblib") || low.endsWith(".db")) {
                                matchedFiles.add(f);
                            }
                        }
                    }
                }
            }

            Collections.sort(subDirs, (a, b) -> a.getName().compareToIgnoreCase(b.getName()));
            Collections.sort(matchedFiles, (a, b) -> a.getName().compareToIgnoreCase(b.getName()));

            JSArray dirsArr = new JSArray();
            for (File d : subDirs) {
                JSObject obj = new JSObject();
                obj.put("name", d.getName());
                obj.put("path", d.getAbsolutePath());
                dirsArr.put(obj);
            }

            JSArray filesArr = new JSArray();
            for (File f : matchedFiles) {
                String low = f.getName().toLowerCase(Locale.ROOT);
                String kind = low.endsWith(".pdf") ? "pdf"
                    : (low.endsWith(".epub") ? "epub" : "backup");
                JSObject obj = new JSObject();
                obj.put("name", f.getName());
                obj.put("path", f.getAbsolutePath());
                obj.put("sizeBytes", f.length());
                obj.put("kind", kind);
                filesArr.put(obj);
            }

            File parent = dir.getParentFile();
            String parentPath = (parent != null && parent.canRead()) ? parent.getAbsolutePath() : "";

            JSObject out = new JSObject();
            out.put("currentPath", dir.getAbsolutePath());
            out.put("parentPath", parentPath);
            out.put("directories", dirsArr);
            out.put("files", filesArr);
            call.resolve(out);
        });
    }

    // =========================================================================
    // BACKUP LOCAL NO CELULAR, VARREDURA DE PASTAS, DUPLICADOS E CATÁLOGO
    // =========================================================================

    @PluginMethod
    public void exportLocalBackup(PluginCall call) {
        final String dirPath = call.getString("dirPath", "");
        final String fileName = call.getString("fileName", "");
        runHeavy(call, () -> {
            try {
                call.resolve(catalogDb.exportLocalBackup(dirPath, fileName));
            } catch (Exception e) {
                call.reject(e.getMessage() != null ? e.getMessage() : "Falha ao salvar backup no celular.");
            }
        });
    }

    @PluginMethod
    public void restoreLocalBackup(PluginCall call) {
        final String backupPath = call.getString("path", "");
        if (backupPath == null || backupPath.trim().isEmpty()) {
            call.reject("Informe o caminho do backup salvo (.eblib ou .db).");
            return;
        }
        runHeavy(call, () -> {
            try {
                engine.closeActivePdf();
                call.resolve(catalogDb.restoreLocalBackup(backupPath));
            } catch (Exception e) {
                call.reject(e.getMessage() != null ? e.getMessage() : "Falha ao restaurar backup salvo.");
            }
        });
    }

    @PluginMethod
    public void scanFolder(PluginCall call) {
        final String folderPath = call.getString("path", "");
        final boolean recursive = Boolean.TRUE.equals(call.getBoolean("recursive", true));
        final String defaultCategory = call.getString("defaultCategory", "");
        final boolean deriveSubgroups = Boolean.TRUE.equals(call.getBoolean("deriveSubgroups", true));

        if (folderPath == null || folderPath.trim().isEmpty()) {
            call.reject("Informe o caminho da pasta para escanear.");
            return;
        }

        runHeavy(call, () -> {
            try {
                JSObject res = catalogDb.scanFolder(folderPath, recursive, defaultCategory, deriveSubgroups);
                call.resolve(res);
            } catch (Exception e) {
                call.reject(e.getMessage() != null ? e.getMessage() : "Falha ao escanear pasta.");
            }
        });
    }

    @PluginMethod
    public void addSingleBook(PluginCall call) {
        final String rawPath = call.getString("path", "");
        final String categoryPath = call.getString("categoryPath", "");

        if (rawPath == null || rawPath.trim().isEmpty()) {
            call.reject("Informe o caminho do arquivo.");
            return;
        }

        runDb(call, () -> {
            catalogDb.ensureDefaultLibraryFolder();
            File f = LibraryCatalogDb.resolveReadableFile(rawPath);
            if (f == null || !f.exists() || !f.isFile()) {
                call.reject("Arquivo não encontrado: " + rawPath);
                return;
            }
            if (!catalogDb.isFileCoveredByRegisteredFolders(f)) {
                call.reject("Este livro não está em uma pasta autorizada da Biblioteca. Adicione a pasta dele em Configurações → Fontes ou mova o arquivo para EstudoBiblico/Modulos/Biblioteca.");
                return;
            }
            catalogDb.unexcludePath(f);
            call.resolve(registerBookFileInCatalog(f, categoryPath));
        });
    }

    @PluginMethod
    public void getSummary(PluginCall call) {
        runDb(call, () -> call.resolve(catalogDb.getSummaryAndGroups()));
    }

    @PluginMethod
    public void getFacets(PluginCall call) {
        final String kind = call.getString("kind", "");
        final String query = call.getString("query", "");
        runDb(call, () -> call.resolve(catalogDb.getFacets(kind, query)));
    }

    @PluginMethod
    public void queryBooks(PluginCall call) {
        final String tab = call.getString("tab", "all");
        final String categoryPath = call.getString("categoryPath", "");
        final boolean includeSubgroups = Boolean.TRUE.equals(call.getBoolean("includeSubgroups", true));
        final String formatFilter = call.getString("format", "all");
        final String query = call.getString("query", "");
        final String sortBy = call.getString("sortBy", "shelf");
        final String authorFilter = call.getString("author", "");
        final String bookGenreFilter = call.getString("bookGenre", "");
        final String subjectFilter = call.getString("subject", "");
        final String publisherFilter = call.getString("publisher", "");
        final int yearFilter = call.getInt("year", 0);
        final String titleFilter = call.getString("titleFilter", "");
        final String folderFilter = call.getString("folderPath", "");
        final int ratingFilter = call.getInt("rating", 0);
        final String metaStatus = call.getString("metaStatus", "all");
        final int limit = call.getInt("limit", 60);
        final int offset = call.getInt("offset", 0);

        runDb(call, () -> call.resolve(
            catalogDb.queryBooks(
                tab, categoryPath, includeSubgroups, formatFilter, query, sortBy,
                authorFilter, bookGenreFilter, subjectFilter, publisherFilter,
                yearFilter, titleFilter, folderFilter, ratingFilter,
                metaStatus, limit, offset
            )
        ));
    }

    @PluginMethod
    public void findDuplicateBooks(PluginCall call) {
        runHeavy(call, () -> call.resolve(catalogDb.findDuplicateBooks()));
    }

    @PluginMethod
    public void setBookHidden(PluginCall call) {
        final JSObject data = call.getData();
        final long id = data.optLong("id", 0L);
        if (id <= 0) {
            call.reject("ID de livro inválido.");
            return;
        }
        final boolean hidden = Boolean.TRUE.equals(call.getBoolean("hidden", true));
        runDb(call, () -> call.resolve(catalogDb.setBookHidden(id, hidden)));
    }

    @PluginMethod
    public void listHiddenBooks(PluginCall call) {
        runDb(call, () -> call.resolve(catalogDb.listHiddenBooks()));
    }

    @PluginMethod
    public void updateBookMeta(PluginCall call) {
        final JSObject data = call.getData();
        final long id = data.optLong("id", 0L);
        if (id <= 0) {
            call.reject("ID de livro inválido.");
            return;
        }
        final String title = data.has("title") && !data.isNull("title") ? data.getString("title") : null;
        final String author = data.has("author") && !data.isNull("author") ? data.getString("author") : null;
        final String bookGenre = data.has("bookGenre") && !data.isNull("bookGenre") ? data.getString("bookGenre") : null;
        final String subject = data.has("subject") && !data.isNull("subject") ? data.getString("subject") : null;
        final String publisher = data.has("publisher") && !data.isNull("publisher") ? data.getString("publisher") : null;
        final Integer pubYear = data.has("pubYear") && !data.isNull("pubYear") ? data.optInt("pubYear", 0) : null;
        final String categoryPath = data.has("categoryPath") && !data.isNull("categoryPath") ? data.getString("categoryPath") : null;
        final Boolean isFavorite = data.has("isFavorite") && !data.isNull("isFavorite") ? data.getBool("isFavorite") : null;
        final Boolean isPinned = data.has("isPinned") && !data.isNull("isPinned") ? data.getBool("isPinned") : null;
        final String metaSource = data.has("metaSource") && !data.isNull("metaSource") ? data.getString("metaSource") : null;
        final String metaAiNote = data.has("metaAiNote") && !data.isNull("metaAiNote") ? data.getString("metaAiNote") : null;

        runDb(call, () -> call.resolve(
            catalogDb.updateBookMeta(
                id, title, author, bookGenre, subject, publisher, pubYear,
                categoryPath, isFavorite, isPinned, metaSource, metaAiNote
            )
        ));
    }

    @PluginMethod
    public void resetBooksMetaToPending(PluginCall call) {
        final String categoryPath = call.getString("categoryPath", "");
        final boolean includeSubgroups = call.getBoolean("includeSubgroups", true);
        final boolean includeHuman = call.getBoolean("includeHuman", false);

        runDb(call, () -> call.resolve(
            catalogDb.resetBooksMetaToPending(categoryPath, includeSubgroups, includeHuman)
        ));
    }

    @PluginMethod
    public void updateReadingProgress(PluginCall call) {
        final JSObject data = call.getData();
        final long id = data.optLong("id", 0L);
        if (id <= 0) {
            call.reject("ID de livro inválido.");
            return;
        }
        final int currentPage = call.getInt("currentPage", -1);
        final int totalPages = call.getInt("totalPages", 0);
        final int currentChapter = call.getInt("currentChapter", -1);
        final double progressPct = call.getDouble("progressPct", 0.0);

        runDb(call, () -> call.resolve(
            catalogDb.updateReadingProgress(id, currentPage, totalPages, currentChapter, progressPct)
        ));
    }

    @PluginMethod
    public void removeBook(PluginCall call) {
        final long id = call.getData().optLong("id", 0L);
        if (id <= 0) {
            call.reject("ID de livro inválido.");
            return;
        }
        runDb(call, () -> call.resolve(catalogDb.removeBookFromCatalog(id)));
    }

    @PluginMethod
    public void removeBooks(PluginCall call) {
        final JSArray arr = call.getArray("ids");
        final List<Long> ids = new ArrayList<>();
        if (arr != null) {
            for (int i = 0; i < arr.length(); i++) {
                long v = arr.optLong(i, 0L);
                if (v > 0) ids.add(v);
            }
        }
        if (ids.isEmpty()) {
            call.reject("Nenhum livro selecionado para remover.");
            return;
        }
        runDb(call, () -> call.resolve(catalogDb.removeBooksFromCatalog(ids)));
    }

    @PluginMethod
    public void restoreExcludedBooks(PluginCall call) {
        runHeavy(call, () -> call.resolve(catalogDb.restoreExcludedPaths()));
    }

    @PluginMethod
    public void createGroup(PluginCall call) {
        final String path = call.getString("path", "");
        runDb(call, () -> call.resolve(catalogDb.createGroup(path)));
    }

    @PluginMethod
    public void renameGroup(PluginCall call) {
        final String oldPath = call.getString("oldPath", "");
        final String newPath = call.getString("newPath", "");
        runDb(call, () -> call.resolve(catalogDb.renameGroup(oldPath, newPath)));
    }

    @PluginMethod
    public void deleteGroup(PluginCall call) {
        final String path = call.getString("path", "");
        runDb(call, () -> call.resolve(catalogDb.deleteGroup(path)));
    }

    @PluginMethod
    public void removeFolder(PluginCall call) {
        final String path = call.getString("path", "");
        runDb(call, () -> {
            try {
                call.resolve(catalogDb.removeFolderAndSync(path));
            } catch (Exception e) {
                call.reject(e.getMessage() != null ? e.getMessage() : "Não foi possível remover a pasta.");
            }
        });
    }

    @PluginMethod
    public void getPersonalCategories(PluginCall call) {
        final JSArray arr = call.getArray("paths");
        final List<String> paths = new ArrayList<>();
        if (arr != null) {
            for (int i = 0; i < arr.length(); i++) {
                String p = arr.optString(i, "");
                if (p != null && !p.trim().isEmpty()) paths.add(p.trim());
            }
        }
        runDb(call, () -> call.resolve(catalogDb.getPersonalCategoriesAndMatches(paths)));
    }

    @PluginMethod
    public void assignPersonalCategory(PluginCall call) {
        final JSArray arr = call.getArray("paths");
        final String categoryPath = call.getString("categoryPath", "");
        final List<String> paths = new ArrayList<>();
        if (arr != null) {
            for (int i = 0; i < arr.length(); i++) {
                String p = arr.optString(i, "");
                if (p != null && !p.trim().isEmpty()) paths.add(p.trim());
            }
        }
        runDb(call, () -> call.resolve(catalogDb.assignPersonalCategoryForPaths(paths, categoryPath)));
    }

    @PluginMethod
    public void transferPathMetadata(PluginCall call) {
        final JSArray arr = call.getArray("transfers");
        final boolean isCopy = Boolean.TRUE.equals(call.getBoolean("isCopy", false));
        final List<String> fromPaths = new ArrayList<>();
        final List<String> toPaths = new ArrayList<>();
        if (arr != null) {
            for (int i = 0; i < arr.length(); i++) {
                JSONObject obj = arr.optJSONObject(i);
                if (obj == null) continue;
                String fp = obj.optString("fromPath", "");
                String tp = obj.optString("toPath", "");
                if (!fp.isEmpty() && !tp.isEmpty()) {
                    fromPaths.add(fp);
                    toPaths.add(tp);
                }
            }
        }
        runDb(call, () -> call.resolve(catalogDb.transferPathMetadata(fromPaths, toPaths, isCopy)));
    }

    @PluginMethod
    public void syncCatalogChanges(PluginCall call) {
        runHeavy(call, () -> call.resolve(catalogDb.syncAllRegisteredFoldersAndBooks()));
    }

    @PluginMethod
    public void clearCatalog(PluginCall call) {
        runHeavy(call, () -> {
            engine.closeActivePdf();
            engine.clearDiskCaches();
            LibraryCoverTools.clearHqCoverCache(getContext());
            SQLiteDatabase db = catalogDb.getWritableDatabase();
            db.beginTransaction();
            try {
                LibraryStudyStore.clearAllStudyData(db);
                db.delete("library_books", null, null);
                db.delete("library_groups", null, null);
                db.delete("library_folders", null, null);
                db.delete("library_meta", null, null);
                db.setTransactionSuccessful();
            } finally {
                db.endTransaction();
            }
            JSObject out = new JSObject();
            out.put("ok", true);
            call.resolve(out);
        });
    }

    @PluginMethod
    public void clearLibraryImageCache(PluginCall call) {
        runHeavy(call, () -> {
            engine.clearDiskCaches();
            LibraryCoverTools.clearHqCoverCache(getContext());
            JSObject out = new JSObject();
            out.put("ok", true);
            call.resolve(out);
        });
    }

    // =========================================================================
    // CAPAS EM ALTA DEFINIÇÃO + ANÁLISE OFF-LINE + EXTRAÇÃO PDF + GOOGLE IMAGENS
    // =========================================================================

    @PluginMethod
    public void getCover(PluginCall call) {
        final String path = call.getString("path", "");
        final String format = call.getString("format", "");
        final String coverPath = call.getString("coverPath", "");
        final int maxWidth = call.getInt("maxWidth", 420);
        final boolean preferFile = Boolean.TRUE.equals(call.getBoolean("preferFile", false));

        runCover(call, () -> call.resolve(
            LibraryCoverTools.renderHighQualityCover(
                getContext(), engine, path, format, coverPath, maxWidth, preferFile
            )
        ));
    }

    @PluginMethod
    public void analyzeBookCover(PluginCall call) {
        final String path = call.getString("path", "");
        final String format = call.getString("format", "");
        final String coverPath = call.getString("coverPath", "");

        runCover(call, () -> call.resolve(
            LibraryCoverTools.analyzeBookCover(engine, path, format, coverPath)
        ));
    }

    @PluginMethod
    public void extractPdfCover(PluginCall call) {
        final JSObject data = call.getData();
        final long bookId = data.optLong("id", 0L);
        final String path = call.getString("path", "");
        final int maxWidth = call.getInt("maxWidth", 560);

        if (path == null || path.trim().isEmpty()) {
            call.reject("Informe o caminho do PDF para extrair a capa.");
            return;
        }

        runCover(call, () -> {
            try {
                JSObject res = LibraryCoverTools.extractPdfCoverToPersistentFile(
                    getContext(), bookId, path, maxWidth
                );
                if (res.optBoolean("ok", false) && bookId > 0) {
                    String savedPath = res.optString("coverPath", "");
                    if (!savedPath.isEmpty()) {
                        saveBookCoverPathInDb(bookId, savedPath);
                    }
                }
                call.resolve(res);
            } catch (Exception e) {
                call.reject(e.getMessage() != null ? e.getMessage() : "Falha ao extrair capa do PDF.");
            }
        });
    }

    @PluginMethod
    public void downloadBookCover(PluginCall call) {
        final JSObject data = call.getData();
        final long bookId = data.optLong("id", 0L);
        final String title = call.getString("title", "");
        final String author = call.getString("author", "");
        final String publisher = call.getString("publisher", "");
        final int maxWidth = call.getInt("maxWidth", 560);

        if (title == null || title.trim().isEmpty()) {
            call.reject("Informe o título do livro para buscar capa na Internet.");
            return;
        }

        runHeavy(call, () -> {
            try {
                JSObject res = LibraryCoverTools.downloadCoverFromInternet(
                    getContext(), bookId, title, author, publisher, maxWidth
                );
                if (res.optBoolean("ok", false) && bookId > 0) {
                    String savedPath = res.optString("coverPath", "");
                    if (!savedPath.isEmpty()) {
                        saveBookCoverPathInDb(bookId, savedPath);
                    }
                }
                call.resolve(res);
            } catch (Exception e) {
                call.reject(e.getMessage() != null ? e.getMessage() : "Falha ao baixar capa da Internet.");
            }
        });
    }

    @PluginMethod
    public void clearBookCover(PluginCall call) {
        final JSObject data = call.getData();
        final long bookId = data.optLong("id", 0L);
        final String coverPath = call.getString("coverPath", "");

        runDb(call, () -> {
            LibraryCoverTools.deletePersistentCoverIfOwned(getContext(), coverPath);
            if (bookId > 0) {
                saveBookCoverPathInDb(bookId, "");
            }
            JSObject out = new JSObject();
            out.put("ok", true);
            out.put("id", bookId);
            call.resolve(out);
        });
    }

    @PluginMethod
    public void pickCoverFromGoogleImages(PluginCall call) {
        final JSObject data = call.getData();
        final long bookId = data.optLong("id", 0L);
        final String title = call.getString("title", "");
        final String author = call.getString("author", "");
        final int maxWidth = call.getInt("maxWidth", 560);

        if (title == null || title.trim().isEmpty()) {
            call.reject("Informe o título do livro para pesquisar no Google Imagens.");
            return;
        }

        initExecutors();
        GoogleImagesCoverPickerDialog.show(
            getActivity(),
            heavyExecutor,
            bookId,
            title.trim(),
            author != null ? author.trim() : "",
            maxWidth,
            new GoogleImagesCoverPickerDialog.Callback() {
                @Override
                public void onCoverSaved(String coverPath) {
                    runDb(call, () -> {
                        if (bookId > 0 && coverPath != null && !coverPath.isEmpty()) {
                            saveBookCoverPathInDb(bookId, coverPath);
                        }
                        JSObject out = new JSObject();
                        out.put("ok", true);
                        out.put("cancelled", false);
                        out.put("id", bookId);
                        out.put("coverPath", coverPath != null ? coverPath : "");
                        call.resolve(out);
                    });
                }

                @Override
                public void onCancelled() {
                    JSObject out = new JSObject();
                    out.put("ok", false);
                    out.put("cancelled", true);
                    call.resolve(out);
                }

                @Override
                public void onError(String message) {
                    call.reject(message != null ? message : "Erro ao abrir Google Imagens.");
                }
            }
        );
    }

// === FIM DA PARTE 1 DE 2 — COLE A PARTE 2 DE 2 IMEDIATAMENTE ABAIXO ===
// =========================================================================
    // INSPEÇÃO PROGRESSIVA PARA IA (1..7), PDF E EPUB (SOMENTE LEITURA)
    // =========================================================================

    @PluginMethod
    public void inspectBookForAi(PluginCall call) {
        final String path = call.getString("path", "");
        final String format = call.getString("format", "");
        final int startPage = call.getInt("startPage", 1);
        final int fallbackMax = call.getInt("maxPages", 2);
        final int endPage = call.getInt("endPage", fallbackMax);

        if (path == null || path.trim().isEmpty()) {
            call.reject("Informe o caminho do livro para inspeção.");
            return;
        }
        runHeavy(call, () -> {
            try {
                call.resolve(engine.inspectBookForAi(path, format, startPage, endPage));
            } catch (Exception e) {
                call.reject(e.getMessage() != null ? e.getMessage() : "Falha ao inspecionar documento.");
            }
        });
    }

    @PluginMethod
    public void openPdf(PluginCall call) {
        final String path = call.getString("path", "");
        final long gen = latestPdfGeneration.incrementAndGet();
        runPdfPriority(0, gen, call, () -> {
            try {
                call.resolve(engine.openPdf(path));
            } catch (Exception e) {
                call.reject(e.getMessage() != null ? e.getMessage() : "Não foi possível abrir o PDF.");
            }
        });
    }

    @PluginMethod
    public void renderPdfPage(PluginCall call) {
        final String path = call.getString("path", "");
        final int pageIndex = call.getInt("pageIndex", 0);
        final int maxWidth = call.getInt("maxWidth", 1200);
        final int quality = call.getInt("quality", 85);
        final boolean preferFile = Boolean.TRUE.equals(call.getBoolean("preferFile", false));
        final int priority = call.getInt("priority", 1);
        final long generation = call.getData().optLong("generation", 0L);

        runPdfPriority(priority, generation, call, () -> {
            try {
                call.resolve(engine.renderPdfPage(path, pageIndex, maxWidth, quality, preferFile));
            } catch (Exception e) {
                call.reject(e.getMessage() != null ? e.getMessage() : "Falha ao renderizar página do PDF.");
            }
        });
    }

    @PluginMethod
    public void closePdf(PluginCall call) {
        final long gen = latestPdfGeneration.incrementAndGet();
        runPdfPriority(0, gen, call, () -> {
            engine.closeActivePdf();
            JSObject out = new JSObject();
            out.put("ok", true);
            call.resolve(out);
        });
    }

    @PluginMethod
    public void openEpub(PluginCall call) {
        final String path = call.getString("path", "");
        runDb(call, () -> {
            try {
                call.resolve(engine.openEpub(path));
            } catch (Exception e) {
                call.reject(e.getMessage() != null ? e.getMessage() : "Não foi possível abrir o EPUB.");
            }
        });
    }

    @PluginMethod
    public void getEpubChapter(PluginCall call) {
        final String path = call.getString("path", "");
        final int chapterIndex = call.getInt("chapterIndex", 0);

        runDb(call, () -> {
            try {
                call.resolve(engine.getEpubChapter(path, chapterIndex));
            } catch (Exception e) {
                call.reject(e.getMessage() != null ? e.getMessage() : "Falha ao carregar capítulo do EPUB.");
            }
        });
    }

    @PluginMethod
    public void searchEpub(PluginCall call) {
        final String path = call.getString("path", "");
        final String query = call.getString("query", "");
        final int maxResults = call.getInt("maxResults", 40);

        runHeavy(call, () -> {
            try {
                call.resolve(engine.searchInEpub(path, query, maxResults));
            } catch (Exception e) {
                call.reject(e.getMessage() != null ? e.getMessage() : "Falha ao pesquisar no EPUB.");
            }
        });
    }

    // =========================================================================
    // FASE 1: OCR LOCAL OFF-LINE (ML KIT) + PDFBOX + SUMÁRIO + DIVISÃO TEMPORÁRIA
    // =========================================================================

    @PluginMethod
    public void extractPdfOutline(PluginCall call) {
        final String path = call.getString("path", "");
        if (path == null || path.trim().isEmpty()) {
            call.reject("Informe o caminho do PDF para extrair o sumário nativo.");
            return;
        }
        runHeavy(call, () -> {
            try {
                call.resolve(pdfOcrEngine.extractPdfOutline(path));
            } catch (Exception e) {
                call.reject(e.getMessage() != null ? e.getMessage() : "Falha ao ler sumário nativo do PDF.");
            }
        });
    }

    @PluginMethod
    public void extractPdfTextPages(PluginCall call) {
        final String path = call.getString("path", "");
        final int startPage = call.getInt("startPage", 1);
        final int endPage = call.getInt("endPage", 20);
        final boolean useOcrFallback = Boolean.TRUE.equals(call.getBoolean("useOcrFallback", true));
        final int ocrMaxWidth = call.getInt("ocrMaxWidth", 1280);

        if (path == null || path.trim().isEmpty()) {
            call.reject("Informe o caminho do PDF para extrair texto/OCR.");
            return;
        }
        runHeavy(call, () -> {
            try {
                call.resolve(pdfOcrEngine.extractPdfTextPages(path, startPage, endPage, useOcrFallback, ocrMaxWidth));
            } catch (Exception e) {
                call.reject(e.getMessage() != null ? e.getMessage() : "Falha ao extrair texto/OCR do PDF.");
            }
        });
    }

    @PluginMethod
    public void analyzePdfForChunking(PluginCall call) {
        final String path = call.getString("path", "");
        final int targetChunkTokens = call.getInt("targetChunkTokens", 45000);
        final int maxPartBytes = call.getInt("maxPartBytes", 15_000_000);

        if (path == null || path.trim().isEmpty()) {
            call.reject("Informe o caminho do PDF para análise de divisão.");
            return;
        }
        runHeavy(call, () -> {
            try {
                call.resolve(pdfOcrEngine.analyzePdfForChunking(path, targetChunkTokens, maxPartBytes));
            } catch (Exception e) {
                call.reject(e.getMessage() != null ? e.getMessage() : "Falha ao analisar tamanho e divisão do PDF.");
            }
        });
    }

    @PluginMethod
    public void splitPdfToTempParts(PluginCall call) {
        final String path = call.getString("path", "");
        final int pagesPerPart = call.getInt("pagesPerPart", 40);
        final int maxPartBytes = call.getInt("maxPartBytes", 15_000_000);
        final int startPage = call.getInt("startPage", 1);
        final int endPage = call.getInt("endPage", 0);

        if (path == null || path.trim().isEmpty()) {
            call.reject("Informe o caminho do PDF para divisão temporária.");
            return;
        }
        runHeavy(call, () -> {
            try {
                call.resolve(pdfOcrEngine.splitPdfToTempParts(path, pagesPerPart, maxPartBytes, startPage, endPage));
            } catch (Exception e) {
                call.reject(e.getMessage() != null ? e.getMessage() : "Falha ao dividir PDF em partes temporárias.");
            }
        });
    }

    @PluginMethod
    public void cleanupTempPdfChunks(PluginCall call) {
        final String sessionId = call.getString("sessionId", "");
        runHeavy(call, () -> call.resolve(pdfOcrEngine.cleanupTempPdfChunks(sessionId)));
    }

    // =========================================================================
    // FASE 6: TEXTO SELECIONÁVEL EM 2 COLUNAS, AUDITORIA OFF-LINE E ORIENTAÇÃO/DUPLAS
    // =========================================================================

    @PluginMethod
    public void getPdfPageTextLayout(PluginCall call) {
        final String path = call.getString("path", "");
        final int pageNumber = call.getInt("pageNumber", 1);
        final boolean useOcrFallback = Boolean.TRUE.equals(call.getBoolean("useOcrFallback", true));
        final int ocrMaxWidth = call.getInt("ocrMaxWidth", 1360);
        final boolean forceRefresh = Boolean.TRUE.equals(call.getBoolean("forceRefresh", false));

        if (path == null || path.trim().isEmpty()) {
            call.reject("Informe o caminho do PDF.");
            return;
        }
        runHeavy(call, () -> {
            try {
                call.resolve(pdfGeoEngine.getPageTextLayout(path, pageNumber, useOcrFallback, ocrMaxWidth, forceRefresh));
            } catch (Exception e) {
                call.reject(userFacingReject(e, "Não foi possível ler o texto desta página do PDF; o arquivo original não foi alterado."));
            }
        });
    }

    @PluginMethod
    public void indexPdfPagesRange(PluginCall call) {
        final String path = call.getString("path", "");
        final int startPage = call.getInt("startPage", 1);
        final int endPage = call.getInt("endPage", 10);
        final boolean useOcrFallback = Boolean.TRUE.equals(call.getBoolean("useOcrFallback", true));
        final int ocrMaxWidth = call.getInt("ocrMaxWidth", 1360);

        if (path == null || path.trim().isEmpty()) {
            call.reject("Informe o caminho do PDF para indexação off-line.");
            return;
        }
        runHeavy(call, () -> {
            try {
                call.resolve(pdfGeoEngine.indexPdfPagesRange(path, startPage, endPage, useOcrFallback, ocrMaxWidth));
            } catch (Exception e) {
                call.reject(userFacingReject(e, "Não foi possível indexar as páginas deste PDF; o arquivo original não foi alterado."));
            }
        });
    }

    @PluginMethod
    public void searchPdfText(PluginCall call) {
        final String path = call.getString("path", "");
        final String query = call.getString("query", "");
        final int maxResults = call.getInt("maxResults", 60);

        if (path == null || path.trim().isEmpty()) {
            call.reject("Informe o caminho do PDF para pesquisa.");
            return;
        }
        runDb(call, () -> {
            File f = LibraryCatalogDb.resolveReadableFile(path);
            if (f == null || !f.exists() || !f.isFile()) {
                call.reject("Arquivo PDF não encontrado: " + path);
                return;
            }
            JSObject res = pdfTextCacheDb.searchBookPages(f.getAbsolutePath(), f.lastModified(), query, maxResults);
            JSObject audit = pdfTextCacheDb.getAuditStatus(f.getAbsolutePath(), f.lastModified());
            if (audit != null) {
                res.put("pageCount", audit.optInt("pageCount", 0));
                res.put("ocrStatus", audit.optString("ocrStatus", "unknown"));
            }
            call.resolve(res);
        });
    }

    @PluginMethod
    public void getPdfTextCacheStats(PluginCall call) {
        final String path = call.getString("path", "");
        if (path == null || path.trim().isEmpty()) {
            call.reject("Informe o caminho do PDF.");
            return;
        }
        runDb(call, () -> {
            File f = LibraryCatalogDb.resolveReadableFile(path);
            if (f == null || !f.exists() || !f.isFile()) {
                call.reject("Arquivo PDF não encontrado: " + path);
                return;
            }
            JSObject out = pdfTextCacheDb.getBookCacheStats(f.getAbsolutePath(), f.lastModified());
            out.put("ok", true);
            out.put("path", f.getAbsolutePath());
            JSObject audit = pdfTextCacheDb.getAuditStatus(f.getAbsolutePath(), f.lastModified());
            if (audit != null) {
                out.put("audit", audit);
            }
            call.resolve(out);
        });
    }

    @PluginMethod
    public void getPdfGlobalCacheSummary(PluginCall call) {
        runDb(call, () -> call.resolve(pdfTextCacheDb.getGlobalCacheSummary()));
    }

    @PluginMethod
    public void clearPdfTextCache(PluginCall call) {
        final String path = call.getString("path", "");
        runHeavy(call, () -> call.resolve(pdfTextCacheDb.clearCache(path)));
    }

    @PluginMethod
    public void auditPdfOffline(PluginCall call) {
        final String path = call.getString("path", "");
        final boolean forceRefresh = Boolean.TRUE.equals(call.getBoolean("forceRefresh", false));
        if (path == null || path.trim().isEmpty()) {
            call.reject("Informe o caminho do PDF para auditoria off-line.");
            return;
        }
        runPdfHeavy(call, () -> {
            try {
                call.resolve(pdfGeoEngine.auditPdfOffline(path, forceRefresh));
            } catch (Throwable e) {
                if (e instanceof OutOfMemoryError) System.gc();
                call.reject(userFacingReject(e, "Não foi possível auditar o layout deste PDF; ele volta para A Verificar."));
            }
        });
    }

    @PluginMethod
    public void markPdfAuditStatus(PluginCall call) {
        final String path = call.getString("path", "");
        final String ocrStatus = call.getString("ocrStatus", "");
        final String note = call.getString("note", "");
        final boolean clearSpread = Boolean.TRUE.equals(call.getBoolean("clearSpread", false));
        final boolean clearRotation = Boolean.TRUE.equals(call.getBoolean("clearRotation", false));

        if (path == null || path.trim().isEmpty()) {
            call.reject("Informe o caminho do PDF para atualizar o status de auditoria.");
            return;
        }
        runDb(call, () -> {
            try {
                call.resolve(pdfGeoEngine.markPdfAuditStatus(path, ocrStatus, note, clearSpread, clearRotation));
            } catch (Exception e) {
                call.reject(userFacingReject(e, "Não foi possível atualizar o status de auditoria deste PDF."));
            }
        });
    }

    @PluginMethod
    public void listPdfAuditStatuses(PluginCall call) {
        final String statusFilter = call.getString("status", "all");
        runDb(call, () -> call.resolve(pdfTextCacheDb.listAuditStatuses(statusFilter)));
    }

    @PluginMethod
    public void getPdfFailedPages(PluginCall call) {
        final String path = call.getString("path", "");
        if (path == null || path.trim().isEmpty()) {
            call.reject("Informe o caminho do PDF.");
            return;
        }
        runDb(call, () -> {
            File f = LibraryCatalogDb.resolveReadableFile(path);
            if (f == null || !f.exists() || !f.isFile()) {
                call.reject("Arquivo PDF não encontrado: " + path);
                return;
            }
            List<Integer> failed = pdfTextCacheDb.getFailedPageNumbers(f.getAbsolutePath(), f.lastModified());
            JSArray arr = new JSArray();
            for (Integer p : failed) {
                arr.put(p);
            }
            JSObject out = pdfTextCacheDb.getBookCacheStats(f.getAbsolutePath(), f.lastModified());
            out.put("ok", true);
            out.put("path", f.getAbsolutePath());
            out.put("failedPageNumbers", arr);
            call.resolve(out);
        });
    }

    @PluginMethod
    public void saveAiOcrPageText(PluginCall call) {
        final String path = call.getString("path", "");
        final int pageNumber = call.getInt("pageNumber", 1);
        final String text = call.getString("text", "");
        final String boxesJson = call.getString("boxesJson", "[]");

        if (path == null || path.trim().isEmpty()) {
            call.reject("Informe o caminho do PDF.");
            return;
        }
        runDb(call, () -> {
            File f = LibraryCatalogDb.resolveReadableFile(path);
            if (f == null || !f.exists() || !f.isFile()) {
                call.reject("Arquivo PDF não encontrado: " + path);
                return;
            }
            String abs = f.getAbsolutePath();
            long mtime = f.lastModified();
            String safeBoxes = (boxesJson == null || boxesJson.trim().isEmpty()) ? "[]" : boxesJson.trim();
            pdfTextCacheDb.putCachedPage(abs, mtime, Math.max(1, pageNumber), "ai", text, safeBoxes);

            JSObject stats = pdfTextCacheDb.getBookCacheStats(abs, mtime);
            JSObject prevAudit = pdfTextCacheDb.getAuditStatus(abs, mtime);
            if (prevAudit != null) {
                int totPages = Math.max(1, prevAudit.optInt("pageCount", 1));
                int totDig = stats.optInt("digitalPages", 0);
                int totOcr = stats.optInt("ocrPages", 0);
                int totFail = stats.optInt("failedPages", 0);
                boolean hasSpread = prevAudit.optBoolean("hasSpreadPages", false);
                int spreadCnt = prevAudit.optInt("spreadPagesCount", 0);
                boolean needsRot = prevAudit.optBoolean("needsRotation", false);
                int rotCnt = prevAudit.optInt("rotatedPagesCount", 0);
                boolean rotChecked = prevAudit.optBoolean("rotationChecked", false);
                String nextStatus = totFail > 0 ? "needs_local" : "ocr_cached";
                String note = totFail > 0
                    ? ("Texto salvo; ainda restam " + totFail + " página(s) com falha para a correção local.")
                    : ("Texto/OCR pronto (" + (totDig + totOcr) + "/" + totPages + " págs.).");
                pdfTextCacheDb.saveAuditStatus(
                    abs, f.length(), mtime, totPages,
                    nextStatus, totDig, totOcr, totFail, stats.optInt("totalCachedPages", 0),
                    hasSpread, spreadCnt, needsRot, rotCnt, rotChecked, note
                );
            }

            JSObject out = new JSObject();
            out.put("ok", true);
            out.put("pageNumber", Math.max(1, pageNumber));
            out.put("stats", stats);
            call.resolve(out);
        });
    }

    @PluginMethod
    public void fixPdfOrientationAndSpreads(PluginCall call) {
        // Nova diretriz estreita: somente folha dupla confirmada. Página
        // simples com texto vertical nunca é virada/cortada por este caminho.
        boolean splitDoublePages = Boolean.TRUE.equals(call.getBoolean("splitDoublePages", true));
        if (!splitDoublePages) {
            call.reject("Página simples com texto na vertical não é virada automaticamente. A etapa de texto na vertical trata somente folha dupla girada: girar primeiro e separar depois.");
            return;
        }
        splitDoublePagesToNewPdf(call);
    }

    @PluginMethod
    public void splitDoublePagesToNewPdf(PluginCall call) {
        final String path = call.getString("path", "");
        final boolean rightToLeft = Boolean.TRUE.equals(call.getBoolean("rightToLeft", false));
        final String outputDir = call.getString("outputDir", "");
        final String categoryPath = call.getString("categoryPath", "");
        if (path == null || path.trim().isEmpty()) {
            call.reject("Informe o caminho do PDF com páginas duplas.");
            return;
        }
        runPdfHeavy(call, () -> {
            File generated = null;
            boolean registered = false;
            try {
                // "Separar duplas" NÃO é mais separador direto: entra no
                // mesmo ciclo analisa→refaz da correção local (até 3
                // tentativas, separação forçada) e completa a etapa 3
                // (OCR local) quando falta texto. O caminho direto gerou
                // a Resenha sem camada de texto e apagou a versão boa.
                JSObject res = pdfGeoEngine.correctPdfLocally(
                    path, rightToLeft, outputDir, localProgressListener(), true);
                if (res != null && res.optBoolean("created", false)) {
                    generated = new File(res.optString("outputPath", ""));
                    boolean manualEligible = res.optBoolean("manualEligible", false);
                    registered = registerGeneratedAndReplacePrevious(
                        res, generated, categoryPath,
                        manualEligible ? "" : path, path, outputDir, false);
                    res.put("originalHidden",
                        registered && !manualEligible);
                }
                ensureAttemptContract(res,
                    "Tentativa 1: separação no ciclo analisa→refaz da correção local.");
                call.resolve(res);
            } catch (Throwable e) {
                if (e instanceof OutOfMemoryError) System.gc();
                if (generated != null && !registered && generated.exists()
                    && LibraryCatalogDb.isGeneratedCorrectedFileName(generated.getName())) {
                    try { generated.delete(); } catch (Throwable ignored) {}
                }
                call.reject(userFacingReject(e,
                    "Não foi possível separar as páginas duplas com segurança. Nenhum arquivo quebrado foi entregue, a versão anterior foi mantida e o original não foi alterado."));
            }
        });
    }

    // =========================================================================
    // CORREÇÃO 100% LOCAL (SEM IA) + RESET DAS CORREÇÕES
    // Etapas 1-3 no aparelho: separar duplas confirmadas e OCR local com
    // camada invisível. Dúvida persistente fica elegível à ferramenta
    // manual. Nada deste fluxo é enviado para IA.
    // =========================================================================

    private PdfGeometryAndSpreadEngine.LocalProgressListener localProgressListener() {
        return (page, totalPages, stage) -> {
            JSObject data = new JSObject();
            data.put("page", page);
            data.put("totalPages", totalPages);
            data.put("stage", stage == null ? "" : stage);
            notifyListeners("pdfLocalCorrectionProgress", data);
        };
    }

    /**
     * Erro para a tela sempre em pt-BR: exceção técnica crua (ex.:
     * IllegalArgumentException de ordenação) vai só para o log. Mensagens
     * nossas em pt-BR e o marcador LOCAL_STOPPED passam intactos.
     */
    private static String userFacingReject(Throwable e, String fallbackPtBr) {
        String m = e == null ? null : e.getMessage();
        if (m != null) {
            String t = m.trim();
            String[] prefixes = {
                "LOCAL_STOPPED", "Pasta de destino", "A pasta de destino",
                "PDF ", "Arquivo PDF", "Nenhuma ", "Nenhum ", "Folha ",
                "Tempo limite", "Validação do PDF", "Não foi possível",
                "Correção ", "OCR local", "O OCR", "O PDF", "Página ",
                "Informe ", "Marcação manual", "Erro de leitura",
                "Erro no OCR", "Falha na", "Falha ao", "PDF muito grande",
                "PDF protegido", "PDF sem páginas", "Memória insuficiente",
                "Versão nova descartada"
            };
            for (String prefix : prefixes) {
                if (t.startsWith(prefix)) return t;
            }
        }
        Log.e("LibraryReader", fallbackPtBr + " [detalhe técnico: " + e + "]", e);
        return fallbackPtBr;
    }

    /** Pausar/retomar/parar a correção local (vale entre páginas). */
    @PluginMethod
    public void controlLocalPdfCorrection(PluginCall call) {
        String action = call.getString("action", "");
        if ("pause".equals(action)) {
            pdfGeoEngine.setLocalCorrectionPaused(true);
        } else if ("resume".equals(action)) {
            pdfGeoEngine.setLocalCorrectionPaused(false);
        } else if ("stop".equals(action)) {
            pdfGeoEngine.requestLocalCorrectionStop();
        }
        JSObject out = new JSObject();
        out.put("ok", true);
        out.put("action", action == null ? "" : action);
        call.resolve(out);
    }

    /**
     * Correção local completa (duplas confirmadas + OCR com camada
     * invisível), registrando na Biblioteca herdando a classificação
     * Pessoal. O original só fica oculto sem dúvida/falha pendente.
     */
    @PluginMethod
    public void correctPdfLocally(PluginCall call) {
        final String path = call.getString("path", "");
        final boolean rightToLeft = Boolean.TRUE.equals(call.getBoolean("rightToLeft", false));
        final String outputDir = call.getString("outputDir", "");
        final String categoryPath = call.getString("categoryPath", "");
        if (path == null || path.trim().isEmpty()) {
            call.reject("Informe o caminho do PDF para correção local.");
            return;
        }
        runPdfHeavy(call, () -> {
            File generated = null;
            boolean registered = false;
            try {
                JSObject res = pdfGeoEngine.correctPdfLocally(
                    path, rightToLeft, outputDir, localProgressListener());
                if (res != null && res.optBoolean("created", false)) {
                    generated = new File(res.optString("outputPath", ""));
                    boolean manualEligible = res.optBoolean("manualEligible", false);
                    // Registra só a melhor versão do ciclo e exclui as
                    // anteriores do mesmo livro (arquivo + registro).
                    registered = registerGeneratedAndReplacePrevious(
                        res, generated, categoryPath,
                        manualEligible ? "" : path, path, outputDir, false);
                    res.put("originalHidden", registered && !manualEligible);
                }
                call.resolve(res);
            } catch (Throwable e) {
                if (e instanceof OutOfMemoryError) System.gc();
                // Arquivo gerado sem registro viraria duplicado órfão.
                if (generated != null && !registered && generated.exists()
                    && LibraryCatalogDb.isGeneratedCorrectedFileName(generated.getName())) {
                    try { generated.delete(); } catch (Throwable ignored) {}
                }
                String msg = userFacingReject(e,
                    "Não foi possível concluir a correção local deste PDF. Nenhum arquivo quebrado foi entregue e o original não foi alterado.");
                if (!msg.startsWith("LOCAL_STOPPED")) {
                    try {
                        pdfTextCacheDb.recordLocalCorrectionAttempt(
                            path, "error", true,
                            "Correção local falhou: " + msg + " Elegível à ferramenta manual.");
                    } catch (Throwable ignored) {}
                }
                call.reject(msg);
            }
        });
    }

    /**
     * Revisor dos corrigidos: confere página por página um PDF já
     * corrigido pelo app e tenta reparar a partir do original vinculado.
     * Não registra arquivo novo (o corrigido mantém nome/registro) e
     * nunca altera o original.
     */
    @PluginMethod
    public void reviewCorrectedPdf(PluginCall call) {
        final String path = call.getString("path", "");
        final String originalPath = call.getString("originalPath", "");
        final boolean rightToLeft = Boolean.TRUE.equals(call.getBoolean("rightToLeft", false));
        final String outputDir = call.getString("outputDir", "");
        if (path == null || path.trim().isEmpty()) {
            call.reject("Informe o caminho do PDF corrigido para revisar.");
            return;
        }
        runPdfHeavy(call, () -> {
            try {
                JSObject res = pdfGeoEngine.reviewCorrectedPdf(
                    path, originalPath, rightToLeft, outputDir,
                    localProgressListener());
                // Um único corrigido por livro também no revisor: se a
                // versão revisada foi aprovada ou reparada (melhorou),
                // ela é a que fica e as outras anteriores do mesmo
                // original são excluídas. Sem aprovação/reparo, as
                // outras são preservadas (podem estar melhores).
                if (res != null && (res.optBoolean("approved", false)
                        || res.optBoolean("repaired", false))) {
                    String keepPath = res.optString("outputPath", path);
                    String replaceOriginal = originalPath;
                    if (replaceOriginal == null || replaceOriginal.trim().isEmpty()) {
                        replaceOriginal = res.optString("originalPath", "");
                    }
                    if (replaceOriginal == null || replaceOriginal.trim().isEmpty()) {
                        try {
                            SQLiteDatabase db = catalogDb.getReadableDatabase();
                            String keepKey = LibraryCatalogDb.canonicalPathKey(keepPath);
                            try (Cursor c = db.rawQuery(
                                "SELECT IFNULL(corrected_from_lower_path, '') FROM library_books WHERE lower_path=? LIMIT 1",
                                new String[] { keepKey })) {
                                if (c.moveToFirst()) replaceOriginal = c.getString(0);
                            }
                        } catch (Exception ignored) {
                        }
                    }
                    try {
                        // Nunca apagar anterior melhor que a revisada:
                        // se outra versão pontua mais (ou tem texto que
                        // a revisada perdeu), ela fica e o relato diz.
                        boolean keepIsWorse = false;
                        File keepFile = new File(keepPath);
                        List<File> others = findPreviousCorrectedFiles(
                            replaceOriginal, keepFile, outputDir);
                        if (!others.isEmpty() && keepFile.exists()) {
                            JSObject keepStats = pdfGeoEngine
                                .assessGeneratedPdfLight(keepFile.getAbsolutePath());
                            for (File other : others) {
                                JSObject otherStats = pdfGeoEngine
                                    .assessGeneratedPdfLight(other.getAbsolutePath());
                                if (PdfGeometryAndSpreadEngine.isWorseThanPrevious(
                                        keepStats.optInt("score", 0),
                                        keepStats.optInt("remainingLandscapePages", 0),
                                        keepStats.optInt("pagesWithoutText", 0),
                                        keepStats.optInt("slicePages", 0),
                                        keepStats.optInt("textLayerPages", 0),
                                        otherStats.optInt("score", 0),
                                        otherStats.optInt("remainingLandscapePages", 0),
                                        otherStats.optInt("pagesWithoutText", 0),
                                        otherStats.optInt("slicePages", 0),
                                        otherStats.optInt("textLayerPages", 0),
                                        false)) {
                                    keepIsWorse = true;
                                    res.put("keptPreviousBetter", true);
                                    res.put("keptPreviousPath", other.getAbsolutePath());
                                    res.put("message", res.optString("message", "")
                                        + " Outra versão anterior melhor foi mantida e não excluída: "
                                        + other.getName() + ".");
                                    break;
                                }
                            }
                        }
                        if (!keepIsWorse) {
                            JSObject replacement = LibraryBookActions
                                .replacePreviousCorrectedVersions(
                                    getContext(), catalogDb, pdfTextCacheDb,
                                    replaceOriginal, keepPath,
                                    replacementOutputDirs(outputDir));
                            mergeReplacementInto(res, replacement);
                        }
                    } catch (Throwable replacementErr) {
                        if (replacementErr instanceof OutOfMemoryError) System.gc();
                        JSONArray failures = res.optJSONArray("previousDeletionFailures");
                        if (failures == null) failures = new JSONArray();
                        failures.put("Não foi possível verificar/excluir outras versões anteriores deste livro; a versão revisada foi mantida.");
                        res.put("previousDeletionFailures", failures);
                    }
                }
                ensureAttemptContract(res,
                    "Tentativa 1: revisão sem reparo necessário ou sem reparo aplicado.");
                call.resolve(res);
            } catch (Throwable e) {
                if (e instanceof OutOfMemoryError) System.gc();
                call.reject(userFacingReject(e,
                    "Não foi possível revisar este livro corrigido. O arquivo anterior foi mantido e o original não foi alterado."));
            }
        });
    }

    /** Contrato manual: recorte/giro/separação exatamente como marcados. */
    @PluginMethod
    public void applyManualSpreadFix(PluginCall call) {
        final String path = call.getString("path", "");
        final String specsJson = call.getString("specsJson", "[]");
        final boolean rightToLeft = Boolean.TRUE.equals(call.getBoolean("rightToLeft", false));
        final String outputDir = call.getString("outputDir", "");
        final String categoryPath = call.getString("categoryPath", "");
        if (path == null || path.trim().isEmpty()) {
            call.reject("Informe o caminho do PDF para a correção manual.");
            return;
        }
        runPdfHeavy(call, () -> {
            try {
                JSObject res = pdfGeoEngine.applyManualSpreadFix(
                    path, specsJson, rightToLeft, outputDir, localProgressListener());
                if (res != null && res.optBoolean("created", false)) {
                    File generated = new File(res.optString("outputPath", ""));
                    boolean keptNew = registerGeneratedAndReplacePrevious(
                        res, generated, categoryPath, path, path, outputDir, true);
                    res.put("originalHidden", keptNew);
                }
                ensureAttemptContract(res,
                    "Tentativa 1: correção manual exatamente como marcada (sem ciclo de refaz).");
                call.resolve(res);
            } catch (Throwable e) {
                if (e instanceof OutOfMemoryError) System.gc();
                call.reject(userFacingReject(e,
                    "Não foi possível aplicar a correção manual. Nenhum arquivo quebrado foi entregue, a versão anterior foi mantida e o original não foi alterado."));
            }
        });
    }

    /** Contrato manual: OCR local só nas regiões marcadas. */
    @PluginMethod
    public void applyManualOcrRegions(PluginCall call) {
        final String path = call.getString("path", "");
        final String regionsJson = call.getString("regionsJson", "[]");
        final String outputDir = call.getString("outputDir", "");
        final String categoryPath = call.getString("categoryPath", "");
        if (path == null || path.trim().isEmpty()) {
            call.reject("Informe o caminho do PDF para o OCR manual.");
            return;
        }
        runPdfHeavy(call, () -> {
            try {
                JSObject res = pdfGeoEngine.applyManualOcrRegions(
                    path, regionsJson, outputDir, localProgressListener());
                if (res != null && res.optBoolean("created", false)) {
                    File generated = new File(res.optString("outputPath", ""));
                    boolean keptNew = registerGeneratedAndReplacePrevious(
                        res, generated, categoryPath, path, path, outputDir, true);
                    res.put("originalHidden", keptNew);
                }
                ensureAttemptContract(res,
                    "Tentativa 1: OCR manual só nas regiões marcadas (sem ciclo de refaz).");
                call.resolve(res);
            } catch (Throwable e) {
                if (e instanceof OutOfMemoryError) System.gc();
                call.reject(userFacingReject(e,
                    "Não foi possível concluir o OCR manual por regiões. Nenhum arquivo quebrado foi entregue, a versão anterior foi mantida e o original não foi alterado."));
            }
        });
    }

    /**
     * IA opcional (consentimento/envio são do JS): aplica somente a
     * camada de texto invisível devolvida pela IA sobre o PDF
     * corrigido, pulando página com texto digital bom. Registra e
     * substitui as anteriores pelo mesmo caminho das outras
     * correções (um único corrigido; original oculto só se completo).
     * Contrato: {path, outputDir, categoryPath, originalPath,
     * pagesJson} com pagesJson = [{pageIndex, boxes:[{t,x,y,w,h}]}].
     */
    @PluginMethod
    public void applyAiOcrTextLayer(PluginCall call) {
        final String path = call.getString("path", "");
        final String outputDir = call.getString("outputDir", "");
        final String categoryPath = call.getString("categoryPath", "");
        final String originalPath = call.getString("originalPath", "");
        final String pagesJson = call.getString("pagesJson", "[]");
        if (path == null || path.trim().isEmpty()) {
            call.reject("Informe o caminho do PDF corrigido para aplicar a camada de texto da IA.");
            return;
        }
        runPdfHeavy(call, () -> {
            File generated = null;
            boolean registered = false;
            try {
                JSObject res = pdfGeoEngine.applyAiOcrTextLayer(
                    path, outputDir, pagesJson, localProgressListener());
                if (res != null && res.optBoolean("created", false)) {
                    generated = new File(res.optString("outputPath", ""));
                    boolean complete = res.optBoolean("complete", false);
                    String replaceOriginal = originalPath;
                    if (replaceOriginal == null
                        || replaceOriginal.trim().isEmpty()) {
                        replaceOriginal = path;
                    }
                    // correctedFrom só com completo: parcial mantém o
                    // original visível; substituição usa o original.
                    registered = registerGeneratedAndReplacePrevious(
                        res, generated, categoryPath,
                        complete ? replaceOriginal : "",
                        replaceOriginal, outputDir, false);
                    res.put("originalHidden", registered && complete);
                }
                ensureAttemptContract(res,
                    "Tentativa 1: camada de texto da IA aplicada sobre o corrigido (sem ciclo de refaz).");
                call.resolve(res);
            } catch (Throwable e) {
                if (e instanceof OutOfMemoryError) System.gc();
                if (generated != null && !registered && generated.exists()
                    && (LibraryCatalogDb.isGeneratedCorrectedFileName(generated.getName())
                        || generated.getName().contains("(OCR IA)"))) {
                    try { generated.delete(); } catch (Throwable ignored) {}
                }
                call.reject(userFacingReject(e,
                    "Não foi possível aplicar a camada de texto da IA. A versão anterior foi mantida e o original não foi alterado."));
            }
        });
    }

    /** Registra tentativa/resultado da correção local (para a UI). */
    @PluginMethod
    public void recordLocalCorrectionAttempt(PluginCall call) {
        final String path = call.getString("path", "");
        final String result = call.getString("result", "");
        final boolean manualEligible = Boolean.TRUE.equals(call.getBoolean("manualEligible", false));
        final String note = call.getString("note", "");
        if (path == null || path.trim().isEmpty()) {
            call.reject("Informe o caminho do PDF.");
            return;
        }
        runDb(call, () -> {
            File f = LibraryCatalogDb.resolveReadableFile(path);
            String abs = (f != null && f.exists()) ? f.getAbsolutePath() : path.trim();
            call.resolve(pdfTextCacheDb.recordLocalCorrectionAttempt(abs, result, manualEligible, note));
        });
    }


    @PluginMethod
    public void getAiTranscribedPages(PluginCall call) {
        final String path = call.getString("path", "");
        if (path == null || path.trim().isEmpty()) {
            call.reject("Informe o caminho do PDF.");
            return;
        }
        runDb(call, () -> {
            File f = LibraryCatalogDb.resolveReadableFile(path);
            String abs = (f != null && f.exists()) ? f.getAbsolutePath() : path.trim();
            JSArray arr = new JSArray();
            for (Integer pg : pdfTextCacheDb.getAiTranscribedPageNumbers(abs)) {
                arr.put(pg);
            }
            JSObject out = new JSObject();
            out.put("ok", true);
            out.put("path", abs);
            out.put("pageNumbers", arr);
            call.resolve(out);
        });
    }

    private File resolveAiOutputDir(String customOutputDir) throws Exception {
        String raw = customOutputDir == null ? "" : customOutputDir.trim();
        File dir;
        if (!raw.isEmpty()) {
            dir = new File(raw);
        } else {
            File docs = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOCUMENTS);
            dir = new File(docs, "EstudoBiblico/PDFs_Separados");
        }
        if (dir.exists() && !dir.isDirectory()) {
            throw new IllegalStateException(
                "Pasta de destino inválida (não é uma pasta): " + dir.getAbsolutePath() +
                ". Escolha outra pasta no Organizador, em OCR & PDFs Off-line."
            );
        }
        if (!dir.exists() && !dir.mkdirs() && !dir.exists()) {
            throw new IllegalStateException(
                "Não foi possível criar a pasta de destino: " + dir.getAbsolutePath() +
                ". Escolha outra pasta no Organizador, em OCR & PDFs Off-line."
            );
        }
        if (!dir.canWrite()) {
            throw new IllegalStateException(
                "Pasta de destino sem permissão de gravação: " + dir.getAbsolutePath() +
                ". Escolha outra pasta no Organizador, em OCR & PDFs Off-line."
            );
        }
        return dir;
    }

    private static File ensureUniqueOutputFile(File dir, String fileName) {
        File out = new File(dir, fileName);
        if (!out.exists()) return out;
        String base = fileName;
        String ext = "";
        int dot = fileName.lastIndexOf('.');
        if (dot > 0) {
            base = fileName.substring(0, dot);
            ext = fileName.substring(dot);
        }
        for (int i = 2; i < 1000; i++) {
            File cand = new File(dir, base + " (" + i + ")" + ext);
            if (!cand.exists()) return cand;
        }
        return new File(dir, base + " (" + System.currentTimeMillis() + ")" + ext);
    }

    /**
     * Legado (fora do Organizador): monta PDF refluído só com texto já salvo
     * no cache local. O fluxo do Organizador não usa mais este caminho nem
     * envia nada para IA; a correção é local com camada invisível.
     */
    @PluginMethod
    public void createAiCorrectedPdf(PluginCall call) {
        final String sourcePath = call.getString("sourcePath", "");
        final String title = call.getString("title", "");
        final int totalPages = call.getInt("totalPages", 0);
        final String outputDir = call.getString("outputDir", "");
        final String categoryPath = call.getString("categoryPath", "");
        if (sourcePath == null || sourcePath.trim().isEmpty()) {
            call.reject("Informe o caminho do PDF original.");
            return;
        }
        runHeavy(call, () -> {
            try {
                File src = LibraryCatalogDb.resolveReadableFile(sourcePath);
                if (src == null || !src.exists() || !src.isFile()) {
                    call.reject("Arquivo PDF original não encontrado: " + sourcePath);
                    return;
                }
                String abs = src.getAbsolutePath();
                List<String[]> pageTexts = pdfTextCacheDb.getAiTranscribedPageTexts(abs);
                int transcribed = pageTexts.size();
                if (totalPages <= 0 || transcribed < totalPages) {
                    JSObject out = new JSObject();
                    out.put("ok", true);
                    out.put("created", false);
                    out.put("transcribedPages", transcribed);
                    out.put("totalPages", totalPages);
                    out.put("message", "Transcrição por IA ainda incompleta (" + transcribed + "/" + totalPages + " pág.). Nenhum PDF parcial foi gerado e o original continua visível.");
                    call.resolve(out);
                    return;
                }

                // Expande páginas duplas transcritas com [[NOVA_PAGINA]].
                List<String> blocks = new ArrayList<>();
                for (String[] pt : pageTexts) {
                    String text = pt[1] == null ? "" : pt[1];
                    String[] parts = text.split("\\[\\[NOVA_PAGINA\\]\\]", -1);
                    for (String part : parts) {
                        blocks.add(part.trim());
                    }
                }
                boolean anyText = false;
                for (String b : blocks) {
                    if (!b.isEmpty()) { anyText = true; break; }
                }
                if (!anyText) {
                    call.reject("A IA não retornou texto suficiente para gerar o PDF corrigido.");
                    return;
                }

                File dir = resolveAiOutputDir(outputDir);
                String baseName = LibraryCatalogDb.stripGeneratedSuffixes(src.getName());
                if (baseName.isEmpty()) baseName = "Livro";
                File outFile = ensureUniqueOutputFile(dir, baseName + " (Corrigido por IA).pdf");
                int outputPages = writeReflowedTextPdf(outFile, title, blocks);

                JSObject out = new JSObject();
                out.put("ok", true);
                out.put("created", true);
                out.put("outputPath", outFile.getAbsolutePath());
                out.put("fileName", outFile.getName());
                out.put("outputDir", dir.getAbsolutePath());
                out.put("outputPages", outputPages);
                out.put("transcribedPages", transcribed);
                out.put("totalPages", totalPages);
                out.put("message", "PDF corrigido pela IA gratuita salvo em " + dir.getAbsolutePath() + ". Original preservado no tablet e oculto nas listas da Biblioteca.");
                registerGeneratedAndReplacePrevious(
                    out, outFile, categoryPath, abs, abs, outputDir, false);
                ensureAttemptContract(out,
                    "Tentativa 1: geração direta a partir do texto já salvo (sem ciclo de refaz neste caminho legado).");
                call.resolve(out);
            } catch (Throwable e) {
                if (e instanceof OutOfMemoryError) System.gc();
                call.reject(userFacingReject(e,
                    "Não foi possível gerar o PDF corrigido por IA. A versão anterior foi mantida e o original não foi alterado."));
            }
        });
    }

    /** PDF A4 refluído com o texto da IA (fonte do sistema, paginação simples). */
    private int writeReflowedTextPdf(File outFile, String title, List<String> blocks) throws Exception {
        final int pageW = 595;
        final int pageH = 842;
        final int margin = 48;
        final float textSize = 11f;
        final float lineH = 15f;
        android.graphics.Paint paint = new android.graphics.Paint(android.graphics.Paint.ANTI_ALIAS_FLAG);
        paint.setColor(android.graphics.Color.BLACK);
        paint.setTextSize(textSize);
        android.graphics.Paint titlePaint = new android.graphics.Paint(android.graphics.Paint.ANTI_ALIAS_FLAG);
        titlePaint.setColor(android.graphics.Color.BLACK);
        titlePaint.setTextSize(16f);
        titlePaint.setFakeBoldText(true);
        android.graphics.Paint footerPaint = new android.graphics.Paint(android.graphics.Paint.ANTI_ALIAS_FLAG);
        footerPaint.setColor(android.graphics.Color.GRAY);
        footerPaint.setTextSize(9f);

        android.graphics.pdf.PdfDocument doc = new android.graphics.pdf.PdfDocument();
        int pageNum = 0;
        try {
            for (String block : blocks) {
                pageNum++;
                android.graphics.pdf.PdfDocument.PageInfo info =
                    new android.graphics.pdf.PdfDocument.PageInfo.Builder(pageW, pageH, pageNum).create();
                android.graphics.pdf.PdfDocument.Page page = doc.startPage(info);
                android.graphics.Canvas canvas = page.getCanvas();
                float y = margin + textSize;
                if (pageNum == 1 && title != null && !title.trim().isEmpty()) {
                    for (String line : wrapTextLines(title.trim(), titlePaint, pageW - margin * 2)) {
                        canvas.drawText(line, margin, y + 5f, titlePaint);
                        y += 22f;
                    }
                    y += 10f;
                }
                String[] paragraphs = block.split("\\n\\s*\\n", -1);
                for (String para : paragraphs) {
                    String clean = para.replaceAll("[ \\t]+", " ").trim();
                    if (clean.isEmpty()) continue;
                    for (String rawLine : clean.split("\\n", -1)) {
                        for (String line : wrapTextLines(rawLine.trim(), paint, pageW - margin * 2)) {
                            if (y > pageH - margin - lineH) {
                                canvas.drawText(String.valueOf(pageNum), pageW / 2f, pageH - 28f, footerPaint);
                                doc.finishPage(page);
                                pageNum++;
                                info = new android.graphics.pdf.PdfDocument.PageInfo.Builder(pageW, pageH, pageNum).create();
                                page = doc.startPage(info);
                                canvas = page.getCanvas();
                                y = margin + textSize;
                            }
                            canvas.drawText(line, margin, y, paint);
                            y += lineH;
                        }
                    }
                    y += lineH * 0.6f;
                }
                canvas.drawText(String.valueOf(pageNum), pageW / 2f, pageH - 28f, footerPaint);
                doc.finishPage(page);
            }
            java.io.FileOutputStream fos = new java.io.FileOutputStream(outFile);
            try {
                doc.writeTo(fos);
                fos.flush();
            } finally {
                fos.close();
            }
        } finally {
            doc.close();
        }
        return pageNum;
    }

    private static List<String> wrapTextLines(String text, android.graphics.Paint paint, float maxWidth) {
        List<String> lines = new ArrayList<>();
        if (text == null || text.trim().isEmpty()) {
            lines.add("");
            return lines;
        }
        String remaining = text.trim();
        while (!remaining.isEmpty()) {
            int count = paint.breakText(remaining, true, maxWidth, null);
            if (count <= 0) count = 1;
            if (count >= remaining.length()) {
                lines.add(remaining);
                break;
            }
            int cut = remaining.lastIndexOf(' ', count);
            if (cut <= 0) cut = count;
            lines.add(remaining.substring(0, cut).trim());
            remaining = remaining.substring(cut).trim();
        }
        return lines;
    }

    private static class ResetPlan {
        final List<File> toDeleteFiles = new ArrayList<>();
        final List<Long> catalogIdsToRemove = new ArrayList<>();
        final JSArray toDelete = new JSArray();
        final JSArray preserved = new JSArray();
        int preservedCount = 0;
    }

    private ResetPlan buildResetPlan(List<String> outputDirs) {
        ResetPlan plan = new ResetPlan();
        java.util.LinkedHashSet<String> dirKeys = new java.util.LinkedHashSet<>();
        List<File> dirs = new ArrayList<>();
        if (outputDirs != null) {
            for (String raw : outputDirs) {
                if (raw == null || raw.trim().isEmpty()) continue;
                File d = new File(raw.trim());
                String key = LibraryCatalogDb.canonicalPathKey(d.getAbsolutePath());
                if (dirKeys.add(key)) dirs.add(d);
            }
        }
        java.util.HashSet<String> deleteKeys = new java.util.HashSet<>();
        for (File dir : dirs) {
            File[] files = dir.isDirectory() ? dir.listFiles() : null;
            if (files == null) continue;
            for (File f : files) {
                if (f == null || !f.isFile()) continue;
                String name = f.getName();
                if (!name.toLowerCase(Locale.ROOT).endsWith(".pdf")) continue;
                if (LibraryCatalogDb.isGeneratedCorrectedFileName(name)) {
                    String key = LibraryCatalogDb.canonicalPathKey(f.getAbsolutePath());
                    if (deleteKeys.add(key)) {
                        plan.toDeleteFiles.add(f);
                        JSObject item = new JSObject();
                        item.put("path", f.getAbsolutePath());
                        item.put("fileName", name);
                        plan.toDelete.put(item);
                    }
                } else {
                    // Sem sufixo gerado: pode ser original. Nunca apagar.
                    plan.preservedCount++;
                    if (plan.preserved.length() < 200) {
                        JSObject item = new JSObject();
                        item.put("path", f.getAbsolutePath());
                        item.put("fileName", name);
                        item.put("reason", "Sem sufixo de arquivo gerado pelo app; preservado por dúvida.");
                        plan.preserved.put(item);
                    }
                }
            }
        }
        // Registros do catálogo: só remove os de arquivos gerados nas pastas
        // de destino. Gerado fora delas é preservado e listado.
        try {
            SQLiteDatabase db = catalogDb.getReadableDatabase();
            try (Cursor c = db.rawQuery(
                "SELECT id, path, file_name FROM library_books WHERE format='pdf'",
                null
            )) {
                while (c.moveToNext()) {
                    long id = c.getLong(0);
                    String path = c.isNull(1) ? "" : c.getString(1);
                    String fileName = c.isNull(2) ? "" : c.getString(2);
                    if (!LibraryCatalogDb.isGeneratedCorrectedFileName(fileName)) continue;
                    File parent = new File(path).getParentFile();
                    String parentKey = parent == null ? "" : LibraryCatalogDb.canonicalPathKey(parent.getAbsolutePath());
                    if (dirKeys.contains(parentKey)) {
                        plan.catalogIdsToRemove.add(id);
                        String key = LibraryCatalogDb.canonicalPathKey(path);
                        File f = LibraryCatalogDb.resolveReadableFile(path);
                        if ((f == null || !f.exists()) && deleteKeys.add(key)) {
                            JSObject item = new JSObject();
                            item.put("path", path);
                            item.put("fileName", fileName);
                            item.put("catalogOnly", true);
                            plan.toDelete.put(item);
                        }
                    } else {
                        plan.preservedCount++;
                        if (plan.preserved.length() < 200) {
                            JSObject item = new JSObject();
                            item.put("path", path);
                            item.put("fileName", fileName);
                            item.put("reason", "Arquivo gerado fora das pastas de destino atuais; preservado por dúvida.");
                            plan.preserved.put(item);
                        }
                    }
                }
            }
        } catch (Exception ignored) {
        }
        return plan;
    }

    private List<String> readOutputDirsArg(PluginCall call) {
        List<String> dirs = new ArrayList<>();
        JSArray arr = call.getArray("outputDirs");
        if (arr != null) {
            for (int i = 0; i < arr.length(); i++) {
                String v = arr.optString(i, "");
                if (v != null && !v.trim().isEmpty()) dirs.add(v.trim());
            }
        }
        return dirs;
    }

    @PluginMethod
    public void planResetCorrectedPdfs(PluginCall call) {
        final List<String> dirs = readOutputDirsArg(call);
        runHeavy(call, () -> {
            catalogDb.linkLegacyCorrectedBooks();
            ResetPlan plan = buildResetPlan(dirs);
            JSObject out = new JSObject();
            out.put("ok", true);
            out.put("toDelete", plan.toDelete);
            out.put("toDeleteCount", plan.toDeleteFiles.size());
            out.put("preserved", plan.preserved);
            out.put("preservedCount", plan.preservedCount);
            call.resolve(out);
        });
    }

    @PluginMethod
    public void resetCorrectedPdfs(PluginCall call) {
        final List<String> dirs = readOutputDirsArg(call);
        runHeavy(call, () -> {
            ResetPlan plan = buildResetPlan(dirs);
            JSArray deleted = new JSArray();
            JSArray errors = new JSArray();
            java.util.HashSet<String> failedKeys = new java.util.HashSet<>();
            for (File f : plan.toDeleteFiles) {
                String path = f.getAbsolutePath();
                // Revalida na hora de apagar: só sufixo gerado, só nas pastas.
                if (!LibraryCatalogDb.isGeneratedCorrectedFileName(f.getName())) {
                    continue;
                }
                boolean ok = !f.exists() || f.delete();
                if (ok) {
                    JSObject item = new JSObject();
                    item.put("path", path);
                    item.put("fileName", f.getName());
                    deleted.put(item);
                } else {
                    failedKeys.add(LibraryCatalogDb.canonicalPathKey(path));
                    JSObject err = new JSObject();
                    err.put("path", path);
                    err.put("message", "Não foi possível apagar o arquivo gerado.");
                    errors.put(err);
                }
            }
            // Remove registros somente dos gerados apagados (ou já ausentes).
            List<Long> idsToRemove = new ArrayList<>();
            try {
                SQLiteDatabase db = catalogDb.getReadableDatabase();
                for (Long id : plan.catalogIdsToRemove) {
                    String path = "";
                    try (Cursor c = db.rawQuery(
                        "SELECT path FROM library_books WHERE id=? LIMIT 1",
                        new String[] { String.valueOf(id) }
                    )) {
                        if (c.moveToFirst()) path = c.isNull(0) ? "" : c.getString(0);
                    }
                    if (!failedKeys.contains(LibraryCatalogDb.canonicalPathKey(path))) {
                        idsToRemove.add(id);
                    }
                }
            } catch (Exception ignored) {
                idsToRemove.addAll(plan.catalogIdsToRemove);
            }
            int removedRecords = 0;
            if (!idsToRemove.isEmpty()) {
                JSObject rem = catalogDb.removeBooksFromCatalog(idsToRemove);
                removedRecords = rem.optInt("removedCount", 0);
            }
            // Limpa auditoria/cache de correção: livros voltam a ser avaliados
            // do zero e originais ocultos reaparecem (corrigidas apagadas).
            pdfTextCacheDb.clearCache("");
            JSObject out = new JSObject();
            out.put("ok", errors.length() == 0);
            out.put("deleted", deleted);
            out.put("deletedCount", deleted.length());
            out.put("removedRecords", removedRecords);
            out.put("preserved", plan.preserved);
            out.put("preservedCount", plan.preservedCount);
            out.put("errors", errors);
            out.put("errorsCount", errors.length());
            out.put("message", "Reset concluído: " + deleted.length() + " PDF(s) gerado(s) apagado(s), " +
                plan.preservedCount + " preservado(s) por dúvida, " + errors.length() + " erro(s). Originais intactos.");
            call.resolve(out);
        });
    }


    // =========================================================================
    // FASE 2: SUMÁRIO COMPLETO, MARCAÇÕES SEPARADAS E ENRIQUECIMENTO FTS
    // =========================================================================

    @PluginMethod
    public void getBookToc(PluginCall call) {
        final long bookId = call.getData().optLong("bookId", 0L);
        if (bookId <= 0) {
            call.reject("ID de livro inválido.");
            return;
        }
        runDb(call, () -> call.resolve(
            LibraryStudyStore.getBookToc(catalogDb.getReadableDatabase(), bookId)
        ));
    }

    @PluginMethod
    public void replaceBookToc(PluginCall call) {
        final JSObject data = call.getData();
        final long bookId = data.optLong("bookId", 0L);
        if (bookId <= 0) {
            call.reject("ID de livro inválido.");
            return;
        }
        final JSONArray items = data.optJSONArray("items");
        final String source = call.getString("source", "native");
        final boolean preserveUser = Boolean.TRUE.equals(call.getBoolean("preserveUserEntries", true));

        runDb(call, () -> call.resolve(
            LibraryStudyStore.replaceBookToc(catalogDb.getWritableDatabase(), bookId, items, source, preserveUser)
        ));
    }

    @PluginMethod
    public void upsertTocEntry(PluginCall call) {
        final JSObject data = call.getData();
        final long bookId = data.optLong("bookId", 0L);
        if (bookId <= 0) {
            call.reject("ID de livro inválido.");
            return;
        }
        final long entryId = data.optLong("id", 0L);
        final int level = call.getInt("level", 0);
        final String title = call.getString("title", "");
        final int pageNumber = call.getInt("pageNumber", 0);
        final int chapterIndex = call.getInt("chapterIndex", -1);
        final String fragment = call.getString("fragment", "");
        final String chapterSummary = call.getString("chapterSummary", "");
        final String source = call.getString("source", "user");

        runDb(call, () -> call.resolve(
            LibraryStudyStore.upsertTocEntry(
                catalogDb.getWritableDatabase(),
                bookId, entryId, level, title, pageNumber, chapterIndex, fragment, chapterSummary, source
            )
        ));
    }

    @PluginMethod
    public void deleteTocEntry(PluginCall call) {
        final long entryId = call.getData().optLong("id", 0L);
        if (entryId <= 0) {
            call.reject("ID de entrada do sumário inválido.");
            return;
        }
        runDb(call, () -> call.resolve(
            LibraryStudyStore.deleteTocEntry(catalogDb.getWritableDatabase(), entryId)
        ));
    }

    @PluginMethod
    public void getBookBookmarks(PluginCall call) {
        final long bookId = call.getData().optLong("bookId", 0L);
        if (bookId <= 0) {
            call.reject("ID de livro inválido.");
            return;
        }
        final String kind = call.getString("kind", "");
        final String color = call.getString("color", "");
        runDb(call, () -> call.resolve(
            LibraryStudyStore.getBookBookmarks(catalogDb.getReadableDatabase(), bookId, kind, color)
        ));
    }

    @PluginMethod
    public void saveBookBookmark(PluginCall call) {
        final JSObject data = call.getData();
        final long bookId = data.optLong("bookId", 0L);
        if (bookId <= 0) {
            call.reject("ID de livro inválido.");
            return;
        }
        final long bookmarkId = data.optLong("id", 0L);
        final int pageNumber = call.getInt("pageNumber", 0);
        final int chapterIndex = call.getInt("chapterIndex", -1);
        final String label = call.getString("label", "");
        final String note = call.getString("note", "");
        final String color = call.getString("color", "study");
        final String kind = call.getString("kind", "user");

        runDb(call, () -> call.resolve(
            LibraryStudyStore.saveBookBookmark(
                catalogDb.getWritableDatabase(),
                bookId, bookmarkId, pageNumber, chapterIndex, label, note, color, kind
            )
        ));
    }

    @PluginMethod
    public void deleteBookBookmark(PluginCall call) {
        final long bookmarkId = call.getData().optLong("id", 0L);
        if (bookmarkId <= 0) {
            call.reject("ID de marcação inválido.");
            return;
        }
        runDb(call, () -> call.resolve(
            LibraryStudyStore.deleteBookBookmark(catalogDb.getWritableDatabase(), bookmarkId)
        ));
    }

    @PluginMethod
    public void getBookEnrichment(PluginCall call) {
        final long bookId = call.getData().optLong("bookId", 0L);
        if (bookId <= 0) {
            call.reject("ID de livro inválido.");
            return;
        }
        runDb(call, () -> call.resolve(
            LibraryStudyStore.getBookEnrichment(catalogDb.getReadableDatabase(), bookId)
        ));
    }

    @PluginMethod
    public void saveBookEnrichment(PluginCall call) {
        final JSObject data = call.getData();
        final long bookId = data.optLong("bookId", 0L);
        if (bookId <= 0) {
            call.reject("ID de livro inválido.");
            return;
        }
        runDb(call, () -> call.resolve(
            LibraryStudyStore.saveBookEnrichment(catalogDb.getWritableDatabase(), bookId, data)
        ));
    }

    @PluginMethod
    public void searchEnrichedBooks(PluginCall call) {
        final String query = call.getString("query", "");
        final String bibleScope = call.getString("bibleScope", "");
        final String language = call.getString("language", "");
        final String depthLevel = call.getString("depthLevel", "");
        final String perspective = call.getString("perspective", "");
        final String tag = call.getString("tag", "");
        final boolean onlyEnriched = Boolean.TRUE.equals(call.getBoolean("onlyEnriched", false));
        final int limit = call.getInt("limit", 15);

        runDb(call, () -> call.resolve(
            LibraryStudyStore.searchEnrichedBooks(
                catalogDb.getReadableDatabase(),
                query, bibleScope, language, depthLevel, perspective, tag, onlyEnriched, limit
            )
        ));
    }

    // =========================================================================
    // REVERTER CORRIGIDO / EXCLUIR PERMANENTEMENTE (LibraryBookActions)
    // Métodos novos e isolados: a lógica vive na classe própria para não
    // tocar nos métodos de OCR/duplas deste arquivo.
    // =========================================================================

    @PluginMethod
    public void getBookActionInfo(PluginCall call) {
        final long bookId = call.getData().optLong("id", 0L);
        if (bookId <= 0) {
            call.reject("ID de livro inválido.");
            return;
        }
        runDb(call, () -> call.resolve(
            LibraryBookActions.getBookActionInfo(catalogDb, bookId)
        ));
    }

    @PluginMethod
    public void revertCorrectedBook(PluginCall call) {
        final long bookId = call.getData().optLong("id", 0L);
        if (bookId <= 0) {
            call.reject("ID de livro inválido.");
            return;
        }
        runDb(call, () -> call.resolve(
            LibraryBookActions.revertCorrectedBook(
                getContext(), catalogDb, pdfTextCacheDb, bookId
            )
        ));
    }

    @PluginMethod
    public void deleteBookPermanently(PluginCall call) {
        final long bookId = call.getData().optLong("id", 0L);
        final String mode = call.getString("mode", "");
        if (bookId <= 0) {
            call.reject("ID de livro inválido.");
            return;
        }
        runDb(call, () -> call.resolve(
            LibraryBookActions.deleteBookPermanently(
                getContext(), catalogDb, pdfTextCacheDb, bookId, mode
            )
        ));
    }
}

// FIM LibraryReaderPlugin.java

package com.fabio.estudobiblico.plugins;

import android.content.ContentValues;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import android.os.Environment;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.File;
import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Plugin Capacitor da Biblioteca (PDF & EPUB) e Importador Moon+ Reader.
 * Executa operações de I/O, SQLite, PDF e EPUB em fila de fundo dedicada.
 */
@CapacitorPlugin(name = "LibraryReader")
public class LibraryReaderPlugin extends Plugin {

    private LibraryCatalogDb catalogDb;
    private EpubPdfEngine engine;
    private ExecutorService ioExecutor;

    @Override
    public void load() {
        super.load();
        this.catalogDb = new LibraryCatalogDb(getContext());
        this.engine = new EpubPdfEngine();
        this.ioExecutor = Executors.newFixedThreadPool(2);
    }

    @Override
    protected void handleOnDestroy() {
        if (engine != null) {
            engine.closeActivePdf();
        }
        if (ioExecutor != null) {
            ioExecutor.shutdownNow();
            ioExecutor = null;
        }
        if (catalogDb != null) {
            try { catalogDb.close(); } catch (Exception ignored) {}
        }
        super.handleOnDestroy();
    }

    private void runAsync(PluginCall call, Runnable task) {
        if (ioExecutor == null || ioExecutor.isShutdown()) {
            ioExecutor = Executors.newFixedThreadPool(2);
        }
        ioExecutor.execute(() -> {
            try {
                task.run();
            } catch (Throwable t) {
                String msg = t.getMessage();
                call.reject(msg != null && !msg.trim().isEmpty() ? msg : "Erro interno na biblioteca.");
            }
        });
    }

    // =========================================================================
    // NAVEGADOR DE ARMAZENAMENTO (MEMÓRIA INTERNA + CARTÃO SD EXTERNO)
    // =========================================================================

    @PluginMethod
    public void getStorageRoots(PluginCall call) {
        runAsync(call, () -> {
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

        runAsync(call, () -> {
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
                            if (low.endsWith(".zip") || low.endsWith(".mrpro")) matchedFiles.add(f);
                        } else if ("books".equals(filterMode)) {
                            if (low.endsWith(".pdf") || low.endsWith(".epub")) matchedFiles.add(f);
                        } else if ("folders".equals(filterMode)) {
                            // Apenas pastas
                        } else {
                            if (low.endsWith(".pdf") || low.endsWith(".epub") || low.endsWith(".zip") || low.endsWith(".mrpro")) {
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
    // IMPORTAÇÃO MOON+ READER, VARREDURA DE PASTAS E CATÁLOGO
    // =========================================================================

    @PluginMethod
    public void importMoonBackup(PluginCall call) {
        final String zipPath = call.getString("path", "");
        final boolean replaceExisting = Boolean.TRUE.equals(call.getBoolean("replaceExisting", false));
        if (zipPath == null || zipPath.trim().isEmpty()) {
            call.reject("Informe o caminho do arquivo de backup (.zip ou .mrpro).");
            return;
        }
        runAsync(call, () -> {
            try {
                JSObject res = catalogDb.importMoonReaderBackup(zipPath, replaceExisting);
                call.resolve(res);
            } catch (Exception e) {
                call.reject(e.getMessage() != null ? e.getMessage() : "Falha ao importar backup.");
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

        runAsync(call, () -> {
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
            call.reject("Informe o caminho do arquivo PDF ou EPUB.");
            return;
        }

        runAsync(call, () -> {
            File f = LibraryCatalogDb.resolveReadableFile(rawPath);
            if (f == null || !f.exists() || !f.isFile()) {
                call.reject("Arquivo não encontrado: " + rawPath);
                return;
            }
            String low = f.getName().toLowerCase(Locale.ROOT);
            String fmt = low.endsWith(".pdf") ? "pdf" : (low.endsWith(".epub") ? "epub" : "");
            if (fmt.isEmpty()) {
                call.reject("Apenas arquivos .pdf e .epub são suportados.");
                return;
            }

            String abs = f.getAbsolutePath();
            String lowerKey = abs.startsWith("/storage/emulated/0/")
                ? ("/sdcard/" + abs.substring("/storage/emulated/0/".length())).toLowerCase(Locale.ROOT)
                : abs.toLowerCase(Locale.ROOT);

            String normCat = LibraryCatalogDb.normalizeCategoryPath(categoryPath);
            int slash = normCat.indexOf('/');
            String grp = slash >= 0 ? normCat.substring(0, slash).trim() : normCat;
            String sub = slash >= 0 ? normCat.substring(slash + 1).trim() : "";

            String fileName = f.getName();
            int dot = fileName.lastIndexOf('.');
            String title = dot > 0 ? fileName.substring(0, dot).trim() : fileName;

            SQLiteDatabase db = catalogDb.getWritableDatabase();
            long existingId = -1;
            try (Cursor c = db.rawQuery("SELECT id FROM library_books WHERE lower_path=?", new String[] { lowerKey })) {
                if (c.moveToFirst()) existingId = c.getLong(0);
            }

            long bookId;
            if (existingId > 0) {
                bookId = existingId;
                if (!normCat.isEmpty()) {
                    catalogDb.updateBookMeta(bookId, null, null, normCat, null, null);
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
                cv.put("cover_path", "");
                cv.put("is_favorite", normCat.isEmpty() ? 0 : 1);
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
            call.resolve(out);
        });
    }

    @PluginMethod
    public void getSummary(PluginCall call) {
        runAsync(call, () -> call.resolve(catalogDb.getSummaryAndGroups()));
    }

    @PluginMethod
    public void getFacets(PluginCall call) {
        final String kind = call.getString("kind", "");
        runAsync(call, () -> call.resolve(catalogDb.getFacets(kind)));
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
        final String seriesFilter = call.getString("series", "");
        final String genreFilter = call.getString("genre", "");
        final String folderFilter = call.getString("folderPath", "");
        final int ratingFilter = call.getInt("rating", 0);
        final int limit = call.getInt("limit", 60);
        final int offset = call.getInt("offset", 0);

        runAsync(call, () -> call.resolve(
            catalogDb.queryBooks(
                tab, categoryPath, includeSubgroups, formatFilter, query, sortBy,
                authorFilter, seriesFilter, genreFilter, folderFilter, ratingFilter,
                limit, offset
            )
        ));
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
        final String categoryPath = data.has("categoryPath") && !data.isNull("categoryPath") ? data.getString("categoryPath") : null;
        final Boolean isFavorite = data.has("isFavorite") && !data.isNull("isFavorite") ? data.getBool("isFavorite") : null;
        final Boolean isPinned = data.has("isPinned") && !data.isNull("isPinned") ? data.getBool("isPinned") : null;

        runAsync(call, () -> call.resolve(
            catalogDb.updateBookMeta(id, title, author, categoryPath, isFavorite, isPinned)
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

        runAsync(call, () -> call.resolve(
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
        runAsync(call, () -> call.resolve(catalogDb.removeBookFromCatalog(id)));
    }

    @PluginMethod
    public void createGroup(PluginCall call) {
        final String path = call.getString("path", "");
        runAsync(call, () -> call.resolve(catalogDb.createGroup(path)));
    }

    @PluginMethod
    public void renameGroup(PluginCall call) {
        final String oldPath = call.getString("oldPath", "");
        final String newPath = call.getString("newPath", "");
        runAsync(call, () -> call.resolve(catalogDb.renameGroup(oldPath, newPath)));
    }

    @PluginMethod
    public void deleteGroup(PluginCall call) {
        final String path = call.getString("path", "");
        runAsync(call, () -> call.resolve(catalogDb.deleteGroup(path)));
    }

    @PluginMethod
    public void removeFolder(PluginCall call) {
        final String path = call.getString("path", "");
        runAsync(call, () -> {
            SQLiteDatabase db = catalogDb.getWritableDatabase();
            int del = db.delete("library_folders", "path=?", new String[] { path });
            JSObject out = new JSObject();
            out.put("ok", del > 0);
            call.resolve(out);
        });
    }

    @PluginMethod
    public void clearCatalog(PluginCall call) {
        runAsync(call, () -> {
            engine.closeActivePdf();
            SQLiteDatabase db = catalogDb.getWritableDatabase();
            db.beginTransaction();
            try {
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

    // =========================================================================
    // CAPAS, PDF E EPUB (SOMENTE LEITURA)
    // =========================================================================

    @PluginMethod
    public void getCover(PluginCall call) {
        final String path = call.getString("path", "");
        final String format = call.getString("format", "");
        final String coverPath = call.getString("coverPath", "");
        final int maxWidth = call.getInt("maxWidth", 220);

        runAsync(call, () -> call.resolve(
            engine.renderCoverThumbnail(path, format, coverPath, maxWidth)
        ));
    }

    @PluginMethod
    public void openPdf(PluginCall call) {
        final String path = call.getString("path", "");
        runAsync(call, () -> {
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

        runAsync(call, () -> {
            try {
                call.resolve(engine.renderPdfPage(path, pageIndex, maxWidth, quality));
            } catch (Exception e) {
                call.reject(e.getMessage() != null ? e.getMessage() : "Falha ao renderizar página do PDF.");
            }
        });
    }

    @PluginMethod
    public void closePdf(PluginCall call) {
        runAsync(call, () -> {
            engine.closeActivePdf();
            JSObject out = new JSObject();
            out.put("ok", true);
            call.resolve(out);
        });
    }

    @PluginMethod
    public void openEpub(PluginCall call) {
        final String path = call.getString("path", "");
        runAsync(call, () -> {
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

        runAsync(call, () -> {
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

        runAsync(call, () -> {
            try {
                call.resolve(engine.searchInEpub(path, query, maxResults));
            } catch (Exception e) {
                call.reject(e.getMessage() != null ? e.getMessage() : "Falha ao pesquisar no EPUB.");
            }
        });
    }
}

// FIM LibraryReaderPlugin.java

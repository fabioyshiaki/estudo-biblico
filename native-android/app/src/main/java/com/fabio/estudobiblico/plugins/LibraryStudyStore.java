package com.fabio.estudobiblico.plugins;

import android.content.ContentValues;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;

import org.json.JSONArray;
import org.json.JSONObject;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.text.Normalizer;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.UUID;

/**
 * Camada modular da Biblioteca v6 (armazenada dentro do mesmo estudo_biblico_library.db):
 * 1. library_book_toc        -> Sumário completo do livro (nativo PDF/EPUB, extraído por IA ou editado)
 * 2. library_book_bookmarks  -> Marcações pessoais separadas do sumário (com notas e cores) + destaques IA
 * 3. library_book_enrichment -> Metadados enriquecidos (idioma, edição, tradutor, ISBN, profundidade,
 *                               tradição/perspectiva, escopo bíblico, tags, resumo executivo e teses)
 * 4. library_book_search_fts -> Índice textual FTS5 (com fallback automático para FTS4 ou search_blob)
 */
public class LibraryStudyStore {

    private static volatile String cachedFtsMode = null; // "fts5" | "fts4" | "none"

    public static void createTables(SQLiteDatabase db) {
        db.execSQL(
            "CREATE TABLE IF NOT EXISTS library_book_toc (" +
            "id INTEGER PRIMARY KEY AUTOINCREMENT," +
            "book_id INTEGER NOT NULL," +
            "parent_id INTEGER DEFAULT 0," +
            "sort_order INTEGER DEFAULT 0," +
            "level INTEGER DEFAULT 0," +
            "title TEXT NOT NULL," +
            "page_number INTEGER DEFAULT 0," +
            "chapter_index INTEGER DEFAULT -1," +
            "fragment TEXT DEFAULT ''," +
            "chapter_summary TEXT DEFAULT ''," +
            "source TEXT DEFAULT 'native'," +
            "updated_at INTEGER DEFAULT 0" +
            ")"
        );

        db.execSQL(
            "CREATE TABLE IF NOT EXISTS library_book_bookmarks (" +
            "id INTEGER PRIMARY KEY AUTOINCREMENT," +
            "book_id INTEGER NOT NULL," +
            "page_number INTEGER DEFAULT 0," +
            "chapter_index INTEGER DEFAULT -1," +
            "label TEXT NOT NULL," +
            "note TEXT DEFAULT ''," +
            "color TEXT DEFAULT 'study'," +
            "kind TEXT DEFAULT 'user'," +
            "created_at INTEGER DEFAULT 0," +
            "updated_at INTEGER DEFAULT 0," +
            "sync_id TEXT DEFAULT ''" +
            ")"
        );
        ensureBookmarkSyncSchema(db);

        db.execSQL(
            "CREATE TABLE IF NOT EXISTS library_book_enrichment (" +
            "book_id INTEGER PRIMARY KEY," +
            "language TEXT DEFAULT ''," +
            "edition TEXT DEFAULT ''," +
            "translator TEXT DEFAULT ''," +
            "isbn TEXT DEFAULT ''," +
            "depth_level TEXT DEFAULT ''," +
            "perspective TEXT DEFAULT ''," +
            "bible_scope TEXT DEFAULT ''," +
            "tags TEXT DEFAULT ''," +
            "ai_summary TEXT DEFAULT ''," +
            "key_takeaways TEXT DEFAULT ''," +
            "search_blob TEXT DEFAULT ''," +
            "toc_extracted INTEGER DEFAULT 0," +
            "enriched_source TEXT DEFAULT ''," +
            "enriched_at INTEGER DEFAULT 0" +
            ")"
        );

        ensureFtsTable(db);
    }

    public static void createIndexes(SQLiteDatabase db) {
        db.execSQL("CREATE INDEX IF NOT EXISTS idx_lib_toc_book ON library_book_toc(book_id, sort_order)");
        db.execSQL("CREATE INDEX IF NOT EXISTS idx_lib_toc_page ON library_book_toc(book_id, page_number)");
        db.execSQL("CREATE INDEX IF NOT EXISTS idx_lib_bm_book ON library_book_bookmarks(book_id, page_number, chapter_index)");
        db.execSQL("CREATE INDEX IF NOT EXISTS idx_lib_bm_kind ON library_book_bookmarks(book_id, kind, color)");
        db.execSQL("CREATE INDEX IF NOT EXISTS idx_lib_enr_lang ON library_book_enrichment(language)");
        db.execSQL("CREATE INDEX IF NOT EXISTS idx_lib_enr_depth ON library_book_enrichment(depth_level)");
        db.execSQL("CREATE INDEX IF NOT EXISTS idx_lib_enr_persp ON library_book_enrichment(perspective)");
        db.execSQL("CREATE INDEX IF NOT EXISTS idx_lib_enr_at ON library_book_enrichment(enriched_at DESC)");
    }

    private static String ensureFtsTable(SQLiteDatabase db) {
        if (cachedFtsMode != null) return cachedFtsMode;
        try {
            db.execSQL(
                "CREATE VIRTUAL TABLE IF NOT EXISTS library_book_search_fts USING fts5(" +
                "book_id UNINDEXED, content)"
            );
            cachedFtsMode = "fts5";
            return cachedFtsMode;
        } catch (Exception ignoredFts5) {
        }
        try {
            db.execSQL(
                "CREATE VIRTUAL TABLE IF NOT EXISTS library_book_search_fts USING fts4(" +
                "book_id, content, tokenize=unicode61)"
            );
            cachedFtsMode = "fts4";
            return cachedFtsMode;
        } catch (Exception ignoredFts4) {
            cachedFtsMode = "none";
            return cachedFtsMode;
        }
    }

    /**
     * Contagem pontual (indexada por book_id) do que seria removido junto
     * com o livro: [marcações, entradas de sumário]. Usada nas confirmações
     * de reverter/excluir para avisar antes, sem varrer o catálogo.
     */
    public static int[] countBookStudyData(SQLiteDatabase db, long bookId) {
        int[] counts = new int[] { 0, 0 };
        String[] arg = new String[] { String.valueOf(bookId) };
        try (Cursor c = db.rawQuery(
            "SELECT COUNT(*) FROM library_book_bookmarks WHERE book_id=?", arg
        )) {
            if (c.moveToFirst()) counts[0] = c.getInt(0);
        } catch (Exception ignored) {
        }
        try (Cursor c = db.rawQuery(
            "SELECT COUNT(*) FROM library_book_toc WHERE book_id=?", arg
        )) {
            if (c.moveToFirst()) counts[1] = c.getInt(0);
        } catch (Exception ignored) {
        }
        return counts;
    }

    public static void deleteBookStudyData(SQLiteDatabase db, long bookId) {
        String[] arg = new String[] { String.valueOf(bookId) };
        db.delete("library_book_toc", "book_id=?", arg);
        db.delete("library_book_bookmarks", "book_id=?", arg);
        db.delete("library_book_enrichment", "book_id=?", arg);
        deleteFtsRow(db, bookId);
    }

    public static void clearAllStudyData(SQLiteDatabase db) {
        db.delete("library_book_toc", null, null);
        db.delete("library_book_bookmarks", null, null);
        db.delete("library_book_enrichment", null, null);
        if (!"none".equals(ensureFtsTable(db))) {
            try {
                db.delete("library_book_search_fts", null, null);
            } catch (Exception ignored) {
            }
        }
    }

    public static int[] getStudySummaryCounts(SQLiteDatabase db) {
        int enrichedCount = 0;
        int tocBooksCount = 0;
        int bookmarksCount = 0;
        try (Cursor c = db.rawQuery("SELECT COUNT(*) FROM library_book_enrichment WHERE enriched_at > 0", null)) {
            if (c.moveToFirst()) enrichedCount = c.getInt(0);
        } catch (Exception ignored) {}
        try (Cursor c = db.rawQuery("SELECT COUNT(DISTINCT book_id) FROM library_book_toc", null)) {
            if (c.moveToFirst()) tocBooksCount = c.getInt(0);
        } catch (Exception ignored) {}
        try (Cursor c = db.rawQuery("SELECT COUNT(*) FROM library_book_bookmarks", null)) {
            if (c.moveToFirst()) bookmarksCount = c.getInt(0);
        } catch (Exception ignored) {}
        return new int[] { enrichedCount, tocBooksCount, bookmarksCount };
    }

    // =========================================================================
    // 1. SUMÁRIO COMPLETO (library_book_toc)
    // =========================================================================

    public static JSObject getBookToc(SQLiteDatabase db, long bookId) {
        JSArray items = new JSArray();
        try (Cursor c = db.rawQuery(
            "SELECT id, book_id, parent_id, sort_order, level, title, page_number, chapter_index, " +
            "fragment, chapter_summary, source, updated_at " +
            "FROM library_book_toc WHERE book_id=? ORDER BY sort_order ASC, id ASC",
            new String[] { String.valueOf(bookId) }
        )) {
            while (c.moveToNext()) {
                items.put(readTocRow(c));
            }
        }

        JSObject out = new JSObject();
        out.put("ok", true);
        out.put("bookId", bookId);
        out.put("count", items.length());
        out.put("items", items);
        return out;
    }

    public static JSObject replaceBookToc(
        SQLiteDatabase db,
        long bookId,
        JSONArray rawItems,
        String defaultSource,
        boolean preserveUserEntries
    ) {
        String src = normalizeTocSource(defaultSource);
        long now = System.currentTimeMillis();
        int inserted = 0;

        db.beginTransaction();
        try {
            if (preserveUserEntries) {
                db.delete("library_book_toc", "book_id=? AND source != 'user'", new String[] { String.valueOf(bookId) });
            } else {
                db.delete("library_book_toc", "book_id=?", new String[] { String.valueOf(bookId) });
            }

            if (rawItems != null) {
                for (int i = 0; i < rawItems.length(); i++) {
                    JSONObject obj = rawItems.optJSONObject(i);
                    if (obj == null) continue;
                    String title = cleanText(obj.optString("title", ""), 260);
                    if (title.isEmpty()) continue;

                    int level = Math.max(0, Math.min(4, obj.optInt("level", 0)));
                    int pageNum = Math.max(0, obj.optInt("pageNumber", 0));
                    int chIdx = obj.has("chapterIndex") ? obj.optInt("chapterIndex", -1) : -1;
                    String frag = cleanText(obj.optString("fragment", ""), 140);
                    String summary = cleanText(obj.optString("chapterSummary", ""), 600);
                    String itemSrc = obj.has("source") && !obj.optString("source", "").trim().isEmpty()
                        ? normalizeTocSource(obj.optString("source", src))
                        : src;

                    ContentValues cv = new ContentValues();
                    cv.put("book_id", bookId);
                    cv.put("parent_id", Math.max(0, obj.optInt("parentId", 0)));
                    cv.put("sort_order", i);
                    cv.put("level", level);
                    cv.put("title", title);
                    cv.put("page_number", pageNum);
                    cv.put("chapter_index", chIdx);
                    cv.put("fragment", frag);
                    cv.put("chapter_summary", summary);
                    cv.put("source", itemSrc);
                    cv.put("updated_at", now);
                    db.insert("library_book_toc", null, cv);
                    inserted++;
                }
            }

            if (inserted > 0) {
                ContentValues enr = new ContentValues();
                enr.put("book_id", bookId);
                enr.put("toc_extracted", 1);
                db.insertWithOnConflict("library_book_enrichment", null, enr, SQLiteDatabase.CONFLICT_IGNORE);
                ContentValues upd = new ContentValues();
                upd.put("toc_extracted", 1);
                db.update("library_book_enrichment", upd, "book_id=?", new String[] { String.valueOf(bookId) });
            }

            rebuildSearchBlobForBook(db, bookId);
            db.setTransactionSuccessful();
        } finally {
            db.endTransaction();
        }

        JSObject out = getBookToc(db, bookId);
        out.put("inserted", inserted);
        return out;
    }

    public static JSObject upsertTocEntry(
        SQLiteDatabase db,
        long bookId,
        long entryId,
        int level,
        String title,
        int pageNumber,
        int chapterIndex,
        String fragment,
        String chapterSummary,
        String source
    ) {
        String cleanTitle = cleanText(title, 260);
        if (cleanTitle.isEmpty()) {
            JSObject err = new JSObject();
            err.put("ok", false);
            return err;
        }

        long now = System.currentTimeMillis();
        ContentValues cv = new ContentValues();
        cv.put("level", Math.max(0, Math.min(4, level)));
        cv.put("title", cleanTitle);
        cv.put("page_number", Math.max(0, pageNumber));
        cv.put("chapter_index", chapterIndex);
        cv.put("fragment", cleanText(fragment, 140));
        cv.put("chapter_summary", cleanText(chapterSummary, 600));
        cv.put("source", normalizeTocSource(source));
        cv.put("updated_at", now);

        long finalId = entryId;
        if (entryId > 0) {
            db.update("library_book_toc", cv, "id=? AND book_id=?", new String[] {
                String.valueOf(entryId), String.valueOf(bookId)
            });
        } else {
            int nextSort = 0;
            try (Cursor c = db.rawQuery(
                "SELECT MAX(sort_order) FROM library_book_toc WHERE book_id=?",
                new String[] { String.valueOf(bookId) }
            )) {
                if (c.moveToFirst() && !c.isNull(0)) nextSort = c.getInt(0) + 1;
            }
            cv.put("book_id", bookId);
            cv.put("parent_id", 0);
            cv.put("sort_order", nextSort);
            finalId = db.insert("library_book_toc", null, cv);
        }

        rebuildSearchBlobForBook(db, bookId);

        JSObject out = new JSObject();
        out.put("ok", finalId > 0);
        out.put("id", finalId);
        return out;
    }

    public static JSObject deleteTocEntry(SQLiteDatabase db, long entryId) {
        long bookId = 0;
        try (Cursor c = db.rawQuery("SELECT book_id FROM library_book_toc WHERE id=?", new String[] { String.valueOf(entryId) })) {
            if (c.moveToFirst()) bookId = c.getLong(0);
        }
        int del = db.delete("library_book_toc", "id=?", new String[] { String.valueOf(entryId) });
        if (bookId > 0) rebuildSearchBlobForBook(db, bookId);
        JSObject out = new JSObject();
        out.put("ok", del > 0);
        return out;
    }

    private static JSObject readTocRow(Cursor c) {
        JSObject obj = new JSObject();
        obj.put("id", c.getLong(0));
        obj.put("bookId", c.getLong(1));
        obj.put("parentId", c.getLong(2));
        obj.put("sortOrder", c.getInt(3));
        obj.put("level", c.getInt(4));
        obj.put("title", c.getString(5));
        obj.put("pageNumber", c.getInt(6));
        obj.put("chapterIndex", c.getInt(7));
        obj.put("fragment", c.isNull(8) ? "" : c.getString(8));
        obj.put("chapterSummary", c.isNull(9) ? "" : c.getString(9));
        obj.put("source", c.isNull(10) ? "native" : c.getString(10));
        obj.put("updatedAt", c.getLong(11));
        return obj;
    }

    // =========================================================================
    // 2. MARCAÇÕES SEPARADAS (library_book_bookmarks)
    // =========================================================================

    public static JSObject getBookBookmarks(SQLiteDatabase db, long bookId, String kindFilter, String colorFilter) {
        if (db != null && db.isOpen() && !db.isReadOnly()) {
            ensureBookmarkSyncSchema(db);
            applyPendingBookmarks(db);
        }
        StringBuilder sql = new StringBuilder(
            "SELECT id, book_id, page_number, chapter_index, label, note, color, kind, created_at, updated_at " +
            "FROM library_book_bookmarks WHERE book_id=?"
        );
        List<String> args = new ArrayList<>();
        args.add(String.valueOf(bookId));

        String k = kindFilter == null ? "" : kindFilter.trim().toLowerCase(Locale.ROOT);
        if ("user".equals(k) || "ai_highlight".equals(k)) {
            sql.append(" AND kind=?");
            args.add(k);
        }

        String col = colorFilter == null ? "" : colorFilter.trim().toLowerCase(Locale.ROOT);
        if ("study".equals(col) || "sermon".equals(col) || "question".equals(col) || "quote".equals(col)) {
            sql.append(" AND color=?");
            args.add(col);
        }

        sql.append(" ORDER BY CASE WHEN page_number > 0 THEN page_number ELSE chapter_index END ASC, created_at DESC");

        JSArray items = new JSArray();
        try (Cursor c = db.rawQuery(sql.toString(), args.toArray(new String[0]))) {
            while (c.moveToNext()) {
                items.put(readBookmarkRow(c));
            }
        }

        JSObject out = new JSObject();
        out.put("ok", true);
        out.put("bookId", bookId);
        out.put("count", items.length());
        out.put("items", items);
        return out;
    }

    public static JSObject saveBookBookmark(
        SQLiteDatabase db,
        long bookId,
        long bookmarkId,
        int pageNumber,
        int chapterIndex,
        String label,
        String note,
        String color,
        String kind
    ) {
        String cleanLabel = cleanText(label, 220);
        if (cleanLabel.isEmpty()) {
            cleanLabel = pageNumber > 0
                ? ("Página " + pageNumber)
                : ("Capítulo " + (Math.max(0, chapterIndex) + 1));
        }
        String cleanNote = cleanText(note, 2000);
        String normColor = normalizeBookmarkColor(color);
        String normKind = "ai_highlight".equalsIgnoreCase(safeStr(kind)) ? "ai_highlight" : "user";
        ensureBookmarkSyncSchema(db);
        long now = System.currentTimeMillis();

        ContentValues cv = new ContentValues();
        cv.put("page_number", Math.max(0, pageNumber));
        cv.put("chapter_index", chapterIndex);
        cv.put("label", cleanLabel);
        cv.put("note", cleanNote);
        cv.put("color", normColor);
        cv.put("kind", normKind);
        cv.put("updated_at", now);

        long finalId = bookmarkId;
        if (bookmarkId > 0) {
            db.update("library_book_bookmarks", cv, "id=? AND book_id=?", new String[] {
                String.valueOf(bookmarkId), String.valueOf(bookId)
            });
        } else {
            cv.put("book_id", bookId);
            cv.put("created_at", now);
            cv.put("sync_id", "libbm-" + UUID.randomUUID().toString());
            finalId = db.insert("library_book_bookmarks", null, cv);
        }
        if (finalId > 0) ensureBookmarkSyncIds(db);

        JSObject item = null;
        try (Cursor c = db.rawQuery(
            "SELECT id, book_id, page_number, chapter_index, label, note, color, kind, created_at, updated_at " +
            "FROM library_book_bookmarks WHERE id=?",
            new String[] { String.valueOf(finalId) }
        )) {
            if (c.moveToFirst()) item = readBookmarkRow(c);
        }

        JSObject out = new JSObject();
        out.put("ok", finalId > 0);
        out.put("id", finalId);
        if (item != null) out.put("item", item);
        return out;
    }

    public static JSObject deleteBookBookmark(SQLiteDatabase db, long bookmarkId) {
        ensureBookmarkSyncSchema(db);
        ensureBookmarkSyncIds(db);
        String syncId = "";
        try (Cursor c = db.rawQuery(
            "SELECT sync_id FROM library_book_bookmarks WHERE id=?",
            new String[] { String.valueOf(bookmarkId) }
        )) {
            if (c.moveToFirst() && !c.isNull(0)) syncId = c.getString(0);
        } catch (Exception ignored) {
        }
        int del = db.delete("library_book_bookmarks", "id=?", new String[] { String.valueOf(bookmarkId) });
        if (del > 0 && syncId != null && !syncId.trim().isEmpty()) {
            // S12: apagar num aparelho não ressuscita no outro (lápide).
            upsertBookmarkTombstone(db, syncId.trim(), System.currentTimeMillis());
            db.delete("library_bookmark_sync_pending", "sync_id=?", new String[] { syncId.trim() });
        }
        JSObject out = new JSObject();
        out.put("ok", del > 0);
        return out;
    }

    // =========================================================================
    // S12 — SINCRONIZAÇÃO DAS MARCAÇÕES DA BIBLIOTECA ENTRE APARELHOS
    // Decisão do Fabio (23/12/2026): sincronizar com identidade e lápide,
    // em vez de marcação presa ao aparelho. A identidade da marcação é o
    // sync_id (UUID nas novas; nas antigas, derivado do conteúdo + livro,
    // para a mesma marcação legada convergir nos dois aparelhos). A
    // identidade do livro NÃO é o book_id local: viaja nome do arquivo,
    // tamanho, formato, título e autor, e o outro aparelho só liga a
    // marcação quando o livro casa sem ambiguidade; sem casar, ela fica
    // pendente preservada (e continua viajando) até o livro aparecer.
    // =========================================================================

    public static void ensureBookmarkSyncSchema(SQLiteDatabase db) {
        if (db == null || !db.isOpen() || db.isReadOnly()) return;
        try {
            boolean hasSyncId = false;
            try (Cursor c = db.rawQuery("PRAGMA table_info(library_book_bookmarks)", null)) {
                while (c.moveToNext()) {
                    if ("sync_id".equalsIgnoreCase(c.getString(1))) hasSyncId = true;
                }
            }
            if (!hasSyncId) {
                db.execSQL("ALTER TABLE library_book_bookmarks ADD COLUMN sync_id TEXT DEFAULT ''");
            }
            db.execSQL(
                "CREATE TABLE IF NOT EXISTS library_bookmark_tombstones (" +
                "sync_id TEXT PRIMARY KEY," +
                "deleted_at INTEGER DEFAULT 0" +
                ")"
            );
            db.execSQL(
                "CREATE TABLE IF NOT EXISTS library_bookmark_sync_pending (" +
                "sync_id TEXT PRIMARY KEY," +
                "payload TEXT NOT NULL," +
                "updated_at INTEGER DEFAULT 0" +
                ")"
            );
            db.execSQL("CREATE INDEX IF NOT EXISTS idx_lib_bm_sync ON library_book_bookmarks(sync_id)");
        } catch (Exception ignored) {
        }
    }

    private static String bookIdentityKey(String fileName, long fileSize, String format, String title, String author) {
        return safeStr(fileName).trim().toLowerCase(Locale.ROOT) + "|" + fileSize + "|" +
            safeStr(format).trim().toLowerCase(Locale.ROOT) + "|" +
            safeStr(title).trim().toLowerCase(Locale.ROOT) + "|" +
            safeStr(author).trim().toLowerCase(Locale.ROOT);
    }

    private static String legacyBookmarkSyncId(String bookKey, int page, int chapter, String label,
                                               String note, String color, String kind, long createdAt) {
        String raw = bookKey + "|" + page + "|" + chapter + "|" + safeStr(label) + "|" +
            safeStr(note) + "|" + safeStr(color) + "|" + safeStr(kind) + "|" + createdAt;
        try {
            byte[] digest = MessageDigest.getInstance("SHA-256")
                .digest(raw.getBytes(StandardCharsets.UTF_8));
            StringBuilder hex = new StringBuilder("libbm-");
            for (int i = 0; i < 16 && i < digest.length; i++) {
                hex.append(String.format(Locale.ROOT, "%02x", digest[i]));
            }
            return hex.toString();
        } catch (Exception err) {
            return "libbm-" + Integer.toHexString(raw.hashCode());
        }
    }

    private static boolean syncIdTaken(SQLiteDatabase db, String syncId, long exceptId) {
        try (Cursor c = db.rawQuery(
            "SELECT COUNT(*) FROM library_book_bookmarks WHERE sync_id=? AND id<>?",
            new String[] { syncId, String.valueOf(exceptId) }
        )) {
            return c.moveToFirst() && c.getInt(0) > 0;
        } catch (Exception ignored) {
            return false;
        }
    }

    private static void ensureBookmarkSyncIds(SQLiteDatabase db) {
        List<Object[]> pending = new ArrayList<>();
        try (Cursor c = db.rawQuery(
            "SELECT m.id, m.page_number, m.chapter_index, m.label, m.note, m.color, m.kind, m.created_at, " +
            "b.file_name, IFNULL(b.file_size,0), b.format, b.title, b.author " +
            "FROM library_book_bookmarks m LEFT JOIN library_books b ON b.id = m.book_id " +
            "WHERE m.sync_id IS NULL OR m.sync_id=''",
            null
        )) {
            while (c.moveToNext()) {
                String bookKey = bookIdentityKey(
                    c.isNull(8) ? "" : c.getString(8), c.getLong(9),
                    c.isNull(10) ? "" : c.getString(10),
                    c.isNull(11) ? "" : c.getString(11),
                    c.isNull(12) ? "" : c.getString(12)
                );
                pending.add(new Object[] {
                    c.getLong(0),
                    legacyBookmarkSyncId(bookKey, c.getInt(1), c.getInt(2),
                        c.isNull(3) ? "" : c.getString(3), c.isNull(4) ? "" : c.getString(4),
                        c.isNull(5) ? "" : c.getString(5), c.isNull(6) ? "" : c.getString(6),
                        c.getLong(7))
                });
            }
        } catch (Exception ignored) {
            return;
        }
        for (Object[] row : pending) {
            long id = (Long) row[0];
            String base = (String) row[1];
            String syncId = base;
            int suffix = 2;
            while (syncIdTaken(db, syncId, id)) {
                syncId = base + "-" + suffix;
                suffix++;
            }
            ContentValues cv = new ContentValues();
            cv.put("sync_id", syncId);
            db.update("library_book_bookmarks", cv, "id=?", new String[] { String.valueOf(id) });
        }
    }

    private static void upsertBookmarkTombstone(SQLiteDatabase db, String syncId, long deletedAt) {
        long current = 0;
        try (Cursor c = db.rawQuery(
            "SELECT deleted_at FROM library_bookmark_tombstones WHERE sync_id=?",
            new String[] { syncId }
        )) {
            if (c.moveToFirst()) current = c.getLong(0);
        } catch (Exception ignored) {
        }
        if (deletedAt <= current) return;
        ContentValues cv = new ContentValues();
        cv.put("sync_id", syncId);
        cv.put("deleted_at", deletedAt);
        db.insertWithOnConflict("library_bookmark_tombstones", null, cv,
            SQLiteDatabase.CONFLICT_REPLACE);
    }

    private static long bookmarkTombstoneAt(SQLiteDatabase db, String syncId) {
        try (Cursor c = db.rawQuery(
            "SELECT deleted_at FROM library_bookmark_tombstones WHERE sync_id=?",
            new String[] { syncId }
        )) {
            if (c.moveToFirst()) return c.getLong(0);
        } catch (Exception ignored) {
        }
        return 0;
    }

    /** Livro do outro aparelho -> book_id local, só sem ambiguidade. */
    private static long resolveSyncBookId(SQLiteDatabase db, JSONObject book) {
        if (book == null) return 0;
        String fileName = book.optString("fileName", "").trim().toLowerCase(Locale.ROOT);
        long fileSize = book.optLong("fileSize", 0);
        String format = book.optString("format", "").trim().toLowerCase(Locale.ROOT);
        String title = book.optString("title", "").trim().toLowerCase(Locale.ROOT);
        String author = book.optString("author", "").trim().toLowerCase(Locale.ROOT);
        String[][] attempts = new String[][] {
            { "lower(file_name)=? AND IFNULL(file_size,0)=?", fileName, String.valueOf(fileSize) },
            { "lower(file_name)=?", fileName, null },
            { "lower(title)=? AND lower(IFNULL(author,''))=? AND lower(format)=?", title, author }
        };
        for (int i = 0; i < attempts.length; i++) {
            if (i < 2 && fileName.isEmpty()) continue;
            if (i == 0 && fileSize <= 0) continue;
            if (i == 2 && (title.isEmpty() || format.isEmpty())) continue;
            List<String> args = new ArrayList<>();
            args.add(attempts[i][1]);
            if (i == 0) args.add(attempts[i][2]);
            if (i == 2) { args.add(author); args.add(format); }
            List<Long> ids = new ArrayList<>();
            try (Cursor c = db.rawQuery(
                "SELECT id FROM library_books WHERE " + attempts[i][0] + " LIMIT 3",
                args.toArray(new String[0])
            )) {
                while (c.moveToNext()) ids.add(c.getLong(0));
            } catch (Exception ignored) {
            }
            if (ids.size() == 1) return ids.get(0);
            if (ids.size() > 1 && i == 0) return 0; // ambíguo: pendente, nunca no livro errado
        }
        return 0;
    }

    private static int applyPendingBookmarks(SQLiteDatabase db) {
        List<String[]> rows = new ArrayList<>();
        try (Cursor c = db.rawQuery(
            "SELECT sync_id, payload, updated_at FROM library_bookmark_sync_pending", null
        )) {
            while (c.moveToNext()) {
                rows.add(new String[] { c.getString(0), c.getString(1), String.valueOf(c.getLong(2)) });
            }
        } catch (Exception ignored) {
            return 0;
        }
        int applied = 0;
        for (String[] row : rows) {
            try {
                JSONObject item = new JSONObject(row[1]);
                if (bookmarkTombstoneAt(db, row[0]) >= item.optLong("updatedAt", 0)) {
                    db.delete("library_bookmark_sync_pending", "sync_id=?", new String[] { row[0] });
                    continue;
                }
                long bookId = resolveSyncBookId(db, item.optJSONObject("book"));
                if (bookId <= 0) continue;
                if (insertOrUpdateSyncedBookmark(db, bookId, item)) applied++;
                db.delete("library_bookmark_sync_pending", "sync_id=?", new String[] { row[0] });
            } catch (Exception ignored) {
            }
        }
        return applied;
    }

    private static boolean insertOrUpdateSyncedBookmark(SQLiteDatabase db, long bookId, JSONObject item) {
        String syncId = item.optString("syncId", "").trim();
        if (syncId.isEmpty()) return false;
        long updatedAt = item.optLong("updatedAt", 0);
        long existingId = 0;
        long existingUpdated = -1;
        try (Cursor c = db.rawQuery(
            "SELECT id, updated_at FROM library_book_bookmarks WHERE sync_id=?",
            new String[] { syncId }
        )) {
            if (c.moveToFirst()) {
                existingId = c.getLong(0);
                existingUpdated = c.getLong(1);
            }
        } catch (Exception ignored) {
        }
        if (existingId > 0 && updatedAt <= existingUpdated) return false;
        ContentValues cv = new ContentValues();
        cv.put("book_id", bookId);
        cv.put("page_number", Math.max(0, item.optInt("pageNumber", 0)));
        cv.put("chapter_index", item.optInt("chapterIndex", -1));
        cv.put("label", cleanText(item.optString("label", ""), 220));
        cv.put("note", cleanText(item.optString("note", ""), 2000));
        cv.put("color", normalizeBookmarkColor(item.optString("color", "study")));
        cv.put("kind", "ai_highlight".equalsIgnoreCase(item.optString("kind", ""))
            ? "ai_highlight" : "user");
        cv.put("created_at", item.optLong("createdAt", updatedAt));
        cv.put("updated_at", updatedAt > 0 ? updatedAt : System.currentTimeMillis());
        cv.put("sync_id", syncId);
        if (existingId > 0) {
            return db.update("library_book_bookmarks", cv, "id=?",
                new String[] { String.valueOf(existingId) }) > 0;
        }
        return db.insert("library_book_bookmarks", null, cv) > 0;
    }

    public static JSObject exportBookmarksSync(SQLiteDatabase db) {
        ensureBookmarkSyncSchema(db);
        ensureBookmarkSyncIds(db);
        applyPendingBookmarks(db);
        JSArray items = new JSArray();
        try (Cursor c = db.rawQuery(
            "SELECT m.sync_id, m.page_number, m.chapter_index, m.label, m.note, m.color, m.kind, " +
            "m.created_at, m.updated_at, b.file_name, IFNULL(b.file_size,0), b.format, b.title, b.author " +
            "FROM library_book_bookmarks m JOIN library_books b ON b.id = m.book_id " +
            "WHERE m.sync_id IS NOT NULL AND m.sync_id<>''",
            null
        )) {
            while (c.moveToNext()) {
                JSObject book = new JSObject();
                book.put("fileName", c.isNull(9) ? "" : c.getString(9));
                book.put("fileSize", c.getLong(10));
                book.put("format", c.isNull(11) ? "" : c.getString(11));
                book.put("title", c.isNull(12) ? "" : c.getString(12));
                book.put("author", c.isNull(13) ? "" : c.getString(13));
                JSObject item = new JSObject();
                item.put("syncId", c.getString(0));
                item.put("pageNumber", c.getInt(1));
                item.put("chapterIndex", c.getInt(2));
                item.put("label", c.isNull(3) ? "" : c.getString(3));
                item.put("note", c.isNull(4) ? "" : c.getString(4));
                item.put("color", c.isNull(5) ? "study" : c.getString(5));
                item.put("kind", c.isNull(6) ? "user" : c.getString(6));
                item.put("createdAt", c.getLong(7));
                item.put("updatedAt", c.getLong(8));
                item.put("book", book);
                items.put(item);
            }
        } catch (Exception ignored) {
        }
        // Pendentes (livro ainda não neste aparelho) continuam viajando,
        // para a rodada do outro aparelho não apagar o que não coube aqui.
        int pendingCount = 0;
        try (Cursor c = db.rawQuery(
            "SELECT payload FROM library_bookmark_sync_pending", null
        )) {
            while (c.moveToNext()) {
                try {
                    items.put(new JSONObject(c.getString(0)));
                    pendingCount++;
                } catch (Exception ignoredItem) {
                }
            }
        } catch (Exception ignored) {
        }
        JSArray tombstones = new JSArray();
        try (Cursor c = db.rawQuery(
            "SELECT sync_id, deleted_at FROM library_bookmark_tombstones", null
        )) {
            while (c.moveToNext()) {
                JSObject t = new JSObject();
                t.put("syncId", c.getString(0));
                t.put("deletedAt", c.getLong(1));
                tombstones.put(t);
            }
        } catch (Exception ignored) {
        }
        JSObject out = new JSObject();
        out.put("ok", true);
        out.put("schema", "go_bible_library_bookmarks_sync_v1");
        out.put("items", items);
        out.put("tombstones", tombstones);
        out.put("pendingCount", pendingCount);
        return out;
    }

    public static JSObject importBookmarksSync(SQLiteDatabase db, JSONArray rawItems, JSONArray rawTombstones) {
        ensureBookmarkSyncSchema(db);
        ensureBookmarkSyncIds(db);
        int applied = 0;
        int deleted = 0;
        int pending = 0;
        int skipped = 0;
        db.beginTransaction();
        try {
            if (rawTombstones != null) {
                for (int i = 0; i < rawTombstones.length(); i++) {
                    JSONObject t = rawTombstones.optJSONObject(i);
                    if (t == null) continue;
                    String syncId = t.optString("syncId", "").trim();
                    long deletedAt = t.optLong("deletedAt", 0);
                    if (syncId.isEmpty() || deletedAt <= 0) continue;
                    upsertBookmarkTombstone(db, syncId, deletedAt);
                    deleted += db.delete("library_book_bookmarks",
                        "sync_id=? AND updated_at<=?",
                        new String[] { syncId, String.valueOf(deletedAt) });
                    db.delete("library_bookmark_sync_pending",
                        "sync_id=? AND updated_at<=?",
                        new String[] { syncId, String.valueOf(deletedAt) });
                }
            }
            if (rawItems != null) {
                for (int i = 0; i < rawItems.length(); i++) {
                    JSONObject item = rawItems.optJSONObject(i);
                    if (item == null) { skipped++; continue; }
                    String syncId = item.optString("syncId", "").trim();
                    long updatedAt = item.optLong("updatedAt", 0);
                    if (syncId.isEmpty() || item.optString("label", "").trim().isEmpty()) {
                        skipped++;
                        continue;
                    }
                    long tombstoneAt = bookmarkTombstoneAt(db, syncId);
                    if (tombstoneAt >= updatedAt && tombstoneAt > 0) { skipped++; continue; }
                    if (tombstoneAt > 0) {
                        // Edição mais nova que a exclusão: a marcação vive.
                        db.delete("library_bookmark_tombstones", "sync_id=?",
                            new String[] { syncId });
                    }
                    long bookId = resolveSyncBookId(db, item.optJSONObject("book"));
                    if (bookId > 0) {
                        if (insertOrUpdateSyncedBookmark(db, bookId, item)) applied++;
                        else skipped++;
                        db.delete("library_bookmark_sync_pending", "sync_id=?",
                            new String[] { syncId });
                    } else {
                        long pendingUpdated = -1;
                        try (Cursor c = db.rawQuery(
                            "SELECT updated_at FROM library_bookmark_sync_pending WHERE sync_id=?",
                            new String[] { syncId }
                        )) {
                            if (c.moveToFirst()) pendingUpdated = c.getLong(0);
                        } catch (Exception ignored) {
                        }
                        if (updatedAt > pendingUpdated) {
                            ContentValues cv = new ContentValues();
                            cv.put("sync_id", syncId);
                            cv.put("payload", item.toString());
                            cv.put("updated_at", updatedAt);
                            db.insertWithOnConflict("library_bookmark_sync_pending", null, cv,
                                SQLiteDatabase.CONFLICT_REPLACE);
                        }
                        pending++;
                    }
                }
            }
            applied += applyPendingBookmarks(db);
            db.setTransactionSuccessful();
        } finally {
            db.endTransaction();
        }
        JSObject out = new JSObject();
        out.put("ok", true);
        out.put("applied", applied);
        out.put("deleted", deleted);
        out.put("pending", pending);
        out.put("skipped", skipped);
        return out;
    }

    private static JSObject readBookmarkRow(Cursor c) {
        JSObject obj = new JSObject();
        obj.put("id", c.getLong(0));
        obj.put("bookId", c.getLong(1));
        obj.put("pageNumber", c.getInt(2));
        obj.put("chapterIndex", c.getInt(3));
        obj.put("label", c.getString(4));
        obj.put("note", c.isNull(5) ? "" : c.getString(5));
        obj.put("color", c.isNull(6) ? "study" : c.getString(6));
        obj.put("kind", c.isNull(7) ? "user" : c.getString(7));
        obj.put("createdAt", c.getLong(8));
        obj.put("updatedAt", c.getLong(9));
        return obj;
    }

    // =========================================================================
    // 3. ENRIQUECIMENTO BIBLIOGRÁFICO + ÍNDICE FTS5/FTS4/SEARCH_BLOB
    // =========================================================================

    public static JSObject getBookEnrichment(SQLiteDatabase db, long bookId) {
        JSObject out = new JSObject();
        out.put("ok", true);
        out.put("bookId", bookId);
        out.put("exists", false);
        out.put("language", "");
        out.put("edition", "");
        out.put("translator", "");
        out.put("isbn", "");
        out.put("depthLevel", "");
        out.put("perspective", "");
        out.put("bibleScope", "");
        out.put("tags", "");
        out.put("aiSummary", "");
        out.put("keyTakeaways", "");
        out.put("tocExtracted", false);
        out.put("enrichedSource", "");
        out.put("enrichedAt", 0L);

        try (Cursor c = db.rawQuery(
            "SELECT language, edition, translator, isbn, depth_level, perspective, bible_scope, " +
            "tags, ai_summary, key_takeaways, toc_extracted, enriched_source, enriched_at " +
            "FROM library_book_enrichment WHERE book_id=?",
            new String[] { String.valueOf(bookId) }
        )) {
            if (c.moveToFirst()) {
                out.put("exists", true);
                out.put("language", safeCol(c, 0));
                out.put("edition", safeCol(c, 1));
                out.put("translator", safeCol(c, 2));
                out.put("isbn", safeCol(c, 3));
                out.put("depthLevel", safeCol(c, 4));
                out.put("perspective", safeCol(c, 5));
                out.put("bibleScope", safeCol(c, 6));
                out.put("tags", safeCol(c, 7));
                out.put("aiSummary", safeCol(c, 8));
                out.put("keyTakeaways", safeCol(c, 9));
                out.put("tocExtracted", c.getInt(10) == 1);
                out.put("enrichedSource", safeCol(c, 11));
                out.put("enrichedAt", c.getLong(12));
            }
        }

        int tocCount = 0;
        int bookmarkCount = 0;
        try (Cursor c = db.rawQuery("SELECT COUNT(*) FROM library_book_toc WHERE book_id=?", new String[] { String.valueOf(bookId) })) {
            if (c.moveToFirst()) tocCount = c.getInt(0);
        }
        try (Cursor c = db.rawQuery("SELECT COUNT(*) FROM library_book_bookmarks WHERE book_id=?", new String[] { String.valueOf(bookId) })) {
            if (c.moveToFirst()) bookmarkCount = c.getInt(0);
        }
        out.put("tocCount", tocCount);
        out.put("bookmarkCount", bookmarkCount);
        return out;
    }

    public static JSObject saveBookEnrichment(SQLiteDatabase db, long bookId, JSObject data) {
        if (bookId <= 0 || data == null) {
            JSObject err = new JSObject();
            err.put("ok", false);
            return err;
        }

        JSObject existing = getBookEnrichment(db, bookId);
        ContentValues cv = new ContentValues();
        cv.put("book_id", bookId);
        cv.put("language", data.has("language") ? cleanText(data.getString("language"), 40) : existing.getString("language"));
        cv.put("edition", data.has("edition") ? cleanText(data.getString("edition"), 80) : existing.getString("edition"));
        cv.put("translator", data.has("translator") ? cleanText(data.getString("translator"), 160) : existing.getString("translator"));
        cv.put("isbn", data.has("isbn") ? cleanText(data.getString("isbn"), 40) : existing.getString("isbn"));
        cv.put("depth_level", data.has("depthLevel") ? cleanText(data.getString("depthLevel"), 60) : existing.getString("depthLevel"));
        cv.put("perspective", data.has("perspective") ? cleanMultiValues(data.getString("perspective"), 160) : existing.getString("perspective"));
        cv.put("bible_scope", data.has("bibleScope") ? cleanMultiValues(data.getString("bibleScope"), 240) : existing.getString("bibleScope"));
        cv.put("tags", data.has("tags") ? cleanMultiValues(data.getString("tags"), 320) : existing.getString("tags"));
        cv.put("ai_summary", data.has("aiSummary") ? cleanLongText(data.getString("aiSummary"), 6000) : existing.getString("aiSummary"));
        cv.put("key_takeaways", data.has("keyTakeaways") ? cleanLongText(data.getString("keyTakeaways"), 4000) : existing.getString("keyTakeaways"));
        cv.put("toc_extracted", data.has("tocExtracted")
            ? (Boolean.TRUE.equals(data.getBool("tocExtracted")) ? 1 : 0)
            : (Boolean.TRUE.equals(existing.getBool("tocExtracted")) ? 1 : 0));

        String src = data.has("enrichedSource")
            ? safeStr(data.getString("enrichedSource")).toLowerCase(Locale.ROOT)
            : safeStr(existing.getString("enrichedSource"));
        if (!"ai".equals(src) && !"human".equals(src)) src = "ai";
        cv.put("enriched_source", src);
        cv.put("enriched_at", System.currentTimeMillis());

        db.insertWithOnConflict("library_book_enrichment", null, cv, SQLiteDatabase.CONFLICT_REPLACE);
        rebuildSearchBlobForBook(db, bookId);
        return getBookEnrichment(db, bookId);
    }

    public static void rebuildSearchBlobForBook(SQLiteDatabase db, long bookId) {
        StringBuilder sb = new StringBuilder();
        try (Cursor c = db.rawQuery(
            "SELECT title, author, book_genre, subject, publisher, pub_year, category_path, file_name " +
            "FROM library_books WHERE id=?",
            new String[] { String.valueOf(bookId) }
        )) {
            if (c.moveToFirst()) {
                appendPart(sb, safeCol(c, 0));
                appendPart(sb, safeCol(c, 1));
                appendPart(sb, safeCol(c, 2));
                appendPart(sb, safeCol(c, 3));
                appendPart(sb, safeCol(c, 4));
                int yr = c.isNull(5) ? 0 : c.getInt(5);
                if (yr > 0) appendPart(sb, String.valueOf(yr));
                appendPart(sb, safeCol(c, 6));
                appendPart(sb, safeCol(c, 7));
            }
        } catch (Exception ignored) {}

        boolean hasEnr = false;
        try (Cursor c = db.rawQuery(
            "SELECT language, edition, translator, isbn, depth_level, perspective, bible_scope, tags, ai_summary, key_takeaways " +
            "FROM library_book_enrichment WHERE book_id=?",
            new String[] { String.valueOf(bookId) }
        )) {
            if (c.moveToFirst()) {
                hasEnr = true;
                for (int i = 0; i < 10; i++) appendPart(sb, safeCol(c, i));
            }
        } catch (Exception ignored) {}

        try (Cursor c = db.rawQuery(
            "SELECT title, chapter_summary FROM library_book_toc WHERE book_id=? ORDER BY sort_order ASC LIMIT 120",
            new String[] { String.valueOf(bookId) }
        )) {
            while (c.moveToNext()) {
                appendPart(sb, safeCol(c, 0));
                appendPart(sb, safeCol(c, 1));
            }
        } catch (Exception ignored) {}

        String normalized = normalizeSearchText(sb.toString());
        if (hasEnr) {
            ContentValues cv = new ContentValues();
            cv.put("search_blob", normalized);
            db.update("library_book_enrichment", cv, "book_id=?", new String[] { String.valueOf(bookId) });
        }

        syncFtsRow(db, bookId, normalized);
    }

    private static void syncFtsRow(SQLiteDatabase db, long bookId, String normalizedContent) {
        if ("none".equals(ensureFtsTable(db))) return;
        try {
            deleteFtsRow(db, bookId);
            if (normalizedContent != null && !normalizedContent.isEmpty()) {
                ContentValues cv = new ContentValues();
                cv.put("book_id", bookId);
                cv.put("content", normalizedContent);
                db.insert("library_book_search_fts", null, cv);
            }
        } catch (Exception ignored) {
        }
    }

    private static void deleteFtsRow(SQLiteDatabase db, long bookId) {
        if ("none".equals(ensureFtsTable(db))) return;
        try {
            db.delete("library_book_search_fts", "book_id=?", new String[] { String.valueOf(bookId) });
        } catch (Exception ignored) {
        }
    }

    // =========================================================================
    // 4. BUSCA INTELIGENTE PARA INDICAÇÃO DE LIVROS (FTS5/FTS4 + FALLBACK)
    // =========================================================================

    public static JSObject searchEnrichedBooks(
        SQLiteDatabase db,
        String query,
        String bibleScope,
        String language,
        String depthLevel,
        String perspective,
        String tag,
        boolean onlyEnriched,
        int limit
    ) {
        int safeLimit = Math.max(1, Math.min(40, limit <= 0 ? 15 : limit));
        String normQ = normalizeSearchText(query);
        String[] tokens = normQ.isEmpty() ? new String[0] : normQ.split("\\s+");

        // 1. Tenta recuperar candidatos rapidamente via FTS quando houver consulta textual
        Set<Long> ftsMatchedIds = new LinkedHashSet<>();
        if (tokens.length > 0 && !"none".equals(ensureFtsTable(db))) {
            String ftsQuery = buildFtsMatchQuery(tokens);
            if (!ftsQuery.isEmpty()) {
                try (Cursor c = db.rawQuery(
                    "SELECT book_id FROM library_book_search_fts WHERE library_book_search_fts MATCH ? LIMIT 200",
                    new String[] { ftsQuery }
                )) {
                    while (c.moveToNext()) {
                        ftsMatchedIds.add(c.getLong(0));
                    }
                } catch (Exception ignored) {
                    ftsMatchedIds.clear();
                }
            }
        }

        StringBuilder where = new StringBuilder(
            " WHERE IFNULL(b.is_hidden, 0) = 0 " +
            // Original com versão corrigida não aparece nem para a IA.
            // NOT IN materializado (ver queryBooks): rápido mesmo sem índice.
            "AND b.lower_path NOT IN (SELECT IFNULL(corrected_from_lower_path, '') " +
            "FROM library_books " +
            "WHERE IFNULL(corrected_from_lower_path, '') <> '' " +
            "AND corrected_from_lower_path <> lower_path AND is_hidden = 0) "
        );
        List<String> args = new ArrayList<>();

        if (onlyEnriched) {
            where.append(" AND e.enriched_at > 0 ");
        }
        if (language != null && !language.trim().isEmpty()) {
            where.append(" AND LOWER(COALESCE(e.language, '')) LIKE ? ");
            args.add("%" + language.trim().toLowerCase(Locale.ROOT) + "%");
        }
        if (depthLevel != null && !depthLevel.trim().isEmpty()) {
            where.append(" AND LOWER(COALESCE(e.depth_level, '')) LIKE ? ");
            args.add("%" + depthLevel.trim().toLowerCase(Locale.ROOT) + "%");
        }
        if (perspective != null && !perspective.trim().isEmpty()) {
            where.append(" AND LOWER(COALESCE(e.perspective, '')) LIKE ? ");
            args.add("%" + perspective.trim().toLowerCase(Locale.ROOT) + "%");
        }
        if (bibleScope != null && !bibleScope.trim().isEmpty()) {
            String bs = "%" + bibleScope.trim() + "%";
            where.append(" AND (COALESCE(e.bible_scope, '') LIKE ? OR b.title LIKE ? OR b.subject LIKE ? OR COALESCE(e.tags, '') LIKE ?) ");
            args.add(bs);
            args.add(bs);
            args.add(bs);
            args.add(bs);
        }
        if (tag != null && !tag.trim().isEmpty()) {
            String tg = "%" + tag.trim() + "%";
            where.append(" AND (COALESCE(e.tags, '') LIKE ? OR b.book_genre LIKE ? OR b.subject LIKE ?) ");
            args.add(tg);
            args.add(tg);
            args.add(tg);
        }

        if (tokens.length > 0) {
            if (!ftsMatchedIds.isEmpty()) {
                StringBuilder inClause = new StringBuilder();
                for (Long idVal : ftsMatchedIds) {
                    if (inClause.length() > 0) inClause.append(',');
                    inClause.append(idVal);
                }
                where.append(" AND (b.id IN (").append(inClause).append(")");
                // Também inclui correspondência direta em livros ainda não enriquecidos
                where.append(" OR (");
                for (int i = 0; i < tokens.length; i++) {
                    if (i > 0) where.append(" AND ");
                    String like = "%" + tokens[i] + "%";
                    where.append("(b.title LIKE ? OR b.author LIKE ? OR b.book_genre LIKE ? OR b.subject LIKE ? OR b.category_path LIKE ?)");
                    args.add(like);
                    args.add(like);
                    args.add(like);
                    args.add(like);
                    args.add(like);
                }
                where.append(")) ");
            } else {
                for (String tok : tokens) {
                    if (tok.isEmpty()) continue;
                    String like = "%" + tok + "%";
                    where.append(
                        " AND (COALESCE(e.search_blob, '') LIKE ? OR b.title LIKE ? OR b.author LIKE ? " +
                        "OR b.book_genre LIKE ? OR b.subject LIKE ? OR b.publisher LIKE ? OR b.category_path LIKE ?) "
                    );
                    args.add(like);
                    args.add(like);
                    args.add(like);
                    args.add(like);
                    args.add(like);
                    args.add(like);
                    args.add(like);
                }
            }
        }

        String sql =
            "SELECT b.id, b.path, b.title, b.author, b.format, b.category_path, b.book_genre, b.subject, " +
            "b.publisher, b.pub_year, b.is_favorite, b.is_pinned, " +
            "COALESCE(e.language, ''), COALESCE(e.edition, ''), COALESCE(e.translator, ''), " +
            "COALESCE(e.depth_level, ''), COALESCE(e.perspective, ''), COALESCE(e.bible_scope, ''), " +
            "COALESCE(e.tags, ''), COALESCE(e.ai_summary, ''), COALESCE(e.key_takeaways, ''), " +
            "COALESCE(e.enriched_at, 0), " +
            "(SELECT COUNT(*) FROM library_book_toc t WHERE t.book_id = b.id) AS toc_cnt, " +
            "(SELECT COUNT(*) FROM library_book_bookmarks m WHERE m.book_id = b.id) AS bm_cnt " +
            "FROM library_books b " +
            "LEFT JOIN library_book_enrichment e ON e.book_id = b.id " +
            where +
            " ORDER BY CASE WHEN COALESCE(e.enriched_at, 0) > 0 THEN 0 ELSE 1 END ASC, " +
            "b.is_favorite DESC, b.is_pinned DESC, b.last_opened_at DESC, b.title_sort ASC, b.title COLLATE NOCASE ASC " +
            " LIMIT " + safeLimit;

        JSArray items = new JSArray();
        try (Cursor c = db.rawQuery(sql, args.toArray(new String[0]))) {
            while (c.moveToNext()) {
                long bid = c.getLong(0);
                JSObject row = new JSObject();
                row.put("id", bid);
                row.put("path", safeCol(c, 1));
                row.put("title", safeCol(c, 2));
                row.put("author", safeCol(c, 3));
                row.put("format", safeCol(c, 4));
                row.put("categoryPath", safeCol(c, 5));
                row.put("bookGenre", safeCol(c, 6));
                row.put("subject", safeCol(c, 7));
                row.put("publisher", safeCol(c, 8));
                row.put("pubYear", c.getInt(9));
                row.put("isFavorite", c.getInt(10) == 1);
                row.put("isPinned", c.getInt(11) == 1);
                row.put("language", safeCol(c, 12));
                row.put("edition", safeCol(c, 13));
                row.put("translator", safeCol(c, 14));
                row.put("depthLevel", safeCol(c, 15));
                row.put("perspective", safeCol(c, 16));
                row.put("bibleScope", safeCol(c, 17));
                row.put("tags", safeCol(c, 18));
                row.put("aiSummary", safeCol(c, 19));
                row.put("keyTakeaways", safeCol(c, 20));
                row.put("enrichedAt", c.getLong(21));
                row.put("tocCount", c.getInt(22));
                row.put("bookmarkCount", c.getInt(23));
                row.put("matchedChapters", findMatchingTocSnippets(db, bid, tokens));
                items.put(row);
            }
        }

        JSObject out = new JSObject();
        out.put("ok", true);
        out.put("ftsMode", ensureFtsTable(db));
        out.put("count", items.length());
        out.put("items", items);
        return out;
    }

    private static JSArray findMatchingTocSnippets(SQLiteDatabase db, long bookId, String[] tokens) {
        JSArray out = new JSArray();
        try (Cursor c = db.rawQuery(
            "SELECT title, page_number, chapter_index FROM library_book_toc WHERE book_id=? ORDER BY sort_order ASC LIMIT 120",
            new String[] { String.valueOf(bookId) }
        )) {
            while (c.moveToNext() && out.length() < 5) {
                String t = safeCol(c, 0);
                if (t.isEmpty()) continue;
                boolean matches = tokens.length == 0;
                if (!matches) {
                    String nt = normalizeSearchText(t);
                    for (String tok : tokens) {
                        if (tok.length() >= 3 && nt.contains(tok)) {
                            matches = true;
                            break;
                        }
                    }
                }
                if (matches) {
                    JSObject ch = new JSObject();
                    ch.put("title", t);
                    ch.put("pageNumber", c.getInt(1));
                    ch.put("chapterIndex", c.getInt(2));
                    out.put(ch);
                }
            }
        } catch (Exception ignored) {
        }
        return out;
    }

    // =========================================================================
    // UTILITÁRIOS DE NORMALIZAÇÃO
    // =========================================================================

    private static String buildFtsMatchQuery(String[] tokens) {
        StringBuilder sb = new StringBuilder();
        int count = 0;
        for (String raw : tokens) {
            String clean = raw.replaceAll("[^a-z0-9]", "");
            if (clean.length() < 2) continue;
            if (sb.length() > 0) sb.append(" AND ");
            sb.append(clean).append('*');
            if (++count >= 6) break;
        }
        return sb.toString();
    }

    private static String normalizeTocSource(String raw) {
        String s = safeStr(raw).toLowerCase(Locale.ROOT);
        if ("ai".equals(s) || "user".equals(s)) return s;
        return "native";
    }

    private static String normalizeBookmarkColor(String raw) {
        String s = safeStr(raw).toLowerCase(Locale.ROOT);
        if ("sermon".equals(s) || "question".equals(s) || "quote".equals(s)) return s;
        return "study";
    }

    private static String cleanText(String raw, int maxLen) {
        if (raw == null) return "";
        String s = raw.replaceAll("[\\r\\n\\t]+", " ").replaceAll("\\s+", " ").trim();
        return s.length() > maxLen ? s.substring(0, maxLen).trim() : s;
    }

    private static String cleanLongText(String raw, int maxLen) {
        if (raw == null) return "";
        String s = raw.replace("\r\n", "\n").replace('\r', '\n').trim();
        return s.length() > maxLen ? s.substring(0, maxLen).trim() : s;
    }

    private static String cleanMultiValues(String raw, int maxLen) {
        if (raw == null) return "";
        String[] parts = raw.split("[;,\\r\\n]+");
        List<String> list = new ArrayList<>();
        Set<String> seen = new HashSet<>();
        for (String p : parts) {
            String t = p.replaceAll("\\s+", " ").trim();
            if (!t.isEmpty() && seen.add(t.toLowerCase(Locale.ROOT))) {
                list.add(t);
            }
        }
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < list.size(); i++) {
            if (i > 0) sb.append("; ");
            sb.append(list.get(i));
        }
        String joined = sb.toString();
        return joined.length() > maxLen ? joined.substring(0, maxLen).trim() : joined;
    }

    private static String normalizeSearchText(String raw) {
        if (raw == null || raw.isEmpty()) return "";
        return Normalizer.normalize(raw, Normalizer.Form.NFD)
            .replaceAll("\\p{InCombiningDiacriticalMarks}+", "")
            .toLowerCase(Locale.ROOT)
            .replaceAll("[^a-z0-9\\s]+", " ")
            .replaceAll("\\s+", " ")
            .trim();
    }

    private static void appendPart(StringBuilder sb, String part) {
        if (part == null || part.trim().isEmpty()) return;
        if (sb.length() > 0) sb.append(' ');
        sb.append(part.trim());
    }

    private static String safeStr(String s) {
        return s == null ? "" : s.trim();
    }

    private static String safeCol(Cursor c, int idx) {
        return c.isNull(idx) ? "" : c.getString(idx);
    }
}

// FIM LibraryStudyStore.java

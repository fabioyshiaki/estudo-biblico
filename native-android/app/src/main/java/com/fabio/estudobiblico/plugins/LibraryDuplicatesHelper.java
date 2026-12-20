package com.fabio.estudobiblico.plugins;

import android.content.ContentValues;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;

import java.io.File;
import java.text.Normalizer;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

/**
 * Motor nativo de detecção de livros duplicados na Biblioteca:
 * 1. Verifica primeiro arquivos com tamanhos exatamente iguais em bytes (`bySize`).
 * 2. Verifica em seguida livros com nomes iguais (`byName`, por título ou nome de arquivo
 *    normalizado, excluindo grupos idênticos já listados em `bySize`).
 * - Backfill automático de `file_size` para registros catalogados antes da v7.
 * - Ignora livros já ocultados (`is_hidden = 1`).
 */
public final class LibraryDuplicatesHelper {

    private LibraryDuplicatesHelper() {}

    private static final String SELECT_DUP_COLS =
        "id, path, file_name, title, author, description, format, category_path, group_name, subgroup_name, " +
        "book_genre, subject, publisher, pub_year, cover_path, is_favorite, is_pinned, pinned_order, custom_sort, rating, " +
        "added_at, last_opened_at, current_page, total_pages, current_chapter, progress_pct, " +
        "meta_source, meta_updated_at, meta_ai_note, IFNULL(file_size, 0)";

    private static final class BookItem {
        long id;
        String path;
        String fileName;
        String title;
        String author;
        String description;
        String format;
        String categoryPath;
        String groupName;
        String subgroupName;
        String bookGenre;
        String subject;
        String publisher;
        int pubYear;
        String coverPath;
        boolean isFavorite;
        boolean isPinned;
        int pinnedOrder;
        int customSort;
        double rating;
        long addedAt;
        long lastOpenedAt;
        int currentPage;
        int totalPages;
        int currentChapter;
        double progressPct;
        String metaSource;
        long metaUpdatedAt;
        String metaAiNote;
        long fileSize;
        boolean exists;
        String folderPath;
        String normTitle;
        String normStem;

        int keepPriorityScore() {
            int score = 0;
            if (exists) score += 1000;
            if (isPinned) score += 200;
            if (isFavorite) score += 150;
            if (progressPct > 0 || lastOpenedAt > 0) score += 120;
            if ("human".equalsIgnoreCase(metaSource)) score += 80;
            else if ("ai".equalsIgnoreCase(metaSource)) score += 40;
            if (categoryPath != null && !categoryPath.isEmpty()) score += 30;
            if (author != null && !author.isEmpty()) score += 15;
            if (publisher != null && !publisher.isEmpty()) score += 10;
            return score;
        }

        JSObject toJson() {
            JSObject row = new JSObject();
            row.put("id", id);
            row.put("path", path);
            row.put("folderPath", folderPath);
            row.put("fileName", fileName);
            row.put("title", title);
            row.put("author", author);
            row.put("description", description);
            row.put("format", format);
            row.put("categoryPath", categoryPath);
            row.put("personalPath", categoryPath);
            row.put("groupName", groupName);
            row.put("subgroupName", subgroupName);
            row.put("bookGenre", bookGenre);
            row.put("subject", subject);
            row.put("publisher", publisher);
            row.put("pubYear", pubYear);
            row.put("coverPath", coverPath);
            row.put("isFavorite", isFavorite);
            row.put("isPinned", isPinned);
            row.put("pinnedOrder", pinnedOrder);
            row.put("customSort", customSort);
            row.put("rating", rating);
            row.put("addedAt", addedAt);
            row.put("lastOpenedAt", lastOpenedAt);
            row.put("currentPage", currentPage);
            row.put("totalPages", totalPages);
            row.put("currentChapter", currentChapter);
            row.put("progressPct", progressPct);
            row.put("metaSource", metaSource);
            row.put("metaUpdatedAt", metaUpdatedAt);
            row.put("metaAiNote", metaAiNote);
            row.put("fileSize", fileSize);
            row.put("exists", exists);
            return row;
        }
    }

    private static String stripExtension(String fileName) {
        if (fileName == null) return "";
        int dot = fileName.lastIndexOf('.');
        return dot > 0 ? fileName.substring(0, dot).trim() : fileName.trim();
    }

    private static String extractParentFolder(String path) {
        if (path == null) return "";
        String clean = path.replace('\\', '/').trim();
        int idx = clean.lastIndexOf('/');
        return idx > 0 ? clean.substring(0, idx) : "";
    }

    private static String normalizeNameKey(String raw) {
        if (raw == null) return "";
        String norm = Normalizer.normalize(raw, Normalizer.Form.NFD)
            .replaceAll("\\p{InCombiningDiacriticalMarks}+", "")
            .toLowerCase(Locale.ROOT)
            .replaceAll("[^a-z0-9]+", " ")
            .replaceAll("\\s+", " ")
            .trim();
        return norm;
    }

    private static String buildIdSignature(List<BookItem> items) {
        List<Long> ids = new ArrayList<>(items.size());
        for (BookItem b : items) ids.add(b.id);
        Collections.sort(ids);
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < ids.size(); i++) {
            if (i > 0) sb.append(',');
            sb.append(ids.get(i));
        }
        return sb.toString();
    }

    private static void sortGroupBooks(List<BookItem> items) {
        Collections.sort(items, new Comparator<BookItem>() {
            @Override
            public int compare(BookItem a, BookItem b) {
                int diff = Integer.compare(b.keepPriorityScore(), a.keepPriorityScore());
                if (diff != 0) return diff;
                int lenDiff = Integer.compare(
                    a.path != null ? a.path.length() : 0,
                    b.path != null ? b.path.length() : 0
                );
                if (lenDiff != 0) return lenDiff;
                return Long.compare(a.id, b.id);
            }
        });
    }

    private static int findRoot(int[] parent, int x) {
        while (parent[x] != x) {
            parent[x] = parent[parent[x]];
            x = parent[x];
        }
        return x;
    }

    private static void union(int[] parent, int a, int b) {
        int ra = findRoot(parent, a);
        int rb = findRoot(parent, b);
        if (ra != rb) parent[rb] = ra;
    }

    public static JSObject findDuplicateBooks(SQLiteDatabase db) {
        List<BookItem> all = new ArrayList<>();
        Map<Long, Long> backfillSizes = new HashMap<>();

        try (Cursor c = db.rawQuery(
            "SELECT " + SELECT_DUP_COLS + " FROM library_books WHERE IFNULL(is_hidden, 0) = 0",
            null
        )) {
            while (c.moveToNext()) {
                BookItem b = new BookItem();
                b.id = c.getLong(0);
                b.path = c.isNull(1) ? "" : c.getString(1);
                b.fileName = c.isNull(2) ? "" : c.getString(2);
                b.title = c.isNull(3) ? "" : c.getString(3);
                b.author = c.isNull(4) ? "" : c.getString(4);
                b.description = c.isNull(5) ? "" : c.getString(5);
                b.format = c.isNull(6) ? "" : c.getString(6);
                b.categoryPath = c.isNull(7) ? "" : c.getString(7);
                b.groupName = c.isNull(8) ? "" : c.getString(8);
                b.subgroupName = c.isNull(9) ? "" : c.getString(9);
                b.bookGenre = c.isNull(10) ? "" : c.getString(10);
                b.subject = c.isNull(11) ? "" : c.getString(11);
                b.publisher = c.isNull(12) ? "" : c.getString(12);
                b.pubYear = c.isNull(13) ? 0 : c.getInt(13);
                b.coverPath = c.isNull(14) ? "" : c.getString(14);
                b.isFavorite = c.getInt(15) == 1;
                b.isPinned = c.getInt(16) == 1;
                b.pinnedOrder = c.getInt(17);
                b.customSort = c.getInt(18);
                b.rating = c.getDouble(19);
                b.addedAt = c.getLong(20);
                b.lastOpenedAt = c.getLong(21);
                b.currentPage = c.getInt(22);
                b.totalPages = c.getInt(23);
                b.currentChapter = c.getInt(24);
                b.progressPct = c.getDouble(25);
                b.metaSource = c.isNull(26) ? "" : c.getString(26);
                b.metaUpdatedAt = c.isNull(27) ? 0L : c.getLong(27);
                b.metaAiNote = c.isNull(28) ? "" : c.getString(28);
                b.fileSize = c.getLong(29);
                b.folderPath = extractParentFolder(b.path);
                b.normTitle = normalizeNameKey(b.title);
                b.normStem = normalizeNameKey(stripExtension(b.fileName));

                File f = LibraryCatalogDb.resolveReadableFile(b.path);
                b.exists = (f != null && f.exists() && f.isFile());
                if (b.exists) {
                    long diskLen = f.length();
                    if (diskLen > 0 && diskLen != b.fileSize) {
                        b.fileSize = diskLen;
                        backfillSizes.put(b.id, diskLen);
                    }
                }
                all.add(b);
            }
        }

        if (!backfillSizes.isEmpty()) {
            db.beginTransaction();
            try {
                ContentValues cv = new ContentValues();
                for (Map.Entry<Long, Long> e : backfillSizes.entrySet()) {
                    cv.clear();
                    cv.put("file_size", e.getValue());
                    db.update("library_books", cv, "id=?", new String[] { String.valueOf(e.getKey()) });
                }
                db.setTransactionSuccessful();
            } catch (Exception ignored) {
            } finally {
                db.endTransaction();
            }
        }

        int hiddenCount = 0;
        try (Cursor c = db.rawQuery("SELECT COUNT(*) FROM library_books WHERE IFNULL(is_hidden, 0) = 1", null)) {
            if (c.moveToFirst()) hiddenCount = c.getInt(0);
        }

        // 1. DUPLICADOS POR TAMANHO EXATO EM BYTES
        Map<Long, List<BookItem>> sizeMap = new HashMap<>();
        for (BookItem b : all) {
            if (b.fileSize <= 0L) continue;
            List<BookItem> bucket = sizeMap.get(b.fileSize);
            if (bucket == null) {
                bucket = new ArrayList<>();
                sizeMap.put(b.fileSize, bucket);
            }
            bucket.add(b);
        }

        List<List<BookItem>> exactSizeGroups = new ArrayList<>();
        Set<String> exactSizeSignatures = new HashSet<>();
        for (List<BookItem> bucket : sizeMap.values()) {
            if (bucket.size() < 2) continue;
            sortGroupBooks(bucket);
            exactSizeGroups.add(bucket);
            exactSizeSignatures.add(buildIdSignature(bucket));
        }

        Collections.sort(exactSizeGroups, new Comparator<List<BookItem>>() {
            @Override
            public int compare(List<BookItem> a, List<BookItem> b) {
                int sizeCmp = Long.compare(b.get(0).fileSize, a.get(0).fileSize);
                if (sizeCmp != 0) return sizeCmp;
                return Integer.compare(b.size(), a.size());
            }
        });

        JSArray bySizeArr = new JSArray();
        for (List<BookItem> grp : exactSizeGroups) {
            JSArray booksJson = new JSArray();
            for (BookItem b : grp) booksJson.put(b.toJson());
            long bytes = grp.get(0).fileSize;

            JSObject gObj = new JSObject();
            gObj.put("key", "size:" + bytes);
            gObj.put("matchType", "size");
            gObj.put("fileSize", bytes);
            gObj.put("count", grp.size());
            gObj.put("books", booksJson);
            bySizeArr.put(gObj);
        }

        // 2. DUPLICADOS POR NOME IGUAL (TÍTULO NORMALIZADO OU NOME DE ARQUIVO SEM EXTENSÃO)
        int n = all.size();
        int[] parent = new int[n];
        for (int i = 0; i < n; i++) parent[i] = i;

        Map<String, Integer> firstByTitle = new HashMap<>();
        Map<String, Integer> firstByStem = new HashMap<>();

        for (int i = 0; i < n; i++) {
            BookItem b = all.get(i);
            if (b.normTitle.length() >= 2) {
                Integer prev = firstByTitle.get(b.normTitle);
                if (prev != null) union(parent, prev, i);
                else firstByTitle.put(b.normTitle, i);
            }
            if (b.normStem.length() >= 2) {
                Integer prev = firstByStem.get(b.normStem);
                if (prev != null) union(parent, prev, i);
                else firstByStem.put(b.normStem, i);
            }
        }

        Map<Integer, List<BookItem>> nameComponents = new HashMap<>();
        for (int i = 0; i < n; i++) {
            int root = findRoot(parent, i);
            List<BookItem> list = nameComponents.get(root);
            if (list == null) {
                list = new ArrayList<>();
                nameComponents.put(root, list);
            }
            list.add(all.get(i));
        }

        List<List<BookItem>> sameNameGroups = new ArrayList<>();
        for (List<BookItem> comp : nameComponents.values()) {
            if (comp.size() < 2) continue;
            // Evita duplicar exatamente o mesmo grupo que já está na seção "Tamanhos iguais"
            String sig = buildIdSignature(comp);
            if (exactSizeSignatures.contains(sig)) continue;
            sortGroupBooks(comp);
            sameNameGroups.add(comp);
        }

        Collections.sort(sameNameGroups, new Comparator<List<BookItem>>() {
            @Override
            public int compare(List<BookItem> a, List<BookItem> b) {
                String na = a.get(0).title != null ? a.get(0).title : a.get(0).fileName;
                String nb = b.get(0).title != null ? b.get(0).title : b.get(0).fileName;
                return PtTextOrder.compare(na, nb);
            }
        });

        JSArray byNameArr = new JSArray();
        for (List<BookItem> grp : sameNameGroups) {
            JSArray booksJson = new JSArray();
            for (BookItem b : grp) booksJson.put(b.toJson());
            BookItem first = grp.get(0);
            String dispName = (first.title != null && !first.title.isEmpty()) ? first.title : first.fileName;

            JSObject gObj = new JSObject();
            gObj.put("key", "name:" + (first.normTitle.isEmpty() ? first.normStem : first.normTitle));
            gObj.put("matchType", "name");
            gObj.put("name", dispName);
            gObj.put("count", grp.size());
            gObj.put("books", booksJson);
            byNameArr.put(gObj);
        }

        JSObject out = new JSObject();
        out.put("ok", true);
        out.put("totalChecked", all.size());
        out.put("hiddenCount", hiddenCount);
        out.put("bySizeCount", bySizeArr.length());
        out.put("byNameCount", byNameArr.length());
        out.put("bySize", bySizeArr);
        out.put("byName", byNameArr);
        return out;
    }
}

// FIM LibraryDuplicatesHelper.java

package com.fabio.estudobiblico.plugins;

import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import android.database.sqlite.SQLiteOpenHelper;
import android.util.Xml;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;

import org.xmlpull.v1.XmlPullParser;

import java.io.BufferedReader;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import java.text.Normalizer;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.zip.ZipEntry;
import java.util.zip.ZipFile;

/**
 * Banco SQLite privado da Biblioteca (PDF e EPUB).
 * Preserva grupos/subgrupos, ordenação, fixados, favoritos, pastas e progresso de leitura.
 * Nunca altera arquivos originais de livros ou backups do usuário e NÃO importa notas/marcações.
 */
public class LibraryCatalogDb extends SQLiteOpenHelper {

    private static final String DB_NAME = "estudo_biblico_library.db";
    private static final int DB_VERSION = 1;

    private static final Pattern PCT_PATTERN = Pattern.compile("(\\d{1,3}(?:[.,]\\d+)?)\\s*%");
    private static final Pattern LEAD_INT_PATTERN = Pattern.compile("^\\s*(\\d{1,6})");
    private static final Pattern JUNK_TITLE_PATTERN = Pattern.compile(
        "^(?:untitled|sem\\s*t[ií]tulo.*|documento\\s*\\d*|novo\\s+documento.*|novo_a_\\s+documento.*|" +
        "impress[aã]o\\s+de\\s+(?:fax|foto).*|foto\\s+de\\s+p[aá]gina.*|apresenta[cç][aã]o\\s+do\\s+powerpoint.*|" +
        "scanned\\s+document.*|digitalizado.*|upload|.*\\.(?:indd|cdr|pdf|epub)|[a-z]:\\\\.*)$",
        Pattern.CASE_INSENSITIVE
    );

    private final Context appContext;

    public LibraryCatalogDb(Context context) {
        super(context.getApplicationContext(), DB_NAME, null, DB_VERSION);
        this.appContext = context.getApplicationContext();
    }

    @Override
    public void onCreate(SQLiteDatabase db) {
        db.execSQL(
            "CREATE TABLE IF NOT EXISTS library_books (" +
            "id INTEGER PRIMARY KEY AUTOINCREMENT," +
            "path TEXT NOT NULL UNIQUE," +
            "lower_path TEXT NOT NULL," +
            "file_name TEXT NOT NULL," +
            "title TEXT NOT NULL," +
            "author TEXT DEFAULT ''," +
            "description TEXT DEFAULT ''," +
            "format TEXT NOT NULL," +
            "category_path TEXT DEFAULT ''," +
            "group_name TEXT DEFAULT ''," +
            "subgroup_name TEXT DEFAULT ''," +
            "cover_path TEXT DEFAULT ''," +
            "is_favorite INTEGER DEFAULT 0," +
            "is_pinned INTEGER DEFAULT 0," +
            "pinned_order INTEGER DEFAULT 0," +
            "custom_sort INTEGER DEFAULT 0," +
            "rating REAL DEFAULT 0," +
            "added_at INTEGER DEFAULT 0," +
            "last_opened_at INTEGER DEFAULT 0," +
            "current_page INTEGER DEFAULT 0," +
            "total_pages INTEGER DEFAULT 0," +
            "current_chapter INTEGER DEFAULT 0," +
            "progress_pct REAL DEFAULT 0," +
            "raw_position TEXT DEFAULT ''," +
            "used_time_ms INTEGER DEFAULT 0" +
            ")"
        );
        db.execSQL("CREATE INDEX IF NOT EXISTS idx_lib_lower_path ON library_books(lower_path)");
        db.execSQL("CREATE INDEX IF NOT EXISTS idx_lib_category ON library_books(category_path)");
        db.execSQL("CREATE INDEX IF NOT EXISTS idx_lib_group ON library_books(group_name)");
        db.execSQL("CREATE INDEX IF NOT EXISTS idx_lib_pinned ON library_books(is_pinned, pinned_order)");
        db.execSQL("CREATE INDEX IF NOT EXISTS idx_lib_recent ON library_books(last_opened_at DESC)");

        db.execSQL(
            "CREATE TABLE IF NOT EXISTS library_groups (" +
            "path TEXT PRIMARY KEY," +
            "sort_order INTEGER DEFAULT 0," +
            "created_at INTEGER DEFAULT 0" +
            ")"
        );

        db.execSQL(
            "CREATE TABLE IF NOT EXISTS library_folders (" +
            "path TEXT PRIMARY KEY," +
            "recursive INTEGER DEFAULT 1," +
            "added_at INTEGER DEFAULT 0" +
            ")"
        );

        db.execSQL(
            "CREATE TABLE IF NOT EXISTS library_meta (" +
            "k TEXT PRIMARY KEY," +
            "v TEXT DEFAULT ''" +
            ")"
        );
    }

    @Override
    public void onUpgrade(SQLiteDatabase db, int oldVersion, int newVersion) {
        onCreate(db);
    }

    public static File resolveReadableFile(String rawPath) {
        if (rawPath == null) return null;
        String clean = rawPath.trim();
        if (clean.isEmpty()) return null;
        File f = new File(clean);
        if (f.exists()) return f;
        if (clean.startsWith("/sdcard/")) {
            File alt = new File("/storage/emulated/0/" + clean.substring("/sdcard/".length()));
            if (alt.exists()) return alt;
        } else if (clean.startsWith("/storage/emulated/0/")) {
            File alt = new File("/sdcard/" + clean.substring("/storage/emulated/0/".length()));
            if (alt.exists()) return alt;
        }
        return f;
    }

    public static String normalizeCategoryPath(String raw) {
        if (raw == null) return "";
        String s = raw.replace('\\', '/').trim();
        if (s.isEmpty()) return "";
        // Se Moon+ salvou múltiplas categorias por quebra de linha, usa a primeira válida
        if (s.contains("\n") || s.contains("\r")) {
            String[] lines = s.split("[\\r\\n]+");
            s = "";
            for (String ln : lines) {
                if (!ln.trim().isEmpty()) {
                    s = ln.trim();
                    break;
                }
            }
        }
        String[] parts = s.split("/");
        List<String> cleanParts = new ArrayList<>();
        for (String p : parts) {
            String t = p.trim();
            if (!t.isEmpty()) cleanParts.add(t);
        }
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < cleanParts.size(); i++) {
            if (i > 0) sb.append('/');
            sb.append(cleanParts.get(i));
        }
        return sb.toString();
    }

    private static String[] splitGroupAndSubgroup(String normalizedCat) {
        if (normalizedCat == null || normalizedCat.isEmpty()) {
            return new String[] { "", "" };
        }
        int slash = normalizedCat.indexOf('/');
        if (slash < 0) {
            return new String[] { normalizedCat, "" };
        }
        return new String[] {
            normalizedCat.substring(0, slash).trim(),
            normalizedCat.substring(slash + 1).trim()
        };
    }

    private static String extractFileName(String path) {
        if (path == null) return "";
        String clean = path.replace('\\', '/');
        int idx = clean.lastIndexOf('/');
        return idx >= 0 ? clean.substring(idx + 1) : clean;
    }

    private static String stripExtension(String fileName) {
        if (fileName == null) return "";
        int dot = fileName.lastIndexOf('.');
        return dot > 0 ? fileName.substring(0, dot).trim() : fileName.trim();
    }

    private static String detectFormat(String path) {
        if (path == null) return "";
        String low = path.toLowerCase(Locale.ROOT).trim();
        if (low.endsWith(".pdf")) return "pdf";
        if (low.endsWith(".epub")) return "epub";
        return "";
    }

    private static String chooseCleanTitle(String rawTitle, String fileName) {
        String baseName = stripExtension(fileName);
        String t = rawTitle == null ? "" : rawTitle.replace('\r', ' ').replace('\n', ' ').trim();
        if (t.isEmpty() || t.length() < 2) return baseName;
        if (JUNK_TITLE_PATTERN.matcher(t).matches()) return baseName;
        return t;
    }

    private static String canonicalKey(String path) {
        if (path == null) return "";
        String p = path.trim();
        if (p.startsWith("/storage/emulated/0/")) {
            p = "/sdcard/" + p.substring("/storage/emulated/0/".length());
        }
        return p.toLowerCase(Locale.ROOT);
    }

    private static String normalizeSearchText(String s) {
        if (s == null) return "";
        return Normalizer.normalize(s, Normalizer.Form.NFD)
            .replaceAll("\\p{InCombiningDiacriticalMarks}+", "")
            .toLowerCase(Locale.ROOT)
            .trim();
    }

    private static long parseLongSafe(String raw, long fallback) {
        if (raw == null || raw.trim().isEmpty()) return fallback;
        try {
            return Long.parseLong(raw.trim());
        } catch (Exception e) {
            try {
                return (long) Double.parseDouble(raw.trim());
            } catch (Exception ignored) {
                return fallback;
            }
        }
    }

    private static double parseDoubleSafe(String raw, double fallback) {
        if (raw == null || raw.trim().isEmpty()) return fallback;
        try {
            return Double.parseDouble(raw.trim().replace(',', '.'));
        } catch (Exception e) {
            return fallback;
        }
    }

    private static class PositionInfo {
        int pageOrChapter = 0;
        double pct = 0.0;
        String raw = "";
    }

    private static String readZipEntryAsString(ZipFile zf, String entryName) {
        if (zf == null || entryName == null) return "";
        ZipEntry entry = zf.getEntry(entryName);
        if (entry == null) return "";
        StringBuilder sb = new StringBuilder();
        try (InputStream is = zf.getInputStream(entry);
             BufferedReader br = new BufferedReader(new InputStreamReader(is, StandardCharsets.UTF_8))) {
            String line;
            while ((line = br.readLine()) != null) {
                sb.append(line).append('\n');
            }
        } catch (Exception ignored) {
        }
        return sb.toString();
    }

    private static Map<String, PositionInfo> parsePositionsXml(ZipFile zf, String entryName) {
        Map<String, PositionInfo> result = new HashMap<>();
        if (zf == null || entryName == null) return result;
        ZipEntry entry = zf.getEntry(entryName);
        if (entry == null) return result;

        try (InputStream is = zf.getInputStream(entry)) {
            XmlPullParser parser = Xml.newPullParser();
            parser.setFeature(XmlPullParser.FEATURE_PROCESS_NAMESPACES, false);
            parser.setInput(is, "UTF-8");

            int event = parser.getEventType();
            while (event != XmlPullParser.END_DOCUMENT) {
                if (event == XmlPullParser.START_TAG) {
                    String tag = parser.getName();
                    if ("string".equals(tag)) {
                        String keyName = parser.getAttributeValue(null, "name");
                        String val = "";
                        try {
                            val = parser.nextText();
                        } catch (Exception ignored) {
                        }
                        if (keyName != null && !keyName.trim().isEmpty() && val != null && !val.trim().isEmpty()) {
                            String lowKey = keyName.toLowerCase(Locale.ROOT);
                            if (lowKey.endsWith(".pdf") || lowKey.endsWith(".epub")) {
                                PositionInfo info = new PositionInfo();
                                info.raw = val.trim();
                                Matcher mPct = PCT_PATTERN.matcher(info.raw);
                                if (mPct.find()) {
                                    double p = parseDoubleSafe(mPct.group(1), 0.0);
                                    if (p >= 0.0 && p <= 100.0) info.pct = p;
                                }
                                Matcher mInt = LEAD_INT_PATTERN.matcher(info.raw);
                                if (mInt.find()) {
                                    info.pageOrChapter = (int) parseLongSafe(mInt.group(1), 0);
                                }
                                result.put(canonicalKey(keyName), info);
                            }
                        }
                    }
                }
                event = parser.next();
            }
        } catch (Exception ignored) {
        }
        return result;
    }

    private static Map<String, Integer> parseSortFile(String text) {
        Map<String, Integer> map = new HashMap<>();
        if (text == null || text.isEmpty()) return map;
        String[] lines = text.split("\\r?\\n");
        int seq = 1;
        for (String rawLine : lines) {
            String line = rawLine.trim();
            if (line.isEmpty()) continue;
            int sep = line.lastIndexOf("**");
            String path = sep > 0 ? line.substring(0, sep).trim() : line;
            if (path.isEmpty()) continue;
            int weight = seq;
            if (sep > 0 && sep + 2 < line.length()) {
                int parsed = (int) parseLongSafe(line.substring(sep + 2), seq);
                if (parsed >= 0) weight = parsed;
            }
            map.put(canonicalKey(path), weight);
            seq++;
        }
        return map;
    }

    /**
     * Importa organização completa do backup .zip / .mrpro do Moon+ Reader Pro.
     * Ignora notas e marcações (tabela notes) conforme preferência do usuário.
     */
    public JSObject importMoonReaderBackup(String zipPath, boolean replaceExisting) throws Exception {
        File zipFileObj = resolveReadableFile(zipPath);
        if (zipFileObj == null || !zipFileObj.exists() || !zipFileObj.isFile()) {
            throw new IllegalArgumentException("Arquivo de backup não encontrado: " + zipPath);
        }

        File tmpDbFile = new File(appContext.getCacheDir(), "moon_import_readonly.db");
        if (tmpDbFile.exists()) tmpDbFile.delete();

        int importedBooks = 0;
        int pdfCount = 0;
        int epubCount = 0;
        int pinnedCount = 0;
        int foldersCount = 0;
        Set<String> allCategoryPaths = new LinkedHashSet<>();

        try (ZipFile zf = new ZipFile(zipFileObj)) {
            String namesContent = readZipEntryAsString(zf, "_names.list");
            if (namesContent.trim().isEmpty()) {
                throw new IllegalArgumentException("Arquivo _names.list não encontrado dentro do backup .zip.");
            }

            String dbTag = null;
            String topBooksTag = null;
            String favFoldersTag = null;
            String positionsTag = null;
            String historyTag = null;
            String mainSortTag = null;
            List<String> favSortTags = new ArrayList<>();

            String[] nameLines = namesContent.split("\\r?\\n");
            for (int i = 0; i < nameLines.length; i++) {
                String logical = nameLines[i].trim();
                if (logical.isEmpty()) continue;
                String tagName = (i + 1) + ".tag";
                String low = logical.toLowerCase(Locale.ROOT);

                if (low.endsWith("/databases/mrbooks.db") || low.equals("mrbooks.db")) {
                    dbTag = tagName;
                } else if (low.endsWith("/shared_prefs/shelf_top_books")) {
                    topBooksTag = tagName;
                } else if (low.endsWith("/shared_prefs/favfolders6")) {
                    favFoldersTag = tagName;
                } else if (low.endsWith("/shared_prefs/positions10.xml")) {
                    positionsTag = tagName;
                } else if (low.endsWith("/shared_prefs/history.txt")) {
                    historyTag = tagName;
                } else if (low.endsWith("/shared_prefs/sorts/shelf_sort_2_")) {
                    mainSortTag = tagName;
                } else if (low.contains("/shared_prefs/sorts/shelf_sort_2_fav_")) {
                    favSortTags.add(tagName);
                }
            }

            if (dbTag == null) {
                throw new IllegalArgumentException("Banco mrbooks.db não encontrado neste backup.");
            }

            // 1. Extrai mrbooks.db apenas para cache interno temporário
            ZipEntry dbEntry = zf.getEntry(dbTag);
            if (dbEntry == null) {
                throw new IllegalArgumentException("Entrada " + dbTag + " ausente no arquivo .zip.");
            }
            try (InputStream in = zf.getInputStream(dbEntry);
                 FileOutputStream out = new FileOutputStream(tmpDbFile)) {
                byte[] buf = new byte[16384];
                int n;
                while ((n = in.read(buf)) > 0) {
                    out.write(buf, 0, n);
                }
            }

            // 2. Lê arquivos auxiliares de organização (fixados, ordenação, pastas, posições e histórico)
            Map<String, Integer> pinnedOrderMap = new HashMap<>();
            if (topBooksTag != null) {
                String topText = readZipEntryAsString(zf, topBooksTag);
                int order = 1;
                for (String ln : topText.split("\\r?\\n")) {
                    String p = ln.trim();
                    if (!p.isEmpty()) {
                        pinnedOrderMap.put(canonicalKey(p), order++);
                    }
                }
            }

            Map<String, Integer> customSortMap = parseSortFile(readZipEntryAsString(zf, mainSortTag));
            for (String fTag : favSortTags) {
                Map<String, Integer> subSort = parseSortFile(readZipEntryAsString(zf, fTag));
                for (Map.Entry<String, Integer> e : subSort.entrySet()) {
                    if (!customSortMap.containsKey(e.getKey())) {
                        customSortMap.put(e.getKey(), e.getValue());
                    }
                }
            }

            Map<String, PositionInfo> positionsMap = parsePositionsXml(zf, positionsTag);

            Map<String, Long> historyOrderMap = new HashMap<>();
            if (historyTag != null) {
                String histText = readZipEntryAsString(zf, historyTag);
                String[] hLines = histText.split("\\r?\\n");
                long baseTs = System.currentTimeMillis();
                int idx = 0;
                for (String rawLn : hLines) {
                    String ln = rawLn.trim();
                    if (ln.isEmpty()) continue;
                    int cut = ln.indexOf("##");
                    if (cut > 0) ln = ln.substring(0, cut).trim();
                    int cut2 = ln.indexOf('*');
                    if (cut2 > 0) ln = ln.substring(0, cut2).trim();
                    if (!detectFormat(ln).isEmpty()) {
                        String ck = canonicalKey(ln);
                        if (!historyOrderMap.containsKey(ck)) {
                            historyOrderMap.put(ck, baseTs - (idx * 60000L));
                            idx++;
                        }
                    }
                }
            }

            Set<String> folderPaths = new LinkedHashSet<>();
            if (favFoldersTag != null) {
                for (String ln : readZipEntryAsString(zf, favFoldersTag).split("\\r?\\n")) {
                    String fp = ln.trim();
                    if (!fp.isEmpty()) folderPaths.add(fp);
                }
            }

            // 3. Lê mrbooks.db em modo somente leitura (books, covers2, statistics — ignora notes)
            Map<String, String> covers2Map = new HashMap<>();
            Map<String, Long> statsUsedTime = new HashMap<>();
            List<ContentValues> rowsToInsert = new ArrayList<>();
            Set<String> seenKeys = new HashSet<>();

            SQLiteDatabase moonDb = SQLiteDatabase.openDatabase(
                tmpDbFile.getAbsolutePath(),
                null,
                SQLiteDatabase.OPEN_READONLY
            );
            try {
                if (tableExists(moonDb, "covers2")) {
                    try (Cursor c = moonDb.rawQuery("SELECT filename, cover FROM covers2", null)) {
                        while (c.moveToNext()) {
                            String fn = c.getString(0);
                            String cov = c.getString(1);
                            if (fn != null && cov != null && !cov.trim().isEmpty()) {
                                covers2Map.put(fn.trim().toLowerCase(Locale.ROOT), cov.trim());
                            }
                        }
                    } catch (Exception ignored) {
                    }
                }

                if (tableExists(moonDb, "statistics")) {
                    try (Cursor c = moonDb.rawQuery("SELECT filename, usedTime FROM statistics", null)) {
                        while (c.moveToNext()) {
                            String fn = c.getString(0);
                            long used = c.isNull(1) ? 0L : c.getLong(1);
                            if (fn != null && used > 0) {
                                statsUsedTime.put(canonicalKey(fn), used);
                            }
                        }
                    } catch (Exception ignored) {
                    }
                }

                if (!tableExists(moonDb, "books")) {
                    throw new IllegalArgumentException("Tabela 'books' não encontrada em mrbooks.db.");
                }

                try (Cursor c = moonDb.rawQuery(
                    "SELECT book, filename, author, description, category, thumbFile, coverFile, addTime, favorite, rate FROM books",
                    null
                )) {
                    while (c.moveToNext()) {
                        String rawTitle = c.isNull(0) ? "" : c.getString(0);
                        String filePath = c.isNull(1) ? "" : c.getString(1).trim();
                        if (filePath.isEmpty()) continue;

                        String fmt = detectFormat(filePath);
                        if (fmt.isEmpty()) continue;

                        String cKey = canonicalKey(filePath);
                        if (seenKeys.contains(cKey)) continue;
                        seenKeys.add(cKey);

                        String fileName = extractFileName(filePath);
                        String cleanTitle = chooseCleanTitle(rawTitle, fileName);
                        String author = c.isNull(2) ? "" : c.getString(2).trim();
                        if ("(PDF)".equalsIgnoreCase(author) || "Unknown".equalsIgnoreCase(author)) {
                            author = "";
                        }
                        String desc = c.isNull(3) ? "" : c.getString(3).trim();
                        if ("PDF".equalsIgnoreCase(desc) || "EPUB".equalsIgnoreCase(desc)) {
                            desc = "";
                        }

                        String catPath = normalizeCategoryPath(c.isNull(4) ? "" : c.getString(4));
                        String[] grpParts = splitGroupAndSubgroup(catPath);
                        if (!catPath.isEmpty()) {
                            registerHierarchyPrefixes(catPath, allCategoryPaths);
                        }

                        String thumbFile = c.isNull(5) ? "" : c.getString(5).trim();
                        String coverFile = c.isNull(6) ? "" : c.getString(6).trim();
                        String cov = !coverFile.isEmpty() ? coverFile : thumbFile;
                        if (cov.isEmpty()) {
                            String byName = covers2Map.get(fileName.toLowerCase(Locale.ROOT));
                            if (byName != null) cov = byName;
                        }

                        long addTime = parseLongSafe(c.isNull(7) ? "" : c.getString(7), System.currentTimeMillis());
                        String favStr = c.isNull(8) ? "" : c.getString(8).trim();
                        int isFav = ("1".equals(favStr) || "true".equalsIgnoreCase(favStr)) ? 1 : 0;
                        double rating = parseDoubleSafe(c.isNull(9) ? "" : c.getString(9), 0.0);

                        Integer pinOrder = pinnedOrderMap.get(cKey);
                        int isPinned = pinOrder != null ? 1 : 0;
                        if (isPinned == 1) pinnedCount++;

                        Integer sortVal = customSortMap.get(cKey);
                        int customSort = sortVal != null ? sortVal : 0;

                        PositionInfo pos = positionsMap.get(cKey);
                        int curPage = 0;
                        int curChapter = 0;
                        double pct = 0.0;
                        String rawPos = "";
                        if (pos != null) {
                            pct = pos.pct;
                            rawPos = pos.raw;
                            if ("pdf".equals(fmt)) {
                                curPage = Math.max(0, pos.pageOrChapter);
                            } else {
                                curChapter = Math.max(0, pos.pageOrChapter);
                            }
                        }

                        Long histTs = historyOrderMap.get(cKey);
                        long lastOpened = histTs != null ? histTs : (pct > 0.0 ? addTime : 0L);
                        Long usedMs = statsUsedTime.get(cKey);

                        ContentValues cv = new ContentValues();
                        cv.put("path", filePath);
                        cv.put("lower_path", cKey);
                        cv.put("file_name", fileName);
                        cv.put("title", cleanTitle);
                        cv.put("author", author);
                        cv.put("description", desc);
                        cv.put("format", fmt);
                        cv.put("category_path", catPath);
                        cv.put("group_name", grpParts[0]);
                        cv.put("subgroup_name", grpParts[1]);
                        cv.put("cover_path", cov);
                        cv.put("is_favorite", isFav);
                        cv.put("is_pinned", isPinned);
                        cv.put("pinned_order", pinOrder != null ? pinOrder : 0);
                        cv.put("custom_sort", customSort);
                        cv.put("rating", rating);
                        cv.put("added_at", addTime);
                        cv.put("last_opened_at", lastOpened);
                        cv.put("current_page", curPage);
                        cv.put("total_pages", 0);
                        cv.put("current_chapter", curChapter);
                        cv.put("progress_pct", pct);
                        cv.put("raw_position", rawPos);
                        cv.put("used_time_ms", usedMs != null ? usedMs : 0L);
                        rowsToInsert.add(cv);

                        importedBooks++;
                        if ("pdf".equals(fmt)) pdfCount++;
                        else epubCount++;
                    }
                }
            } finally {
                moonDb.close();
            }

            // 4. Persiste tudo em transação rápida no banco privado do aplicativo
            SQLiteDatabase db = getWritableDatabase();
            db.beginTransaction();
            try {
                if (replaceExisting) {
                    db.delete("library_books", null, null);
                    db.delete("library_groups", null, null);
                }

                for (ContentValues cv : rowsToInsert) {
                    db.insertWithOnConflict("library_books", null, cv, SQLiteDatabase.CONFLICT_REPLACE);
                }

                long now = System.currentTimeMillis();
                int grpOrd = 1;
                for (String gp : allCategoryPaths) {
                    ContentValues gcv = new ContentValues();
                    gcv.put("path", gp);
                    gcv.put("sort_order", grpOrd++);
                    gcv.put("created_at", now);
                    db.insertWithOnConflict("library_groups", null, gcv, SQLiteDatabase.CONFLICT_IGNORE);
                }

                for (String fp : folderPaths) {
                    ContentValues fcv = new ContentValues();
                    fcv.put("path", fp);
                    fcv.put("recursive", 1);
                    fcv.put("added_at", now);
                    db.insertWithOnConflict("library_folders", null, fcv, SQLiteDatabase.CONFLICT_IGNORE);
                    foldersCount++;
                }

                setMeta(db, "last_import_path", zipFileObj.getAbsolutePath());
                setMeta(db, "last_import_at", String.valueOf(now));
                setMeta(db, "last_import_source", "Moon+ Reader Pro (.zip)");

                db.setTransactionSuccessful();
            } finally {
                db.endTransaction();
            }
        } finally {
            if (tmpDbFile.exists()) tmpDbFile.delete();
        }

        JSObject out = new JSObject();
        out.put("ok", true);
        out.put("importedBooks", importedBooks);
        out.put("pdfCount", pdfCount);
        out.put("epubCount", epubCount);
        out.put("groupsCount", allCategoryPaths.size());
        out.put("pinnedCount", pinnedCount);
        out.put("foldersCount", foldersCount);
        return out;
    }

    private static void registerHierarchyPrefixes(String catPath, Set<String> outSet) {
        String[] parts = catPath.split("/");
        StringBuilder acc = new StringBuilder();
        for (int i = 0; i < parts.length; i++) {
            if (i > 0) acc.append('/');
            acc.append(parts[i]);
            outSet.add(acc.toString());
        }
    }

    private static boolean tableExists(SQLiteDatabase db, String tableName) {
        try (Cursor c = db.rawQuery(
            "SELECT name FROM sqlite_master WHERE type='table' AND name=?",
            new String[] { tableName }
        )) {
            return c.moveToFirst();
        } catch (Exception e) {
            return false;
        }
    }

    private void setMeta(SQLiteDatabase db, String key, String val) {
        ContentValues cv = new ContentValues();
        cv.put("k", key);
        cv.put("v", val != null ? val : "");
        db.insertWithOnConflict("library_meta", null, cv, SQLiteDatabase.CONFLICT_REPLACE);
    }

    private String getMeta(SQLiteDatabase db, String key) {
        try (Cursor c = db.rawQuery("SELECT v FROM library_meta WHERE k=?", new String[] { key })) {
            return c.moveToFirst() ? c.getString(0) : "";
        }
    }

    /**
     * Escaneia uma pasta do aparelho (PDF e EPUB) em modo somente leitura,
     * derivando grupo/subgrupo opcionalmente das subpastas relativas.
     */
    public JSObject scanFolder(String folderPath, boolean recursive, String defaultCategory, boolean deriveSubgroupsFromFolders) throws Exception {
        File root = resolveReadableFile(folderPath);
        if (root == null || !root.exists() || !root.isDirectory()) {
            throw new IllegalArgumentException("Pasta inválida ou inacessível: " + folderPath);
        }

        List<File> found = new ArrayList<>();
        collectBooksRecursive(root, recursive, found, 0);

        String baseCat = normalizeCategoryPath(defaultCategory);
        SQLiteDatabase db = getWritableDatabase();
        long now = System.currentTimeMillis();
        int added = 0;
        int skipped = 0;
        Set<String> newGroups = new LinkedHashSet<>();

        db.beginTransaction();
        try {
            ContentValues fcv = new ContentValues();
            fcv.put("path", root.getAbsolutePath());
            fcv.put("recursive", recursive ? 1 : 0);
            fcv.put("added_at", now);
            db.insertWithOnConflict("library_folders", null, fcv, SQLiteDatabase.CONFLICT_REPLACE);

            String rootPrefix = root.getAbsolutePath();
            if (!rootPrefix.endsWith("/")) rootPrefix += "/";

            for (File f : found) {
                String fp = f.getAbsolutePath();
                String fmt = detectFormat(fp);
                if (fmt.isEmpty()) continue;

                String cKey = canonicalKey(fp);
                boolean exists;
                try (Cursor c = db.rawQuery("SELECT id FROM library_books WHERE lower_path=?", new String[] { cKey })) {
                    exists = c.moveToFirst();
                }
                if (exists) {
                    skipped++;
                    continue;
                }

                String catPath = baseCat;
                if (deriveSubgroupsFromFolders && fp.startsWith(rootPrefix)) {
                    String rel = fp.substring(rootPrefix.length());
                    int lastSlash = rel.lastIndexOf('/');
                    if (lastSlash > 0) {
                        String relDir = normalizeCategoryPath(rel.substring(0, lastSlash));
                        catPath = baseCat.isEmpty() ? relDir : normalizeCategoryPath(baseCat + "/" + relDir);
                    }
                }
                if (!catPath.isEmpty()) {
                    registerHierarchyPrefixes(catPath, newGroups);
                }

                String[] parts = splitGroupAndSubgroup(catPath);
                String fileName = f.getName();

                ContentValues cv = new ContentValues();
                cv.put("path", fp);
                cv.put("lower_path", cKey);
                cv.put("file_name", fileName);
                cv.put("title", stripExtension(fileName));
                cv.put("author", "");
                cv.put("description", "");
                cv.put("format", fmt);
                cv.put("category_path", catPath);
                cv.put("group_name", parts[0]);
                cv.put("subgroup_name", parts[1]);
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
                db.insertWithOnConflict("library_books", null, cv, SQLiteDatabase.CONFLICT_IGNORE);
                added++;
            }

            for (String gp : newGroups) {
                ContentValues gcv = new ContentValues();
                gcv.put("path", gp);
                gcv.put("sort_order", 0);
                gcv.put("created_at", now);
                db.insertWithOnConflict("library_groups", null, gcv, SQLiteDatabase.CONFLICT_IGNORE);
            }

            db.setTransactionSuccessful();
        } finally {
            db.endTransaction();
        }

        JSObject res = new JSObject();
        res.put("ok", true);
        res.put("folderPath", root.getAbsolutePath());
        res.put("scannedFiles", found.size());
        res.put("addedBooks", added);
        res.put("skippedExisting", skipped);
        return res;
    }

    private void collectBooksRecursive(File dir, boolean recursive, List<File> out, int depth) {
        if (dir == null || depth > 10 || out.size() >= 15000) return;
        File[] list = dir.listFiles();
        if (list == null) return;
        for (File f : list) {
            if (f.isHidden()) continue;
            String name = f.getName();
            if (name.startsWith(".")) continue;
            if (f.isDirectory()) {
                if (recursive) collectBooksRecursive(f, true, out, depth + 1);
            } else if (f.isFile()) {
                if (!detectFormat(name).isEmpty()) {
                    out.add(f);
                }
            }
        }
    }

    /**
     * Retorna resumo geral, lista hierárquica de grupos/subgrupos com contagens e pastas monitoradas.
     */
    public JSObject getSummaryAndGroups() {
        SQLiteDatabase db = getReadableDatabase();
        JSObject out = new JSObject();

        int totalBooks = 0, pdfCount = 0, epubCount = 0, favCount = 0, pinnedCount = 0, readingCount = 0, uncategorizedCount = 0;

        try (Cursor c = db.rawQuery(
            "SELECT COUNT(*), " +
            "SUM(CASE WHEN format='pdf' THEN 1 ELSE 0 END), " +
            "SUM(CASE WHEN format='epub' THEN 1 ELSE 0 END), " +
            "SUM(CASE WHEN is_favorite=1 THEN 1 ELSE 0 END), " +
            "SUM(CASE WHEN is_pinned=1 THEN 1 ELSE 0 END), " +
            "SUM(CASE WHEN last_opened_at>0 OR progress_pct>0 THEN 1 ELSE 0 END), " +
            "SUM(CASE WHEN category_path='' OR category_path IS NULL THEN 1 ELSE 0 END) " +
            "FROM library_books",
            null
        )) {
            if (c.moveToFirst()) {
                totalBooks = c.getInt(0);
                pdfCount = c.getInt(1);
                epubCount = c.getInt(2);
                favCount = c.getInt(3);
                pinnedCount = c.getInt(4);
                readingCount = c.getInt(5);
                uncategorizedCount = c.getInt(6);
            }
        }

        // Contagem exata por caminho e acumulada por prefixo (grupos e subgrupos)
        Map<String, Integer> directCounts = new HashMap<>();
        Map<String, Integer> treeCounts = new HashMap<>();
        Set<String> allPaths = new LinkedHashSet<>();

        try (Cursor c = db.rawQuery("SELECT path FROM library_groups ORDER BY sort_order ASC, path COLLATE NOCASE ASC", null)) {
            while (c.moveToNext()) {
                String gp = normalizeCategoryPath(c.getString(0));
                if (!gp.isEmpty()) registerHierarchyPrefixes(gp, allPaths);
            }
        }

        try (Cursor c = db.rawQuery("SELECT category_path, COUNT(*) FROM library_books WHERE category_path != '' GROUP BY category_path", null)) {
            while (c.moveToNext()) {
                String cp = normalizeCategoryPath(c.getString(0));
                int cnt = c.getInt(1);
                if (cp.isEmpty()) continue;
                directCounts.put(cp, cnt);
                String[] segs = cp.split("/");
                StringBuilder acc = new StringBuilder();
                for (int i = 0; i < segs.length; i++) {
                    if (i > 0) acc.append('/');
                    acc.append(segs[i]);
                    String pref = acc.toString();
                    allPaths.add(pref);
                    treeCounts.put(pref, (treeCounts.containsKey(pref) ? treeCounts.get(pref) : 0) + cnt);
                }
            }
        }

        List<String> sortedPaths = new ArrayList<>(allPaths);
        Collections.sort(sortedPaths, (a, b) -> a.compareToIgnoreCase(b));

        JSArray groupsArr = new JSArray();
        for (String gp : sortedPaths) {
            int slash = gp.lastIndexOf('/');
            String parentPath = slash > 0 ? gp.substring(0, slash) : "";
            String name = slash > 0 ? gp.substring(slash + 1) : gp;
            int depth = gp.split("/").length - 1;

            JSObject gObj = new JSObject();
            gObj.put("path", gp);
            gObj.put("name", name);
            gObj.put("parentPath", parentPath);
            gObj.put("depth", depth);
            gObj.put("directCount", directCounts.containsKey(gp) ? directCounts.get(gp) : 0);
            gObj.put("totalCount", treeCounts.containsKey(gp) ? treeCounts.get(gp) : 0);
            groupsArr.put(gObj);
        }

        JSArray foldersArr = new JSArray();
        try (Cursor c = db.rawQuery("SELECT path, recursive, added_at FROM library_folders ORDER BY added_at DESC", null)) {
            while (c.moveToNext()) {
                JSObject fObj = new JSObject();
                fObj.put("path", c.getString(0));
                fObj.put("recursive", c.getInt(1) == 1);
                fObj.put("addedAt", c.getLong(2));
                foldersArr.put(fObj);
            }
        }

        out.put("totalBooks", totalBooks);
        out.put("pdfCount", pdfCount);
        out.put("epubCount", epubCount);
        out.put("favCount", favCount);
        out.put("pinnedCount", pinnedCount);
        out.put("readingCount", readingCount);
        out.put("uncategorizedCount", uncategorizedCount);
        out.put("groups", groupsArr);
        out.put("folders", foldersArr);
        out.put("lastImportPath", getMeta(db, "last_import_path"));
        out.put("lastImportAt", parseLongSafe(getMeta(db, "last_import_at"), 0L));
        return out;
    }

    /**
     * Consulta paginada e filtrada de livros (por grupo/subgrupo, aba, formato, busca e ordenação).
     */
    public JSObject queryBooks(
        String tab,
        String categoryPath,
        boolean includeSubgroups,
        String formatFilter,
        String query,
        String sortBy,
        int limit,
        int offset
    ) {
        SQLiteDatabase db = getReadableDatabase();
        StringBuilder where = new StringBuilder(" WHERE 1=1 ");
        List<String> args = new ArrayList<>();

        String cleanTab = tab == null ? "all" : tab.trim().toLowerCase(Locale.ROOT);
        if ("reading".equals(cleanTab)) {
            where.append(" AND (last_opened_at > 0 OR progress_pct > 0) ");
        } else if ("favorites".equals(cleanTab)) {
            where.append(" AND (is_favorite = 1 OR is_pinned = 1) ");
        } else if ("pinned".equals(cleanTab)) {
            where.append(" AND is_pinned = 1 ");
        } else if ("uncategorized".equals(cleanTab)) {
            where.append(" AND (category_path = '' OR category_path IS NULL) ");
        }

        String normCat = normalizeCategoryPath(categoryPath);
        if (!normCat.isEmpty()) {
            if (includeSubgroups) {
                where.append(" AND (category_path = ? OR category_path LIKE ?) ");
                args.add(normCat);
                args.add(normCat + "/%");
            } else {
                where.append(" AND category_path = ? ");
                args.add(normCat);
            }
        }

        String cleanFmt = formatFilter == null ? "all" : formatFilter.trim().toLowerCase(Locale.ROOT);
        if ("pdf".equals(cleanFmt) || "epub".equals(cleanFmt)) {
            where.append(" AND format = ? ");
            args.add(cleanFmt);
        }

        String cleanQ = query == null ? "" : query.trim();
        if (!cleanQ.isEmpty()) {
            String[] tokens = cleanQ.split("\\s+");
            for (String tok : tokens) {
                if (tok.isEmpty()) continue;
                String like = "%" + tok + "%";
                where.append(" AND (title LIKE ? OR author LIKE ? OR file_name LIKE ? OR category_path LIKE ?) ");
                args.add(like);
                args.add(like);
                args.add(like);
                args.add(like);
            }
        }

        String orderClause;
        String cleanSort = sortBy == null ? "shelf" : sortBy.trim().toLowerCase(Locale.ROOT);
        if ("recent".equals(cleanSort) || "reading".equals(cleanTab)) {
            orderClause = " ORDER BY last_opened_at DESC, is_pinned DESC, title COLLATE NOCASE ASC ";
        } else if ("title".equals(cleanSort)) {
            orderClause = " ORDER BY title COLLATE NOCASE ASC ";
        } else if ("author".equals(cleanSort)) {
            orderClause = " ORDER BY CASE WHEN author='' THEN 1 ELSE 0 END, author COLLATE NOCASE ASC, title COLLATE NOCASE ASC ";
        } else if ("added".equals(cleanSort)) {
            orderClause = " ORDER BY added_at DESC, title COLLATE NOCASE ASC ";
        } else {
            // Ordem fiel à estante do Moon+: fixados no topo primeiro, depois ordem customizada, depois título
            orderClause =
                " ORDER BY is_pinned DESC, " +
                "CASE WHEN is_pinned=1 THEN pinned_order ELSE 999999 END ASC, " +
                "CASE WHEN custom_sort>0 THEN 0 ELSE 1 END ASC, custom_sort ASC, " +
                "title COLLATE NOCASE ASC ";
        }

        String[] argArray = args.toArray(new String[0]);
        int totalMatches = 0;
        try (Cursor c = db.rawQuery("SELECT COUNT(*) FROM library_books" + where, argArray)) {
            if (c.moveToFirst()) totalMatches = c.getInt(0);
        }

        int safeLimit = Math.max(10, Math.min(200, limit <= 0 ? 60 : limit));
        int safeOffset = Math.max(0, offset);

        JSArray items = new JSArray();
        String sql =
            "SELECT id, path, file_name, title, author, description, format, category_path, group_name, subgroup_name, " +
            "cover_path, is_favorite, is_pinned, pinned_order, custom_sort, rating, added_at, last_opened_at, " +
            "current_page, total_pages, current_chapter, progress_pct " +
            "FROM library_books" + where + orderClause + " LIMIT " + safeLimit + " OFFSET " + safeOffset;

        try (Cursor c = db.rawQuery(sql, argArray)) {
            while (c.moveToNext()) {
                JSObject row = new JSObject();
                row.put("id", c.getLong(0));
                row.put("path", c.getString(1));
                row.put("fileName", c.getString(2));
                row.put("title", c.getString(3));
                row.put("author", c.getString(4));
                row.put("description", c.getString(5));
                row.put("format", c.getString(6));
                row.put("categoryPath", c.getString(7));
                row.put("groupName", c.getString(8));
                row.put("subgroupName", c.getString(9));
                row.put("coverPath", c.getString(10));
                row.put("isFavorite", c.getInt(11) == 1);
                row.put("isPinned", c.getInt(12) == 1);
                row.put("pinnedOrder", c.getInt(13));
                row.put("customSort", c.getInt(14));
                row.put("rating", c.getDouble(15));
                row.put("addedAt", c.getLong(16));
                row.put("lastOpenedAt", c.getLong(17));
                row.put("currentPage", c.getInt(18));
                row.put("totalPages", c.getInt(19));
                row.put("currentChapter", c.getInt(20));
                row.put("progressPct", c.getDouble(21));
                items.put(row);
            }
        }

        JSObject out = new JSObject();
        out.put("total", totalMatches);
        out.put("offset", safeOffset);
        out.put("limit", safeLimit);
        out.put("items", items);
        return out;
    }

    public JSObject updateBookMeta(long id, String title, String author, String categoryPath, Boolean isFavorite, Boolean isPinned) {
        SQLiteDatabase db = getWritableDatabase();
        ContentValues cv = new ContentValues();
        if (title != null && !title.trim().isEmpty()) cv.put("title", title.trim());
        if (author != null) cv.put("author", author.trim());
        if (categoryPath != null) {
            String norm = normalizeCategoryPath(categoryPath);
            String[] parts = splitGroupAndSubgroup(norm);
            cv.put("category_path", norm);
            cv.put("group_name", parts[0]);
            cv.put("subgroup_name", parts[1]);
            if (!norm.isEmpty()) {
                Set<String> prefixes = new LinkedHashSet<>();
                registerHierarchyPrefixes(norm, prefixes);
                long now = System.currentTimeMillis();
                for (String pref : prefixes) {
                    ContentValues gcv = new ContentValues();
                    gcv.put("path", pref);
                    gcv.put("sort_order", 0);
                    gcv.put("created_at", now);
                    db.insertWithOnConflict("library_groups", null, gcv, SQLiteDatabase.CONFLICT_IGNORE);
                }
            }
        }
        if (isFavorite != null) cv.put("is_favorite", isFavorite ? 1 : 0);
        if (isPinned != null) {
            cv.put("is_pinned", isPinned ? 1 : 0);
            if (isPinned) {
                int maxPin = 0;
                try (Cursor c = db.rawQuery("SELECT MAX(pinned_order) FROM library_books WHERE is_pinned=1", null)) {
                    if (c.moveToFirst()) maxPin = c.getInt(0);
                }
                cv.put("pinned_order", maxPin + 1);
            } else {
                cv.put("pinned_order", 0);
            }
        }

        int updated = cv.size() > 0 ? db.update("library_books", cv, "id=?", new String[] { String.valueOf(id) }) : 0;
        JSObject out = new JSObject();
        out.put("ok", updated > 0);
        return out;
    }

    public JSObject updateReadingProgress(long id, int currentPage, int totalPages, int currentChapter, double progressPct) {
        SQLiteDatabase db = getWritableDatabase();
        ContentValues cv = new ContentValues();
        cv.put("last_opened_at", System.currentTimeMillis());
        if (currentPage >= 0) cv.put("current_page", currentPage);
        if (totalPages > 0) cv.put("total_pages", totalPages);
        if (currentChapter >= 0) cv.put("current_chapter", currentChapter);
        cv.put("progress_pct", Math.max(0.0, Math.min(100.0, progressPct)));
        int updated = db.update("library_books", cv, "id=?", new String[] { String.valueOf(id) });
        JSObject out = new JSObject();
        out.put("ok", updated > 0);
        return out;
    }

    public JSObject removeBookFromCatalog(long id) {
        SQLiteDatabase db = getWritableDatabase();
        int del = db.delete("library_books", "id=?", new String[] { String.valueOf(id) });
        JSObject out = new JSObject();
        out.put("ok", del > 0);
        return out;
    }

    public JSObject createGroup(String rawPath) {
        String norm = normalizeCategoryPath(rawPath);
        if (norm.isEmpty()) {
            JSObject err = new JSObject();
            err.put("ok", false);
            return err;
        }
        SQLiteDatabase db = getWritableDatabase();
        Set<String> prefixes = new LinkedHashSet<>();
        registerHierarchyPrefixes(norm, prefixes);
        long now = System.currentTimeMillis();
        for (String pref : prefixes) {
            ContentValues gcv = new ContentValues();
            gcv.put("path", pref);
            gcv.put("sort_order", 0);
            gcv.put("created_at", now);
            db.insertWithOnConflict("library_groups", null, gcv, SQLiteDatabase.CONFLICT_IGNORE);
        }
        JSObject out = new JSObject();
        out.put("ok", true);
        out.put("path", norm);
        return out;
    }

    public JSObject renameGroup(String oldPathRaw, String newPathRaw) {
        String oldPath = normalizeCategoryPath(oldPathRaw);
        String newPath = normalizeCategoryPath(newPathRaw);
        if (oldPath.isEmpty() || newPath.isEmpty() || oldPath.equals(newPath)) {
            JSObject res = new JSObject();
            res.put("ok", false);
            return res;
        }

        SQLiteDatabase db = getWritableDatabase();
        db.beginTransaction();
        try {
            // Atualiza todos os grupos e subgrupos afetados
            List<String> matchedGroups = new ArrayList<>();
            try (Cursor c = db.rawQuery(
                "SELECT path FROM library_groups WHERE path=? OR path LIKE ?",
                new String[] { oldPath, oldPath + "/%" }
            )) {
                while (c.moveToNext()) matchedGroups.add(c.getString(0));
            }

            long now = System.currentTimeMillis();
            for (String g : matchedGroups) {
                String replaced = g.equals(oldPath) ? newPath : newPath + g.substring(oldPath.length());
                db.delete("library_groups", "path=?", new String[] { g });
                Set<String> prefixes = new LinkedHashSet<>();
                registerHierarchyPrefixes(replaced, prefixes);
                for (String pref : prefixes) {
                    ContentValues gcv = new ContentValues();
                    gcv.put("path", pref);
                    gcv.put("sort_order", 0);
                    gcv.put("created_at", now);
                    db.insertWithOnConflict("library_groups", null, gcv, SQLiteDatabase.CONFLICT_IGNORE);
                }
            }

            // Atualiza os livros pertencentes ao grupo e seus subgrupos
            List<long[]> bookUpdatesIds = new ArrayList<>();
            List<String> bookUpdatesCats = new ArrayList<>();
            try (Cursor c = db.rawQuery(
                "SELECT id, category_path FROM library_books WHERE category_path=? OR category_path LIKE ?",
                new String[] { oldPath, oldPath + "/%" }
            )) {
                while (c.moveToNext()) {
                    long bid = c.getLong(0);
                    String curCat = c.getString(1);
                    String nextCat = curCat.equals(oldPath) ? newPath : newPath + curCat.substring(oldPath.length());
                    bookUpdatesIds.add(new long[] { bid });
                    bookUpdatesCats.add(nextCat);
                }
            }

            for (int i = 0; i < bookUpdatesIds.size(); i++) {
                String nextCat = normalizeCategoryPath(bookUpdatesCats.get(i));
                String[] parts = splitGroupAndSubgroup(nextCat);
                ContentValues cv = new ContentValues();
                cv.put("category_path", nextCat);
                cv.put("group_name", parts[0]);
                cv.put("subgroup_name", parts[1]);
                db.update("library_books", cv, "id=?", new String[] { String.valueOf(bookUpdatesIds.get(i)[0]) });
            }

            db.setTransactionSuccessful();
        } finally {
            db.endTransaction();
        }

        JSObject out = new JSObject();
        out.put("ok", true);
        out.put("newPath", newPath);
        return out;
    }

    public JSObject deleteGroup(String rawPath) {
        String norm = normalizeCategoryPath(rawPath);
        if (norm.isEmpty()) {
            JSObject out = new JSObject();
            out.put("ok", false);
            return out;
        }
        SQLiteDatabase db = getWritableDatabase();
        db.beginTransaction();
        try {
            db.delete("library_groups", "path=? OR path LIKE ?", new String[] { norm, norm + "/%" });
            ContentValues cv = new ContentValues();
            cv.put("category_path", "");
            cv.put("group_name", "");
            cv.put("subgroup_name", "");
            db.update("library_books", cv, "category_path=? OR category_path LIKE ?", new String[] { norm, norm + "/%" });
            db.setTransactionSuccessful();
        } finally {
            db.endTransaction();
        }
        JSObject out = new JSObject();
        out.put("ok", true);
        return out;
    }
}

// FIM LibraryCatalogDb.java

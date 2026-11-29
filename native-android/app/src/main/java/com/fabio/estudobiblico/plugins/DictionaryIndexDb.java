package com.fabio.estudobiblico.plugins;

import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import android.database.sqlite.SQLiteOpenHelper;
import android.database.sqlite.SQLiteStatement;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;

import java.io.File;
import java.text.Normalizer;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

public class DictionaryIndexDb extends SQLiteOpenHelper {

    private static final String DB_NAME = "estudo_biblico_dict_index.db";
    private static final int DB_VERSION = 1;
    private static final int READONLY_FLAGS =
            SQLiteDatabase.OPEN_READONLY | SQLiteDatabase.NO_LOCALIZED_COLLATORS;

    private static final String[] PREFERRED_TABLES = {
            "dictionary", "dict", "lexicon", "topics", "entries", "terms"
    };
    private static final String[] WORD_COLS = {
            "word", "topic", "key", "term", "entry", "strong", "headword", "title"
    };
    private static final String[] DATA_COLS = {
            "data", "definition", "text", "content", "body", "meaning", "gloss", "description"
    };

    private static final Pattern STRONG_PATTERN =
            Pattern.compile("^([GHgh])\\s*0*(\\d+)([A-Za-z]?)$");
    private static final Pattern COMBINING_MARKS =
            Pattern.compile("\\p{Mn}+");
    private static final Pattern EDGE_PUNCT =
            Pattern.compile("^[\\p{P}\\p{S}\\s]+|[\\p{P}\\p{S}\\s]+$");
    private static final Pattern MULTI_SPACE =
            Pattern.compile("\\s+");

    private final Object writeLock = new Object();
    private final AtomicBoolean indexing = new AtomicBoolean(false);
    private final AtomicInteger indexedCount = new AtomicInteger(0);
    private final AtomicInteger totalCount = new AtomicInteger(0);

    public static class ModuleMeta {
        public final String path;
        public final long fileSize;
        public final long lastModified;

        public ModuleMeta(String path, long fileSize, long lastModified) {
            this.path = path;
            this.fileSize = fileSize;
            this.lastModified = lastModified;
        }
    }

    private static class ExistingModule {
        final long id;
        final long fileSize;
        final long lastModified;

        ExistingModule(long id, long fileSize, long lastModified) {
            this.id = id;
            this.fileSize = fileSize;
            this.lastModified = lastModified;
        }
    }

    private static class TermMatch {
        final String path;
        final String word;
        final int priority;
        final boolean exactRaw;

        TermMatch(String path, String word, int priority, boolean exactRaw) {
            this.path = path;
            this.word = word;
            this.priority = priority;
            this.exactRaw = exactRaw;
        }
    }

    public DictionaryIndexDb(Context context) {
        super(context, DB_NAME, null, DB_VERSION);
    }

    @Override
    public void onConfigure(SQLiteDatabase db) {
        super.onConfigure(db);
        db.setForeignKeyConstraintsEnabled(true);
        db.enableWriteAheadLogging();
    }

    @Override
    public void onCreate(SQLiteDatabase db) {
        db.execSQL(
                "CREATE TABLE indexed_dict_modules ("
                        + "id INTEGER PRIMARY KEY AUTOINCREMENT, "
                        + "path TEXT NOT NULL UNIQUE, "
                        + "file_size INTEGER NOT NULL DEFAULT 0, "
                        + "last_modified INTEGER NOT NULL DEFAULT 0, "
                        + "term_count INTEGER NOT NULL DEFAULT 0, "
                        + "status INTEGER NOT NULL DEFAULT 1"
                        + ")"
        );

        db.execSQL(
                "CREATE TABLE terms ("
                        + "module_id INTEGER NOT NULL REFERENCES indexed_dict_modules(id) ON DELETE CASCADE, "
                        + "term_norm TEXT NOT NULL, "
                        + "word TEXT NOT NULL"
                        + ")"
        );

        db.execSQL("CREATE INDEX idx_dict_term_norm ON terms(term_norm)");
        db.execSQL("CREATE INDEX idx_dict_term_mod ON terms(module_id)");
    }

    @Override
    public void onUpgrade(SQLiteDatabase db, int oldVersion, int newVersion) {
        db.execSQL("DROP TABLE IF EXISTS terms");
        db.execSQL("DROP TABLE IF EXISTS indexed_dict_modules");
        onCreate(db);
    }

    public boolean isIndexing() {
        return indexing.get();
    }

    public int getIndexedCount() {
        return indexedCount.get();
    }

    public int getTotalCount() {
        return totalCount.get();
    }

    public boolean isUpToDate(List<ModuleMeta> currentModules) {
        if (currentModules == null || currentModules.isEmpty()) {
            return true;
        }
        Map<String, ExistingModule> existing = loadExistingMap(getReadableDatabase());
        if (existing.size() != currentModules.size()) {
            return false;
        }
        for (ModuleMeta m : currentModules) {
            ExistingModule ex = existing.get(m.path);
            if (ex == null || ex.fileSize != m.fileSize || ex.lastModified != m.lastModified) {
                return false;
            }
        }
        return true;
    }

    public JSObject syncModules(List<ModuleMeta> currentModules) {
        long t0 = System.currentTimeMillis();
        List<ModuleMeta> safeList = currentModules != null ? currentModules : new ArrayList<>();

        synchronized (writeLock) {
            indexing.set(true);
            totalCount.set(safeList.size());
            int newlyIndexed = 0;

            try {
                SQLiteDatabase db = getWritableDatabase();
                Map<String, ExistingModule> existing = loadExistingMap(db);
                Set<String> currentPaths = new HashSet<>();
                List<ModuleMeta> toScan = new ArrayList<>();

                for (ModuleMeta mod : safeList) {
                    if (mod == null || mod.path == null || mod.path.trim().isEmpty()) continue;
                    currentPaths.add(mod.path);
                    ExistingModule ex = existing.get(mod.path);
                    if (ex == null || ex.fileSize != mod.fileSize || ex.lastModified != mod.lastModified) {
                        toScan.add(mod);
                    }
                }

                List<String> toRemove = new ArrayList<>();
                for (String oldPath : existing.keySet()) {
                    if (!currentPaths.contains(oldPath)) {
                        toRemove.add(oldPath);
                    }
                }

                if (!toRemove.isEmpty()) {
                    db.beginTransaction();
                    try {
                        for (String p : toRemove) {
                            db.delete("indexed_dict_modules", "path = ?", new String[]{p});
                        }
                        db.setTransactionSuccessful();
                    } finally {
                        db.endTransaction();
                    }
                }

                int alreadyReady = Math.max(0, safeList.size() - toScan.size());
                indexedCount.set(alreadyReady);

                if (toScan.isEmpty()) {
                    JSObject ret = new JSObject();
                    ret.put("ready", true);
                    ret.put("indexing", false);
                    ret.put("indexedCount", safeList.size());
                    ret.put("totalCount", safeList.size());
                    ret.put("newlyIndexed", 0);
                    ret.put("elapsedMs", System.currentTimeMillis() - t0);
                    return ret;
                }

                SQLiteStatement insertTerm = db.compileStatement(
                        "INSERT INTO terms (module_id, term_norm, word) VALUES (?, ?, ?)"
                );

                try {
                    for (ModuleMeta mod : toScan) {
                        Map<String, String> termsByNorm = null;
                        int status = 1;
                        try {
                            termsByNorm = scanExternalDictionary(mod.path);
                            if (termsByNorm == null) {
                                status = 0;
                                termsByNorm = new LinkedHashMap<>();
                            }
                        } catch (Exception ignored) {
                            status = 0;
                            termsByNorm = new LinkedHashMap<>();
                        }

                        db.beginTransaction();
                        try {
                            db.delete("indexed_dict_modules", "path = ?", new String[]{mod.path});

                            ContentValues cv = new ContentValues();
                            cv.put("path", mod.path);
                            cv.put("file_size", mod.fileSize);
                            cv.put("last_modified", mod.lastModified);
                            cv.put("term_count", termsByNorm.size());
                            cv.put("status", status);
                            long modId = db.insertOrThrow("indexed_dict_modules", null, cv);

                            for (Map.Entry<String, String> entry : termsByNorm.entrySet()) {
                                insertTerm.clearBindings();
                                insertTerm.bindLong(1, modId);
                                insertTerm.bindString(2, entry.getKey());
                                insertTerm.bindString(3, entry.getValue());
                                insertTerm.executeInsert();
                            }

                            db.setTransactionSuccessful();
                            newlyIndexed++;
                        } finally {
                            db.endTransaction();
                        }

                        indexedCount.incrementAndGet();
                    }
                } finally {
                    insertTerm.close();
                }

                JSObject ret = new JSObject();
                ret.put("ready", true);
                ret.put("indexing", false);
                ret.put("indexedCount", safeList.size());
                ret.put("totalCount", safeList.size());
                ret.put("newlyIndexed", newlyIndexed);
                ret.put("elapsedMs", System.currentTimeMillis() - t0);
                return ret;
            } finally {
                indexing.set(false);
            }
        }
    }

    public JSArray queryTerm(String rawTerm, List<String> extraCandidates) {
        JSArray out = new JSArray();
        String trimmedRaw = rawTerm != null ? rawTerm.trim() : "";

        LinkedHashSet<String> normCandidates = new LinkedHashSet<>();
        String primaryNorm = normalizeTerm(trimmedRaw);
        if (!primaryNorm.isEmpty()) {
            normCandidates.add(primaryNorm);
        }
        if (extraCandidates != null) {
            for (String cand : extraCandidates) {
                if (normCandidates.size() >= 16) break;
                String n = normalizeTerm(cand);
                if (!n.isEmpty()) {
                    normCandidates.add(n);
                }
            }
        }

        if (normCandidates.isEmpty()) {
            return out;
        }

        List<String> argList = new ArrayList<>(normCandidates);
        Map<String, Integer> priorityByNorm = new HashMap<>();
        StringBuilder placeholders = new StringBuilder();
        for (int i = 0; i < argList.size(); i++) {
            priorityByNorm.put(argList.get(i), i);
            if (i > 0) placeholders.append(",");
            placeholders.append("?");
        }

        String sql = "SELECT m.path, t.word, t.term_norm "
                + "FROM terms t "
                + "JOIN indexed_dict_modules m ON m.id = t.module_id "
                + "WHERE t.term_norm IN (" + placeholders + ")";

        Map<String, TermMatch> bestByPath = new HashMap<>();
        SQLiteDatabase db = getReadableDatabase();

        try (Cursor cur = db.rawQuery(sql, argList.toArray(new String[0]))) {
            while (cur.moveToNext()) {
                String path = cur.getString(0);
                String word = cur.getString(1);
                String norm = cur.getString(2);

                int pri = priorityByNorm.containsKey(norm) ? priorityByNorm.get(norm) : 99;
                boolean isExactRaw = !trimmedRaw.isEmpty() && word.equalsIgnoreCase(trimmedRaw);

                TermMatch prev = bestByPath.get(path);
                if (prev == null
                        || pri < prev.priority
                        || (pri == prev.priority && isExactRaw && !prev.exactRaw)) {
                    bestByPath.put(path, new TermMatch(path, word, pri, isExactRaw));
                }
            }
        }

        for (TermMatch m : bestByPath.values()) {
            JSObject obj = new JSObject();
            obj.put("path", m.path);
            obj.put("word", m.word);
            obj.put("matchType", m.priority == 0 ? "exact" : "title");
            out.put(obj);
        }
        return out;
    }

    public static String normalizeTerm(String raw) {
        if (raw == null) return "";
        String s = raw.trim();
        if (s.isEmpty()) return "";

        Matcher sm = STRONG_PATTERN.matcher(s);
        if (sm.matches()) {
            String prefix = sm.group(1).toLowerCase(Locale.ROOT);
            String digits = sm.group(2);
            String suffix = sm.group(3) != null ? sm.group(3).toLowerCase(Locale.ROOT) : "";
            return prefix + digits + suffix;
        }

        String decomposed = Normalizer.normalize(s, Normalizer.Form.NFD);
        String noMarks = COMBINING_MARKS.matcher(decomposed).replaceAll("");
        String trimmed = EDGE_PUNCT.matcher(noMarks).replaceAll("");
        String collapsed = MULTI_SPACE.matcher(trimmed).replaceAll(" ").trim();
        return collapsed.toLowerCase(Locale.ROOT);
    }

    private Map<String, ExistingModule> loadExistingMap(SQLiteDatabase db) {
        Map<String, ExistingModule> map = new HashMap<>();
        try (Cursor c = db.rawQuery(
                "SELECT id, path, file_size, last_modified FROM indexed_dict_modules", null)) {
            while (c.moveToNext()) {
                long id = c.getLong(0);
                String path = c.getString(1);
                long size = c.getLong(2);
                long mod = c.getLong(3);
                map.put(path, new ExistingModule(id, size, mod));
            }
        }
        return map;
    }

    private Map<String, String> scanExternalDictionary(String modulePath) {
        File file = new File(modulePath);
        if (!file.exists() || !file.isFile() || !file.canRead()) {
            return null;
        }

        SQLiteDatabase extDb = null;
        try {
            extDb = SQLiteDatabase.openDatabase(modulePath, null, READONLY_FLAGS);
            String tableName = detectDictionaryTable(extDb);
            if (tableName == null || tableName.isEmpty()) {
                return null;
            }

            List<String> cols = readTableColumns(extDb, tableName);
            String wordCol = pickColumn(cols, WORD_COLS);
            String dataCol = pickColumn(cols, DATA_COLS);
            if (wordCol == null || (dataCol == null && cols.size() < 2)) {
                return null;
            }

            String qTable = quoteIdent(tableName);
            String qWord = quoteIdent(wordCol);
            String sql = "SELECT " + qWord + " FROM " + qTable
                    + " WHERE " + qWord + " IS NOT NULL AND TRIM(" + qWord + ") != ''";

            Map<String, String> byNorm = new LinkedHashMap<>();
            try (Cursor cur = extDb.rawQuery(sql, null)) {
                while (cur.moveToNext()) {
                    String rawWord = cur.getString(0);
                    if (rawWord == null) continue;
                    String cleanWord = MULTI_SPACE.matcher(rawWord).replaceAll(" ").trim();
                    if (cleanWord.isEmpty()) continue;

                    String norm = normalizeTerm(cleanWord);
                    if (norm.isEmpty()) continue;

                    if (!byNorm.containsKey(norm)) {
                        byNorm.put(norm, cleanWord);
                    }
                }
            }
            return byNorm;
        } finally {
            if (extDb != null && extDb.isOpen()) {
                try {
                    extDb.close();
                } catch (Exception ignored) {
                }
            }
        }
    }

    private String detectDictionaryTable(SQLiteDatabase db) {
        List<String> tables = new ArrayList<>();
        try (Cursor cur = db.rawQuery("SELECT name FROM sqlite_master WHERE type='table'", null)) {
            while (cur.moveToNext()) {
                String name = cur.getString(0);
                if (name != null && !name.isEmpty()) {
                    tables.add(name);
                }
            }
        }

        for (String pref : PREFERRED_TABLES) {
            for (String t : tables) {
                if (t.equalsIgnoreCase(pref)) {
                    return t;
                }
            }
        }

        for (String t : tables) {
            String low = t.toLowerCase(Locale.ROOT);
            if (!low.startsWith("details")
                    && !low.startsWith("info")
                    && !low.startsWith("sqlite_")
                    && !low.startsWith("android_metadata")) {
                return t;
            }
        }
        return null;
    }

    private List<String> readTableColumns(SQLiteDatabase db, String tableName) {
        List<String> cols = new ArrayList<>();
        try (Cursor cur = db.rawQuery("PRAGMA table_info(" + quoteIdent(tableName) + ")", null)) {
            int nameIdx = cur.getColumnIndex("name");
            if (nameIdx < 0) nameIdx = 1;
            while (cur.moveToNext()) {
                String col = cur.getString(nameIdx);
                if (col != null && !col.isEmpty()) {
                    cols.add(col);
                }
            }
        }
        return cols;
    }

    private String pickColumn(List<String> cols, String[] candidates) {
        for (String cand : candidates) {
            for (String col : cols) {
                if (col.equalsIgnoreCase(cand)) {
                    return col;
                }
            }
        }
        return null;
    }

    private String quoteIdent(String name) {
        return "\"" + name.replace("\"", "\"\"") + "\"";
    }
}

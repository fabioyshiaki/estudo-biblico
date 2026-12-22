package com.fabio.estudobiblico.plugins;

import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import android.database.sqlite.SQLiteOpenHelper;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;

import java.io.File;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

public class SourceRegistryDb extends SQLiteOpenHelper {

    private static final String DB_NAME = "estudo_biblico_registry.db";
    // v2: content_hash (SHA-256) para mostrar uma vez só o mesmo módulo
    // registrado com nomes diferentes, sem apagar arquivo algum.
    private static final int DB_VERSION = 2;
    private volatile Set<String> registeredPathsCache = null;

    // O registro é aberto por mais de uma instância (plugin e
    // serviço de cópia dos módulos externos em segundo plano):
    // escrita é serializada entre instâncias para uma rodada não
    // apagar o que a outra acabou de registrar.
    private static final Object DB_WRITE_LOCK = new Object();

    public SourceRegistryDb(Context context) {
        super(context, DB_NAME, null, DB_VERSION);
    }

    @Override
    public void onConfigure(SQLiteDatabase db) {
        super.onConfigure(db);
        db.setForeignKeyConstraintsEnabled(true);
    }

    @Override
    public void onCreate(SQLiteDatabase db) {
        db.execSQL(
                "CREATE TABLE sources ("
                        + "id INTEGER PRIMARY KEY AUTOINCREMENT, "
                        + "path TEXT NOT NULL UNIQUE, "
                        + "source_mode TEXT NOT NULL, "
                        + "recursive INTEGER NOT NULL DEFAULT 0, "
                        + "resource_kind TEXT NOT NULL DEFAULT 'bible', "
                        + "format_id TEXT NOT NULL DEFAULT 'mysword_bbl', "
                        + "label TEXT NOT NULL, "
                        + "created_at INTEGER NOT NULL"
                        + ")"
        );

        db.execSQL(
                "CREATE TABLE modules ("
                        + "id INTEGER PRIMARY KEY AUTOINCREMENT, "
                        + "source_id INTEGER NOT NULL REFERENCES sources(id) ON DELETE CASCADE, "
                        + "path TEXT NOT NULL UNIQUE, "
                        + "file_name TEXT NOT NULL, "
                        + "title TEXT NOT NULL, "
                        + "abbr TEXT NOT NULL, "
                        + "description TEXT, "
                        + "language TEXT, "
                        + "has_strongs INTEGER NOT NULL DEFAULT 0, "
                        + "resource_kind TEXT NOT NULL DEFAULT 'bible', "
                        + "format_id TEXT NOT NULL DEFAULT 'mysword_bbl', "
                        + "file_size INTEGER NOT NULL DEFAULT 0, "
                        + "last_modified INTEGER NOT NULL DEFAULT 0, "
                        + "is_favorite INTEGER NOT NULL DEFAULT 0, "
                        + "content_hash TEXT NOT NULL DEFAULT ''"
                        + ")"
        );

        db.execSQL("CREATE INDEX idx_modules_kind ON modules(resource_kind)");
        db.execSQL("CREATE INDEX idx_modules_source ON modules(source_id)");
    }

    @Override
    public void onUpgrade(SQLiteDatabase db, int oldVersion, int newVersion) {
        // Migração sem perda de dados: só acrescenta a coluna do hash de
        // conteúdo (vazia = ainda não calculado; calculado sob demanda
        // apenas para candidatos a duplicado na listagem).
        if (oldVersion < 2 && !hasColumn(db, "modules", "content_hash")) {
            db.execSQL("ALTER TABLE modules ADD COLUMN content_hash TEXT NOT NULL DEFAULT ''");
        }
    }

    private static boolean hasColumn(SQLiteDatabase db, String table, String column) {
        try (Cursor c = db.rawQuery("PRAGMA table_info(" + table + ")", null)) {
            while (c.moveToNext()) {
                if (column.equalsIgnoreCase(c.getString(1))) return true;
            }
        } catch (Exception ignored) {
        }
        return false;
    }

    public long upsertSource(
            String path,
            String mode,
            boolean recursive,
            String resourceKind,
            String formatId,
            String label
    ) {
        synchronized (DB_WRITE_LOCK) {
            return upsertSourceLocked(path, mode, recursive, resourceKind, formatId, label);
        }
    }

    private synchronized long upsertSourceLocked(
            String path,
            String mode,
            boolean recursive,
            String resourceKind,
            String formatId,
            String label
    ) {
        SQLiteDatabase db = getWritableDatabase();
        long existingId = -1;

        try (Cursor c = db.rawQuery("SELECT id FROM sources WHERE path = ? LIMIT 1", new String[]{path})) {
            if (c.moveToFirst()) {
                existingId = c.getLong(0);
            }
        }

        ContentValues cv = new ContentValues();
        cv.put("path", path);
        cv.put("source_mode", mode);
        cv.put("recursive", recursive ? 1 : 0);
        cv.put("resource_kind", resourceKind);
        cv.put("format_id", formatId);
        cv.put("label", label);

        if (existingId >= 0) {
            db.update("sources", cv, "id = ?", new String[]{String.valueOf(existingId)});
            return existingId;
        }

        cv.put("created_at", System.currentTimeMillis());
        return db.insertOrThrow("sources", null, cv);
    }

    public void replaceModulesForSource(long sourceId, List<ContentValues> items) {
        synchronized (DB_WRITE_LOCK) {
            replaceModulesForSourceLocked(sourceId, items);
        }
    }

    private synchronized void replaceModulesForSourceLocked(long sourceId, List<ContentValues> items) {
        SQLiteDatabase db = getWritableDatabase();
        db.beginTransaction();
        try {
            Map<String, Integer> prevFavorites = new HashMap<>();
            Map<String, String> prevHashes = new HashMap<>();
            try (Cursor c = db.rawQuery(
                    "SELECT path, is_favorite, content_hash, file_size, last_modified "
                            + "FROM modules WHERE source_id = ?",
                    new String[]{String.valueOf(sourceId)}
            )) {
                while (c.moveToNext()) {
                    prevFavorites.put(c.getString(0), c.getInt(1));
                    String hash = c.isNull(2) ? "" : c.getString(2);
                    if (hash != null && !hash.isEmpty()) {
                        // Hash só continua válido para o mesmo arquivo
                        // (mesmo tamanho e mesma data); arquivo substituído
                        // recalcula sob demanda na listagem.
                        prevHashes.put(c.getString(0),
                                hash + "|" + c.getLong(3) + "|" + c.getLong(4));
                    }
                }
            }

            db.delete("modules", "source_id = ?", new String[]{String.valueOf(sourceId)});

            for (ContentValues item : items) {
                ContentValues copy = new ContentValues(item);
                copy.put("source_id", sourceId);
                String modPath = copy.getAsString("path");
                if (modPath != null && prevFavorites.containsKey(modPath)) {
                    copy.put("is_favorite", prevFavorites.get(modPath));
                }
                preserveContentHash(copy, prevHashes);
                db.insertWithOnConflict("modules", null, copy, SQLiteDatabase.CONFLICT_REPLACE);
            }
            db.setTransactionSuccessful();
        } finally {
            db.endTransaction();
            registeredPathsCache = null;
        }
    }

    public List<String> deleteSource(long sourceId) {
        synchronized (DB_WRITE_LOCK) {
            return deleteSourceLocked(sourceId);
        }
    }

    private synchronized List<String> deleteSourceLocked(long sourceId) {
        SQLiteDatabase db = getWritableDatabase();
        List<String> removedPaths = new ArrayList<>();

        try (Cursor c = db.rawQuery(
                "SELECT path FROM modules WHERE source_id = ?",
                new String[]{String.valueOf(sourceId)}
        )) {
            while (c.moveToNext()) {
                removedPaths.add(c.getString(0));
            }
        }

        db.delete("sources", "id = ?", new String[]{String.valueOf(sourceId)});
        registeredPathsCache = null;
        return removedPaths;
    }

    public synchronized JSArray listSources() {
        SQLiteDatabase db = getReadableDatabase();
        JSArray result = new JSArray();
        String sql = "SELECT s.id, s.path, s.source_mode, s.recursive, s.resource_kind, "
                + "s.format_id, s.label, s.created_at, "
                + "(SELECT COUNT(*) FROM modules m WHERE m.source_id = s.id) AS module_count "
                + "FROM sources s ORDER BY s.created_at DESC";

        try (Cursor c = db.rawQuery(sql, null)) {
            while (c.moveToNext()) {
                JSObject obj = new JSObject();
                obj.put("id", c.getLong(0));
                obj.put("path", c.getString(1));
                obj.put("sourceMode", c.getString(2));
                obj.put("recursive", c.getInt(3) == 1);
                obj.put("resourceKind", c.getString(4));
                obj.put("formatId", c.getString(5));
                obj.put("label", c.getString(6));
                obj.put("createdAt", c.getLong(7));
                obj.put("moduleCount", c.getInt(8));
                result.put(obj);
            }
        }
        return result;
    }

    public synchronized List<JSObject> getAllSourceRecords() {
        JSArray arr = listSources();
        List<JSObject> list = new ArrayList<>();
        for (int i = 0; i < arr.length(); i++) {
            try {
                list.add(JSObject.fromJSONObject(arr.getJSONObject(i)));
            } catch (Exception ignored) {
            }
        }
        return list;
    }

    /**
     * Lista os módulos registrados mostrando UMA vez só o mesmo conteúdo
     * registrado com nomes/caminhos diferentes (pedido do Fabio,
     * 18/12/2026: ACAIPT/AquiferPT duplicados na tela). Nenhum arquivo é
     * apagado nem o registro é removido: só a listagem esconde as cópias
     * idênticas e informa em duplicatePaths onde elas estão.
     *
     * Detecção por conteúdo: candidatos são módulos do mesmo formato e
     * mesmo tamanho; só deles se calcula o SHA-256 (uma vez, guardado em
     * content_hash e preservado nas sincronizações enquanto tamanho e
     * data não mudarem). Arquivo ilegível/ausente nunca é escondido.
     * Caminho preservado: favorito, depois nome sem sufixo de download
     * repetido ("(1)", "_1"...), depois pasta EstudoBiblico/Modulos,
     * depois o mais recente.
     */
    public synchronized JSArray listModules(String resourceKind) {
        SQLiteDatabase db = getReadableDatabase();
        List<JSObject> rows = new ArrayList<>();
        String columns = "id, source_id, path, file_name, title, abbr, description, language, "
                + "has_strongs, resource_kind, format_id, file_size, last_modified, is_favorite, "
                + "content_hash";
        String sql;
        String[] args;

        if (resourceKind != null && !resourceKind.trim().isEmpty()) {
            sql = "SELECT " + columns + " FROM modules WHERE resource_kind = ?";
            args = new String[]{resourceKind.trim()};
        } else {
            sql = "SELECT " + columns + " FROM modules";
            args = null;
        }

        try (Cursor c = db.rawQuery(sql, args)) {
            while (c.moveToNext()) {
                JSObject obj = new JSObject();
                obj.put("id", c.getLong(0));
                obj.put("sourceId", c.getLong(1));
                obj.put("path", c.getString(2));
                obj.put("fileName", c.getString(3));
                obj.put("title", c.getString(4));
                obj.put("abbr", c.getString(5));
                obj.put("description", c.isNull(6) ? "" : c.getString(6));
                obj.put("language", c.isNull(7) ? "" : c.getString(7));
                obj.put("hasStrongs", c.getInt(8) == 1);
                obj.put("resourceKind", c.getString(9));
                obj.put("formatId", c.getString(10));
                obj.put("fileSize", c.getLong(11));
                obj.put("lastModified", c.getLong(12));
                obj.put("isFavorite", c.getInt(13) == 1);
                obj.put("contentHash", c.isNull(14) ? "" : c.getString(14));
                rows.add(obj);
            }
        }
        // Favoritos primeiro; título em ordem pt-BR (acento junto da
        // base, nunca depois do Z — COLLATE NOCASE só dobra ASCII).
        Collections.sort(rows, (a, b) -> {
            int fav = Boolean.compare(b.optBoolean("isFavorite", false),
                    a.optBoolean("isFavorite", false));
            if (fav != 0) return fav;
            return PtTextOrder.compare(a.optString("title", ""), b.optString("title", ""));
        });
        return dedupeIdenticalModules(rows);
    }

    /**
     * Todos os módulos registrados, sem esconder cópia nenhuma: é a
     * lista crua que a limpeza de versões antigas
     * (ModuleVersionCleanup, ordem do Fabio em 21/12/2026) confere
     * antes de apagar qualquer arquivo — só caminho que está aqui
     * pode sair do aparelho por aquela limpeza.
     */
    public synchronized JSArray listAllModuleRecords() {
        SQLiteDatabase db = getReadableDatabase();
        JSArray result = new JSArray();
        String sql = "SELECT id, source_id, path, file_name, title, abbr, description, language, "
                + "has_strongs, resource_kind, format_id, file_size, last_modified, is_favorite, "
                + "content_hash FROM modules";
        try (Cursor c = db.rawQuery(sql, null)) {
            while (c.moveToNext()) {
                JSObject obj = new JSObject();
                obj.put("id", c.getLong(0));
                obj.put("sourceId", c.getLong(1));
                obj.put("path", c.getString(2));
                obj.put("fileName", c.getString(3));
                obj.put("title", c.getString(4));
                obj.put("abbr", c.getString(5));
                obj.put("description", c.isNull(6) ? "" : c.getString(6));
                obj.put("language", c.isNull(7) ? "" : c.getString(7));
                obj.put("hasStrongs", c.getInt(8) == 1);
                obj.put("resourceKind", c.getString(9));
                obj.put("formatId", c.getString(10));
                obj.put("fileSize", c.getLong(11));
                obj.put("lastModified", c.getLong(12));
                obj.put("isFavorite", c.getInt(13) == 1);
                obj.put("contentHash", c.isNull(14) ? "" : c.getString(14));
                result.put(obj);
            }
        }
        return result;
    }

    private JSArray dedupeIdenticalModules(List<JSObject> rows) {
        // Candidatos: mesmo formato + mesmo tamanho (> 0). Tamanho único
        // na lista não pode ser cópia de outro módulo listado.
        Map<String, Integer> candidateCounts = new HashMap<>();
        for (JSObject row : rows) {
            String key = candidateKey(row);
            if (!key.isEmpty()) {
                candidateCounts.put(key, candidateCounts.containsKey(key)
                        ? candidateCounts.get(key) + 1 : 1);
            }
        }

        Map<String, JSObject> keptByContent = new LinkedHashMap<>();
        Map<String, List<String>> duplicatePathsByContent = new HashMap<>();
        List<JSObject> ordered = new ArrayList<>();
        for (JSObject row : rows) {
            String candidate = candidateKey(row);
            String contentKey = "";
            if (!candidate.isEmpty()
                    && candidateCounts.containsKey(candidate)
                    && candidateCounts.get(candidate) > 1) {
                String hash = row.optString("contentHash", "");
                if (hash == null || hash.isEmpty()) {
                    hash = computeAndStoreContentHash(row);
                    if (!hash.isEmpty()) row.put("contentHash", hash);
                }
                if (hash != null && !hash.isEmpty()) {
                    contentKey = candidate + "|" + hash;
                }
            }
            if (contentKey.isEmpty()) {
                ordered.add(row);
                continue;
            }
            JSObject kept = keptByContent.get(contentKey);
            if (kept == null) {
                keptByContent.put(contentKey, row);
                ordered.add(row);
                continue;
            }
            // Cópia idêntica: fica o caminho melhor; o outro só é
            // anotado. Duplicado na pasta externa e na pasta do
            // aplicativo: usa sempre a da pasta do aplicativo
            // (Fabio, 21/12/2026 às 22:39); favorito da escondida
            // é herdado pela mostrada.
            JSObject winner = preferredDuplicate(kept, row);
            JSObject loser = winner == kept ? row : kept;
            if (loser.optBoolean("isFavorite", false)
                    && !winner.optBoolean("isFavorite", false)) {
                winner.put("isFavorite", true);
            }
            if (winner != kept) {
                ordered.set(ordered.indexOf(kept), winner);
                keptByContent.put(contentKey, winner);
            }
            List<String> dupPaths = duplicatePathsByContent.get(contentKey);
            if (dupPaths == null) {
                dupPaths = new ArrayList<>();
                duplicatePathsByContent.put(contentKey, dupPaths);
            }
            String loserPath = loser.optString("path", "");
            if (loserPath != null && !loserPath.isEmpty() && !dupPaths.contains(loserPath)) {
                dupPaths.add(loserPath);
            }
        }

        JSArray result = new JSArray();
        for (JSObject row : ordered) {
            String candidate = candidateKey(row);
            String hash = row.optString("contentHash", "");
            List<String> dupPaths = (candidate.isEmpty() || hash == null || hash.isEmpty())
                    ? null
                    : duplicatePathsByContent.get(candidate + "|" + hash);
            if (dupPaths != null && !dupPaths.isEmpty()) {
                JSArray paths = new JSArray();
                for (String p : dupPaths) paths.put(p);
                row.put("duplicatePaths", paths);
                row.put("duplicateCount", dupPaths.size());
            }
            result.put(row);
        }
        return result;
    }

    private static String candidateKey(JSObject row) {
        long size = row.optLong("fileSize", 0);
        if (size <= 0) return "";
        String format = row.optString("formatId", "");
        return (format == null ? "" : format) + "|" + size;
    }

    private String computeAndStoreContentHash(JSObject row) {
        String path = row.optString("path", "");
        if (path == null || path.isEmpty()) return "";
        File file = new File(path);
        // Só hasheia se o arquivo em disco ainda é o registrado (mesmo
        // tamanho e mesma data); senão espera a próxima sincronização.
        if (!file.isFile()
                || file.length() != row.optLong("fileSize", -1)
                || file.lastModified() != row.optLong("lastModified", -1)) {
            return "";
        }
        String hash = StorageBrowser.contentHashSha256(file);
        if (hash.isEmpty()) return "";
        try {
            ContentValues cv = new ContentValues();
            cv.put("content_hash", hash);
            getWritableDatabase().update("modules", cv,
                    "id = ? AND file_size = ? AND last_modified = ?",
                    new String[]{
                            String.valueOf(row.optLong("id", -1)),
                            String.valueOf(row.optLong("fileSize", 0)),
                            String.valueOf(row.optLong("lastModified", 0))
                    });
        } catch (Exception ignored) {
            // Sem gravar, o hash vale para esta listagem e recalcula na
            // próxima; nunca derruba a listagem por isso.
        }
        return hash;
    }

    private static JSObject preferredDuplicate(JSObject a, JSObject b) {
        int scoreA = duplicatePreferenceScore(a);
        int scoreB = duplicatePreferenceScore(b);
        if (scoreA != scoreB) return scoreA > scoreB ? a : b;
        long modifiedA = a.optLong("lastModified", 0);
        long modifiedB = b.optLong("lastModified", 0);
        if (modifiedA != modifiedB) return modifiedA > modifiedB ? a : b;
        String pathA = a.optString("path", "");
        String pathB = b.optString("path", "");
        return (pathA == null ? 0 : pathA.length())
                <= (pathB == null ? 0 : pathB.length()) ? a : b;
    }

    private static int duplicatePreferenceScore(JSObject row) {
        int score = 0;
        String path = row.optString("path", "");
        // Pasta do aplicativo vence qualquer duplicado idêntico de
        // fora dela (Fabio, 21/12/2026 às 22:39), inclusive favorito
        // externo — o favorito é herdado pela cópia mostrada.
        if (path != null && ExternalModuleCopier.isInsideAppModulesDir(path)) {
            score += 16;
        } else if (path != null && path.replace('\\', '/')
                .toLowerCase(Locale.ROOT).contains("/estudobiblico/modulos/")) {
            score += 2;
        }
        if (row.optBoolean("isFavorite", false)) score += 8;
        String fileName = row.optString("fileName", "");
        if (fileName != null && !hasRepeatedDownloadSuffix(fileName)) score += 4;
        return score;
    }

    private static boolean hasRepeatedDownloadSuffix(String fileName) {
        String lower = fileName.toLowerCase(Locale.ROOT).trim();
        // "Nome (1).ebapp", "Nome(2).dct.mybible", "Nome.ebapp (1)",
        // "Nome_1.ebapp", "Nome-1.ebapp", "Nome 1.ebapp"
        return lower.matches(".*\\(\\d+\\)(\\.[a-z0-9]+)+$")
                || lower.matches(".*(\\.[a-z0-9]+)+\\s*\\(\\d+\\)$")
                || lower.matches(".*[_\\- ]\\d+(\\.[a-z0-9]+)+$");
    }

    private static void preserveContentHash(ContentValues copy, Map<String, String> prevHashes) {
        String existing = copy.getAsString("content_hash");
        if (existing != null && !existing.isEmpty()) return;
        String modPath = copy.getAsString("path");
        if (modPath == null) return;
        String prev = prevHashes.get(modPath);
        if (prev == null) return;
        String[] parts = prev.split("\\|", -1);
        if (parts.length != 3) return;
        Long size = copy.getAsLong("file_size");
        Long modified = copy.getAsLong("last_modified");
        if (size != null && modified != null
                && parts[1].equals(String.valueOf(size))
                && parts[2].equals(String.valueOf(modified))) {
            copy.put("content_hash", parts[0]);
        } else {
            copy.put("content_hash", "");
        }
    }

    public synchronized Map<String, long[]> getModulesStatForSource(long sourceId) {
        SQLiteDatabase db = getReadableDatabase();
        Map<String, long[]> map = new HashMap<>();
        try (Cursor c = db.rawQuery(
                "SELECT path, file_size, last_modified FROM modules WHERE source_id = ?",
                new String[]{String.valueOf(sourceId)}
        )) {
            while (c.moveToNext()) {
                map.put(c.getString(0), new long[]{c.getLong(1), c.getLong(2)});
            }
        }
        return map;
    }

    public void applySourceIncrementalSync(
            long sourceId,
            Set<String> keepPaths,
            List<ContentValues> freshOrUpdatedItems
    ) {
        synchronized (DB_WRITE_LOCK) {
            applySourceIncrementalSyncLocked(sourceId, keepPaths, freshOrUpdatedItems);
        }
    }

    private synchronized void applySourceIncrementalSyncLocked(
            long sourceId,
            Set<String> keepPaths,
            List<ContentValues> freshOrUpdatedItems
    ) {
        SQLiteDatabase db = getWritableDatabase();
        db.beginTransaction();
        try {
            Map<String, Integer> prevFavorites = new HashMap<>();
            Map<String, String> prevHashes = new HashMap<>();
            List<String> existingPaths = new ArrayList<>();
            try (Cursor c = db.rawQuery(
                    "SELECT path, is_favorite, content_hash, file_size, last_modified "
                            + "FROM modules WHERE source_id = ?",
                    new String[]{String.valueOf(sourceId)}
            )) {
                while (c.moveToNext()) {
                    String p = c.getString(0);
                    existingPaths.add(p);
                    prevFavorites.put(p, c.getInt(1));
                    String hash = c.isNull(2) ? "" : c.getString(2);
                    if (hash != null && !hash.isEmpty()) {
                        prevHashes.put(p, hash + "|" + c.getLong(3) + "|" + c.getLong(4));
                    }
                }
            }

            Set<String> updatedSet = new HashSet<>();
            for (ContentValues item : freshOrUpdatedItems) {
                String p = item.getAsString("path");
                if (p != null) updatedSet.add(p);
            }

            for (String p : existingPaths) {
                if ((keepPaths == null || !keepPaths.contains(p)) && !updatedSet.contains(p)) {
                    db.delete("modules", "source_id = ? AND path = ?", new String[]{String.valueOf(sourceId), p});
                }
            }

            for (ContentValues item : freshOrUpdatedItems) {
                ContentValues copy = new ContentValues(item);
                copy.put("source_id", sourceId);
                String modPath = copy.getAsString("path");
                if (modPath != null && prevFavorites.containsKey(modPath)) {
                    copy.put("is_favorite", prevFavorites.get(modPath));
                }
                preserveContentHash(copy, prevHashes);
                db.insertWithOnConflict("modules", null, copy, SQLiteDatabase.CONFLICT_REPLACE);
            }
            db.setTransactionSuccessful();
        } finally {
            db.endTransaction();
            registeredPathsCache = null;
        }
    }

    public boolean isRegisteredModulePath(String path) {
        if (path == null || path.trim().isEmpty()) {
            return false;
        }
        Set<String> cached = registeredPathsCache;
        if (cached == null) {
            cached = loadRegisteredPathsSnapshot();
        }
        return cached.contains(path);
    }

    private synchronized Set<String> loadRegisteredPathsSnapshot() {
        Set<String> existing = registeredPathsCache;
        if (existing != null) {
            return existing;
        }
        Set<String> paths = new HashSet<>();
        SQLiteDatabase db = getReadableDatabase();
        try (Cursor c = db.rawQuery("SELECT path FROM modules", null)) {
            while (c.moveToNext()) {
                String p = c.getString(0);
                if (p != null && !p.isEmpty()) {
                    paths.add(p);
                }
            }
        }
        Set<String> snapshot = Collections.unmodifiableSet(paths);
        registeredPathsCache = snapshot;
        return snapshot;
    }

    /**
     * Guarda o SHA-256 conferido de um módulo registrado (só se o
     * arquivo em disco continua o mesmo tamanho/data informados),
     * para a cópia dos módulos externos não reler arquivo grande a
     * cada rodada só para provar que o duplicado já está copiado.
     */
    public void updateContentHash(
            String path, String hash, long fileSize, long lastModified) {
        if (path == null || hash == null || hash.isEmpty()) return;
        synchronized (DB_WRITE_LOCK) {
            try {
                ContentValues cv = new ContentValues();
                cv.put("content_hash", hash);
                getWritableDatabase().update("modules", cv,
                        "path = ? AND file_size = ? AND last_modified = ?",
                        new String[]{path, String.valueOf(fileSize),
                                String.valueOf(lastModified)});
            } catch (Exception ignored) {
                // Sem gravar, recalcula na próxima rodada.
            }
        }
    }

    public void setModuleFavorite(long moduleId, boolean favorite) {
        synchronized (DB_WRITE_LOCK) {
            setModuleFavoriteLocked(moduleId, favorite);
        }
    }

    /** Favorito pelo caminho (cópia recém-registrada ainda sem id conhecido). */
    public void setModuleFavoriteByPath(String path, boolean favorite) {
        if (path == null || path.trim().isEmpty()) return;
        synchronized (DB_WRITE_LOCK) {
            try {
                ContentValues cv = new ContentValues();
                cv.put("is_favorite", favorite ? 1 : 0);
                getWritableDatabase().update("modules", cv,
                        "path = ?", new String[]{path.trim()});
            } catch (Exception ignored) {
            }
        }
    }

    private synchronized void setModuleFavoriteLocked(long moduleId, boolean favorite) {
        SQLiteDatabase db = getWritableDatabase();
        ContentValues cv = new ContentValues();
        cv.put("is_favorite", favorite ? 1 : 0);
        db.update("modules", cv, "id = ?", new String[]{String.valueOf(moduleId)});
    }

    /**
     * Remove do registro os módulos excluídos pelo usuário (Fabio,
     * 21/12/2026: excluir no seletor apaga também o arquivo). Só os
     * caminhos informados saem; a fonte continua registrada e os
     * demais módulos dela ficam intactos.
     */
    public int deleteModuleRecords(List<String> paths) {
        synchronized (DB_WRITE_LOCK) {
            return deleteModuleRecordsLocked(paths);
        }
    }

    private synchronized int deleteModuleRecordsLocked(List<String> paths) {
        if (paths == null || paths.isEmpty()) return 0;
        SQLiteDatabase db = getWritableDatabase();
        int removed = 0;
        db.beginTransaction();
        try {
            for (String path : paths) {
                if (path == null || path.trim().isEmpty()) continue;
                removed += db.delete("modules", "path = ?",
                        new String[]{path.trim()});
            }
            db.setTransactionSuccessful();
        } finally {
            db.endTransaction();
            registeredPathsCache = null;
        }
        return removed;
    }
}

package com.fabio.estudobiblico.plugins;

import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;

import org.json.JSONObject;

import java.io.File;
import java.util.LinkedHashMap;
import java.util.Locale;

public class SqlReadOnlyPool {

    private static final int OPEN_FLAGS =
            SQLiteDatabase.OPEN_READONLY | SQLiteDatabase.NO_LOCALIZED_COLLATORS;

    // Teto de linhas por consulta (auditoria 21/12/2026): acima do
    // maior uso legítimo conhecido (referências cruzadas inteiras,
    // ~337 mil), mas uma consulta descontrolada não monta milhões
    // de objetos na memória. Quem precisa de mais, pagina.
    private static final int MAX_ROWS = 1000000;

    // PRAGMAs de leitura permitidos. Qualquer outro (journal_mode,
    // writable_schema, foreign_keys=..., cache_size=...) é recusado:
    // módulo é somente leitura, sem exceção pela porta do PRAGMA.
    private static final java.util.Set<String> ALLOWED_PRAGMAS = new java.util.HashSet<>(
            java.util.Arrays.asList(
                    "table_info", "table_list", "index_list", "index_info",
                    "index_xinfo", "foreign_key_list", "user_version",
                    "application_id", "encoding", "integrity_check",
                    "quick_check", "database_list", "collation_list",
                    "function_list", "module_list", "pragma_list"));

    private static final class PoolEntry {
        final SQLiteDatabase db;
        int activeReaders = 0;
        boolean pendingClose = false;

        PoolEntry(SQLiteDatabase db) {
            this.db = db;
        }
    }

    private final int maxConnections;
    private final Object poolLock = new Object();
    private final LinkedHashMap<String, PoolEntry> pool;

    public SqlReadOnlyPool(int maxConnections) {
        this.maxConnections = Math.max(2, maxConnections);
        this.pool = new LinkedHashMap<>(16, 0.75f, true);
    }

    public JSArray query(String dbPath, String sql, String[] params) {
        validateReadOnlySql(sql);
        PoolEntry entry = acquireEntry(dbPath);
        JSArray rows = new JSArray();

        try (Cursor cursor = entry.db.rawQuery(sql.trim(), params)) {
            String[] columns = cursor.getColumnNames();
            int rowCount = 0;
            while (cursor.moveToNext()) {
                rowCount++;
                if (rowCount > MAX_ROWS) {
                    throw new IllegalStateException(
                            "Consulta passou do limite de " + MAX_ROWS
                            + " linhas; refine a busca ou pagine o resultado.");
                }
                JSObject row = new JSObject();
                for (int i = 0; i < columns.length; i++) {
                    String col = columns[i];
                    int type = cursor.getType(i);
                    switch (type) {
                        case Cursor.FIELD_TYPE_NULL:
                            row.put(col, JSONObject.NULL);
                            break;
                        case Cursor.FIELD_TYPE_INTEGER:
                            row.put(col, cursor.getLong(i));
                            break;
                        case Cursor.FIELD_TYPE_FLOAT:
                            row.put(col, cursor.getDouble(i));
                            break;
                        case Cursor.FIELD_TYPE_STRING:
                            row.put(col, cursor.getString(i));
                            break;
                        case Cursor.FIELD_TYPE_BLOB:
                            byte[] blob = cursor.getBlob(i);
                            int len = blob != null ? blob.length : 0;
                            row.put(col, "[BLOB " + len + " bytes]");
                            break;
                        default:
                            row.put(col, cursor.getString(i));
                            break;
                    }
                }
                rows.put(row);
            }
        } finally {
            releaseEntry(entry);
        }
        return rows;
    }

    public void closePath(String dbPath) {
        if (dbPath == null) {
            return;
        }
        SQLiteDatabase toClose = null;
        synchronized (poolLock) {
            PoolEntry entry = pool.remove(canonicalKey(dbPath));
            if (entry != null) {
                if (entry.activeReaders <= 0) {
                    toClose = entry.db;
                } else {
                    entry.pendingClose = true;
                }
            }
        }
        safeClose(toClose);
    }

    public void closeAll() {
        java.util.List<SQLiteDatabase> toClose = new java.util.ArrayList<>();
        synchronized (poolLock) {
            for (PoolEntry entry : pool.values()) {
                if (entry.activeReaders <= 0) {
                    toClose.add(entry.db);
                } else {
                    entry.pendingClose = true;
                }
            }
            pool.clear();
        }
        for (SQLiteDatabase db : toClose) {
            safeClose(db);
        }
    }

    // /sdcard/... e /storage/emulated/0/... são o mesmo arquivo: a
    // chave canônica evita abrir duas conexões para o mesmo módulo.
    private static String canonicalKey(String dbPath) {
        String clean = dbPath == null ? "" : dbPath.trim();
        try {
            return new File(clean).getCanonicalPath();
        } catch (Exception e) {
            return new File(clean).getAbsolutePath();
        }
    }

    private PoolEntry acquireEntry(String dbPath) {
        if (dbPath == null || dbPath.trim().isEmpty()) {
            throw new IllegalArgumentException("Caminho do módulo vazio.");
        }
        final String key = canonicalKey(dbPath);

        synchronized (poolLock) {
            PoolEntry existing = pool.get(key);
            if (existing != null && !existing.pendingClose && existing.db.isOpen()) {
                existing.activeReaders++;
                return existing;
            }
        }

        // Checagem de arquivo e abertura FORA do lock: I/O em cartão SD
        // não pode travar todos os outros leitores do pool.
        File file = new File(key);
        if (!file.exists() || !file.isFile()) {
            throw new IllegalArgumentException("Arquivo não encontrado: " + dbPath);
        }
        if (!file.canRead()) {
            throw new SecurityException("Sem permissão de leitura para: " + dbPath);
        }
        SQLiteDatabase opened = SQLiteDatabase.openDatabase(key, null, OPEN_FLAGS);

        java.util.List<SQLiteDatabase> toClose = new java.util.ArrayList<>();
        PoolEntry result;
        synchronized (poolLock) {
            PoolEntry existing = pool.get(key);
            if (existing != null && !existing.pendingClose && existing.db.isOpen()) {
                // Outra thread abriu o mesmo módulo enquanto esta abria:
                // usa a conexão dela e fecha a duplicada fora do lock.
                existing.activeReaders++;
                toClose.add(opened);
                result = existing;
            } else {
                if (existing != null) {
                    pool.remove(key);
                    if (existing.activeReaders <= 0) {
                        toClose.add(existing.db);
                    } else {
                        existing.pendingClose = true;
                    }
                }
                SQLiteDatabase evictedDb = evictOneIfNeededLocked();
                if (evictedDb != null) {
                    toClose.add(evictedDb);
                }
                result = new PoolEntry(opened);
                result.activeReaders = 1;
                pool.put(key, result);
            }
        }

        for (SQLiteDatabase db : toClose) {
            safeClose(db);
        }
        return result;
    }

    private void releaseEntry(PoolEntry entry) {
        if (entry == null) return;
        SQLiteDatabase toClose = null;
        synchronized (poolLock) {
            entry.activeReaders = Math.max(0, entry.activeReaders - 1);
            if (entry.pendingClose && entry.activeReaders == 0) {
                toClose = entry.db;
            }
        }
        safeClose(toClose);
    }

    private SQLiteDatabase evictOneIfNeededLocked() {
        if (pool.size() < maxConnections) {
            return null;
        }
        // Prioriza despejar a conexão mais antiga que não esteja em uso no momento
        String idleKey = null;
        String oldestKey = null;
        for (java.util.Map.Entry<String, PoolEntry> item : pool.entrySet()) {
            if (oldestKey == null) {
                oldestKey = item.getKey();
            }
            if (item.getValue().activeReaders <= 0) {
                idleKey = item.getKey();
                break;
            }
        }
        String victimKey = idleKey != null ? idleKey : oldestKey;
        if (victimKey == null) {
            return null;
        }
        PoolEntry victim = pool.remove(victimKey);
        if (victim == null) {
            return null;
        }
        if (victim.activeReaders <= 0) {
            return victim.db;
        }
        victim.pendingClose = true;
        return null;
    }

    private void validateReadOnlySql(String sql) {
        if (sql == null || sql.trim().isEmpty()) {
            throw new IllegalArgumentException("Consulta SQL vazia.");
        }
        String trimmed = sql.trim();
        String upper = trimmed.toUpperCase(Locale.ROOT);
        boolean isSelect = upper.startsWith("SELECT ")
                || upper.startsWith("SELECT\n")
                || upper.startsWith("SELECT\t")
                || upper.equals("SELECT");
        boolean isPragma = upper.startsWith("PRAGMA ")
                || upper.startsWith("PRAGMA\t");

        if (!isSelect && !isPragma) {
            throw new SecurityException("Operação bloqueada: apenas SELECT e PRAGMA de leitura são permitidos.");
        }
        if (isPragma) {
            String rest = trimmed.substring(6).trim();
            // Atribuição (PRAGMA x = y) muda estado: nunca.
            if (rest.contains("=")) {
                throw new SecurityException("Operação bloqueada: PRAGMA de escrita não é permitido em módulo somente leitura.");
            }
            java.util.regex.Matcher m = java.util.regex.Pattern
                    .compile("^([A-Za-z_][A-Za-z0-9_]*)").matcher(rest);
            String name = m.find() ? m.group(1).toLowerCase(Locale.ROOT) : "";
            if (!ALLOWED_PRAGMAS.contains(name)) {
                throw new SecurityException("Operação bloqueada: PRAGMA \"" + name
                        + "\" não está na lista de leitura permitida.");
            }
        }

        int semiIndex = trimmed.indexOf(';');
        if (semiIndex >= 0 && semiIndex < trimmed.length() - 1) {
            throw new SecurityException("Operação bloqueada: múltiplas instruções SQL não são permitidas.");
        }
    }

    private void safeClose(SQLiteDatabase db) {
        if (db != null && db.isOpen()) {
            try {
                db.close();
            } catch (Exception ignored) {
            }
        }
    }
}

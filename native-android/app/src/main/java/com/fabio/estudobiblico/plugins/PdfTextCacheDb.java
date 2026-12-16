package com.fabio.estudobiblico.plugins;

import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import android.database.sqlite.SQLiteOpenHelper;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;

import java.io.File;
import java.text.Normalizer;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

/**
 * Banco SQLite dedicado exclusivamente ao cache local de texto/coordenadas de PDF
 * e ao status da auditoria off-line de OCR / orientação / páginas duplas (v4).
 * - Separado de `estudo_biblico_library.db` para nunca inflar backups locais (.eblib)
 *   nem o backup incremental do Google Drive.
 * - Valida automaticamente o `file_mtime` do PDF para invalidar entradas se o arquivo mudar.
 * - Na migração para v3, adicionou orientação preservando o progresso existente.
 * - Na v5, registra as tentativas da correção 100% local (sem IA): quantas
 *   vezes o algoritmo tentou, o último resultado e se o livro ficou elegível
 *   à ferramenta manual (só depois de o algoritmo tentar e a dúvida persistir).
 * - Na v4, separa folha dupla deitada, folha dupla girada, página simples com
 *   texto vertical e folha duvidosa. Registros antigos ficam com
 *   `layout_audit_version = 0` para serem reclassificados na nova varredura,
 *   sem apagar texto, OCR, marcações ou qualquer dado do usuário.
 */
public class PdfTextCacheDb extends SQLiteOpenHelper {

    public static final String DB_NAME = "estudo_biblico_pdf_text_cache.db";
    public static final int DB_VERSION = 5;
    // v4: sondagem visual esparsa das primeiras folhas (folha de rosto
    // girada escaneada) + dúvida explícita; auditorias v3 voltam para
    // reclassificação em vez de ficarem presas no resultado antigo.
    // v5: padrão retroativo do livro (folha 1 girada/esparsa/branca),
    // padrão forte p/ folhas restantes, aparo de faixa cinza corrigido e
    // geometria de saída normalizada; auditorias v4 voltam para
    // reclassificação em vez de ficarem presas como prontas.
    public static final int CURRENT_LAYOUT_AUDIT_VERSION = 5;

    private final Context appContext;

    public PdfTextCacheDb(Context context) {
        super(context.getApplicationContext(), DB_NAME, null, DB_VERSION);
        this.appContext = context.getApplicationContext();
    }

    @Override
    public void onCreate(SQLiteDatabase db) {
        createTables(db);
        createIndexes(db);
    }

    @Override
    public void onUpgrade(SQLiteDatabase db, int oldVersion, int newVersion) {
        createTables(db);
        if (oldVersion < 3) {
            addColumnIfMissing(db, "pdf_audit_status", "needs_rotation", "INTEGER NOT NULL DEFAULT 0");
            addColumnIfMissing(db, "pdf_audit_status", "rotated_pages_count", "INTEGER NOT NULL DEFAULT 0");
            addColumnIfMissing(db, "pdf_audit_status", "rotation_checked", "INTEGER NOT NULL DEFAULT 0");
            // Regenera apenas o cache de layout por página com ordenação correta de 2 colunas,
            // mantendo intacto todo o progresso de auditoria em `pdf_audit_status`.
            db.delete("pdf_page_text", null, null);
        }
        if (oldVersion < 4) {
            addColumnIfMissing(db, "pdf_audit_status", "layout_audit_version", "INTEGER NOT NULL DEFAULT 0");
            addColumnIfMissing(db, "pdf_audit_status", "normal_spread_pages_count", "INTEGER NOT NULL DEFAULT 0");
            addColumnIfMissing(db, "pdf_audit_status", "rotated_spread_pages_count", "INTEGER NOT NULL DEFAULT 0");
            addColumnIfMissing(db, "pdf_audit_status", "single_vertical_pages_count", "INTEGER NOT NULL DEFAULT 0");
            addColumnIfMissing(db, "pdf_audit_status", "uncertain_spread_pages_count", "INTEGER NOT NULL DEFAULT 0");
        }
        if (oldVersion < 5) {
            addColumnIfMissing(db, "pdf_audit_status", "local_attempts", "INTEGER NOT NULL DEFAULT 0");
            addColumnIfMissing(db, "pdf_audit_status", "local_last_result", "TEXT NOT NULL DEFAULT ''");
            addColumnIfMissing(db, "pdf_audit_status", "local_last_at", "INTEGER NOT NULL DEFAULT 0");
            addColumnIfMissing(db, "pdf_audit_status", "manual_eligible", "INTEGER NOT NULL DEFAULT 0");
        }
        createIndexes(db);
    }

    private void addColumnIfMissing(SQLiteDatabase db, String table, String colName, String colDef) {
        boolean exists = false;
        try (Cursor c = db.rawQuery("PRAGMA table_info(" + table + ")", null)) {
            while (c.moveToNext()) {
                if (colName.equalsIgnoreCase(c.getString(1))) {
                    exists = true;
                    break;
                }
            }
        }
        if (!exists) {
            db.execSQL("ALTER TABLE " + table + " ADD COLUMN " + colName + " " + colDef);
        }
    }

    private void createTables(SQLiteDatabase db) {
        db.execSQL(
            "CREATE TABLE IF NOT EXISTS pdf_page_text (" +
            "  lower_path TEXT NOT NULL," +
            "  page_number INTEGER NOT NULL," +
            "  file_mtime INTEGER NOT NULL DEFAULT 0," +
            "  method TEXT NOT NULL DEFAULT 'empty'," +
            "  plain_text TEXT NOT NULL DEFAULT ''," +
            "  norm_text TEXT NOT NULL DEFAULT ''," +
            "  boxes_json TEXT NOT NULL DEFAULT '[]'," +
            "  char_count INTEGER NOT NULL DEFAULT 0," +
            "  updated_at INTEGER NOT NULL DEFAULT 0," +
            "  PRIMARY KEY (lower_path, page_number)" +
            ")"
        );

        db.execSQL(
            "CREATE TABLE IF NOT EXISTS pdf_audit_status (" +
            "  lower_path TEXT PRIMARY KEY," +
            "  path TEXT NOT NULL DEFAULT ''," +
            "  file_size INTEGER NOT NULL DEFAULT 0," +
            "  file_mtime INTEGER NOT NULL DEFAULT 0," +
            "  page_count INTEGER NOT NULL DEFAULT 0," +
            "  ocr_status TEXT NOT NULL DEFAULT 'unknown'," +
            "  digital_pages INTEGER NOT NULL DEFAULT 0," +
            "  ocr_pages INTEGER NOT NULL DEFAULT 0," +
            "  failed_pages INTEGER NOT NULL DEFAULT 0," +
            "  sample_checked INTEGER NOT NULL DEFAULT 0," +
            "  has_spread_pages INTEGER NOT NULL DEFAULT 0," +
            "  spread_pages_count INTEGER NOT NULL DEFAULT 0," +
            "  needs_rotation INTEGER NOT NULL DEFAULT 0," +
            "  rotated_pages_count INTEGER NOT NULL DEFAULT 0," +
            "  rotation_checked INTEGER NOT NULL DEFAULT 0," +
            "  layout_audit_version INTEGER NOT NULL DEFAULT 0," +
            "  normal_spread_pages_count INTEGER NOT NULL DEFAULT 0," +
            "  rotated_spread_pages_count INTEGER NOT NULL DEFAULT 0," +
            "  single_vertical_pages_count INTEGER NOT NULL DEFAULT 0," +
            "  uncertain_spread_pages_count INTEGER NOT NULL DEFAULT 0," +
            "  local_attempts INTEGER NOT NULL DEFAULT 0," +
            "  local_last_result TEXT NOT NULL DEFAULT ''," +
            "  local_last_at INTEGER NOT NULL DEFAULT 0," +
            "  manual_eligible INTEGER NOT NULL DEFAULT 0," +
            "  note TEXT NOT NULL DEFAULT ''," +
            "  updated_at INTEGER NOT NULL DEFAULT 0" +
            ")"
        );
    }

    private void createIndexes(SQLiteDatabase db) {
        db.execSQL("CREATE INDEX IF NOT EXISTS idx_pdf_page_path_mtime ON pdf_page_text(lower_path, file_mtime)");
        db.execSQL("CREATE INDEX IF NOT EXISTS idx_pdf_page_method ON pdf_page_text(lower_path, method)");
        db.execSQL("CREATE INDEX IF NOT EXISTS idx_pdf_audit_status ON pdf_audit_status(ocr_status)");
        db.execSQL("CREATE INDEX IF NOT EXISTS idx_pdf_audit_spread ON pdf_audit_status(has_spread_pages)");
        db.execSQL("CREATE INDEX IF NOT EXISTS idx_pdf_audit_rot ON pdf_audit_status(needs_rotation, rotation_checked)");
    }

    public static String normalizePathKey(String absPath) {
        String p = absPath == null ? "" : absPath.trim();
        if (p.startsWith("/storage/emulated/0/")) {
            p = "/sdcard/" + p.substring("/storage/emulated/0/".length());
        }
        return p.toLowerCase(Locale.ROOT);
    }

    public static String normalizeSearchText(String raw) {
        if (raw == null || raw.isEmpty()) return "";
        return Normalizer.normalize(raw, Normalizer.Form.NFD)
            .replaceAll("\\p{InCombiningDiacriticalMarks}+", "")
            .toLowerCase(Locale.ROOT)
            .replaceAll("\\s+", " ")
            .trim();
    }

    // =========================================================================
    // CACHE POR PÁGINA (TEXTO + COORDENADAS NORMALIZADAS)
    // =========================================================================

    public JSObject getCachedPage(String absPath, long fileMtime, int pageNumber) {
        String key = normalizePathKey(absPath);
        SQLiteDatabase db = getReadableDatabase();
        try (Cursor c = db.rawQuery(
            "SELECT method, plain_text, boxes_json, char_count, file_mtime " +
            "FROM pdf_page_text WHERE lower_path=? AND page_number=? LIMIT 1",
            new String[] { key, String.valueOf(pageNumber) }
        )) {
            if (!c.moveToFirst()) return null;
            long savedMtime = c.getLong(4);
            if (fileMtime > 0 && savedMtime > 0 && savedMtime != fileMtime) {
                return null;
            }
            JSObject obj = new JSObject();
            obj.put("hit", true);
            obj.put("pageNumber", pageNumber);
            obj.put("method", c.getString(0));
            obj.put("text", c.getString(1));
            obj.put("charCount", c.getInt(3));
            String boxesRaw = c.getString(2);
            try {
                obj.put("boxes", new JSArray(boxesRaw != null && !boxesRaw.isEmpty() ? boxesRaw : "[]"));
            } catch (Exception e) {
                obj.put("boxes", new JSArray());
            }
            return obj;
        }
    }

    public void putCachedPage(
        String absPath,
        long fileMtime,
        int pageNumber,
        String method,
        String plainText,
        String boxesJson
    ) {
        String key = normalizePathKey(absPath);
        String safeText = plainText == null ? "" : plainText;
        String safeBoxes = (boxesJson == null || boxesJson.isEmpty()) ? "[]" : boxesJson;
        String safeMethod = (method == null || method.isEmpty()) ? "empty" : method;

        ContentValues cv = new ContentValues();
        cv.put("lower_path", key);
        cv.put("page_number", pageNumber);
        cv.put("file_mtime", fileMtime);
        cv.put("method", safeMethod);
        cv.put("plain_text", safeText);
        cv.put("norm_text", normalizeSearchText(safeText));
        cv.put("boxes_json", safeBoxes);
        cv.put("char_count", safeText.length());
        cv.put("updated_at", System.currentTimeMillis());

        SQLiteDatabase db = getWritableDatabase();
        db.insertWithOnConflict("pdf_page_text", null, cv, SQLiteDatabase.CONFLICT_REPLACE);
    }

    public JSObject getBookCacheStats(String absPath, long fileMtime) {
        String key = normalizePathKey(absPath);
        SQLiteDatabase db = getReadableDatabase();
        int totalCached = 0;
        int digitalPages = 0;
        int ocrPages = 0;
        int failedPages = 0;
        int emptyPages = 0;

        String sql = fileMtime > 0
            ? "SELECT method, COUNT(*) FROM pdf_page_text WHERE lower_path=? AND file_mtime=? GROUP BY method"
            : "SELECT method, COUNT(*) FROM pdf_page_text WHERE lower_path=? GROUP BY method";
        String[] args = fileMtime > 0
            ? new String[] { key, String.valueOf(fileMtime) }
            : new String[] { key };

        try (Cursor c = db.rawQuery(sql, args)) {
            while (c.moveToNext()) {
                String m = c.getString(0);
                int cnt = c.getInt(1);
                totalCached += cnt;
                if ("digital".equals(m)) digitalPages += cnt;
                else if ("ocr".equals(m) || "ai".equals(m)) ocrPages += cnt;
                else if ("failed".equals(m)) failedPages += cnt;
                else emptyPages += cnt;
            }
        }

        JSObject out = new JSObject();
        out.put("totalCachedPages", totalCached);
        out.put("digitalPages", digitalPages);
        out.put("ocrPages", ocrPages);
        out.put("failedPages", failedPages);
        out.put("emptyPages", emptyPages);
        return out;
    }

    public List<Integer> getFailedPageNumbers(String absPath, long fileMtime) {
        String key = normalizePathKey(absPath);
        List<Integer> pages = new ArrayList<>();
        SQLiteDatabase db = getReadableDatabase();
        String sql = fileMtime > 0
            ? "SELECT page_number FROM pdf_page_text WHERE lower_path=? AND file_mtime=? AND method='failed' ORDER BY page_number ASC"
            : "SELECT page_number FROM pdf_page_text WHERE lower_path=? AND method='failed' ORDER BY page_number ASC";
        String[] args = fileMtime > 0
            ? new String[] { key, String.valueOf(fileMtime) }
            : new String[] { key };

        try (Cursor c = db.rawQuery(sql, args)) {
            while (c.moveToNext()) {
                pages.add(c.getInt(0));
            }
        }
        return pages;
    }

    // =========================================================================
    // BUSCA INTERNA NO PDF (SEM ACENTOS, COM TRECHO E CONTAGEM)
    // =========================================================================

    public JSObject searchBookPages(String absPath, long fileMtime, String rawQuery, int maxResults) {
        String key = normalizePathKey(absPath);
        String cleanQ = normalizeSearchText(rawQuery);
        int limit = Math.max(5, Math.min(120, maxResults <= 0 ? 60 : maxResults));

        JSArray hits = new JSArray();
        JSObject stats = getBookCacheStats(absPath, fileMtime);

        if (cleanQ.length() < 2) {
            JSObject out = new JSObject();
            out.put("ok", true);
            out.put("query", rawQuery == null ? "" : rawQuery);
            out.put("hits", hits);
            out.put("totalCachedPages", stats.optInt("totalCachedPages", 0));
            return out;
        }

        String[] terms = cleanQ.split("\\s+");
        StringBuilder where = new StringBuilder("lower_path=?");
        List<String> args = new ArrayList<>();
        args.add(key);
        if (fileMtime > 0) {
            where.append(" AND file_mtime=?");
            args.add(String.valueOf(fileMtime));
        }
        for (String term : terms) {
            if (term.isEmpty()) continue;
            where.append(" AND norm_text LIKE ?");
            args.add("%" + term + "%");
        }

        SQLiteDatabase db = getReadableDatabase();
        try (Cursor c = db.rawQuery(
            "SELECT page_number, method, plain_text, norm_text FROM pdf_page_text " +
            "WHERE " + where + " ORDER BY page_number ASC LIMIT " + limit,
            args.toArray(new String[0])
        )) {
            String primaryTerm = terms.length > 0 ? terms[0] : cleanQ;
            while (c.moveToNext()) {
                int pageNum = c.getInt(0);
                String method = c.getString(1);
                String plain = c.getString(2);
                String norm = c.getString(3);

                int matchCount = countOccurrences(norm, cleanQ);
                if (matchCount <= 0) matchCount = Math.max(1, countOccurrences(norm, primaryTerm));

                String snippet = buildSnippet(plain, norm, cleanQ, primaryTerm);
                JSObject item = new JSObject();
                item.put("pageNumber", pageNum);
                item.put("method", method);
                item.put("matchCount", matchCount);
                item.put("snippet", snippet);
                hits.put(item);
            }
        }

        JSObject out = new JSObject();
        out.put("ok", true);
        out.put("query", rawQuery == null ? "" : rawQuery);
        out.put("hits", hits);
        out.put("totalCachedPages", stats.optInt("totalCachedPages", 0));
        out.put("digitalPages", stats.optInt("digitalPages", 0));
        out.put("ocrPages", stats.optInt("ocrPages", 0));
        out.put("failedPages", stats.optInt("failedPages", 0));
        return out;
    }

    private static int countOccurrences(String haystack, String needle) {
        if (haystack == null || needle == null || needle.isEmpty()) return 0;
        int count = 0;
        int idx = 0;
        while ((idx = haystack.indexOf(needle, idx)) >= 0) {
            count++;
            idx += needle.length();
            if (count >= 99) break;
        }
        return count;
    }

    private static String buildSnippet(String plain, String norm, String fullTerm, String firstTerm) {
        String safePlain = plain == null ? "" : plain.replaceAll("\\s+", " ").trim();
        if (safePlain.isEmpty()) return "";
        String normPlain = normalizeSearchText(safePlain);
        int pos = normPlain.indexOf(fullTerm);
        if (pos < 0 && firstTerm != null && !firstTerm.isEmpty()) {
            pos = normPlain.indexOf(firstTerm);
        }
        if (pos < 0) {
            return safePlain.length() > 160 ? safePlain.substring(0, 160).trim() + "…" : safePlain;
        }
        int start = Math.max(0, pos - 60);
        int end = Math.min(safePlain.length(), pos + Math.max(fullTerm.length(), 10) + 95);
        return (start > 0 ? "…" : "") + safePlain.substring(start, end).trim() + (end < safePlain.length() ? "…" : "");
    }

    // =========================================================================
    // AUDITORIA OFF-LINE DE OCR, ORIENTAÇÃO & PÁGINAS DUPLAS
    // =========================================================================

    public void saveAuditStatus(
        String absPath,
        long fileSize,
        long fileMtime,
        int pageCount,
        String ocrStatus,
        int digitalPages,
        int ocrPages,
        int failedPages,
        int sampleChecked,
        boolean hasSpreadPages,
        int spreadPagesCount,
        boolean needsRotation,
        int rotatedPagesCount,
        boolean rotationChecked,
        String note
    ) {
        // Compatibilidade: chamadores antigos não apagam a classificação nova
        // já persistida; se ainda não houver, o registro fica pendente (v0).
        JSObject prev = getAuditStatus(absPath, fileMtime);
        saveAuditStatus(
            absPath, fileSize, fileMtime, pageCount, ocrStatus, digitalPages,
            ocrPages, failedPages, sampleChecked, hasSpreadPages, spreadPagesCount,
            needsRotation, rotatedPagesCount, rotationChecked, note,
            prev != null ? prev.optInt("layoutAuditVersion", 0) : 0,
            prev != null ? prev.optInt("normalSpreadPagesCount", 0) : 0,
            prev != null ? prev.optInt("rotatedSpreadPagesCount", 0) : 0,
            prev != null ? prev.optInt("singleVerticalPagesCount", 0) : 0,
            prev != null ? prev.optInt("uncertainSpreadPagesCount", 0) : 0
        );
    }

    public void saveAuditStatus(
        String absPath,
        long fileSize,
        long fileMtime,
        int pageCount,
        String ocrStatus,
        int digitalPages,
        int ocrPages,
        int failedPages,
        int sampleChecked,
        boolean hasSpreadPages,
        int spreadPagesCount,
        boolean needsRotation,
        int rotatedPagesCount,
        boolean rotationChecked,
        String note,
        int layoutAuditVersion,
        int normalSpreadPagesCount,
        int rotatedSpreadPagesCount,
        int singleVerticalPagesCount,
        int uncertainSpreadPagesCount
    ) {
        String key = normalizePathKey(absPath);
        // O REPLACE não pode apagar o histórico de tentativas locais.
        JSObject prevLocal = getAuditStatus(absPath, 0);
        ContentValues cv = new ContentValues();
        cv.put("lower_path", key);
        cv.put("path", absPath == null ? "" : absPath);
        cv.put("file_size", fileSize);
        cv.put("file_mtime", fileMtime);
        cv.put("page_count", pageCount);
        cv.put("ocr_status", ocrStatus == null ? "unknown" : ocrStatus);
        cv.put("digital_pages", digitalPages);
        cv.put("ocr_pages", ocrPages);
        cv.put("failed_pages", failedPages);
        cv.put("sample_checked", sampleChecked);
        cv.put("has_spread_pages", hasSpreadPages ? 1 : 0);
        cv.put("spread_pages_count", spreadPagesCount);
        cv.put("needs_rotation", needsRotation ? 1 : 0);
        cv.put("rotated_pages_count", rotatedPagesCount);
        cv.put("rotation_checked", rotationChecked ? 1 : 0);
        cv.put("layout_audit_version", Math.max(0, layoutAuditVersion));
        cv.put("normal_spread_pages_count", Math.max(0, normalSpreadPagesCount));
        cv.put("rotated_spread_pages_count", Math.max(0, rotatedSpreadPagesCount));
        cv.put("single_vertical_pages_count", Math.max(0, singleVerticalPagesCount));
        cv.put("uncertain_spread_pages_count", Math.max(0, uncertainSpreadPagesCount));
        cv.put("local_attempts", prevLocal != null ? prevLocal.optInt("localAttempts", 0) : 0);
        cv.put("local_last_result", prevLocal != null ? prevLocal.optString("localLastResult", "") : "");
        cv.put("local_last_at", prevLocal != null ? prevLocal.optLong("localLastAt", 0L) : 0L);
        cv.put("manual_eligible", prevLocal != null && prevLocal.optBoolean("manualEligible", false) ? 1 : 0);
        cv.put("note", note == null ? "" : note);
        cv.put("updated_at", System.currentTimeMillis());

        SQLiteDatabase db = getWritableDatabase();
        db.insertWithOnConflict("pdf_audit_status", null, cv, SQLiteDatabase.CONFLICT_REPLACE);
    }

    public JSObject getAuditStatus(String absPath, long fileMtime) {
        String key = normalizePathKey(absPath);
        SQLiteDatabase db = getReadableDatabase();
        try (Cursor c = db.rawQuery(
            "SELECT path, file_size, file_mtime, page_count, ocr_status, digital_pages, " +
            "ocr_pages, failed_pages, sample_checked, has_spread_pages, spread_pages_count, " +
            "needs_rotation, rotated_pages_count, rotation_checked, note, updated_at, " +
            "layout_audit_version, normal_spread_pages_count, rotated_spread_pages_count, " +
            "single_vertical_pages_count, uncertain_spread_pages_count, " +
            "local_attempts, local_last_result, local_last_at, manual_eligible " +
            "FROM pdf_audit_status WHERE lower_path=? LIMIT 1",
            new String[] { key }
        )) {
            if (!c.moveToFirst()) return null;
            long savedMtime = c.getLong(2);
            if (fileMtime > 0 && savedMtime > 0 && savedMtime != fileMtime) {
                return null;
            }
            return cursorToAuditJson(c);
        }
    }

    public JSObject listAuditStatuses(String statusFilter) {
        String f = statusFilter == null ? "all" : statusFilter.trim().toLowerCase(Locale.ROOT);
        SQLiteDatabase db = getReadableDatabase();
        String where = "";
        String[] args = null;

        if ("has_spread".equals(f)) {
            where = " WHERE has_spread_pages=1";
        } else if ("needs_rotation".equals(f)) {
            where = " WHERE needs_rotation=1";
        } else if ("needs_layout_fix".equals(f)) {
            where = " WHERE has_spread_pages=1 OR uncertain_spread_pages_count>0";
        } else if ("single_vertical".equals(f)) {
            where = " WHERE single_vertical_pages_count>0";
        } else if ("pending_layout".equals(f)) {
            where = " WHERE layout_audit_version<" + CURRENT_LAYOUT_AUDIT_VERSION;
        } else if (!f.isEmpty() && !"all".equals(f)) {
            where = " WHERE ocr_status=?";
            args = new String[] { f };
        }

        JSArray items = new JSArray();
        try (Cursor c = db.rawQuery(
            "SELECT path, file_size, file_mtime, page_count, ocr_status, digital_pages, " +
            "ocr_pages, failed_pages, sample_checked, has_spread_pages, spread_pages_count, " +
            "needs_rotation, rotated_pages_count, rotation_checked, note, updated_at, " +
            "layout_audit_version, normal_spread_pages_count, rotated_spread_pages_count, " +
            "single_vertical_pages_count, uncertain_spread_pages_count, " +
            "local_attempts, local_last_result, local_last_at, manual_eligible " +
            "FROM pdf_audit_status" + where + " ORDER BY updated_at DESC",
            args
        )) {
            while (c.moveToNext()) {
                items.put(cursorToAuditJson(c));
            }
        }

        JSObject counts = new JSObject();
        int total = 0;
        int digital = 0;
        int ocrCached = 0;
        int needsOcr = 0;
        int needsAi = 0;
        int needsLocal = 0;
        int manualEligibleCount = 0;
        int spreads = 0;
        int rotated = 0;
        int pendingRotationCheck = 0;
        int normalSpreads = 0;
        int rotatedSpreads = 0;
        int singleVertical = 0;
        int uncertainSpreads = 0;
        int pendingLayout = 0;

        try (Cursor c = db.rawQuery(
            "SELECT ocr_status, has_spread_pages, needs_rotation, rotation_checked, COUNT(*), " +
            "normal_spread_pages_count, rotated_spread_pages_count, single_vertical_pages_count, " +
            "uncertain_spread_pages_count, layout_audit_version, manual_eligible " +
            "FROM pdf_audit_status GROUP BY ocr_status, has_spread_pages, needs_rotation, rotation_checked, " +
            "normal_spread_pages_count, rotated_spread_pages_count, single_vertical_pages_count, " +
            "uncertain_spread_pages_count, layout_audit_version, manual_eligible",
            null
        )) {
            while (c.moveToNext()) {
                String st = c.getString(0);
                int sp = c.getInt(1);
                int rot = c.getInt(2);
                int rc = c.getInt(3);
                int cnt = c.getInt(4);
                total += cnt;
                if (sp == 1) spreads += cnt;
                if (rot == 1) rotated += cnt;
                if (rc == 0) pendingRotationCheck += cnt;
                if (c.getInt(5) > 0) normalSpreads += cnt;
                if (c.getInt(6) > 0) rotatedSpreads += cnt;
                if (c.getInt(7) > 0) singleVertical += cnt;
                if (c.getInt(8) > 0) uncertainSpreads += cnt;
                if (c.getInt(9) < CURRENT_LAYOUT_AUDIT_VERSION) pendingLayout += cnt;
                if (c.getInt(10) == 1) manualEligibleCount += cnt;
                if ("digital".equals(st)) digital += cnt;
                else if ("ocr_cached".equals(st)) ocrCached += cnt;
                else if ("needs_ocr".equals(st)) needsOcr += cnt;
                else if ("needs_ai".equals(st) || "needs_local".equals(st)) { needsAi += cnt; needsLocal += cnt; }
            }
        }

        counts.put("total", total);
        counts.put("digital", digital);
        counts.put("ocr_cached", ocrCached);
        counts.put("needs_ocr", needsOcr);
        counts.put("needs_ai", needsAi);
        counts.put("needs_local", needsLocal);
        counts.put("manual_eligible", manualEligibleCount);
        counts.put("has_spread", spreads);
        counts.put("needs_rotation", rotated);
        counts.put("pending_rotation_check", pendingRotationCheck);
        counts.put("normal_spread", normalSpreads);
        counts.put("rotated_spread", rotatedSpreads);
        counts.put("single_vertical", singleVertical);
        counts.put("uncertain_spread", uncertainSpreads);
        counts.put("pending_layout_check", pendingLayout);

        JSObject out = new JSObject();
        out.put("ok", true);
        out.put("counts", counts);
        out.put("items", items);
        return out;
    }

    private static JSObject cursorToAuditJson(Cursor c) {
        JSObject obj = new JSObject();
        obj.put("path", c.getString(0));
        obj.put("fileSize", c.getLong(1));
        obj.put("fileMtime", c.getLong(2));
        obj.put("pageCount", c.getInt(3));
        obj.put("ocrStatus", c.getString(4));
        obj.put("digitalPages", c.getInt(5));
        obj.put("ocrPages", c.getInt(6));
        obj.put("failedPages", c.getInt(7));
        obj.put("sampleChecked", c.getInt(8));
        obj.put("hasSpreadPages", c.getInt(9) == 1);
        obj.put("spreadPagesCount", c.getInt(10));
        obj.put("needsRotation", c.getInt(11) == 1);
        obj.put("rotatedPagesCount", c.getInt(12));
        obj.put("rotationChecked", c.getInt(13) == 1);
        obj.put("note", c.getString(14));
        obj.put("updatedAt", c.getLong(15));
        obj.put("layoutAuditVersion", c.getInt(16));
        obj.put("normalSpreadPagesCount", c.getInt(17));
        obj.put("rotatedSpreadPagesCount", c.getInt(18));
        obj.put("singleVerticalPagesCount", c.getInt(19));
        obj.put("uncertainSpreadPagesCount", c.getInt(20));
        obj.put("layoutChecked", c.getInt(16) >= CURRENT_LAYOUT_AUDIT_VERSION);
        obj.put("localAttempts", c.getInt(21));
        obj.put("localLastResult", c.getString(22) == null ? "" : c.getString(22));
        obj.put("localLastAt", c.getLong(23));
        obj.put("manualEligible", c.getInt(24) == 1);
        obj.put("algorithmAttempted", c.getInt(21) > 0);
        return obj;
    }

    /**
     * Registra uma tentativa da correção 100% local (algoritmo ou manual).
     * `result`: "ok" | "partial" | "uncertain" | "failed" | "error" | "manual_ok".
     * A UI só oferece a ferramenta manual quando `manualEligible` é true, ou
     * seja, depois de o algoritmo tentar e a dúvida/falha persistir.
     * Cria o registro de auditoria se ainda não existir, sem apagar o resto.
     */
    public JSObject recordLocalCorrectionAttempt(
        String absPath,
        String result,
        boolean manualEligible,
        String note
    ) {
        String key = normalizePathKey(absPath);
        JSObject prev = getAuditStatus(absPath, 0);
        if (prev == null) {
            saveAuditStatus(
                absPath, 0, 0, 0, "needs_local", 0, 0, 0, 0,
                false, 0, false, 0, false, note == null ? "" : note,
                0, 0, 0, 0, 0
            );
            prev = getAuditStatus(absPath, 0);
        }
        int attempts = (prev != null ? prev.optInt("localAttempts", 0) : 0) + 1;
        ContentValues cv = new ContentValues();
        cv.put("local_attempts", attempts);
        cv.put("local_last_result", result == null ? "" : result.trim());
        cv.put("local_last_at", System.currentTimeMillis());
        cv.put("manual_eligible", manualEligible ? 1 : 0);
        if (note != null && !note.trim().isEmpty()) {
            cv.put("note", note.trim());
        }
        cv.put("updated_at", System.currentTimeMillis());
        SQLiteDatabase db = getWritableDatabase();
        db.update("pdf_audit_status", cv, "lower_path=?", new String[] { key });
        JSObject out = getAuditStatus(absPath, 0);
        if (out == null) out = new JSObject();
        out.put("ok", true);
        out.put("localAttempts", attempts);
        out.put("manualEligible", manualEligible);
        return out;
    }

    // =========================================================================
    // MANUTENÇÃO E LIMPEZA DO CACHE
    // =========================================================================

    public JSObject getGlobalCacheSummary() {
        SQLiteDatabase db = getReadableDatabase();
        int cachedPages = 0;
        int cachedBooks = 0;
        int auditedBooks = 0;

        try (Cursor c = db.rawQuery("SELECT COUNT(*), COUNT(DISTINCT lower_path) FROM pdf_page_text", null)) {
            if (c.moveToFirst()) {
                cachedPages = c.getInt(0);
                cachedBooks = c.getInt(1);
            }
        }
        try (Cursor c = db.rawQuery("SELECT COUNT(*) FROM pdf_audit_status", null)) {
            if (c.moveToFirst()) auditedBooks = c.getInt(0);
        }

        File dbFile = appContext.getDatabasePath(DB_NAME);
        long dbBytes = (dbFile != null && dbFile.exists()) ? dbFile.length() : 0L;

        JSObject out = new JSObject();
        out.put("ok", true);
        out.put("cachedPages", cachedPages);
        out.put("cachedBooks", cachedBooks);
        out.put("auditedBooks", auditedBooks);
        out.put("sizeBytes", dbBytes);
        return out;
    }

    /** Números das páginas já transcritas pela IA (método "ai") deste PDF. */
    public List<Integer> getAiTranscribedPageNumbers(String absPath) {
        List<Integer> out = new ArrayList<>();
        SQLiteDatabase db = getReadableDatabase();
        String key = normalizePathKey(absPath);
        try (Cursor c = db.rawQuery(
            "SELECT page_number FROM pdf_page_text WHERE lower_path=? AND method='ai' ORDER BY page_number ASC",
            new String[] { key }
        )) {
            while (c.moveToNext()) {
                out.add(c.getInt(0));
            }
        } catch (Exception ignored) {
        }
        return out;
    }

    /** Textos transcritos pela IA por página (ordenados), para montar o PDF corrigido. */
    public List<String[]> getAiTranscribedPageTexts(String absPath) {
        List<String[]> out = new ArrayList<>();
        SQLiteDatabase db = getReadableDatabase();
        String key = normalizePathKey(absPath);
        try (Cursor c = db.rawQuery(
            "SELECT page_number, plain_text FROM pdf_page_text WHERE lower_path=? AND method='ai' ORDER BY page_number ASC",
            new String[] { key }
        )) {
            while (c.moveToNext()) {
                out.add(new String[] {
                    String.valueOf(c.getInt(0)),
                    c.isNull(1) ? "" : c.getString(1)
                });
            }
        } catch (Exception ignored) {
        }
        return out;
    }

    public JSObject clearCache(String rawPathOrEmpty) {
        SQLiteDatabase db = getWritableDatabase();
        int deletedPages;
        if (rawPathOrEmpty != null && !rawPathOrEmpty.trim().isEmpty()) {
            File f = LibraryCatalogDb.resolveReadableFile(rawPathOrEmpty);
            String key = normalizePathKey(f != null ? f.getAbsolutePath() : rawPathOrEmpty);
            deletedPages = db.delete("pdf_page_text", "lower_path=?", new String[] { key });
            db.delete("pdf_audit_status", "lower_path=?", new String[] { key });
        } else {
            deletedPages = db.delete("pdf_page_text", null, null);
            db.delete("pdf_audit_status", null, null);
            try { db.execSQL("VACUUM"); } catch (Exception ignored) {}
        }
        JSObject out = new JSObject();
        out.put("ok", true);
        out.put("deletedPages", deletedPages);
        return out;
    }
}

// FIM PdfTextCacheDb.java

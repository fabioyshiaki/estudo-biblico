package com.fabio.estudobiblico.plugins;

import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import android.database.sqlite.SQLiteOpenHelper;
import android.database.sqlite.SQLiteStatement;
import android.os.Environment;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.text.Normalizer;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Date;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;

/**
 * Banco SQLite privado da Biblioteca (v8 — Alto Desempenho para 24.000+ livros).
 * - WAL + cache 16 MB em RAM + mmap 64 MB + temp_store=MEMORY + índices compostos.
 * - Classificação Pessoal (hierárquica): category_path / all_categories / library_groups (intocável pela IA)
 * - Favoritos: is_favorite | Fixados: is_pinned / pinned_order | Ocultos: is_hidden | Tamanho: file_size
 * - Metadados bibliográficos: title, author, book_genre, subject, publisher, pub_year (-1 = Sem data)
 * - Auditoria do Organizador IA: meta_source ('' | 'ai' | 'human'), meta_updated_at, meta_ai_note
 * - Camada de Estudo v6 (delegada a LibraryStudyStore): library_book_toc, library_book_bookmarks,
 *   library_book_enrichment + FTS5/FTS4
 * - Detecção de duplicados delegada a LibraryDuplicatesHelper (1º por tamanho exato, 2º por nome igual)
 * - Backup e restauração local no armazenamento do celular (.eblib / .db) preservando todas as tabelas
 */
public class LibraryCatalogDb extends SQLiteOpenHelper {

    private static final String DB_NAME = "estudo_biblico_library.db";
    private static final int DB_VERSION = 13;

    private final Context appContext;

    // Lock compartilhado entre TODAS as instâncias (leitor da Biblioteca,
    // backup local e restauração do Drive): exportar/restaurar o arquivo
    // do banco é escrita exclusiva; leituras podem compartilhar.
    private static final java.util.concurrent.locks.ReentrantReadWriteLock DB_FILE_RW_LOCK =
        new java.util.concurrent.locks.ReentrantReadWriteLock();

    private static final String BOOK_SELECT_COLS =
        "id, path, file_name, title, author, description, format, category_path, group_name, subgroup_name, " +
        "book_genre, subject, publisher, pub_year, cover_path, is_favorite, is_pinned, pinned_order, custom_sort, rating, " +
        "added_at, last_opened_at, current_page, total_pages, current_chapter, progress_pct, " +
        "meta_source, meta_updated_at, meta_ai_note, IFNULL(file_size, 0), IFNULL(is_hidden, 0), IFNULL(corrected_from_lower_path, '')";

    public LibraryCatalogDb(Context context) {
        super(context.getApplicationContext(), DB_NAME, null, DB_VERSION);
        this.appContext = context.getApplicationContext();
    }

    @Override
    public void onConfigure(SQLiteDatabase db) {
        super.onConfigure(db);
        try {
            db.enableWriteAheadLogging();
        } catch (Exception ignored) {
        }
    }

    @Override
    public void onOpen(SQLiteDatabase db) {
        super.onOpen(db);
        applyPerformancePragmas(db);
        ensureCorrectedFromSchema(db);
        ensureSortSchema(db);
    }

    /**
     * Chaves de ordenação pt-BR (title_sort/author_sort/publisher_sort):
     * letra acentuada junto da base, nunca depois do Z (regra do Fabio,
     * 20/12/2026). Gravadas na escrita (PtTextOrder.sortKey) para a
     * página da estante não dobrar 24 mil títulos a cada consulta;
     * registros antigos/restaurados sem chave são preenchidos aqui.
     */
    private void ensureSortSchema(SQLiteDatabase db) {
        if (db == null || !db.isOpen() || db.isReadOnly()) return;
        try {
            if (!tableExists(db, "library_books")) return;
            addColumnIfMissing(db, "library_books", "title_sort", "TEXT");
            addColumnIfMissing(db, "library_books", "author_sort", "TEXT");
            addColumnIfMissing(db, "library_books", "publisher_sort", "TEXT");
            db.execSQL("CREATE INDEX IF NOT EXISTS idx_lib_title_sort ON library_books(title_sort)");
            db.execSQL("CREATE INDEX IF NOT EXISTS idx_lib_author_sort ON library_books(author_sort)");
            db.execSQL("CREATE INDEX IF NOT EXISTS idx_lib_publisher_sort ON library_books(publisher_sort)");
            backfillSortKeys(db);
        } catch (Exception ignored) {
        }
    }

    private void backfillSortKeys(SQLiteDatabase db) {
        List<Object[]> pending = new ArrayList<>();
        try (Cursor c = db.rawQuery(
            "SELECT id, title, author, publisher FROM library_books " +
            "WHERE title_sort IS NULL OR author_sort IS NULL OR publisher_sort IS NULL",
            null
        )) {
            while (c.moveToNext()) {
                pending.add(new Object[] {
                    c.getLong(0),
                    c.isNull(1) ? "" : c.getString(1),
                    c.isNull(2) ? "" : c.getString(2),
                    c.isNull(3) ? "" : c.getString(3)
                });
            }
        }
        if (pending.isEmpty()) return;
        // Comando compilado uma vez só: ContentValues+update por livro
        // remontava o SQL 24.321 vezes na primeira abertura após a v12,
        // dentro da checagem de abertura da Biblioteca (20/12/2026).
        db.beginTransaction();
        try (SQLiteStatement stmt = db.compileStatement(
            "UPDATE library_books SET title_sort=?, author_sort=?, publisher_sort=? WHERE id=?"
        )) {
            for (Object[] row : pending) {
                stmt.bindString(1, PtTextOrder.sortKey((String) row[1]));
                stmt.bindString(2, PtTextOrder.sortKey((String) row[2]));
                stmt.bindString(3, PtTextOrder.sortKey((String) row[3]));
                stmt.bindLong(4, (Long) row[0]);
                stmt.executeUpdateDelete();
                stmt.clearBindings();
            }
            db.setTransactionSuccessful();
        } finally {
            db.endTransaction();
        }
    }

    /**
     * Auto-reparo do vínculo corrigido->original em bancos já migrados:
     * se a coluna ou o índice não existirem (migração parcial, restauração
     * de backup antigo etc.), cria agora, sem apagar nenhum dado. Sem o
     * índice, a ocultação do original degradava para varredura quadrática
     * e a estante ficava presa em "Carregando biblioteca...".
     */
    private void ensureCorrectedFromSchema(SQLiteDatabase db) {
        if (db == null || !db.isOpen() || db.isReadOnly()) return;
        try {
            if (!tableExists(db, "library_books")) return;
            addColumnIfMissing(db, "library_books", "corrected_from_lower_path", "TEXT DEFAULT ''");
            db.execSQL(
                "CREATE INDEX IF NOT EXISTS idx_lib_corrected_from " +
                "ON library_books(corrected_from_lower_path)"
            );
        } catch (Exception ignored) {
        }
    }

    private static void execPragmaSafe(SQLiteDatabase db, String sql) {
        if (db == null || !db.isOpen()) return;
        try (Cursor c = db.rawQuery(sql, null)) {
            c.moveToFirst();
        } catch (Exception ignored) {
        }
    }

    private static void applyPerformancePragmas(SQLiteDatabase db) {
        if (db == null || !db.isOpen()) return;
        execPragmaSafe(db, "PRAGMA busy_timeout = 5000");
        execPragmaSafe(db, "PRAGMA temp_store = MEMORY");
        execPragmaSafe(db, "PRAGMA cache_size = -16384");
        execPragmaSafe(db, "PRAGMA mmap_size = 67108864");
        if (!db.isReadOnly()) {
            execPragmaSafe(db, "PRAGMA synchronous = NORMAL");
        }
    }

    private void createTables(SQLiteDatabase db) {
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
            "all_categories TEXT DEFAULT ''," +
            "group_name TEXT DEFAULT ''," +
            "subgroup_name TEXT DEFAULT ''," +
            "genres TEXT DEFAULT ''," +
            "series TEXT DEFAULT ''," +
            "book_genre TEXT DEFAULT ''," +
            "subject TEXT DEFAULT ''," +
            "publisher TEXT DEFAULT ''," +
            "pub_year INTEGER DEFAULT 0," +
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
            "used_time_ms INTEGER DEFAULT 0," +
            "meta_source TEXT DEFAULT ''," +
            "meta_updated_at INTEGER DEFAULT 0," +
            "meta_ai_note TEXT DEFAULT ''," +
            "file_size INTEGER DEFAULT 0," +
            "is_hidden INTEGER DEFAULT 0," +
            "corrected_from_lower_path TEXT DEFAULT ''," +
            "title_sort TEXT," +
            "author_sort TEXT," +
            "publisher_sort TEXT" +
            ")"
        );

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
            "added_at INTEGER DEFAULT 0," +
            "default_category TEXT DEFAULT ''," +
            "derive_subgroups INTEGER DEFAULT 1" +
            ")"
        );

        db.execSQL(
            "CREATE TABLE IF NOT EXISTS library_pending_categories (" +
            "lower_path TEXT PRIMARY KEY," +
            "path TEXT NOT NULL," +
            "file_name_lower TEXT DEFAULT ''," +
            "file_size INTEGER DEFAULT 0," +
            "category_path TEXT NOT NULL," +
            "updated_at INTEGER DEFAULT 0" +
            ")"
        );

        db.execSQL(
            "CREATE TABLE IF NOT EXISTS library_excluded_paths (" +
            "lower_path TEXT PRIMARY KEY," +
            "path TEXT NOT NULL," +
            "excluded_at INTEGER DEFAULT 0" +
            ")"
        );

        db.execSQL(
            "CREATE TABLE IF NOT EXISTS library_meta (" +
            "k TEXT PRIMARY KEY," +
            "v TEXT DEFAULT ''" +
            ")"
        );

        // Tabelas v6: Sumário completo, Marcações separadas e Enriquecimento + FTS
        LibraryStudyStore.createTables(db);
    }

    @Override
    public void onCreate(SQLiteDatabase db) {
        createTables(db);
        createIndexes(db);
    }

    private void createIndexes(SQLiteDatabase db) {
        db.execSQL("CREATE INDEX IF NOT EXISTS idx_lib_lower_path ON library_books(lower_path)");
        db.execSQL("CREATE INDEX IF NOT EXISTS idx_lib_category ON library_books(category_path)");
        db.execSQL("CREATE INDEX IF NOT EXISTS idx_lib_group ON library_books(group_name)");
        db.execSQL("CREATE INDEX IF NOT EXISTS idx_lib_title ON library_books(title COLLATE NOCASE)");
        db.execSQL("CREATE INDEX IF NOT EXISTS idx_lib_author ON library_books(author)");
        db.execSQL("CREATE INDEX IF NOT EXISTS idx_lib_book_genre ON library_books(book_genre)");
        db.execSQL("CREATE INDEX IF NOT EXISTS idx_lib_subject ON library_books(subject)");
        db.execSQL("CREATE INDEX IF NOT EXISTS idx_lib_publisher ON library_books(publisher)");
        db.execSQL("CREATE INDEX IF NOT EXISTS idx_lib_year ON library_books(pub_year)");
        db.execSQL("CREATE INDEX IF NOT EXISTS idx_lib_meta_src ON library_books(meta_source)");
        db.execSQL("CREATE INDEX IF NOT EXISTS idx_lib_fav ON library_books(is_favorite)");
        db.execSQL("CREATE INDEX IF NOT EXISTS idx_lib_pinned ON library_books(is_pinned, pinned_order)");
        db.execSQL("CREATE INDEX IF NOT EXISTS idx_lib_recent ON library_books(last_opened_at DESC)");
        db.execSQL("CREATE INDEX IF NOT EXISTS idx_lib_hidden ON library_books(is_hidden)");
        db.execSQL("CREATE INDEX IF NOT EXISTS idx_lib_file_size ON library_books(file_size)");

        // Índices compostos v8 para consultas e ordenações rápidas em 24.000+ livros
        db.execSQL("CREATE INDEX IF NOT EXISTS idx_lib_vis_shelf ON library_books(is_hidden, is_pinned DESC, pinned_order ASC, title COLLATE NOCASE ASC)");
        try {
            db.execSQL("CREATE INDEX IF NOT EXISTS idx_lib_title_sort ON library_books(title_sort)");
            db.execSQL("CREATE INDEX IF NOT EXISTS idx_lib_author_sort ON library_books(author_sort)");
            db.execSQL("CREATE INDEX IF NOT EXISTS idx_lib_publisher_sort ON library_books(publisher_sort)");
            db.execSQL("CREATE INDEX IF NOT EXISTS idx_lib_vis_shelf_sort ON library_books(is_hidden, is_pinned DESC, pinned_order ASC, title_sort ASC)");
        } catch (Exception ignored) {
        }
        db.execSQL("CREATE INDEX IF NOT EXISTS idx_lib_vis_recent ON library_books(is_hidden, last_opened_at DESC)");
        db.execSQL("CREATE INDEX IF NOT EXISTS idx_lib_vis_cat ON library_books(is_hidden, category_path)");
        db.execSQL("CREATE INDEX IF NOT EXISTS idx_lib_vis_meta ON library_books(is_hidden, meta_source, meta_updated_at DESC)");
        db.execSQL("CREATE INDEX IF NOT EXISTS idx_lib_vis_format ON library_books(is_hidden, format)");
        db.execSQL("CREATE INDEX IF NOT EXISTS idx_lib_vis_fav ON library_books(is_hidden, is_favorite)");
        db.execSQL("CREATE INDEX IF NOT EXISTS idx_lib_pending_fn ON library_pending_categories(file_name_lower, file_size)");
        try {
            db.execSQL("CREATE INDEX IF NOT EXISTS idx_lib_corrected_from ON library_books(corrected_from_lower_path)");
        } catch (Exception ignored) {
        }

        LibraryStudyStore.createIndexes(db);
    }

    @Override
    public void onUpgrade(SQLiteDatabase db, int oldVersion, int newVersion) {
        createTables(db);
        if (oldVersion < 2) {
            addColumnIfMissing(db, "library_books", "all_categories", "TEXT DEFAULT ''");
            addColumnIfMissing(db, "library_books", "genres", "TEXT DEFAULT ''");
        }
        if (oldVersion < 3) {
            try {
                db.execSQL("UPDATE library_books SET is_favorite = 0");
            } catch (Exception ignored) {
            }
        }
        if (oldVersion < 4) {
            addColumnIfMissing(db, "library_books", "series", "TEXT DEFAULT ''");
            addColumnIfMissing(db, "library_books", "publisher", "TEXT DEFAULT ''");
            addColumnIfMissing(db, "library_books", "pub_year", "INTEGER DEFAULT 0");
            addColumnIfMissing(db, "library_books", "meta_source", "TEXT DEFAULT ''");
            addColumnIfMissing(db, "library_books", "meta_updated_at", "INTEGER DEFAULT 0");
            addColumnIfMissing(db, "library_books", "meta_ai_note", "TEXT DEFAULT ''");
            try {
                db.execSQL(
                    "UPDATE library_books SET " +
                    "author = '', genres = '', series = '', publisher = '', pub_year = 0, " +
                    "meta_source = '', meta_updated_at = 0, meta_ai_note = ''"
                );
            } catch (Exception ignored) {
            }
        }
        if (oldVersion < 5) {
            addColumnIfMissing(db, "library_books", "book_genre", "TEXT DEFAULT ''");
            addColumnIfMissing(db, "library_books", "subject", "TEXT DEFAULT ''");
            try {
                db.execSQL("UPDATE library_books SET series = ''");
            } catch (Exception ignored) {
            }
        }
        if (oldVersion < 7) {
            addColumnIfMissing(db, "library_books", "file_size", "INTEGER DEFAULT 0");
            addColumnIfMissing(db, "library_books", "is_hidden", "INTEGER DEFAULT 0");
        }
        if (oldVersion < 8) {
            try {
                db.execSQL("UPDATE library_books SET is_hidden = 0 WHERE is_hidden IS NULL");
            } catch (Exception ignored) {
            }
        }
        if (oldVersion < 9) {
            addColumnIfMissing(db, "library_folders", "default_category", "TEXT DEFAULT ''");
            addColumnIfMissing(db, "library_folders", "derive_subgroups", "INTEGER DEFAULT 1");
        }
        if (oldVersion < 11) {
            // Vínculo PDF corrigido -> original: o original some das listas
            // (arquivo e registro preservados) enquanto a corrigida existir.
            addColumnIfMissing(db, "library_books", "corrected_from_lower_path", "TEXT DEFAULT ''");
        }
        if (oldVersion < 12) {
            // Chaves de ordenação pt-BR (acento junto da base).
            addColumnIfMissing(db, "library_books", "title_sort", "TEXT");
            addColumnIfMissing(db, "library_books", "author_sort", "TEXT");
            addColumnIfMissing(db, "library_books", "publisher_sort", "TEXT");
        }
        if (oldVersion < 13) {
            // S12: identidade + lápide + pendentes das marcações da
            // Biblioteca para sincronizar entre tablet e celular.
            LibraryStudyStore.ensureBookmarkSyncSchema(db);
        }
        createIndexes(db);
    }

    private void addColumnIfMissing(SQLiteDatabase db, String table, String col, String defSql) {
        boolean exists = false;
        try (Cursor c = db.rawQuery("PRAGMA table_info(" + table + ")", null)) {
            while (c.moveToNext()) {
                if (col.equalsIgnoreCase(c.getString(1))) {
                    exists = true;
                    break;
                }
            }
        } catch (Exception ignored) {
        }
        if (!exists) {
            try {
                db.execSQL("ALTER TABLE " + table + " ADD COLUMN " + col + " " + defSql);
            } catch (Exception ignored) {
            }
        }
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

    private static String normalizeMultiValueField(String raw) {
        if (raw == null) return "";
        String[] parts = raw.split("[;\\r\\n]+");
        List<String> clean = new ArrayList<>();
        Set<String> seen = new HashSet<>();
        for (String p : parts) {
            String t = p.replaceAll("\\s+", " ").trim();
            if (!t.isEmpty() && seen.add(t.toLowerCase(Locale.ROOT))) {
                clean.add(t);
            }
        }
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < clean.size(); i++) {
            if (i > 0) sb.append("; ");
            sb.append(clean.get(i));
        }
        return sb.toString();
    }

    private static List<String> splitMultiValueField(String raw) {
        List<String> out = new ArrayList<>();
        if (raw == null || raw.trim().isEmpty()) return out;
        Set<String> seen = new HashSet<>();
        for (String p : raw.split("[;\\r\\n]+")) {
            String t = p.replaceAll("\\s+", " ").trim();
            if (!t.isEmpty() && seen.add(t.toLowerCase(Locale.ROOT))) {
                out.add(t);
            }
        }
        return out;
    }

    private static String normalizeInitialLetter(String title) {
        if (title == null) return "#";
        String trimmed = title.trim();
        if (trimmed.isEmpty()) return "#";
        String norm = Normalizer.normalize(trimmed, Normalizer.Form.NFD)
            .replaceAll("\\p{InCombiningDiacriticalMarks}+", "")
            .toUpperCase(Locale.ROOT);
        for (int i = 0; i < norm.length(); i++) {
            char ch = norm.charAt(i);
            if (ch >= 'A' && ch <= 'Z') return String.valueOf(ch);
            if (ch >= '0' && ch <= '9') return "#";
        }
        return "#";
    }

    /**
     * Mesma letra inicial a partir da chave title_sort já dobrada
     * (maiúsculas, sem acentos): evita Normalizer + regex por título
     * na faceta de letras sobre 24.321 livros. Chave vazia/ausente
     * (banco somente leitura sem preenchimento) cai para o título.
     */
    private static String initialLetterFromSortKey(String titleSort, String title) {
        if (titleSort == null || titleSort.isEmpty()) {
            return normalizeInitialLetter(title);
        }
        for (int i = 0; i < titleSort.length(); i++) {
            char ch = titleSort.charAt(i);
            if (ch >= 'A' && ch <= 'Z') return String.valueOf(ch);
            if (ch >= '0' && ch <= '9') return "#";
        }
        return "#";
    }

    private static String buildInitialWhereClause(char letter, List<String> args) {
        String chars;
        switch (letter) {
            case 'A': chars = "AÁÀÂÃÄaáàâãä"; break;
            case 'C': chars = "CÇcç"; break;
            case 'E': chars = "EÉÈÊËeéèêë"; break;
            case 'I': chars = "IÍÌÎÏiíìîï"; break;
            case 'O': chars = "OÓÒÔÕÖoóòôõö"; break;
            case 'U': chars = "UÚÙÛÜuúùûü"; break;
            case 'N': chars = "NÑnñ"; break;
            default: chars = String.valueOf(letter); break;
        }
        StringBuilder sb = new StringBuilder(" (");
        for (int i = 0; i < chars.length(); i++) {
            if (i > 0) sb.append(" OR ");
            sb.append("LTRIM(title) LIKE ?");
            args.add(chars.charAt(i) + "%");
        }
        sb.append(") ");
        return sb.toString();
    }

    private static String encodeAllCategories(List<String> cats) {
        if (cats == null || cats.isEmpty()) return "";
        StringBuilder sb = new StringBuilder("\n");
        for (String c : cats) {
            if (c != null && !c.trim().isEmpty()) {
                sb.append(c.trim()).append('\n');
            }
        }
        return sb.length() > 1 ? sb.toString() : "";
    }

    private static List<String> decodeAllCategories(String allCats, String primaryCat) {
        List<String> out = new ArrayList<>();
        Set<String> seen = new HashSet<>();
        if (allCats != null && !allCats.trim().isEmpty()) {
            for (String ln : allCats.split("\\r?\\n")) {
                String norm = normalizeCategoryPath(ln);
                if (!norm.isEmpty() && seen.add(norm.toLowerCase(Locale.ROOT))) {
                    out.add(norm);
                }
            }
        }
        if (out.isEmpty()) {
            String norm = normalizeCategoryPath(primaryCat);
            if (!norm.isEmpty()) out.add(norm);
        }
        return out;
    }

    /** Troca só as entradas do Mensageiro em all_categories, preservando as demais. */
    private static String mergeMensageiroIntoAllCategories(
        String existingAll, String primaryCat, String mensageiroCat
    ) {
        List<String> kept = new ArrayList<>();
        kept.add(mensageiroCat);
        for (String cat : decodeAllCategories(existingAll, primaryCat)) {
            if (!MensageiroDaPazClassifier.isReplaceableCategory(cat)
                && !kept.contains(cat)) {
                kept.add(cat);
            }
        }
        return encodeAllCategories(kept);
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

    private static String extractParentFolder(String path) {
        if (path == null) return "";
        String clean = path.replace('\\', '/').trim();
        int idx = clean.lastIndexOf('/');
        return idx > 0 ? clean.substring(0, idx) : "";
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

    private static String canonicalKey(String path) {
        if (path == null) return "";
        String p = path.trim();
        if (p.startsWith("/storage/emulated/0/")) {
            p = "/sdcard/" + p.substring("/storage/emulated/0/".length());
        }
        return p.toLowerCase(Locale.ROOT);
    }

    // Sufixos dos PDFs gerados pelo app (correção local antiga e IA gratuita).
    private static final String[] GENERATED_SUFFIXES = new String[] {
        " (páginas separadas)",
        " (paginas separadas)",
        " (texto vertical corrigido)",
        " (corrigido e separado)",
        " (corrigido por ia)",
        " (corrigido)",
        " (ocr local)",
        " (ocr ia)"
    };

    /** true somente para nome de PDF com sufixo gerado pelo app (repetido ou não). */
    public static boolean isGeneratedCorrectedFileName(String fileName) {
        if (fileName == null) return false;
        String low = fileName.trim().toLowerCase(Locale.ROOT);
        if (!low.endsWith(".pdf")) return false;
        String base = low.substring(0, low.length() - 4).trim();
        // Sequencial de nome único do gerador antigo: "... (Páginas Separadas) 2"
        base = base.replaceAll("\\s+\\d+$", "").trim();
        for (String suf : GENERATED_SUFFIXES) {
            if (base.endsWith(suf)) return true;
        }
        return false;
    }

    /** Remove sufixos gerados repetidos e devolve o nome-base (sem .pdf). */
    public static String stripGeneratedSuffixes(String fileName) {
        String name = fileName == null ? "" : fileName.trim();
        if (name.toLowerCase(Locale.ROOT).endsWith(".pdf")) {
            name = name.substring(0, name.length() - 4).trim();
        }
        // Sequencial só sai se vier depois de sufixo gerado ("... Separadas) 2").
        String lowSeq = name.toLowerCase(Locale.ROOT).replaceAll("\\s+\\d+$", "").trim();
        for (String suf : GENERATED_SUFFIXES) {
            if (lowSeq.endsWith(suf)) {
                name = name.substring(0, lowSeq.length()).trim();
                break;
            }
        }
        boolean changed = true;
        while (changed) {
            changed = false;
            String low = name.toLowerCase(Locale.ROOT);
            for (String suf : GENERATED_SUFFIXES) {
                if (low.endsWith(suf)) {
                    name = name.substring(0, name.length() - suf.length()).trim();
                    changed = true;
                    break;
                }
            }
        }
        return name;
    }

    public static String canonicalPathKey(String path) {
        return canonicalKey(path);
    }

    /**
     * Liga PDFs corrigidos legados (sufixo gerado, sem vínculo gravado) ao
     * original de mesmo nome-base SOMENTE quando há exatamente um candidato.
     * Em caso de dúvida (zero ou vários), não liga nada: ninguém é ocultado.
     */
    public int linkLegacyCorrectedBooks() {
        int linked = 0;
        try {
            SQLiteDatabase db = getWritableDatabase();
            Map<String, List<String>> byBaseName = new HashMap<>();
            List<long[]> correctedIds = new ArrayList<>();
            List<String> correctedBases = new ArrayList<>();
            try (Cursor c = db.rawQuery(
                "SELECT id, lower_path, file_name, IFNULL(corrected_from_lower_path, '') FROM library_books WHERE format='pdf'",
                null
            )) {
                while (c.moveToNext()) {
                    long id = c.getLong(0);
                    String lowerPath = c.isNull(1) ? "" : c.getString(1);
                    String fileName = c.isNull(2) ? "" : c.getString(2);
                    String already = c.isNull(3) ? "" : c.getString(3);
                    String baseKey = stripGeneratedSuffixes(fileName).toLowerCase(Locale.ROOT);
                    if (isGeneratedCorrectedFileName(fileName)) {
                        if (already.trim().isEmpty()) {
                            correctedIds.add(new long[] { id });
                            correctedBases.add(baseKey);
                        }
                    } else if (!baseKey.isEmpty()) {
                        List<String> list = byBaseName.get(baseKey);
                        if (list == null) {
                            list = new ArrayList<>();
                            byBaseName.put(baseKey, list);
                        }
                        list.add(lowerPath);
                    }
                }
            }
            db.beginTransaction();
            try {
                for (int i = 0; i < correctedIds.size(); i++) {
                    List<String> candidates = byBaseName.get(correctedBases.get(i));
                    if (candidates != null && candidates.size() == 1) {
                        ContentValues cv = new ContentValues();
                        cv.put("corrected_from_lower_path", candidates.get(0));
                        linked += db.update(
                            "library_books", cv, "id=?",
                            new String[] { String.valueOf(correctedIds.get(i)[0]) }
                        );
                    }
                }
                db.setTransactionSuccessful();
            } finally {
                db.endTransaction();
            }
        } catch (Exception ignored) {
        }
        return linked;
    }

    private static long parseLongSafe(String raw, long fallback) {
        if (raw == null || raw.trim().isEmpty()) return fallback;
        try {
            return Long.parseLong(raw.trim());
        } catch (Exception e) {
            return fallback;
        }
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

    private static void copyFileStream(File src, File dst) throws Exception {
        try (InputStream in = new FileInputStream(src);
             OutputStream out = new FileOutputStream(dst)) {
            byte[] buf = new byte[32768];
            int n;
            while ((n = in.read(buf)) > 0) {
                out.write(buf, 0, n);
            }
            out.flush();
            if (out instanceof FileOutputStream) {
                ((FileOutputStream) out).getFD().sync();
            }
        }
    }

    // =========================================================================
    // BACKUP E RESTAURAÇÃO LOCAL NO CELULAR (.eblib / .db)
    // =========================================================================

    public JSObject exportLocalBackup(String targetDirPath, String customFileName) throws Exception {
        DB_FILE_RW_LOCK.writeLock().lock();
        try {
            SQLiteDatabase db = getWritableDatabase();
            int totalBooks = 0;
            try (Cursor c = db.rawQuery("SELECT COUNT(*) FROM library_books WHERE is_hidden = 0", null)) {
                if (c.moveToFirst()) totalBooks = c.getInt(0);
            }

            execPragmaSafe(db, "PRAGMA wal_checkpoint(FULL)");

            File dir;
            if (targetDirPath != null && !targetDirPath.trim().isEmpty()) {
                dir = resolveReadableFile(targetDirPath);
            } else {
                File primary = Environment.getExternalStorageDirectory();
                dir = new File(primary, "Documents/EstudoBiblico/Backups");
                if (!dir.exists() && !dir.mkdirs()) {
                    dir = new File(primary, "Download");
                }
            }

            if (dir == null) {
                throw new IllegalArgumentException("Pasta de destino inválida para salvar o backup.");
            }
            if (!dir.exists() && !dir.mkdirs()) {
                throw new IllegalStateException("Não foi possível criar a pasta: " + dir.getAbsolutePath());
            }

            String stamp = new SimpleDateFormat("yyyyMMdd_HHmmss", Locale.US).format(new Date());
            String cleanName = customFileName == null ? "" : customFileName.trim().replaceAll("[\\\\/:*?\"<>|]", "_");
            if (cleanName.isEmpty()) {
                cleanName = "biblioteca_backup_" + stamp + ".eblib";
            } else if (!cleanName.toLowerCase(Locale.ROOT).endsWith(".eblib") && !cleanName.toLowerCase(Locale.ROOT).endsWith(".db")) {
                cleanName += ".eblib";
            }

            File internalDbFile = appContext.getDatabasePath(DB_NAME);
            if (internalDbFile == null || !internalDbFile.exists()) {
                throw new IllegalStateException("Banco interno da biblioteca não encontrado.");
            }

            File outFile = new File(dir, cleanName);
            File tmpFile = new File(dir, cleanName + ".tmp");

            copyFileStream(internalDbFile, tmpFile);
            if (outFile.exists()) outFile.delete();
            if (!tmpFile.renameTo(outFile)) {
                copyFileStream(tmpFile, outFile);
                tmpFile.delete();
            }

            long now = System.currentTimeMillis();
            setMeta(db, "last_backup_path", outFile.getAbsolutePath());
            setMeta(db, "last_backup_at", String.valueOf(now));

            JSObject out = new JSObject();
            out.put("ok", true);
            out.put("path", outFile.getAbsolutePath());
            out.put("fileName", outFile.getName());
            out.put("sizeBytes", outFile.length());
            out.put("totalBooks", totalBooks);
            out.put("savedAt", now);
            return out;
        } finally {
            DB_FILE_RW_LOCK.writeLock().unlock();
        }
    }

    // B3 (Lote 1): restauração validada e atômica. Candidato é copiado
    // para temporário no MESMO volume do destino e validado somente
    // leitura (integridade, versão de esquema, tabelas/colunas e
    // contagens) antes de tocar no banco vivo; cópia pré-restauracao
    // identificada é retida (3 por destino); troca por rename; reabre
    // e confere relendo — divergiu, volta a cópia prévia.
    private static final String[] RESTORE_COUNT_TABLES = {
        "library_books", "library_groups", "library_folders",
        "library_pending_categories", "library_excluded_paths",
        "library_meta", "library_book_toc", "library_book_bookmarks",
        "library_book_enrichment"
    };
    private static final int RESTORE_PRE_COPIES_KEPT = 3;

    private static String sha256Hex(File f) throws Exception {
        java.security.MessageDigest md = java.security.MessageDigest.getInstance("SHA-256");
        try (InputStream in = new FileInputStream(f)) {
            byte[] buf = new byte[32768];
            int n;
            while ((n = in.read(buf)) > 0) md.update(buf, 0, n);
        }
        StringBuilder sb = new StringBuilder();
        for (byte b : md.digest()) sb.append(String.format(Locale.US, "%02x", b));
        return sb.toString();
    }

    private static void fsyncDir(File dir) {
        if (dir == null) return;
        try {
            java.io.FileDescriptor fd = android.system.Os.open(
                dir.getAbsolutePath(), android.system.OsConstants.O_RDONLY, 0);
            try {
                android.system.Os.fsync(fd);
            } finally {
                android.system.Os.close(fd);
            }
        } catch (Exception ignored) {
            // Melhor esforço: nem todo sistema de arquivos aceita fsync
            // de diretório; o rename já é atômico no mesmo volume.
        }
    }

    private static boolean integrityOk(SQLiteDatabase db) {
        try (Cursor c = db.rawQuery("PRAGMA integrity_check", null)) {
            boolean any = false;
            while (c.moveToNext()) {
                any = true;
                String row = c.isNull(0) ? "" : c.getString(0);
                if (!"ok".equalsIgnoreCase(row.trim())) return false;
            }
            return any;
        } catch (Exception e) {
            return false;
        }
    }

    private static Map<String, Long> countRestoreTables(SQLiteDatabase db) {
        Map<String, Long> counts = new HashMap<>();
        for (String table : RESTORE_COUNT_TABLES) {
            if (!tableExists(db, table)) continue;
            try (Cursor c = db.rawQuery("SELECT COUNT(*) FROM " + table, null)) {
                counts.put(table, c.moveToFirst() ? c.getLong(0) : -1L);
            }
        }
        return counts;
    }

    // Valida o candidato sem tocar no banco vivo. Devolve contagens
    // lidas; lança IllegalArgumentException em pt-BR se recusado.
    private Map<String, Long> validateRestoreCandidate(File candidate, int[] userVersionOut) {
        try (InputStream in = new FileInputStream(candidate)) {
            byte[] header = new byte[16];
            int read = in.read(header);
            String magic = read == 16 ? new String(header, "US-ASCII") : "";
            if (!magic.startsWith("SQLite format 3")) {
                throw new IllegalArgumentException(
                    "Este arquivo não é um backup válido da Biblioteca (não é um banco SQLite). Nada foi alterado.");
            }
        } catch (IllegalArgumentException e) {
            throw e;
        } catch (Exception e) {
            throw new IllegalArgumentException(
                "Não foi possível ler o arquivo de backup da Biblioteca. Nada foi alterado.");
        }
        SQLiteDatabase db = null;
        try {
            db = SQLiteDatabase.openDatabase(
                candidate.getAbsolutePath(), null, SQLiteDatabase.OPEN_READONLY);
            if (!integrityOk(db)) {
                throw new IllegalArgumentException(
                    "O backup da Biblioteca está corrompido (falha na verificação de integridade) e foi recusado. Nada foi alterado.");
            }
            int userVersion;
            try (Cursor c = db.rawQuery("PRAGMA user_version", null)) {
                userVersion = c.moveToFirst() ? c.getInt(0) : 0;
            }
            userVersionOut[0] = userVersion;
            if (userVersion > DB_VERSION) {
                throw new IllegalArgumentException(
                    "Este backup da Biblioteca é de uma versão mais nova do aplicativo e foi recusado. Nada foi alterado.");
            }
            if (!tableExists(db, "library_books")) {
                throw new IllegalArgumentException(
                    "Este arquivo não é um backup válido da Biblioteca. Nada foi alterado.");
            }
            // Esquema atual exige todas as tabelas do catálogo; backup
            // antigo (versão menor) é migrado na reabertura, que cria as
            // tabelas que faltam sem apagar dados.
            if (userVersion >= DB_VERSION) {
                for (String table : RESTORE_COUNT_TABLES) {
                    if (!tableExists(db, table)) {
                        throw new IllegalArgumentException(
                            "Este backup da Biblioteca está incompleto (falta a tabela " + table + ") e foi recusado. Nada foi alterado.");
                    }
                }
            }
            Set<String> cols = new HashSet<>();
            try (Cursor c = db.rawQuery("PRAGMA table_info(library_books)", null)) {
                while (c.moveToNext()) cols.add(c.getString(1).toLowerCase(Locale.ROOT));
            }
            for (String required : new String[] {"id", "path", "lower_path", "file_name", "title", "format"}) {
                if (!cols.contains(required)) {
                    throw new IllegalArgumentException(
                        "Este backup da Biblioteca tem estrutura incompatível (falta a coluna " + required + ") e foi recusado. Nada foi alterado.");
                }
            }
            Map<String, Long> counts = countRestoreTables(db);
            Long books = counts.get("library_books");
            if (books == null || books < 0) {
                throw new IllegalArgumentException(
                    "Não foi possível conferir os livros deste backup da Biblioteca. Nada foi alterado.");
            }
            return counts;
        } catch (IllegalArgumentException e) {
            throw e;
        } catch (Exception e) {
            throw new IllegalArgumentException(
                "Este arquivo não é um backup válido da Biblioteca e foi recusado. Nada foi alterado.");
        } finally {
            if (db != null) {
                try { db.close(); } catch (Exception ignored) {}
            }
        }
    }

    private void prunePreRestoreCopies(File preDir) {
        for (String prefix : new String[] {DB_NAME + ".pre-restore-", DB_NAME + ".rejected-"}) {
            try {
                File[] files = preDir.listFiles((d, name) ->
                    name.startsWith(prefix) && name.endsWith(".db"));
                if (files == null || files.length <= RESTORE_PRE_COPIES_KEPT) continue;
                java.util.Arrays.sort(files, (a, b) -> {
                    int byTime = Long.compare(b.lastModified(), a.lastModified());
                    return byTime != 0 ? byTime : b.getName().compareTo(a.getName());
                });
                for (int i = RESTORE_PRE_COPIES_KEPT; i < files.length; i++) {
                    //noinspection ResultOfMethodCallIgnored
                    files[i].delete();
                }
            } catch (Exception ignored) {
            }
        }
    }

    public JSObject restoreLocalBackup(String backupFilePath) throws Exception {
        DB_FILE_RW_LOCK.writeLock().lock();
        File candidate = null;
        try {
            File srcFile = resolveReadableFile(backupFilePath);
            if (srcFile == null || !srcFile.exists() || !srcFile.isFile() || srcFile.length() == 0) {
                throw new IllegalArgumentException("Arquivo de backup não encontrado: " + backupFilePath);
            }
            File internalDbFile = appContext.getDatabasePath(DB_NAME);
            if (internalDbFile == null) {
                throw new IllegalStateException("Banco interno da biblioteca não encontrado.");
            }
            if (srcFile.getCanonicalPath().equals(internalDbFile.getCanonicalPath())) {
                throw new IllegalArgumentException(
                    "O arquivo escolhido já é o banco atual da Biblioteca. Nada foi alterado.");
            }
            File parentDir = internalDbFile.getParentFile();
            if (parentDir != null && !parentDir.exists()) parentDir.mkdirs();
            if (parentDir == null || !parentDir.isDirectory()) {
                throw new IllegalStateException("Pasta interna da Biblioteca inacessível.");
            }

            // 1) Candidato em temporário no mesmo volume + validação
            // somente leitura, antes de tocar no banco vivo.
            String stamp = new SimpleDateFormat("yyyyMMdd_HHmmss_SSS", Locale.US).format(new Date());
            candidate = new File(parentDir, DB_NAME + ".restore-candidate-" + stamp + ".tmp");
            copyFileStream(srcFile, candidate);
            int[] userVersion = new int[1];
            Map<String, Long> validatedCounts = validateRestoreCandidate(candidate, userVersion);
            String candidateSha = sha256Hex(candidate);

            // 2) Banco atual: checkpoint, fechar e cópia prévia
            // identificada (data + hash), retida fora da limpeza.
            SQLiteDatabase live = getWritableDatabase();
            execPragmaSafe(live, "PRAGMA wal_checkpoint(FULL)");
            close();
            File preDir = new File(parentDir, "pre-restore");
            if (!preDir.exists()) preDir.mkdirs();
            File preCopy = null;
            long preBooks = -1;
            try {
                if (internalDbFile.exists() && internalDbFile.length() > 0) {
                    String liveSha = sha256Hex(internalDbFile);
                    preCopy = new File(preDir, DB_NAME + ".pre-restore-" + stamp
                        + "-" + liveSha.substring(0, 12) + ".db");
                    copyFileStream(internalDbFile, preCopy);
                    if (!liveSha.equals(sha256Hex(preCopy))) {
                        throw new IllegalStateException(
                            "A cópia de segurança da Biblioteca atual não conferiu; restauração cancelada sem alterar nada.");
                    }
                    SQLiteDatabase preDb = null;
                    try {
                        preDb = SQLiteDatabase.openDatabase(
                            preCopy.getAbsolutePath(), null, SQLiteDatabase.OPEN_READONLY);
                        Map<String, Long> preCounts = countRestoreTables(preDb);
                        Long b = preCounts.get("library_books");
                        preBooks = b == null ? -1 : b;
                    } finally {
                        if (preDb != null) {
                            try { preDb.close(); } catch (Exception ignored) {}
                        }
                    }
                }
            } catch (Exception e) {
                // Falha antes da troca: banco vivo intacto, reabrir.
                try { getWritableDatabase(); } catch (Exception ignored) {}
                throw e;
            }

            // 3) Troca atômica por rename no mesmo volume.
            new File(internalDbFile.getAbsolutePath() + "-wal").delete();
            new File(internalDbFile.getAbsolutePath() + "-shm").delete();
            new File(internalDbFile.getAbsolutePath() + "-journal").delete();
            if (!candidate.renameTo(internalDbFile)) {
                try { getWritableDatabase(); } catch (Exception ignored) {}
                throw new IllegalStateException(
                    "Não foi possível trocar o banco da Biblioteca; o catálogo atual foi mantido.");
            }
            candidate = null; // virou o banco vivo
            fsyncDir(parentDir);

            // 4) Reabrir (migra backup antigo) e conferir relendo:
            // integridade + contagens iguais às validadas.
            try {
                SQLiteDatabase reopened = getWritableDatabase();
                addColumnIfMissing(reopened, "library_books", "file_size", "INTEGER DEFAULT 0");
                addColumnIfMissing(reopened, "library_books", "is_hidden", "INTEGER DEFAULT 0");
                try {
                    reopened.execSQL("UPDATE library_books SET is_hidden = 0 WHERE is_hidden IS NULL");
                } catch (Exception ignored) {
                }
                if (!integrityOk(reopened)) {
                    throw new IllegalStateException("integridade");
                }
                Map<String, Long> afterCounts = countRestoreTables(reopened);
                for (Map.Entry<String, Long> e : validatedCounts.entrySet()) {
                    Long after = afterCounts.get(e.getKey());
                    if (after == null || !after.equals(e.getValue())) {
                        throw new IllegalStateException("contagem " + e.getKey());
                    }
                }
                createIndexes(reopened);
                long now = System.currentTimeMillis();
                setMeta(reopened, "last_restore_path", srcFile.getAbsolutePath());
                setMeta(reopened, "last_restore_at", String.valueOf(now));

                JSObject summary = getSummaryAndGroups();
                JSObject out = new JSObject();
                out.put("ok", true);
                out.put("restoredPath", srcFile.getAbsolutePath());
                out.put("totalBooks", summary.optInt("totalBooks", 0));
                out.put("pdfCount", summary.optInt("pdfCount", 0));
                out.put("epubCount", summary.optInt("epubCount", 0));
                out.put("favCount", summary.optInt("favCount", 0));
                out.put("pinnedCount", summary.optInt("pinnedCount", 0));
                out.put("groupsCount", summary.optJSONArray("groups") != null ? summary.optJSONArray("groups").length() : 0);
                out.put("validatedBooks", validatedCounts.get("library_books"));
                out.put("backupUserVersion", userVersion[0]);
                out.put("backupSha256", candidateSha);
                out.put("integrityOk", true);
                if (preCopy != null) out.put("preRestorePath", preCopy.getAbsolutePath());
                JSObject countsObj = new JSObject();
                for (Map.Entry<String, Long> e : validatedCounts.entrySet()) {
                    countsObj.put(e.getKey(), e.getValue());
                }
                out.put("validatedCounts", countsObj);
                prunePreRestoreCopies(preDir);
                return out;
            } catch (Exception verifyError) {
                // 5) Divergiu depois da troca: volta a cópia prévia e
                // erro verdadeiro. Nunca parar sem destino válido.
                String rollbackNote = "";
                try {
                    close();
                    new File(internalDbFile.getAbsolutePath() + "-wal").delete();
                    new File(internalDbFile.getAbsolutePath() + "-shm").delete();
                    new File(internalDbFile.getAbsolutePath() + "-journal").delete();
                    if (preCopy != null && preCopy.exists()) {
                        File rejected = new File(preDir, DB_NAME + ".rejected-" + stamp + ".db");
                        //noinspection ResultOfMethodCallIgnored
                        internalDbFile.renameTo(rejected);
                        File rollbackTmp = new File(parentDir, DB_NAME + ".rollback-" + stamp + ".tmp");
                        copyFileStream(preCopy, rollbackTmp);
                        if (!rollbackTmp.renameTo(internalDbFile)) {
                            throw new IllegalStateException("rename de volta falhou");
                        }
                        fsyncDir(parentDir);
                    }
                    SQLiteDatabase restored = getWritableDatabase();
                    if (!integrityOk(restored)) {
                        rollbackNote = " A cópia anterior também não passou na verificação de integridade.";
                    } else if (preBooks >= 0) {
                        Map<String, Long> backCounts = countRestoreTables(restored);
                        Long b = backCounts.get("library_books");
                        if (b == null || b != preBooks) {
                            rollbackNote = " A contagem da cópia anterior divergiu ao voltar.";
                        }
                    }
                } catch (Exception rollbackError) {
                    rollbackNote = " Não foi possível voltar automaticamente à cópia anterior"
                        + (preCopy != null ? " (" + preCopy.getAbsolutePath() + ")" : "") + ".";
                    try { getWritableDatabase(); } catch (Exception ignored) {}
                }
                throw new IllegalStateException(
                    "O backup restaurado não conferiu ao reabrir e a Biblioteca anterior foi mantida." + rollbackNote);
            }
        } finally {
            if (candidate != null && candidate.exists()) {
                //noinspection ResultOfMethodCallIgnored
                candidate.delete();
            }
            DB_FILE_RW_LOCK.writeLock().unlock();
        }
    }

    // =========================================================================
    // VARREDURA DE PASTAS
    // =========================================================================

    public String lookupPendingCategoryForFile(SQLiteDatabase db, File f, String lowerKey) {
        if (db == null || f == null) return "";
        String key = (lowerKey == null || lowerKey.isEmpty()) ? canonicalKey(f.getAbsolutePath()) : lowerKey;
        if (!key.isEmpty()) {
            try (Cursor c = db.rawQuery("SELECT category_path FROM library_pending_categories WHERE lower_path=? LIMIT 1", new String[] { key })) {
                if (c.moveToFirst()) {
                    String cat = normalizeCategoryPath(c.getString(0));
                    if (!cat.isEmpty()) return cat;
                }
            } catch (Exception ignored) {
            }
        }
        String fnLow = f.getName() != null ? f.getName().toLowerCase(Locale.ROOT) : "";
        long sz = f.isFile() ? f.length() : 0L;
        if (!fnLow.isEmpty()) {
            try (Cursor c = db.rawQuery(
                "SELECT category_path FROM library_pending_categories WHERE file_name_lower=? AND (file_size=? OR file_size=0 OR ?=0) ORDER BY updated_at DESC LIMIT 1",
                new String[] { fnLow, String.valueOf(sz), String.valueOf(sz) }
            )) {
                if (c.moveToFirst()) {
                    String cat = normalizeCategoryPath(c.getString(0));
                    if (!cat.isEmpty()) return cat;
                }
            } catch (Exception ignored) {
            }
        }
        return "";
    }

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
        int catUpdated = 0;
        int mensageiroClassified = 0;
        int mensageiroDivergent = 0;
        Set<String> newGroups = new LinkedHashSet<>();

        Set<String> excludedKeys = loadExcludedKeys(db);

        db.beginTransaction();
        try {
            ContentValues fcv = new ContentValues();
            fcv.put("path", root.getAbsolutePath());
            fcv.put("recursive", recursive ? 1 : 0);
            fcv.put("added_at", now);
            fcv.put("default_category", baseCat);
            fcv.put("derive_subgroups", deriveSubgroupsFromFolders ? 1 : 0);
            db.insertWithOnConflict("library_folders", null, fcv, SQLiteDatabase.CONFLICT_REPLACE);

            String rootPrefix = root.getAbsolutePath();
            if (!rootPrefix.endsWith("/")) rootPrefix += "/";

            for (File f : found) {
                String fp = f.getAbsolutePath();
                String fmt = detectFormat(fp);
                if (fmt.isEmpty()) continue;

                String cKey = canonicalKey(fp);
                if (excludedKeys.contains(cKey)) {
                    skipped++;
                    continue;
                }
                String pendingCat = lookupPendingCategoryForFile(db, f, cKey);

                long existingId = -1;
                long existingSize = 0;
                String existingCat = "";
                String existingAllCats = "";
                try (Cursor c = db.rawQuery("SELECT id, IFNULL(file_size, 0), IFNULL(category_path, ''), IFNULL(all_categories, '') FROM library_books WHERE lower_path=?", new String[] { cKey })) {
                    if (c.moveToFirst()) {
                        existingId = c.getLong(0);
                        existingSize = c.getLong(1);
                        existingCat = c.isNull(2) ? "" : c.getString(2);
                        existingAllCats = c.isNull(3) ? "" : c.getString(3);
                    }
                }
                MensageiroDaPazClassifier.Result mensageiro =
                    MensageiroDaPazClassifier.classify(fp);
                if (mensageiro != null && mensageiro.divergent) mensageiroDivergent++;
                if (existingId > 0) {
                    long diskSize = f.length();
                    ContentValues upd = new ContentValues();
                    if (diskSize > 0 && diskSize != existingSize) {
                        upd.put("file_size", diskSize);
                    }
                    if (mensageiro != null
                        && MensageiroDaPazClassifier.isReplaceableCategory(existingCat)
                        && !mensageiro.categoryPath.equals(existingCat.trim())) {
                        // Reclassificação retroativa idempotente do Mensageiro
                        // da Paz: só substitui categoria vazia ou do próprio
                        // jornal; manual de outro assunto fica intacta.
                        String[] mParts = splitGroupAndSubgroup(mensageiro.categoryPath);
                        upd.put("category_path", mensageiro.categoryPath);
                        upd.put("all_categories", mergeMensageiroIntoAllCategories(
                            existingAllCats, existingCat, mensageiro.categoryPath));
                        upd.put("group_name", mParts[0]);
                        upd.put("subgroup_name", mParts[1]);
                        registerHierarchyPrefixes(mensageiro.categoryPath, newGroups);
                        catUpdated++;
                        mensageiroClassified++;
                    } else if (!pendingCat.isEmpty() && existingCat.trim().isEmpty()) {
                        String[] pParts = splitGroupAndSubgroup(pendingCat);
                        upd.put("category_path", pendingCat);
                        upd.put("all_categories", "\n" + pendingCat + "\n");
                        upd.put("group_name", pParts[0]);
                        upd.put("subgroup_name", pParts[1]);
                        registerHierarchyPrefixes(pendingCat, newGroups);
                        catUpdated++;
                    }
                    if (upd.size() > 0) {
                        db.update("library_books", upd, "id=?", new String[] { String.valueOf(existingId) });
                    }
                    skipped++;
                    continue;
                }

                String catPath = pendingCat;
                if (mensageiro != null
                    && MensageiroDaPazClassifier.isReplaceableCategory(catPath)) {
                    catPath = mensageiro.categoryPath;
                    mensageiroClassified++;
                }
                if (catPath.isEmpty()) {
                    catPath = baseCat;
                    if (deriveSubgroupsFromFolders && fp.startsWith(rootPrefix)) {
                        String rel = fp.substring(rootPrefix.length());
                        int lastSlash = rel.lastIndexOf('/');
                        if (lastSlash > 0) {
                            String relDir = normalizeCategoryPath(rel.substring(0, lastSlash));
                            catPath = baseCat.isEmpty() ? relDir : normalizeCategoryPath(baseCat + "/" + relDir);
                        }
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
                cv.put("title_sort", PtTextOrder.sortKey(stripExtension(fileName)));
                cv.put("author", "");
                cv.put("author_sort", "");
                cv.put("description", "");
                cv.put("format", fmt);
                cv.put("category_path", catPath);
                cv.put("all_categories", catPath.isEmpty() ? "" : ("\n" + catPath + "\n"));
                cv.put("group_name", parts[0]);
                cv.put("subgroup_name", parts[1]);
                cv.put("genres", "");
                cv.put("series", "");
                cv.put("book_genre", "");
                cv.put("subject", "");
                cv.put("publisher", "");
                cv.put("publisher_sort", "");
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
        res.put("categoryUpdated", catUpdated);
        res.put("mensageiroClassified", mensageiroClassified);
        res.put("mensageiroDivergent", mensageiroDivergent);
        return res;
    }

    private void collectBooksRecursive(File dir, boolean recursive, List<File> out, int depth) {
        if (dir == null || depth > 12 || out.size() >= 60000) return;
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

    // =========================================================================
    // LEITURA DE LIVROS, RESUMO, DUPLICADOS, OCULTAÇÃO E FACETAS
    // =========================================================================

    private JSObject readBookRow(Cursor c) {
        JSObject row = new JSObject();
        String personalPath = c.isNull(7) ? "" : c.getString(7);
        row.put("id", c.getLong(0));
        row.put("path", c.getString(1));
        row.put("fileName", c.getString(2));
        row.put("title", c.getString(3));
        row.put("author", c.isNull(4) ? "" : c.getString(4));
        row.put("description", c.isNull(5) ? "" : c.getString(5));
        row.put("format", c.getString(6));
        row.put("categoryPath", personalPath);
        row.put("personalPath", personalPath);
        row.put("groupName", c.isNull(8) ? "" : c.getString(8));
        row.put("subgroupName", c.isNull(9) ? "" : c.getString(9));
        row.put("bookGenre", c.isNull(10) ? "" : c.getString(10));
        row.put("subject", c.isNull(11) ? "" : c.getString(11));
        row.put("publisher", c.isNull(12) ? "" : c.getString(12));
        row.put("pubYear", c.isNull(13) ? 0 : c.getInt(13));
        row.put("coverPath", c.isNull(14) ? "" : c.getString(14));
        row.put("isFavorite", c.getInt(15) == 1);
        row.put("isPinned", c.getInt(16) == 1);
        row.put("pinnedOrder", c.getInt(17));
        row.put("customSort", c.getInt(18));
        row.put("rating", c.getDouble(19));
        row.put("addedAt", c.getLong(20));
        row.put("lastOpenedAt", c.getLong(21));
        row.put("currentPage", c.getInt(22));
        row.put("totalPages", c.getInt(23));
        row.put("currentChapter", c.getInt(24));
        row.put("progressPct", c.getDouble(25));
        row.put("metaSource", c.isNull(26) ? "" : c.getString(26));
        row.put("metaUpdatedAt", c.isNull(27) ? 0L : c.getLong(27));
        row.put("metaAiNote", c.isNull(28) ? "" : c.getString(28));
        row.put("fileSize", c.isNull(29) ? 0L : c.getLong(29));
        row.put("isHidden", !c.isNull(30) && c.getInt(30) == 1);
        String correctedFrom = "";
        try {
            correctedFrom = c.isNull(31) ? "" : c.getString(31);
        } catch (Exception ignored) {
        }
        row.put("correctedFromPath", correctedFrom == null ? "" : correctedFrom);
        // Etiqueta "Corrigido" da estante: vínculo gravado OU sufixo gerado
        // pelo app no nome do arquivo (corrigido ainda sem vínculo, ex.:
        // separação com folha duvidosa). Derivação barata por linha
        // devolvida (página da estante), sem custo sobre o catálogo todo.
        row.put("isCorrectedVersion",
            (correctedFrom != null && !correctedFrom.trim().isEmpty())
                || isGeneratedCorrectedFileName(c.isNull(2) ? "" : c.getString(2)));
        return row;
    }

    public JSObject findDuplicateBooks() {
        return LibraryDuplicatesHelper.findDuplicateBooks(getWritableDatabase());
    }

    public JSObject setBookHidden(long id, boolean hidden) {
        SQLiteDatabase db = getWritableDatabase();
        ContentValues cv = new ContentValues();
        cv.put("is_hidden", hidden ? 1 : 0);
        int updated = db.update("library_books", cv, "id=?", new String[] { String.valueOf(id) });
        JSObject out = new JSObject();
        out.put("ok", updated > 0);
        out.put("id", id);
        out.put("hidden", hidden);
        return out;
    }

    public JSObject listHiddenBooks() {
        SQLiteDatabase db = getReadableDatabase();
        JSArray items = new JSArray();
        try (Cursor c = db.rawQuery(
            "SELECT " + BOOK_SELECT_COLS + " FROM library_books WHERE is_hidden = 1 ORDER BY title_sort ASC, title COLLATE NOCASE ASC",
            null
        )) {
            while (c.moveToNext()) {
                items.put(readBookRow(c));
            }
        }
        JSObject out = new JSObject();
        out.put("ok", true);
        out.put("items", items);
        return out;
    }

    public JSObject getSummaryAndGroups() {
        SQLiteDatabase db = getReadableDatabase();
        JSObject out = new JSObject();

        int totalBooks = 0, hiddenCount = 0, pdfCount = 0, epubCount = 0, favCount = 0, pinnedCount = 0, readingCount = 0, uncategorizedCount = 0;
        int pendingMetaCount = 0, aiOrganizedCount = 0, humanOrganizedCount = 0;
        int withAuthorCount = 0, withGenreCount = 0, withSubjectCount = 0, withPublisherCount = 0, withYearCount = 0;

        // Passagem única agregada para visíveis e ocultos
        try (Cursor c = db.rawQuery(
            "SELECT " +
            "SUM(CASE WHEN is_hidden=0 THEN 1 ELSE 0 END), " +
            "SUM(CASE WHEN is_hidden=1 THEN 1 ELSE 0 END), " +
            "SUM(CASE WHEN is_hidden=0 AND format='pdf' THEN 1 ELSE 0 END), " +
            "SUM(CASE WHEN is_hidden=0 AND format='epub' THEN 1 ELSE 0 END), " +
            "SUM(CASE WHEN is_hidden=0 AND is_favorite=1 THEN 1 ELSE 0 END), " +
            "SUM(CASE WHEN is_hidden=0 AND is_pinned=1 THEN 1 ELSE 0 END), " +
            "SUM(CASE WHEN is_hidden=0 AND (last_opened_at>0 OR progress_pct>0) THEN 1 ELSE 0 END), " +
            "SUM(CASE WHEN is_hidden=0 AND (category_path='' OR category_path IS NULL) THEN 1 ELSE 0 END), " +
            "SUM(CASE WHEN is_hidden=0 AND (meta_source='' OR meta_source IS NULL) THEN 1 ELSE 0 END), " +
            "SUM(CASE WHEN is_hidden=0 AND meta_source='ai' THEN 1 ELSE 0 END), " +
            "SUM(CASE WHEN is_hidden=0 AND meta_source='human' THEN 1 ELSE 0 END), " +
            "SUM(CASE WHEN is_hidden=0 AND author!='' AND author IS NOT NULL THEN 1 ELSE 0 END), " +
            "SUM(CASE WHEN is_hidden=0 AND book_genre!='' AND book_genre IS NOT NULL THEN 1 ELSE 0 END), " +
            "SUM(CASE WHEN is_hidden=0 AND subject!='' AND subject IS NOT NULL THEN 1 ELSE 0 END), " +
            "SUM(CASE WHEN is_hidden=0 AND publisher!='' AND publisher IS NOT NULL THEN 1 ELSE 0 END), " +
            "SUM(CASE WHEN is_hidden=0 AND pub_year!=0 THEN 1 ELSE 0 END) " +
            "FROM library_books",
            null
        )) {
            if (c.moveToFirst()) {
                totalBooks = c.getInt(0);
                hiddenCount = c.getInt(1);
                pdfCount = c.getInt(2);
                epubCount = c.getInt(3);
                favCount = c.getInt(4);
                pinnedCount = c.getInt(5);
                readingCount = c.getInt(6);
                uncategorizedCount = c.getInt(7);
                pendingMetaCount = c.getInt(8);
                aiOrganizedCount = c.getInt(9);
                humanOrganizedCount = c.getInt(10);
                withAuthorCount = c.getInt(11);
                withGenreCount = c.getInt(12);
                withSubjectCount = c.getInt(13);
                withPublisherCount = c.getInt(14);
                withYearCount = c.getInt(15);
            }
        }

        int[] studyCounts = LibraryStudyStore.getStudySummaryCounts(db);

        Map<String, Integer> directCounts = new HashMap<>();
        Map<String, Integer> treeCounts = new HashMap<>();
        Set<String> allPaths = new LinkedHashSet<>();

        Map<String, Long> groupCreatedAt = new HashMap<>();
        try (Cursor c = db.rawQuery("SELECT path, created_at FROM library_groups ORDER BY sort_order ASC, path COLLATE NOCASE ASC", null)) {
            while (c.moveToNext()) {
                String gp = normalizeCategoryPath(c.getString(0));
                if (!gp.isEmpty()) {
                    registerHierarchyPrefixes(gp, allPaths);
                    long createdAt = c.isNull(1) ? 0L : c.getLong(1);
                    if (createdAt > 0 && !groupCreatedAt.containsKey(gp)) {
                        groupCreatedAt.put(gp, createdAt);
                    }
                }
            }
        }

        // Agrupado no SQL: combinações distintas de categoria são poucas
        // perto dos 24.321 livros; decodificar livro a livro a cada
        // resumo custava a varredura inteira na checagem de abertura.
        // A contagem do grupo multiplica direto/árvore — mesmo resultado.
        try (Cursor c = db.rawQuery(
            "SELECT category_path, all_categories, COUNT(*) FROM library_books " +
            "WHERE is_hidden = 0 AND category_path != '' GROUP BY category_path, all_categories",
            null
        )) {
            while (c.moveToNext()) {
                int bookCount = c.getInt(2);
                List<String> cats = decodeAllCategories(c.isNull(1) ? "" : c.getString(1), c.getString(0));
                Set<String> countedPrefixesForBook = new HashSet<>();
                for (String cp : cats) {
                    directCounts.put(cp, (directCounts.containsKey(cp) ? directCounts.get(cp) : 0) + bookCount);
                    String[] segs = cp.split("/");
                    StringBuilder acc = new StringBuilder();
                    for (int i = 0; i < segs.length; i++) {
                        if (i > 0) acc.append('/');
                        acc.append(segs[i]);
                        String pref = acc.toString();
                        allPaths.add(pref);
                        if (countedPrefixesForBook.add(pref)) {
                            treeCounts.put(pref, (treeCounts.containsKey(pref) ? treeCounts.get(pref) : 0) + bookCount);
                        }
                    }
                }
            }
        }

        List<String> sortedPaths = new ArrayList<>(allPaths);
        Collections.sort(sortedPaths, PtTextOrder.COMPARATOR);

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
            gObj.put("createdAt", groupCreatedAt.containsKey(gp) ? groupCreatedAt.get(gp) : 0L);
            groupsArr.put(gObj);
        }

        ensureDefaultLibraryFolder();
        File defDir = getDefaultLibraryDir();
        String defaultFolderPath = defDir.getAbsolutePath();
        String defaultDirKey = normalizeDirKey(defaultFolderPath);

        // Livros visíveis contados uma vez por pasta-mãe normalizada:
        // antes cada pasta registrada varria os 24.321 caminhos com
        // normalizeDirKey por arquivo (pastas × livros) a cada resumo.
        // Equivale a isFileInFolderRule: recursiva soma a pasta e as
        // subpastas; não recursiva, só a pasta-mãe exata.
        Map<String, Integer> booksByParentDir = new HashMap<>();
        try (Cursor c = db.rawQuery("SELECT path FROM library_books WHERE is_hidden = 0", null)) {
            while (c.moveToNext()) {
                String bp = c.getString(0);
                if (bp == null || bp.trim().isEmpty()) continue;
                String fileKey = normalizeDirKey(bp);
                int slash = fileKey.lastIndexOf('/');
                if (slash <= 0) continue;
                String parentDir = fileKey.substring(0, slash);
                booksByParentDir.put(parentDir,
                    (booksByParentDir.containsKey(parentDir) ? booksByParentDir.get(parentDir) : 0) + 1);
            }
        } catch (Exception ignored) {
        }

        List<JSObject> folderObjs = new ArrayList<>();
        try (Cursor c = db.rawQuery(
            "SELECT path, recursive, added_at, IFNULL(default_category, ''), IFNULL(derive_subgroups, 1) FROM library_folders ORDER BY added_at DESC",
            null
        )) {
            while (c.moveToNext()) {
                String fp = c.getString(0);
                boolean rec = c.getInt(1) == 1;
                long addedAt = c.getLong(2);
                String defCat = c.isNull(3) ? "" : c.getString(3);
                boolean derive = c.getInt(4) == 1;
                boolean isDef = defaultDirKey.equals(normalizeDirKey(fp));

                int bCount = 0;
                String folderKey = normalizeDirKey(fp);
                if (!folderKey.isEmpty()) {
                    String prefix = folderKey + "/";
                    for (Map.Entry<String, Integer> e : booksByParentDir.entrySet()) {
                        String parentDir = e.getKey();
                        if (parentDir.equals(folderKey)
                                || (rec && parentDir.startsWith(prefix))) {
                            bCount += e.getValue();
                        }
                    }
                }

                JSObject fObj = new JSObject();
                fObj.put("path", fp);
                fObj.put("recursive", rec);
                fObj.put("addedAt", addedAt);
                fObj.put("defaultCategory", defCat);
                fObj.put("deriveSubgroups", derive);
                fObj.put("isDefault", isDef);
                fObj.put("bookCount", bCount);
                folderObjs.add(fObj);
            }
        }
        Collections.sort(folderObjs, (a, b) -> {
            boolean da = a.optBoolean("isDefault", false);
            boolean db2 = b.optBoolean("isDefault", false);
            if (da && !db2) return -1;
            if (db2 && !da) return 1;
            return Long.compare(b.optLong("addedAt", 0L), a.optLong("addedAt", 0L));
        });
        JSArray foldersArr = new JSArray();
        for (JSObject fObj : folderObjs) foldersArr.put(fObj);

        int excludedCount = 0;
        try (Cursor c = db.rawQuery("SELECT COUNT(*) FROM library_excluded_paths", null)) {
            if (c.moveToFirst()) excludedCount = c.getInt(0);
        } catch (Exception ignored) {
        }

        JSObject lastBook = null;
        try (Cursor c = db.rawQuery(
            "SELECT " + BOOK_SELECT_COLS + " FROM library_books WHERE is_hidden = 0 AND last_opened_at > 0 ORDER BY last_opened_at DESC LIMIT 1",
            null
        )) {
            if (c.moveToFirst()) {
                lastBook = readBookRow(c);
            }
        }

        out.put("totalBooks", totalBooks);
        out.put("hiddenCount", hiddenCount);
        out.put("excludedCount", excludedCount);
        out.put("defaultFolderPath", defaultFolderPath);
        out.put("pdfCount", pdfCount);
        out.put("epubCount", epubCount);
        out.put("favCount", favCount);
        out.put("pinnedCount", pinnedCount);
        out.put("readingCount", readingCount);
        out.put("uncategorizedCount", uncategorizedCount);
        out.put("pendingMetaCount", pendingMetaCount);
        out.put("aiOrganizedCount", aiOrganizedCount);
        out.put("humanOrganizedCount", humanOrganizedCount);
        out.put("organizedCount", aiOrganizedCount + humanOrganizedCount);
        out.put("withAuthorCount", withAuthorCount);
        out.put("withGenreCount", withGenreCount);
        out.put("withSubjectCount", withSubjectCount);
        out.put("withPublisherCount", withPublisherCount);
        out.put("withYearCount", withYearCount);
        out.put("enrichedCount", studyCounts[0]);
        out.put("tocBooksCount", studyCounts[1]);
        out.put("bookmarksCount", studyCounts[2]);
        out.put("groups", groupsArr);
        out.put("folders", foldersArr);
        if (lastBook != null) out.put("lastBook", lastBook);
        out.put("lastBackupPath", getMeta(db, "last_backup_path"));
        out.put("lastBackupAt", parseLongSafe(getMeta(db, "last_backup_at"), 0L));
        return out;
    }

    public JSObject getFacets(String kind, String query) {
        SQLiteDatabase db = getReadableDatabase();
        String k = kind == null ? "" : kind.trim().toLowerCase(Locale.ROOT);
        String q = query == null ? "" : query.trim();
        JSArray items = new JSArray();

        if ("titles".equals(k)) {
            if (q.isEmpty()) {
                TreeMap<String, Integer> letterCounts = new TreeMap<>();
                try (Cursor c = db.rawQuery("SELECT title_sort, title FROM library_books WHERE is_hidden = 0 AND title != ''", null)) {
                    while (c.moveToNext()) {
                        String key = initialLetterFromSortKey(
                            c.isNull(0) ? "" : c.getString(0), c.getString(1));
                        letterCounts.put(key, (letterCounts.containsKey(key) ? letterCounts.get(key) : 0) + 1);
                    }
                }
                for (Map.Entry<String, Integer> e : letterCounts.entrySet()) {
                    String key = e.getKey();
                    JSObject obj = new JSObject();
                    obj.put("value", "INITIAL:" + key);
                    obj.put("label", "#".equals(key) ? "0–9 / Símbolos" : ("Letra " + key));
                    obj.put("count", e.getValue());
                    items.put(obj);
                }
            } else {
                String like = "%" + q + "%";
                try (Cursor c = db.rawQuery(
                    "SELECT title, COUNT(*) AS cnt FROM library_books WHERE is_hidden = 0 AND title LIKE ? " +
                    "GROUP BY title COLLATE NOCASE ORDER BY MIN(title_sort) ASC, title COLLATE NOCASE ASC LIMIT 250",
                    new String[] { like }
                )) {
                    while (c.moveToNext()) {
                        String val = c.getString(0);
                        JSObject obj = new JSObject();
                        obj.put("value", val);
                        obj.put("label", val);
                        obj.put("count", c.getInt(1));
                        items.put(obj);
                    }
                }
            }
        } else if ("authors".equals(k)) {
            try (Cursor c = db.rawQuery(
                "SELECT author, COUNT(*) AS cnt FROM library_books WHERE is_hidden = 0 AND author != '' AND author IS NOT NULL " +
                "GROUP BY author COLLATE NOCASE ORDER BY MIN(author_sort) ASC, author COLLATE NOCASE ASC",
                null
            )) {
                while (c.moveToNext()) {
                    JSObject obj = new JSObject();
                    String val = c.getString(0);
                    obj.put("value", val);
                    obj.put("label", val);
                    obj.put("count", c.getInt(1));
                    items.put(obj);
                }
            }
        } else if ("genres".equals(k)) {
            TreeMap<String, Integer> counts = new TreeMap<>(PtTextOrder.COMPARATOR);
            try (Cursor c = db.rawQuery("SELECT book_genre FROM library_books WHERE is_hidden = 0 AND book_genre != '' AND book_genre IS NOT NULL", null)) {
                while (c.moveToNext()) {
                    for (String tok : splitMultiValueField(c.getString(0))) {
                        counts.put(tok, (counts.containsKey(tok) ? counts.get(tok) : 0) + 1);
                    }
                }
            }
            for (Map.Entry<String, Integer> e : counts.entrySet()) {
                JSObject obj = new JSObject();
                obj.put("value", e.getKey());
                obj.put("label", e.getKey());
                obj.put("count", e.getValue());
                items.put(obj);
            }
        } else if ("subjects".equals(k)) {
            TreeMap<String, Integer> counts = new TreeMap<>(PtTextOrder.COMPARATOR);
            try (Cursor c = db.rawQuery("SELECT subject FROM library_books WHERE is_hidden = 0 AND subject != '' AND subject IS NOT NULL", null)) {
                while (c.moveToNext()) {
                    for (String tok : splitMultiValueField(c.getString(0))) {
                        counts.put(tok, (counts.containsKey(tok) ? counts.get(tok) : 0) + 1);
                    }
                }
            }
            for (Map.Entry<String, Integer> e : counts.entrySet()) {
                JSObject obj = new JSObject();
                obj.put("value", e.getKey());
                obj.put("label", e.getKey());
                obj.put("count", e.getValue());
                items.put(obj);
            }
        } else if ("publishers".equals(k)) {
            try (Cursor c = db.rawQuery(
                "SELECT publisher, COUNT(*) AS cnt FROM library_books WHERE is_hidden = 0 AND publisher != '' AND publisher IS NOT NULL " +
                "GROUP BY publisher COLLATE NOCASE ORDER BY MIN(publisher_sort) ASC, publisher COLLATE NOCASE ASC",
                null
            )) {
                while (c.moveToNext()) {
                    JSObject obj = new JSObject();
                    String val = c.getString(0);
                    obj.put("value", val);
                    obj.put("label", val);
                    obj.put("count", c.getInt(1));
                    items.put(obj);
                }
            }
        } else if ("years".equals(k)) {
            try (Cursor c = db.rawQuery(
                "SELECT pub_year, COUNT(*) AS cnt FROM library_books WHERE is_hidden = 0 AND (pub_year > 0 OR pub_year = -1) " +
                "GROUP BY pub_year ORDER BY CASE WHEN pub_year = -1 THEN 1 ELSE 0 END ASC, pub_year DESC",
                null
            )) {
                while (c.moveToNext()) {
                    int yr = c.getInt(0);
                    JSObject obj = new JSObject();
                    obj.put("value", String.valueOf(yr));
                    obj.put("label", yr == -1 ? "Sem data" : String.valueOf(yr));
                    obj.put("count", c.getInt(1));
                    items.put(obj);
                }
            }
        } else if ("folders".equals(k)) {
            TreeMap<String, Integer> counts = new TreeMap<>(PtTextOrder.COMPARATOR);
            try (Cursor c = db.rawQuery("SELECT path FROM library_books WHERE is_hidden = 0", null)) {
                while (c.moveToNext()) {
                    String dir = extractParentFolder(c.getString(0));
                    if (!dir.isEmpty()) {
                        counts.put(dir, (counts.containsKey(dir) ? counts.get(dir) : 0) + 1);
                    }
                }
            }
            for (Map.Entry<String, Integer> e : counts.entrySet()) {
                String full = e.getKey();
                String shortLabel = full
                    .replaceFirst("^/storage/[^/]+/", "")
                    .replaceFirst("^/sdcard/", "");
                JSObject obj = new JSObject();
                obj.put("value", full);
                obj.put("label", shortLabel.isEmpty() ? full : shortLabel);
                obj.put("count", e.getValue());
                items.put(obj);
            }
        } else if ("ratings".equals(k)) {
            try (Cursor c = db.rawQuery(
                "SELECT CAST(ROUND(rating) AS INTEGER) AS stars, COUNT(*) FROM library_books WHERE is_hidden = 0 AND rating > 0 GROUP BY stars ORDER BY stars DESC",
                null
            )) {
                while (c.moveToNext()) {
                    int stars = c.getInt(0);
                    if (stars <= 0) continue;
                    JSObject obj = new JSObject();
                    obj.put("value", String.valueOf(stars));
                    obj.put("label", stars + (stars == 1 ? " estrela" : " estrelas"));
                    obj.put("count", c.getInt(1));
                    items.put(obj);
                }
            }
        }

        JSObject out = new JSObject();
        out.put("kind", k);
        out.put("items", items);
        return out;
    }

    public JSObject queryBooks(
        String tab,
        String categoryPath,
        boolean includeSubgroups,
        String formatFilter,
        String query,
        String sortBy,
        String authorFilter,
        String bookGenreFilter,
        String subjectFilter,
        String publisherFilter,
        int yearFilter,
        String titleFilter,
        String folderFilter,
        int ratingFilter,
        String metaStatusFilter,
        int limit,
        int offset
    ) {
        SQLiteDatabase db = getReadableDatabase();
        StringBuilder where = new StringBuilder(
            " WHERE is_hidden = 0 " +
            // Original com versão corrigida registrada não aparece nas listas;
            // arquivo e registro continuam intactos e ele volta se a
            // corrigida for apagada/resetada. NOT IN com subconsulta
            // materializada (só os vínculos existentes) em vez de NOT EXISTS
            // correlacionado: sem o índice, o correlacionado vira varredura
            // quadrática em 20 mil+ livros e a estante nunca carrega.
            // IFNULL + <> '' garantem que nenhum NULL entre na lista do NOT IN.
            "AND lower_path NOT IN (SELECT IFNULL(corrected_from_lower_path, '') " +
            "FROM library_books " +
            "WHERE IFNULL(corrected_from_lower_path, '') <> '' " +
            "AND corrected_from_lower_path <> lower_path AND is_hidden = 0) "
        );
        List<String> args = new ArrayList<>();

        String cleanTab = tab == null ? "all" : tab.trim().toLowerCase(Locale.ROOT);
        if ("reading".equals(cleanTab)) {
            where.append(" AND (last_opened_at > 0 OR progress_pct > 0) ");
        } else if ("favorites".equals(cleanTab)) {
            where.append(" AND is_favorite = 1 ");
        } else if ("pinned".equals(cleanTab)) {
            where.append(" AND is_pinned = 1 ");
        } else if ("uncategorized".equals(cleanTab)) {
            where.append(" AND (category_path = '' OR category_path IS NULL) ");
        }

        String normCat = normalizeCategoryPath(categoryPath);
        if (!normCat.isEmpty()) {
            if (includeSubgroups) {
                where.append(" AND (category_path = ? OR category_path LIKE ? OR all_categories LIKE ? OR all_categories LIKE ?) ");
                args.add(normCat);
                args.add(normCat + "/%");
                args.add("%\n" + normCat + "\n%");
                args.add("%\n" + normCat + "/%");
            } else {
                where.append(" AND (category_path = ? OR all_categories LIKE ?) ");
                args.add(normCat);
                args.add("%\n" + normCat + "\n%");
            }
        }

        if (authorFilter != null && !authorFilter.trim().isEmpty()) {
            where.append(" AND author = ? COLLATE NOCASE ");
            args.add(authorFilter.trim());
        }

        if (bookGenreFilter != null && !bookGenreFilter.trim().isEmpty()) {
            String bg = bookGenreFilter.trim();
            where.append(" AND (book_genre = ? COLLATE NOCASE OR (';' || REPLACE(book_genre, '; ', ';') || ';') LIKE ?) ");
            args.add(bg);
            args.add("%;" + bg + ";%");
        }

        if (subjectFilter != null && !subjectFilter.trim().isEmpty()) {
            String sj = subjectFilter.trim();
            where.append(" AND (subject = ? COLLATE NOCASE OR (';' || REPLACE(subject, '; ', ';') || ';') LIKE ?) ");
            args.add(sj);
            args.add("%;" + sj + ";%");
        }

        if (publisherFilter != null && !publisherFilter.trim().isEmpty()) {
            where.append(" AND publisher = ? COLLATE NOCASE ");
            args.add(publisherFilter.trim());
        }

        if (yearFilter == -1) {
            where.append(" AND pub_year = -1 ");
        } else if (yearFilter > 0) {
            where.append(" AND pub_year = ? ");
            args.add(String.valueOf(yearFilter));
        }

        if (titleFilter != null && !titleFilter.trim().isEmpty()) {
            String tf = titleFilter.trim();
            if (tf.startsWith("INITIAL:")) {
                String code = tf.substring("INITIAL:".length()).trim().toUpperCase(Locale.ROOT);
                if ("#".equals(code)) {
                    where.append(" AND substr(LTRIM(title), 1, 1) NOT IN ('A','Á','À','Â','Ã','Ä','a','á','à','â','ã','ä','B','b','C','Ç','c','ç','D','d','E','É','È','Ê','Ë','e','é','è','ê','ë','F','f','G','g','H','h','I','Í','Ì','Î','Ï','i','í','ì','î','ï','J','j','K','k','L','l','M','m','N','Ñ','n','ñ','O','Ó','Ò','Ô','Õ','Ö','o','ó','ò','ô','õ','ö','P','p','Q','q','R','r','S','s','T','t','U','Ú','Ù','Û','Ü','u','ú','ù','û','ü','V','v','W','w','X','x','Y','y','Ý','ý','Z','z') ");
                } else if (code.length() == 1 && code.charAt(0) >= 'A' && code.charAt(0) <= 'Z') {
                    where.append(" AND ").append(buildInitialWhereClause(code.charAt(0), args));
                }
            } else {
                where.append(" AND title = ? COLLATE NOCASE ");
                args.add(tf);
            }
        }

        if (folderFilter != null && !folderFilter.trim().isEmpty()) {
            String fNorm = folderFilter.trim().replaceAll("/+$", "");
            where.append(" AND path LIKE ? ");
            args.add(fNorm + "/%");
            if (!includeSubgroups) {
                where.append(" AND substr(path, ?) NOT LIKE '%/%' ");
                args.add(String.valueOf(fNorm.length() + 2));
            }
        }

        if (ratingFilter > 0) {
            where.append(" AND CAST(ROUND(rating) AS INTEGER) = ? ");
            args.add(String.valueOf(ratingFilter));
        }

        String cleanMeta = metaStatusFilter == null ? "all" : metaStatusFilter.trim().toLowerCase(Locale.ROOT);
        if ("pending".equals(cleanMeta)) {
            where.append(" AND (meta_source = '' OR meta_source IS NULL) ");
        } else if ("organized".equals(cleanMeta)) {
            where.append(" AND meta_source IN ('ai', 'human') ");
        } else if ("ai".equals(cleanMeta)) {
            where.append(" AND meta_source = 'ai' ");
        } else if ("human".equals(cleanMeta)) {
            where.append(" AND meta_source = 'human' ");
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
                where.append(
                    " AND (title LIKE ? OR author LIKE ? OR book_genre LIKE ? OR subject LIKE ? OR publisher LIKE ? " +
                    "OR CAST(pub_year AS TEXT) LIKE ? OR (pub_year = -1 AND 'sem data' LIKE ?) OR file_name LIKE ? OR category_path LIKE ?) "
                );
                args.add(like);
                args.add(like);
                args.add(like);
                args.add(like);
                args.add(like);
                args.add(like);
                args.add(like);
                args.add(like);
                args.add(like);
            }
        }

        String orderClause;
        String cleanSort = sortBy == null ? "shelf" : sortBy.trim().toLowerCase(Locale.ROOT);
        if ("meta_updated".equals(cleanSort)) {
            orderClause = " ORDER BY meta_updated_at DESC, title_sort ASC, title COLLATE NOCASE ASC ";
        } else if ("meta_updated_asc".equals(cleanSort)) {
            orderClause = " ORDER BY meta_updated_at ASC, title_sort ASC, title COLLATE NOCASE ASC ";
        } else if ("pending_priority".equals(cleanSort)) {
            orderClause = " ORDER BY is_pinned DESC, is_favorite DESC, last_opened_at DESC, title_sort ASC, title COLLATE NOCASE ASC ";
        } else if ("recent".equals(cleanSort) || "reading".equals(cleanTab)) {
            orderClause = " ORDER BY last_opened_at DESC, is_pinned DESC, title_sort ASC, title COLLATE NOCASE ASC ";
        } else if ("title".equals(cleanSort)) {
            orderClause = " ORDER BY title_sort ASC, title COLLATE NOCASE ASC ";
        } else if ("author".equals(cleanSort)) {
            orderClause = " ORDER BY CASE WHEN author='' THEN 1 ELSE 0 END, author_sort ASC, author COLLATE NOCASE ASC, title_sort ASC, title COLLATE NOCASE ASC ";
        } else if ("publisher".equals(cleanSort)) {
            orderClause = " ORDER BY CASE WHEN publisher='' THEN 1 ELSE 0 END, publisher_sort ASC, publisher COLLATE NOCASE ASC, title_sort ASC, title COLLATE NOCASE ASC ";
        } else if ("year".equals(cleanSort)) {
            orderClause = " ORDER BY CASE WHEN pub_year>0 THEN 0 WHEN pub_year=-1 THEN 1 ELSE 2 END ASC, pub_year DESC, title_sort ASC, title COLLATE NOCASE ASC ";
        } else if ("added".equals(cleanSort)) {
            orderClause = " ORDER BY is_pinned DESC, CASE WHEN is_pinned=1 THEN pinned_order ELSE 999999 END ASC, added_at DESC, title_sort ASC, title COLLATE NOCASE ASC ";
        } else {
            orderClause =
                " ORDER BY is_pinned DESC, " +
                "CASE WHEN is_pinned=1 THEN pinned_order ELSE 999999 END ASC, " +
                "CASE WHEN custom_sort>0 THEN 0 ELSE 1 END ASC, custom_sort ASC, " +
                "title_sort ASC, title COLLATE NOCASE ASC ";
        }

        String[] argArray = args.toArray(new String[0]);
        int totalMatches = 0;
        try (Cursor c = db.rawQuery("SELECT COUNT(*) FROM library_books" + where, argArray)) {
            if (c.moveToFirst()) totalMatches = c.getInt(0);
        }

        int safeLimit = Math.max(10, Math.min(600, limit <= 0 ? 60 : limit));
        int safeOffset = Math.max(0, offset);

        JSArray items = new JSArray();
        String sql = "SELECT " + BOOK_SELECT_COLS + " FROM library_books" + where + orderClause + " LIMIT " + safeLimit + " OFFSET " + safeOffset;

        try (Cursor c = db.rawQuery(sql, argArray)) {
            while (c.moveToNext()) {
                items.put(readBookRow(c));
            }
        }

        JSObject out = new JSObject();
        out.put("total", totalMatches);
        out.put("offset", safeOffset);
        out.put("limit", safeLimit);
        out.put("items", items);
        return out;
    }

    /**
     * Lista enxuta de TODOS os PDFs visíveis para o Organizador
     * (OCR & PDFs Off-line), numa única consulta.
     *
     * Por que não paginar com queryBooks: cada página refazia COUNT(*)
     * + varredura com ORDER BY title (temp b-tree) + OFFSET crescente;
     * com 23 mil PDFs eram 115 chamadas sequenciais (200/página) e a
     * lista ficava minutos em "Carregando auditoria dos PDFs...",
     * ainda mais com correção rodando em segundo plano disputando CPU.
     * Aqui é uma varredura só, sem COUNT, sem OFFSET e só com as
     * colunas que a lista do Organizador usa (sem description nem
     * meta_ai_note, que são os campos largos). A mesma regra de
     * visibilidade do queryBooks vale: oculto não entra e original
     * com corrigida registrada continua fora da lista.
     * Filtro Pessoal e busca de texto são aplicados no JS sobre este
     * conjunto cacheado, sem nova ida ao nativo a cada tecla.
     */
    public JSObject listPdfBooksForAudit() {
        SQLiteDatabase db = getReadableDatabase();
        String sql =
            "SELECT id, path, file_name, title, author, format, category_path, " +
            "all_categories, book_genre, subject, publisher, pub_year, cover_path, " +
            "current_page, total_pages, IFNULL(corrected_from_lower_path, '') " +
            "FROM library_books " +
            "WHERE is_hidden = 0 AND format = 'pdf' " +
            "AND lower_path NOT IN (SELECT IFNULL(corrected_from_lower_path, '') " +
            "FROM library_books " +
            "WHERE IFNULL(corrected_from_lower_path, '') <> '' " +
            "AND corrected_from_lower_path <> lower_path AND is_hidden = 0) " +
            "ORDER BY title_sort ASC, title COLLATE NOCASE ASC";
        JSArray items = new JSArray();
        try (Cursor c = db.rawQuery(sql, null)) {
            while (c.moveToNext()) {
                JSObject row = new JSObject();
                String personalPath = c.isNull(6) ? "" : c.getString(6);
                String fileName = c.isNull(2) ? "" : c.getString(2);
                String correctedFrom = c.isNull(15) ? "" : c.getString(15);
                row.put("id", c.getLong(0));
                row.put("path", c.isNull(1) ? "" : c.getString(1));
                row.put("fileName", fileName);
                row.put("title", c.isNull(3) ? "" : c.getString(3));
                row.put("author", c.isNull(4) ? "" : c.getString(4));
                row.put("format", c.isNull(5) ? "pdf" : c.getString(5));
                row.put("categoryPath", personalPath);
                row.put("personalPath", personalPath);
                row.put("allCategories", c.isNull(7) ? "" : c.getString(7));
                row.put("bookGenre", c.isNull(8) ? "" : c.getString(8));
                row.put("subject", c.isNull(9) ? "" : c.getString(9));
                row.put("publisher", c.isNull(10) ? "" : c.getString(10));
                row.put("pubYear", c.isNull(11) ? 0 : c.getInt(11));
                row.put("coverPath", c.isNull(12) ? "" : c.getString(12));
                row.put("currentPage", c.isNull(13) ? 0 : c.getInt(13));
                row.put("totalPages", c.isNull(14) ? 0 : c.getInt(14));
                row.put("correctedFromPath",
                    correctedFrom == null ? "" : correctedFrom);
                row.put("isCorrectedVersion",
                    (correctedFrom != null && !correctedFrom.trim().isEmpty())
                        || isGeneratedCorrectedFileName(fileName));
                items.put(row);
            }
        }
        JSObject out = new JSObject();
        out.put("ok", true);
        out.put("total", items.length());
        out.put("items", items);
        return out;
    }

    public JSObject updateBookMeta(
        long id,
        String title,
        String author,
        String bookGenre,
        String subject,
        String publisher,
        Integer pubYear,
        String categoryPath,
        Boolean isFavorite,
        Boolean isPinned,
        String metaSource,
        String metaAiNote
    ) {
        SQLiteDatabase db = getWritableDatabase();
        ContentValues cv = new ContentValues();
        boolean isAiWrite = metaSource != null && "ai".equalsIgnoreCase(metaSource.trim());

        if (title != null && !title.trim().isEmpty()) {
            cv.put("title", title.trim());
            cv.put("title_sort", PtTextOrder.sortKey(title));
        }
        if (author != null) {
            cv.put("author", author.trim());
            cv.put("author_sort", PtTextOrder.sortKey(author));
        }
        if (bookGenre != null) cv.put("book_genre", normalizeMultiValueField(bookGenre));
        if (subject != null) cv.put("subject", normalizeMultiValueField(subject));
        if (publisher != null) {
            cv.put("publisher", publisher.trim());
            cv.put("publisher_sort", PtTextOrder.sortKey(publisher));
        }
        if (pubYear != null) {
            int y = pubYear;
            if (y == -1) {
                cv.put("pub_year", -1);
            } else {
                cv.put("pub_year", (y >= 1000 && y <= 2100) ? y : 0);
            }
        }

        // Blindagem nativa: a IA nunca pode alterar a classificação Pessoal (category_path)
        if (categoryPath != null && !isAiWrite) {
            String norm = normalizeCategoryPath(categoryPath);
            String[] parts = splitGroupAndSubgroup(norm);
            cv.put("category_path", norm);
            cv.put("all_categories", norm.isEmpty() ? "" : ("\n" + norm + "\n"));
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
                int minPin = 1;
                try (Cursor c = db.rawQuery("SELECT MIN(pinned_order) FROM library_books WHERE is_pinned=1", null)) {
                    if (c.moveToFirst() && !c.isNull(0)) {
                        minPin = c.getInt(0);
                    }
                }
                cv.put("pinned_order", minPin - 1);
            } else {
                cv.put("pinned_order", 0);
            }
        }
        if (metaSource != null) {
            String ms = metaSource.trim().toLowerCase(Locale.ROOT);
            if (!"ai".equals(ms) && !"human".equals(ms)) ms = "";
            cv.put("meta_source", ms);
            cv.put("meta_updated_at", ms.isEmpty() ? 0L : System.currentTimeMillis());
        }
        if (metaAiNote != null) {
            cv.put("meta_ai_note", metaAiNote.trim());
        }

        int updated = cv.size() > 0 ? db.update("library_books", cv, "id=?", new String[] { String.valueOf(id) }) : 0;
        if (updated > 0) {
            LibraryStudyStore.rebuildSearchBlobForBook(db, id);
        }
        JSObject out = new JSObject();
        out.put("ok", updated > 0);
        return out;
    }

    /**
     * Marca livros já organizados (IA ou IA + Humano) como pendentes novamente
     * sem apagar os metadados já preenchidos nem alterar a classificação Pessoal (category_path).
     */
    public JSObject resetBooksMetaToPending(String categoryPath, boolean includeSubgroups, boolean includeHuman) {
        SQLiteDatabase db = getWritableDatabase();
        StringBuilder where = new StringBuilder("is_hidden = 0");
        List<String> args = new ArrayList<>();

        if (includeHuman) {
            where.append(" AND meta_source IN ('ai', 'human')");
        } else {
            where.append(" AND meta_source = 'ai'");
        }

        String normCat = normalizeCategoryPath(categoryPath);
        if (!normCat.isEmpty()) {
            if (includeSubgroups) {
                where.append(" AND (category_path = ? OR category_path LIKE ? OR all_categories LIKE ? OR all_categories LIKE ?)");
                args.add(normCat);
                args.add(normCat + "/%");
                args.add("%\n" + normCat + "\n%");
                args.add("%\n" + normCat + "/%");
            } else {
                where.append(" AND (category_path = ? OR all_categories LIKE ?)");
                args.add(normCat);
                args.add("%\n" + normCat + "\n%");
            }
        }

        ContentValues cv = new ContentValues();
        cv.put("meta_source", "");
        cv.put("meta_updated_at", 0L);
        cv.put("meta_ai_note", "");

        int count = db.update("library_books", cv, where.toString(), args.toArray(new String[0]));
        JSObject out = new JSObject();
        out.put("ok", true);
        out.put("count", count);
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
        List<Long> single = new ArrayList<>();
        single.add(id);
        JSObject batch = removeBooksFromCatalog(single);
        JSObject out = new JSObject();
        out.put("ok", batch.optInt("removedCount", 0) > 0);
        out.put("removedCount", batch.optInt("removedCount", 0));
        return out;
    }

    public JSObject removeBooksFromCatalog(List<Long> ids) {
        SQLiteDatabase db = getWritableDatabase();
        long now = System.currentTimeMillis();
        int del = 0;
        db.beginTransaction();
        try {
            if (ids != null) {
                for (Long idObj : ids) {
                    if (idObj == null || idObj <= 0) continue;
                    long id = idObj;
                    String bookPath = "";
                    try (Cursor c = db.rawQuery("SELECT path FROM library_books WHERE id=? LIMIT 1", new String[] { String.valueOf(id) })) {
                        if (c.moveToFirst()) {
                            bookPath = c.isNull(0) ? "" : c.getString(0);
                        }
                    }
                    if (!bookPath.trim().isEmpty()) {
                        ContentValues ex = new ContentValues();
                        ex.put("lower_path", canonicalKey(bookPath));
                        ex.put("path", bookPath);
                        ex.put("excluded_at", now);
                        db.insertWithOnConflict("library_excluded_paths", null, ex, SQLiteDatabase.CONFLICT_REPLACE);
                    }
                    LibraryStudyStore.deleteBookStudyData(db, id);
                    del += db.delete("library_books", "id=?", new String[] { String.valueOf(id) });
                }
            }
            db.setTransactionSuccessful();
        } finally {
            db.endTransaction();
        }
        JSObject out = new JSObject();
        out.put("ok", del > 0);
        out.put("removedCount", del);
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

            List<Long> bookIds = new ArrayList<>();
            List<List<String>> updatedBookCats = new ArrayList<>();
            try (Cursor c = db.rawQuery(
                "SELECT id, category_path, all_categories FROM library_books WHERE category_path=? OR category_path LIKE ? OR all_categories LIKE ? OR all_categories LIKE ?",
                new String[] { oldPath, oldPath + "/%", "%\n" + oldPath + "\n%", "%\n" + oldPath + "/%" }
            )) {
                while (c.moveToNext()) {
                    long bid = c.getLong(0);
                    List<String> curCats = decodeAllCategories(c.isNull(2) ? "" : c.getString(2), c.getString(1));
                    List<String> nextCats = new ArrayList<>();
                    for (String cc : curCats) {
                        if (cc.equals(oldPath)) nextCats.add(newPath);
                        else if (cc.startsWith(oldPath + "/")) nextCats.add(newPath + cc.substring(oldPath.length()));
                        else nextCats.add(cc);
                    }
                    bookIds.add(bid);
                    updatedBookCats.add(nextCats);
                }
            }

            for (int i = 0; i < bookIds.size(); i++) {
                List<String> nextCats = updatedBookCats.get(i);
                String primary = nextCats.isEmpty() ? "" : nextCats.get(0);
                String[] parts = splitGroupAndSubgroup(primary);
                ContentValues cv = new ContentValues();
                cv.put("category_path", primary);
                cv.put("all_categories", encodeAllCategories(nextCats));
                cv.put("group_name", parts[0]);
                cv.put("subgroup_name", parts[1]);
                db.update("library_books", cv, "id=?", new String[] { String.valueOf(bookIds.get(i)) });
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
            cv.put("all_categories", "");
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

    // =========================================================================
    // CATEGORIA PESSOAL VIA EXPLORADOR + SINCRONIZAÇÃO AUTOMÁTICA DE ARQUIVOS
    // =========================================================================

    public JSObject getPersonalCategoriesAndMatches(List<String> paths) {
        SQLiteDatabase db = getReadableDatabase();
        Set<String> allGroups = new LinkedHashSet<>();

        try (Cursor c = db.rawQuery("SELECT path FROM library_groups ORDER BY sort_order ASC, path COLLATE NOCASE ASC", null)) {
            while (c.moveToNext()) {
                String gp = normalizeCategoryPath(c.getString(0));
                if (!gp.isEmpty()) registerHierarchyPrefixes(gp, allGroups);
            }
        } catch (Exception ignored) {
        }

        try (Cursor c = db.rawQuery("SELECT DISTINCT category_path FROM library_books WHERE is_hidden = 0 AND category_path != ''", null)) {
            while (c.moveToNext()) {
                String gp = normalizeCategoryPath(c.getString(0));
                if (!gp.isEmpty()) registerHierarchyPrefixes(gp, allGroups);
            }
        } catch (Exception ignored) {
        }

        try (Cursor c = db.rawQuery("SELECT DISTINCT category_path FROM library_pending_categories WHERE category_path != ''", null)) {
            while (c.moveToNext()) {
                String gp = normalizeCategoryPath(c.getString(0));
                if (!gp.isEmpty()) registerHierarchyPrefixes(gp, allGroups);
            }
        } catch (Exception ignored) {
        }

        List<String> sortedGroups = new ArrayList<>(allGroups);
        Collections.sort(sortedGroups, PtTextOrder.COMPARATOR);
        JSArray groupsArr = new JSArray();
        for (String gp : sortedGroups) groupsArr.put(gp);

        JSObject byPath = new JSObject();
        if (paths != null) {
            for (String rawP : paths) {
                if (rawP == null || rawP.trim().isEmpty()) continue;
                String p = rawP.trim();
                String key = canonicalKey(p);
                String foundCat = "";
                try (Cursor c = db.rawQuery("SELECT category_path FROM library_pending_categories WHERE lower_path=? LIMIT 1", new String[] { key })) {
                    if (c.moveToFirst()) foundCat = normalizeCategoryPath(c.getString(0));
                } catch (Exception ignored) {
                }
                if (foundCat.isEmpty()) {
                    try (Cursor c = db.rawQuery("SELECT category_path FROM library_books WHERE lower_path=? LIMIT 1", new String[] { key })) {
                        if (c.moveToFirst()) foundCat = normalizeCategoryPath(c.getString(0));
                    } catch (Exception ignored) {
                    }
                }
                if (!foundCat.isEmpty()) {
                    byPath.put(p, foundCat);
                }
            }
        }

        JSObject out = new JSObject();
        out.put("ok", true);
        out.put("groups", groupsArr);
        out.put("categoriesByPath", byPath);
        return out;
    }

    public JSObject assignPersonalCategoryForPaths(List<String> paths, String rawCategory) {
        String normCat = normalizeCategoryPath(rawCategory);
        SQLiteDatabase db = getWritableDatabase();
        long now = System.currentTimeMillis();
        int updatedCount = 0;

        db.beginTransaction();
        try {
            if (!normCat.isEmpty()) {
                Set<String> prefixes = new LinkedHashSet<>();
                registerHierarchyPrefixes(normCat, prefixes);
                for (String pref : prefixes) {
                    ContentValues gcv = new ContentValues();
                    gcv.put("path", pref);
                    gcv.put("sort_order", 0);
                    gcv.put("created_at", now);
                    db.insertWithOnConflict("library_groups", null, gcv, SQLiteDatabase.CONFLICT_IGNORE);
                }
            }

            String[] catParts = splitGroupAndSubgroup(normCat);
            if (paths != null) {
                for (String rawP : paths) {
                    if (rawP == null || rawP.trim().isEmpty()) continue;
                    File f = new File(rawP.trim());
                    String abs = f.getAbsolutePath();
                    String key = canonicalKey(abs);
                    String fnLow = f.getName() != null ? f.getName().toLowerCase(Locale.ROOT) : "";
                    long sz = f.isFile() ? f.length() : 0L;

                    if (normCat.isEmpty()) {
                        db.delete("library_pending_categories", "lower_path=?", new String[] { key });
                    } else {
                        ContentValues pcv = new ContentValues();
                        pcv.put("lower_path", key);
                        pcv.put("path", abs);
                        pcv.put("file_name_lower", fnLow);
                        pcv.put("file_size", sz);
                        pcv.put("category_path", normCat);
                        pcv.put("updated_at", now);
                        db.insertWithOnConflict("library_pending_categories", null, pcv, SQLiteDatabase.CONFLICT_REPLACE);
                    }

                    ContentValues bcv = new ContentValues();
                    bcv.put("category_path", normCat);
                    bcv.put("all_categories", normCat.isEmpty() ? "" : ("\n" + normCat + "\n"));
                    bcv.put("group_name", catParts[0]);
                    bcv.put("subgroup_name", catParts[1]);
                    db.update("library_books", bcv, "lower_path=?", new String[] { key });
                    updatedCount++;
                }
            }

            db.setTransactionSuccessful();
        } finally {
            db.endTransaction();
        }

        JSObject out = new JSObject();
        out.put("ok", true);
        out.put("categoryPath", normCat);
        out.put("updatedCount", updatedCount);
        return out;
    }

    public JSObject transferPathMetadata(List<String> fromPaths, List<String> toPaths, boolean isCopy) {
        if (fromPaths == null || toPaths == null || fromPaths.size() != toPaths.size()) {
            JSObject out = new JSObject();
            out.put("ok", false);
            return out;
        }

        SQLiteDatabase db = getWritableDatabase();
        long now = System.currentTimeMillis();
        int migrated = 0;

        db.beginTransaction();
        try {
            for (int i = 0; i < fromPaths.size(); i++) {
                String fp = fromPaths.get(i);
                String tp = toPaths.get(i);
                if (fp == null || tp == null || fp.trim().isEmpty() || tp.trim().isEmpty()) continue;

                File fromF = new File(fp.trim());
                File toF = new File(tp.trim());
                String fromAbs = fromF.getAbsolutePath();
                String toAbs = toF.getAbsolutePath();
                String fromKey = canonicalKey(fromAbs);
                String toKey = canonicalKey(toAbs);

                // 1. Transferência direta ou de subárvore em library_pending_categories
                List<String[]> pendingMatches = new ArrayList<>();
                try (Cursor c = db.rawQuery(
                    "SELECT lower_path, path, category_path, file_size FROM library_pending_categories WHERE lower_path=? OR lower_path LIKE ?",
                    new String[] { fromKey, fromKey + "/%" }
                )) {
                    while (c.moveToNext()) {
                        pendingMatches.add(new String[] { c.getString(0), c.getString(1), c.getString(2), String.valueOf(c.getLong(3)) });
                    }
                }
                for (String[] row : pendingMatches) {
                    String oldKey = row[0];
                    String oldPath = row[1];
                    String cat = row[2];
                    long sz = parseLongSafe(row[3], 0L);

                    String newPath;
                    String newKey;
                    if (oldKey.equals(fromKey)) {
                        newPath = toAbs;
                        newKey = toKey;
                    } else {
                        String suffix = oldKey.substring(fromKey.length());
                        newPath = toAbs + (oldPath.length() > fromAbs.length() ? oldPath.substring(fromAbs.length()) : suffix);
                        newKey = toKey + suffix;
                    }

                    File nf = new File(newPath);
                    ContentValues pcv = new ContentValues();
                    pcv.put("lower_path", newKey);
                    pcv.put("path", nf.getAbsolutePath());
                    pcv.put("file_name_lower", nf.getName().toLowerCase(Locale.ROOT));
                    pcv.put("file_size", nf.isFile() ? nf.length() : sz);
                    pcv.put("category_path", cat);
                    pcv.put("updated_at", now);
                    db.insertWithOnConflict("library_pending_categories", null, pcv, SQLiteDatabase.CONFLICT_REPLACE);
                    if (!isCopy && !newKey.equals(oldKey)) {
                        db.delete("library_pending_categories", "lower_path=?", new String[] { oldKey });
                    }
                    migrated++;
                }

                // 2. Se for movimentação/renomeação, atualiza caminhos existentes em library_books preservando categoria e progresso
                if (!isCopy) {
                    List<String[]> bookMatches = new ArrayList<>();
                    try (Cursor c = db.rawQuery(
                        "SELECT id, lower_path, path FROM library_books WHERE lower_path=? OR lower_path LIKE ?",
                        new String[] { fromKey, fromKey + "/%" }
                    )) {
                        while (c.moveToNext()) {
                            bookMatches.add(new String[] { String.valueOf(c.getLong(0)), c.getString(1), c.getString(2) });
                        }
                    }
                    for (String[] brow : bookMatches) {
                        String bid = brow[0];
                        String oldKey = brow[1];
                        String oldPath = brow[2];
                        String newPath = oldKey.equals(fromKey)
                            ? toAbs
                            : (toAbs + (oldPath.length() > fromAbs.length() ? oldPath.substring(fromAbs.length()) : oldKey.substring(fromKey.length())));
                        String newKey = canonicalKey(newPath);
                        File nf = new File(newPath);
                        ContentValues bcv = new ContentValues();
                        bcv.put("path", nf.getAbsolutePath());
                        bcv.put("lower_path", newKey);
                        bcv.put("file_name", nf.getName());
                        db.update("library_books", bcv, "id=?", new String[] { bid });
                        migrated++;
                    }
                }
            }
            db.setTransactionSuccessful();
        } finally {
            db.endTransaction();
        }

        JSObject out = new JSObject();
        out.put("ok", true);
        out.put("migrated", migrated);
        return out;
    }

    // =========================================================================
    // PASTA PADRÃO, PERTENCIMENTO ESTRITO ÀS PASTAS E EXCLUSÕES PRESERVADAS
    // =========================================================================

    public static File getDefaultLibraryDir() {
        File dir = AppWorkspaceStorage.getSubfolder("modulesLibrary");
        if (!dir.exists()) {
            try { dir.mkdirs(); } catch (Exception ignored) {}
        }
        return dir;
    }

    private static String normalizeDirKey(String rawPath) {
        if (rawPath == null) return "";
        String p = rawPath.replace('\\', '/').trim();
        if (p.startsWith("/sdcard/")) {
            p = "/storage/emulated/0/" + p.substring("/sdcard/".length());
        } else if (p.equals("/sdcard")) {
            p = "/storage/emulated/0";
        }
        while (p.length() > 1 && p.endsWith("/")) {
            p = p.substring(0, p.length() - 1);
        }
        return p.toLowerCase(Locale.ROOT);
    }

    public static boolean isDefaultLibraryFolderPath(String rawPath) {
        String key = normalizeDirKey(rawPath);
        if (key.isEmpty()) return false;
        return key.equals(normalizeDirKey(getDefaultLibraryDir().getAbsolutePath()));
    }

    public void ensureDefaultLibraryFolder() {
        File defDir = getDefaultLibraryDir();
        String defPath = defDir.getAbsolutePath();
        String defKey = normalizeDirKey(defPath);
        SQLiteDatabase db = getWritableDatabase();

        boolean found = false;
        try (Cursor c = db.rawQuery("SELECT path FROM library_folders", null)) {
            while (c.moveToNext()) {
                if (defKey.equals(normalizeDirKey(c.getString(0)))) {
                    found = true;
                    break;
                }
            }
        } catch (Exception ignored) {
        }

        if (!found) {
            ContentValues fcv = new ContentValues();
            fcv.put("path", defPath);
            fcv.put("recursive", 1);
            fcv.put("added_at", System.currentTimeMillis());
            fcv.put("default_category", "");
            fcv.put("derive_subgroups", 1);
            db.insertWithOnConflict("library_folders", null, fcv, SQLiteDatabase.CONFLICT_IGNORE);
        }
    }

    private static boolean isFileInFolderRule(String filePath, String folderPath, boolean recursive) {
        String fKey = normalizeDirKey(filePath);
        String dKey = normalizeDirKey(folderPath);
        if (fKey.isEmpty() || dKey.isEmpty()) return false;
        String prefix = dKey + "/";
        if (!fKey.startsWith(prefix)) return false;
        if (recursive) return true;
        String rel = fKey.substring(prefix.length());
        return !rel.contains("/");
    }

    private static boolean isPathCoveredByFolders(String filePath, List<Object[]> folders) {
        if (folders == null || folders.isEmpty()) return false;
        for (Object[] fRow : folders) {
            String fPath = (String) fRow[0];
            boolean rec = (Boolean) fRow[1];
            if (isFileInFolderRule(filePath, fPath, rec)) return true;
        }
        return false;
    }

    private List<Object[]> loadRegisteredFolderRules(SQLiteDatabase db) {
        List<Object[]> folders = new ArrayList<>();
        try (Cursor c = db.rawQuery(
            "SELECT path, recursive, IFNULL(default_category, ''), IFNULL(derive_subgroups, 1) FROM library_folders",
            null
        )) {
            while (c.moveToNext()) {
                folders.add(new Object[] { c.getString(0), c.getInt(1) == 1, c.getString(2), c.getInt(3) == 1 });
            }
        } catch (Exception ignored) {
        }
        return folders;
    }

    private Set<String> loadExcludedKeys(SQLiteDatabase db) {
        Set<String> set = new HashSet<>();
        try (Cursor c = db.rawQuery("SELECT lower_path FROM library_excluded_paths", null)) {
            while (c.moveToNext()) {
                String k = c.getString(0);
                if (k != null && !k.isEmpty()) set.add(k);
            }
        } catch (Exception ignored) {
        }
        return set;
    }

    public boolean isFileCoveredByRegisteredFolders(File file) {
        if (file == null) return false;
        ensureDefaultLibraryFolder();
        SQLiteDatabase db = getReadableDatabase();
        List<Object[]> folders = loadRegisteredFolderRules(db);
        return isPathCoveredByFolders(file.getAbsolutePath(), folders);
    }

    public void unexcludePath(File file) {
        if (file == null) return;
        SQLiteDatabase db = getWritableDatabase();
        db.delete("library_excluded_paths", "lower_path=?", new String[] { canonicalKey(file.getAbsolutePath()) });
    }

    public JSObject removeFolderAndSync(String folderPath) {
        String raw = folderPath == null ? "" : folderPath.trim();
        if (raw.isEmpty()) {
            throw new IllegalArgumentException("Caminho da pasta não informado.");
        }
        if (isDefaultLibraryFolderPath(raw)) {
            throw new IllegalArgumentException("A pasta padrão da Biblioteca (EstudoBiblico/Modulos/Biblioteca) não pode ser removida.");
        }

        SQLiteDatabase db = getWritableDatabase();
        String targetKey = normalizeDirKey(raw);
        int deletedFolderRows = 0;

        db.beginTransaction();
        try {
            List<String> toDeletePaths = new ArrayList<>();
            try (Cursor c = db.rawQuery("SELECT path FROM library_folders", null)) {
                while (c.moveToNext()) {
                    String p = c.getString(0);
                    if (targetKey.equals(normalizeDirKey(p))) {
                        toDeletePaths.add(p);
                    }
                }
            }
            for (String p : toDeletePaths) {
                deletedFolderRows += db.delete("library_folders", "path=?", new String[] { p });
            }
            db.setTransactionSuccessful();
        } finally {
            db.endTransaction();
        }

        ensureDefaultLibraryFolder();
        List<Object[]> remainingFolders = loadRegisteredFolderRules(db);
        List<Long> orphanIds = new ArrayList<>();
        try (Cursor c = db.rawQuery("SELECT id, path FROM library_books", null)) {
            while (c.moveToNext()) {
                long id = c.getLong(0);
                String p = c.getString(1);
                if (p == null || p.trim().isEmpty() || !isPathCoveredByFolders(p, remainingFolders)) {
                    orphanIds.add(id);
                }
            }
        } catch (Exception ignored) {
        }

        int removedBooks = 0;
        if (!orphanIds.isEmpty()) {
            db.beginTransaction();
            try {
                for (Long oid : orphanIds) {
                    LibraryStudyStore.deleteBookStudyData(db, oid);
                    removedBooks += db.delete("library_books", "id=?", new String[] { String.valueOf(oid) });
                }
                db.setTransactionSuccessful();
            } finally {
                db.endTransaction();
            }
        }

        JSObject out = new JSObject();
        out.put("ok", deletedFolderRows > 0);
        out.put("removedBooks", removedBooks);
        out.put("defaultFolderPath", getDefaultLibraryDir().getAbsolutePath());
        return out;
    }

    public JSObject restoreExcludedPaths() {
        SQLiteDatabase db = getWritableDatabase();
        int cleared = db.delete("library_excluded_paths", null, null);
        JSObject syncRes = syncAllRegisteredFoldersAndBooks();
        syncRes.put("restoredExclusions", cleared);
        return syncRes;
    }

    public JSObject syncAllRegisteredFoldersAndBooks() {
        int addedTotal = 0;
        int removedCount = 0;
        int updatedCount = 0;

        ensureDefaultLibraryFolder();
        SQLiteDatabase db = getWritableDatabase();
        List<Object[]> folders = loadRegisteredFolderRules(db);

        for (Object[] fRow : folders) {
            String fPath = (String) fRow[0];
            boolean rec = (Boolean) fRow[1];
            String defCat = (String) fRow[2];
            boolean derive = (Boolean) fRow[3];
            File root = resolveReadableFile(fPath);
            if (root != null && root.exists() && root.isDirectory()) {
                try {
                    JSObject scanRes = scanFolder(root.getAbsolutePath(), rec, defCat, derive);
                    addedTotal += scanRes.optInt("addedBooks", 0);
                    updatedCount += scanRes.optInt("categoryUpdated", 0);
                } catch (Exception ignored) {
                }
            }
        }

        Set<String> excludedKeys = loadExcludedKeys(db);

        // Verifica arquivos fora das pastas registradas, excluídos, removidos do disco ou alterados
        List<Long> removeIds = new ArrayList<>();
        List<Object[]> sizeUpdates = new ArrayList<>();
        List<Object[]> catUpdates = new ArrayList<>();

        try (Cursor c = db.rawQuery("SELECT id, path, IFNULL(file_size, 0), IFNULL(category_path, ''), IFNULL(corrected_from_lower_path, ''), IFNULL(all_categories, '') FROM library_books", null)) {
            while (c.moveToNext()) {
                long id = c.getLong(0);
                String p = c.getString(1);
                long dbSize = c.getLong(2);
                String dbCat = c.isNull(3) ? "" : c.getString(3);
                String correctedFrom = c.isNull(4) ? "" : c.getString(4);
                String dbAllCats = c.isNull(5) ? "" : c.getString(5);
                if (p == null || p.trim().isEmpty()) {
                    removeIds.add(id);
                    continue;
                }

                // Regra estrita: qualquer livro na Biblioteca precisa estar dentro das pastas registradas.
                // Exceção: PDF corrigido pela IA vive na pasta de destino escolhida
                // (fora das pastas registradas) e não pode ser purgado do catálogo,
                // senão o original reaparece e a corrigida some da estante.
                boolean isCorrectedVersion = correctedFrom != null && !correctedFrom.trim().isEmpty();
                if (!isCorrectedVersion &&
                    (!isPathCoveredByFolders(p, folders) || excludedKeys.contains(canonicalKey(p)))) {
                    removeIds.add(id);
                    continue;
                }

                File f = resolveReadableFile(p);
                File parent = f != null ? f.getParentFile() : null;
                boolean parentAccessible = parent != null && parent.exists() && parent.isDirectory();

                if (parentAccessible && !f.exists()) {
                    removeIds.add(id);
                } else if (f != null && f.exists() && f.isFile()) {
                    long diskSize = f.length();
                    if (diskSize > 0 && diskSize != dbSize) {
                        sizeUpdates.add(new Object[] { id, diskSize });
                    }
                    MensageiroDaPazClassifier.Result mensageiro =
                        MensageiroDaPazClassifier.classify(p);
                    if (mensageiro != null
                        && MensageiroDaPazClassifier.isReplaceableCategory(dbCat)
                        && !mensageiro.categoryPath.equals(dbCat.trim())) {
                        // Retroativo idempotente: exemplar já na Biblioteca
                        // entra em Mensageiro da Paz/ANO/MM - Mês sem apagar
                        // arquivo e sem tocar classificação manual alheia.
                        catUpdates.add(new Object[] { id, mensageiro.categoryPath,
                            mergeMensageiroIntoAllCategories(dbAllCats, dbCat, mensageiro.categoryPath) });
                    } else if (dbCat.trim().isEmpty()) {
                        String pendingCat = lookupPendingCategoryForFile(db, f, canonicalKey(f.getAbsolutePath()));
                        if (!pendingCat.isEmpty()) {
                            catUpdates.add(new Object[] { id, pendingCat });
                        }
                    }
                }
            }
        } catch (Exception ignored) {
        }

        // Limpa exclusões antigas cujos arquivos já foram apagados do tablet
        List<String> staleExcluded = new ArrayList<>();
        try (Cursor c = db.rawQuery("SELECT lower_path, path FROM library_excluded_paths", null)) {
            while (c.moveToNext()) {
                String lk = c.getString(0);
                String ep = c.getString(1);
                File ef = resolveReadableFile(ep);
                File eParent = ef != null ? ef.getParentFile() : null;
                if (eParent != null && eParent.exists() && eParent.isDirectory() && !ef.exists()) {
                    staleExcluded.add(lk);
                }
            }
        } catch (Exception ignored) {
        }

        if (!removeIds.isEmpty() || !sizeUpdates.isEmpty() || !catUpdates.isEmpty() || !staleExcluded.isEmpty()) {
            long now = System.currentTimeMillis();
            db.beginTransaction();
            try {
                for (Long mid : removeIds) {
                    LibraryStudyStore.deleteBookStudyData(db, mid);
                    db.delete("library_books", "id=?", new String[] { String.valueOf(mid) });
                    removedCount++;
                }
                for (Object[] su : sizeUpdates) {
                    ContentValues cv = new ContentValues();
                    cv.put("file_size", (Long) su[1]);
                    db.update("library_books", cv, "id=?", new String[] { String.valueOf(su[0]) });
                    updatedCount++;
                }
                Set<String> newGroups = new LinkedHashSet<>();
                for (Object[] cu : catUpdates) {
                    String cp = (String) cu[1];
                    String[] parts = splitGroupAndSubgroup(cp);
                    ContentValues cv = new ContentValues();
                    cv.put("category_path", cp);
                    cv.put("all_categories", cu.length > 2 && cu[2] != null
                        ? (String) cu[2] : ("\n" + cp + "\n"));
                    cv.put("group_name", parts[0]);
                    cv.put("subgroup_name", parts[1]);
                    db.update("library_books", cv, "id=?", new String[] { String.valueOf(cu[0]) });
                    registerHierarchyPrefixes(cp, newGroups);
                    updatedCount++;
                }
                for (String gp : newGroups) {
                    ContentValues gcv = new ContentValues();
                    gcv.put("path", gp);
                    gcv.put("sort_order", 0);
                    gcv.put("created_at", now);
                    db.insertWithOnConflict("library_groups", null, gcv, SQLiteDatabase.CONFLICT_IGNORE);
                }
                for (String lk : staleExcluded) {
                    db.delete("library_excluded_paths", "lower_path=?", new String[] { lk });
                }
                db.setTransactionSuccessful();
            } finally {
                db.endTransaction();
            }
        }

        JSObject out = new JSObject();
        out.put("ok", true);
        out.put("changed", (addedTotal + removedCount + updatedCount) > 0);
        out.put("addedBooks", addedTotal);
        out.put("removedBooks", removedCount);
        out.put("updatedBooks", updatedCount);
        return out;
    }
}

// FIM LibraryCatalogDb.java

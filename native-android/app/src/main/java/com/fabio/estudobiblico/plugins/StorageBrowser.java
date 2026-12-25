package com.fabio.estudobiblico.plugins;

import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import android.os.Environment;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;

import org.json.JSONObject;

import java.io.File;
import java.io.FileInputStream;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.Comparator;
import java.util.Iterator;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;

public final class StorageBrowser {

    private static final int MAX_RECURSIVE_DEPTH = 6;

    private StorageBrowser() {
    }

    /** Resultado da inspeção: módulo válido ou motivo específico da recusa. */
    public static final class Inspection {
        public final ContentValues values;
        public final String rejectionReason;

        private Inspection(ContentValues values, String rejectionReason) {
            this.values = values;
            this.rejectionReason = rejectionReason == null ? "" : rejectionReason;
        }

        static Inspection accepted(ContentValues values) {
            return new Inspection(values, "");
        }

        static Inspection rejected(String reason) {
            return new Inspection(null, reason);
        }
    }

    public static List<String> getExtensionsForFormat(String formatId) {
        if ("mysword_dct".equals(formatId)) {
            return Collections.singletonList(".dct.mybible");
        }
        if ("mysword_cmt".equals(formatId)) {
            return Collections.singletonList(".cmt.mybible");
        }
        if ("mysword_bok".equals(formatId)) {
            return Collections.singletonList(".bok.mybible");
        }
        if ("eb_app".equals(formatId)) {
            return Collections.singletonList(".ebapp");
        }
        if ("mysword_all".equals(formatId)) {
            return Arrays.asList(".bbl.mybible", ".dct.mybible", ".cmt.mybible");
        }
        if ("audio".equals(formatId)) {
            // Áudios locais do usuário (ex.: hinos da Harpa Cristã no
            // cartão, pedido do Fabio em 20/12/2026): só listar,
            // nunca copiar nem embutir no aplicativo.
            return Arrays.asList(".mp3", ".m4a", ".m4b", ".aac", ".ogg", ".oga", ".opus", ".wav", ".flac", ".wma", ".amr", ".3gp", ".mp4");
        }
        return Collections.singletonList(".bbl.mybible");
    }

    public static JSArray getStorageRoots(Context context) {
        JSArray roots = new JSArray();
        Set<String> seen = new LinkedHashSet<>();

        File internal = Environment.getExternalStorageDirectory();
        if (internal != null && internal.exists() && internal.isDirectory()) {
            String path = internal.getAbsolutePath();
            seen.add(path);
            JSObject item = new JSObject();
            item.put("name", "Armazenamento Interno");
            item.put("path", path);
            item.put("isRemovable", false);
            roots.put(item);
        }

        File[] appDirs = context.getExternalFilesDirs(null);
        if (appDirs != null) {
            for (File appDir : appDirs) {
                if (appDir == null) {
                    continue;
                }
                String full = appDir.getAbsolutePath();
                int marker = full.indexOf("/Android/data");
                if (marker <= 0) {
                    continue;
                }
                String rootPath = full.substring(0, marker);
                if (seen.contains(rootPath)) {
                    continue;
                }
                File rootFile = new File(rootPath);
                if (!rootFile.exists() || !rootFile.isDirectory()) {
                    continue;
                }
                seen.add(rootPath);
                boolean removable = true;
                try {
                    removable = Environment.isExternalStorageRemovable(rootFile);
                } catch (Exception ignored) {
                }
                JSObject item = new JSObject();
                item.put("name", removable ? "Cartão SD (" + rootFile.getName() + ")" : rootFile.getName());
                item.put("path", rootPath);
                item.put("isRemovable", removable);
                roots.put(item);
            }
        }
        return roots;
    }

    public static JSObject listDirectory(String dirPath, List<String> allowedExtensions) {
        File dir = new File(dirPath);
        if (!dir.exists() || !dir.isDirectory()) {
            throw new IllegalArgumentException("Pasta inválida ou inacessível: " + dirPath);
        }

        File[] children = dir.listFiles();
        List<File> dirs = new ArrayList<>();
        List<File> files = new ArrayList<>();

        if (children != null) {
            for (File child : children) {
                String name = child.getName();
                if (name.startsWith(".")) {
                    continue;
                }
                if (child.isDirectory()) {
                    dirs.add(child);
                } else if (child.isFile() && matchesExtensions(name, allowedExtensions)) {
                    files.add(child);
                }
            }
        }

        Comparator<File> byName = (a, b) -> PtTextOrder.compare(a.getName(), b.getName());
        Collections.sort(dirs, byName);
        Collections.sort(files, byName);

        JSArray dirArray = new JSArray();
        for (File d : dirs) {
            JSObject obj = new JSObject();
            obj.put("name", d.getName());
            obj.put("path", d.getAbsolutePath());
            dirArray.put(obj);
        }

        JSArray fileArray = new JSArray();
        for (File f : files) {
            JSObject obj = new JSObject();
            obj.put("name", f.getName());
            obj.put("path", f.getAbsolutePath());
            obj.put("sizeBytes", f.length());
            obj.put("lastModified", f.lastModified());
            fileArray.put(obj);
        }

        File parent = dir.getParentFile();
        JSObject result = new JSObject();
        result.put("currentPath", dir.getAbsolutePath());
        result.put("parentPath", parent != null ? parent.getAbsolutePath() : "");
        result.put("canRead", dir.canRead());
        result.put("directories", dirArray);
        result.put("files", fileArray);
        return result;
    }

    public static List<File> collectTargetFiles(
            File target,
            String mode,
            boolean recursive,
            List<String> allowedExtensions
    ) {
        List<File> collected = new ArrayList<>();
        if (!target.exists()) {
            return collected;
        }

        if ("file".equals(mode)) {
            if (target.isFile() && matchesExtensions(target.getName(), allowedExtensions)) {
                collected.add(target);
            }
            return collected;
        }

        if (target.isDirectory()) {
            collectFromFolder(target, recursive, 0, allowedExtensions, collected);
        }
        return collected;
    }

    private static void collectFromFolder(
            File folder,
            boolean recursive,
            int depth,
            List<String> allowedExtensions,
            List<File> out
    ) {
        if (depth > MAX_RECURSIVE_DEPTH) {
            return;
        }
        File[] children = folder.listFiles();
        if (children == null) {
            return;
        }
        Arrays.sort(children, (a, b) -> PtTextOrder.compare(a.getName(), b.getName()));
        for (File child : children) {
            if (child.getName().startsWith(".")) {
                continue;
            }
            if (child.isFile() && matchesExtensions(child.getName(), allowedExtensions)) {
                out.add(child);
            } else if (recursive && child.isDirectory()) {
                collectFromFolder(child, true, depth + 1, allowedExtensions, out);
            }
        }
    }

    public static ContentValues inspectMySwordBible(
            File file,
            String resourceKind,
            String formatId,
            SqlReadOnlyPool sqlPool
    ) {
        return inspectMySwordModule(file, resourceKind, formatId, sqlPool);
    }

    public static ContentValues inspectMySwordModule(
            File file,
            String resourceKind,
            String formatId,
            SqlReadOnlyPool sqlPool
    ) {
        return inspectMySwordModuleDetailed(file, resourceKind, formatId, sqlPool).values;
    }

    public static Inspection inspectMySwordModuleDetailed(
            File file,
            String resourceKind,
            String formatId,
            SqlReadOnlyPool sqlPool
    ) {
        String lowerName = file.getName().toLowerCase(Locale.ROOT);
        boolean isApp = lowerName.endsWith(".ebapp") || "eb_app".equals(formatId);
        boolean isDict = !isApp && (lowerName.endsWith(".dct.mybible") || "mysword_dct".equals(formatId));
        boolean isComment = !isApp && !isDict && (lowerName.endsWith(".cmt.mybible") || "mysword_cmt".equals(formatId));
        boolean isBook = !isApp && !isDict && !isComment
                && (lowerName.endsWith(".bok.mybible") || "mysword_bok".equals(formatId));

        String actualKind;
        String actualFormatId;
        String ext;
        String fallbackTag;

        if (isApp) {
            actualKind = "application";
            actualFormatId = "eb_app";
            ext = ".ebapp";
            fallbackTag = "APP";
        } else if (isDict) {
            actualKind = "dictionary";
            actualFormatId = "mysword_dct";
            ext = ".dct.mybible";
            fallbackTag = "DCT";
        } else if (isComment) {
            actualKind = "commentary";
            actualFormatId = "mysword_cmt";
            ext = ".cmt.mybible";
            fallbackTag = "CMT";
        } else if (isBook) {
            actualKind = "book";
            actualFormatId = "mysword_bok";
            ext = ".bok.mybible";
            fallbackTag = "BOK";
        } else {
            actualKind = "bible";
            actualFormatId = "mysword_bbl";
            ext = ".bbl.mybible";
            fallbackTag = "BIB";
        }

        String path = file.getAbsolutePath();

        if (isApp) {
            Inspection appInspection = inspectEbAppDirect(file, path, sqlPool);
            if (appInspection.values == null) {
                return appInspection;
            }
            // A abertura direta já provou tabelas/dados. Details continua
            // opcional abaixo; se a leitura dele falhar, o registro usa o
            // nome do arquivo em vez de recusar um módulo íntegro.
        } else {
            try {
                String checkSql = isBook
                        ? "SELECT name FROM sqlite_master WHERE type='table' "
                        + "AND lower(name) IN ('journal', 'data') LIMIT 1"
                        : (isDict || isComment)
                        ? "SELECT name FROM sqlite_master WHERE type='table' "
                        + "AND lower(name) NOT IN ('details', 'info', 'android_metadata', 'bible') "
                        + "AND lower(name) NOT LIKE 'sqlite_%' LIMIT 1"
                        : "SELECT name FROM sqlite_master WHERE type='table' AND lower(name)='bible' LIMIT 1";
                JSArray tableCheck = sqlPool.query(path, checkSql, null);
                if (tableCheck.length() == 0) {
                    return Inspection.rejected("não foi encontrada a tabela esperada para este formato");
                }
            } catch (Exception e) {
                return Inspection.rejected("falha ao abrir/consultar o SQLite: " + describeException(e));
            }
        }

        String baseName = stripExtension(file.getName(), ext);
        String title = baseName;
        String abbr = buildFallbackAbbr(baseName, fallbackTag);
        String description = "";
        String language = "";
        int hasStrongs = 0;

        try {
            JSArray details = sqlPool.query(path, "SELECT * FROM Details LIMIT 1", null);
            if (details.length() > 0) {
                JSONObject row = details.getJSONObject(0);
                String t = pickField(row, "title", "description");
                String a = pickField(row, "abbreviation", "abbr");
                String info = pickField(row, "information", "comments", "description");
                String lang = pickField(row, "language");
                String strongs = pickField(row, "strongs", "strong");

                if (!t.isEmpty()) {
                    title = cleanSimpleText(t);
                }
                if (!a.isEmpty()) {
                    abbr = cleanSimpleText(a);
                }
                if (!info.isEmpty()) {
                    description = cleanSimpleText(info);
                }
                if (!lang.isEmpty()) {
                    language = lang.trim().toUpperCase(Locale.ROOT);
                }
                if ("1".equals(strongs) || "true".equalsIgnoreCase(strongs)) {
                    hasStrongs = 1;
                }
            }
        } catch (Exception ignored) {
        }

        ContentValues cv = new ContentValues();
        cv.put("path", path);
        cv.put("file_name", file.getName());
        cv.put("title", title);
        cv.put("abbr", abbr);
        cv.put("description", description);
        cv.put("language", language);
        cv.put("has_strongs", hasStrongs);
        cv.put("resource_kind", actualKind);
        cv.put("format_id", actualFormatId);
        cv.put("file_size", file.length());
        cv.put("last_modified", file.lastModified());
        return Inspection.accepted(cv);
    }

    /**
     * Abertura conferida de um módulo já no caminho final (D2): fecha
     * qualquer conexão antiga do pool para o caminho, reinspeciona e faz
     * a consulta mínima do tipo (uma linha da tabela de dados). Devolve
     * "" se abre, ou o motivo específico da falha em pt-BR.
     */
    public static String verifyModuleOpening(
            File file,
            String resourceKind,
            String formatId,
            SqlReadOnlyPool sqlPool
    ) {
        if (file == null || !file.isFile()) {
            return "arquivo não encontrado no caminho final";
        }
        if (sqlPool == null) {
            return "verificador de abertura indisponível";
        }
        String path = file.getAbsolutePath();
        try {
            sqlPool.closePath(path);
        } catch (Exception ignored) {
        }
        Inspection inspection = inspectMySwordModuleDetailed(file, resourceKind, formatId, sqlPool);
        if (inspection.values == null) {
            return inspection.rejectionReason == null
                    || inspection.rejectionReason.trim().isEmpty()
                    ? "inspeção recusou o módulo no caminho final"
                    : inspection.rejectionReason.trim();
        }
        try {
            String table;
            if ("application".equals(resourceKind)) {
                table = "EbDados";
            } else if ("book".equals(resourceKind)) {
                table = firstTableName(path, sqlPool,
                        "SELECT name FROM sqlite_master WHERE type='table' "
                                + "AND lower(name) IN ('journal', 'data') LIMIT 1");
            } else if ("dictionary".equals(resourceKind) || "commentary".equals(resourceKind)) {
                table = firstTableName(path, sqlPool,
                        "SELECT name FROM sqlite_master WHERE type='table' "
                                + "AND lower(name) NOT IN ('details', 'info', 'android_metadata', 'bible') "
                                + "AND lower(name) NOT LIKE 'sqlite_%' LIMIT 1");
            } else {
                table = "bible";
            }
            if (table == null || table.trim().isEmpty()) {
                return "tabela de dados não encontrada ao abrir o módulo";
            }
            String quoted = "\"" + table.replace("\"", "\"\"") + "\"";
            JSArray rows = sqlPool.query(path,
                    "SELECT 1 AS ok FROM " + quoted + " LIMIT 1", null);
            if (rows.length() == 0) {
                return "tabela de dados " + table + " está vazia";
            }
            return "";
        } catch (Exception e) {
            return "falha ao abrir/consultar o módulo instalado: " + describeException(e);
        }
    }

    private static String firstTableName(String path, SqlReadOnlyPool sqlPool, String sql) {
        JSArray rows = sqlPool.query(path, sql, null);
        if (rows.length() == 0) return "";
        JSONObject row = rows.optJSONObject(0);
        return row == null ? "" : row.optString("name", "").trim();
    }

    /**
     * Inspeção .ebapp sem depender do pool nem de consulta agregada.
     *
     * Caso real (18/12/2026): mesmo depois de retirar o GROUP BY, os 12
     * arquivos válidos continuaram recusados sem motivo no tablet. A única
     * condição capaz de recusar era a consulta ao pool (exceção engolida ou
     * resultado vazio). Aqui cada condição é conferida separadamente, com
     * abertura SQLite direta e somente leitura, nomes de tabela lidos um a
     * um e motivo específico em pt-BR para qualquer recusa.
     */
    private static Inspection inspectEbAppDirect(File file, String path, SqlReadOnlyPool sqlPool) {
        if (file == null || !file.isFile()) {
            return Inspection.rejected("arquivo não encontrado na pasta de Aplicações");
        }
        long size = file.length();
        if (size <= 0) {
            return Inspection.rejected("arquivo vazio (0 bytes)");
        }
        if (!file.canRead()) {
            return Inspection.rejected("sem permissão de leitura do arquivo (" + size + " bytes)");
        }
        String header = readSqliteHeader(file);
        if (!"SQLite format 3".equals(header)) {
            return Inspection.rejected("cabeçalho não é SQLite (encontrado: "
                    + (header.isEmpty() ? "ilegível" : header) + "; " + size + " bytes)");
        }

        // Uma conexão antiga do pool pode apontar para a cópia anterior do
        // mesmo caminho (arquivo substituído pelo organizador). Fecha antes
        // de inspecionar e depois de registrar, para a leitura da função
        // também abrir o arquivo atual, não o inode antigo.
        if (sqlPool != null) {
            try {
                sqlPool.closePath(path);
            } catch (Exception ignored) {
            }
        }

        SQLiteDatabase db = null;
        try {
            db = SQLiteDatabase.openDatabase(
                    path,
                    null,
                    SQLiteDatabase.OPEN_READONLY | SQLiteDatabase.NO_LOCALIZED_COLLATORS
            );
            Set<String> tables = new LinkedHashSet<>();
            try (Cursor cursor = db.rawQuery(
                    "SELECT name FROM sqlite_master WHERE type='table'", null)) {
                while (cursor.moveToNext()) {
                    String name = cursor.getString(0);
                    if (name != null && !name.trim().isEmpty()) {
                        tables.add(name.trim().toLowerCase(Locale.ROOT));
                    }
                }
            }
            List<String> missing = new ArrayList<>();
            for (String required : Arrays.asList("details", "ebappmeta", "ebdados")) {
                if (!tables.contains(required)) missing.add(required);
            }
            if (!missing.isEmpty()) {
                return Inspection.rejected("faltam tabelas obrigatórias " + missing
                        + " (encontradas: " + tables + "; " + size + " bytes)");
            }

            long dataRows = 0;
            try (Cursor cursor = db.rawQuery("SELECT COUNT(*) FROM EbDados", null)) {
                if (cursor.moveToFirst()) dataRows = cursor.getLong(0);
            }
            if (dataRows <= 0) {
                return Inspection.rejected("tabelas presentes, mas EbDados está vazia (0 linhas; "
                        + size + " bytes)");
            }
            return Inspection.accepted(new ContentValues());
        } catch (Exception e) {
            return Inspection.rejected("falha ao abrir/consultar o SQLite no Android: "
                    + describeException(e) + " (" + size + " bytes)");
        } finally {
            if (db != null && db.isOpen()) {
                try {
                    db.close();
                } catch (Exception ignored) {
                }
            }
            if (sqlPool != null) {
                try {
                    sqlPool.closePath(path);
                } catch (Exception ignored) {
                }
            }
        }
    }

    /**
     * SHA-256 do conteúdo inteiro do arquivo (leitura em fluxo, somente
     * leitura), para detectar módulo duplicado com nome diferente sem
     * apagar arquivo algum. Devolve "" se o arquivo não puder ser lido
     * por completo — nesse caso nada é considerado duplicado.
     * Quem chama decide quando vale o custo: a inspeção de registro NÃO
     * calcula hash (a pasta de Aplicações é reinspecionada a cada
     * listagem); o registro só pede hash dos candidatos de mesmo
     * formato+tamanho e guarda o resultado.
     */
    public static String contentHashSha256(File file) {
        if (file == null || !file.isFile() || !file.canRead() || file.length() <= 0) {
            return "";
        }
        long expected = file.length();
        long readTotal = 0;
        try (InputStream in = new FileInputStream(file)) {
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            byte[] buffer = new byte[64 * 1024];
            int n;
            while ((n = in.read(buffer)) >= 0) {
                if (n == 0) continue;
                digest.update(buffer, 0, n);
                readTotal += n;
            }
            if (readTotal != expected) return "";
            StringBuilder hex = new StringBuilder(64);
            for (byte b : digest.digest()) {
                hex.append(Character.forDigit((b >> 4) & 0xF, 16));
                hex.append(Character.forDigit(b & 0xF, 16));
            }
            return hex.toString();
        } catch (Exception e) {
            return "";
        }
    }

    private static String readSqliteHeader(File file) {
        try (InputStream in = new FileInputStream(file)) {
            byte[] head = new byte[15];
            int read = 0;
            while (read < head.length) {
                int n = in.read(head, read, head.length - read);
                if (n < 0) break;
                read += n;
            }
            if (read < head.length) return "";
            return new String(head, StandardCharsets.US_ASCII);
        } catch (Exception e) {
            return "";
        }
    }

    private static String describeException(Exception e) {
        if (e == null) return "erro sem detalhe";
        String message = e.getMessage();
        String type = e.getClass().getSimpleName();
        if (message == null || message.trim().isEmpty()) return type;
        return type + ": " + message.trim();
    }

    private static boolean matchesExtensions(String fileName, List<String> allowedExtensions) {
        if (allowedExtensions == null || allowedExtensions.isEmpty()) {
            return true;
        }
        String lower = fileName.toLowerCase(Locale.ROOT);
        for (String ext : allowedExtensions) {
            if (lower.endsWith(ext.toLowerCase(Locale.ROOT))) {
                return true;
            }
        }
        return false;
    }

    private static String stripExtension(String name, String ext) {
        if (name.toLowerCase(Locale.ROOT).endsWith(ext)) {
            return name.substring(0, name.length() - ext.length());
        }
        return name;
    }

    private static String buildFallbackAbbr(String baseName, String fallback) {
        String clean = baseName.replaceAll("[^A-Za-z0-9]", "").toUpperCase(Locale.ROOT);
        if (clean.isEmpty()) {
            return fallback;
        }
        return clean.length() > 10 ? clean.substring(0, 10) : clean;
    }

    private static String pickField(JSONObject row, String... candidateKeys) {
        for (String wanted : candidateKeys) {
            Iterator<String> keys = row.keys();
            while (keys.hasNext()) {
                String actualKey = keys.next();
                if (actualKey.equalsIgnoreCase(wanted) && !row.isNull(actualKey)) {
                    String val = String.valueOf(row.opt(actualKey)).trim();
                    if (!val.isEmpty() && !"null".equalsIgnoreCase(val)) {
                        return val;
                    }
                }
            }
        }
        return "";
    }

    private static String cleanSimpleText(String raw) {
        return raw.replaceAll("<[^>]*>", " ").replaceAll("\\s+", " ").trim();
    }
}

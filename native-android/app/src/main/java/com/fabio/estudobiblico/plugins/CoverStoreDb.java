package com.fabio.estudobiblico.plugins;

import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.util.Base64;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;

/**
 * Banco de capas do aplicativo (ordem do Fabio, 21/12/2026): capas salvas no
 * armazenamento interno, compartilhadas entre Biblioteca e Explorador, para o
 * Explorador não recarregar/decodificar a capa toda vez que abre.
 *
 * Desenho:
 * - Índice SQLite interno (`cover_store.db`, via getDatabasePath) + arquivos
 *   JPEG em `filesDir/cover_store/`. Fora da pasta de cache do Android: a
 *   limpeza automática de cache e o "limpar cache" do sistema não apagam.
 * - Identidade da capa = livro (caminho canônico + tamanho + data) e, quando
 *   houver, capa personalizada salva (caminho + tamanho + data). Livro ou
 *   capa personalizada mudaram => identidade nova => gera de novo; nada é
 *   apagado por isso.
 * - Largura canônica única (480px; 640px só quando pedem maior): a capa
 *   gerada para a prateleira da Biblioteca serve ao Explorador e vice-versa,
 *   sem uma cópia por tamanho pedido.
 * - Sem poda/LRU: capa salva fica. Se gravar falhar (disco cheio etc.), quem
 *   chamou volta ao comportamento anterior (dataUrl/cache antigo).
 */
public final class CoverStoreDb {

    public static final int CANONICAL_WIDTH = 480;
    public static final int LARGE_WIDTH = 640;

    private static final Object LOCK = new Object();
    private static final long TOUCH_INTERVAL_MS = 24L * 60L * 60L * 1000L;

    private CoverStoreDb() {}

    public static final class Entry {
        public final File file;
        public final int width;
        public final boolean custom;

        Entry(File file, int width, boolean custom) {
            this.file = file;
            this.width = width;
            this.custom = custom;
        }
    }

    public static int canonicalWidth(int requestedWidth) {
        return requestedWidth > CANONICAL_WIDTH ? LARGE_WIDTH : CANONICAL_WIDTH;
    }

    // =========================================================================
    // CONSULTA
    // =========================================================================

    /**
     * Procura a capa salva.
     *
     * @param savedCoverFile capa personalizada da Biblioteca, ou null.
     * @param allowAnyCustom true no Explorador (ele não conhece a capa
     *        personalizada): prefere a capa personalizada mais recente cuja
     *        imagem salva ainda existe igual; senão, a capa do próprio livro.
     *        false na Biblioteca: com capa personalizada, só ela serve; sem,
     *        só a capa do próprio livro (não ressuscita personalizada limpa).
     */
    public static Entry find(Context ctx, File bookFile, File savedCoverFile,
                             int requestedWidth, boolean allowAnyCustom) {
        if (ctx == null || bookFile == null) return null;
        int bucket = canonicalWidth(requestedWidth);
        synchronized (LOCK) {
            SQLiteDatabase db = null;
            try {
                db = openDb(ctx);
                if (db == null) return null;
                int minWidth = Math.round(Math.min(requestedWidth, LARGE_WIDTH) * 0.9f);
                if (savedCoverFile != null) {
                    return queryEntry(ctx, db, bookFile, savedCoverFile, bucket, minWidth, false);
                }
                if (allowAnyCustom) {
                    Entry custom = queryEntry(ctx, db, bookFile, null, bucket, minWidth, true);
                    if (custom != null) return custom;
                }
                return queryEntry(ctx, db, bookFile, null, bucket, minWidth, false);
            } catch (Exception e) {
                return null;
            } finally {
                if (db != null) try { db.close(); } catch (Exception ignored) {}
            }
        }
    }

    private static Entry queryEntry(Context ctx, SQLiteDatabase db, File bookFile,
                                    File savedCoverFile, int bucket, int minWidth, boolean anyCustom) {
        String bookPath = canonicalPath(bookFile);
        StringBuilder sql = new StringBuilder(
            "SELECT file_name, width, saved_cover_path, saved_cover_size, saved_cover_mtime, last_used_at "
            + "FROM covers WHERE book_path = ? AND book_size = ? AND book_mtime = ? "
            + "AND (width_bucket >= ? OR width >= ?) AND file_name <> ''");
        java.util.List<String> args = new java.util.ArrayList<>();
        args.add(bookPath);
        args.add(String.valueOf(bookFile.length()));
        args.add(String.valueOf(bookFile.lastModified()));
        args.add(String.valueOf(bucket));
        args.add(String.valueOf(minWidth));
        if (anyCustom) {
            sql.append(" AND saved_cover_path <> ''");
        } else if (savedCoverFile != null) {
            sql.append(" AND saved_cover_path = ? AND saved_cover_size = ? AND saved_cover_mtime = ?");
            args.add(canonicalPath(savedCoverFile));
            args.add(String.valueOf(savedCoverFile.length()));
            args.add(String.valueOf(savedCoverFile.lastModified()));
        } else {
            sql.append(" AND saved_cover_path = ''");
        }
        sql.append(" ORDER BY width_bucket DESC, width DESC, last_used_at DESC LIMIT 8");

        Cursor cur = null;
        try {
            cur = db.rawQuery(sql.toString(), args.toArray(new String[0]));
            File dir = storeDir(ctx);
            if (dir == null) return null;
            while (cur.moveToNext()) {
                String fileName = cur.getString(0);
                int width = cur.getInt(1);
                String savedPath = cur.getString(2);
                long savedSize = cur.getLong(3);
                long savedMtime = cur.getLong(4);
                long lastUsed = cur.getLong(5);
                if (fileName == null || fileName.isEmpty()) continue;
                // Capa personalizada só vale se a imagem salva continua lá,
                // igual: limpar/trocar a capa na Biblioteca não ressuscita
                // a antiga no Explorador.
                if (savedPath != null && !savedPath.isEmpty()) {
                    File saved = new File(savedPath);
                    if (!saved.exists() || !saved.isFile()
                            || saved.length() != savedSize
                            || saved.lastModified() != savedMtime) {
                        continue;
                    }
                }
                File img = new File(dir, fileName);
                if (!img.exists() || !img.isFile() || img.length() <= 100) continue;
                touch(db, fileName, lastUsed);
                return new Entry(img, width, savedPath != null && !savedPath.isEmpty());
            }
            return null;
        } finally {
            if (cur != null) try { cur.close(); } catch (Exception ignored) {}
        }
    }

    private static void touch(SQLiteDatabase db, String fileName, long lastUsed) {
        long now = System.currentTimeMillis();
        if (now - lastUsed < TOUCH_INTERVAL_MS) return;
        try {
            ContentValues v = new ContentValues();
            v.put("last_used_at", now);
            db.update("covers", v, "file_name = ?", new String[]{fileName});
        } catch (Exception ignored) {}
    }

    // =========================================================================
    // GRAVAÇÃO
    // =========================================================================

    /** Grava a capa gerada (Bitmap) no banco. Devolve null se não conseguiu. */
    public static Entry putBitmap(Context ctx, File bookFile, File savedCoverFile,
                                  Bitmap bmp, int quality, String source, int requestedWidth) {
        if (ctx == null || bookFile == null || bmp == null) return null;
        // Balde pelo pedido, não pelo tamanho real: capa de origem pequena
        // continua valendo para pedido maior, sem gerar de novo toda vez.
        // Balde pelo tamanho real importado: capa antiga pequena serve a
        // pedido pequeno, mas não impede gerar a canônica nítida depois.
        int bucket = width > CANONICAL_WIDTH ? LARGE_WIDTH
            : width >= 400 ? CANONICAL_WIDTH
            : width >= 240 ? 280 : 180;
        String key = coverKey(bookFile, savedCoverFile, bucket);
        File dir = storeDir(ctx);
        if (dir == null) return null;
        File tmp = new File(dir, key + "." + Thread.currentThread().getId() + ".tmp");
        try (FileOutputStream fos = new FileOutputStream(tmp)) {
            if (!bmp.compress(Bitmap.CompressFormat.JPEG, quality, fos)) {
                tmp.delete();
                return null;
            }
            fos.flush();
        } catch (Exception e) {
            tmp.delete();
            return null;
        }
        return commitFile(ctx, bookFile, savedCoverFile, bucket, key, tmp,
            bmp.getWidth(), source);
    }

    /**
     * Importa uma capa JPEG já existente (cache antigo da Biblioteca ou do
     * Explorador) para o banco, copiando — o arquivo de origem não é apagado
     * nem movido.
     */
    public static Entry putFile(Context ctx, File bookFile, File savedCoverFile,
                                File jpegSource, String source) {
        if (ctx == null || bookFile == null || jpegSource == null
                || !jpegSource.exists() || jpegSource.length() <= 100) return null;
        int width = imageWidth(jpegSource);
        if (width <= 0) return null;
        // Balde pelo tamanho real importado: capa antiga pequena serve a
        // pedido pequeno, mas não impede gerar a canônica nítida depois.
        int bucket = width > CANONICAL_WIDTH ? LARGE_WIDTH
            : width >= 400 ? CANONICAL_WIDTH
            : width >= 240 ? 280 : 180;
        String key = coverKey(bookFile, savedCoverFile, bucket);
        File dir = storeDir(ctx);
        if (dir == null) return null;
        File tmp = new File(dir, key + "." + Thread.currentThread().getId() + ".tmp");
        try (FileInputStream in = new FileInputStream(jpegSource);
             FileOutputStream out = new FileOutputStream(tmp)) {
            byte[] buf = new byte[16384];
            int n;
            while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
            out.flush();
        } catch (Exception e) {
            tmp.delete();
            return null;
        }
        return commitFile(ctx, bookFile, savedCoverFile, bucket, key, tmp, width, source);
    }

    private static Entry commitFile(Context ctx, File bookFile, File savedCoverFile,
                                    int bucket, String key, File tmp, int width, String source) {
        File dir = storeDir(ctx);
        if (dir == null || tmp == null || !tmp.exists() || tmp.length() <= 100) {
            if (tmp != null) tmp.delete();
            return null;
        }
        String fileName = key + ".jpg";
        File target = new File(dir, fileName);
        synchronized (LOCK) {
            SQLiteDatabase db = null;
            try {
                // Mesma identidade já salva por outra linha: fica a que está.
                if (target.exists() && target.length() > 100) {
                    tmp.delete();
                    return new Entry(target, width, savedCoverFile != null);
                }
                if (!tmp.renameTo(target)) {
                    tmp.delete();
                    return null;
                }
                db = openDb(ctx);
                if (db == null) return new Entry(target, width, savedCoverFile != null);
                long now = System.currentTimeMillis();
                ContentValues v = new ContentValues();
                v.put("cover_key", key);
                v.put("book_path", canonicalPath(bookFile));
                v.put("book_size", bookFile.length());
                v.put("book_mtime", bookFile.lastModified());
                v.put("saved_cover_path", savedCoverFile != null ? canonicalPath(savedCoverFile) : "");
                v.put("saved_cover_size", savedCoverFile != null ? savedCoverFile.length() : 0L);
                v.put("saved_cover_mtime", savedCoverFile != null ? savedCoverFile.lastModified() : 0L);
                v.put("width_bucket", bucket);
                v.put("width", width);
                v.put("file_name", fileName);
                v.put("byte_size", target.length());
                v.put("source", source == null ? "" : source);
                v.put("created_at", now);
                v.put("last_used_at", now);
                db.insertWithOnConflict("covers", null, v, SQLiteDatabase.CONFLICT_REPLACE);
                return new Entry(target, width, savedCoverFile != null);
            } catch (Exception e) {
                // Arquivo gravado sem índice não é usado; quem chamou decide.
                return target.exists() && target.length() > 100
                    ? new Entry(target, width, savedCoverFile != null) : null;
            } finally {
                if (db != null) try { db.close(); } catch (Exception ignored) {}
                if (tmp.exists()) tmp.delete();
            }
        }
    }

    // =========================================================================
    // APOIO
    // =========================================================================

    /** Lê a capa salva como dataUrl (só quando filePath não serve). */
    public static String fileToDataUrl(File imgFile) {
        if (imgFile == null || !imgFile.exists()) return "";
        try (FileInputStream fis = new FileInputStream(imgFile);
             ByteArrayOutputStream baos = new ByteArrayOutputStream()) {
            byte[] buf = new byte[16384];
            int n;
            while ((n = fis.read(buf)) > 0) baos.write(buf, 0, n);
            return "data:image/jpeg;base64,"
                + Base64.encodeToString(baos.toByteArray(), Base64.NO_WRAP);
        } catch (Exception e) {
            return "";
        }
    }

    private static SQLiteDatabase openDb(Context ctx) {
        try {
            File dbFile = ctx.getApplicationContext().getDatabasePath("cover_store.db");
            File parent = dbFile.getParentFile();
            if (parent != null && !parent.exists()) parent.mkdirs();
            SQLiteDatabase db = SQLiteDatabase.openOrCreateDatabase(dbFile, null);
            db.execSQL("CREATE TABLE IF NOT EXISTS covers ("
                + "cover_key TEXT PRIMARY KEY, "
                + "book_path TEXT NOT NULL, "
                + "book_size INTEGER NOT NULL DEFAULT 0, "
                + "book_mtime INTEGER NOT NULL DEFAULT 0, "
                + "saved_cover_path TEXT NOT NULL DEFAULT '', "
                + "saved_cover_size INTEGER NOT NULL DEFAULT 0, "
                + "saved_cover_mtime INTEGER NOT NULL DEFAULT 0, "
                + "width_bucket INTEGER NOT NULL DEFAULT 480, "
                + "width INTEGER NOT NULL DEFAULT 0, "
                + "file_name TEXT NOT NULL DEFAULT '', "
                + "byte_size INTEGER NOT NULL DEFAULT 0, "
                + "source TEXT NOT NULL DEFAULT '', "
                + "created_at INTEGER NOT NULL DEFAULT 0, "
                + "last_used_at INTEGER NOT NULL DEFAULT 0)");
            db.execSQL("CREATE INDEX IF NOT EXISTS idx_covers_book "
                + "ON covers(book_path, book_size, book_mtime)");
            return db;
        } catch (Exception e) {
            return null;
        }
    }

    private static File storeDir(Context ctx) {
        try {
            File base = ctx.getApplicationContext().getFilesDir();
            if (base == null) return null;
            File dir = new File(base, "cover_store");
            if (!dir.exists()) dir.mkdirs();
            return dir.exists() ? dir : null;
        } catch (Exception e) {
            return null;
        }
    }

    private static String coverKey(File bookFile, File savedCoverFile, int bucket) {
        String raw = canonicalPath(bookFile) + "|" + bookFile.length() + "|"
            + bookFile.lastModified() + "|"
            + (savedCoverFile != null
                ? canonicalPath(savedCoverFile) + "|" + savedCoverFile.length()
                    + "|" + savedCoverFile.lastModified()
                : "")
            + "|" + bucket;
        try {
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            byte[] dig = md.digest(raw.getBytes(StandardCharsets.UTF_8));
            StringBuilder sb = new StringBuilder(dig.length * 2);
            for (byte b : dig) {
                sb.append(Character.forDigit((b >> 4) & 0xF, 16));
                sb.append(Character.forDigit(b & 0xF, 16));
            }
            return sb.toString();
        } catch (Exception e) {
            return Integer.toHexString(raw.hashCode());
        }
    }

    private static String canonicalPath(File f) {
        if (f == null) return "";
        try {
            return f.getCanonicalPath();
        } catch (Exception e) {
            return f.getAbsolutePath();
        }
    }

    private static int imageWidth(File img) {
        try {
            BitmapFactory.Options opts = new BitmapFactory.Options();
            opts.inJustDecodeBounds = true;
            BitmapFactory.decodeFile(img.getAbsolutePath(), opts);
            return opts.outWidth;
        } catch (Exception e) {
            return 0;
        }
    }
}

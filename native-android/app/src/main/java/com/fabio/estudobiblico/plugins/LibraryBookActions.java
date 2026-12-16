package com.fabio.estudobiblico.plugins;

import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;

import java.io.File;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

/**
 * Ações destrutivas individuais sobre um livro da Biblioteca:
 * reverter uma versão corrigida para o original e excluir um livro
 * permanentemente (arquivo + registro).
 *
 * Desenho de segurança:
 * - Nunca em lote: cada chamada trata de um único livro escolhido (mais os
 *   vínculos explicitamente confirmados na tela).
 * - O arquivo é apagado ANTES do registro. Se o arquivo existir e não puder
 *   ser apagado, nada é removido do catálogo e o erro volta em pt-BR —
 *   nunca fingimos sucesso. Arquivo já ausente não bloqueia: o registro
 *   órfão é limpo e isso é informado no resultado.
 * - Reverter apaga somente a versão corrigida gerada; o arquivo e o
 *   registro do original nunca são tocados, e ele reaparece nas listas
 *   porque a linha que o ocultava (corrected_from_lower_path) some.
 * - Excluir uma corrigida equivale a reverter + apagar o gerado: o
 *   original é preservado e reaparece.
 * - Excluir um original que tem corrigida(s) exige escolha explícita do
 *   usuário (mode): "withCorrected" apaga original e corrigida(s);
 *   "keepCorrected" apaga só o original e desvincula a(s) corrigida(s)
 *   (corrected_from_lower_path = ''), sem deixar órfãos apontando para um
 *   original inexistente. Sem mode válido, a operação é recusada.
 * - Registros dependentes (sumário, marcações, enriquecimento/FTS via
 *   LibraryStudyStore, progresso — que vive na própria linha do livro —,
 *   categorias pendentes, cache de texto/auditoria do PDF e capa gerada
 *   no diretório interno do app) são limpos junto.
 * - O caminho apagado entra em library_excluded_paths (mesma semântica do
 *   "remover da Biblioteca") para uma nova varredura não ressuscitar o
 *   livro se o sistema de arquivos demorar a refletir a exclusão; gerar a
 *   correção de novo desfaz a exclusão desse caminho no registro, e
 *   "restaurar excluídos" continua disponível para os demais casos.
 * - Consultas pontuais e indexadas (chave primária, idx_lib_lower_path,
 *   idx_lib_corrected_from, idx_lib_bm_book): custo constante, sem
 *   varredura do catálogo, mesmo com 23 mil+ livros.
 */
public final class LibraryBookActions {

    private LibraryBookActions() {
    }

    private static final String BOOK_COLS =
        "id, path, lower_path, file_name, title, IFNULL(cover_path, ''), " +
        "IFNULL(corrected_from_lower_path, ''), IFNULL(progress_pct, 0)";

    private static final class BookRef {
        long id;
        String path = "";
        String lowerPath = "";
        String fileName = "";
        String title = "";
        String coverPath = "";
        String correctedFrom = "";
        double progressPct = 0;

        boolean isCorrectedVersion() {
            return correctedFrom != null && !correctedFrom.trim().isEmpty()
                && !correctedFrom.trim().equalsIgnoreCase(lowerPath);
        }
    }

    // =========================================================================
    // LEITURA PONTUAL (indexada)
    // =========================================================================

    private static BookRef readRef(Cursor c) {
        BookRef ref = new BookRef();
        ref.id = c.getLong(0);
        ref.path = c.isNull(1) ? "" : c.getString(1);
        ref.lowerPath = c.isNull(2) ? "" : c.getString(2);
        ref.fileName = c.isNull(3) ? "" : c.getString(3);
        ref.title = c.isNull(4) ? "" : c.getString(4);
        ref.coverPath = c.isNull(5) ? "" : c.getString(5);
        ref.correctedFrom = c.isNull(6) ? "" : c.getString(6);
        ref.progressPct = c.isNull(7) ? 0 : c.getDouble(7);
        return ref;
    }

    private static BookRef loadBookById(SQLiteDatabase db, long id) {
        try (Cursor c = db.rawQuery(
            "SELECT " + BOOK_COLS + " FROM library_books WHERE id=? LIMIT 1",
            new String[] { String.valueOf(id) }
        )) {
            return c.moveToFirst() ? readRef(c) : null;
        }
    }

    private static BookRef loadBookByLowerPath(SQLiteDatabase db, String lowerPath) {
        if (lowerPath == null || lowerPath.trim().isEmpty()) return null;
        try (Cursor c = db.rawQuery(
            "SELECT " + BOOK_COLS + " FROM library_books WHERE lower_path=? LIMIT 1",
            new String[] { lowerPath.trim() }
        )) {
            return c.moveToFirst() ? readRef(c) : null;
        }
    }

    /** Versões corrigidas vinculadas a este livro (ele é o original delas). */
    private static List<BookRef> loadCorrectedVersionsOf(SQLiteDatabase db, BookRef book) {
        List<BookRef> out = new ArrayList<>();
        if (book == null || book.lowerPath == null || book.lowerPath.trim().isEmpty()) return out;
        try (Cursor c = db.rawQuery(
            "SELECT " + BOOK_COLS + " FROM library_books " +
            "WHERE corrected_from_lower_path=? AND id<>? ORDER BY title COLLATE NOCASE ASC",
            new String[] { book.lowerPath.trim(), String.valueOf(book.id) }
        )) {
            while (c.moveToNext()) {
                BookRef ref = readRef(c);
                // Vínculo apontando para si mesmo não é corrigida de ninguém.
                if (!ref.lowerPath.equalsIgnoreCase(book.lowerPath)) out.add(ref);
            }
        }
        return out;
    }

    private static boolean fileExists(String path) {
        if (path == null || path.trim().isEmpty()) return false;
        File f = LibraryCatalogDb.resolveReadableFile(path);
        return f != null && f.exists() && f.isFile();
    }

    private static JSObject bookToJson(SQLiteDatabase db, BookRef ref) {
        JSObject out = new JSObject();
        if (ref == null) return out;
        int[] study = LibraryStudyStore.countBookStudyData(db, ref.id);
        out.put("id", ref.id);
        out.put("path", ref.path);
        out.put("fileName", ref.fileName);
        out.put("title", ref.title);
        out.put("correctedFromPath", ref.correctedFrom == null ? "" : ref.correctedFrom);
        out.put("isCorrectedVersion", ref.isCorrectedVersion());
        out.put("isGeneratedName", LibraryCatalogDb.isGeneratedCorrectedFileName(ref.fileName));
        out.put("fileExists", fileExists(ref.path));
        out.put("bookmarkCount", study[0]);
        out.put("tocCount", study[1]);
        out.put("progressPct", ref.progressPct);
        return out;
    }

    private static JSObject error(String message) {
        JSObject out = new JSObject();
        out.put("ok", false);
        out.put("message", message);
        return out;
    }

    // =========================================================================
    // INFORMAÇÕES PARA A CONFIRMAÇÃO (dados frescos, sem varredura)
    // =========================================================================

    public static JSObject getBookActionInfo(LibraryCatalogDb catalogDb, long bookId) {
        if (bookId <= 0) return error("Livro inválido para esta ação.");
        SQLiteDatabase db = catalogDb.getReadableDatabase();
        BookRef book = loadBookById(db, bookId);
        if (book == null) {
            return error("Este livro não está mais no catálogo da Biblioteca. Atualize a estante e tente de novo.");
        }

        JSObject out = new JSObject();
        out.put("ok", true);
        out.put("book", bookToJson(db, book));

        BookRef original = book.isCorrectedVersion()
            ? loadBookByLowerPath(db, book.correctedFrom)
            : null;
        if (original != null && original.id != book.id) {
            out.put("original", bookToJson(db, original));
            // Outras corrigidas do mesmo original: reverter só esta não
            // faz o original reaparecer enquanto outra corrigida existir.
            int siblings = 0;
            for (BookRef sibling : loadCorrectedVersionsOf(db, original)) {
                if (sibling.id != book.id) siblings++;
            }
            out.put("siblingCorrectedCount", siblings);
        } else {
            out.put("original", (Object) null);
            out.put("siblingCorrectedCount", 0);
        }

        JSArray corrected = new JSArray();
        for (BookRef version : loadCorrectedVersionsOf(db, book)) {
            corrected.put(bookToJson(db, version));
        }
        out.put("correctedVersions", corrected);
        return out;
    }

    // =========================================================================
    // REVERTER PARA O ORIGINAL
    // =========================================================================

    public static JSObject revertCorrectedBook(
        Context ctx,
        LibraryCatalogDb catalogDb,
        PdfTextCacheDb pdfTextCacheDb,
        long bookId
    ) {
        if (bookId <= 0) return error("Livro inválido para reverter.");
        SQLiteDatabase db = catalogDb.getReadableDatabase();
        BookRef book = loadBookById(db, bookId);
        if (book == null) {
            return error("Este livro não está mais no catálogo da Biblioteca. Atualize a estante e tente de novo.");
        }
        if (!book.isCorrectedVersion()) {
            return error(
                "“" + displayTitle(book) + "” não é uma versão corrigida vinculada a um original, " +
                "então não há o que reverter. Nenhum arquivo foi apagado."
            );
        }
        // Trava absoluta: o arquivo apagado nunca pode ser o do original.
        if (LibraryCatalogDb.canonicalPathKey(book.path).equalsIgnoreCase(book.correctedFrom.trim())) {
            return error(
                "O vínculo desta versão corrigida aponta para o próprio arquivo, o que é inconsistente. " +
                "Por segurança, nada foi apagado."
            );
        }

        BookRef original = loadBookByLowerPath(db, book.correctedFrom);
        int siblings = 0;
        if (original != null) {
            for (BookRef sibling : loadCorrectedVersionsOf(db, original)) {
                if (sibling.id != book.id) siblings++;
            }
        }

        List<BookRef> targets = new ArrayList<>();
        targets.add(book);
        JSObject out = deleteBooks(ctx, catalogDb, pdfTextCacheDb, targets, new ArrayList<BookRef>());
        if (!out.optBoolean("ok", false)) return out;

        out.put("action", "revert");
        out.put("originalInCatalog", original != null);
        out.put("originalTitle", original != null ? displayTitle(original) : "");
        out.put("originalPath", original != null ? original.path : book.correctedFrom);
        out.put("originalFileExists", original != null && fileExists(original.path));
        out.put("siblingCorrectedCount", siblings);
        StringBuilder msg = new StringBuilder();
        msg.append("Versão corrigida de “").append(displayTitle(book)).append("” removida. ");
        if (original == null) {
            msg.append("O original não foi encontrado no catálogo, então nada voltou para a estante.");
        } else if (siblings > 0) {
            msg.append("O original continua oculto porque ainda existe outra versão corrigida dele.");
        } else {
            msg.append("O original voltou a aparecer na Biblioteca, com marcações e progresso preservados.");
        }
        out.put("message", msg.toString());
        return out;
    }

    // =========================================================================
    // EXCLUIR PERMANENTEMENTE (arquivo + registro, um livro por vez)
    // =========================================================================

    public static JSObject deleteBookPermanently(
        Context ctx,
        LibraryCatalogDb catalogDb,
        PdfTextCacheDb pdfTextCacheDb,
        long bookId,
        String mode
    ) {
        if (bookId <= 0) return error("Livro inválido para excluir.");
        SQLiteDatabase db = catalogDb.getReadableDatabase();
        BookRef book = loadBookById(db, bookId);
        if (book == null) {
            return error("Este livro não está mais no catálogo da Biblioteca. Atualize a estante e tente de novo.");
        }

        List<BookRef> correctedVersions = loadCorrectedVersionsOf(db, book);
        // Vínculo circular (a "corrigida" é o próprio original deste livro):
        // recusar em vez de adivinhar o que apagar.
        for (BookRef version : correctedVersions) {
            if (book.isCorrectedVersion()
                && version.lowerPath.equalsIgnoreCase(book.correctedFrom.trim())) {
                return error(
                    "Os vínculos entre este livro e a versão corrigida estão circulares/inconsistentes. " +
                    "Por segurança, nada foi apagado."
                );
            }
        }

        String cleanMode = mode == null ? "" : mode.trim();
        List<BookRef> targets = new ArrayList<>();
        List<BookRef> unlinkOnly = new ArrayList<>();
        targets.add(book);
        if (!correctedVersions.isEmpty()) {
            if ("withCorrected".equals(cleanMode)) {
                targets.addAll(correctedVersions);
            } else if ("keepCorrected".equals(cleanMode)) {
                unlinkOnly.addAll(correctedVersions);
            } else {
                return error(
                    "Este livro tem versão corrigida vinculada. Escolha na confirmação se ela também " +
                    "deve ser excluída ou mantida desvinculada. Nada foi apagado."
                );
            }
        }

        BookRef original = book.isCorrectedVersion()
            ? loadBookByLowerPath(db, book.correctedFrom)
            : null;

        JSObject out = deleteBooks(ctx, catalogDb, pdfTextCacheDb, targets, unlinkOnly);
        if (!out.optBoolean("ok", false)) return out;

        out.put("action", "deletePermanently");
        out.put("mode", correctedVersions.isEmpty() ? "single" : cleanMode);
        out.put("keptCorrectedCount", unlinkOnly.size());
        out.put("originalPreserved", original != null);
        out.put("originalTitle", original != null ? displayTitle(original) : "");
        StringBuilder msg = new StringBuilder();
        msg.append("“").append(displayTitle(book)).append("” foi excluído permanentemente");
        if (targets.size() > 1) {
            msg.append(", junto com ").append(targets.size() - 1)
                .append(targets.size() - 1 == 1 ? " versão corrigida" : " versões corrigidas");
        }
        msg.append(".");
        if (!unlinkOnly.isEmpty()) {
            msg.append(unlinkOnly.size() == 1
                ? " A versão corrigida foi mantida e desvinculada."
                : " As versões corrigidas foram mantidas e desvinculadas.");
        }
        if (original != null) {
            msg.append(" O original “").append(displayTitle(original))
                .append("” foi preservado e voltou a aparecer na Biblioteca.");
        }
        out.put("message", msg.toString());
        return out;
    }

    // =========================================================================
    // NÚCLEO: APAGAR ARQUIVO(S) E DEPOIS REGISTRO(S)
    // =========================================================================

    private static String displayTitle(BookRef ref) {
        if (ref == null) return "";
        String title = ref.title == null ? "" : ref.title.trim();
        return !title.isEmpty() ? title : (ref.fileName == null ? "" : ref.fileName.trim());
    }

    private static JSObject deleteBooks(
        Context ctx,
        LibraryCatalogDb catalogDb,
        PdfTextCacheDb pdfTextCacheDb,
        List<BookRef> targets,
        List<BookRef> unlinkOnly
    ) {
        // Validação prévia: caminhos presentes e distintos. Dois registros
        // apontando para o mesmo arquivo não são apagados "no escuro".
        Set<String> seenKeys = new HashSet<>();
        for (BookRef target : targets) {
            if (target.path == null || target.path.trim().isEmpty()) {
                return error(
                    "O caminho do arquivo de “" + displayTitle(target) + "” não está registrado. " +
                    "Nada foi apagado."
                );
            }
            String key = LibraryCatalogDb.canonicalPathKey(target.path);
            if (!seenKeys.add(key)) {
                return error(
                    "Dois registros apontam para o mesmo arquivo (“" + target.path + "”). " +
                    "Por segurança, nada foi apagado."
                );
            }
        }

        // Fase 1 — arquivos. Se algum não puder ser apagado, paramos antes
        // de tocar no catálogo e dizemos exatamente o que já aconteceu.
        JSArray deletedPaths = new JSArray();
        JSArray alreadyMissingPaths = new JSArray();
        for (BookRef target : targets) {
            File f = LibraryCatalogDb.resolveReadableFile(target.path);
            if (f == null || !f.exists()) {
                alreadyMissingPaths.put(target.path);
                continue;
            }
            if (!f.isFile()) {
                JSObject out = error(
                    "O caminho de “" + displayTitle(target) + "” não é um arquivo comum (" +
                    target.path + "), então ele não foi apagado e o registro foi mantido."
                );
                out.put("failedPath", target.path);
                out.put("deletedPaths", deletedPaths);
                return out;
            }
            boolean deleted = false;
            try {
                deleted = f.delete();
            } catch (Exception ignored) {
                deleted = false;
            }
            if (!deleted && f.exists()) {
                JSObject out = error(
                    "Não foi possível apagar o arquivo de “" + displayTitle(target) + "” (" +
                    target.path + "). O registro foi mantido na Biblioteca para você poder tentar de novo" +
                    (deletedPaths.length() > 0
                        ? "; atenção: o(s) arquivo(s) já apagado(s) nesta operação não voltam."
                        : ".")
                );
                out.put("failedPath", target.path);
                out.put("deletedPaths", deletedPaths);
                return out;
            }
            deletedPaths.put(target.path);
        }

        // Fase 2 — registros e dependentes, numa transação só.
        SQLiteDatabase db = catalogDb.getWritableDatabase();
        long now = System.currentTimeMillis();
        JSArray deletedIds = new JSArray();
        db.beginTransaction();
        try {
            for (BookRef kept : unlinkOnly) {
                ContentValues unlink = new ContentValues();
                unlink.put("corrected_from_lower_path", "");
                db.update(
                    "library_books", unlink, "id=?",
                    new String[] { String.valueOf(kept.id) }
                );
            }
            for (BookRef target : targets) {
                LibraryStudyStore.deleteBookStudyData(db, target.id);
                try {
                    db.delete(
                        "library_pending_categories", "lower_path=?",
                        new String[] { LibraryCatalogDb.canonicalPathKey(target.path) }
                    );
                } catch (Exception ignored) {
                }
                ContentValues excluded = new ContentValues();
                excluded.put("lower_path", LibraryCatalogDb.canonicalPathKey(target.path));
                excluded.put("path", target.path);
                excluded.put("excluded_at", now);
                db.insertWithOnConflict(
                    "library_excluded_paths", null, excluded,
                    SQLiteDatabase.CONFLICT_REPLACE
                );
                int removed = db.delete(
                    "library_books", "id=?",
                    new String[] { String.valueOf(target.id) }
                );
                if (removed > 0) deletedIds.put(target.id);
            }
            db.setTransactionSuccessful();
        } finally {
            db.endTransaction();
        }

        // Fase 3 — caches fora da transação (falha aqui não desfaz a
        // exclusão nem quebra a Biblioteca; só sobra cache órfão inofensivo).
        for (BookRef target : targets) {
            if (pdfTextCacheDb != null) {
                try {
                    pdfTextCacheDb.clearCache(target.path);
                } catch (Exception ignored) {
                }
            }
            deleteGeneratedCoverFile(ctx, target.coverPath);
        }

        JSObject out = new JSObject();
        out.put("ok", true);
        out.put("deletedIds", deletedIds);
        out.put("deletedCount", deletedIds.length());
        out.put("deletedPaths", deletedPaths);
        out.put("alreadyMissingPaths", alreadyMissingPaths);
        return out;
    }

    /**
     * Apaga a capa somente se ela estiver no diretório interno de capas do
     * app (filesDir/library_covers). Capa apontando para qualquer outro
     * lugar do tablet é preservada.
     */
    private static void deleteGeneratedCoverFile(Context ctx, String coverPath) {
        if (ctx == null || coverPath == null || coverPath.trim().isEmpty()) return;
        try {
            File filesDir = ctx.getApplicationContext().getFilesDir();
            if (filesDir == null) return;
            File coversDir = new File(filesDir, "library_covers");
            File cover = new File(coverPath.trim());
            String coversCanonical = coversDir.getCanonicalPath();
            String coverCanonical = cover.getCanonicalPath();
            if (coverCanonical.startsWith(coversCanonical + File.separator)
                && cover.isFile()) {
                //noinspection ResultOfMethodCallIgnored
                cover.delete();
            }
        } catch (Exception ignored) {
        }
    }
}

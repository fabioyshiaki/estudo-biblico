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
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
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
            "WHERE corrected_from_lower_path=? AND id<>? ORDER BY title_sort ASC, title COLLATE NOCASE ASC",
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

    // =========================================================================
    // SUBSTITUIÇÃO AUTOMÁTICA: UM ÚNICO CORRIGIDO POR LIVRO
    // Pedido do Fabio: "se criar mais de um, exclua o anterior". Ao gerar
    // uma nova versão corrigida de um livro, as anteriores do MESMO
    // original são apagadas (arquivo + registro + dependentes, reusando
    // deleteBooks sem confirmação interativa: é substituição pedida).
    // Travas: nunca o original, nunca o arquivo recém-gerado (keepPath),
    // só gerados reconhecidos — vinculados por corrected_from_lower_path
    // OU com sufixo gerado + mesmo nome-base nas pastas de destino
    // (atual/padrão/pasta do novo arquivo). Candidata sem vínculo é
    // preservada se houver outro original de mesmo nome-base (dúvida de
    // a qual livro ela pertence) ou se o vínculo apontar para outro
    // original. Falha de exclusão volta em previousDeletionFailures
    // (pt-BR), sem fingir sucesso; as demais anteriores ainda são
    // apagadas (uma falha não bloqueia as outras).
    // =========================================================================

    private static String escapeLike(String raw) {
        return raw.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_");
    }

    private static String parentKeyOf(String path) {
        if (path == null || path.trim().isEmpty()) return "";
        File parent = new File(path.trim()).getParentFile();
        return parent == null ? ""
            : LibraryCatalogDb.canonicalPathKey(parent.getAbsolutePath());
    }

    public static JSObject replacePreviousCorrectedVersions(
        Context ctx,
        LibraryCatalogDb catalogDb,
        PdfTextCacheDb pdfTextCacheDb,
        String originalPath,
        String keepPath,
        List<String> outputDirs
    ) {
        JSObject out = new JSObject();
        JSArray failures = new JSArray();
        JSArray deletedPaths = new JSArray();
        out.put("replacedPreviousCount", 0);
        out.put("previousDeletionFailures", failures);
        out.put("deletedPaths", deletedPaths);
        try {
            if (keepPath == null || keepPath.trim().isEmpty()) {
                failures.put("Substituição não aplicada: caminho da nova versão corrigida não informado; nenhuma versão anterior foi apagada.");
                out.put("ok", false);
                return out;
            }
            String keepKey = LibraryCatalogDb.canonicalPathKey(keepPath.trim());
            String immediateKey = (originalPath == null || originalPath.trim().isEmpty())
                ? "" : LibraryCatalogDb.canonicalPathKey(originalPath.trim());
            // Fonte igual ao arquivo mantido não identifica o original:
            // trata como original desconhecido (só sufixo + nome-base).
            if (immediateKey.equals(keepKey)) immediateKey = "";

            SQLiteDatabase db = catalogDb.getReadableDatabase();
            // Original de verdade: se a fonte já era uma corrigida (ex.:
            // manual/refazer sobre a corrigida), o vínculo dela aponta o
            // original; a intermediária também é anterior a substituir.
            String ultimateKey = immediateKey;
            if (!immediateKey.isEmpty()) {
                BookRef source = loadBookByLowerPath(db, immediateKey);
                if (source != null && source.isCorrectedVersion()) {
                    ultimateKey = source.correctedFrom.trim().toLowerCase(Locale.ROOT);
                }
            }
            if (ultimateKey.equals(keepKey)) ultimateKey = "";

            String baseSourceName = !immediateKey.isEmpty()
                ? new File(originalPath.trim()).getName()
                : new File(keepPath.trim()).getName();
            String baseKey = LibraryCatalogDb.stripGeneratedSuffixes(baseSourceName)
                .toLowerCase(Locale.ROOT);
            if (baseKey.isEmpty()) {
                failures.put("Substituição não aplicada: nome-base do livro não identificado; nenhuma versão anterior foi apagada.");
                out.put("ok", false);
                return out;
            }

            Set<String> dirKeys = new HashSet<>();
            List<File> dirs = new ArrayList<>();
            if (outputDirs != null) {
                for (String raw : outputDirs) {
                    if (raw == null || raw.trim().isEmpty()) continue;
                    File dir = new File(raw.trim());
                    if (dirKeys.add(LibraryCatalogDb.canonicalPathKey(dir.getAbsolutePath()))) {
                        dirs.add(dir);
                    }
                }
            }
            File keepParent = new File(keepPath.trim()).getParentFile();
            if (keepParent != null
                && dirKeys.add(LibraryCatalogDb.canonicalPathKey(keepParent.getAbsolutePath()))) {
                dirs.add(keepParent);
            }

            Map<String, BookRef> recordCandidates = new LinkedHashMap<>();
            Set<String> linkedKeys = new HashSet<>();
            // 1) Vinculadas ao original (ou à intermediária): índice
            // idx_lib_corrected_from, custo pontual.
            Set<String> linkTargets = new HashSet<>();
            if (!ultimateKey.isEmpty()) linkTargets.add(ultimateKey);
            if (!immediateKey.isEmpty()) linkTargets.add(immediateKey);
            for (String target : linkTargets) {
                try (Cursor c = db.rawQuery(
                    "SELECT " + BOOK_COLS + " FROM library_books " +
                    "WHERE corrected_from_lower_path=?",
                    new String[] { target }
                )) {
                    while (c.moveToNext()) {
                        BookRef ref = readRef(c);
                        String key = LibraryCatalogDb.canonicalPathKey(ref.path);
                        if (key.equals(keepKey) || key.equals(ultimateKey)) continue;
                        if (!LibraryCatalogDb.isGeneratedCorrectedFileName(ref.fileName)) {
                            failures.put("Versão anterior preservada por segurança (vinculada, mas sem sufixo de arquivo gerado pelo app): "
                                + ref.path);
                            continue;
                        }
                        recordCandidates.put(key, ref);
                        linkedKeys.add(key);
                    }
                }
            }
            // 2) Mesmo nome-base (prefixo via LIKE só como pré-filtro; a
            // conferência exata é em Java): sufixo gerado nas pastas de
            // destino e contagem de outros originais homônimos.
            int otherOriginals = 0;
            try (Cursor c = db.rawQuery(
                "SELECT " + BOOK_COLS + " FROM library_books " +
                "WHERE format='pdf' AND file_name LIKE ? ESCAPE '\\'",
                new String[] { escapeLike(LibraryCatalogDb.stripGeneratedSuffixes(baseSourceName)) + "%" }
            )) {
                while (c.moveToNext()) {
                    BookRef ref = readRef(c);
                    String refBase = LibraryCatalogDb.stripGeneratedSuffixes(ref.fileName)
                        .toLowerCase(Locale.ROOT);
                    if (!refBase.equals(baseKey)) continue;
                    String key = LibraryCatalogDb.canonicalPathKey(ref.path);
                    if (key.equals(keepKey)) continue;
                    if (!LibraryCatalogDb.isGeneratedCorrectedFileName(ref.fileName)) {
                        if (!key.equals(ultimateKey) && !key.equals(immediateKey)) {
                            otherOriginals++;
                        }
                        continue;
                    }
                    if (key.equals(ultimateKey)) continue;
                    if (recordCandidates.containsKey(key)) continue;
                    if (!dirKeys.contains(parentKeyOf(ref.path))) continue;
                    String link = ref.correctedFrom == null ? ""
                        : ref.correctedFrom.trim().toLowerCase(Locale.ROOT);
                    if (!link.isEmpty() && !link.equals(ultimateKey)
                        && !link.equals(immediateKey)) {
                        failures.put("Versão anterior preservada por dúvida (sufixo gerado de mesmo nome-base, mas vinculada a outro original): "
                            + ref.path);
                        continue;
                    }
                    recordCandidates.put(key, ref);
                    if (!link.isEmpty()) linkedKeys.add(key);
                }
            }
            // 3) Arquivos gerados nas pastas de destino sem registro (ou
            // com registro já coletado): mesmo nome-base + sufixo gerado.
            Map<String, File> fileOnlyCandidates = new LinkedHashMap<>();
            for (File dir : dirs) {
                File[] files = dir.isDirectory() ? dir.listFiles() : null;
                if (files == null) continue;
                for (File f : files) {
                    if (f == null || !f.isFile()) continue;
                    if (!LibraryCatalogDb.isGeneratedCorrectedFileName(f.getName())) continue;
                    String fBase = LibraryCatalogDb.stripGeneratedSuffixes(f.getName())
                        .toLowerCase(Locale.ROOT);
                    if (!fBase.equals(baseKey)) continue;
                    String key = LibraryCatalogDb.canonicalPathKey(f.getAbsolutePath());
                    if (key.equals(keepKey) || key.equals(ultimateKey)) continue;
                    if (recordCandidates.containsKey(key)) continue;
                    // Registro existente fora dos critérios acima (ex.:
                    // vinculado a outro original) preserva o arquivo.
                    if (loadBookByLowerPath(db, key) != null) continue;
                    fileOnlyCandidates.put(key, f);
                }
            }

            // Dúvida de homônimo: sem vínculo, não dá para saber de qual
            // original de mesmo nome-base a candidata nasceu. Com original
            // desconhecido, um único homônimo é o próprio original.
            int allowedOtherOriginals = ultimateKey.isEmpty() ? 1 : 0;
            boolean ambiguousBase = otherOriginals > allowedOtherOriginals;

            int replaced = 0;
            Set<String> deletedKeys = new HashSet<>();
            for (Map.Entry<String, BookRef> entry : recordCandidates.entrySet()) {
                String key = entry.getKey();
                BookRef ref = entry.getValue();
                if (ambiguousBase && !linkedKeys.contains(key)) {
                    failures.put("Versão anterior preservada por dúvida (há outro livro original de mesmo nome-base e esta versão não tem vínculo gravado): "
                        + ref.path);
                    continue;
                }
                List<BookRef> single = new ArrayList<>();
                single.add(ref);
                JSObject del = deleteBooks(ctx, catalogDb, pdfTextCacheDb,
                    single, new ArrayList<BookRef>());
                if (del.optBoolean("ok", false)) {
                    replaced++;
                    deletedKeys.add(key);
                    deletedPaths.put(ref.path);
                } else {
                    failures.put("Não foi possível excluir a versão anterior "
                        + ref.fileName + " (" + ref.path + "): "
                        + del.optString("message", "motivo não informado."));
                }
            }
            for (Map.Entry<String, File> entry : fileOnlyCandidates.entrySet()) {
                File f = entry.getValue();
                if (ambiguousBase) {
                    failures.put("Arquivo gerado anterior preservado por dúvida (há outro livro original de mesmo nome-base): "
                        + f.getAbsolutePath());
                    continue;
                }
                boolean deleted = false;
                try {
                    deleted = !f.exists() || f.delete();
                } catch (Exception ignored) {
                    deleted = false;
                }
                if (deleted && !f.exists()) {
                    replaced++;
                    deletedKeys.add(entry.getKey());
                    deletedPaths.put(f.getAbsolutePath());
                } else {
                    failures.put("Não foi possível excluir o arquivo da versão anterior "
                        + f.getName() + " (" + f.getAbsolutePath()
                        + "). Ele continua na pasta de destino.");
                }
            }

            // A nova versão herdou vínculo para a intermediária apagada:
            // reaponta para o original de verdade, senão o original
            // voltaria a aparecer e o vínculo ficaria órfão. Só quando a
            // intermediária foi mesmo excluída nesta substituição.
            if (!ultimateKey.isEmpty() && !immediateKey.isEmpty()
                && !ultimateKey.equals(immediateKey)
                && deletedKeys.contains(immediateKey)) {
                BookRef keep = loadBookByLowerPath(db, keepKey);
                if (keep != null && keep.correctedFrom != null
                    && keep.correctedFrom.trim().equalsIgnoreCase(immediateKey)) {
                    ContentValues cv = new ContentValues();
                    cv.put("corrected_from_lower_path", ultimateKey);
                    catalogDb.getWritableDatabase().update(
                        "library_books", cv, "id=?",
                        new String[] { String.valueOf(keep.id) });
                }
            }

            out.put("ok", failures.length() == 0);
            out.put("replacedPreviousCount", replaced);
            return out;
        } catch (Exception e) {
            failures.put("Não foi possível verificar/excluir versões anteriores deste livro; a nova versão foi mantida e nenhuma anterior foi apagada nesta tentativa.");
            out.put("ok", false);
            return out;
        }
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

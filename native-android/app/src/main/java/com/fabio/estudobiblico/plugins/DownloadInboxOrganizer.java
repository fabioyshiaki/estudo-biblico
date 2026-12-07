package com.fabio.estudobiblico.plugins;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;

import org.json.JSONObject;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;

/**
 * Organizador automático da pasta pública EstudoBiblico/Download.
 * - Fase 1: reconhece repositórios extraídos do GitHub (macula-hebrew-main, macula-greek-main,
 *   nt-conditionals-main e speaker-quotations-main), move somente os arquivos/pastas úteis
 *   para EstudoBiblico/DadosBrutos/ClearBible/... e apaga todo o restante desnecessário do repo.
 * - Fase 2: classifica arquivos soltos e subpastas (módulos MySword/theWord/e-Sword, bancos SQLite
 *   inspecionados via sqlite_master, livros PDF/EPUB, mapas, backups e arquivos individuais Clear-Bible).
 * - Fase 3: nunca apaga arquivos não reconhecidos; devolve a lista exata para o popup no aplicativo
 *   permitir que o usuário escolha o destino ou exclua manualmente.
 */
public final class DownloadInboxOrganizer {

    private static final int COPY_BUFFER_SIZE = 32768;

    private DownloadInboxOrganizer() {
    }

    private static final class ScanAccumulator {
        final JSArray moved = new JSArray();
        final JSArray unrecognized = new JSArray();
        final JSArray reposProcessed = new JSArray();
        int movedCount = 0;
        int deletedRepoFilesCount = 0;
        int unrecognizedCount = 0;

        void recordMoved(String name, String fromPath, String toPath, String destKey, String category) {
            movedCount++;
            JSObject obj = new JSObject();
            obj.put("name", name != null ? name : "");
            obj.put("fromPath", fromPath != null ? fromPath : "");
            obj.put("toPath", toPath != null ? toPath : "");
            obj.put("destinationKey", destKey != null ? destKey : "");
            obj.put("destinationLabel", AppWorkspaceStorage.getFolderLabel(destKey));
            obj.put("category", category != null ? category : "arquivo");
            moved.put(obj);
        }

        void recordUnrecognized(File inboxDir, File file, String reason) {
            unrecognizedCount++;
            String abs = file.getAbsolutePath();
            String rel = buildRelativePath(inboxDir, file);
            JSObject obj = new JSObject();
            obj.put("name", file.getName());
            obj.put("path", abs);
            obj.put("relativePath", rel);
            obj.put("sizeBytes", file.length());
            obj.put("extension", extractExtension(file.getName()));
            obj.put("reason", reason != null ? reason : "Formato não reconhecido automaticamente.");
            unrecognized.put(obj);
        }
    }

    /**
     * Varre EstudoBiblico/Download, move arquivos reconhecidos, limpa sobras dos repositórios
     * Clear-Bible e retorna os arquivos pendentes que exigem atenção do usuário.
     */
    public static JSObject processInbox(SqlReadOnlyPool sqlPool) {
        AppWorkspaceStorage.ensureWorkspaceTree();
        File inboxDir = AppWorkspaceStorage.getDownloadInboxDir();

        ScanAccumulator acc = new ScanAccumulator();
        if (!inboxDir.exists() || !inboxDir.isDirectory()) {
            JSObject err = new JSObject();
            err.put("ok", false);
            err.put("error", "Pasta EstudoBiblico/Download indisponível.");
            err.put("inboxPath", inboxDir.getAbsolutePath());
            return err;
        }

        // Fase 1: localizar e processar pastas extraídas dos 4 repositórios Clear-Bible
        List<File> allDirs = new ArrayList<>();
        collectDirectories(inboxDir, 0, 5, allDirs);
        allDirs.sort(Comparator.comparingInt(DownloadInboxOrganizer::pathDepth));

        for (File dir : allDirs) {
            if (!dir.exists() || !dir.isDirectory()) continue;
            String repoId = detectClearBibleRepo(dir);
            if (repoId != null) {
                processClearBibleRepoDir(dir, repoId, acc);
            }
        }

        // Fase 2: classificar todos os arquivos restantes em EstudoBiblico/Download
        List<File> remainingFiles = new ArrayList<>();
        collectFiles(inboxDir, remainingFiles);
        remainingFiles.sort(Comparator.comparing(File::getAbsolutePath, String.CASE_INSENSITIVE_ORDER));

        for (File file : remainingFiles) {
            if (!file.exists() || !file.isFile()) continue;
            if (isIgnorableTempOrSystemFile(file.getName())) continue;
            classifyAndRouteFile(inboxDir, file, sqlPool, acc);
        }

        // Fase 3: remover diretórios vazios deixados para trás dentro de Download/
        pruneEmptyDirectories(inboxDir, false);

        JSObject ret = new JSObject();
        ret.put("ok", true);
        ret.put("inboxPath", inboxDir.getAbsolutePath());
        ret.put("movedCount", acc.movedCount);
        ret.put("deletedRepoFilesCount", acc.deletedRepoFilesCount);
        ret.put("unrecognizedCount", acc.unrecognizedCount);
        ret.put("hasChanges", acc.movedCount > 0 || acc.deletedRepoFilesCount > 0);
        ret.put("needsUserAttention", acc.unrecognizedCount > 0);
        ret.put("reposProcessed", acc.reposProcessed);
        ret.put("moved", acc.moved);
        ret.put("unrecognized", acc.unrecognized);
        ret.put("destinations", AppWorkspaceStorage.getDestinationChoices());
        return ret;
    }

    /**
     * Move manualmente um arquivo pendente de EstudoBiblico/Download para a pasta escolhida no popup.
     */
    public static JSObject moveInboxItem(String sourcePath, String destinationKey) {
        if (!AppWorkspaceStorage.isInsideDownloadInbox(sourcePath)) {
            throw new IllegalArgumentException("Operação bloqueada: o arquivo deve estar dentro de EstudoBiblico/Download.");
        }
        if (!AppWorkspaceStorage.isValidDestinationKey(destinationKey)) {
            throw new IllegalArgumentException("Pasta de destino inválida: " + destinationKey);
        }

        AppWorkspaceStorage.ensureWorkspaceTree();
        File src = new File(sourcePath.trim());
        if (!src.exists() || !src.isFile()) {
            throw new IllegalArgumentException("Arquivo não encontrado em EstudoBiblico/Download: " + sourcePath);
        }

        File destDir = AppWorkspaceStorage.getSubfolder(destinationKey);
        if (!destDir.exists()) {
            destDir.mkdirs();
        }

        boolean shouldOverwrite = "maculaDbDir".equals(destinationKey)
                || destinationKey.startsWith("clear");
        File finalDest = moveFileSafe(src, new File(destDir, src.getName()), shouldOverwrite);
        pruneEmptyDirectories(AppWorkspaceStorage.getDownloadInboxDir(), false);

        JSObject ret = new JSObject();
        ret.put("ok", true);
        ret.put("name", finalDest.getName());
        ret.put("fromPath", src.getAbsolutePath());
        ret.put("toPath", finalDest.getAbsolutePath());
        ret.put("destinationKey", destinationKey);
        ret.put("destinationLabel", AppWorkspaceStorage.getFolderLabel(destinationKey));
        return ret;
    }

    /**
     * Exclui manualmente um arquivo pendente de EstudoBiblico/Download escolhido pelo usuário no popup.
     */
    public static JSObject deleteInboxItem(String sourcePath) {
        if (!AppWorkspaceStorage.isInsideDownloadInbox(sourcePath)) {
            throw new IllegalArgumentException("Operação bloqueada: só é permitido excluir itens dentro de EstudoBiblico/Download.");
        }
        File target = new File(sourcePath.trim());
        if (!target.exists()) {
            JSObject ret = new JSObject();
            ret.put("ok", true);
            ret.put("deleted", false);
            ret.put("deletedPath", target.getAbsolutePath());
            return ret;
        }

        int deletedCount = deleteRecursivelyCountFiles(target);
        pruneEmptyDirectories(AppWorkspaceStorage.getDownloadInboxDir(), false);

        JSObject ret = new JSObject();
        ret.put("ok", true);
        ret.put("deleted", true);
        ret.put("deletedCount", deletedCount);
        ret.put("deletedPath", target.getAbsolutePath());
        return ret;
    }

    // =========================================================================
    // FASE 1 — REPOSITÓRIOS EXTRAÍDOS DO GITHUB (CLEAR-BIBLE)
    // =========================================================================

    private static String detectClearBibleRepo(File dir) {
        if (new File(dir, "WLC/tsv/macula-hebrew.tsv").isFile()) {
            return "macula-hebrew";
        }
        if (new File(dir, "SBLGNT/tsv/macula-greek-SBLGNT.tsv").isFile()
                || new File(dir, "Nestle1904/tsv/macula-greek-Nestle1904.tsv").isFile()) {
            return "macula-greek";
        }
        if (new File(dir, "data/json/nt-conditionals-sblgnt.json").isFile()
                || new File(dir, "data/json/nt-non-conditionals-sblgnt.json").isFile()) {
            return "nt-conditionals";
        }
        if (new File(dir, "json/SpeakerProjections-clear.json").isFile()
                || new File(dir, "tsv/alignment-quotations-clear.tsv").isFile()) {
            return "speaker-quotations";
        }

        // Fallbacks por nome da pasta + subpastas oficiais
        String low = dir.getName().toLowerCase(Locale.ROOT);
        if (low.contains("macula-hebrew") && new File(dir, "WLC/lowfat").isDirectory()) {
            return "macula-hebrew";
        }
        if (low.contains("macula-greek")
                && (new File(dir, "sources/Clear").isDirectory()
                || new File(dir, "SBLGNT/lowfat").isDirectory())) {
            return "macula-greek";
        }
        return null;
    }

    private static void processClearBibleRepoDir(File repoDir, String repoId, ScanAccumulator acc) {
        int movedInRepo = 0;

        if ("macula-hebrew".equals(repoId)) {
            File targetRoot = AppWorkspaceStorage.getSubfolder("clearMaculaHebrew");
            movedInRepo += moveRelativeFileIfExists(repoDir, "WLC/tsv/macula-hebrew.tsv", targetRoot, "clearMaculaHebrew", "Clear-Bible (AT)", acc);
            movedInRepo += moveRelativeDirIfExists(repoDir, "WLC/lowfat", targetRoot, "clearMaculaHebrew", "Clear-Bible (AT Lowfat)", acc);
        } else if ("macula-greek".equals(repoId)) {
            File targetRoot = AppWorkspaceStorage.getSubfolder("clearMaculaGreek");
            movedInRepo += moveRelativeFileIfExists(repoDir, "SBLGNT/tsv/macula-greek-SBLGNT.tsv", targetRoot, "clearMaculaGreek", "Clear-Bible (NT SBLGNT)", acc);
            movedInRepo += moveRelativeFileIfExists(repoDir, "Nestle1904/tsv/macula-greek-Nestle1904.tsv", targetRoot, "clearMaculaGreek", "Clear-Bible (NT Nestle 1904)", acc);
            movedInRepo += moveRelativeDirIfExists(repoDir, "sources/Clear", targetRoot, "clearMaculaGreek", "Clear-Bible (NT Sinônimos/Adjuntos)", acc);
            movedInRepo += moveRelativeDirIfExists(repoDir, "SBLGNT/lowfat", targetRoot, "clearMaculaGreek", "Clear-Bible (NT Lowfat SBLGNT)", acc);
            movedInRepo += moveRelativeDirIfExists(repoDir, "Nestle1904/lowfat", targetRoot, "clearMaculaGreek", "Clear-Bible (NT Lowfat Nestle 1904)", acc);
        } else if ("nt-conditionals".equals(repoId)) {
            File targetRoot = AppWorkspaceStorage.getSubfolder("clearNtConditionals");
            movedInRepo += moveRelativeFileIfExists(repoDir, "data/json/nt-conditionals-sblgnt.json", targetRoot, "clearNtConditionals", "Clear-Bible (Condicionais NT)", acc);
            movedInRepo += moveRelativeFileIfExists(repoDir, "data/json/nt-non-conditionals-sblgnt.json", targetRoot, "clearNtConditionals", "Clear-Bible (Não-Condicionais NT)", acc);
        } else if ("speaker-quotations".equals(repoId)) {
            File targetRoot = AppWorkspaceStorage.getSubfolder("clearSpeakerQuotations");
            movedInRepo += moveRelativeFileIfExists(repoDir, "json/character_detail.semantic_data.json", targetRoot, "clearSpeakerQuotations", "Clear-Bible (Falantes)", acc);
            movedInRepo += moveRelativeFileIfExists(repoDir, "tsv/character_detail.semantic_data.tsv", targetRoot, "clearSpeakerQuotations", "Clear-Bible (Falantes TSV)", acc);
            movedInRepo += moveRelativeFileIfExists(repoDir, "json/SpeakerProjections-clear.json", targetRoot, "clearSpeakerQuotations", "Clear-Bible (Projeções Falantes)", acc);
            movedInRepo += moveRelativeFileIfExists(repoDir, "tsv/alignment-quotations-clear.tsv", targetRoot, "clearSpeakerQuotations", "Clear-Bible (Citações Palavra a Palavra)", acc);
        }

        if (movedInRepo > 0) {
            acc.reposProcessed.put(repoId);
            // Apaga todo o restante desnecessário do repositório extraído dentro de Download/
            acc.deletedRepoFilesCount += deleteRecursivelyCountFiles(repoDir);
        }
    }

    private static int moveRelativeFileIfExists(
            File repoDir,
            String relPath,
            File targetRoot,
            String destKey,
            String category,
            ScanAccumulator acc
    ) {
        File src = new File(repoDir, relPath);
        if (!src.exists() || !src.isFile()) return 0;
        File dst = new File(targetRoot, relPath);
        File movedTo = moveFileSafe(src, dst, true);
        acc.recordMoved(relPath, src.getAbsolutePath(), movedTo.getAbsolutePath(), destKey, category);
        return 1;
    }

    private static int moveRelativeDirIfExists(
            File repoDir,
            String relDirPath,
            File targetRoot,
            String destKey,
            String category,
            ScanAccumulator acc
    ) {
        File srcDir = new File(repoDir, relDirPath);
        if (!srcDir.exists() || !srcDir.isDirectory()) return 0;
        File dstDir = new File(targetRoot, relDirPath);
        int movedFiles = moveDirectoryMerge(srcDir, dstDir, true);
        if (movedFiles > 0) {
            acc.recordMoved(
                    relDirPath + "/ (" + movedFiles + " arq.)",
                    srcDir.getAbsolutePath(),
                    dstDir.getAbsolutePath(),
                    destKey,
                    category
            );
        }
        return movedFiles;
    }

    // =========================================================================
    // FASE 2 — CLASSIFICAÇÃO DE ARQUIVOS INDIVIDUAIS (MÓDULOS, BANCOS, ETC.)
    // =========================================================================

    private static void classifyAndRouteFile(
            File inboxDir,
            File file,
            SqlReadOnlyPool sqlPool,
            ScanAccumulator acc
    ) {
        String name = file.getName();
        String low = name.toLowerCase(Locale.ROOT);

        // 1. Arquivos individuais do ecossistema Clear-Bible soltos na pasta Download
        if (tryRouteLooseClearBibleFile(file, low, acc)) {
            return;
        }

        // 2. Módulos bíblicos conhecidos
        if (low.endsWith(".bbl.mybible")
                || low.endsWith(".ont") || low.endsWith(".nt") || low.endsWith(".ot")
                || low.endsWith(".ontx") || low.endsWith(".ntx") || low.endsWith(".otx")
                || low.endsWith(".bblx") || low.endsWith(".bbli")) {
            routeToFolder(file, "modulesBibles", "Bíblia", false, acc);
            return;
        }

        // 3. Comentários
        if (low.endsWith(".cmt.mybible")
                || low.endsWith(".cmt.twm")
                || low.endsWith(".cmtx") || low.endsWith(".cmti")) {
            routeToFolder(file, "modulesCommentaries", "Comentário", false, acc);
            return;
        }

        // 4. Dicionários / Léxicos
        if (low.endsWith(".dct.mybible")
                || low.endsWith(".dct.twm")
                || low.endsWith(".dctx") || low.endsWith(".dcti")) {
            routeToFolder(file, "modulesDictionaries", "Dicionário", false, acc);
            return;
        }

        // 5. Livros da Biblioteca (PDF e EPUB)
        if (low.endsWith(".pdf") || low.endsWith(".epub")) {
            routeToFolder(file, "modulesLibrary", low.endsWith(".pdf") ? "Livro PDF" : "Livro EPUB", false, acc);
            return;
        }

        // 6. Mapas e dados geográficos
        if (low.endsWith(".map.mybible")
                || low.endsWith(".mbtiles")
                || low.endsWith(".geojson")
                || low.endsWith(".kml")) {
            routeToFolder(file, "modulesMaps", "Mapa / Geografia", false, acc);
            return;
        }

        // 7. Livros/devocionais MySword e módulos de estudo
        if (low.endsWith(".bok.mybible") || low.endsWith(".dev.mybible") || low.endsWith(".gbk.twm")) {
            routeToFolder(file, "modulesExegesis", "Módulo de Estudo", false, acc);
            return;
        }

        // 8. Bancos SQLite genéricos (.db, .sqlite, .sqlite3, .mybible, .twm) — inspeciona tabelas internas
        if (low.endsWith(".db")
                || low.endsWith(".sqlite")
                || low.endsWith(".sqlite3")
                || low.endsWith(".mybible")
                || low.endsWith(".twm")) {
            if (tryRouteSqliteByInspection(file, low, sqlPool, acc)) {
                return;
            }
            acc.recordUnrecognized(
                    inboxDir,
                    file,
                    "Banco SQLite não reconhecido automaticamente. Escolha a pasta de destino."
            );
            return;
        }

        // 9. Backups JSON do aplicativo
        if (low.endsWith(".json")) {
            String backupDest = detectAppBackupJsonDest(file, low);
            if (backupDest != null) {
                routeToFolder(file, backupDest, "Backup JSON", false, acc);
                return;
            }
            acc.recordUnrecognized(
                    inboxDir,
                    file,
                    "Arquivo JSON não reconhecido automaticamente. Escolha a pasta de destino."
            );
            return;
        }

        // 10. Arquivos compactados (aviso específico para o usuário no popup)
        if (low.endsWith(".zip") || low.endsWith(".rar") || low.endsWith(".7z")) {
            acc.recordUnrecognized(
                    inboxDir,
                    file,
                    "Arquivo compactado. Extraia o conteúdo em EstudoBiblico/Download para organização automática ou defina o destino manualmente."
            );
            return;
        }

        // 11. Qualquer outro arquivo — nunca apaga, notifica no popup
        acc.recordUnrecognized(
                inboxDir,
                file,
                "Tipo de arquivo não reconhecido automaticamente. Defina em qual pasta deseja guardar ou exclua."
        );
    }

    private static boolean tryRouteLooseClearBibleFile(File file, String low, ScanAccumulator acc) {
        String destKey = null;
        String relTarget = null;
        String cat = "Clear-Bible";

        if ("macula-hebrew.tsv".equals(low)) {
            destKey = "clearMaculaHebrew";
            relTarget = "WLC/tsv/macula-hebrew.tsv";
            cat = "Clear-Bible (AT)";
        } else if ("macula-greek-sblgnt.tsv".equals(low)) {
            destKey = "clearMaculaGreek";
            relTarget = "SBLGNT/tsv/macula-greek-SBLGNT.tsv";
            cat = "Clear-Bible (NT SBLGNT)";
        } else if ("macula-greek-nestle1904.tsv".equals(low)) {
            destKey = "clearMaculaGreek";
            relTarget = "Nestle1904/tsv/macula-greek-Nestle1904.tsv";
            cat = "Clear-Bible (NT Nestle 1904)";
        } else if ("nt-conditionals-sblgnt.json".equals(low)) {
            destKey = "clearNtConditionals";
            relTarget = "data/json/nt-conditionals-sblgnt.json";
            cat = "Clear-Bible (Condicionais NT)";
        } else if ("nt-non-conditionals-sblgnt.json".equals(low)) {
            destKey = "clearNtConditionals";
            relTarget = "data/json/nt-non-conditionals-sblgnt.json";
            cat = "Clear-Bible (Não-Condicionais NT)";
        } else if ("character_detail.semantic_data.json".equals(low)) {
            destKey = "clearSpeakerQuotations";
            relTarget = "json/character_detail.semantic_data.json";
            cat = "Clear-Bible (Falantes)";
        } else if ("character_detail.semantic_data.tsv".equals(low)) {
            destKey = "clearSpeakerQuotations";
            relTarget = "tsv/character_detail.semantic_data.tsv";
            cat = "Clear-Bible (Falantes TSV)";
        } else if ("speakerprojections-clear.json".equals(low)) {
            destKey = "clearSpeakerQuotations";
            relTarget = "json/SpeakerProjections-clear.json";
            cat = "Clear-Bible (Projeções Falantes)";
        } else if ("alignment-quotations-clear.tsv".equals(low)) {
            destKey = "clearSpeakerQuotations";
            relTarget = "tsv/alignment-quotations-clear.tsv";
            cat = "Clear-Bible (Citações Palavra a Palavra)";
        }

        if (destKey == null || relTarget == null) return false;
        File dst = new File(AppWorkspaceStorage.getSubfolder(destKey), relTarget);
        File movedTo = moveFileSafe(file, dst, true);
        acc.recordMoved(file.getName(), file.getAbsolutePath(), movedTo.getAbsolutePath(), destKey, cat);
        return true;
    }

    private static boolean tryRouteSqliteByInspection(
            File file,
            String low,
            SqlReadOnlyPool sqlPool,
            ScanAccumulator acc
    ) {
        if (sqlPool == null) return false;
        String path = file.getAbsolutePath();
        Set<String> tables = new HashSet<>();

        try {
            JSArray rows = sqlPool.query(
                    path,
                    "SELECT LOWER(name) AS name FROM sqlite_master WHERE type='table'",
                    null
            );
            for (int i = 0; i < rows.length(); i++) {
                JSONObject r = rows.optJSONObject(i);
                if (r != null) {
                    String t = r.optString("name", "").trim();
                    if (!t.isEmpty()) tables.add(t);
                }
            }
        } catch (Exception ignored) {
            return false;
        } finally {
            // Libera o descritor SQLite imediatamente antes de mover o arquivo
            sqlPool.closePath(path);
        }

        if (tables.isEmpty()) return false;

        // Banco unificado MACULA (AT + NT + Condicionais + Falantes)
        if (tables.contains("tokens")
                && (tables.contains("syntax_trees")
                || tables.contains("nt_conditionals")
                || tables.contains("speaker_quotations")
                || tables.contains("macula_meta"))) {
            routeToFolder(file, "maculaDbDir", "Banco MACULA", true, acc);
            return true;
        }

        // Banco de Pessoas / Genealogia
        if (tables.contains("people") && tables.contains("verse") && tables.contains("family_tree")) {
            routeToFolder(file, "peopleDbDir", "Banco de Pessoas", true, acc);
            return true;
        }

        // Módulos MySword / SQLite genéricos
        if (tables.contains("bible")) {
            routeToFolder(file, "modulesBibles", "Bíblia (SQLite)", false, acc);
            return true;
        }
        if (tables.contains("commentary")) {
            routeToFolder(file, "modulesCommentaries", "Comentário (SQLite)", false, acc);
            return true;
        }
        if (tables.contains("dictionary")) {
            routeToFolder(file, "modulesDictionaries", "Dicionário (SQLite)", false, acc);
            return true;
        }
        if (tables.contains("topics") && tables.contains("content")) {
            if (low.contains("cmt")) {
                routeToFolder(file, "modulesCommentaries", "Comentário (theWord)", false, acc);
            } else if (low.contains("dct") || low.contains("lex") || low.contains("strong")) {
                routeToFolder(file, "modulesDictionaries", "Dicionário (theWord)", false, acc);
            } else {
                routeToFolder(file, "modulesExegesis", "Módulo (theWord)", false, acc);
            }
            return true;
        }
        if (tables.contains("tiles") && tables.contains("metadata")) {
            routeToFolder(file, "modulesMaps", "Mapa MBTiles", false, acc);
            return true;
        }

        return false;
    }

    private static String detectAppBackupJsonDest(File file, String low) {
        String head = readSmallTextHead(file, 4096);
        if (head.isEmpty()) return null;
        String trimmed = head.trim();
        if (!trimmed.startsWith("{")) return null;

        boolean looksBackup = low.contains("backup")
                || low.contains("estudo_biblico")
                || low.contains("estudobiblico")
                || head.contains("\"estudo_biblico")
                || head.contains("\"exegesisNotes\"")
                || head.contains("\"exegesisHighlights\"");

        if (!looksBackup) return null;

        if (low.contains("exeges") || head.contains("\"exegesisNotes\"") || head.contains("\"anchors\"")) {
            return "backupsExegesis";
        }
        if (low.contains("config") || low.contains("prefs") || head.contains("\"sources\"") || head.contains("\"prefs\"")) {
            return "backupsSettings";
        }
        return "backups";
    }

    private static void routeToFolder(
            File src,
            String destKey,
            String category,
            boolean overwrite,
            ScanAccumulator acc
    ) {
        File destDir = AppWorkspaceStorage.getSubfolder(destKey);
        if (!destDir.exists()) {
            destDir.mkdirs();
        }
        File dst = moveFileSafe(src, new File(destDir, src.getName()), overwrite);
        acc.recordMoved(src.getName(), src.getAbsolutePath(), dst.getAbsolutePath(), destKey, category);
    }

    // =========================================================================
    // UTILITÁRIOS DE SISTEMA DE ARQUIVOS (MOVIMENTAÇÃO SEGURA E LIMPEZA)
    // =========================================================================

    private static File moveFileSafe(File src, File dst, boolean overwrite) {
        File parent = dst.getParentFile();
        if (parent != null && !parent.exists()) {
            parent.mkdirs();
        }

        File target = dst;
        if (target.exists()) {
            if (overwrite) {
                if (!target.delete() && target.isDirectory()) {
                    deleteRecursivelyCountFiles(target);
                }
            } else if (target.isFile() && src.isFile() && target.length() == src.length()) {
                // Arquivo idêntico (mesmo nome e tamanho) já existe no destino — remove duplicata da caixa de entrada
                src.delete();
                return target;
            } else {
                target = resolveUniqueFile(target);
            }
        }

        if (src.renameTo(target)) {
            return target;
        }

        // Fallback via cópia + exclusão caso o renameTo falhe entre volumes/partições
        try (InputStream in = new FileInputStream(src);
             OutputStream out = new FileOutputStream(target)) {
            byte[] buf = new byte[COPY_BUFFER_SIZE];
            int n;
            while ((n = in.read(buf)) > 0) {
                out.write(buf, 0, n);
            }
            out.flush();
        } catch (Exception e) {
            if (target.exists()) target.delete();
            throw new RuntimeException("Falha ao mover " + src.getName() + ": " + e.getMessage(), e);
        }

        src.delete();
        return target;
    }

    private static int moveDirectoryMerge(File srcDir, File dstDir, boolean overwrite) {
        if (!srcDir.exists() || !srcDir.isDirectory()) return 0;
        if (!dstDir.exists()) {
            dstDir.mkdirs();
        }
        int movedCount = 0;
        File[] children = srcDir.listFiles();
        if (children == null) return 0;

        for (File child : children) {
            if (child == null) continue;
            File nextDst = new File(dstDir, child.getName());
            if (child.isDirectory()) {
                movedCount += moveDirectoryMerge(child, nextDst, overwrite);
                child.delete();
            } else if (child.isFile()) {
                moveFileSafe(child, nextDst, overwrite);
                movedCount++;
            }
        }
        srcDir.delete();
        return movedCount;
    }

    private static File resolveUniqueFile(File desired) {
        File parent = desired.getParentFile();
        String name = desired.getName();
        String base = name;
        String ext = "";

        int dot = name.indexOf('.');
        if (dot > 0) {
            base = name.substring(0, dot);
            ext = name.substring(dot);
        }

        for (int i = 2; i < 1000; i++) {
            File cand = new File(parent, base + " (" + i + ")" + ext);
            if (!cand.exists()) return cand;
        }
        return new File(parent, base + "_" + System.currentTimeMillis() + ext);
    }

    private static int deleteRecursivelyCountFiles(File target) {
        if (target == null || !target.exists()) return 0;
        int count = 0;
        if (target.isDirectory()) {
            File[] children = target.listFiles();
            if (children != null) {
                for (File child : children) {
                    count += deleteRecursivelyCountFiles(child);
                }
            }
            target.delete();
            return count;
        }
        return target.delete() ? 1 : 0;
    }

    private static boolean pruneEmptyDirectories(File dir, boolean deleteSelfIfEmpty) {
        if (dir == null || !dir.exists() || !dir.isDirectory()) return true;
        File[] children = dir.listFiles();
        boolean isEmpty = true;
        if (children != null) {
            for (File child : children) {
                if (child == null) continue;
                if (child.isDirectory()) {
                    if (!pruneEmptyDirectories(child, true)) {
                        isEmpty = false;
                    }
                } else {
                    isEmpty = false;
                }
            }
        }
        if (isEmpty && deleteSelfIfEmpty) {
            return dir.delete();
        }
        return isEmpty;
    }

    private static void collectDirectories(File dir, int depth, int maxDepth, List<File> out) {
        if (dir == null || !dir.exists() || !dir.isDirectory() || depth > maxDepth) return;
        File[] children = dir.listFiles();
        if (children == null) return;
        for (File child : children) {
            if (child != null && child.isDirectory() && !child.isHidden()) {
                out.add(child);
                collectDirectories(child, depth + 1, maxDepth, out);
            }
        }
    }

    private static void collectFiles(File dir, List<File> out) {
        if (dir == null || !dir.exists() || !dir.isDirectory()) return;
        File[] children = dir.listFiles();
        if (children == null) return;
        for (File child : children) {
            if (child == null) continue;
            if (child.isDirectory()) {
                collectFiles(child, out);
            } else if (child.isFile()) {
                out.add(child);
            }
        }
    }

    private static int pathDepth(File f) {
        String p = f.getAbsolutePath();
        int cnt = 0;
        for (int i = 0; i < p.length(); i++) {
            if (p.charAt(i) == File.separatorChar) cnt++;
        }
        return cnt;
    }

    private static boolean isIgnorableTempOrSystemFile(String name) {
        if (name == null || name.trim().isEmpty()) return true;
        String low = name.toLowerCase(Locale.ROOT);
        return name.startsWith(".")
                || "thumbs.db".equals(low)
                || "desktop.ini".equals(low)
                || low.endsWith(".tmp")
                || low.endsWith(".part")
                || low.endsWith(".crdownload")
                || low.endsWith(".download");
    }

    private static String extractExtension(String name) {
        if (name == null) return "";
        int dot = name.lastIndexOf('.');
        return dot >= 0 ? name.substring(dot).toLowerCase(Locale.ROOT) : "";
    }

    private static String buildRelativePath(File root, File child) {
        String r = root.getAbsolutePath();
        String c = child.getAbsolutePath();
        if (c.startsWith(r + File.separator)) {
            return c.substring(r.length() + 1);
        }
        return child.getName();
    }

    private static String readSmallTextHead(File file, int maxBytes) {
        try (InputStream in = new FileInputStream(file)) {
            byte[] buf = new byte[maxBytes];
            int n = in.read(buf);
            if (n <= 0) return "";
            return new String(buf, 0, n, StandardCharsets.UTF_8);
        } catch (Exception e) {
            return "";
        }
    }
}

// FIM DownloadInboxOrganizer.java

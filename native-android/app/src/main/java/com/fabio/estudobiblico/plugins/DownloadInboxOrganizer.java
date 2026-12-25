package com.fabio.estudobiblico.plugins;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;

import org.json.JSONArray;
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
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Organizador automático da pasta EstudoBiblico/Download (só ela; nunca o Downloads do Android) (v3 — Bancos por Autor + Lote Nativo).
 * - Fase 1 (profundidade decrescente): reconhece pastas dos 4 repositórios Clear-Bible
 *   (`macula-hebrew*`, `macula-greek*`, `nt-conditionals*`, `speaker-quotations*`) e extrai
 *   arquivos úteis, preservando qualquer sobra para decisão do usuário.
 * - Fase 2: classifica automaticamente sem excluir artefatos de build/verificação:
 *   • Bancos linguísticos independentes com tabela `source_meta` (`centerblc_lxx.db`,
 *     `stepbible_data.db`, `etcbc_bhsa.db`, `etcbc_peshitta.db`, `bibcrit.db`, `opentext_nt.db`,
 *     `hebrew_lexicon.db`, `semantic_roles_bh.db`, `centerblc_n1904.db`, `nuberea_*.db`),
 *     roteando cada arquivo para `EstudoBiblico/Bancos/<Autor>/` sem misturar projetos.
 *   • Banco `macula_bible.db` (Clear-Bible) e banco de Pessoas/Genealogia.
 *   • Módulos MySword, theWord, e-Sword, MyBible (.SQLite3 via `sqlite_master`), PDFs/EPUBs,
 *     mapas, backups e arquivos Clear-Bible soltos.
 * - Fase 3: devolve somente o que realmente não foi reconhecido para classificação em lote
 *   pela IA Gemini ou decisão em massa via `applyBatchActions()`.
 */
public final class DownloadInboxOrganizer {

    private static final int COPY_BUFFER_SIZE = 32768;
    private static final int MAX_MOVED_ITEMS_IN_PAYLOAD = 160;
    private static final int MAX_UNRECOGNIZED_ITEMS_IN_PAYLOAD = 2500;

    private DownloadInboxOrganizer() {
    }

    private static final class ScanAccumulator {
        final JSArray moved = new JSArray();
        final JSArray unrecognized = new JSArray();
        final JSArray reposProcessed = new JSArray();
        final Set<String> reposSet = new HashSet<>();
        int movedCount = 0;
        int deletedRepoFilesCount = 0;
        // Falhas reais de organização (permissão, arquivo travado) e pastas
        // públicas procuradas: nunca engolir em silêncio (18/12/2026).
        final JSArray organizeErrors = new JSArray();
        final JSArray searchedFolders = new JSArray();

        void recordError(String message) {
            if (organizeErrors.length() < 40) {
                organizeErrors.put(message != null ? message : "falha sem detalhe");
            }
        }
        int unrecognizedCount = 0;
        boolean touchedModules = false;
        // D2: trocas de módulo aguardando registro+abertura conferidos
        // (BibleCorePlugin fecha o ciclo: libera a cópia retida da antiga
        // só depois de conferir; falhou, volta a antiga).
        final JSArray pendingModuleSwaps = new JSArray();
        SqlReadOnlyPool sqlPool;
        File inboxDir;

        void recordPendingSwap(String name, File finalFile, File retained,
                               String destKey, String kind, String formatId) {
            JSObject obj = new JSObject();
            obj.put("name", name != null ? name : "");
            obj.put("finalPath", finalFile != null ? finalFile.getAbsolutePath() : "");
            obj.put("retainedPath", retained != null ? retained.getAbsolutePath() : "");
            obj.put("destinationKey", destKey != null ? destKey : "");
            obj.put("resourceKind", kind != null ? kind : "");
            obj.put("formatId", formatId != null ? formatId : "");
            pendingModuleSwaps.put(obj);
        }
        boolean externalDbsUpdated = false;
        String movedPeoplePath = "";
        String movedMaculaPath = "";

        void recordRepo(String repoId) {
            if (repoId != null && !repoId.isEmpty() && reposSet.add(repoId)) {
                reposProcessed.put(repoId);
            }
        }

        void recordMoved(String name, String fromPath, String toPath, String destKey, String category) {
            movedCount++;
            if ("modulesBibles".equals(destKey)
                    || "modulesCommentaries".equals(destKey)
                    || "modulesDictionaries".equals(destKey)
                    || "modulesApplications".equals(destKey)) {
                touchedModules = true;
            } else if ("peopleDbDir".equals(destKey) && toPath != null && !toPath.isEmpty()) {
                movedPeoplePath = toPath;
            } else if ("maculaDbDir".equals(destKey) && toPath != null && !toPath.isEmpty()) {
                movedMaculaPath = toPath;
            } else if (AppWorkspaceStorage.isExternalDbDestinationKey(destKey) || "databases".equals(destKey)) {
                externalDbsUpdated = true;
            }

            if (moved.length() < MAX_MOVED_ITEMS_IN_PAYLOAD) {
                JSObject obj = new JSObject();
                obj.put("name", name != null ? name : "");
                obj.put("fromPath", fromPath != null ? fromPath : "");
                obj.put("toPath", toPath != null ? toPath : "");
                obj.put("destinationKey", destKey != null ? destKey : "");
                obj.put("destinationLabel", AppWorkspaceStorage.getFolderLabel(destKey));
                obj.put("category", category != null ? category : "arquivo");
                moved.put(obj);
            }
        }

        void recordUnrecognized(File inboxDir, File file, String reason) {
            unrecognizedCount++;
            if (unrecognized.length() < MAX_UNRECOGNIZED_ITEMS_IN_PAYLOAD) {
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
    }

    /**
     * Varre EstudoBiblico/Download, move arquivos reconhecidos, limpa sobras dos repositórios
     * Clear-Bible e artefatos de build, e retorna os itens pendentes que exigem atenção.
     */
    public static JSObject processInbox(SqlReadOnlyPool sqlPool) {
        AppWorkspaceStorage.ensureWorkspaceTree();
        File inboxDir = AppWorkspaceStorage.getDownloadInboxDir();

        ScanAccumulator acc = new ScanAccumulator();
        acc.sqlPool = sqlPool;
        acc.inboxDir = inboxDir;
        if (!inboxDir.exists() || !inboxDir.isDirectory()) {
            JSObject err = new JSObject();
            err.put("ok", false);
            err.put("error", "Pasta EstudoBiblico/Download indisponível.");
            err.put("inboxPath", inboxDir.getAbsolutePath());
            return err;
        }

        // Regra do Fabio (18/12/2026): o aplicativo só pega o que estiver
        // em EstudoBiblico/Download — nunca varre o Downloads do Android.
        JSObject inboxFolder = new JSObject();
        inboxFolder.put("path", inboxDir.getAbsolutePath());
        inboxFolder.put("exists", inboxDir.isDirectory());
        inboxFolder.put("canRead", inboxDir.isDirectory() && inboxDir.canRead());
        acc.searchedFolders.put(inboxFolder);

        // Fase 0b: variantes de download repetido que uma organização anterior
        // já tenha deixado nas pastas de destino voltam ao nome canônico
        // (só módulos conhecidos; a cópia mais recente vence).
        normalizeExistingModuleVariants(acc);

        // Fase 1: localizar e limpar pastas dos 4 repositórios Clear-Bible (da mais interna para a mais externa)
        List<File> allDirs = new ArrayList<>();
        collectDirectories(inboxDir, 0, 6, allDirs);
        allDirs.sort((a, b) -> Integer.compare(pathDepth(b), pathDepth(a)));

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
        remainingFiles.sort(Comparator.comparing(File::getAbsolutePath, PtTextOrder.COMPARATOR));

        for (File file : remainingFiles) {
            if (!file.exists() || !file.isFile()) continue;
            if (isIgnorableTempOrSystemFile(file.getName())) continue;
            // Nunca excluir automaticamente artefato de build/repositório:
            // ele segue para classificação e, se não reconhecido, fica
            // pendente para decisão expressa do Fabio.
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
        ret.put("unrecognizedTruncated", acc.unrecognizedCount > acc.unrecognized.length());
        ret.put("hasChanges", acc.movedCount > 0 || acc.deletedRepoFilesCount > 0);
        ret.put("needsUserAttention", acc.unrecognizedCount > 0);
        ret.put("reposProcessed", acc.reposProcessed);
        ret.put("moved", acc.moved);
        ret.put("unrecognized", acc.unrecognized);
        ret.put("destinations", AppWorkspaceStorage.getDestinationChoices());
        ret.put("organizeErrors", acc.organizeErrors);
        ret.put("searchedFolders", acc.searchedFolders);
        ret.put("touchedModules", acc.touchedModules);
        ret.put("pendingModuleSwaps", acc.pendingModuleSwaps);
        ret.put("externalDbsUpdated", acc.externalDbsUpdated);
        ret.put("movedPeoplePath", acc.movedPeoplePath);
        ret.put("movedMaculaPath", acc.movedMaculaPath);
        return ret;
    }

    /**
     * Move manualmente um arquivo pendente de EstudoBiblico/Download para a pasta escolhida.
     */
    public static JSObject moveInboxItem(String sourcePath, String destinationKey, SqlReadOnlyPool sqlPool) {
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
                || destinationKey.startsWith("clear")
                || AppWorkspaceStorage.isExternalDbDestinationKey(destinationKey);
        String manualCanonical = canonicalModuleName(src.getName());
        String manualDestName = isModuleFileName(manualCanonical) ? manualCanonical : src.getName();
        // D2: módulo inspecionável só sai da quarentena (Download) depois
        // de validar; recusado fica onde está, com o motivo.
        String[] manualKindFormat = inspectableKindFormat(manualCanonical);
        if (manualKindFormat != null) {
            String reason = validateModuleInQuarantine(src, manualKindFormat, sqlPool);
            if (!reason.isEmpty()) {
                throw new IllegalArgumentException("Módulo " + src.getName()
                        + " recusado e preservado em EstudoBiblico/Download: " + reason);
            }
        }
        MoveResult manualMove = moveFileSafeRetaining(
                src, new File(destDir, manualDestName), shouldOverwrite,
                isModuleDestinationKey(destinationKey));
        File finalDest = manualMove.target;
        pruneEmptyDirectories(AppWorkspaceStorage.getDownloadInboxDir(), false);

        JSObject ret = new JSObject();
        ret.put("ok", true);
        ret.put("name", finalDest.getName());
        ret.put("fromPath", src.getAbsolutePath());
        ret.put("toPath", finalDest.getAbsolutePath());
        ret.put("destinationKey", destinationKey);
        ret.put("destinationLabel", AppWorkspaceStorage.getFolderLabel(destinationKey));
        ret.put("externalDbsUpdated", AppWorkspaceStorage.isExternalDbDestinationKey(destinationKey));
        JSArray pending = new JSArray();
        if (isModuleDestinationKey(destinationKey)
                && (manualKindFormat != null || manualMove.retained != null)) {
            JSObject swap = new JSObject();
            swap.put("name", finalDest.getName());
            swap.put("finalPath", finalDest.getAbsolutePath());
            swap.put("retainedPath", manualMove.retained != null
                    ? manualMove.retained.getAbsolutePath() : "");
            swap.put("destinationKey", destinationKey);
            swap.put("resourceKind", manualKindFormat != null ? manualKindFormat[0] : "");
            swap.put("formatId", manualKindFormat != null ? manualKindFormat[1] : "");
            pending.put(swap);
        }
        ret.put("pendingModuleSwaps", pending);
        return ret;
    }

    /**
     * Exclui manualmente um arquivo pendente de EstudoBiblico/Download escolhido pelo usuário.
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

    /**
     * Aplica em lote uma lista de ações (`move` ou `delete`) sobre arquivos dentro de
     * EstudoBiblico/Download (usado pela classificação em lote da IA Gemini e ações por pasta).
     */
    public static JSObject applyBatchActions(JSONArray actions, SqlReadOnlyPool sqlPool) {
        AppWorkspaceStorage.ensureWorkspaceTree();

        int movedCount = 0;
        int deletedCount = 0;
        int skippedCount = 0;
        int failedCount = 0;
        boolean touchedModules = false;
        boolean externalDbsUpdated = false;
        String movedPeoplePath = "";
        String movedMaculaPath = "";

        JSArray movedSummary = new JSArray();
        JSArray errors = new JSArray();
        JSArray pendingModuleSwaps = new JSArray();

        if (actions != null) {
            for (int i = 0; i < actions.length(); i++) {
                JSONObject item = actions.optJSONObject(i);
                if (item == null) {
                    skippedCount++;
                    continue;
                }
                String path = item.optString("path", "").trim();
                String action = item.optString("action", "").trim().toLowerCase(Locale.ROOT);
                String destKey = item.optString("destinationKey", "").trim();

                if (path.isEmpty() || "keep".equals(action) || action.isEmpty()) {
                    skippedCount++;
                    continue;
                }
                if (!AppWorkspaceStorage.isInsideDownloadInbox(path)) {
                    failedCount++;
                    if (errors.length() < 20) {
                        errors.put("Caminho fora de Download bloqueado: " + path);
                    }
                    continue;
                }

                File src = new File(path);
                if (!src.exists()) {
                    skippedCount++;
                    continue;
                }

                try {
                    if ("delete".equals(action)) {
                        deletedCount += deleteRecursivelyCountFiles(src);
                    } else if ("move".equals(action)) {
                        if (!AppWorkspaceStorage.isValidDestinationKey(destKey)) {
                            failedCount++;
                            if (errors.length() < 20) {
                                errors.put("Destino inválido (" + destKey + ") para " + src.getName());
                            }
                            continue;
                        }
                        if (!src.isFile()) {
                            skippedCount++;
                            continue;
                        }
                        File destDir = AppWorkspaceStorage.getSubfolder(destKey);
                        if (!destDir.exists()) {
                            destDir.mkdirs();
                        }
                        boolean shouldOverwrite = "maculaDbDir".equals(destKey)
                                || destKey.startsWith("clear")
                                || AppWorkspaceStorage.isExternalDbDestinationKey(destKey);
                        // D2: validar na quarentena antes de instalar.
                        String[] batchKindFormat =
                                inspectableKindFormat(canonicalModuleName(src.getName()));
                        if (batchKindFormat != null) {
                            String reason = validateModuleInQuarantine(src, batchKindFormat, sqlPool);
                            if (!reason.isEmpty()) {
                                failedCount++;
                                if (errors.length() < 20) {
                                    errors.put("Módulo " + src.getName()
                                            + " recusado e preservado em EstudoBiblico/Download: "
                                            + reason);
                                }
                                continue;
                            }
                        }
                        MoveResult batchMove = moveFileSafeRetaining(
                                src, new File(destDir, src.getName()), shouldOverwrite,
                                isModuleDestinationKey(destKey));
                        File finalDest = batchMove.target;
                        if (isModuleDestinationKey(destKey)
                                && (batchKindFormat != null || batchMove.retained != null)) {
                            JSObject swap = new JSObject();
                            swap.put("name", finalDest.getName());
                            swap.put("finalPath", finalDest.getAbsolutePath());
                            swap.put("retainedPath", batchMove.retained != null
                                    ? batchMove.retained.getAbsolutePath() : "");
                            swap.put("destinationKey", destKey);
                            swap.put("resourceKind", batchKindFormat != null ? batchKindFormat[0] : "");
                            swap.put("formatId", batchKindFormat != null ? batchKindFormat[1] : "");
                            pendingModuleSwaps.put(swap);
                            touchedModules = true;
                        }
                        movedCount++;

                        if ("modulesBibles".equals(destKey)
                                || "modulesCommentaries".equals(destKey)
                                || "modulesDictionaries".equals(destKey)) {
                            touchedModules = true;
                        } else if ("peopleDbDir".equals(destKey)) {
                            movedPeoplePath = finalDest.getAbsolutePath();
                        } else if ("maculaDbDir".equals(destKey)) {
                            movedMaculaPath = finalDest.getAbsolutePath();
                        } else if (AppWorkspaceStorage.isExternalDbDestinationKey(destKey) || "databases".equals(destKey)) {
                            externalDbsUpdated = true;
                        }

                        if (movedSummary.length() < MAX_MOVED_ITEMS_IN_PAYLOAD) {
                            JSObject rec = new JSObject();
                            rec.put("name", finalDest.getName());
                            rec.put("toPath", finalDest.getAbsolutePath());
                            rec.put("destinationKey", destKey);
                            rec.put("destinationLabel", AppWorkspaceStorage.getFolderLabel(destKey));
                            movedSummary.put(rec);
                        }
                    } else {
                        skippedCount++;
                    }
                } catch (Exception e) {
                    failedCount++;
                    if (errors.length() < 20) {
                        errors.put(src.getName() + ": " + e.getMessage());
                    }
                }
            }
        }

        pruneEmptyDirectories(AppWorkspaceStorage.getDownloadInboxDir(), false);

        JSObject ret = new JSObject();
        ret.put("ok", true);
        ret.put("movedCount", movedCount);
        ret.put("deletedCount", deletedCount);
        ret.put("skippedCount", skippedCount);
        ret.put("failedCount", failedCount);
        ret.put("moved", movedSummary);
        ret.put("errors", errors);
        ret.put("touchedModules", touchedModules);
        ret.put("pendingModuleSwaps", pendingModuleSwaps);
        ret.put("externalDbsUpdated", externalDbsUpdated);
        ret.put("movedPeoplePath", movedPeoplePath);
        ret.put("movedMaculaPath", movedMaculaPath);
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

        String low = dir.getName().toLowerCase(Locale.ROOT);
        if (low.startsWith("macula-hebrew")
                || new File(dir, "WLC/nodes").isDirectory()
                || new File(dir, "WLC/lowfat").isDirectory()
                || new File(dir, "mappings/add-quotation-depth-to-nodes.xsl").isFile()
                || new File(dir, "mappings/json/macula_to_marble_map.json").isFile()) {
            return "macula-hebrew";
        }
        if (low.startsWith("macula-greek")
                || new File(dir, "SBLGNT/nodes").isDirectory()
                || new File(dir, "Nestle1904/nodes").isDirectory()
                || new File(dir, "sources/Clear").isDirectory()
                || new File(dir, "SBLGNT/lowfat").isDirectory()) {
            return "macula-greek";
        }
        if (low.startsWith("nt-conditionals")
                || new File(dir, "data/na27").isDirectory()
                || (new File(dir, "data/json").isDirectory() && low.contains("conditional"))) {
            return "nt-conditionals";
        }
        if (low.startsWith("speaker-quotations")
                || new File(dir, "json/character_detail.semantic_data.json").isFile()
                || new File(dir, "tsv/character_detail.semantic_data.tsv").isFile()) {
            return "speaker-quotations";
        }

        return null;
    }

    private static void processClearBibleRepoDir(File repoDir, String repoId, ScanAccumulator acc) {
        if ("macula-hebrew".equals(repoId)) {
            File targetRoot = AppWorkspaceStorage.getSubfolder("clearMaculaHebrew");
            moveRelativeFileIfExists(repoDir, "WLC/tsv/macula-hebrew.tsv", targetRoot, "clearMaculaHebrew", "Clear-Bible (AT)", acc);
            moveRelativeDirIfExists(repoDir, "WLC/lowfat", targetRoot, "clearMaculaHebrew", "Clear-Bible (AT Lowfat)", acc);
        } else if ("macula-greek".equals(repoId)) {
            File targetRoot = AppWorkspaceStorage.getSubfolder("clearMaculaGreek");
            moveRelativeFileIfExists(repoDir, "SBLGNT/tsv/macula-greek-SBLGNT.tsv", targetRoot, "clearMaculaGreek", "Clear-Bible (NT SBLGNT)", acc);
            moveRelativeFileIfExists(repoDir, "Nestle1904/tsv/macula-greek-Nestle1904.tsv", targetRoot, "clearMaculaGreek", "Clear-Bible (NT Nestle 1904)", acc);
            moveRelativeDirIfExists(repoDir, "sources/Clear", targetRoot, "clearMaculaGreek", "Clear-Bible (NT Sinônimos/Adjuntos)", acc);
            moveRelativeDirIfExists(repoDir, "SBLGNT/lowfat", targetRoot, "clearMaculaGreek", "Clear-Bible (NT Lowfat SBLGNT)", acc);
            moveRelativeDirIfExists(repoDir, "Nestle1904/lowfat", targetRoot, "clearMaculaGreek", "Clear-Bible (NT Lowfat Nestle 1904)", acc);
        } else if ("nt-conditionals".equals(repoId)) {
            File targetRoot = AppWorkspaceStorage.getSubfolder("clearNtConditionals");
            moveRelativeFileIfExists(repoDir, "data/json/nt-conditionals-sblgnt.json", targetRoot, "clearNtConditionals", "Clear-Bible (Condicionais NT)", acc);
            moveRelativeFileIfExists(repoDir, "data/json/nt-non-conditionals-sblgnt.json", targetRoot, "clearNtConditionals", "Clear-Bible (Não-Condicionais NT)", acc);
        } else if ("speaker-quotations".equals(repoId)) {
            File targetRoot = AppWorkspaceStorage.getSubfolder("clearSpeakerQuotations");
            moveRelativeFileIfExists(repoDir, "json/character_detail.semantic_data.json", targetRoot, "clearSpeakerQuotations", "Clear-Bible (Falantes)", acc);
            moveRelativeFileIfExists(repoDir, "tsv/character_detail.semantic_data.tsv", targetRoot, "clearSpeakerQuotations", "Clear-Bible (Falantes TSV)", acc);
            moveRelativeFileIfExists(repoDir, "json/SpeakerProjections-clear.json", targetRoot, "clearSpeakerQuotations", "Clear-Bible (Projeções Falantes)", acc);
            moveRelativeFileIfExists(repoDir, "tsv/alignment-quotations-clear.tsv", targetRoot, "clearSpeakerQuotations", "Clear-Bible (Citações Palavra a Palavra)", acc);
        }

        acc.recordRepo(repoId);
        // Sobras do repositório não são apagadas automaticamente. Só
        // diretórios que ficaram vazios são podados; arquivos restantes
        // seguem para a fase 2 e ficam pendentes se não forem reconhecidos.
        pruneEmptyDirectories(repoDir, false);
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

    /**
     * Variantes de download repetido de módulo conhecido já paradas nas pastas
     * de destino (ex.: organização anterior deixou "Nome (2).ebapp" em
     * Modulos/Aplicacoes) voltam ao nome canônico, cópia mais recente vencendo.
     */
    private static void normalizeExistingModuleVariants(ScanAccumulator acc) {
        String[][] dests = {
                {"modulesApplications", "Módulo de Aplicação (.ebapp)"},
                {"modulesDictionaries", "Dicionário"},
                {"modulesBibles", "Bíblia"},
                {"modulesCommentaries", "Comentário"},
                {"modulesExegesis", "Módulo de Estudo"}
        };
        for (String[] dest : dests) {
            try {
                File dir = AppWorkspaceStorage.getSubfolder(dest[0]);
                if (dir == null || !dir.isDirectory()) continue;
                File[] children = dir.listFiles();
                if (children == null) continue;
                List<File> variants = new ArrayList<>();
                for (File child : children) {
                    if (child == null || !child.isFile()) continue;
                    String canonical = canonicalModuleName(child.getName());
                    if (!canonical.equals(child.getName())
                            && KNOWN_MODULE_NAMES.contains(canonical.toLowerCase(Locale.ROOT))) {
                        variants.add(child);
                    }
                }
                variants.sort(Comparator.comparingLong(File::lastModified));
                for (File variant : variants) {
                    try {
                        if (variant.isFile()) {
                            routeToFolder(variant, dest[0], dest[1], true, acc);
                        }
                    } catch (Exception ignored) {
                        // Variante ilegível não impede as demais.
                    }
                }
            } catch (Exception ignored) {
                // Pasta inacessível: segue sem derrubar a organização.
            }
        }
    }

    /** Módulos entregues ao Fabio: nome canônico (minúsculas) para reconhecer variantes. */
    private static final Set<String> KNOWN_MODULE_NAMES = new HashSet<>(java.util.Arrays.asList(
            "mandamentos613_pt_arc.ebapp",
            "navetopicos_pt_arc.ebapp",
            "profecias_pt_arc.ebapp",
            "pessoastheographic.ebapp",
            "eventostheographic.ebapp",
            "geografiabiblica.ebapp",
            "fotosaereasdalman.ebapp",
            "referenciascruzadas.ebapp",
            "deuterocanonicospt.ebapp",
            "epigrafespt.ebapp",
            "conteudovisual.ebapp",
            "introducoeslivros.ebapp",
            "aquifer_pt_arc.dct.mybible",
            "acai_pt_arc.dct.mybible",
            "mandamentos613_pt_arc.dct.mybible"
    ));

    private static final String[] COMPOUND_MODULE_EXTENSIONS = {
            ".bbl.mybible", ".cmt.mybible", ".dct.mybible", ".bok.mybible",
            ".map.mybible", ".dev.mybible", ".commentaries.sqlite3", ".dictionary.sqlite3"
    };

    private static final Pattern DUPLICATE_SUFFIX_AFTER_EXTENSION =
            Pattern.compile("^(.+\\.[A-Za-z0-9]+)\\s*\\(\\d+\\)$");

    /**
     * Nome canônico de um módulo baixado mais de uma vez. O Android e os
     * aplicativos de download geram variantes em posições diferentes, e todas
     * têm de voltar ao mesmo nome, senão o registro/casamento não encontra:
     * "Nome (1).ebapp", "Nome(2).ebapp", "Nome (10).ebapp",
     * "Nome (1) (2).ebapp", "Nome.ebapp (1)", "Nome.ebapp(1)",
     * "Nome (1).dct.mybible" (extensão composta) e, só para módulo conhecido,
     * "Nome_1.ebapp" / "Nome-1.ebapp" / "Nome 1.ebapp".
     */
    private static String canonicalModuleName(String name) {
        if (name == null) return "";
        String result = name.trim();
        boolean changed = true;
        while (changed) {
            changed = false;
            // Sufixo depois da extensão: "Nome.ebapp (1)" — sem isto o arquivo
            // nem termina em .ebapp e era ignorado por completo.
            Matcher afterExt = DUPLICATE_SUFFIX_AFTER_EXTENSION.matcher(result);
            if (afterExt.matches()) {
                result = afterExt.group(1);
                changed = true;
                continue;
            }
            String low = result.toLowerCase(Locale.ROOT);
            String ext = "";
            for (String compound : COMPOUND_MODULE_EXTENSIONS) {
                if (low.endsWith(compound)) {
                    ext = result.substring(result.length() - compound.length());
                    break;
                }
            }
            if (ext.isEmpty()) {
                int dot = result.lastIndexOf('.');
                if (dot > 0) ext = result.substring(dot);
            }
            if (ext.isEmpty()) break;
            String stem = result.substring(0, result.length() - ext.length());
            String stripped = stem.replaceFirst("\\s*\\(\\d+\\)$", "");
            if (stripped.equals(stem)) {
                String candidate = stem.replaceFirst("[_\\- ]\\d+$", "");
                if (!candidate.equals(stem)
                        && KNOWN_MODULE_NAMES.contains((candidate + ext).toLowerCase(Locale.ROOT))) {
                    stripped = candidate;
                }
            }
            if (!stripped.equals(stem)) {
                result = stripped + ext;
                changed = true;
            }
        }
        return result;
    }

    /** O nome (já canônico) é de um módulo conhecido pela extensão? */
    private static boolean isModuleFileName(String canonicalName) {
        if (canonicalName == null) return false;
        String low = canonicalName.toLowerCase(Locale.ROOT);
        return low.endsWith(".ebapp")
                || low.endsWith(".mybible")
                || low.endsWith(".twm")
                || low.endsWith(".ont") || low.endsWith(".nt") || low.endsWith(".ot")
                || low.endsWith(".ontx") || low.endsWith(".ntx") || low.endsWith(".otx")
                || low.endsWith(".bblx") || low.endsWith(".bbli")
                || low.endsWith(".cmtx") || low.endsWith(".cmti")
                || low.endsWith(".dctx") || low.endsWith(".dcti")
                || low.endsWith(".refx") || low.endsWith(".topx") || low.endsWith(".notx")
                || low.endsWith(".mbtiles")
                || low.endsWith(".commentaries.sqlite3")
                || low.endsWith(".dictionary.sqlite3");
    }

    private static void classifyAndRouteFile(
            File inboxDir,
            File file,
            SqlReadOnlyPool sqlPool,
            ScanAccumulator acc
    ) {
        String name = file.getName();
        // Detecção pelo nome canônico: variante de download repetido
        // ("Nome.ebapp (1)", "Nome (2).dct.mybible") é o mesmo módulo.
        String low = canonicalModuleName(name).toLowerCase(Locale.ROOT);

        // 1. Arquivos individuais do ecossistema Clear-Bible soltos na pasta Download
        if (tryRouteLooseClearBibleFile(file, low, acc)) {
            return;
        }

        // 2. Módulos bíblicos conhecidos
        if (low.endsWith(".ebapp")) {
            routeToFolder(file, "modulesApplications", "Módulo de Aplicação (.ebapp)", true, acc);
            return;
        }

        if (low.endsWith(".bbl.mybible")
                || low.endsWith(".bbl.twm")
                || low.endsWith(".ont") || low.endsWith(".nt") || low.endsWith(".ot")
                || low.endsWith(".ontx") || low.endsWith(".ntx") || low.endsWith(".otx")
                || low.endsWith(".bblx") || low.endsWith(".bbli")) {
            routeToFolder(file, "modulesBibles", "Bíblia", true, acc);
            return;
        }

        // 3. Comentários
        if (low.endsWith(".cmt.mybible")
                || low.endsWith(".cmt.twm")
                || low.endsWith(".cmtx") || low.endsWith(".cmti")
                || low.endsWith(".commentaries.sqlite3")) {
            routeToFolder(file, "modulesCommentaries", "Comentário", true, acc);
            return;
        }

        // 4. Dicionários / Léxicos
        if (low.endsWith(".dct.mybible")
                || low.endsWith(".dct.twm")
                || low.endsWith(".dctx") || low.endsWith(".dcti")
                || low.endsWith(".dictionary.sqlite3")) {
            routeToFolder(file, "modulesDictionaries", "Dicionário", true, acc);
            return;
        }

        // 5. Livros da Biblioteca (PDF, EPUB e demais e-books)
        if (low.endsWith(".pdf")
                || low.endsWith(".epub")
                || low.endsWith(".mobi")
                || low.endsWith(".azw3")
                || low.endsWith(".fb2")
                || low.endsWith(".djvu")) {
            routeToFolder(file, "modulesLibrary", low.endsWith(".pdf") ? "Livro PDF" : "Livro Digital", false, acc);
            return;
        }

        // 6. Mapas e dados geográficos
        if (low.endsWith(".map.mybible")
                || low.endsWith(".mbtiles")
                || low.endsWith(".geojson")
                || low.endsWith(".kml")
                || low.endsWith(".kmz")
                || low.endsWith(".gpx")) {
            routeToFolder(file, "modulesMaps", "Mapa / Geografia", true, acc);
            return;
        }

        // 7. Livros/devocionais MySword, theWord e e-Sword
        if (low.endsWith(".bok.mybible")
                || low.endsWith(".dev.mybible")
                || low.endsWith(".gbk.twm")
                || low.endsWith(".refx")
                || low.endsWith(".topx")
                || low.endsWith(".notx")) {
            routeToFolder(file, "modulesExegesis", "Módulo de Estudo", true, acc);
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
                    "Banco SQLite não reconhecido automaticamente. Use a IA em lote ou escolha a pasta."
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
                    "Arquivo JSON não reconhecido automaticamente. Use a IA em lote ou escolha a pasta."
            );
            return;
        }

        // 10. Arquivos compactados
        if (low.endsWith(".zip") || low.endsWith(".rar") || low.endsWith(".7z")) {
            acc.recordUnrecognized(
                    inboxDir,
                    file,
                    "Arquivo compactado. Extraia em EstudoBiblico/Download para organização automática ou exclua se já extraiu."
            );
            return;
        }

        // 11. Qualquer outro arquivo — nunca apaga automaticamente, entrega para a IA em lote / usuário
        acc.recordUnrecognized(
                inboxDir,
                file,
                "Tipo de arquivo não reconhecido automaticamente. Use a classificação em lote pela IA ou defina o destino."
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
        String extProjectId = "";
        String extDisplayName = "";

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

            if (tables.contains("source_meta")) {
                JSArray metaRows = sqlPool.query(
                        path,
                        "SELECT key, value FROM source_meta WHERE key IN ('project_id', 'display_name')",
                        null
                );
                for (int i = 0; i < metaRows.length(); i++) {
                    JSONObject m = metaRows.optJSONObject(i);
                    if (m == null) continue;
                    String k = m.optString("key", "").trim();
                    String v = m.optString("value", "").trim();
                    if ("project_id".equals(k)) {
                        extProjectId = v;
                    } else if ("display_name".equals(k)) {
                        extDisplayName = v;
                    }
                }
            }
        } catch (Exception ignored) {
            return false;
        } finally {
            sqlPool.closePath(path);
        }

        if (tables.isEmpty()) return false;

        // 1. Bancos linguísticos independentes por autor (CenterBLC, STEPBible, ETCBC, BibCrit, OpenText, OpenScriptures, CHJensen, NuBerea)
        if (!extProjectId.isEmpty()) {
            String extDestKey = AppWorkspaceStorage.resolveExternalDbDestinationKey(extProjectId, low);
            String categoryLabel = !extDisplayName.isEmpty()
                    ? extDisplayName
                    : AppWorkspaceStorage.getFolderLabel(extDestKey);
            routeToFolder(file, extDestKey, categoryLabel, true, acc);
            return true;
        }

        // 2. Banco unificado Clear-Bible (macula_bible.db)
        if (tables.contains("tokens")
                && (tables.contains("syntax_trees")
                || tables.contains("nt_conditionals")
                || tables.contains("speaker_quotations")
                || tables.contains("macula_meta"))) {
            routeToFolder(file, "maculaDbDir", "Base do Texto Original (Clear-Bible)", true, acc);
            return true;
        }

        // 3. Banco de Pessoas / Genealogia
        if (tables.contains("people") && tables.contains("verse") && tables.contains("family_tree")) {
            routeToFolder(file, "peopleDbDir", "Banco de Pessoas", true, acc);
            return true;
        }

        // 4. Módulos MySword / MyBible / SQLite
        if (tables.contains("bible")
                || (tables.contains("verses") && (tables.contains("books") || tables.contains("books_all") || tables.contains("info")))) {
            routeToFolder(file, "modulesBibles", "Bíblia (SQLite)", true, acc);
            return true;
        }
        if (tables.contains("commentary") || tables.contains("commentaries")) {
            routeToFolder(file, "modulesCommentaries", "Comentário (SQLite)", true, acc);
            return true;
        }
        if (tables.contains("dictionary")) {
            routeToFolder(file, "modulesDictionaries", "Dicionário (SQLite)", true, acc);
            return true;
        }
        if (tables.contains("cross_references")) {
            routeToFolder(file, "indicesDbDir", "Referências Cruzadas (SQLite)", false, acc);
            return true;
        }
        if (tables.contains("stories") || tables.contains("subheadings")) {
            routeToFolder(file, "modulesExegesis", "Módulo Auxiliar (SQLite)", true, acc);
            return true;
        }
        if (tables.contains("topics") && tables.contains("content")) {
            if (low.contains("cmt")) {
                routeToFolder(file, "modulesCommentaries", "Comentário (theWord)", true, acc);
            } else if (low.contains("dct") || low.contains("lex") || low.contains("strong")) {
                routeToFolder(file, "modulesDictionaries", "Dicionário (theWord)", true, acc);
            } else {
                routeToFolder(file, "modulesExegesis", "Módulo (theWord)", true, acc);
            }
            return true;
        }
        if (tables.contains("tiles") && tables.contains("metadata")) {
            routeToFolder(file, "modulesMaps", "Mapa MBTiles", true, acc);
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
        // Só módulo volta ao nome canônico; livro/arquivo comum mantém o nome
        // que o usuário deu ("Livro (1).pdf" continua "Livro (1).pdf").
        String canonical = canonicalModuleName(src.getName());
        String destName = isModuleFileName(canonical) ? canonical : src.getName();
        File dst = new File(destDir, destName);
        String originalFromPath = src.getAbsolutePath();
        // D2 (antiga apagada antes de validar a nova): módulo
        // inspecionável é validado na quarentena — em Download, fora do
        // caminho registrado — antes de tocar no destino. Recusado fica
        // em Download com o motivo e a antiga nem é tocada.
        String[] kindFormat = isModuleDestinationKey(destKey)
                ? inspectableKindFormat(canonical) : null;
        if (kindFormat != null) {
            File quarantine = src;
            try {
                if (src.getCanonicalPath().startsWith(destDir.getCanonicalPath() + File.separator)) {
                    // Variante já parada na pasta de destino (pode estar
                    // registrada): sai para a quarentena em Download com
                    // nome único que preserva a extensão canônica.
                    quarantine = uniqueQuarantineFile(canonical);
                    MoveResult toQuarantine = moveFileSafeRetaining(src, quarantine, false, false);
                    quarantine = toQuarantine.target;
                }
            } catch (Exception e) {
                acc.recordError("Não consegui pôr " + src.getName()
                        + " em quarentena para validar; nada foi alterado: " + e.getMessage());
                acc.touchedModules = true;
                return;
            }
            String reason = validateModuleInQuarantine(quarantine, kindFormat, acc.sqlPool);
            if (!reason.isEmpty()) {
                acc.recordError("Módulo novo " + canonical + " recusado na validação ("
                        + reason + "); ele ficou em EstudoBiblico/Download e a versão "
                        + "antiga continua instalada.");
                if (acc.inboxDir != null) {
                    acc.recordUnrecognized(acc.inboxDir, quarantine,
                            "Módulo recusado na validação: " + reason);
                }
                acc.touchedModules = true;
                return;
            }
            src = quarantine;
        }
        // .ebapp baixado sempre substitui o destino: cabeçalho SQLite no
        // destino não prova tabelas/dados, e consumir a cópia nova por ela
        // ser "mais antiga" mantinha módulo recusado no registro para sempre.
        if (overwrite && isModuleFileName(canonical)
                && !canonical.toLowerCase(Locale.ROOT).endsWith(".ebapp")
                && dst.isFile()
                && !dst.getAbsolutePath().equals(src.getAbsolutePath())
                && dst.lastModified() > src.lastModified()
                && dst.length() > 0 && isSqliteFile(dst)) {
            // Já existe cópia mais recente E íntegra instalada. A antiga só
            // é consumida se o conteúdo for byte a byte idêntico; tamanho,
            // data ou cabeçalho SQLite não provam igualdade. Se diferir,
            // preserva a origem em Download para decisão do Fabio, sem
            // regredir o módulo instalado nem destruir a outra cópia.
            if (sameFileContent(src, dst)) {
                src.delete();
                acc.recordMoved(dst.getName(), src.getAbsolutePath(), dst.getAbsolutePath(), destKey, category);
            } else {
                acc.recordError("Cópia diferente de " + src.getName()
                        + " preservada em EstudoBiblico/Download: já existe módulo mais recente instalado e o conteúdo não é idêntico.");
            }
            return;
        }
        boolean moduleDest = isModuleDestinationKey(destKey);
        MoveResult move = moveFileSafeRetaining(src, dst, overwrite, moduleDest && overwrite);
        File moved = move.target;
        acc.recordMoved(moved.getName(), originalFromPath, moved.getAbsolutePath(), destKey, category);
        if (moduleDest && overwrite && (kindFormat != null || move.retained != null)) {
            // Registro no caminho final + abertura conferida fecham no
            // BibleCorePlugin; até lá a cópia retida da antiga fica.
            acc.recordPendingSwap(moved.getName(), moved, move.retained, destKey,
                    kindFormat != null ? kindFormat[0] : "",
                    kindFormat != null ? kindFormat[1] : "");
        }
    }

    private static boolean isModuleDestinationKey(String destKey) {
        return "modulesBibles".equals(destKey)
                || "modulesCommentaries".equals(destKey)
                || "modulesDictionaries".equals(destKey)
                || "modulesApplications".equals(destKey)
                || "modulesExegesis".equals(destKey)
                || "modulesMaps".equals(destKey);
    }

    /**
     * Tipo inspecionável pelo nome canônico: {resourceKind, formatId} ou
     * null para mapa/devocional/theWord/e-Sword/SQLite genérico, que hoje
     * não têm inspeção/registro conferido (D2 protege só a troca).
     */
    private static String[] inspectableKindFormat(String canonicalName) {
        if (canonicalName == null) return null;
        String low = canonicalName.toLowerCase(Locale.ROOT);
        if (low.endsWith(".ebapp")) return new String[]{"application", "eb_app"};
        if (low.endsWith(".dct.mybible")) return new String[]{"dictionary", "mysword_dct"};
        if (low.endsWith(".cmt.mybible")) return new String[]{"commentary", "mysword_cmt"};
        if (low.endsWith(".bok.mybible")) return new String[]{"book", "mysword_bok"};
        if (low.endsWith(".bbl.mybible")) return new String[]{"bible", "mysword_bbl"};
        return null;
    }

    /** "" se válido na quarentena; senão o motivo da recusa em pt-BR. */
    private static String validateModuleInQuarantine(
            File quarantine, String[] kindFormat, SqlReadOnlyPool sqlPool) {
        if (sqlPool == null) {
            return "verificador de módulos indisponível nesta organização";
        }
        try {
            StorageBrowser.Inspection inspection = StorageBrowser.inspectMySwordModuleDetailed(
                    quarantine, kindFormat[0], kindFormat[1], sqlPool);
            if (inspection.values != null) return "";
            return inspection.rejectionReason == null
                    || inspection.rejectionReason.trim().isEmpty()
                    ? "inspeção recusou sem motivo informado"
                    : inspection.rejectionReason.trim();
        } catch (Exception e) {
            return "falha ao validar: " + e.getClass().getSimpleName()
                    + (e.getMessage() == null ? "" : ": " + e.getMessage());
        } finally {
            try {
                sqlPool.closePath(quarantine.getAbsolutePath());
            } catch (Exception ignored) {
            }
        }
    }

    /** Nome único em Download preservando a extensão canônica p/ inspeção. */
    private static File uniqueQuarantineFile(String canonicalName) {
        File inbox = AppWorkspaceStorage.getDownloadInboxDir();
        if (!inbox.exists()) inbox.mkdirs();
        String low = canonicalName.toLowerCase(Locale.ROOT);
        String ext = "";
        for (String compound : COMPOUND_MODULE_EXTENSIONS) {
            if (low.endsWith(compound)) {
                ext = canonicalName.substring(canonicalName.length() - compound.length());
                break;
            }
        }
        if (ext.isEmpty()) {
            int dot = canonicalName.lastIndexOf('.');
            if (dot > 0) ext = canonicalName.substring(dot);
        }
        String stem = canonicalName.substring(0, canonicalName.length() - ext.length());
        for (int i = 0; i < 1000; i++) {
            File cand = new File(inbox, stem + ".gb-quarentena-"
                    + System.nanoTime() + (i == 0 ? "" : "-" + i) + ext);
            if (!cand.exists()) return cand;
        }
        throw new RuntimeException("Não foi possível reservar quarentena para " + canonicalName);
    }

    // =========================================================================
    // UTILITÁRIOS DE SISTEMA DE ARQUIVOS (MOVIMENTAÇÃO SEGURA E LIMPEZA)
    // =========================================================================

    private static boolean sameFileContent(File a, File b) {
        if (a == null || b == null || !a.isFile() || !b.isFile()) return false;
        if (a.length() != b.length()) return false;
        try {
            if (a.getCanonicalPath().equals(b.getCanonicalPath())) return true;
        } catch (Exception ignored) {
            // Segue para comparação de bytes.
        }
        try (InputStream inA = new FileInputStream(a);
             InputStream inB = new FileInputStream(b)) {
            byte[] bufA = new byte[COPY_BUFFER_SIZE];
            byte[] bufB = new byte[COPY_BUFFER_SIZE];
            while (true) {
                int nA = readFully(inA, bufA);
                int nB = readFully(inB, bufB);
                if (nA != nB) return false;
                if (nA == 0) return true;
                for (int i = 0; i < nA; i++) {
                    if (bufA[i] != bufB[i]) return false;
                }
            }
        } catch (Exception e) {
            return false;
        }
    }

    private static int readFully(InputStream in, byte[] buf) throws Exception {
        int total = 0;
        while (total < buf.length) {
            int n = in.read(buf, total, buf.length - total);
            if (n < 0) break;
            total += n;
        }
        return total;
    }

    private static File uniqueSibling(File desired, String marker) {
        File parent = desired.getParentFile();
        String base = desired.getName() + marker;
        for (int i = 0; i < 1000; i++) {
            File cand = new File(parent, base + (i == 0 ? "" : "-" + i));
            if (!cand.exists()) return cand;
        }
        throw new RuntimeException("Não foi possível reservar arquivo temporário para " + desired.getName());
    }

    private static final class MoveResult {
        final File target;
        /** Cópia retida do destino anterior (.gb-old), ou null. */
        final File retained;

        MoveResult(File target, File retained) {
            this.target = target;
            this.retained = retained;
        }
    }

    private static File moveFileSafe(File src, File dst, boolean overwrite) {
        return moveFileSafeRetaining(src, dst, overwrite, false).target;
    }

    /**
     * Como moveFileSafe, mas com retainBackup a cópia .gb-old do destino
     * anterior NÃO é apagada ao instalar: ela fica retida até o chamador
     * conferir registro+abertura da nova (D2) e liberar ou voltar.
     */
    private static MoveResult moveFileSafeRetaining(
            File src, File dst, boolean overwrite, boolean retainBackup) {
        File parent = dst.getParentFile();
        if (parent != null && !parent.exists()) {
            parent.mkdirs();
        }
        try {
            if (src.getCanonicalPath().equals(dst.getCanonicalPath())) {
                return new MoveResult(dst, null);
            }
        } catch (Exception ignored) {
            // Segue pelo fluxo normal.
        }

        File target = dst;
        if (target.exists() && !overwrite) {
            if (target.isFile() && src.isFile() && sameFileContent(src, target)) {
                src.delete();
                return new MoveResult(target, null);
            }
            target = resolveUniqueFile(target);
        }
        if (target.isDirectory()) {
            throw new RuntimeException("Destino é uma pasta e foi preservado: " + target.getAbsolutePath());
        }

        long srcLength = src.length();
        File temp = uniqueSibling(target, ".gb-tmp");
        boolean sourceMovedToTemp = false;
        try {
            if (src.renameTo(temp)) {
                sourceMovedToTemp = true;
            } else {
                try (InputStream in = new FileInputStream(src);
                     OutputStream out = new FileOutputStream(temp)) {
                    byte[] buf = new byte[COPY_BUFFER_SIZE];
                    int n;
                    while ((n = in.read(buf)) > 0) {
                        out.write(buf, 0, n);
                    }
                    out.flush();
                }
            }
            // Destino antigo só é tocado depois que a cópia temporária está
            // completa e conferida em tamanho e conteúdo.
            if (!temp.isFile() || temp.length() != srcLength
                    || (!sourceMovedToTemp && !sameFileContent(src, temp))) {
                throw new RuntimeException("Cópia temporária de " + src.getName() + " não conferiu");
            }

            File backup = null;
            if (target.exists()) {
                backup = uniqueSibling(target, ".gb-old");
                if (!target.renameTo(backup)) {
                    throw new RuntimeException("Não foi possível preservar temporariamente o destino " + target.getAbsolutePath());
                }
            }
            if (!temp.renameTo(target)) {
                if (backup != null && backup.exists() && !target.exists()) {
                    backup.renameTo(target);
                }
                throw new RuntimeException("Não foi possível instalar a cópia conferida em " + target.getAbsolutePath());
            }
            if (!target.isFile() || target.length() != srcLength) {
                target.delete();
                if (backup != null && backup.exists()) backup.renameTo(target);
                throw new RuntimeException("Destino conferido não bate com a origem ao mover " + src.getName());
            }
            File retained = null;
            if (backup != null) {
                if (retainBackup) {
                    retained = backup;
                } else {
                    backup.delete();
                }
            }
            if (!sourceMovedToTemp) src.delete();
            return new MoveResult(target, retained);
        } catch (RuntimeException e) {
            // Se a origem tinha sido renomeada para o temporário, devolve-a.
            if (sourceMovedToTemp && temp.exists() && !src.exists()) {
                File srcParent = src.getParentFile();
                if (srcParent != null && !srcParent.exists()) srcParent.mkdirs();
                temp.renameTo(src);
            } else if (temp.exists()) {
                temp.delete();
            }
            throw e;
        } catch (Exception e) {
            if (temp.exists()) temp.delete();
            throw new RuntimeException("Falha ao mover " + src.getName() + " para "
                    + target.getAbsolutePath() + ": " + e.getMessage()
                    + " (o arquivo continua em " + src.getAbsolutePath() + ")", e);
        }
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

    /** Cabeçalho SQLite ("SQLite format 3") — destino íntegro, não arquivo vazio/danificado. */
    private static boolean isSqliteFile(File file) {
        try (InputStream in = new FileInputStream(file)) {
            byte[] head = new byte[16];
            int n = in.read(head);
            return n == 16 && new String(head, StandardCharsets.US_ASCII).startsWith("SQLite format 3");
        } catch (Exception e) {
            return false;
        }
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

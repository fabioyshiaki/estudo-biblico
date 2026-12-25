package com.fabio.estudobiblico.plugins;

import android.content.ContentValues;
import android.content.Context;
import android.content.SharedPreferences;
import android.os.StatFs;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;

/**
 * Cópia automática dos módulos das pastas externas para a pasta do
 * aplicativo (Fabio, 21/12/2026 às 22:39): "o aplicativo vai fazer
 * uma cópia de todos os módulos das pastas fora da pasta do
 * aplicativo, que eu dei para ele, em segundo plano,
 * automaticamente, somente com uma janela nas notificações com o
 * status; ao final irá usar sempre os recursos da pasta do
 * aplicativo; no caso de módulos duplicados na pasta externa e na
 * pasta do aplicativo, e caso esse módulo esteja somente na pasta
 * externa ainda, usará ele lá. Isso só vale para pastas de Bíblia,
 * comentários e dicionários."
 *
 * Regras desta cópia:
 * - Só Bíblia, Comentários e Dicionários registrados de pastas fora
 *   de EstudoBiblico/Modulos/ (as fontes que o Fabio deu ao
 *   aplicativo). Livro, mapa, aplicação (.ebapp) e Biblioteca de
 *   livros não entram.
 * - Destino: EstudoBiblico/Modulos/Biblias|Comentarios|Dicionarios,
 *   com o mesmo nome de arquivo. Colisão de nome com módulo
 *   diferente ganha sufixo com a abreviação, nunca sobrescreve o
 *   outro módulo.
 * - Nada é apagado nem alterado na pasta externa. Enquanto a cópia
 *   não termina (ou não coube/falhou), o módulo continua sendo
 *   usado lá; registrada a cópia, a preferência de uso é sempre a
 *   da pasta do aplicativo (registro nativo e seletores).
 * - Duplicado já copiado não copia de novo: mesma identidade
 *   (nome-base + abreviação/título internos, como na limpeza de
 *   versões) e mesma versão/tamanho na pasta do aplicativo =
 *   já está lá. Versão mais nova na externa copia e a antiga da
 *   pasta do aplicativo sai pela limpeza de versões (§4.50);
 *   externa mais antiga que a da pasta do aplicativo não regride
 *   nada.
 * - Cópia segura: grava em temporário, confere tamanho e SHA-256
 *   da cópia contra a origem, inspeciona o módulo no destino e só
 *   então registra. Falha no meio não deixa cópia pela metade
 *   registrada nem derruba a que já estava na pasta do aplicativo.
 * - Sem espaço: o que não couber continua na pasta externa e é
 *   relatado na notificação final; os menores seguintes ainda são
 *   tentados.
 * - Rodada repetida sem mudança não faz nada: a assinatura do
 *   registro (módulos externos + cópias na pasta do aplicativo) da
 *   última rodada completa fica guardada e o gatilho só acorda o
 *   serviço quando ela muda.
 *
 * Quem roda isto em segundo plano, com a notificação de status, é
 * ExternalModuleCopyService. Igual no tablet e no celular.
 */
public final class ExternalModuleCopier {

    private ExternalModuleCopier() {
    }

    private static final String PREFS_NAME = "estudo_biblico_external_copy";
    private static final String KEY_LAST_SIGNATURE = "last_completed_signature";
    // Margem livre mantida no armazenamento depois de cada cópia.
    private static final long FREE_SPACE_MARGIN_BYTES = 256L * 1024L * 1024L;
    private static final int COPY_BUFFER_BYTES = 256 * 1024;

    public interface Progress {
        void onProgress(String detail, int done, int total);
    }

    public static final class Result {
        public int totalExternal = 0;
        public int copied = 0;
        public int alreadyThere = 0;
        public int skippedOlder = 0;
        public int failed = 0;
        public int noSpace = 0;
        public int unavailable = 0;
        public long bytesCopied = 0L;
        public boolean changedRegistry = false;
        public final List<String> failedNames = new ArrayList<>();

        public int pendingLeft() {
            return failed + noSpace + unavailable;
        }
    }

    private static final class Row {
        long id;
        String path;
        String fileName;
        String kind;
        String formatId;
        String title;
        String abbr;
        boolean favorite;
        long fileSize;
        long lastModified;
        String contentHash;
        ModuleVersionCleanup.Item item;
        File file;
    }

    private static boolean isCopyableKind(String kind) {
        return "bible".equals(kind)
                || "commentary".equals(kind)
                || "dictionary".equals(kind);
    }

    private static String destinationKeyForKind(String kind) {
        if ("commentary".equals(kind)) return "modulesCommentaries";
        if ("dictionary".equals(kind)) return "modulesDictionaries";
        return "modulesBibles";
    }

    private static String formatIdForKind(String kind) {
        if ("commentary".equals(kind)) return "mysword_cmt";
        if ("dictionary".equals(kind)) return "mysword_dct";
        return "mysword_bbl";
    }

    private static int kindOrder(String kind) {
        if ("bible".equals(kind)) return 0;
        if ("commentary".equals(kind)) return 1;
        return 2;
    }

    /** Pasta de módulos do aplicativo (interna), caminho canônico. */
    static File appModulesDir() {
        return AppWorkspaceStorage.getSubfolder("modules");
    }

    static boolean isInsideAppModulesDir(String path) {
        if (path == null || path.trim().isEmpty()) return false;
        try {
            String dir = appModulesDir().getCanonicalPath();
            String file = new File(path.trim()).getCanonicalPath();
            return file.startsWith(dir + File.separator);
        } catch (Exception e) {
            String normalized = path.replace('\\', '/').toLowerCase(Locale.ROOT);
            return normalized.contains("/storage/emulated/0/estudobiblico/modulos/");
        }
    }

    private static List<Row> loadRows(SourceRegistryDb registryDb) {
        List<Row> rows = new ArrayList<>();
        JSArray arr = registryDb.listAllModuleRecords();
        for (int i = 0; i < arr.length(); i++) {
            JSObject obj;
            try {
                obj = JSObject.fromJSONObject(arr.getJSONObject(i));
            } catch (Exception e) {
                continue;
            }
            Row row = new Row();
            row.id = obj.optLong("id", -1);
            row.path = obj.optString("path", "");
            row.fileName = obj.optString("fileName", "");
            row.kind = obj.optString("resourceKind", "");
            row.formatId = obj.optString("formatId", "");
            row.title = obj.optString("title", "");
            row.abbr = obj.optString("abbr", "");
            row.favorite = obj.optBoolean("isFavorite", false);
            row.fileSize = obj.optLong("fileSize", 0);
            row.lastModified = obj.optLong("lastModified", 0);
            row.contentHash = obj.optString("contentHash", "");
            if (row.path == null || row.path.trim().isEmpty()) continue;
            if (row.fileName == null || row.fileName.trim().isEmpty()) {
                row.fileName = new File(row.path).getName();
            }
            row.file = new File(row.path);
            row.item = toCleanupItem(row);
            rows.add(row);
        }
        return rows;
    }

    private static ModuleVersionCleanup.Item toCleanupItem(Row row) {
        ModuleVersionCleanup.ParsedName parsed =
                ModuleVersionCleanup.parseModuleFileName(row.fileName);
        if (parsed == null || parsed.base.isEmpty()) return null;
        ModuleVersionCleanup.Item item = new ModuleVersionCleanup.Item();
        item.id = row.id;
        item.path = row.path;
        item.fileName = row.fileName;
        item.kind = row.kind;
        item.abbrNorm = ModuleVersionCleanup.normalizeIdentity(row.abbr);
        item.titleNorm = ModuleVersionCleanup.titleNormOf(row.title);
        item.titleCoreNorm = ModuleVersionCleanup.titleCoreOf(row.title);
        item.titleTokens = new java.util.HashSet<>(
                ModuleVersionCleanup.tokenize(row.title));
        item.favorite = row.favorite;
        item.lastModified = row.lastModified;
        item.fileSize = row.fileSize;
        item.parsed = parsed;
        return item;
    }

    /**
     * Assinatura barata do que a cópia enxerga: módulos de Bíblia/
     * Comentário/Dicionário registrados (externos e cópias na pasta
     * do aplicativo), com tamanho, data e existência em disco. Sem
     * mudança desde a última rodada completa, o gatilho não acorda
     * o serviço nem mostra notificação à toa a cada abertura.
     */
    public static String registrySignature(SourceRegistryDb registryDb) {
        try {
            List<String> parts = new ArrayList<>();
            for (Row row : loadRows(registryDb)) {
                if (!isCopyableKind(row.kind)) continue;
                boolean exists = row.file.isFile();
                parts.add(row.kind + "|" + row.path + "|" + row.fileSize
                        + "|" + row.lastModified + "|" + (exists ? 1 : 0));
            }
            Collections.sort(parts);
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            for (String part : parts) {
                digest.update(part.getBytes(java.nio.charset.StandardCharsets.UTF_8));
                digest.update((byte) '\n');
            }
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

    /** Há módulo externo esperando cópia (ou mudança desde a última rodada)? */
    public static boolean needsRun(Context context, SourceRegistryDb registryDb) {
        if (context == null || registryDb == null) return false;
        boolean hasExternal = false;
        for (Row row : loadRows(registryDb)) {
            if (isCopyableKind(row.kind) && !isInsideAppModulesDir(row.path)) {
                hasExternal = true;
                break;
            }
        }
        if (!hasExternal) return false;
        String signature = registrySignature(registryDb);
        if (signature.isEmpty()) return true;
        String last = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
                .getString(KEY_LAST_SIGNATURE, "");
        return !signature.equals(last);
    }

    private static void saveCompletedSignature(Context context, SourceRegistryDb registryDb) {
        try {
            String signature = registrySignature(registryDb);
            if (signature.isEmpty()) return;
            SharedPreferences prefs =
                    context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
            prefs.edit().putString(KEY_LAST_SIGNATURE, signature).apply();
        } catch (Exception ignored) {
        }
    }

    /**
     * Roda a cópia inteira na thread de quem chamou (o serviço).
     * Nunca apaga nada da pasta externa; falha de um módulo não
     * para os demais e é relatada no resultado.
     */
    public static Result run(
            Context context,
            SourceRegistryDb registryDb,
            SqlReadOnlyPool sqlPool,
            Progress progress
    ) {
        Result result = new Result();
        try {
            AppWorkspaceStorage.ensureWorkspaceTree();
            List<Row> rows = loadRows(registryDb);
            List<Row> external = new ArrayList<>();
            List<Row> appCopies = new ArrayList<>();
            for (Row row : rows) {
                if (!isCopyableKind(row.kind) || row.item == null) continue;
                if (isInsideAppModulesDir(row.path)) {
                    appCopies.add(row);
                } else {
                    external.add(row);
                }
            }
            // Bíblia, depois Comentários, depois Dicionários; dentro
            // de cada tipo, nome em ordem pt-BR. Contagem real do
            // começo ao fim: total é o de módulos externos conferidos.
            Collections.sort(external, new Comparator<Row>() {
                @Override
                public int compare(Row a, Row b) {
                    int byKind = Integer.compare(kindOrder(a.kind), kindOrder(b.kind));
                    if (byKind != 0) return byKind;
                    return PtTextOrder.compare(a.fileName, b.fileName);
                }
            });
            result.totalExternal = external.size();

            int done = 0;
            for (Row source : external) {
                if (progress != null) {
                    progress.onProgress(
                            source.fileName, done, result.totalExternal);
                }
                copyOne(registryDb, sqlPool, source, appCopies, result);
                done++;
                if (progress != null) {
                    progress.onProgress(
                            "Conferindo módulos das pastas externas",
                            done, result.totalExternal);
                }
            }

            if (result.copied > 0) {
                // Versão nova copiada derruba a antiga da pasta do
                // aplicativo (só a mais nova fica, §4.50).
                ModuleVersionCleanup.cleanupOldVersions(registryDb, sqlPool);
                result.changedRegistry = true;
            }
            if (result.pendingLeft() == 0) {
                saveCompletedSignature(context, registryDb);
            }
        } catch (Exception e) {
            result.failed++;
            if (result.failedNames.size() < 40) {
                result.failedNames.add("cópia interrompida: "
                        + e.getClass().getSimpleName());
            }
        }
        return result;
    }

    private static void copyOne(
            SourceRegistryDb registryDb,
            SqlReadOnlyPool sqlPool,
            Row source,
            List<Row> appCopies,
            Result result
    ) {
        try {
            boolean sourcePresent = source.file.isFile() && source.file.canRead()
                    && source.file.length() > 0;
            // Origem ausente (cartão desligado): tamanho/data do
            // registro ainda provam que a cópia já está no
            // aplicativo; sem cópia suficiente, fica pendente.
            long sourceSize = sourcePresent ? source.file.length() : source.fileSize;
            long sourceModified = sourcePresent
                    ? source.file.lastModified() : source.lastModified;

            Row bestApp = bestAppCopy(source, appCopies);
            if (bestApp != null) {
                int byVersion = ModuleVersionCleanup.compareVersions(
                        source.item.parsed.version, bestApp.item.parsed.version);
                if (byVersion < 0) {
                    // A pasta do aplicativo já tem versão mais nova;
                    // a externa antiga não regride nada.
                    result.skippedOlder++;
                    return;
                }
                if (byVersion == 0 && bestApp.file.isFile()
                        && bestApp.file.length() == sourceSize) {
                    if (bestApp.file.lastModified() == sourceModified
                            || (sourcePresent
                                    && sameContent(registryDb, source, bestApp))) {
                        result.alreadyThere++;
                        transferFavorite(registryDb, source, bestApp);
                        return;
                    }
                    if (sourceModified <= bestApp.file.lastModified()) {
                        // Mesmo tamanho, conteúdo diferente e a cópia
                        // do aplicativo é a mais recente: ela fica.
                        result.alreadyThere++;
                        return;
                    }
                    // Mesmo tamanho/versão, externa mais recente:
                    // atualiza a cópia no mesmo caminho abaixo.
                } else if (byVersion == 0 && bestApp.file.isFile()
                        && sourceModified <= bestApp.file.lastModified()) {
                    // Mesma versão, tamanho diferente, cópia do
                    // aplicativo mais recente: ela é a atual.
                    result.alreadyThere++;
                    return;
                }
            }

            if (!sourcePresent) {
                // Pasta externa desligada/ausente e ainda sem cópia
                // suficiente: continua registrado, usado lá quando
                // ela voltar, e a cópia é tentada de novo depois.
                result.unavailable++;
                return;
            }

            File destDir = AppWorkspaceStorage.getSubfolder(
                    destinationKeyForKind(source.kind));
            if (!destDir.exists() && !destDir.mkdirs() && !destDir.isDirectory()) {
                result.failed++;
                addFailedName(result, source.fileName);
                return;
            }
            if (!hasFreeSpace(destDir, sourceSize)) {
                result.noSpace++;
                addFailedName(result, source.fileName);
                return;
            }

            File dest = resolveDestination(source, destDir, bestApp, sqlPool);
            if (dest == null) {
                result.failed++;
                addFailedName(result, source.fileName);
                return;
            }
            // Atualização no mesmo caminho da cópia que já existe:
            // o arquivo antigo só sai depois de a cópia nova estar
            // conferida e inspecionada (backup temporário ao lado).
            boolean replacing = dest.isFile();
            File backup = null;
            File part = new File(destDir,
                    "." + dest.getName() + ".gb-part-" + System.nanoTime());
            String sourceHash = copyFileWithHash(source.file, part);
            if (sourceHash.isEmpty() || part.length() != sourceSize) {
                deleteQuietly(part);
                result.failed++;
                addFailedName(result, source.fileName);
                return;
            }
            if (replacing) {
                backup = new File(destDir,
                        "." + dest.getName() + ".gb-old-" + System.nanoTime());
                if (sqlPool != null) sqlPool.closePath(dest.getAbsolutePath());
                if (!dest.renameTo(backup)) {
                    deleteQuietly(part);
                    result.failed++;
                    addFailedName(result, source.fileName);
                    return;
                }
            }
            if (!part.renameTo(dest)) {
                deleteQuietly(part);
                restoreBackup(backup, dest);
                result.failed++;
                addFailedName(result, source.fileName);
                return;
            }
            // Confere a cópia byte a byte (SHA-256) e inspeciona o
            // módulo no destino antes de registrar: cópia ruim não
            // entra no registro nem derruba a anterior.
            String destHash = StorageBrowser.contentHashSha256(dest);
            ContentValues meta = sourceHash.equals(destHash)
                    ? StorageBrowser.inspectMySwordModule(
                            dest, source.kind, formatIdForKind(source.kind), sqlPool)
                    : null;
            if (meta == null || !isCopyableKind(meta.getAsString("resource_kind"))) {
                if (sqlPool != null) sqlPool.closePath(dest.getAbsolutePath());
                deleteQuietly(dest);
                restoreBackup(backup, dest);
                result.failed++;
                addFailedName(result, source.fileName);
                return;
            }
            deleteQuietly(backup);
            dest.setLastModified(sourceModified);
            meta.put("file_size", dest.length());
            meta.put("last_modified", dest.lastModified());
            meta.put("content_hash", sourceHash);
            if (source.favorite) meta.put("is_favorite", 1);
            registerAppCopy(registryDb, meta);
            if (source.favorite) {
                // A sincronização incremental preserva o favorito
                // anterior do caminho; o da origem externa vence.
                registryDb.setModuleFavoriteByPath(dest.getAbsolutePath(), true);
            }
            if (sqlPool != null) sqlPool.closePath(dest.getAbsolutePath());

            result.copied++;
            result.bytesCopied += sourceSize;
            result.changedRegistry = true;
            // A cópia nova entra no índice da rodada: duplicado
            // externo seguinte do mesmo módulo já a enxerga.
            Row copiedRow = rowFromMeta(meta, source);
            appCopies.add(copiedRow);
        } catch (Exception e) {
            result.failed++;
            addFailedName(result, source.fileName);
        }
    }

    /**
     * Melhor cópia do mesmo módulo já na pasta do aplicativo:
     * identidade conferida (mesma regra da limpeza de versões) e
     * arquivo presente; entre elas, a maior versão.
     */
    private static Row bestAppCopy(Row source, List<Row> appCopies) {
        Row best = null;
        for (Row candidate : appCopies) {
            if (candidate.item == null) continue;
            if (!ModuleVersionCleanup.sameModuleIdentity(source.item, candidate.item)) {
                continue;
            }
            if (!candidate.file.isFile() || candidate.file.length() <= 0) continue;
            if (best == null
                    || ModuleVersionCleanup.compareVersions(
                            candidate.item.parsed.version, best.item.parsed.version) > 0
                    || (ModuleVersionCleanup.compareVersions(
                            candidate.item.parsed.version, best.item.parsed.version) == 0
                            && candidate.file.lastModified() > best.file.lastModified())) {
                best = candidate;
            }
        }
        return best;
    }

    /**
     * Destino da cópia: mesmo nome na pasta do tipo. Nome ocupado
     * por módulo diferente ganha sufixo com a abreviação (e número,
     * se preciso) — nunca sobrescreve módulo de outro. Nome ocupado
     * pelo mesmo módulo é a atualização no mesmo caminho.
     */
    private static File resolveDestination(
            Row source, File destDir, Row bestApp, SqlReadOnlyPool sqlPool) {
        List<String> candidateNames = new ArrayList<>();
        candidateNames.add(source.fileName);
        String abbrSuffix = sanitizeForFileName(source.abbr);
        if (!abbrSuffix.isEmpty()) {
            candidateNames.add(insertBeforeExtension(source.fileName, "__" + abbrSuffix));
            for (int i = 2; i <= 9; i++) {
                candidateNames.add(insertBeforeExtension(
                        source.fileName, "__" + abbrSuffix + "__" + i));
            }
        }
        for (String name : candidateNames) {
            File candidate = new File(destDir, name);
            if (!candidate.exists()) return candidate;
            if (bestApp != null
                    && candidate.getAbsolutePath().equals(bestApp.file.getAbsolutePath())) {
                return candidate;
            }
            // Arquivo já no destino sem registro correspondente:
            // se é o mesmo módulo, é a cópia dele (atualiza/registra
            // no mesmo caminho); se é outro módulo, tenta o próximo
            // nome sem tocar nele.
            ContentValues meta = StorageBrowser.inspectMySwordModule(
                    candidate, source.kind, formatIdForKind(source.kind), sqlPool);
            if (meta != null) {
                Row existing = rowFromMeta(meta, null);
                if (existing.item != null
                        && ModuleVersionCleanup.sameModuleIdentity(source.item, existing.item)) {
                    return candidate;
                }
            }
        }
        return null;
    }

    private static Row rowFromMeta(ContentValues meta, Row fallback) {
        Row row = new Row();
        row.id = -1;
        row.path = meta.getAsString("path");
        row.fileName = meta.getAsString("file_name");
        row.kind = meta.getAsString("resource_kind");
        row.formatId = meta.getAsString("format_id");
        row.title = meta.getAsString("title");
        row.abbr = meta.getAsString("abbr");
        Integer favorite = meta.getAsInteger("is_favorite");
        row.favorite = favorite != null && favorite == 1;
        Long size = meta.getAsLong("file_size");
        row.fileSize = size == null ? 0 : size;
        Long modified = meta.getAsLong("last_modified");
        row.lastModified = modified == null ? 0 : modified;
        row.contentHash = meta.getAsString("content_hash");
        if (row.path == null && fallback != null) row.path = fallback.path;
        if (row.fileName == null && fallback != null) row.fileName = fallback.fileName;
        if (row.kind == null && fallback != null) row.kind = fallback.kind;
        row.file = new File(row.path == null ? "" : row.path);
        row.item = toCleanupItem(row);
        return row;
    }

    /**
     * Registra a cópia na fonte da pasta de módulos do aplicativo
     * (a mesma de syncWorkspaceModulesSource), sem apagar o
     * registro dos demais módulos dela.
     */
    private static void registerAppCopy(SourceRegistryDb registryDb, ContentValues meta) {
        File modulesDir = appModulesDir();
        long sourceId = registryDb.upsertSource(
                modulesDir.getAbsolutePath(),
                "folder",
                true,
                "mixed",
                "mysword_all",
                "EstudoBiblico/Modulos"
        );
        Set<String> keepPaths = new HashSet<>(
                registryDb.getModulesStatForSource(sourceId).keySet());
        List<ContentValues> fresh = new ArrayList<>();
        fresh.add(meta);
        registryDb.applySourceIncrementalSync(sourceId, keepPaths, fresh);
    }

    private static void transferFavorite(
            SourceRegistryDb registryDb, Row source, Row appCopy) {
        if (!source.favorite || appCopy.favorite) return;
        try {
            registryDb.setModuleFavoriteByPath(appCopy.path, true);
            appCopy.favorite = true;
        } catch (Exception ignored) {
            // Favorito é conveniência; a cópia já está garantida.
        }
    }

    private static boolean sameContent(
            SourceRegistryDb registryDb, Row a, Row b) {
        String hashA = trustedOrComputedHash(registryDb, a);
        String hashB = trustedOrComputedHash(registryDb, b);
        return !hashA.isEmpty() && hashA.equals(hashB);
    }

    /**
     * Hash guardado no registro só vale se o arquivo em disco ainda
     * é o registrado (mesmo tamanho e data); calculado agora, fica
     * guardado para a próxima rodada não reler o arquivo inteiro.
     */
    private static String trustedOrComputedHash(SourceRegistryDb registryDb, Row row) {
        String stored = row.contentHash == null ? "" : row.contentHash;
        if (!stored.isEmpty()
                && row.file.length() == row.fileSize
                && row.file.lastModified() == row.lastModified) {
            return stored;
        }
        String computed = StorageBrowser.contentHashSha256(row.file);
        if (!computed.isEmpty()) {
            row.contentHash = computed;
            registryDb.updateContentHash(
                    row.path, computed, row.file.length(), row.file.lastModified());
        }
        return computed;
    }

    private static boolean hasFreeSpace(File destDir, long neededBytes) {
        try {
            StatFs stat = new StatFs(destDir.getAbsolutePath());
            long free = stat.getAvailableBytes();
            return free >= neededBytes + FREE_SPACE_MARGIN_BYTES;
        } catch (Exception e) {
            // Sem medir, tenta copiar: falha de espaço vira relato
            // do módulo, sem travar a rodada inteira.
            return true;
        }
    }

    /** Copia em fluxo calculando o SHA-256 da origem; "" se falhar. */
    private static String copyFileWithHash(File source, File part) {
        long expected = source.length();
        long written = 0;
        try (InputStream in = new FileInputStream(source);
             FileOutputStream out = new FileOutputStream(part)) {
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            byte[] buffer = new byte[COPY_BUFFER_BYTES];
            int n;
            while ((n = in.read(buffer)) >= 0) {
                if (n == 0) continue;
                digest.update(buffer, 0, n);
                out.write(buffer, 0, n);
                written += n;
            }
            out.flush();
            out.getFD().sync();
            if (written != expected) return "";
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

    private static void restoreBackup(File backup, File dest) {
        if (backup == null || !backup.exists() || dest.exists()) return;
        backup.renameTo(dest);
    }

    private static void deleteQuietly(File file) {
        if (file == null) return;
        try {
            if (file.exists() && !file.isDirectory()) file.delete();
        } catch (Exception ignored) {
        }
    }

    private static void addFailedName(Result result, String fileName) {
        if (result.failedNames.size() < 40 && fileName != null) {
            result.failedNames.add(fileName);
        }
    }

    private static String sanitizeForFileName(String value) {
        if (value == null) return "";
        String cleaned = value.trim().replaceAll("[^A-Za-z0-9]+", "");
        return cleaned.length() > 24 ? cleaned.substring(0, 24) : cleaned;
    }

    /** "Nome_v1.2.cmt.mybible" + "__ABBR" -> "Nome_v1.2__ABBR.cmt.mybible". */
    private static String insertBeforeExtension(String fileName, String suffix) {
        String lower = fileName.toLowerCase(Locale.ROOT);
        String[] extensions = {
                ".bbl.mybible", ".cmt.mybible", ".dct.mybible",
                ".bok.mybible", ".mybible"
        };
        for (String ext : extensions) {
            if (lower.endsWith(ext)) {
                return fileName.substring(0, fileName.length() - ext.length())
                        + suffix + ext;
            }
        }
        int dot = fileName.lastIndexOf('.');
        if (dot > 0) {
            return fileName.substring(0, dot) + suffix + fileName.substring(dot);
        }
        return fileName + suffix;
    }
}

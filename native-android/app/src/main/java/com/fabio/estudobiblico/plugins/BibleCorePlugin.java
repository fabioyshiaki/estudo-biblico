package com.fabio.estudobiblico.plugins;

import android.Manifest;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.DocumentsContract;
import android.provider.Settings;
import android.util.Log;

import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;
import androidx.core.content.FileProvider;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStreamWriter;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.ThreadPoolExecutor;
import java.util.concurrent.TimeUnit;

@CapacitorPlugin(name = "BibleCore")
public class BibleCorePlugin extends Plugin {

    private static final int REQ_READ_STORAGE = 4101;
    private static final int MAX_SQL_CONNECTIONS = 14;
    private static final String PEOPLE_PREFS_NAME = "estudo_biblico_people_prefs";
    private static final String KEY_PEOPLE_DB_PATH = "people_db_path";
    private static final String MACULA_PREFS_NAME = "estudo_biblico_macula_prefs";
    private static final String KEY_MACULA_DB_PATH = "macula_db_path";

    private ExecutorService executor;
    private ExecutorService indexExecutor;
    private ExecutorService dictIndexExecutor;
    private SqlReadOnlyPool sqlPool;
    private SourceRegistryDb registryDb;
    private CommentaryIndexDb commentaryIndexDb;
    private DictionaryIndexDb dictionaryIndexDb;
    private NativeTtsEngine ttsEngine;

    private volatile String validatedPeoplePath = "";
    private volatile long validatedPeopleLastModified = -1L;
    private volatile long validatedPeopleSizeBytes = -1L;

    private volatile String validatedMaculaPath = "";
    private volatile long validatedMaculaLastModified = -1L;
    private volatile long validatedMaculaSizeBytes = -1L;

    // Cache de assinatura (lastModified:sizeBytes) dos bancos linguísticos externos em EstudoBiblico/Bancos/
    private final ConcurrentHashMap<String, String> validatedExternalDbs = new ConcurrentHashMap<>();

    private volatile boolean workspaceBootstrapped = false;

    // Instância viva para o serviço de cópia dos módulos externos
    // avisar a tela quando a cópia termina (a lista troca para os
    // recursos da pasta do aplicativo sem esperar reabrir).
    private static volatile BibleCorePlugin activeInstance = null;

    // Resultado real da última sincronização de Aplicações (.ebapp): quantos
    // arquivos da pasta entraram no registro e quais foram recusados. Sem
    // isto, "módulos atualizados" era afirmado mesmo com 0 registrados
    // (defeito real de 18/12/2026).
    private volatile int lastApplicationsRegisteredCount = 0;
    private volatile String lastApplicationsRejectedNames = "";

    @Override
    public void load() {
        activeInstance = this;
        executor = Executors.newFixedThreadPool(4);
        indexExecutor = Executors.newSingleThreadExecutor();
        dictIndexExecutor = Executors.newSingleThreadExecutor();
        // Threads ociosas morrem em 60s (25/12/2026): sem isso as 6
        // threads ficam residentes no processo parado em segundo
        // plano depois do primeiro uso.
        for (ExecutorService pool : new ExecutorService[] {
                executor, indexExecutor, dictIndexExecutor }) {
            if (pool instanceof ThreadPoolExecutor) {
                ThreadPoolExecutor tpe = (ThreadPoolExecutor) pool;
                tpe.setKeepAliveTime(60L, TimeUnit.SECONDS);
                tpe.allowCoreThreadTimeOut(true);
            }
        }
        sqlPool = new SqlReadOnlyPool(MAX_SQL_CONNECTIONS);
        registryDb = new SourceRegistryDb(getContext());
        commentaryIndexDb = new CommentaryIndexDb(getContext());
        dictionaryIndexDb = new DictionaryIndexDb(getContext());
        ttsEngine = new NativeTtsEngine(getContext(), new NativeTtsEngine.EventCallback() {
            @Override
            public void onUtteranceDone(String utteranceId) {
                JSObject data = new JSObject();
                data.put("utteranceId", utteranceId != null ? utteranceId : "");
                notifyListeners("ttsDone", data);
            }

            @Override
            public void onUtteranceError(String utteranceId, String message) {
                JSObject data = new JSObject();
                data.put("utteranceId", utteranceId != null ? utteranceId : "");
                data.put("message", message != null ? message : "");
                notifyListeners("ttsError", data);
            }
        });
        ensureWorkspaceBootstrappedAsync();
    }

    @Override
    protected void handleOnStop() {
        super.handleOnStop();
        if (sqlPool != null) {
            sqlPool.closeAll();
        }
    }

    @Override
    protected void handleOnDestroy() {
        super.handleOnDestroy();
        if (sqlPool != null) {
            sqlPool.closeAll();
        }
        if (executor != null) {
            executor.shutdownNow();
        }
        if (indexExecutor != null) {
            indexExecutor.shutdownNow();
        }
        if (dictIndexExecutor != null) {
            dictIndexExecutor.shutdownNow();
        }
        if (registryDb != null) {
            registryDb.close();
        }
        if (commentaryIndexDb != null) {
            commentaryIndexDb.close();
        }
        if (dictionaryIndexDb != null) {
            dictionaryIndexDb.close();
        }
        if (ttsEngine != null) {
            ttsEngine.shutdown();
            ttsEngine = null;
        }
    }

    @PluginMethod
    public void checkStoragePermission(PluginCall call) {
        boolean granted = hasStorageAccess();
        if (granted) {
            ensureWorkspaceBootstrappedAsync();
        }
        JSObject ret = new JSObject();
        ret.put("granted", granted);
        ret.put("sdkInt", Build.VERSION.SDK_INT);
        call.resolve(ret);
    }

    @PluginMethod
    public void requestStoragePermission(PluginCall call) {
        if (hasStorageAccess()) {
            ensureWorkspaceBootstrappedAsync();
            JSObject ret = new JSObject();
            ret.put("granted", true);
            call.resolve(ret);
            return;
        }

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            try {
                Intent intent = new Intent(Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION);
                intent.setData(Uri.parse("package:" + getContext().getPackageName()));
                getActivity().startActivity(intent);
            } catch (Exception e) {
                Intent fallback = new Intent(Settings.ACTION_MANAGE_ALL_FILES_ACCESS_PERMISSION);
                getActivity().startActivity(fallback);
            }
        } else {
            ActivityCompat.requestPermissions(
                    getActivity(),
                    new String[]{Manifest.permission.READ_EXTERNAL_STORAGE},
                    REQ_READ_STORAGE
            );
        }

        JSObject ret = new JSObject();
        ret.put("requested", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void ensureWorkspaceFolders(PluginCall call) {
        if (!hasStorageAccess()) {
            JSObject ret = new JSObject();
            ret.put("ok", false);
            ret.put("permissionRequired", true);
            ret.put("rootPath", AppWorkspaceStorage.getRootDir().getAbsolutePath());
            ret.put("downloadInboxPath", AppWorkspaceStorage.getDownloadInboxDir().getAbsolutePath());
            call.resolve(ret);
            return;
        }

        executor.execute(() -> {
            try {
                JSObject ret = AppWorkspaceStorage.ensureWorkspaceTree();
                if (ret.optBoolean("ok", false)) {
                    workspaceBootstrapped = true;
                }
                call.resolve(ret);
            } catch (Exception e) {
                call.reject(userFacingReject(e, "Não foi possível criar as pastas em EstudoBiblico."));
            }
        });
    }

    @PluginMethod
    public void inspectClearBibleWorkspace(PluginCall call) {
        if (!hasStorageAccess()) {
            JSObject ret = new JSObject();
            ret.put("ok", false);
            ret.put("permissionRequired", true);
            ret.put("rootPath", AppWorkspaceStorage.getRootDir().getAbsolutePath());
            ret.put("downloadInboxPath", AppWorkspaceStorage.getDownloadInboxDir().getAbsolutePath());
            ret.put("items", new JSArray());
            call.resolve(ret);
            return;
        }

        executor.execute(() -> {
            try {
                JSObject ret = AppWorkspaceStorage.inspectClearBibleWorkspace(readSavedMaculaPath());
                workspaceBootstrapped = true;
                call.resolve(ret);
            } catch (Exception e) {
                call.reject("Erro ao inspecionar arquivos Clear-Bible: " + e.getMessage());
            }
        });
    }

    @PluginMethod
    public void processDownloadInbox(PluginCall call) {
        if (!hasStorageAccess()) {
            JSObject ret = new JSObject();
            ret.put("ok", false);
            ret.put("permissionRequired", true);
            ret.put("inboxPath", AppWorkspaceStorage.getDownloadInboxDir().getAbsolutePath());
            ret.put("movedCount", 0);
            ret.put("deletedRepoFilesCount", 0);
            ret.put("unrecognizedCount", 0);
            ret.put("hasChanges", false);
            ret.put("needsUserAttention", false);
            ret.put("moved", new JSArray());
            ret.put("unrecognized", new JSArray());
            ret.put("destinations", AppWorkspaceStorage.getDestinationChoices());
            call.resolve(ret);
            return;
        }

        executor.execute(() -> {
            try {
                AppWorkspaceStorage.ensureWorkspaceTree();

                // 1. Converte automaticamente Bíblias JSON/C (Pastoral, Aparecida, Ave Maria, bible_data.c)
                //    para módulos MySword (.bbl.mybible) dentro de EstudoBiblico/Modulos/Biblias/
                File downloadDir = AppWorkspaceStorage.getDownloadInboxDir();
                File modulesDir = AppWorkspaceStorage.getSubfolder("modules");
                File destBiblesDir = AppWorkspaceStorage.getSubfolder("modulesBibles");
                if (destBiblesDir == null
                        || modulesDir == null
                        || !destBiblesDir.getAbsolutePath().startsWith(modulesDir.getAbsolutePath())) {
                    destBiblesDir = new File(
                            modulesDir != null ? modulesDir : new File(AppWorkspaceStorage.getRootDir(), "Modulos"),
                            "Biblias"
                    );
                }
                File backupsDir = AppWorkspaceStorage.getSubfolder("backups");
                if (backupsDir == null || backupsDir.equals(AppWorkspaceStorage.getRootDir())) {
                    backupsDir = new File(AppWorkspaceStorage.getRootDir(), "Backups");
                }

                JSObject convSummary = BibleJsonToMySwordConverter.convertInboxBibles(
                        downloadDir,
                        destBiblesDir,
                        backupsDir
                );

                // 2. Executa o organizador padrão para os demais arquivos em EstudoBiblico/Download/
                JSObject result = DownloadInboxOrganizer.processInbox(sqlPool);
                if (result == null) {
                    result = new JSObject();
                }
                workspaceBootstrapped = true;

                // 3. Mescla as Bíblias convertidas no resultado e dispara a sincronização de módulos
                mergeConvertedBiblesIntoInboxResult(result, convSummary);

                applyPostInboxHooks(result);
                call.resolve(result);
            } catch (Exception e) {
                call.reject("Erro ao organizar pasta EstudoBiblico/Download: " + e.getMessage());
            }
        });
    }

    @PluginMethod
    public void moveDownloadInboxItem(PluginCall call) {
        String sourcePath = call.getString("path", "");
        String destinationKey = call.getString("destinationKey", "");

        if (sourcePath == null || sourcePath.trim().isEmpty()) {
            call.reject("Informe o caminho do arquivo em EstudoBiblico/Download.");
            return;
        }
        if (destinationKey == null || destinationKey.trim().isEmpty()) {
            call.reject("Informe a pasta de destino.");
            return;
        }

        executor.execute(() -> {
            try {
                if (!hasStorageAccess()) {
                    call.reject("Permissão de acesso aos arquivos não concedida.");
                    return;
                }

                JSObject moved = DownloadInboxOrganizer.moveInboxItem(sourcePath.trim(), destinationKey.trim(), sqlPool);
                String destKey = moved.optString("destinationKey", "");
                String finalPath = moved.optString("toPath", "");

                boolean sourcesUpdated = false;
                boolean peopleUpdated = false;
                boolean maculaUpdated = false;

                if (isModuleDestinationKey(destKey)) {
                    boolean workspaceSynced = syncWorkspaceModulesSource();
                    boolean applicationsSynced = syncApplicationsSource();
                    sourcesUpdated = workspaceSynced || applicationsSynced;
                    // D2: registro+abertura conferidos antes de liberar
                    // a cópia retida da antiga / limpar versões.
                    if (verifyPendingModuleSwaps(moved)) {
                        sourcesUpdated = true;
                    }
                    // Versão nova registrada: as antigas do mesmo
                    // módulo saem, fica só a mais nova (Fabio,
                    // 21/12/2026). Se a nova não registrou, a antiga
                    // continua sendo a que fica.
                    attachOldVersionCleanup(moved);
                    if (moved.optInt("oldVersionsDeletedCount", 0) > 0) {
                        sourcesUpdated = true;
                        scheduleCommentaryIndexSync(true);
                        scheduleDictionaryIndexSync(true);
                    }
                } else if ("peopleDbDir".equals(destKey)) {
                    peopleUpdated = tryAutoBindPeopleDb(finalPath);
                } else if ("maculaDbDir".equals(destKey)) {
                    maculaUpdated = tryAutoBindMaculaDb(finalPath);
                }

                moved.put("sourcesUpdated", sourcesUpdated);
                moved.put("peopleUpdated", peopleUpdated);
                moved.put("maculaUpdated", maculaUpdated);
                if (sourcesUpdated) {
                    moved.put("sources", registryDb.listSources());
                    moved.put("modules", registryDb.listModules(null));
                }
                call.resolve(moved);
            } catch (Exception e) {
                call.reject("Falha ao mover arquivo: " + e.getMessage());
            }
        });
    }

    @PluginMethod
    public void deleteDownloadInboxItem(PluginCall call) {
        String sourcePath = call.getString("path", "");
        if (sourcePath == null || sourcePath.trim().isEmpty()) {
            call.reject("Informe o caminho do arquivo a excluir.");
            return;
        }

        executor.execute(() -> {
            try {
                if (!hasStorageAccess()) {
                    call.reject("Permissão de acesso aos arquivos não concedida.");
                    return;
                }
                JSObject ret = DownloadInboxOrganizer.deleteInboxItem(sourcePath.trim());
                call.resolve(ret);
            } catch (Exception e) {
                call.reject("Falha ao excluir arquivo: " + e.getMessage());
            }
        });
    }

    @PluginMethod
    public void applyDownloadInboxBatch(PluginCall call) {
        JSArray actions = call.getArray("actions");
        if (actions == null || actions.length() == 0) {
            JSObject empty = new JSObject();
            empty.put("ok", true);
            empty.put("movedCount", 0);
            empty.put("deletedCount", 0);
            empty.put("skippedCount", 0);
            empty.put("failedCount", 0);
            empty.put("sourcesUpdated", false);
            empty.put("peopleUpdated", false);
            empty.put("maculaUpdated", false);
            call.resolve(empty);
            return;
        }

        executor.execute(() -> {
            try {
                if (!hasStorageAccess()) {
                    call.reject("Permissão de acesso aos arquivos não concedida.");
                    return;
                }
                JSObject result = DownloadInboxOrganizer.applyBatchActions(actions, sqlPool);
                applyPostInboxHooks(result);
                call.resolve(result);
            } catch (Exception e) {
                call.reject("Falha ao aplicar lote em EstudoBiblico/Download: " + e.getMessage());
            }
        });
    }

    @PluginMethod
    public void openWorkspaceFolder(PluginCall call) {
        String folderKey = call.getString("folderKey", "root");
        executor.execute(() -> {
            try {
                if (hasStorageAccess()) {
                    AppWorkspaceStorage.ensureWorkspaceTree();
                }
                File targetDir = ("root".equals(folderKey) || folderKey == null || folderKey.trim().isEmpty())
                        ? AppWorkspaceStorage.getRootDir()
                        : AppWorkspaceStorage.getSubfolder(folderKey.trim());

                if (!targetDir.exists()) {
                    targetDir.mkdirs();
                }
                if (!targetDir.exists() || !targetDir.isDirectory()) {
                    call.reject("Pasta não encontrada: " + targetDir.getAbsolutePath());
                    return;
                }

                String folderPath = targetDir.getAbsolutePath();
                String docId = buildExternalStorageDocId(folderPath);
                Uri docUri = docId != null
                        ? DocumentsContract.buildDocumentUri("com.android.externalstorage.documents", docId)
                        : null;

                if (getActivity() == null) {
                    call.reject("Janela do aplicativo indisponível para abrir o gerenciador de arquivos.");
                    return;
                }

                getActivity().runOnUiThread(() -> {
                    String openedMethod = tryOpenFolderIntent(targetDir, docUri);
                    JSObject ret = new JSObject();
                    ret.put("opened", openedMethod != null);
                    ret.put("method", openedMethod != null ? openedMethod : "");
                    ret.put("folderPath", folderPath);
                    ret.put("folderKey", folderKey != null ? folderKey : "root");
                    call.resolve(ret);
                });
            } catch (Exception e) {
                call.reject("Erro ao abrir pasta de trabalho: " + e.getMessage());
            }
        });
    }

    @PluginMethod
    public void getMaculaDb(PluginCall call) {
        executor.execute(() -> {
            try {
                String saved = readSavedMaculaPath();
                File resolved = hasStorageAccess()
                        ? AppWorkspaceStorage.resolveActiveMaculaDbFile(saved)
                        : null;
                boolean exists = resolved != null && resolved.exists() && resolved.isFile() && resolved.canRead();
                String activePath = exists ? resolved.getAbsolutePath() : "";

                boolean valid = false;
                long tokensCount = 0L;
                long conditionalsCount = 0L;
                long speakersCount = 0L;
                long treesCount = 0L;

                if (exists) {
                    invalidateMaculaPoolIfChanged(resolved);

                    Set<String> tables = listSqliteTables(activePath);
                    valid = isMaculaTableSetValid(tables);
                    if (valid) {
                        markMaculaValidated(resolved);
                        if (tables.contains("tokens")) {
                            tokensCount = querySingleCount(activePath, "SELECT COUNT(*) AS cnt FROM tokens");
                        }
                        if (tables.contains("nt_conditionals")) {
                            conditionalsCount = querySingleCount(activePath, "SELECT COUNT(*) AS cnt FROM nt_conditionals");
                        }
                        if (tables.contains("speaker_quotations")) {
                            speakersCount = querySingleCount(activePath, "SELECT COUNT(*) AS cnt FROM speaker_quotations");
                        }
                        if (tables.contains("syntax_trees")) {
                            treesCount = querySingleCount(activePath, "SELECT COUNT(*) AS cnt FROM syntax_trees");
                        }
                    } else {
                        resetMaculaValidationAndClose(activePath);
                    }
                } else if (!validatedMaculaPath.isEmpty()) {
                    resetMaculaValidationAndClose(validatedMaculaPath);
                }

                JSObject ret = new JSObject();
                ret.put("path", valid ? activePath : "");
                ret.put("savedPath", saved);
                ret.put("expectedPath", AppWorkspaceStorage.getDefaultMaculaDbFile().getAbsolutePath());
                ret.put("exists", exists);
                ret.put("valid", valid);
                ret.put("sizeBytes", exists ? resolved.length() : 0L);
                ret.put("lastModified", exists ? resolved.lastModified() : 0L);
                ret.put("tokensCount", tokensCount);
                ret.put("conditionalsCount", conditionalsCount);
                ret.put("speakersCount", speakersCount);
                ret.put("treesCount", treesCount);
                call.resolve(ret);
            } catch (Exception e) {
                call.reject("Erro ao inspecionar banco MACULA: " + e.getMessage());
            }
        });
    }

    @PluginMethod
    public void setMaculaDb(PluginCall call) {
        String rawPath = call.getString("path", "");
        String path = rawPath != null ? rawPath.trim() : "";

        executor.execute(() -> {
            try {
                if (path.isEmpty()) {
                    String prev = readSavedMaculaPath();
                    saveMaculaPath("");
                    resetMaculaValidationAndClose(prev);
                    JSObject ret = new JSObject();
                    ret.put("path", "");
                    ret.put("valid", false);
                    ret.put("tokensCount", 0);
                    call.resolve(ret);
                    return;
                }

                if (!hasStorageAccess()) {
                    call.reject("Permissão de leitura de arquivos não concedida.");
                    return;
                }

                File target = new File(path);
                if (!target.exists() || !target.isFile()) {
                    call.reject("Arquivo não encontrado: " + path);
                    return;
                }
                if (!target.canRead()) {
                    call.reject("Sem permissão de leitura para: " + path);
                    return;
                }

                resetMaculaValidationAndClose(path);

                Set<String> tables = listSqliteTables(path);
                if (!isMaculaTableSetValid(tables)) {
                    sqlPool.closePath(path);
                    call.reject("O arquivo selecionado não é um banco MACULA válido (tabela tokens e tabelas auxiliares ausentes).");
                    return;
                }

                long tokensCount = tables.contains("tokens")
                        ? querySingleCount(path, "SELECT COUNT(*) AS cnt FROM tokens")
                        : 0L;
                long conditionalsCount = tables.contains("nt_conditionals")
                        ? querySingleCount(path, "SELECT COUNT(*) AS cnt FROM nt_conditionals")
                        : 0L;
                long speakersCount = tables.contains("speaker_quotations")
                        ? querySingleCount(path, "SELECT COUNT(*) AS cnt FROM speaker_quotations")
                        : 0L;
                long treesCount = tables.contains("syntax_trees")
                        ? querySingleCount(path, "SELECT COUNT(*) AS cnt FROM syntax_trees")
                        : 0L;

                saveMaculaPath(path);
                markMaculaValidated(target);

                JSObject ret = new JSObject();
                ret.put("path", path);
                ret.put("valid", true);
                ret.put("sizeBytes", target.length());
                ret.put("lastModified", target.lastModified());
                ret.put("tokensCount", tokensCount);
                ret.put("conditionalsCount", conditionalsCount);
                ret.put("speakersCount", speakersCount);
                ret.put("treesCount", treesCount);
                call.resolve(ret);
            } catch (Exception e) {
                call.reject("Falha ao configurar banco MACULA: " + e.getMessage());
            }
        });
    }

    @PluginMethod
    public void queryMaculaDb(PluginCall call) {
        String reqPath = call.getString("path", "");
        String sql = call.getString("sql", "");
        JSArray paramsArr = call.getArray("params");

        executor.execute(() -> {
            try {
                if (!hasStorageAccess()) {
                    call.reject("Permissão de leitura de arquivos não concedida.");
                    return;
                }

                String targetPath = (reqPath != null && !reqPath.trim().isEmpty())
                        ? reqPath.trim()
                        : "";
                if (targetPath.isEmpty()) {
                    File resolved = AppWorkspaceStorage.resolveActiveMaculaDbFile(readSavedMaculaPath());
                    if (resolved != null) {
                        targetPath = resolved.getAbsolutePath();
                    }
                }

                if (targetPath.isEmpty()) {
                    call.reject("Banco MACULA (macula_bible.db) não encontrado em EstudoBiblico/Bancos/MACULA.");
                    return;
                }

                File targetFile = new File(targetPath);
                if (!targetFile.exists() || !targetFile.isFile() || !targetFile.canRead()) {
                    resetMaculaValidationAndClose(targetPath);
                    call.reject("Arquivo do banco MACULA indisponível: " + targetPath);
                    return;
                }

                invalidateMaculaPoolIfChanged(targetFile);

                if (!targetPath.equals(validatedMaculaPath)) {
                    if (!validateMaculaDatabase(targetPath)) {
                        resetMaculaValidationAndClose(targetPath);
                        call.reject("Acesso bloqueado: arquivo informado não é um banco MACULA válido.");
                        return;
                    }
                    markMaculaValidated(targetFile);
                }

                String[] params = null;
                if (paramsArr != null && paramsArr.length() > 0) {
                    params = new String[paramsArr.length()];
                    for (int i = 0; i < paramsArr.length(); i++) {
                        params[i] = paramsArr.optString(i, "");
                    }
                }

                JSArray rows = sqlPool.query(targetPath, sql, params);
                JSObject ret = new JSObject();
                ret.put("rows", rows);
                call.resolve(ret);
            } catch (Exception e) {
                call.reject("Erro ao consultar banco MACULA: " + e.getMessage());
            }
        });
    }

    /**
     * Descobre todos os bancos SQLite linguísticos independentes por autor instalados em
     * `EstudoBiblico/Bancos/` (e subpastas como `CenterBLC/`, `STEPBible/`, `ETCBC/`,
     * `BibCrit/`, `OpenText/`, `OpenScriptures/`, `CHJensen/`, `NuBerea/`), validando
     * a tabela `source_meta` de cada projeto sem misturar fontes.
     */
    @PluginMethod
    public void listExternalLinguisticDbs(PluginCall call) {
        executor.execute(() -> {
            try {
                File bancosDir = getBancosRootDir();
                JSArray databases = new JSArray();

                if (!hasStorageAccess() || !bancosDir.exists() || !bancosDir.isDirectory()) {
                    JSObject ret = new JSObject();
                    ret.put("ok", hasStorageAccess());
                    ret.put("permissionRequired", !hasStorageAccess());
                    ret.put("bancosDir", bancosDir.getAbsolutePath());
                    ret.put("databases", databases);
                    call.resolve(ret);
                    return;
                }

                List<File> candidates = collectExternalLinguisticDbFiles(bancosDir);
                for (File f : candidates) {
                    String abs = f.getAbsolutePath();
                    invalidateExternalDbIfChanged(f);

                    Map<String, String> meta = readExternalSourceMeta(abs);
                    String projectId = meta.get("project_id");
                    if (projectId == null || projectId.trim().isEmpty()) {
                        sqlPool.closePath(abs);
                        validatedExternalDbs.remove(abs);
                        continue;
                    }

                    markExternalDbValidated(f);
                    File parent = f.getParentFile();
                    String folderName = (parent != null && !parent.equals(bancosDir)) ? parent.getName() : "";

                    JSObject metaObj = new JSObject();
                    for (Map.Entry<String, String> entry : meta.entrySet()) {
                        metaObj.put(entry.getKey(), entry.getValue());
                    }

                    JSObject item = new JSObject();
                    item.put("projectId", projectId.trim());
                    item.put("displayName", meta.getOrDefault("display_name", f.getName()));
                    item.put("author", meta.getOrDefault("author", folderName));
                    item.put("license", meta.getOrDefault("license", ""));
                    item.put("repoUrl", meta.getOrDefault("repo_url", ""));
                    item.put("edition", meta.getOrDefault("edition", ""));
                    item.put("language", meta.getOrDefault("language", ""));
                    item.put("testament", meta.getOrDefault("testament", ""));
                    item.put("schemaVersion", meta.getOrDefault("schema_version", "1"));
                    item.put("builtAt", meta.getOrDefault("built_at", ""));
                    item.put("booksCount", parseLongSafe(meta.get("books_count"), 0L));
                    item.put("versesCount", parseLongSafe(meta.get("verses_count"), 0L));
                    item.put("tokensCount", parseLongSafe(meta.get("tokens_count"), 0L));
                    item.put("path", abs);
                    item.put("fileName", f.getName());
                    item.put("folderName", folderName);
                    item.put("sizeBytes", f.length());
                    item.put("lastModified", f.lastModified());
                    item.put("meta", metaObj);
                    databases.put(item);
                }

                JSObject ret = new JSObject();
                ret.put("ok", true);
                ret.put("permissionRequired", false);
                ret.put("bancosDir", bancosDir.getAbsolutePath());
                ret.put("databases", databases);
                call.resolve(ret);
            } catch (Exception e) {
                call.reject("Erro ao listar bancos linguísticos em EstudoBiblico/Bancos: " + e.getMessage());
            }
        });
    }

    /**
     * Executa consulta SQL somente leitura em qualquer banco linguístico externo validado
     * localizado dentro de `EstudoBiblico/Bancos/` (detectando substituições em disco).
     */
    @PluginMethod
    public void queryExternalLinguisticDb(PluginCall call) {
        String rawPath = call.getString("path", "");
        String sql = call.getString("sql", "");
        JSArray paramsArr = call.getArray("params");

        if (rawPath == null || rawPath.trim().isEmpty()) {
            call.reject("Informe o caminho do banco linguístico.");
            return;
        }
        if (sql == null || sql.trim().isEmpty()) {
            call.reject("Consulta SQL não informada.");
            return;
        }

        executor.execute(() -> {
            try {
                if (!hasStorageAccess()) {
                    call.reject("Permissão de leitura de arquivos não concedida.");
                    return;
                }

                File bancosDir = getBancosRootDir();
                File targetFile = new File(rawPath.trim());
                if (!targetFile.exists() || !targetFile.isFile() || !targetFile.canRead()) {
                    resetExternalDbValidationAndClose(rawPath.trim());
                    call.reject("Banco linguístico indisponível: " + rawPath);
                    return;
                }

                String rootCanon = bancosDir.getCanonicalPath();
                String fileCanon = targetFile.getCanonicalPath();
                if (!fileCanon.startsWith(rootCanon + File.separator)) {
                    call.reject("Acesso bloqueado: o banco deve estar dentro de EstudoBiblico/Bancos.");
                    return;
                }
                if (!isExternalSqliteCandidateFile(targetFile.getName())) {
                    call.reject("Acesso bloqueado: extensão de arquivo não permitida.");
                    return;
                }

                String abs = targetFile.getAbsolutePath();
                invalidateExternalDbIfChanged(targetFile);

                if (!validatedExternalDbs.containsKey(abs)) {
                    Map<String, String> meta = readExternalSourceMeta(abs);
                    String pid = meta.get("project_id");
                    if (pid == null || pid.trim().isEmpty()) {
                        resetExternalDbValidationAndClose(abs);
                        call.reject("Acesso bloqueado: arquivo não possui tabela source_meta válida.");
                        return;
                    }
                    markExternalDbValidated(targetFile);
                }

                String[] params = null;
                if (paramsArr != null && paramsArr.length() > 0) {
                    params = new String[paramsArr.length()];
                    for (int i = 0; i < paramsArr.length(); i++) {
                        params[i] = paramsArr.optString(i, "");
                    }
                }

                JSArray rows = sqlPool.query(abs, sql, params);
                JSObject ret = new JSObject();
                ret.put("rows", rows);
                call.resolve(ret);
            } catch (Exception e) {
                call.reject("Erro ao consultar banco linguístico: " + e.getMessage());
            }
        });
    }

@PluginMethod
    public void getStorageRoots(PluginCall call) {
        executor.execute(() -> {
            try {
                JSObject ret = new JSObject();
                ret.put("roots", StorageBrowser.getStorageRoots(getContext()));
                call.resolve(ret);
            } catch (Exception e) {
                call.reject("Erro ao detectar armazenamentos: " + e.getMessage());
            }
        });
    }

    @PluginMethod
    public void listDirectory(PluginCall call) {
        String path = call.getString("path", "");
        String formatId = call.getString("formatId", "mysword_bbl");
        if (path == null || path.trim().isEmpty()) {
            call.reject("Informe o caminho da pasta.");
            return;
        }

        executor.execute(() -> {
            try {
                List<String> extensions = StorageBrowser.getExtensionsForFormat(formatId);
                JSObject result = StorageBrowser.listDirectory(path, extensions);
                call.resolve(result);
            } catch (Exception e) {
                call.reject(userFacingReject(e, "Não foi possível listar esta pasta."));
            }
        });
    }

    @PluginMethod
    public void listPeopleDirectory(PluginCall call) {
        String path = call.getString("path", "");
        if (path == null || path.trim().isEmpty()) {
            call.reject("Informe o caminho da pasta.");
            return;
        }

        executor.execute(() -> {
            try {
                File dir = new File(path);
                if (!dir.exists() || !dir.isDirectory()) {
                    call.reject("Pasta não encontrada: " + path);
                    return;
                }

                File parent = dir.getParentFile();
                File[] children = dir.listFiles();
                List<File> subDirs = new ArrayList<>();
                List<File> candidateFiles = new ArrayList<>();

                if (children != null) {
                    for (File child : children) {
                        if (child == null || child.isHidden()) continue;
                        if (child.isDirectory()) {
                            subDirs.add(child);
                        } else if (child.isFile() && isPeopleCandidateFile(child.getName())) {
                            candidateFiles.add(child);
                        }
                    }
                }

                subDirs.sort(Comparator.comparing(File::getName, PtTextOrder.COMPARATOR));
                candidateFiles.sort((a, b) -> {
                    int pa = peopleFilePriority(a.getName());
                    int pb = peopleFilePriority(b.getName());
                    if (pa != pb) return Integer.compare(pa, pb);
                    return PtTextOrder.compare(a.getName(), b.getName());
                });

                JSArray dirsArr = new JSArray();
                for (File d : subDirs) {
                    JSObject obj = new JSObject();
                    obj.put("name", d.getName());
                    obj.put("path", d.getAbsolutePath());
                    dirsArr.put(obj);
                }

                JSArray filesArr = new JSArray();
                for (File f : candidateFiles) {
                    JSObject obj = new JSObject();
                    obj.put("name", f.getName());
                    obj.put("path", f.getAbsolutePath());
                    obj.put("sizeBytes", f.length());
                    filesArr.put(obj);
                }

                JSObject ret = new JSObject();
                ret.put("currentPath", dir.getAbsolutePath());
                ret.put("parentPath", parent != null ? parent.getAbsolutePath() : "");
                ret.put("canRead", dir.canRead());
                ret.put("directories", dirsArr);
                ret.put("files", filesArr);
                call.resolve(ret);
            } catch (Exception e) {
                call.reject("Erro ao listar pasta de pessoas: " + e.getMessage());
            }
        });
    }

    @PluginMethod
    public void getPeopleDb(PluginCall call) {
        executor.execute(() -> {
            try {
                String saved = readSavedPeoplePath();
                boolean exists = false;
                if (!saved.isEmpty()) {
                    File f = new File(saved);
                    exists = f.exists() && f.isFile() && f.canRead();
                    if (exists) {
                        invalidatePeoplePoolIfChanged(f);
                    }
                }

                if (!exists && hasStorageAccess()) {
                    File autoFound = findPeopleDbInWorkspace();
                    if (autoFound != null) {
                        saved = autoFound.getAbsolutePath();
                        exists = true;
                        savePeoplePath(saved);
                        markPeopleValidated(autoFound);
                    }
                }

                JSObject ret = new JSObject();
                ret.put("path", exists ? saved : "");
                ret.put("savedPath", saved);
                ret.put("exists", exists);
                call.resolve(ret);
            } catch (Exception e) {
                call.reject("Erro ao ler caminho do banco de pessoas: " + e.getMessage());
            }
        });
    }

    @PluginMethod
    public void setPeopleDb(PluginCall call) {
        String rawPath = call.getString("path", "");
        String path = rawPath != null ? rawPath.trim() : "";

        executor.execute(() -> {
            try {
                if (path.isEmpty()) {
                    String prev = readSavedPeoplePath();
                    savePeoplePath("");
                    resetPeopleValidationAndClose(prev);
                    JSObject ret = new JSObject();
                    ret.put("path", "");
                    ret.put("valid", false);
                    ret.put("peopleCount", 0);
                    ret.put("treesCount", 0);
                    call.resolve(ret);
                    return;
                }

                if (!hasStorageAccess()) {
                    call.reject("Permissão de leitura de arquivos não concedida.");
                    return;
                }

                File target = new File(path);
                if (!target.exists() || !target.isFile()) {
                    call.reject("Arquivo não encontrado: " + path);
                    return;
                }
                if (!target.canRead()) {
                    call.reject("Sem permissão de leitura para: " + path);
                    return;
                }

                resetPeopleValidationAndClose(path);

                if (!validatePeopleDatabase(path)) {
                    sqlPool.closePath(path);
                    call.reject("O arquivo selecionado não é um banco de pessoas válido (tabelas people, verse e family_tree ausentes).");
                    return;
                }

                long peopleCount = querySingleCount(path, "SELECT COUNT(*) AS cnt FROM people");
                long treesCount = querySingleCount(path, "SELECT COUNT(*) AS cnt FROM family_tree");

                savePeoplePath(path);
                markPeopleValidated(target);

                JSObject ret = new JSObject();
                ret.put("path", path);
                ret.put("valid", true);
                ret.put("peopleCount", peopleCount);
                ret.put("treesCount", treesCount);
                call.resolve(ret);
            } catch (Exception e) {
                call.reject("Falha ao configurar banco de pessoas: " + e.getMessage());
            }
        });
    }

    @PluginMethod
    public void queryPeopleDb(PluginCall call) {
        String reqPath = call.getString("path", "");
        String sql = call.getString("sql", "");
        JSArray paramsArr = call.getArray("params");

        executor.execute(() -> {
            try {
                if (!hasStorageAccess()) {
                    call.reject("Permissão de leitura de arquivos não concedida.");
                    return;
                }

                String targetPath = (reqPath != null && !reqPath.trim().isEmpty())
                        ? reqPath.trim()
                        : readSavedPeoplePath();

                if (targetPath.isEmpty()) {
                    call.reject("Banco de pessoas não configurado.");
                    return;
                }

                File targetFile = new File(targetPath);
                if (!targetFile.exists() || !targetFile.isFile() || !targetFile.canRead()) {
                    resetPeopleValidationAndClose(targetPath);
                    call.reject("Arquivo do banco de pessoas indisponível: " + targetPath);
                    return;
                }

                invalidatePeoplePoolIfChanged(targetFile);

                if (!targetPath.equals(validatedPeoplePath)) {
                    if (!validatePeopleDatabase(targetPath)) {
                        resetPeopleValidationAndClose(targetPath);
                        call.reject("Acesso bloqueado: arquivo informado não é um banco de pessoas válido.");
                        return;
                    }
                    markPeopleValidated(targetFile);
                }

                String[] params = null;
                if (paramsArr != null && paramsArr.length() > 0) {
                    params = new String[paramsArr.length()];
                    for (int i = 0; i < paramsArr.length(); i++) {
                        params[i] = paramsArr.optString(i, "");
                    }
                }

                JSArray rows = sqlPool.query(targetPath, sql, params);
                JSObject ret = new JSObject();
                ret.put("rows", rows);
                call.resolve(ret);
            } catch (Exception e) {
                call.reject("Erro ao consultar banco de pessoas: " + e.getMessage());
            }
        });
    }

    @PluginMethod
    public void addSource(PluginCall call) {
        String path = call.getString("path", "");
        String mode = call.getString("mode", "file");
        boolean recursive = Boolean.TRUE.equals(call.getBoolean("recursive", false));
        String resourceKind = call.getString("resourceKind", "bible");
        String formatId = call.getString("formatId", "mysword_bbl");

        if (path == null || path.trim().isEmpty()) {
            call.reject("Caminho da fonte não informado.");
            return;
        }

        executor.execute(() -> {
            try {
                File target = new File(path);
                if (!target.exists()) {
                    call.reject("O caminho selecionado não existe: " + path);
                    return;
                }
                if ("file".equals(mode) && !target.isFile()) {
                    call.reject("O caminho selecionado não é um arquivo.");
                    return;
                }
                if ("folder".equals(mode) && !target.isDirectory()) {
                    call.reject("O caminho selecionado não é uma pasta.");
                    return;
                }

                String effectiveFormatId = formatId;
                String effectiveResourceKind = resourceKind;
                boolean effectiveRecursive = recursive;
                if ("folder".equals(mode)) {
                    for (JSObject existing : registryDb.getAllSourceRecords()) {
                        String existingPath = existing.getString("path");
                        if (path.equals(existingPath)) {
                            String prevFormat = existing.getString("formatId");
                            if (prevFormat != null && !prevFormat.equals(formatId)) {
                                effectiveFormatId = "mysword_all";
                                effectiveResourceKind = "mixed";
                                effectiveRecursive = recursive || Boolean.TRUE.equals(existing.getBool("recursive"));
                            }
                            break;
                        }
                    }
                }

                List<String> extensions = StorageBrowser.getExtensionsForFormat(effectiveFormatId);
                List<File> foundFiles = StorageBrowser.collectTargetFiles(target, mode, effectiveRecursive, extensions);
                List<ContentValues> validModules = new ArrayList<>();
                int matchedRequestedCount = 0;

                for (File f : foundFiles) {
                    ContentValues meta = StorageBrowser.inspectMySwordModule(f, effectiveResourceKind, effectiveFormatId, sqlPool);
                    if (meta != null) {
                        validModules.add(meta);
                        String detectedKind = meta.getAsString("resource_kind");
                        if (resourceKind.equals(detectedKind)) {
                            matchedRequestedCount++;
                        }
                    }
                }

                if ("file".equals(mode) && validModules.isEmpty()) {
                    String msg = "eb_app".equals(formatId)
                            ? "O arquivo selecionado não é um módulo de Aplicação (.ebapp) válido."
                            : ("mysword_dct".equals(formatId)
                            ? "O arquivo selecionado não é um Dicionário MySword (.dct.mybible) válido."
                            : ("mysword_cmt".equals(formatId)
                                ? "O arquivo selecionado não é um Comentário MySword (.cmt.mybible) válido."
                                : ("mysword_bok".equals(formatId)
                                    ? "O arquivo selecionado não é um Livro MySword (.bok.mybible) válido."
                                    : "O arquivo selecionado não é uma Bíblia MySword (.bbl.mybible) válida.")));
                    call.reject(msg);
                    return;
                }

                String label = target.getName().isEmpty() ? path : target.getName();
                long sourceId = registryDb.upsertSource(
                        path,
                        mode,
                        effectiveRecursive,
                        effectiveResourceKind,
                        effectiveFormatId,
                        label
                );
                registryDb.replaceModulesForSource(sourceId, validModules);
                scheduleCommentaryIndexSync(true);
                scheduleDictionaryIndexSync(true);

                // Fonte nova pode trazer módulo de pasta externa:
                // a cópia para a pasta do aplicativo começa sozinha.
                scheduleExternalModuleCopy();
                JSObject ret = new JSObject();
                ret.put("sourceId", sourceId);
                ret.put("addedCount", "mixed".equals(effectiveResourceKind) ? matchedRequestedCount : validModules.size());
                ret.put("sources", registryDb.listSources());
                ret.put("modules", registryDb.listModules(null));
                call.resolve(ret);
            } catch (Exception e) {
                call.reject("Falha ao registrar fonte: " + e.getMessage());
            }
        });
    }

    @PluginMethod
    public void removeSource(PluginCall call) {
        Integer idVal = call.getInt("sourceId");
        if (idVal == null || idVal <= 0) {
            call.reject("ID da fonte inválido.");
            return;
        }

        executor.execute(() -> {
            try {
                List<String> paths = registryDb.deleteSource(idVal.longValue());
                for (String p : paths) {
                    sqlPool.closePath(p);
                }
                scheduleCommentaryIndexSync(true);
                scheduleDictionaryIndexSync(true);

                JSObject ret = new JSObject();
                ret.put("removed", true);
                ret.put("sources", registryDb.listSources());
                ret.put("modules", registryDb.listModules(null));
                call.resolve(ret);
            } catch (Exception e) {
                call.reject("Falha ao remover fonte: " + e.getMessage());
            }
        });
    }

    @PluginMethod
    public void listSources(PluginCall call) {
        executor.execute(() -> {
            try {
                JSObject ret = new JSObject();
                ret.put("sources", registryDb.listSources());
                call.resolve(ret);
            } catch (Exception e) {
                call.reject("Erro ao listar fontes: " + e.getMessage());
            }
        });
    }

    @PluginMethod
    public void listModules(PluginCall call) {
        String resourceKind = call.getString("resourceKind", null);
        executor.execute(() -> {
            try {
                if (resourceKind == null || "application".equals(resourceKind)) {
                    syncApplicationsSource();
                }
                JSObject ret = new JSObject();
                ret.put("modules", registryDb.listModules(resourceKind));
                if (resourceKind == null || "commentary".equals(resourceKind)) {
                    scheduleCommentaryIndexSync(false);
                }
                if (resourceKind == null || "dictionary".equals(resourceKind)) {
                    scheduleDictionaryIndexSync(false);
                }
                call.resolve(ret);
            } catch (Exception e) {
                call.reject("Erro ao listar módulos: " + e.getMessage());
            }
        });
    }

    @PluginMethod
    public void refreshSources(PluginCall call) {
        executor.execute(() -> {
            try {
                List<JSObject> sources = registryDb.getAllSourceRecords();
                for (JSObject src : sources) {
                    long sourceId = src.getLong("id");
                    String path = src.getString("path");
                    String mode = src.getString("sourceMode");
                    boolean recursive = Boolean.TRUE.equals(src.getBool("recursive"));
                    String resourceKind = src.getString("resourceKind");
                    String formatId = src.getString("formatId");

                    File target = new File(path);
                    List<String> extensions = StorageBrowser.getExtensionsForFormat(formatId);
                    List<File> files = StorageBrowser.collectTargetFiles(target, mode, recursive, extensions);
                    List<ContentValues> validModules = new ArrayList<>();

                    for (File f : files) {
                        ContentValues meta = StorageBrowser.inspectMySwordModule(f, resourceKind, formatId, sqlPool);
                        if (meta != null) {
                            validModules.add(meta);
                        }
                    }
                    registryDb.replaceModulesForSource(sourceId, validModules);
                }

                JSObject ret = new JSObject();
                attachOldVersionCleanup(ret);
                scheduleCommentaryIndexSync(true);
                scheduleDictionaryIndexSync(true);

                scheduleExternalModuleCopy();
                ret.put("sources", registryDb.listSources());
                ret.put("modules", registryDb.listModules(null));
                call.resolve(ret);
            } catch (Exception e) {
                call.reject("Erro ao atualizar fontes registradas: " + e.getMessage());
            }
        });
    }

    @PluginMethod
    public void syncChangedSources(PluginCall call) {
        executor.execute(() -> {
            try {
                boolean anyChanged = syncApplicationsSource();
                List<JSObject> sources = registryDb.getAllSourceRecords();
                for (JSObject src : sources) {
                    long sourceId = src.getLong("id");
                    String path = src.getString("path");
                    String mode = src.getString("sourceMode");
                    boolean recursive = Boolean.TRUE.equals(src.getBool("recursive"));
                    String resourceKind = src.getString("resourceKind");
                    String formatId = src.getString("formatId");

                    if (path == null || path.trim().isEmpty()) continue;
                    File target = new File(path);
                    File parent = target.getParentFile();
                    // Evita apagar catálogo caso um cartão SD externo esteja desconectado
                    if (!target.exists() && (parent == null || !parent.exists())) {
                        continue;
                    }

                    List<String> extensions = StorageBrowser.getExtensionsForFormat(formatId);
                    List<File> files = StorageBrowser.collectTargetFiles(target, mode, recursive, extensions);
                    Map<String, long[]> cachedStats = registryDb.getModulesStatForSource(sourceId);

                    Set<String> keepPaths = new HashSet<>();
                    List<File> toInspect = new ArrayList<>();
                    for (File f : files) {
                        String fp = f.getAbsolutePath();
                        long[] prev = cachedStats.get(fp);
                        if (prev != null && prev[0] == f.length() && prev[1] == f.lastModified()) {
                            keepPaths.add(fp);
                        } else {
                            toInspect.add(f);
                        }
                    }

                    boolean hasRemoved = keepPaths.size() + toInspect.size() < cachedStats.size()
                            || keepPaths.size() != cachedStats.size();
                    if (!toInspect.isEmpty() || hasRemoved) {
                        List<ContentValues> freshItems = new ArrayList<>();
                        for (File f : toInspect) {
                            ContentValues meta = StorageBrowser.inspectMySwordModule(f, resourceKind, formatId, sqlPool);
                            if (meta != null) {
                                freshItems.add(meta);
                            }
                        }
                        registryDb.applySourceIncrementalSync(sourceId, keepPaths, freshItems);
                        anyChanged = true;
                    }
                }

                JSObject ret = new JSObject();
                // Limpa também as versões antigas já acumuladas,
                // mesmo sem arquivo novo nesta verificação.
                attachOldVersionCleanup(ret);
                if (ret.optInt("oldVersionsDeletedCount", 0) > 0) {
                    anyChanged = true;
                }
                ret.put("changed", anyChanged);
                if (anyChanged) {
                    scheduleCommentaryIndexSync(true);
                    scheduleDictionaryIndexSync(true);
                    ret.put("sources", registryDb.listSources());
                    ret.put("modules", registryDb.listModules(null));
                }
                scheduleExternalModuleCopy();
                call.resolve(ret);
            } catch (Exception e) {
                call.reject("Erro ao verificar alterações nas fontes: " + e.getMessage());
            }
        });
    }

    @PluginMethod
    public void setModuleFavorite(PluginCall call) {
        Integer idVal = call.getInt("moduleId");
        boolean favorite = Boolean.TRUE.equals(call.getBoolean("favorite", false));
        if (idVal == null || idVal <= 0) {
            call.reject("ID do módulo inválido.");
            return;
        }

        executor.execute(() -> {
            try {
                registryDb.setModuleFavorite(idVal.longValue(), favorite);
                JSObject ret = new JSObject();
                ret.put("updated", true);
                ret.put("modules", registryDb.listModules(null));
                call.resolve(ret);
            } catch (Exception e) {
                call.reject("Erro ao atualizar favorito: " + e.getMessage());
            }
        });
    }

    @PluginMethod
    public void deleteModule(PluginCall call) {
        JSArray pathsArr = call.getArray("paths");
        if (pathsArr == null || pathsArr.length() == 0) {
            call.reject("Informe o módulo a excluir.");
            return;
        }

        executor.execute(() -> {
            try {
                if (!hasStorageAccess()) {
                    call.reject("Permissão de acesso aos arquivos não concedida.");
                    return;
                }

                // Excluir módulo (Fabio, 21/12/2026): sai do aplicativo
                // e o arquivo é apagado do aparelho. Só caminho de
                // módulo registrado pode ser apagado por aqui — nunca
                // arquivo arbitrário nem pasta. As cópias/versões
                // repetidas escondidas atrás do módulo mostrado vêm
                // junto na lista, senão o módulo "voltava" pela cópia.
                java.util.LinkedHashSet<String> uniquePaths = new java.util.LinkedHashSet<>();
                for (int i = 0; i < pathsArr.length(); i++) {
                    String p = pathsArr.optString(i, "");
                    if (p != null && !p.trim().isEmpty()) uniquePaths.add(p.trim());
                }
                if (uniquePaths.isEmpty()) {
                    call.reject("Informe o módulo a excluir.");
                    return;
                }

                JSArray deletedPaths = new JSArray();
                JSArray failedPaths = new JSArray();
                List<String> removedRecords = new ArrayList<>();
                for (String path : uniquePaths) {
                    if (!registryDb.isRegisteredModulePath(path)) {
                        failedPaths.put(path);
                        continue;
                    }
                    File target = new File(path);
                    if (target.isDirectory()) {
                        failedPaths.put(path);
                        continue;
                    }
                    if (sqlPool != null) {
                        sqlPool.closePath(path);
                    }
                    // Arquivo já ausente: só o registro sai, sem fingir
                    // que apagou o que não existia.
                    if (!target.exists() || target.delete()) {
                        deletedPaths.put(path);
                        removedRecords.add(path);
                    } else {
                        failedPaths.put(path);
                    }
                }

                if (!removedRecords.isEmpty()) {
                    registryDb.deleteModuleRecords(removedRecords);
                    scheduleCommentaryIndexSync(true);
                    scheduleDictionaryIndexSync(true);
                }

                JSObject ret = new JSObject();
                ret.put("deletedCount", deletedPaths.length());
                ret.put("failedCount", failedPaths.length());
                ret.put("deletedPaths", deletedPaths);
                ret.put("failedPaths", failedPaths);
                ret.put("modules", registryDb.listModules(null));
                call.resolve(ret);
            } catch (Exception e) {
                call.reject("Erro ao excluir módulo: " + e.getMessage());
            }
        });
    }

    @PluginMethod
    public void openModuleFolder(PluginCall call) {
        String rawPath = call.getString("path", "");
        String path = rawPath != null ? rawPath.trim() : "";
        if (path.isEmpty()) {
            call.reject("Caminho do módulo não informado.");
            return;
        }

        executor.execute(() -> {
            try {
                if (!registryDb.isRegisteredModulePath(path)) {
                    call.reject("Este módulo não possui pasta externa registrada no armazenamento.");
                    return;
                }

                File target = new File(path);
                File parentDir = target.isDirectory() ? target : target.getParentFile();
                if (parentDir == null || !parentDir.exists() || !parentDir.isDirectory()) {
                    call.reject("Pasta não encontrada: " + (parentDir != null ? parentDir.getAbsolutePath() : path));
                    return;
                }

                String folderPath = parentDir.getAbsolutePath();
                String docId = buildExternalStorageDocId(folderPath);
                Uri docUri = docId != null
                        ? DocumentsContract.buildDocumentUri("com.android.externalstorage.documents", docId)
                        : null;

                if (getActivity() == null) {
                    call.reject("Janela do aplicativo indisponível para abrir o gerenciador de arquivos.");
                    return;
                }

                getActivity().runOnUiThread(() -> {
                    String openedMethod = tryOpenFolderIntent(parentDir, docUri);
                    JSObject ret = new JSObject();
                    ret.put("opened", openedMethod != null);
                    ret.put("method", openedMethod != null ? openedMethod : "");
                    ret.put("folderPath", folderPath);
                    ret.put("fileName", target.getName());
                    call.resolve(ret);
                });
            } catch (Exception e) {
                call.reject("Erro ao abrir pasta do módulo: " + e.getMessage());
            }
        });
    }

    @PluginMethod
    public void queryModule(PluginCall call) {
        String path = call.getString("path", "");
        String sql = call.getString("sql", "");
        JSArray paramsArr = call.getArray("params");

        if (path == null || path.trim().isEmpty()) {
            call.reject("Caminho do módulo não informado.");
            return;
        }

        executor.execute(() -> {
            try {
                if (!registryDb.isRegisteredModulePath(path)) {
                    call.reject("Acesso bloqueado: módulo fora da lista de fontes autorizadas.");
                    return;
                }

                String[] params = null;
                if (paramsArr != null && paramsArr.length() > 0) {
                    params = new String[paramsArr.length()];
                    for (int i = 0; i < paramsArr.length(); i++) {
                        params[i] = paramsArr.optString(i, "");
                    }
                }

                JSArray rows = sqlPool.query(path, sql, params);
                JSObject ret = new JSObject();
                ret.put("rows", rows);
                call.resolve(ret);
            } catch (Exception e) {
                call.reject("Erro na consulta somente leitura: " + e.getMessage());
            }
        });
    }

    @PluginMethod
    public void getCatenaMySwordIndex(PluginCall call) {
        String path = call.getString("path", "");
        if (path == null || path.trim().isEmpty()) {
            call.reject("Caminho do módulo não informado.");
            return;
        }
        indexExecutor.execute(() -> {
            try {
                if (!registryDb.isRegisteredModulePath(path)) {
                    call.reject("Acesso bloqueado: módulo fora da lista de fontes autorizadas.");
                    return;
                }
                call.resolve(CatenaMySwordIndex.load(getContext(), path));
            } catch (Exception e) {
                call.reject("Erro ao ler o comentário Catena Patrística: "
                        + e.getMessage());
            }
        });
    }

    @PluginMethod
    public void syncCommentaryIndex(PluginCall call) {
        if (!hasStorageAccess()) {
            JSObject ret = new JSObject();
            ret.put("ready", false);
            ret.put("indexing", false);
            ret.put("indexedCount", 0);
            ret.put("totalCount", 0);
            call.resolve(ret);
            return;
        }

        indexExecutor.execute(() -> {
            try {
                List<CommentaryIndexDb.ModuleMeta> mods = loadCommentaryMetaList();
                JSObject ret = commentaryIndexDb.syncModules(mods);
                call.resolve(ret);
            } catch (Exception e) {
                call.reject("Erro ao indexar comentários: " + e.getMessage());
            }
        });
    }

    @PluginMethod
    public void queryCommentaryCoverage(PluginCall call) {
        int book = call.getInt("book", 1);
        int chapter = call.getInt("chapter", 1);
        int verse = call.getInt("verse", 1);

        executor.execute(() -> {
            try {
                List<CommentaryIndexDb.ModuleMeta> mods = loadCommentaryMetaList();
                boolean upToDate = commentaryIndexDb.isUpToDate(mods);

                if (!upToDate && hasStorageAccess()) {
                    scheduleCommentaryIndexSync(false);
                }

                JSArray matches = commentaryIndexDb.queryCoverage(book, chapter, verse);
                JSObject ret = new JSObject();
                ret.put("ready", upToDate);
                ret.put("indexing", commentaryIndexDb.isIndexing());
                ret.put("indexedCount", upToDate ? mods.size() : commentaryIndexDb.getIndexedCount());
                ret.put("totalCount", mods.size());
                ret.put("matches", matches);
                call.resolve(ret);
            } catch (Exception e) {
                call.reject("Erro ao consultar índice de comentários: " + e.getMessage());
            }
        });
    }

    @PluginMethod
    public void syncDictionaryIndex(PluginCall call) {
        if (!hasStorageAccess()) {
            JSObject ret = new JSObject();
            ret.put("ready", false);
            ret.put("indexing", false);
            ret.put("indexedCount", 0);
            ret.put("totalCount", 0);
            call.resolve(ret);
            return;
        }

        dictIndexExecutor.execute(() -> {
            try {
                List<DictionaryIndexDb.ModuleMeta> mods = loadDictionaryMetaList();
                JSObject ret = dictionaryIndexDb.syncModules(mods);
                call.resolve(ret);
            } catch (Exception e) {
                call.reject("Erro ao indexar dicionários: " + e.getMessage());
            }
        });
    }

    @PluginMethod
    public void queryDictionaryTerm(PluginCall call) {
        String term = call.getString("term", "");
        JSArray candArr = call.getArray("candidates");
        List<String> candidates = new ArrayList<>();
        if (candArr != null) {
            for (int i = 0; i < candArr.length(); i++) {
                String c = candArr.optString(i, "").trim();
                if (!c.isEmpty()) {
                    candidates.add(c);
                }
            }
        }

        executor.execute(() -> {
            try {
                List<DictionaryIndexDb.ModuleMeta> mods = loadDictionaryMetaList();
                boolean upToDate = dictionaryIndexDb.isUpToDate(mods);

                if (!upToDate && hasStorageAccess()) {
                    scheduleDictionaryIndexSync(false);
                }

                JSArray matches = dictionaryIndexDb.queryTerm(term, candidates);
                JSObject ret = new JSObject();
                ret.put("ready", upToDate);
                ret.put("indexing", dictionaryIndexDb.isIndexing());
                ret.put("indexedCount", upToDate ? mods.size() : dictionaryIndexDb.getIndexedCount());
                ret.put("totalCount", mods.size());
                ret.put("matches", matches);
                call.resolve(ret);
            } catch (Exception e) {
                call.reject("Erro ao consultar índice de dicionários: " + e.getMessage());
            }
        });
    }

    @PluginMethod
    public void closeAllModules(PluginCall call) {
        executor.execute(() -> {
            sqlPool.closeAll();
            validatedMaculaPath = "";
            validatedMaculaLastModified = -1L;
            validatedMaculaSizeBytes = -1L;
            validatedPeoplePath = "";
            validatedPeopleLastModified = -1L;
            validatedPeopleSizeBytes = -1L;
            validatedExternalDbs.clear();
            JSObject ret = new JSObject();
            ret.put("closed", true);
            call.resolve(ret);
        });
    }

    // =========================================================================
    // TTS NATIVO LOCAL DO ANDROID (CONTINGÊNCIA DO GOOGLE CLOUD TEXT-TO-SPEECH)
    // =========================================================================

    @PluginMethod
    public void ttsGetVoices(PluginCall call) {
        if (ttsEngine == null) {
            call.reject("Motor TTS não inicializado.");
            return;
        }
        call.resolve(ttsEngine.listPortugueseVoices());
    }

    @PluginMethod
    public void ttsSpeak(PluginCall call) {
        if (ttsEngine == null) {
            call.reject("Motor TTS não inicializado.");
            return;
        }
        String text = call.getString("text", "");
        String voiceName = call.getString("voiceName", "");
        Float rateVal = call.getFloat("rate", 1.0f);
        Float pitchVal = call.getFloat("pitch", 1.0f);
        float rate = rateVal != null ? rateVal : 1.0f;
        float pitch = pitchVal != null ? pitchVal : 1.0f;
        String utteranceId = call.getString("utteranceId", "");
        call.resolve(ttsEngine.speak(text, voiceName, rate, pitch, utteranceId));
    }

    @PluginMethod
    public void ttsStop(PluginCall call) {
        if (ttsEngine != null) {
            ttsEngine.stop();
        }
        JSObject ret = new JSObject();
        ret.put("ok", true);
        call.resolve(ret);
    }

    // =========================================================================
    // EXPLORADOR DE ARQUIVOS DUAL-PANE (FASE 17A — ToolsFileManagerEngine)
    // =========================================================================

    @PluginMethod
    public void fmListDirectory(PluginCall call) {
        String path = call.getString("path", "");
        boolean showHidden = Boolean.TRUE.equals(call.getBoolean("showHidden", false));
        String sortBy = call.getString("sortBy", "name");
        String sortDir = call.getString("sortDir", "asc");

        executor.execute(() -> {
            try {
                if (!hasStorageAccess()) {
                    call.reject("Permissão de acesso aos arquivos não concedida.");
                    return;
                }
                JSObject ret = ToolsFileManagerEngine.listDirectory(path, showHidden, sortBy, sortDir);
                call.resolve(ret);
            } catch (Exception e) {
                call.reject(userFacingReject(e, "Não foi possível listar esta pasta."));
            }
        });
    }

    @PluginMethod
    public void fmCreateFolder(PluginCall call) {
        String parentPath = call.getString("parentPath", "");
        String folderName = call.getString("folderName", "");

        executor.execute(() -> {
            try {
                if (!hasStorageAccess()) {
                    call.reject("Permissão de acesso aos arquivos não concedida.");
                    return;
                }
                JSObject ret = ToolsFileManagerEngine.createFolder(parentPath, folderName);
                call.resolve(ret);
            } catch (Exception e) {
                call.reject(userFacingReject(e, "Não foi possível criar a pasta."));
            }
        });
    }

    @PluginMethod
    public void fmRename(PluginCall call) {
        String path = call.getString("path", "");
        String newName = call.getString("newName", "");

        executor.execute(() -> {
            try {
                if (!hasStorageAccess()) {
                    call.reject("Permissão de acesso aos arquivos não concedida.");
                    return;
                }
                JSObject ret = ToolsFileManagerEngine.renameItem(path, newName);
                call.resolve(ret);
            } catch (Exception e) {
                call.reject(userFacingReject(e, "Não foi possível renomear o item."));
            }
        });
    }

    @PluginMethod
    public void fmDelete(PluginCall call) {
        JSArray pathsArr = call.getArray("paths");
        List<String> paths = extractStringList(pathsArr);

        executor.execute(() -> {
            try {
                if (!hasStorageAccess()) {
                    call.reject("Permissão de acesso aos arquivos não concedida.");
                    return;
                }
                JSObject ret = ToolsFileManagerEngine.deleteItems(paths);
                call.resolve(ret);
            } catch (Exception e) {
                call.reject(userFacingReject(e, "Não foi possível apagar os itens selecionados."));
            }
        });
    }

    @PluginMethod
    public void fmCopy(PluginCall call) {
        JSArray pathsArr = call.getArray("paths");
        List<String> paths = extractStringList(pathsArr);
        String destDirPath = call.getString("destDirPath", "");
        boolean overwrite = Boolean.TRUE.equals(call.getBoolean("overwrite", false));

        executor.execute(() -> {
            try {
                if (!hasStorageAccess()) {
                    call.reject("Permissão de acesso aos arquivos não concedida.");
                    return;
                }
                JSObject ret = ToolsFileManagerEngine.copyItems(paths, destDirPath, overwrite);
                call.resolve(ret);
            } catch (Exception e) {
                call.reject(userFacingReject(e, "Não foi possível copiar os itens selecionados."));
            }
        });
    }

    @PluginMethod
    public void fmMove(PluginCall call) {
        JSArray pathsArr = call.getArray("paths");
        List<String> paths = extractStringList(pathsArr);
        String destDirPath = call.getString("destDirPath", "");
        boolean overwrite = Boolean.TRUE.equals(call.getBoolean("overwrite", false));

        executor.execute(() -> {
            try {
                if (!hasStorageAccess()) {
                    call.reject("Permissão de acesso aos arquivos não concedida.");
                    return;
                }
                JSObject ret = ToolsFileManagerEngine.moveItems(paths, destDirPath, overwrite);
                call.resolve(ret);
            } catch (Exception e) {
                call.reject(userFacingReject(e, "Não foi possível mover os itens selecionados."));
            }
        });
    }

    @PluginMethod
    public void fmGetProperties(PluginCall call) {
        String path = call.getString("path", "");

        executor.execute(() -> {
            try {
                if (!hasStorageAccess()) {
                    call.reject("Permissão de acesso aos arquivos não concedida.");
                    return;
                }
                JSObject ret = ToolsFileManagerEngine.getProperties(path);
                call.resolve(ret);
            } catch (Exception e) {
                call.reject(userFacingReject(e, "Não foi possível ler as propriedades do item."));
            }
        });
    }

    @PluginMethod
    public void fmGetDocumentPreview(PluginCall call) {
        String path = call.getString("path", "");
        int maxWidth = call.getInt("maxWidth", 280);
        boolean preferFile = Boolean.TRUE.equals(call.getBoolean("preferFile", false));

        executor.execute(() -> {
            try {
                if (!hasStorageAccess()) {
                    call.reject("Permissão de acesso aos arquivos não concedida.");
                    return;
                }
                JSObject ret = ToolsFileManagerEngine.getDocumentPreview(getContext(), path, maxWidth, preferFile);
                call.resolve(ret);
            } catch (Exception e) {
                call.reject("Erro ao gerar prévia do documento: " + e.getMessage());
            }
        });
    }

    // =========================================================================
    // CONVERSOR EPUB -> PDF LIVRO FÍSICO (FASE 17B — ToolsEpubToPdfEngine)
    // =========================================================================

    @PluginMethod
    public void epubInspectForPdf(PluginCall call) {
        String path = call.getString("path", "");
        if (path == null || path.trim().isEmpty()) {
            call.reject("Informe o caminho do arquivo EPUB.");
            return;
        }

        executor.execute(() -> {
            try {
                if (!hasStorageAccess()) {
                    call.reject("Permissão de acesso aos arquivos não concedida.");
                    return;
                }
                JSObject ret = ToolsEpubToPdfEngine.inspectEpub(path.trim());
                call.resolve(ret);
            } catch (Exception e) {
                call.reject("Erro ao inspecionar EPUB: " + e.getMessage());
            }
        });
    }

    @PluginMethod
    public void epubConvertToPdf(PluginCall call) {
        String path = call.getString("path", "");
        String outputPath = call.getString("outputPath", "");
        JSObject options = call.getObject("options", new JSObject());

        if (path == null || path.trim().isEmpty()) {
            call.reject("Informe o caminho do arquivo EPUB de origem.");
            return;
        }

        executor.execute(() -> {
            try {
                if (!hasStorageAccess()) {
                    call.reject("Permissão de acesso aos arquivos não concedida.");
                    return;
                }
                JSObject ret = ToolsEpubToPdfEngine.convertEpubToPdf(
                        getContext(),
                        path.trim(),
                        outputPath != null ? outputPath.trim() : "",
                        options
                );
                call.resolve(ret);
            } catch (Exception e) {
                call.reject("Erro ao converter EPUB para PDF: " + e.getMessage());
            }
        });
    }

    // =========================================================================
    // TRADUTOR DE PDF E EPUB POR IA (FASE 17D — ToolsDocumentTranslatorEngine)
    // =========================================================================

    @PluginMethod
    public void dtListJobs(PluginCall call) {
        executor.execute(() -> {
            try {
                if (!hasStorageAccess()) {
                    call.reject("Permissão de acesso aos arquivos não concedida.");
                    return;
                }
                JSObject ret = ToolsDocumentTranslatorEngine.listJobs();
                call.resolve(ret);
            } catch (Exception e) {
                call.reject("Erro ao listar traduções salvas: " + e.getMessage());
            }
        });
    }

    @PluginMethod
    public void dtLoadJob(PluginCall call) {
        String jobId = call.getString("jobId", "");
        if (jobId == null || jobId.trim().isEmpty()) {
            call.reject("Informe o ID do trabalho de tradução.");
            return;
        }

        executor.execute(() -> {
            try {
                if (!hasStorageAccess()) {
                    call.reject("Permissão de acesso aos arquivos não concedida.");
                    return;
                }
                JSObject ret = ToolsDocumentTranslatorEngine.loadJob(jobId.trim());
                call.resolve(ret);
            } catch (Exception e) {
                call.reject("Erro ao carregar trabalho de tradução: " + e.getMessage());
            }
        });
    }

    @PluginMethod
    public void dtDeleteJob(PluginCall call) {
        String jobId = call.getString("jobId", "");
        if (jobId == null || jobId.trim().isEmpty()) {
            call.reject("Informe o ID do trabalho a excluir.");
            return;
        }

        executor.execute(() -> {
            try {
                if (!hasStorageAccess()) {
                    call.reject("Permissão de acesso aos arquivos não concedida.");
                    return;
                }
                JSObject ret = ToolsDocumentTranslatorEngine.deleteJob(jobId.trim());
                call.resolve(ret);
            } catch (Exception e) {
                call.reject("Erro ao excluir trabalho de tradução: " + e.getMessage());
            }
        });
    }

    @PluginMethod
    public void dtCreateJob(PluginCall call) {
        String path = call.getString("path", "");
        JSObject options = call.getObject("options", new JSObject());

        if (path == null || path.trim().isEmpty()) {
            call.reject("Informe o caminho do arquivo PDF ou EPUB para traduzir.");
            return;
        }

        executor.execute(() -> {
            try {
                if (!hasStorageAccess()) {
                    call.reject("Permissão de acesso aos arquivos não concedida.");
                    return;
                }
                JSObject ret = ToolsDocumentTranslatorEngine.createJobFromFile(
                        getContext(),
                        path.trim(),
                        options
                );
                call.resolve(ret);
            } catch (Exception e) {
                call.reject("Erro ao preparar documento para tradução: " + e.getMessage());
            }
        });
    }

    @PluginMethod
    public void dtSaveChunk(PluginCall call) {
        String jobId = call.getString("jobId", "");
        Integer idxVal = call.getInt("chunkIndex", -1);
        int chunkIndex = idxVal != null ? idxVal : -1;
        JSObject payload = call.getObject("payload", new JSObject());

        if (jobId == null || jobId.trim().isEmpty()) {
            call.reject("Informe o ID do trabalho de tradução.");
            return;
        }

        executor.execute(() -> {
            try {
                if (!hasStorageAccess()) {
                    call.reject("Permissão de acesso aos arquivos não concedida.");
                    return;
                }
                JSObject ret = ToolsDocumentTranslatorEngine.saveChunkProgress(
                        jobId.trim(),
                        chunkIndex,
                        payload
                );
                call.resolve(ret);
            } catch (Exception e) {
                call.reject("Erro ao salvar progresso da tradução: " + e.getMessage());
            }
        });
    }

    @PluginMethod
    public void dtExportJob(PluginCall call) {
        String jobId = call.getString("jobId", "");
        String format = call.getString("format", "epub");
        String outputDir = call.getString("outputDir", "");
        JSObject pdfOptions = call.getObject("pdfOptions", new JSObject());

        if (jobId == null || jobId.trim().isEmpty()) {
            call.reject("Informe o ID do trabalho de tradução.");
            return;
        }

        executor.execute(() -> {
            try {
                if (!hasStorageAccess()) {
                    call.reject("Permissão de acesso aos arquivos não concedida.");
                    return;
                }
                JSObject ret = ToolsDocumentTranslatorEngine.exportTranslatedBook(
                        getContext(),
                        jobId.trim(),
                        format != null ? format.trim() : "epub",
                        outputDir != null ? outputDir.trim() : "",
                        pdfOptions
                );
                call.resolve(ret);
            } catch (Exception e) {
                call.reject("Erro ao remontar arquivo traduzido: " + e.getMessage());
            }
        });
    }

    private List<String> extractStringList(JSArray arr) {
        List<String> list = new ArrayList<>();
        if (arr == null) return list;
        for (int i = 0; i < arr.length(); i++) {
            String item = arr.optString(i, "").trim();
            if (!item.isEmpty()) {
                list.add(item);
            }
        }
        return list;
    }

    // =========================================================================
    // HELPERS — BANCOS LINGUÍSTICOS EXTERNOS INDEPENDENTES POR AUTOR
    // =========================================================================

    private File getBancosRootDir() {
        return new File(AppWorkspaceStorage.getRootDir(), "Bancos");
    }

    private boolean isReservedBancosFolder(String name) {
        if (name == null) return false;
        String low = name.trim().toLowerCase(Locale.ROOT);
        return "macula".equals(low) || "pessoas".equals(low) || "indices".equals(low);
    }

    private boolean isExternalSqliteCandidateFile(String fileName) {
        if (fileName == null) return false;
        String low = fileName.trim().toLowerCase(Locale.ROOT);
        if (low.equals("macula_bible.db") || low.endsWith(".mybible")) {
            return false;
        }
        return low.endsWith(".db") || low.endsWith(".sqlite") || low.endsWith(".sqlite3");
    }

    private List<File> collectExternalLinguisticDbFiles(File bancosDir) {
        List<File> found = new ArrayList<>();
        File[] topEntries = bancosDir.listFiles();
        if (topEntries == null) return found;

        for (File entry : topEntries) {
            if (entry == null || entry.isHidden()) continue;
            if (entry.isFile()) {
                if (entry.canRead() && isExternalSqliteCandidateFile(entry.getName())) {
                    found.add(entry);
                }
            } else if (entry.isDirectory() && !isReservedBancosFolder(entry.getName())) {
                File[] subFiles = entry.listFiles();
                if (subFiles == null) continue;
                for (File sub : subFiles) {
                    if (sub != null && !sub.isHidden() && sub.isFile() && sub.canRead()
                            && isExternalSqliteCandidateFile(sub.getName())) {
                        found.add(sub);
                    }
                }
            }
        }

        found.sort(Comparator.comparing(File::getAbsolutePath, PtTextOrder.COMPARATOR));
        return found;
    }

    private String externalFileSignature(File f) {
        return f.lastModified() + ":" + f.length();
    }

    private void markExternalDbValidated(File f) {
        if (f == null) return;
        validatedExternalDbs.put(f.getAbsolutePath(), externalFileSignature(f));
    }

    private void resetExternalDbValidationAndClose(String absPath) {
        if (absPath == null || absPath.trim().isEmpty()) return;
        String clean = absPath.trim();
        validatedExternalDbs.remove(clean);
        if (sqlPool != null) {
            sqlPool.closePath(clean);
        }
    }

    private void invalidateExternalDbIfChanged(File file) {
        if (file == null) return;
        String abs = file.getAbsolutePath();
        String prevSig = validatedExternalDbs.get(abs);
        String curSig = externalFileSignature(file);
        if (prevSig != null && !prevSig.equals(curSig)) {
            resetExternalDbValidationAndClose(abs);
        }
    }

    private Map<String, String> readExternalSourceMeta(String dbPath) {
        Map<String, String> meta = new HashMap<>();
        try {
            Set<String> tables = listSqliteTables(dbPath);
            if (!tables.contains("source_meta")) {
                return meta;
            }
            JSArray rows = sqlPool.query(dbPath, "SELECT key, value FROM source_meta", null);
            for (int i = 0; i < rows.length(); i++) {
                JSONObject row = rows.optJSONObject(i);
                if (row == null) continue;
                String k = row.optString("key", "").trim();
                String v = row.optString("value", "");
                if (!k.isEmpty()) {
                    meta.put(k, v);
                }
            }
        } catch (Exception ignored) {
        }
        return meta;
    }

    private long parseLongSafe(String raw, long fallback) {
        if (raw == null || raw.trim().isEmpty()) return fallback;
        try {
            return Long.parseLong(raw.trim());
        } catch (NumberFormatException e) {
            return fallback;
        }
    }

    // =========================================================================
    // HELPERS — CONTROLE DE CACHE DE HANDLE SQLITE (MACULA & PESSOAS)
    // =========================================================================

    private void markMaculaValidated(File f) {
        if (f == null) return;
        validatedMaculaPath = f.getAbsolutePath();
        validatedMaculaLastModified = f.lastModified();
        validatedMaculaSizeBytes = f.length();
    }

    private void resetMaculaValidationAndClose(String extraPath) {
        String prev = validatedMaculaPath;
        validatedMaculaPath = "";
        validatedMaculaLastModified = -1L;
        validatedMaculaSizeBytes = -1L;
        if (sqlPool != null) {
            if (prev != null && !prev.isEmpty()) {
                sqlPool.closePath(prev);
            }
            if (extraPath != null && !extraPath.trim().isEmpty() && !extraPath.trim().equals(prev)) {
                sqlPool.closePath(extraPath.trim());
            }
        }
    }

    private void invalidateMaculaPoolIfChanged(File file) {
        if (file == null) return;
        String abs = file.getAbsolutePath();
        long mod = file.lastModified();
        long len = file.length();
        boolean changed = !abs.equals(validatedMaculaPath)
                || mod != validatedMaculaLastModified
                || len != validatedMaculaSizeBytes;
        if (changed) {
            resetMaculaValidationAndClose(abs);
        }
    }

    private void markPeopleValidated(File f) {
        if (f == null) return;
        validatedPeoplePath = f.getAbsolutePath();
        validatedPeopleLastModified = f.lastModified();
        validatedPeopleSizeBytes = f.length();
    }

    private void resetPeopleValidationAndClose(String extraPath) {
        String prev = validatedPeoplePath;
        validatedPeoplePath = "";
        validatedPeopleLastModified = -1L;
        validatedPeopleSizeBytes = -1L;
        if (sqlPool != null) {
            if (prev != null && !prev.isEmpty()) {
                sqlPool.closePath(prev);
            }
            if (extraPath != null && !extraPath.trim().isEmpty() && !extraPath.trim().equals(prev)) {
                sqlPool.closePath(extraPath.trim());
            }
        }
    }

    private void invalidatePeoplePoolIfChanged(File file) {
        if (file == null) return;
        String abs = file.getAbsolutePath();
        long mod = file.lastModified();
        long len = file.length();
        boolean changed = !abs.equals(validatedPeoplePath)
                || mod != validatedPeopleLastModified
                || len != validatedPeopleSizeBytes;
        if (changed) {
            resetPeopleValidationAndClose(abs);
        }
    }

    // =========================================================================
    // HELPERS — WORKSPACE PÚBLICO, INBOX AUTOMÁTICO E MACULA SQLITE
    // =========================================================================

    private void ensureWorkspaceBootstrappedAsync() {
        if (workspaceBootstrapped || executor == null || !hasStorageAccess()) {
            return;
        }
        executor.execute(() -> {
            try {
                JSObject res = AppWorkspaceStorage.ensureWorkspaceTree();
                if (res != null && res.optBoolean("ok", false)) {
                    workspaceBootstrapped = true;
                }
            } catch (Exception ignored) {
            }
            scheduleExternalModuleCopy();
        });
    }

    /**
     * Cópia automática dos módulos das pastas externas para a pasta
     * do aplicativo (Fabio, 21/12/2026 às 22:39): acorda o serviço
     * em segundo plano (só notificação com o status) quando há
     * módulo de Bíblia/Comentário/Dicionário fora da pasta do
     * aplicativo esperando cópia. Sem mudança desde a última rodada
     * completa, não acorda nada.
     */
    private void scheduleExternalModuleCopy() {
        if (executor == null || registryDb == null || !hasStorageAccess()) return;
        executor.execute(() -> {
            try {
                ExternalModuleCopyService.scheduleIfNeeded(getContext(), registryDb);
            } catch (Exception ignored) {
            }
        });
    }

    /** Aviso do serviço de cópia: módulo novo registrado na pasta do aplicativo. */
    public static void notifyExternalModulesCopied(ExternalModuleCopier.Result result) {
        BibleCorePlugin plugin = activeInstance;
        if (plugin == null || result == null) return;
        try {
            JSObject data = new JSObject();
            data.put("copiedCount", result.copied);
            data.put("alreadyThereCount", result.alreadyThere);
            data.put("pendingCount", result.pendingLeft());
            plugin.notifyListeners("externalModulesCopied", data);
        } catch (Exception ignored) {
        }
    }

    private void mergeConvertedBiblesIntoInboxResult(JSObject result, JSObject convSummary) {
        if (result == null || convSummary == null) return;
        int convertedCount = convSummary.optInt("convertedCount", 0);
        JSONArray convMoved = convSummary.optJSONArray("moved");
        if (convertedCount <= 0 || convMoved == null || convMoved.length() == 0) {
            return;
        }

        JSArray mergedMoved = new JSArray();
        for (int i = 0; i < convMoved.length(); i++) {
            JSONObject item = convMoved.optJSONObject(i);
            if (item == null) continue;
            String toPath = item.optString("toPath", "").trim();
            if (!toPath.isEmpty() && sqlPool != null) {
                sqlPool.closePath(toPath);
            }
            mergedMoved.put(item);
        }

        JSONArray existingMoved = result.optJSONArray("moved");
        if (existingMoved != null) {
            for (int i = 0; i < existingMoved.length(); i++) {
                Object el = existingMoved.opt(i);
                if (el != null) {
                    mergedMoved.put(el);
                }
            }
        }

        int prevMovedCount = result.optInt("movedCount", 0);
        result.put("moved", mergedMoved);
        result.put("movedCount", prevMovedCount + convertedCount);
        result.put("convertedBiblesCount", convertedCount);
        result.put("touchedModules", true);
        result.put("hasChanges", true);
    }

    /**
     * Limpeza de versões antigas (ModuleVersionCleanup) com o resumo
     * anexado ao resultado: quantas saíram, quais, e falha relatada
     * em organizeErrors quando o resultado tem esse campo — apagar
     * que falhou nunca vira sucesso fingido.
     */
    private void attachOldVersionCleanup(JSObject result) {
        if (result == null || registryDb == null) return;
        JSObject cleanup = ModuleVersionCleanup.cleanupOldVersions(registryDb, sqlPool);
        int deleted = cleanup.optInt("deletedCount", 0);
        result.put("oldVersionsDeletedCount", deleted);
        result.put("oldVersionsDeletedNames", cleanup.optJSONArray("deletedNames"));
        result.put("oldVersionsDeleteFailedCount",
                cleanup.optInt("failedCount", 0));
        result.put("oldVersionsDeleteFailedNames",
                cleanup.optJSONArray("failedNames"));
        JSONArray failed = cleanup.optJSONArray("failedNames");
        if (failed != null && failed.length() > 0) {
            JSONArray errors = result.optJSONArray("organizeErrors");
            if (errors == null) {
                errors = new JSArray();
                result.put("organizeErrors", errors);
            }
            for (int i = 0; i < failed.length() && errors.length() < 40; i++) {
                errors.put("Não consegui apagar a versão antiga "
                        + failed.optString(i, "") + "; ela continua no aparelho.");
            }
        }
    }

    private void applyPostInboxHooks(JSObject result) {
        if (result == null) return;
        boolean touchedModules = result.optBoolean("touchedModules", false);
        String movedPeoplePath = result.optString("movedPeoplePath", "");
        String movedMaculaPath = result.optString("movedMaculaPath", "");

        JSONArray movedArr = result.optJSONArray("moved");
        if (movedArr != null) {
            for (int i = 0; i < movedArr.length(); i++) {
                JSONObject item = movedArr.optJSONObject(i);
                if (item == null) continue;
                String destKey = item.optString("destinationKey", "");
                String toPath = item.optString("toPath", "");
                if (isModuleDestinationKey(destKey)) {
                    touchedModules = true;
                } else if ("peopleDbDir".equals(destKey) && !toPath.isEmpty()) {
                    movedPeoplePath = toPath;
                } else if ("maculaDbDir".equals(destKey) && !toPath.isEmpty()) {
                    movedMaculaPath = toPath;
                }
            }
        }

        boolean sourcesUpdated = false;
        boolean peopleUpdated = false;
        boolean maculaUpdated = false;

        JSONArray pendingSwaps = result.optJSONArray("pendingModuleSwaps");
        if (pendingSwaps != null && pendingSwaps.length() > 0) {
            touchedModules = true;
        }
        if (touchedModules) {
            boolean workspaceSynced = syncWorkspaceModulesSource();
            boolean applicationsSynced = syncApplicationsSource();
            sourcesUpdated = workspaceSynced || applicationsSynced;
            // D2: só com registro+abertura conferidos a cópia retida da
            // antiga é liberada; falhou, a antiga volta e registra de novo.
            if (verifyPendingModuleSwaps(result)) {
                sourcesUpdated = true;
            }
        }
        // Só a versão mais nova de cada módulo fica (Fabio,
        // 21/12/2026): depois de registrar a nova, as antigas do
        // mesmo módulo são apagadas; sem módulo novo, limpa as já
        // acumuladas. A que fica precisa estar registrada e íntegra
        // — versão nova que falhou não derruba a antiga.
        attachOldVersionCleanup(result);
        if (result.optInt("oldVersionsDeletedCount", 0) > 0) {
            sourcesUpdated = true;
            result.put("hasChanges", true);
            scheduleCommentaryIndexSync(true);
            scheduleDictionaryIndexSync(true);
        }
        if (!movedPeoplePath.isEmpty()) {
            peopleUpdated = tryAutoBindPeopleDb(movedPeoplePath);
        }
        if (!movedMaculaPath.isEmpty()) {
            maculaUpdated = tryAutoBindMaculaDb(movedMaculaPath);
        }

        result.put("sourcesUpdated", sourcesUpdated);
        result.put("applicationsRegistered", lastApplicationsRegisteredCount);
        result.put("applicationsRejected", lastApplicationsRejectedNames);
        result.put("peopleUpdated", peopleUpdated);
        result.put("maculaUpdated", maculaUpdated);
        if (sourcesUpdated) {
            result.put("sources", registryDb.listSources());
            result.put("modules", registryDb.listModules(null));
        }
    }

    private boolean isModuleDestinationKey(String destKey) {
        return "modulesBibles".equals(destKey)
                || "modulesCommentaries".equals(destKey)
                || "modulesDictionaries".equals(destKey)
                || "modulesApplications".equals(destKey)
                || "modulesExegesis".equals(destKey)
                || "modulesMaps".equals(destKey);
    }

    /**
     * Fecha o ciclo D2 das trocas pendentes do organizador: a nova já
     * está no caminho final e a antiga retida em .gb-old. Confere
     * registro (lista crua, caminho final + tipo certo) e abertura;
     * só então libera a retida. Falhou: a nova sai para quarentena em
     * Download, a retida volta ao caminho final, registra de novo e
     * confere a abertura da antiga. Livro (.bok) não registra
     * automaticamente (só via Adicionar fonte) e mapa/devocional/
     * theWord/e-Sword não têm inspeção hoje: resíduo declarado, troca
     * protegida só pela cópia retida. Devolve true se algo mudou no
     * registro (rollback/resincronização).
     */
    private boolean verifyPendingModuleSwaps(JSObject result) {
        if (result == null) return false;
        JSONArray pending = result.optJSONArray("pendingModuleSwaps");
        if (pending == null || pending.length() == 0) return false;
        boolean registryChanged = false;
        int verified = 0;
        int rollbacks = 0;
        JSArray rollbackNames = new JSArray();
        JSArray residues = new JSArray();
        for (int i = 0; i < pending.length(); i++) {
            JSONObject swap = pending.optJSONObject(i);
            if (swap == null) continue;
            String name = swap.optString("name", "");
            String finalPath = swap.optString("finalPath", "");
            String retainedPath = swap.optString("retainedPath", "");
            String kind = swap.optString("resourceKind", "");
            String formatId = swap.optString("formatId", "");
            File finalFile = new File(finalPath);
            File retained = retainedPath.isEmpty() ? null : new File(retainedPath);

            if (kind.isEmpty()) {
                residues.put(name + ": sem inspeção/registro conferido hoje "
                        + "(mapa/devocional/theWord/e-Sword/SQLite genérico); "
                        + "troca protegida só pela cópia retida, liberada após "
                        + "instalação conferida em tamanho.");
                releaseRetainedCopy(result, name, retained);
                verified++;
                continue;
            }
            if ("book".equals(kind)) {
                String opening = StorageBrowser.verifyModuleOpening(
                        finalFile, kind, formatId, sqlPool);
                if (opening.isEmpty()) {
                    residues.put(name + ": livro aberto e conferido, mas não é "
                            + "registrado automaticamente; registre em "
                            + "Configurações → Fontes → Adicionar fonte.");
                    releaseRetainedCopy(result, name, retained);
                    verified++;
                } else if (rollbackModuleSwap(result, name, finalFile, retained, kind, formatId,
                        "abertura do livro novo falhou (" + opening + ")")) {
                    registryChanged = true;
                    rollbacks++;
                    rollbackNames.put(name);
                }
                continue;
            }
            String failure = "";
            if (!isRegisteredAtPath(finalPath, kind)) {
                failure = "não entrou no registro no caminho final";
            } else {
                String opening = StorageBrowser.verifyModuleOpening(
                        finalFile, kind, formatId, sqlPool);
                if (!opening.isEmpty()) {
                    failure = "registro ok, mas a abertura falhou (" + opening + ")";
                }
            }
            if (failure.isEmpty()) {
                releaseRetainedCopy(result, name, retained);
                verified++;
            } else if (rollbackModuleSwap(result, name, finalFile, retained, kind, formatId, failure)) {
                registryChanged = true;
                rollbacks++;
                rollbackNames.put(name);
            }
        }
        result.put("pendingModuleSwaps", new JSArray());
        result.put("moduleSwapsVerifiedCount", verified);
        result.put("moduleSwapRollbacksCount", rollbacks);
        result.put("moduleSwapRollbackNames", rollbackNames);
        result.put("moduleSwapResidues", residues);
        return registryChanged;
    }

    private boolean isRegisteredAtPath(String path, String kind) {
        if (registryDb == null || path == null || path.isEmpty()) return false;
        try {
            JSONArray modules = registryDb.listAllModuleRecords();
            for (int i = 0; i < modules.length(); i++) {
                JSONObject m = modules.optJSONObject(i);
                if (m != null
                        && path.equals(m.optString("path", ""))
                        && kind.equals(m.optString("resourceKind", ""))) {
                    return true;
                }
            }
        } catch (Exception ignored) {
        }
        return false;
    }

    private void releaseRetainedCopy(JSObject result, String name, File retained) {
        if (retained == null || !retained.exists()) return;
        if (!retained.delete()) {
            appendSwapError(result, "Módulo " + name + " conferido, mas não consegui "
                    + "apagar a cópia retida da versão antiga (" + retained.getAbsolutePath()
                    + "); ela continua no aparelho.");
        }
    }

    /**
     * Volta a antiga retida ao caminho final e registra de novo.
     * Devolve true se mexeu no registro (resincronizou).
     */
    private boolean rollbackModuleSwap(
            JSObject result, String name, File finalFile, File retained,
            String kind, String formatId, String failure) {
        String finalPath = finalFile.getAbsolutePath();
        try {
            sqlPool.closePath(finalPath);
        } catch (Exception ignored) {
        }
        File quarantine = uniqueQuarantinePath(finalFile.getName());
        boolean newRemoved = !finalFile.exists() || finalFile.renameTo(quarantine);
        if (!newRemoved) {
            appendSwapError(result, "Módulo novo " + name + " falhou (" + failure
                    + ") e não consegui tirá-lo do caminho final; a cópia retida da "
                    + "antiga foi preservada em "
                    + (retained != null ? retained.getAbsolutePath() : "(sem cópia)")
                    + " para recuperação.");
            return false;
        }
        boolean oldRestored = false;
        if (retained != null && retained.isFile()) {
            oldRestored = retained.renameTo(finalFile);
        }
        syncWorkspaceModulesSource();
        syncApplicationsSource();
        String oldState;
        if (oldRestored) {
            String opening = StorageBrowser.verifyModuleOpening(
                    finalFile, kind, formatId, sqlPool);
            boolean registered = "book".equals(kind) || isRegisteredAtPath(finalPath, kind);
            oldState = opening.isEmpty() && registered
                    ? "a versão antiga voltou, foi registrada de novo e abre"
                    : "a versão antiga voltou ao caminho, mas a conferência dela falhou ("
                    + (opening.isEmpty() ? "não registrou" : opening) + ")";
        } else {
            oldState = retained == null
                    ? "não havia versão antiga instalada"
                    + (isRegisteredAtPath(finalPath, kind)
                    ? " (o registro do caminho sai na próxima sincronização "
                    + "com módulos válidos)" : "")
                    : "não consegui restaurar a cópia retida da antiga ("
                    + retained.getAbsolutePath() + ")";
        }
        appendSwapError(result, "Módulo novo " + name + " recusado depois da troca ("
                + failure + "); ele ficou em quarentena em EstudoBiblico/Download ("
                + quarantine.getName() + ") e " + oldState + ".");
        return true;
    }

    private File uniqueQuarantinePath(String fileName) {
        File inbox = AppWorkspaceStorage.getDownloadInboxDir();
        if (!inbox.exists()) inbox.mkdirs();
        String low = fileName.toLowerCase(Locale.ROOT);
        String[] compounds = {".bbl.mybible", ".cmt.mybible", ".dct.mybible",
                ".bok.mybible", ".map.mybible", ".dev.mybible"};
        String ext = "";
        for (String compound : compounds) {
            if (low.endsWith(compound)) {
                ext = fileName.substring(fileName.length() - compound.length());
                break;
            }
        }
        if (ext.isEmpty()) {
            int dot = fileName.lastIndexOf('.');
            if (dot > 0) ext = fileName.substring(dot);
        }
        String stem = fileName.substring(0, fileName.length() - ext.length());
        for (int i = 0; i < 1000; i++) {
            File cand = new File(inbox, stem + ".gb-quarentena-"
                    + System.nanoTime() + (i == 0 ? "" : "-" + i) + ext);
            if (!cand.exists()) return cand;
        }
        return new File(inbox, stem + ".gb-quarentena-" + System.currentTimeMillis() + ext);
    }

    private void appendSwapError(JSObject result, String message) {
        JSONArray errors = result.optJSONArray("organizeErrors");
        if (errors == null) {
            errors = new JSArray();
            result.put("organizeErrors", errors);
        }
        if (errors.length() < 40) errors.put(message);
        JSONArray batchErrors = result.optJSONArray("errors");
        if (batchErrors != null && batchErrors.length() < 20) {
            batchErrors.put(message);
        }
    }

    // Módulos de Aplicações (.ebapp): pasta padrão própria, um único dono
    // de registro; largar o arquivo nela e atualizar fontes já registra.
    private boolean syncApplicationsSource() {
        try {
            AppWorkspaceStorage.ensureWorkspaceTree();
            File appsDir = AppWorkspaceStorage.getSubfolder("modulesApplications");
            if (!appsDir.exists() || !appsDir.isDirectory()) return false;
            List<String> extensions = StorageBrowser.getExtensionsForFormat("eb_app");
            List<File> files = StorageBrowser.collectTargetFiles(appsDir, "folder", true, extensions);
            List<ContentValues> validModules = new ArrayList<>();
            List<String> rejected = new ArrayList<>();
            for (File f : files) {
                StorageBrowser.Inspection inspection =
                        StorageBrowser.inspectMySwordModuleDetailed(f, "application", "eb_app", sqlPool);
                if (inspection.values != null) {
                    validModules.add(inspection.values);
                    // Garante que a próxima leitura abra o arquivo atual,
                    // não uma conexão antiga do pool para cópia substituída.
                    sqlPool.closePath(f.getAbsolutePath());
                } else {
                    String reason = inspection.rejectionReason == null
                            || inspection.rejectionReason.trim().isEmpty()
                            ? "motivo não informado pela inspeção"
                            : inspection.rejectionReason.trim();
                    rejected.add(f.getName() + ": " + reason);
                }
            }
            lastApplicationsRegisteredCount = validModules.size();
            lastApplicationsRejectedNames = String.join(", ", rejected);
            long sourceId = registryDb.upsertSource(
                    appsDir.getAbsolutePath(),
                    "folder",
                    true,
                    "application",
                    "eb_app",
                    "EstudoBiblico/Modulos/Aplicacoes"
            );
            registryDb.replaceModulesForSource(sourceId, validModules);
            // Só é "atualizado" se algo entrou no registro; pasta vazia ou
            // todos recusados não pode virar mensagem de sucesso.
            return !validModules.isEmpty();
        } catch (Exception e) {
            lastApplicationsRegisteredCount = 0;
            String message = e.getMessage();
            lastApplicationsRejectedNames = "falha ao sincronizar a pasta de Aplicações: "
                    + e.getClass().getSimpleName()
                    + (message == null || message.trim().isEmpty() ? "" : ": " + message.trim());
            return false;
        }
    }

    /**
     * Diagnóstico dos módulos de Aplicações para o relatório de abertura:
     * permissão, pastas procuradas (EstudoBiblico/Download
     * e Modulos/Aplicacoes — nunca o Downloads do Android, regra do Fabio), o que há nelas com nome de módulo e quantos
     * .ebapp estão registrados. É o que permite ver a causa na captura,
     * sem adivinhação.
     */
    @PluginMethod
    public void diagnoseEbAppModules(PluginCall call) {
        executor.execute(() -> {
            try {
                JSObject ret = new JSObject();
                ret.put("storageAccess", hasStorageAccess());
                JSArray folders = new JSArray();
                List<File> dirs = new ArrayList<>();
                // Só pastas do aplicativo: nunca o Downloads do Android.
                dirs.add(AppWorkspaceStorage.getDownloadInboxDir());
                dirs.add(AppWorkspaceStorage.getSubfolder("modulesApplications"));
                Set<String> seen = new HashSet<>();
                for (File dir : dirs) {
                    if (dir == null) continue;
                    String path = dir.getAbsolutePath();
                    if (!seen.add(path)) continue;
                    JSObject folder = new JSObject();
                    folder.put("path", path);
                    folder.put("exists", dir.isDirectory());
                    folder.put("canRead", dir.isDirectory() && dir.canRead());
                    JSArray names = new JSArray();
                    collectModuleLikeNames(dir, 0, names);
                    folder.put("moduleFiles", names);
                    folders.put(folder);
                }
                ret.put("folders", folders);
                syncApplicationsSource();
                ret.put("applicationsRegistered", lastApplicationsRegisteredCount);
                ret.put("applicationsRejected", lastApplicationsRejectedNames);
                call.resolve(ret);
            } catch (Exception e) {
                call.reject("Erro ao diagnosticar módulos de Aplicações: " + e.getMessage());
            }
        });
    }

    private void collectModuleLikeNames(File dir, int depth, JSArray out) {
        if (dir == null || depth > 2 || out.length() >= 40) return;
        File[] children = null;
        try {
            children = dir.listFiles();
        } catch (Exception ignored) {
        }
        if (children == null) return;
        for (File child : children) {
            if (child == null || child.getName().startsWith(".")) continue;
            if (child.isFile()) {
                String low = child.getName().toLowerCase(Locale.ROOT);
                if (low.contains(".ebapp") || low.contains(".mybible")) {
                    out.put(child.getName());
                    if (out.length() >= 40) return;
                }
            } else if (child.isDirectory() && depth < 2) {
                collectModuleLikeNames(child, depth + 1, out);
            }
        }
    }

    private boolean syncWorkspaceModulesSource() {
        try {
            File modulesDir = AppWorkspaceStorage.getSubfolder("modules");
            if (!modulesDir.exists() || !modulesDir.isDirectory()) return false;

            List<String> extensions = StorageBrowser.getExtensionsForFormat("mysword_all");
            List<File> files = StorageBrowser.collectTargetFiles(modulesDir, "folder", true, extensions);
            List<ContentValues> validModules = new ArrayList<>();

            for (File f : files) {
                ContentValues meta = StorageBrowser.inspectMySwordModule(f, "mixed", "mysword_all", sqlPool);
                if (meta != null) {
                    validModules.add(meta);
                }
            }

            if (validModules.isEmpty()) return false;

            long sourceId = registryDb.upsertSource(
                    modulesDir.getAbsolutePath(),
                    "folder",
                    true,
                    "mixed",
                    "mysword_all",
                    "EstudoBiblico/Modulos"
            );
            registryDb.replaceModulesForSource(sourceId, validModules);
            scheduleCommentaryIndexSync(true);
            scheduleDictionaryIndexSync(true);
            return true;
        } catch (Exception ignored) {
            return false;
        }
    }

    private boolean tryAutoBindPeopleDb(String candidatePath) {
        if (candidatePath == null || candidatePath.trim().isEmpty()) return false;
        String clean = candidatePath.trim();
        try {
            resetPeopleValidationAndClose(clean);
            if (!validatePeopleDatabase(clean)) {
                sqlPool.closePath(clean);
                return false;
            }
            savePeoplePath(clean);
            markPeopleValidated(new File(clean));
            return true;
        } catch (Exception ignored) {
            return false;
        }
    }

    private boolean tryAutoBindMaculaDb(String candidatePath) {
        if (candidatePath == null || candidatePath.trim().isEmpty()) return false;
        String clean = candidatePath.trim();
        try {
            resetMaculaValidationAndClose(clean);
            if (!validateMaculaDatabase(clean)) {
                sqlPool.closePath(clean);
                return false;
            }
            saveMaculaPath(clean);
            markMaculaValidated(new File(clean));
            return true;
        } catch (Exception ignored) {
            return false;
        }
    }

    private File findPeopleDbInWorkspace() {
        File dir = AppWorkspaceStorage.getSubfolder("peopleDbDir");
        if (!dir.exists() || !dir.isDirectory()) return null;
        File[] files = dir.listFiles();
        if (files == null || files.length == 0) return null;

        List<File> candidates = new ArrayList<>();
        for (File f : files) {
            if (f != null && f.isFile() && f.canRead() && isPeopleCandidateFile(f.getName())) {
                candidates.add(f);
            }
        }
        candidates.sort((a, b) -> {
            int pa = peopleFilePriority(a.getName());
            int pb = peopleFilePriority(b.getName());
            if (pa != pb) return Integer.compare(pa, pb);
            return PtTextOrder.compare(a.getName(), b.getName());
        });

        for (File cand : candidates) {
            String p = cand.getAbsolutePath();
            if (validatePeopleDatabase(p)) {
                return cand;
            }
            sqlPool.closePath(p);
        }
        return null;
    }

    private Set<String> listSqliteTables(String dbPath) {
        Set<String> set = new HashSet<>();
        try {
            JSArray tables = sqlPool.query(
                    dbPath,
                    "SELECT LOWER(name) AS name FROM sqlite_master WHERE type='table'",
                    null
            );
            for (int i = 0; i < tables.length(); i++) {
                JSONObject row = tables.optJSONObject(i);
                if (row == null) continue;
                String name = row.optString("name", "").trim();
                if (!name.isEmpty()) set.add(name);
            }
        } catch (Exception ignored) {
        }
        return set;
    }

    private boolean isMaculaTableSetValid(Set<String> tables) {
        if (tables == null || !tables.contains("tokens")) return false;
        return tables.contains("syntax_trees")
                || tables.contains("nt_conditionals")
                || tables.contains("speaker_quotations")
                || tables.contains("macula_meta");
    }

    private boolean validateMaculaDatabase(String dbPath) {
        return isMaculaTableSetValid(listSqliteTables(dbPath));
    }

    private String readSavedMaculaPath() {
        SharedPreferences prefs = getContext().getSharedPreferences(MACULA_PREFS_NAME, Context.MODE_PRIVATE);
        String saved = prefs.getString(KEY_MACULA_DB_PATH, "");
        return saved != null ? saved.trim() : "";
    }

    private void saveMaculaPath(String path) {
        SharedPreferences prefs = getContext().getSharedPreferences(MACULA_PREFS_NAME, Context.MODE_PRIVATE);
        prefs.edit().putString(KEY_MACULA_DB_PATH, path != null ? path.trim() : "").apply();
    }

    private String buildExternalStorageDocId(String dirPath) {
        if (dirPath == null || dirPath.trim().isEmpty()) return null;
        String clean = dirPath.trim();
        while (clean.length() > 1 && clean.endsWith("/")) {
            clean = clean.substring(0, clean.length() - 1);
        }

        String primaryRoot = Environment.getExternalStorageDirectory().getAbsolutePath();
        while (primaryRoot.length() > 1 && primaryRoot.endsWith("/")) {
            primaryRoot = primaryRoot.substring(0, primaryRoot.length() - 1);
        }

        if (clean.equals(primaryRoot) || clean.equals("/sdcard")) {
            return "primary:";
        }
        if (clean.startsWith(primaryRoot + "/")) {
            return "primary:" + clean.substring(primaryRoot.length() + 1);
        }
        if (clean.startsWith("/sdcard/")) {
            return "primary:" + clean.substring("/sdcard/".length());
        }
        if (clean.startsWith("/storage/")) {
            String rest = clean.substring("/storage/".length());
            int slash = rest.indexOf('/');
            if (slash > 0) {
                String vol = rest.substring(0, slash);
                String rel = rest.substring(slash + 1);
                if (!"emulated".equalsIgnoreCase(vol) && !"self".equalsIgnoreCase(vol)) {
                    return vol + ":" + rel;
                }
            } else if (!rest.isEmpty() && !"emulated".equalsIgnoreCase(rest) && !"self".equalsIgnoreCase(rest)) {
                return rest + ":";
            }
        }
        return null;
    }

    private String tryOpenFolderIntent(File parentDir, Uri docUri) {
        if (docUri != null) {
            Intent dirIntent = new Intent(Intent.ACTION_VIEW);
            dirIntent.setDataAndType(docUri, DocumentsContract.Document.MIME_TYPE_DIR);
            dirIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_GRANT_READ_URI_PERMISSION);
            if (safeStartActivity(dirIntent)) {
                return "documents_dir";
            }

            Intent folderIntent = new Intent(Intent.ACTION_VIEW);
            folderIntent.setDataAndType(docUri, "resource/folder");
            folderIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_GRANT_READ_URI_PERMISSION);
            if (safeStartActivity(folderIntent)) {
                return "resource_folder";
            }

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                Intent treeIntent = new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE);
                treeIntent.putExtra(DocumentsContract.EXTRA_INITIAL_URI, docUri);
                treeIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_GRANT_READ_URI_PERMISSION);
                if (safeStartActivity(treeIntent)) {
                    return "document_tree";
                }
            }
        }

        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.N && parentDir != null) {
            Intent legacyIntent = new Intent(Intent.ACTION_VIEW);
            legacyIntent.setDataAndType(Uri.fromFile(parentDir), "resource/folder");
            legacyIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            if (safeStartActivity(legacyIntent)) {
                return "legacy_file_uri";
            }
        }

        return null;
    }

    private boolean safeStartActivity(Intent intent) {
        try {
            if (getActivity() != null) {
                getActivity().startActivity(intent);
                return true;
            }
            getContext().startActivity(intent);
            return true;
        } catch (ActivityNotFoundException | SecurityException e) {
            return false;
        } catch (Exception e) {
            return false;
        }
    }

    private boolean isPeopleCandidateFile(String fileName) {
        if (fileName == null) return false;
        String low = fileName.toLowerCase(Locale.ROOT);
        if (low.endsWith(".bbl.mybible")
                || low.endsWith(".cmt.mybible")
                || low.endsWith(".dct.mybible")
                || low.endsWith(".map.mybible")
                || low.endsWith(".bok.mybible")
                || low.endsWith(".dev.mybible")) {
            return false;
        }
        return low.endsWith(".mybible")
                || low.endsWith(".sqlite")
                || low.endsWith(".sqlite3")
                || low.endsWith(".db");
    }

    private int peopleFilePriority(String fileName) {
        String low = fileName != null ? fileName.toLowerCase(Locale.ROOT) : "";
        if (low.equals("peopledata.mybible")) return 0;
        if (low.contains("people") || low.contains("pessoa") || low.contains("genealog")) return 1;
        return 2;
    }

    private boolean validatePeopleDatabase(String dbPath) {
        Set<String> tables = listSqliteTables(dbPath);
        return tables.contains("people") && tables.contains("verse") && tables.contains("family_tree");
    }

    private long querySingleCount(String dbPath, String sql) {
        try {
            JSArray rows = sqlPool.query(dbPath, sql, null);
            if (rows.length() > 0) {
                JSONObject first = rows.optJSONObject(0);
                if (first != null) {
                    return first.optLong("cnt", 0L);
                }
            }
        } catch (Exception ignored) {
        }
        return 0L;
    }

    private String readSavedPeoplePath() {
        SharedPreferences prefs = getContext().getSharedPreferences(PEOPLE_PREFS_NAME, Context.MODE_PRIVATE);
        String saved = prefs.getString(KEY_PEOPLE_DB_PATH, "");
        return saved != null ? saved.trim() : "";
    }

    private void savePeoplePath(String path) {
        SharedPreferences prefs = getContext().getSharedPreferences(PEOPLE_PREFS_NAME, Context.MODE_PRIVATE);
        prefs.edit().putString(KEY_PEOPLE_DB_PATH, path != null ? path.trim() : "").apply();
    }

    private List<CommentaryIndexDb.ModuleMeta> loadCommentaryMetaList() {
        JSArray arr = registryDb.listModules("commentary");
        List<CommentaryIndexDb.ModuleMeta> list = new ArrayList<>();
        for (int i = 0; i < arr.length(); i++) {
            JSONObject o = arr.optJSONObject(i);
            if (o == null) continue;
            String path = o.optString("path", "");
            if (path.isEmpty()) continue;
            long size = o.optLong("fileSize", 0L);
            long mod = o.optLong("lastModified", 0L);
            list.add(new CommentaryIndexDb.ModuleMeta(path, size, mod));
        }
        return list;
    }

    private void scheduleCommentaryIndexSync(boolean forceQueue) {
        if (commentaryIndexDb == null || indexExecutor == null || !hasStorageAccess()) {
            return;
        }
        if (!forceQueue && commentaryIndexDb.isIndexing()) {
            return;
        }
        indexExecutor.execute(() -> {
            try {
                List<CommentaryIndexDb.ModuleMeta> mods = loadCommentaryMetaList();
                commentaryIndexDb.syncModules(mods);
            } catch (Exception ignored) {
            }
        });
    }

    private List<DictionaryIndexDb.ModuleMeta> loadDictionaryMetaList() {
        JSArray arr = registryDb.listModules("dictionary");
        List<DictionaryIndexDb.ModuleMeta> list = new ArrayList<>();
        for (int i = 0; i < arr.length(); i++) {
            JSONObject o = arr.optJSONObject(i);
            if (o == null) continue;
            String path = o.optString("path", "");
            if (path.isEmpty()) continue;
            long size = o.optLong("fileSize", 0L);
            long mod = o.optLong("lastModified", 0L);
            list.add(new DictionaryIndexDb.ModuleMeta(path, size, mod));
        }
        return list;
    }

    private void scheduleDictionaryIndexSync(boolean forceQueue) {
        if (dictionaryIndexDb == null || dictIndexExecutor == null || !hasStorageAccess()) {
            return;
        }
        if (!forceQueue && dictionaryIndexDb.isIndexing()) {
            return;
        }
        dictIndexExecutor.execute(() -> {
            try {
                List<DictionaryIndexDb.ModuleMeta> mods = loadDictionaryMetaList();
                dictionaryIndexDb.syncModules(mods);
            } catch (Exception ignored) {
            }
        });
    }

    @PluginMethod
    public void readClipboard(PluginCall call) {
        if (getActivity() == null) {
            JSObject out = new JSObject();
            out.put("ok", false);
            out.put("text", "");
            call.resolve(out);
            return;
        }
        getActivity().runOnUiThread(() -> {
            JSObject out = new JSObject();
            try {
                Context ctx = getContext();
                ClipboardManager cm = (ClipboardManager) ctx.getSystemService(Context.CLIPBOARD_SERVICE);
                String text = "";
                if (cm != null && cm.hasPrimaryClip()) {
                    ClipData clip = cm.getPrimaryClip();
                    if (clip != null && clip.getItemCount() > 0) {
                        CharSequence cs = clip.getItemAt(0).coerceToText(ctx);
                        if (cs != null) text = cs.toString();
                    }
                }
                out.put("ok", true);
                out.put("text", text);
            } catch (Exception e) {
                out.put("ok", false);
                out.put("text", "");
            }
            call.resolve(out);
        });
    }

    @PluginMethod
    public void writeClipboard(PluginCall call) {
        final String text = call.getString("text", "");
        if (getActivity() == null) {
            JSObject out = new JSObject();
            out.put("ok", false);
            call.resolve(out);
            return;
        }
        getActivity().runOnUiThread(() -> {
            JSObject out = new JSObject();
            try {
                Context ctx = getContext();
                ClipboardManager cm = (ClipboardManager) ctx.getSystemService(Context.CLIPBOARD_SERVICE);
                if (cm != null) {
                    cm.setPrimaryClip(ClipData.newPlainText("EstudoBiblico", text));
                    out.put("ok", true);
                } else {
                    out.put("ok", false);
                }
            } catch (Exception e) {
                out.put("ok", false);
            }
            call.resolve(out);
        });
    }


    // Salva documento de texto em pasta visível (Documents/EstudoBiblico) e
    // confere o arquivo gravado antes de responder. Download via Blob no
    // WebView do Capacitor não gera arquivo visível no Android.
    private File writeVisibleTextDocument(String fileName, String content) throws Exception {
        String safeName = fileName == null ? "" : fileName.replaceAll("[\\\\/:*?\"<>|]", "_").trim();
        if (safeName.isEmpty() || safeName.equals(".") || safeName.equals("..")) {
            safeName = "documento.md";
        }
        File docs = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOCUMENTS);
        File dir = new File(docs, "EstudoBiblico");
        if (!dir.exists() && !dir.mkdirs()) {
            throw new Exception("não foi possível criar a pasta " + dir.getAbsolutePath());
        }
        File out = new File(dir, safeName);
        // O destino final tem que ficar dentro da pasta do aplicativo.
        if (!out.getCanonicalPath().startsWith(dir.getCanonicalPath() + File.separator)) {
            throw new Exception("nome de documento inválido");
        }
        try (OutputStreamWriter writer = new OutputStreamWriter(
                new FileOutputStream(out), StandardCharsets.UTF_8)) {
            writer.write(content == null ? "" : content);
            writer.flush();
        }
        if (!out.isFile() || out.length() <= 0) {
            throw new Exception("o arquivo não foi gravado em " + out.getAbsolutePath());
        }
        return out;
    }

    @PluginMethod
    public void saveTextDocument(PluginCall call) {
        String fileName = call.getString("fileName", "documento.md");
        String content = call.getString("content", "");
        executor.execute(() -> {
            try {
                File out = writeVisibleTextDocument(fileName, content);
                JSObject ret = new JSObject();
                ret.put("ok", true);
                ret.put("path", out.getAbsolutePath());
                ret.put("fileName", out.getName());
                ret.put("sizeBytes", out.length());
                call.resolve(ret);
            } catch (Exception e) {
                call.reject(userFacingReject(e, "Não foi possível salvar o documento."));
            }
        });
    }

    @PluginMethod
    public void shareTextDocument(PluginCall call) {
        String fileName = call.getString("fileName", "documento.md");
        String content = call.getString("content", "");
        String mimeType = call.getString("mimeType", "text/markdown");
        String title = call.getString("title", "Compartilhar documento");
        executor.execute(() -> {
            try {
                File out = writeVisibleTextDocument(fileName, content);
                Uri uri = FileProvider.getUriForFile(
                        getContext(),
                        getContext().getPackageName() + ".fileprovider",
                        out);
                Intent send = new Intent(Intent.ACTION_SEND);
                send.setType(mimeType == null || mimeType.trim().isEmpty() ? "text/plain" : mimeType);
                send.putExtra(Intent.EXTRA_STREAM, uri);
                send.putExtra(Intent.EXTRA_SUBJECT, title);
                send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                Intent chooser = Intent.createChooser(send, title);
                chooser.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                getActivity().runOnUiThread(() -> {
                    try {
                        getActivity().startActivity(chooser);
                        JSObject ret = new JSObject();
                        ret.put("ok", true);
                        ret.put("path", out.getAbsolutePath());
                        ret.put("fileName", out.getName());
                        ret.put("sizeBytes", out.length());
                        call.resolve(ret);
                    } catch (ActivityNotFoundException e) {
                        call.reject("Nenhum aplicativo disponível para compartilhar o documento.");
                    }
                });
            } catch (Exception e) {
                call.reject(userFacingReject(e, "Não foi possível compartilhar o documento."));
            }
        });
    }


    // ------------------------------------------------------------------
    // Atualização pelo GitHub (AGENTS.md §4.15): baixa o APK da Release
    // pública para o cache do aplicativo, confere tamanho e SHA-256 (se
    // informado) e abre o instalador do Android via FileProvider.
    // Instalação sempre com confirmação do sistema; nunca silenciosa.
    // Mesmo appId: atualização por cima, dados e módulos preservados.
    // ------------------------------------------------------------------

    private File apkUpdateDir() {
        File dir = new File(getContext().getCacheDir(), "updates");
        if (!dir.exists()) dir.mkdirs();
        return dir;
    }

    private String sha256Hex(File file) throws Exception {
        MessageDigest digest = MessageDigest.getInstance("SHA-256");
        try (InputStream in = new FileInputStream(file)) {
            byte[] buffer = new byte[64 * 1024];
            int read;
            while ((read = in.read(buffer)) > 0) digest.update(buffer, 0, read);
        }
        StringBuilder hex = new StringBuilder();
        for (byte b : digest.digest()) hex.append(String.format(Locale.US, "%02x", b));
        return hex.toString();
    }

    // Devolve true se o instalador foi aberto; false se falta a permissão
    // "instalar aplicativos desconhecidos" (abre a tela do sistema).
    private boolean openApkInstaller(File apk) {
        Context context = getContext();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                && !context.getPackageManager().canRequestPackageInstalls()) {
            Intent settings = new Intent(
                    Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                    Uri.parse("package:" + context.getPackageName()));
            settings.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            context.startActivity(settings);
            return false;
        }
        Uri uri = FileProvider.getUriForFile(
                context, context.getPackageName() + ".fileprovider", apk);
        Intent install = new Intent(Intent.ACTION_VIEW);
        install.setDataAndType(uri, "application/vnd.android.package-archive");
        install.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        install.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        context.startActivity(install);
        return true;
    }

    @PluginMethod
    public void downloadAndInstallApk(PluginCall call) {
        String url = call.getString("url", "");
        String fileName = call.getString("fileName", "go-bible.apk");
        long expectedSize = call.getLong("expectedSize", 0L);
        String expectedSha256 = call.getString("sha256", "");
        if (url == null || !url.startsWith("https://")) {
            call.reject("Endereço de download inválido.");
            return;
        }
        try {
            if (!isAllowedApkHost(new URL(url).getHost())) {
                call.reject("Endereço de download não permitido: a atualização só baixa do GitHub oficial.");
                return;
            }
        } catch (Exception e) {
            call.reject("Endereço de download inválido.");
            return;
        }
        String safeName = fileName == null ? "go-bible.apk"
                : fileName.replaceAll("[\\\\/:*?\"<>|]", "_").trim();
        if (safeName.isEmpty() || !safeName.toLowerCase(Locale.US).endsWith(".apk")) {
            safeName = "go-bible.apk";
        }
        final String finalName = safeName;
        executor.execute(() -> {
            HttpURLConnection conn = null;
            try {
                File out = new File(apkUpdateDir(), finalName);
                File part = new File(apkUpdateDir(), finalName + ".part");
                // Redirecionamento manual, conferindo o host de cada
                // salto: seguir automaticamente aceitaria destino
                // qualquer indicado por um servidor comprometido.
                String currentUrl = url;
                int status = 0;
                for (int hop = 0; hop <= 5; hop++) {
                    URL target = new URL(currentUrl);
                    if (!"https".equalsIgnoreCase(target.getProtocol())
                            || !isAllowedApkHost(target.getHost())) {
                        throw new Exception("endereço de download não permitido");
                    }
                    conn = (HttpURLConnection) target.openConnection();
                    conn.setConnectTimeout(15000);
                    conn.setReadTimeout(60000);
                    conn.setInstanceFollowRedirects(false);
                    conn.setRequestProperty("User-Agent", "GoBible-Android");
                    status = conn.getResponseCode();
                    if (status >= 300 && status < 400) {
                        String location = conn.getHeaderField("Location");
                        conn.disconnect();
                        conn = null;
                        if (location == null || location.trim().isEmpty()) {
                            throw new Exception("o GitHub respondeu " + status + " sem destino");
                        }
                        currentUrl = new URL(target, location.trim()).toString();
                        continue;
                    }
                    break;
                }
                if (status < 200 || status >= 300) {
                    throw new Exception("o GitHub respondeu " + status);
                }
                long total = conn.getContentLengthLong();
                if (total <= 0) total = expectedSize;
                long downloaded = 0;
                int lastPercent = -1;
                try (InputStream in = conn.getInputStream();
                     FileOutputStream fos = new FileOutputStream(part)) {
                    byte[] buffer = new byte[64 * 1024];
                    int read;
                    while ((read = in.read(buffer)) > 0) {
                        fos.write(buffer, 0, read);
                        downloaded += read;
                        if (total > 0) {
                            int percent = (int) Math.min(100, downloaded * 100 / total);
                            if (percent != lastPercent) {
                                lastPercent = percent;
                                JSObject progress = new JSObject();
                                progress.put("percent", percent);
                                progress.put("downloaded", downloaded);
                                progress.put("total", total);
                                notifyListeners("apkDownloadProgress", progress);
                            }
                        }
                    }
                    fos.flush();
                }
                if (expectedSize > 0 && part.length() != expectedSize) {
                    part.delete();
                    throw new Exception("tamanho baixado não confere");
                }
                if (expectedSha256 != null && !expectedSha256.trim().isEmpty()
                        && !sha256Hex(part).equalsIgnoreCase(expectedSha256.trim())) {
                    part.delete();
                    throw new Exception("SHA-256 não confere");
                }
                if (out.exists()) out.delete();
                if (!part.renameTo(out)) {
                    throw new Exception("não foi possível concluir o arquivo baixado");
                }
                boolean opened = openApkInstaller(out);
                JSObject ret = new JSObject();
                ret.put("ok", opened);
                ret.put("needsInstallPermission", !opened);
                ret.put("path", out.getAbsolutePath());
                ret.put("sizeBytes", out.length());
                call.resolve(ret);
            } catch (Exception e) {
                call.reject(userFacingReject(e, "Não foi possível baixar a atualização. Confira a conexão e tente de novo."));
            } finally {
                if (conn != null) conn.disconnect();
            }
        });
    }

    @PluginMethod
    public void installDownloadedApk(PluginCall call) {
        String path = call.getString("path", "");
        executor.execute(() -> {
            try {
                File apk = new File(path == null ? "" : path);
                String dirPath = apkUpdateDir().getCanonicalPath();
                if (!apk.isFile() || !apk.getCanonicalPath().startsWith(dirPath + File.separator)) {
                    call.reject("Arquivo de atualização não encontrado. Baixe de novo.");
                    return;
                }
                boolean opened = openApkInstaller(apk);
                JSObject ret = new JSObject();
                ret.put("ok", opened);
                ret.put("needsInstallPermission", !opened);
                ret.put("path", apk.getAbsolutePath());
                call.resolve(ret);
            } catch (Exception e) {
                call.reject(userFacingReject(e, "Não foi possível abrir o instalador da atualização."));
            }
        });
    }

    // Erro para a tela sempre em pt-BR: mensagem nossa conhecida passa,
    // exceção técnica crua vai só para o log.
    private static String userFacingReject(Throwable e, String fallbackPtBr) {
        String m = e == null ? null : e.getMessage();
        if (m != null) {
            String t = m.trim();
            String[] prefixes = {
                "Não foi possível", "Falha ", "Erro ", "Arquivo ",
                "Pasta ", "A pasta", "Permissão", "Informe ",
                "Tempo limite", "Nenhum ", "Nenhuma "
            };
            for (String prefix : prefixes) {
                if (t.startsWith(prefix)) return t;
            }
        }
        Log.e("BibleCore", fallbackPtBr + " [detalhe técnico: " + e + "]", e);
        return fallbackPtBr;
    }

    // Atualização só baixa APK do GitHub oficial (inclui o destino do
    // redirecionamento da Release). Qualquer outro host é recusado.
    private static boolean isAllowedApkHost(String host) {
        if (host == null) return false;
        String h = host.trim().toLowerCase(Locale.US);
        return h.equals("github.com")
            || h.equals("objects.githubusercontent.com")
            || h.equals("release-assets.githubusercontent.com");
    }

    private boolean hasStorageAccess() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            return Environment.isExternalStorageManager();
        }
        return ContextCompat.checkSelfPermission(getContext(), Manifest.permission.READ_EXTERNAL_STORAGE)
                == PackageManager.PERMISSION_GRANTED;
    }
}

// FIM BibleCorePlugin.java

package com.fabio.estudobiblico.plugins;

import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import android.net.Uri;
import android.util.Base64;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.URL;
import java.net.URLDecoder;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.HashMap;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Plugin Capacitor `GoogleDriveBackup` (Fase 5).
 * - OAuth 2.0 nativo com PKCE via navegador do sistema + callback loopback 127.0.0.1.
 * - Escopo mínimo `https://www.googleapis.com/auth/drive.file` (acessa apenas arquivos criados pelo app).
 * - Backup incremental por SHA-256 organizado em EstudoBiblicoDigital/{Biblioteca,Cadernos,Traducoes,Preferencias}.
 * - Restauração segura com validação SQLite antes de substituir o catálogo local.
 */
@CapacitorPlugin(name = "GoogleDriveBackup")
public class GoogleDriveBackupPlugin extends Plugin {

    private static final String PREFS_NAME = "estudo_biblico_gdrive_oauth_v1";
    private static final String DRIVE_SCOPE = "https://www.googleapis.com/auth/drive.file";
    private static final String AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
    private static final String TOKEN_URL = "https://oauth2.googleapis.com/token";
    private static final String DRIVE_FILES_API = "https://www.googleapis.com/drive/v3/files";
    private static final String DRIVE_UPLOAD_API = "https://www.googleapis.com/upload/drive/v3/files";

    private static final String LIBRARY_DB_NAME = "estudo_biblico_library.db";
    private static final String ROOT_FOLDER_NAME = "EstudoBiblicoDigital";
    private static final String SUB_LIBRARY = "Biblioteca";
    private static final String SUB_NOTEBOOKS = "Cadernos";
    private static final String SUB_TRANSLATIONS = "Traducoes";
    private static final String SUB_PREFS = "Preferencias";

    private static final String FILE_LIBRARY = "biblioteca_catalogo.eblib";
    private static final String FILE_NOTEBOOKS = "cadernos_notebook.json";
    private static final String FILE_TRANSLATIONS = "traducoes_ptbr.json";
    private static final String FILE_PREFS = "preferencias_app.json";

    private ExecutorService ioExecutor;

    @Override
    public void load() {
        super.load();
        this.ioExecutor = Executors.newSingleThreadExecutor();
    }

    @Override
    protected void handleOnDestroy() {
        if (ioExecutor != null) {
            ioExecutor.shutdownNow();
            ioExecutor = null;
        }
        super.handleOnDestroy();
    }

    private SharedPreferences prefs() {
        return getContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
    }

    private void runAsync(PluginCall call, Runnable task) {
        if (ioExecutor == null || ioExecutor.isShutdown()) {
            ioExecutor = Executors.newSingleThreadExecutor();
        }
        ioExecutor.execute(() -> {
            try {
                task.run();
            } catch (Throwable t) {
                String msg = t.getMessage();
                call.reject(msg != null && !msg.trim().isEmpty() ? msg : "Erro na comunicação com o Google Drive.");
            }
        });
    }

    // =========================================================================
    // 1. STATUS E DESCONEXÃO
    // =========================================================================

    @PluginMethod
    public void getDriveStatus(PluginCall call) {
        SharedPreferences sp = prefs();
        String refreshToken = sp.getString("refresh_token", "");
        String accessToken = sp.getString("access_token", "");
        boolean connected = !refreshToken.isEmpty() || !accessToken.isEmpty();

        JSObject out = new JSObject();
        out.put("supported", true);
        out.put("connected", connected);
        out.put("hasRefreshToken", !refreshToken.isEmpty());
        out.put("clientIdSaved", !sp.getString("client_id", "").isEmpty());
        out.put("clientIdHint", maskClientId(sp.getString("client_id", "")));
        out.put("lastBackupAt", sp.getLong("last_backup_at", 0L));
        out.put("lastBackupSummary", sp.getString("last_backup_summary", ""));
        out.put("lastRestoreAt", sp.getLong("last_restore_at", 0L));
        call.resolve(out);
    }

    @PluginMethod
    public void disconnectDrive(PluginCall call) {
        prefs().edit()
            .remove("access_token")
            .remove("refresh_token")
            .remove("expires_at")
            .remove("hash_library")
            .remove("hash_notebooks")
            .remove("hash_translations")
            .remove("hash_prefs")
            .apply();
        JSObject out = new JSObject();
        out.put("ok", true);
        call.resolve(out);
    }

    // =========================================================================
    // 2. LOGIN OAUTH 2.0 COM PKCE (LOOPBACK 127.0.0.1 + NAVEGADOR DO SISTEMA)
    // =========================================================================

    @PluginMethod
    public void startOAuthLogin(PluginCall call) {
        final String rawClientId = call.getString("clientId", "").trim();
        final String rawClientSecret = call.getString("clientSecret", "").trim();

        SharedPreferences sp = prefs();
        final String clientId = !rawClientId.isEmpty() ? rawClientId : sp.getString("client_id", "").trim();
        final String clientSecret = !rawClientSecret.isEmpty() ? rawClientSecret : sp.getString("client_secret", "").trim();

        if (clientId.isEmpty()) {
            call.reject("Informe o Client ID OAuth 2.0 (tipo App para computador) antes de conectar.");
            return;
        }

        sp.edit()
            .putString("client_id", clientId)
            .putString("client_secret", clientSecret)
            .apply();

        runAsync(call, () -> {
            ServerSocket server = null;
            try {
                server = new ServerSocket(0, 1, InetAddress.getByName("127.0.0.1"));
                server.setSoTimeout(180_000);
                int port = server.getLocalPort();
                String redirectUri = "http://127.0.0.1:" + port + "/callback";

                String codeVerifier = generateCodeVerifier();
                String codeChallenge = generateCodeChallenge(codeVerifier);
                String state = generateRandomState();

                String authUrl = AUTH_URL
                    + "?client_id=" + urlEnc(clientId)
                    + "&redirect_uri=" + urlEnc(redirectUri)
                    + "&response_type=code"
                    + "&scope=" + urlEnc(DRIVE_SCOPE)
                    + "&access_type=offline"
                    + "&prompt=consent"
                    + "&state=" + urlEnc(state)
                    + "&code_challenge=" + urlEnc(codeChallenge)
                    + "&code_challenge_method=S256";

                Intent browserIntent = new Intent(Intent.ACTION_VIEW, Uri.parse(authUrl));
                browserIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                getContext().startActivity(browserIntent);

                Socket client = server.accept();
                String requestLine = "";
                try (BufferedReader br = new BufferedReader(new InputStreamReader(client.getInputStream(), StandardCharsets.UTF_8));
                     OutputStream os = client.getOutputStream()) {
                    requestLine = br.readLine();
                    String htmlOk = "<!DOCTYPE html><html><head><meta charset=\"utf-8\"><title>Conectado</title>"
                        + "<style>body{font-family:sans-serif;padding:32px;text-align:center;background:#f5f1e8;color:#1f2328;}"
                        + ".box{max-width:420px;margin:40px auto;padding:24px;border-radius:12px;background:#fff;box-shadow:0 4px 16px rgba(0,0,0,.1);}</style>"
                        + "</head><body><div class=\"box\"><h2>Google Drive conectado!</h2>"
                        + "<p>Você já pode fechar esta aba e voltar ao <strong>Estudo Bíblico Digital</strong>.</p></div></body></html>";
                    byte[] bodyBytes = htmlOk.getBytes(StandardCharsets.UTF_8);
                    String httpResp = "HTTP/1.1 200 OK\r\n"
                        + "Content-Type: text/html; charset=utf-8\r\n"
                        + "Content-Length: " + bodyBytes.length + "\r\n"
                        + "Connection: close\r\n\r\n";
                    os.write(httpResp.getBytes(StandardCharsets.UTF_8));
                    os.write(bodyBytes);
                    os.flush();
                } finally {
                    try { client.close(); } catch (Exception ignored) {}
                }

                Map<String, String> params = parseQueryFromRequestLine(requestLine);
                if (params.containsKey("error")) {
                    call.reject("Autorização cancelada ou recusada no Google: " + params.get("error"));
                    return;
                }
                String code = params.get("code");
                String returnedState = params.get("state");
                if (code == null || code.isEmpty()) {
                    call.reject("Código de autorização não recebido do navegador.");
                    return;
                }
                if (returnedState != null && !returnedState.equals(state)) {
                    call.reject("Falha de verificação de segurança (state inválido). Tente novamente.");
                    return;
                }

                StringBuilder form = new StringBuilder();
                form.append("code=").append(urlEnc(code));
                form.append("&client_id=").append(urlEnc(clientId));
                if (!clientSecret.isEmpty()) {
                    form.append("&client_secret=").append(urlEnc(clientSecret));
                }
                form.append("&redirect_uri=").append(urlEnc(redirectUri));
                form.append("&grant_type=authorization_code");
                form.append("&code_verifier=").append(urlEnc(codeVerifier));

                JSONObject tokenJson = postFormJson(TOKEN_URL, form.toString());
                String accessToken = tokenJson.optString("access_token", "");
                String refreshToken = tokenJson.optString("refresh_token", "");
                long expiresIn = tokenJson.optLong("expires_in", 3500L);

                if (accessToken.isEmpty()) {
                    call.reject("O Google não retornou o token de acesso.");
                    return;
                }

                SharedPreferences.Editor ed = prefs().edit();
                ed.putString("access_token", accessToken);
                ed.putLong("expires_at", System.currentTimeMillis() + (expiresIn * 1000L) - 60_000L);
                if (!refreshToken.isEmpty()) {
                    ed.putString("refresh_token", refreshToken);
                }
                ed.apply();

                JSObject out = new JSObject();
                out.put("ok", true);
                out.put("connected", true);
                out.put("hasRefreshToken", !prefs().getString("refresh_token", "").isEmpty());
                call.resolve(out);
            } catch (Exception e) {
                call.reject(e.getMessage() != null ? e.getMessage() : "Tempo esgotado ou erro ao conectar com o Google Drive.");
            } finally {
                if (server != null) {
                    try { server.close(); } catch (Exception ignored) {}
                }
            }
        });
    }

    // =========================================================================
    // 3. BACKUP INCREMENTAL ORGANIZADO NO GOOGLE DRIVE
    // =========================================================================

    @PluginMethod
    public void backupToDrive(PluginCall call) {
        final String notebooksJson = call.getString("notebooksJson", "");
        final String translationsJson = call.getString("translationsJson", "");
        final String prefsJson = call.getString("prefsJson", "");
        final boolean includeLibrary = Boolean.TRUE.equals(call.getBoolean("includeLibrary", true));
        final boolean forceFull = Boolean.TRUE.equals(call.getBoolean("forceFull", false));

        runAsync(call, () -> {
            try {
                String token = ensureValidAccessToken();
                String rootId = findOrCreateFolder(token, ROOT_FOLDER_NAME, null);
                String libFolderId = findOrCreateFolder(token, SUB_LIBRARY, rootId);
                String nbFolderId = findOrCreateFolder(token, SUB_NOTEBOOKS, rootId);
                String trFolderId = findOrCreateFolder(token, SUB_TRANSLATIONS, rootId);
                String prFolderId = findOrCreateFolder(token, SUB_PREFS, rootId);

                int uploaded = 0;
                int skipped = 0;
                JSArray report = new JSArray();
                SharedPreferences sp = prefs();

                // 3.1 Banco SQLite da Biblioteca v6 (.eblib)
                if (includeLibrary) {
                    File snapshot = createLibraryDbSnapshot();
                    if (snapshot != null && snapshot.exists() && snapshot.length() > 0) {
                        try {
                            String sha = sha256File(snapshot);
                            String prevSha = sp.getString("hash_library", "");
                            if (!forceFull && sha.equals(prevSha) && findFileIdByName(token, FILE_LIBRARY, libFolderId) != null) {
                                skipped++;
                                report.put(makeReportItem(FILE_LIBRARY, "skipped", snapshot.length()));
                            } else {
                                byte[] bytes = readFileBytes(snapshot);
                                upsertDriveFile(token, FILE_LIBRARY, "application/octet-stream", libFolderId, bytes);
                                sp.edit().putString("hash_library", sha).apply();
                                uploaded++;
                                report.put(makeReportItem(FILE_LIBRARY, "uploaded", bytes.length));
                            }
                        } finally {
                            //noinspection ResultOfMethodCallIgnored
                            snapshot.delete();
                        }
                    }
                }

                // 3.2 Cadernos do Notebook (.json)
                if (notebooksJson != null && !notebooksJson.trim().isEmpty()) {
                    int[] res = syncJsonAsset(token, FILE_NOTEBOOKS, nbFolderId, notebooksJson, "hash_notebooks", forceFull, report);
                    uploaded += res[0];
                    skipped += res[1];
                }

                // 3.3 Traduções PT-BR salvas (.json)
                if (translationsJson != null && !translationsJson.trim().isEmpty()) {
                    int[] res = syncJsonAsset(token, FILE_TRANSLATIONS, trFolderId, translationsJson, "hash_translations", forceFull, report);
                    uploaded += res[0];
                    skipped += res[1];
                }

                // 3.4 Preferências sem chaves de API (.json)
                if (prefsJson != null && !prefsJson.trim().isEmpty()) {
                    int[] res = syncJsonAsset(token, FILE_PREFS, prFolderId, prefsJson, "hash_prefs", forceFull, report);
                    uploaded += res[0];
                    skipped += res[1];
                }

                long now = System.currentTimeMillis();
                String summary = uploaded + " enviado(s), " + skipped + " inalterado(s)";
                sp.edit()
                    .putLong("last_backup_at", now)
                    .putString("last_backup_summary", summary)
                    .apply();

                JSObject out = new JSObject();
                out.put("ok", true);
                out.put("uploadedCount", uploaded);
                out.put("skippedCount", skipped);
                out.put("backupAt", now);
                out.put("summary", summary);
                out.put("files", report);
                call.resolve(out);
            } catch (Exception e) {
                call.reject(e.getMessage() != null ? e.getMessage() : "Falha ao enviar backup ao Google Drive.");
            }
        });
    }

    // =========================================================================
    // 4. RESTAURAÇÃO A PARTIR DO GOOGLE DRIVE
    // =========================================================================

    @PluginMethod
    public void restoreFromDrive(PluginCall call) {
        final boolean restoreLibrary = Boolean.TRUE.equals(call.getBoolean("restoreLibrary", true));
        final boolean restoreNotebooks = Boolean.TRUE.equals(call.getBoolean("restoreNotebooks", true));
        final boolean restoreTranslations = Boolean.TRUE.equals(call.getBoolean("restoreTranslations", true));
        final boolean restorePrefs = Boolean.TRUE.equals(call.getBoolean("restorePrefs", true));

        runAsync(call, () -> {
            try {
                String token = ensureValidAccessToken();
                String rootId = findFolderId(token, ROOT_FOLDER_NAME, null);
                if (rootId == null) {
                    call.reject("Pasta EstudoBiblicoDigital não encontrada no seu Google Drive. Faça um backup primeiro.");
                    return;
                }

                boolean libraryRestored = false;
                String notebooksJson = "";
                String translationsJson = "";
                String prefsJson = "";

                if (restoreLibrary) {
                    String libFolderId = findFolderId(token, SUB_LIBRARY, rootId);
                    if (libFolderId != null) {
                        String fileId = findFileIdByName(token, FILE_LIBRARY, libFolderId);
                        if (fileId != null) {
                            byte[] dbBytes = downloadDriveFileBytes(token, fileId);
                            if (dbBytes != null && dbBytes.length > 0) {
                                replaceLocalLibraryDb(dbBytes);
                                libraryRestored = true;
                            }
                        }
                    }
                }

                if (restoreNotebooks) {
                    String nbFolderId = findFolderId(token, SUB_NOTEBOOKS, rootId);
                    if (nbFolderId != null) {
                        String fileId = findFileIdByName(token, FILE_NOTEBOOKS, nbFolderId);
                        if (fileId != null) {
                            byte[] b = downloadDriveFileBytes(token, fileId);
                            if (b != null) notebooksJson = new String(b, StandardCharsets.UTF_8);
                        }
                    }
                }

                if (restoreTranslations) {
                    String trFolderId = findFolderId(token, SUB_TRANSLATIONS, rootId);
                    if (trFolderId != null) {
                        String fileId = findFileIdByName(token, FILE_TRANSLATIONS, trFolderId);
                        if (fileId != null) {
                            byte[] b = downloadDriveFileBytes(token, fileId);
                            if (b != null) translationsJson = new String(b, StandardCharsets.UTF_8);
                        }
                    }
                }

                if (restorePrefs) {
                    String prFolderId = findFolderId(token, SUB_PREFS, rootId);
                    if (prFolderId != null) {
                        String fileId = findFileIdByName(token, FILE_PREFS, prFolderId);
                        if (fileId != null) {
                            byte[] b = downloadDriveFileBytes(token, fileId);
                            if (b != null) prefsJson = new String(b, StandardCharsets.UTF_8);
                        }
                    }
                }

                long now = System.currentTimeMillis();
                prefs().edit().putLong("last_restore_at", now).apply();

                JSObject out = new JSObject();
                out.put("ok", true);
                out.put("restoredAt", now);
                out.put("libraryRestored", libraryRestored);
                out.put("notebooksJson", notebooksJson);
                out.put("translationsJson", translationsJson);
                out.put("prefsJson", prefsJson);
                call.resolve(out);
            } catch (Exception e) {
                call.reject(e.getMessage() != null ? e.getMessage() : "Falha ao restaurar backup do Google Drive.");
            }
        });
    }

    // =========================================================================
    // AUXILIARES DE TOKEN, DRIVE API v3 E BANCO SQLITE
    // =========================================================================

    private int[] syncJsonAsset(
        String token,
        String fileName,
        String folderId,
        String jsonContent,
        String hashPrefKey,
        boolean forceFull,
        JSArray report
    ) throws Exception {
        byte[] bytes = jsonContent.getBytes(StandardCharsets.UTF_8);
        String sha = sha256Bytes(bytes);
        SharedPreferences sp = prefs();
        String prevSha = sp.getString(hashPrefKey, "");
        if (!forceFull && sha.equals(prevSha) && findFileIdByName(token, fileName, folderId) != null) {
            report.put(makeReportItem(fileName, "skipped", bytes.length));
            return new int[] { 0, 1 };
        }
        upsertDriveFile(token, fileName, "application/json", folderId, bytes);
        sp.edit().putString(hashPrefKey, sha).apply();
        report.put(makeReportItem(fileName, "uploaded", bytes.length));
        return new int[] { 1, 0 };
    }

    private String ensureValidAccessToken() throws Exception {
        SharedPreferences sp = prefs();
        String access = sp.getString("access_token", "");
        long expiresAt = sp.getLong("expires_at", 0L);
        if (!access.isEmpty() && System.currentTimeMillis() < expiresAt) {
            return access;
        }

        String refresh = sp.getString("refresh_token", "");
        String clientId = sp.getString("client_id", "");
        String clientSecret = sp.getString("client_secret", "");
        if (refresh.isEmpty() || clientId.isEmpty()) {
            throw new IllegalStateException("Sessão do Google Drive expirada. Toque em Conectar Google Drive novamente.");
        }

        StringBuilder form = new StringBuilder();
        form.append("client_id=").append(urlEnc(clientId));
        if (!clientSecret.isEmpty()) {
            form.append("&client_secret=").append(urlEnc(clientSecret));
        }
        form.append("&refresh_token=").append(urlEnc(refresh));
        form.append("&grant_type=refresh_token");

        JSONObject resp = postFormJson(TOKEN_URL, form.toString());
        String nextAccess = resp.optString("access_token", "");
        long expiresIn = resp.optLong("expires_in", 3500L);
        if (nextAccess.isEmpty()) {
            throw new IllegalStateException("Não foi possível renovar o acesso ao Google Drive.");
        }

        sp.edit()
            .putString("access_token", nextAccess)
            .putLong("expires_at", System.currentTimeMillis() + (expiresIn * 1000L) - 60_000L)
            .apply();
        return nextAccess;
    }

    private String findFolderId(String token, String name, String parentId) throws Exception {
        StringBuilder q = new StringBuilder();
        q.append("mimeType='application/vnd.google-apps.folder' and trashed=false and name='")
         .append(name.replace("'", "\\'")).append("'");
        if (parentId != null && !parentId.isEmpty()) {
            q.append(" and '").append(parentId).append("' in parents");
        }
        String url = DRIVE_FILES_API + "?q=" + urlEnc(q.toString()) + "&fields=files(id,name)&pageSize=1";
        JSONObject res = getJson(url, token);
        JSONArray files = res.optJSONArray("files");
        if (files != null && files.length() > 0) {
            return files.getJSONObject(0).optString("id", null);
        }
        return null;
    }

    private String findOrCreateFolder(String token, String name, String parentId) throws Exception {
        String existing = findFolderId(token, name, parentId);
        if (existing != null && !existing.isEmpty()) return existing;

        JSONObject meta = new JSONObject();
        meta.put("name", name);
        meta.put("mimeType", "application/vnd.google-apps.folder");
        if (parentId != null && !parentId.isEmpty()) {
            JSONArray parents = new JSONArray();
            parents.put(parentId);
            meta.put("parents", parents);
        }
        JSONObject created = postJson(DRIVE_FILES_API + "?fields=id", token, meta.toString());
        String id = created.optString("id", "");
        if (id.isEmpty()) throw new IllegalStateException("Falha ao criar pasta " + name + " no Google Drive.");
        return id;
    }

    private String findFileIdByName(String token, String name, String parentId) throws Exception {
        String q = "trashed=false and name='" + name.replace("'", "\\'") + "' and '" + parentId + "' in parents";
        String url = DRIVE_FILES_API + "?q=" + urlEnc(q) + "&fields=files(id,name)&pageSize=1";
        JSONObject res = getJson(url, token);
        JSONArray files = res.optJSONArray("files");
        if (files != null && files.length() > 0) {
            return files.getJSONObject(0).optString("id", null);
        }
        return null;
    }

    private void upsertDriveFile(String token, String name, String mimeType, String parentId, byte[] content) throws Exception {
        String existingId = findFileIdByName(token, name, parentId);
        if (existingId != null && !existingId.isEmpty()) {
            // Atualiza conteúdo in-place usando POST + X-HTTP-Method-Override: PATCH (compatível com todo Android)
            String url = DRIVE_UPLOAD_API + "/" + existingId + "?uploadType=media";
            HttpURLConnection conn = (HttpURLConnection) new URL(url).openConnection();
            conn.setRequestMethod("POST");
            conn.setRequestProperty("X-HTTP-Method-Override", "PATCH");
            conn.setRequestProperty("Authorization", "Bearer " + token);
            conn.setRequestProperty("Content-Type", mimeType);
            conn.setDoOutput(true);
            conn.setConnectTimeout(30_000);
            conn.setReadTimeout(120_000);
            try (OutputStream os = conn.getOutputStream()) {
                os.write(content);
                os.flush();
            }
            readResponseOrThrow(conn);
            return;
        }

        // Cria arquivo novo com multipart/related
        String boundary = "eb_drive_boundary_" + System.currentTimeMillis();
        JSONObject meta = new JSONObject();
        meta.put("name", name);
        JSONArray parents = new JSONArray();
        parents.put(parentId);
        meta.put("parents", parents);

        ByteArrayOutputStream body = new ByteArrayOutputStream();
        String part1 = "--" + boundary + "\r\n"
            + "Content-Type: application/json; charset=UTF-8\r\n\r\n"
            + meta.toString() + "\r\n"
            + "--" + boundary + "\r\n"
            + "Content-Type: " + mimeType + "\r\n\r\n";
        body.write(part1.getBytes(StandardCharsets.UTF_8));
        body.write(content);
        body.write(("\r\n--" + boundary + "--\r\n").getBytes(StandardCharsets.UTF_8));
        byte[] payload = body.toByteArray();

        HttpURLConnection conn = (HttpURLConnection) new URL(DRIVE_UPLOAD_API + "?uploadType=multipart&fields=id").openConnection();
        conn.setRequestMethod("POST");
        conn.setRequestProperty("Authorization", "Bearer " + token);
        conn.setRequestProperty("Content-Type", "multipart/related; boundary=" + boundary);
        conn.setDoOutput(true);
        conn.setConnectTimeout(30_000);
        conn.setReadTimeout(120_000);
        try (OutputStream os = conn.getOutputStream()) {
            os.write(payload);
            os.flush();
        }
        readResponseOrThrow(conn);
    }

    private byte[] downloadDriveFileBytes(String token, String fileId) throws Exception {
        String url = DRIVE_FILES_API + "/" + fileId + "?alt=media";
        HttpURLConnection conn = (HttpURLConnection) new URL(url).openConnection();
        conn.setRequestMethod("GET");
        conn.setRequestProperty("Authorization", "Bearer " + token);
        conn.setConnectTimeout(30_000);
        conn.setReadTimeout(120_000);
        int code = conn.getResponseCode();
        if (code < 200 || code >= 300) {
            throw new IllegalStateException("Erro HTTP " + code + " ao baixar arquivo do Google Drive.");
        }
        try (InputStream is = conn.getInputStream(); ByteArrayOutputStream baos = new ByteArrayOutputStream()) {
            byte[] buf = new byte[16384];
            int n;
            while ((n = is.read(buf)) > 0) baos.write(buf, 0, n);
            return baos.toByteArray();
        } finally {
            conn.disconnect();
        }
    }

    private File createLibraryDbSnapshot() throws Exception {
        File dbFile = getContext().getDatabasePath(LIBRARY_DB_NAME);
        if (dbFile == null || !dbFile.exists()) return null;

        // Faz checkpoint WAL antes de copiar o arquivo SQLite
        SQLiteDatabase db = null;
        try {
            db = SQLiteDatabase.openDatabase(dbFile.getAbsolutePath(), null, SQLiteDatabase.OPEN_READWRITE);
            try (Cursor c = db.rawQuery("PRAGMA wal_checkpoint(FULL)", null)) {
                c.moveToFirst();
            }
        } catch (Exception ignored) {
        } finally {
            if (db != null) try { db.close(); } catch (Exception ignored) {}
        }

        File tmp = new File(getContext().getCacheDir(), "drive_lib_snap_" + System.currentTimeMillis() + ".eblib");
        try (InputStream in = new FileInputStream(dbFile); OutputStream out = new FileOutputStream(tmp)) {
            byte[] buf = new byte[32768];
            int n;
            while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
            out.flush();
        }
        return tmp;
    }

    private void replaceLocalLibraryDb(byte[] dbBytes) throws Exception {
        File tmp = new File(getContext().getCacheDir(), "drive_lib_restore_" + System.currentTimeMillis() + ".db");
        try {
            try (FileOutputStream fos = new FileOutputStream(tmp)) {
                fos.write(dbBytes);
                fos.flush();
            }

            SQLiteDatabase checkDb = null;
            try {
                checkDb = SQLiteDatabase.openDatabase(tmp.getAbsolutePath(), null, SQLiteDatabase.OPEN_READONLY);
                try (Cursor c = checkDb.rawQuery(
                    "SELECT name FROM sqlite_master WHERE type='table' AND name='library_books'", null
                )) {
                    if (!c.moveToFirst()) {
                        throw new IllegalArgumentException("O arquivo do Google Drive não é um banco válido da Biblioteca.");
                    }
                }
            } finally {
                if (checkDb != null) try { checkDb.close(); } catch (Exception ignored) {}
            }

            File internalDb = getContext().getDatabasePath(LIBRARY_DB_NAME);
            File parent = internalDb.getParentFile();
            if (parent != null && !parent.exists()) parent.mkdirs();

            //noinspection ResultOfMethodCallIgnored
            new File(internalDb.getAbsolutePath() + "-wal").delete();
            //noinspection ResultOfMethodCallIgnored
            new File(internalDb.getAbsolutePath() + "-shm").delete();
            //noinspection ResultOfMethodCallIgnored
            new File(internalDb.getAbsolutePath() + "-journal").delete();

            try (InputStream in = new FileInputStream(tmp); OutputStream out = new FileOutputStream(internalDb)) {
                byte[] buf = new byte[32768];
                int n;
                while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
                out.flush();
            }
        } finally {
            //noinspection ResultOfMethodCallIgnored
            tmp.delete();
        }
    }

    private static JSObject makeReportItem(String name, String status, long sizeBytes) {
        JSObject obj = new JSObject();
        obj.put("name", name);
        obj.put("status", status);
        obj.put("sizeBytes", sizeBytes);
        return obj;
    }

    private static JSONObject getJson(String urlStr, String bearerToken) throws Exception {
        HttpURLConnection conn = (HttpURLConnection) new URL(urlStr).openConnection();
        conn.setRequestMethod("GET");
        conn.setRequestProperty("Authorization", "Bearer " + bearerToken);
        conn.setConnectTimeout(25_000);
        conn.setReadTimeout(30_000);
        return new JSONObject(readResponseOrThrow(conn));
    }

    private static JSONObject postJson(String urlStr, String bearerToken, String jsonBody) throws Exception {
        HttpURLConnection conn = (HttpURLConnection) new URL(urlStr).openConnection();
        conn.setRequestMethod("POST");
        conn.setRequestProperty("Authorization", "Bearer " + bearerToken);
        conn.setRequestProperty("Content-Type", "application/json; charset=UTF-8");
        conn.setDoOutput(true);
        conn.setConnectTimeout(25_000);
        conn.setReadTimeout(30_000);
        try (OutputStream os = conn.getOutputStream()) {
            os.write(jsonBody.getBytes(StandardCharsets.UTF_8));
            os.flush();
        }
        return new JSONObject(readResponseOrThrow(conn));
    }

    private static JSONObject postFormJson(String urlStr, String formBody) throws Exception {
        HttpURLConnection conn = (HttpURLConnection) new URL(urlStr).openConnection();
        conn.setRequestMethod("POST");
        conn.setRequestProperty("Content-Type", "application/x-www-form-urlencoded; charset=UTF-8");
        conn.setDoOutput(true);
        conn.setConnectTimeout(25_000);
        conn.setReadTimeout(30_000);
        try (OutputStream os = conn.getOutputStream()) {
            os.write(formBody.getBytes(StandardCharsets.UTF_8));
            os.flush();
        }
        return new JSONObject(readResponseOrThrow(conn));
    }

    private static String readResponseOrThrow(HttpURLConnection conn) throws Exception {
        try {
            int code = conn.getResponseCode();
            InputStream stream = (code >= 200 && code < 300) ? conn.getInputStream() : conn.getErrorStream();
            String body = "";
            if (stream != null) {
                try (ByteArrayOutputStream baos = new ByteArrayOutputStream()) {
                    byte[] buf = new byte[8192];
                    int n;
                    while ((n = stream.read(buf)) > 0) baos.write(buf, 0, n);
                    body = baos.toString("UTF-8");
                }
            }
            if (code < 200 || code >= 300) {
                throw new IllegalStateException("Google Drive HTTP " + code + ": " + (body.length() > 240 ? body.substring(0, 240) : body));
            }
            return body;
        } finally {
            conn.disconnect();
        }
    }

    private static Map<String, String> parseQueryFromRequestLine(String reqLine) {
        Map<String, String> map = new HashMap<>();
        if (reqLine == null) return map;
        String[] parts = reqLine.split(" ");
        if (parts.length < 2) return map;
        String target = parts[1];
        int qIdx = target.indexOf('?');
        if (qIdx < 0) return map;
        String qs = target.substring(qIdx + 1);
        for (String pair : qs.split("&")) {
            int eq = pair.indexOf('=');
            if (eq > 0) {
                try {
                    String k = URLDecoder.decode(pair.substring(0, eq), "UTF-8");
                    String v = URLDecoder.decode(pair.substring(eq + 1), "UTF-8");
                    map.put(k, v);
                } catch (Exception ignored) {}
            }
        }
        return map;
    }

    private static String generateCodeVerifier() {
        byte[] bytes = new byte[32];
        new SecureRandom().nextBytes(bytes);
        return Base64.encodeToString(bytes, Base64.URL_SAFE | Base64.NO_WRAP | Base64.NO_PADDING);
    }

    private static String generateCodeChallenge(String verifier) throws Exception {
        MessageDigest md = MessageDigest.getInstance("SHA-256");
        byte[] digest = md.digest(verifier.getBytes(StandardCharsets.US_ASCII));
        return Base64.encodeToString(digest, Base64.URL_SAFE | Base64.NO_WRAP | Base64.NO_PADDING);
    }

    private static String generateRandomState() {
        byte[] bytes = new byte[16];
        new SecureRandom().nextBytes(bytes);
        return Base64.encodeToString(bytes, Base64.URL_SAFE | Base64.NO_WRAP | Base64.NO_PADDING);
    }

    private static String sha256File(File f) throws Exception {
        MessageDigest md = MessageDigest.getInstance("SHA-256");
        try (InputStream in = new FileInputStream(f)) {
            byte[] buf = new byte[32768];
            int n;
            while ((n = in.read(buf)) > 0) md.update(buf, 0, n);
        }
        return toHex(md.digest());
    }

    private static String sha256Bytes(byte[] data) throws Exception {
        MessageDigest md = MessageDigest.getInstance("SHA-256");
        return toHex(md.digest(data));
    }

    private static byte[] readFileBytes(File f) throws Exception {
        try (InputStream in = new FileInputStream(f); ByteArrayOutputStream baos = new ByteArrayOutputStream()) {
            byte[] buf = new byte[32768];
            int n;
            while ((n = in.read(buf)) > 0) baos.write(buf, 0, n);
            return baos.toByteArray();
        }
    }

    private static String toHex(byte[] bytes) {
        StringBuilder sb = new StringBuilder(bytes.length * 2);
        for (byte b : bytes) sb.append(String.format("%02x", b));
        return sb.toString();
    }

    private static String urlEnc(String s) throws Exception {
        return URLEncoder.encode(s == null ? "" : s, "UTF-8");
    }

    private static String maskClientId(String raw) {
        if (raw == null || raw.length() <= 16) return raw == null ? "" : raw;
        return raw.substring(0, 10) + "..." + raw.substring(raw.length() - 12);
    }
}

// FIM GoogleDriveBackupPlugin.java

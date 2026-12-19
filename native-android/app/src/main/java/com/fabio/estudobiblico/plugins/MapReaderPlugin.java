package com.fabio.estudobiblico.plugins;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;

import androidx.activity.result.ActivityResult;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.SocketTimeoutException;
import java.net.URL;
import java.net.UnknownHostException;
import java.nio.charset.StandardCharsets;
import java.util.Collections;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;

@CapacitorPlugin(name = "MapReader")
public class MapReaderPlugin extends Plugin {

    private final ExecutorService executor = Executors.newFixedThreadPool(2);

    // Downloads de pacotes de dados em andamento, por downloadId: a bandeira
    // de cancelamento (cooperativo, conferida entre leituras) e a conexão
    // ativa (desconectada no cancelamento para destravar a leitura na hora).
    private final ConcurrentHashMap<String, AtomicBoolean> dataPackageCancellations =
        new ConcurrentHashMap<>();
    private final ConcurrentHashMap<String, HttpURLConnection> dataPackageConnections =
        new ConcurrentHashMap<>();

    private static final int DATA_PACKAGE_MAX_BYTES = 120 * 1024 * 1024;
    private static final int DATA_PACKAGE_MAX_REDIRECTS = 5;

    @PluginMethod
    public void getMapDirectory(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("path", MapPathResolver.getSavedMapDirectory(getContext()));
        ret.put("treeUri", MapPathResolver.getSavedTreeUri(getContext()));
        call.resolve(ret);
    }

    @PluginMethod
    public void setMapDirectory(PluginCall call) {
        String path = call.getString("path");
        if (path == null || path.trim().isEmpty()) {
            call.reject("Caminho da pasta de mapas inválido.");
            return;
        }
        File dir = new File(path.trim());
        if (!dir.exists() || !dir.isDirectory()) {
            call.reject("A pasta informada não existe ou não está acessível: " + path);
            return;
        }
        MapPathResolver.saveMapDirectory(getContext(), dir.getAbsolutePath(), null);
        JSObject ret = new JSObject();
        ret.put("path", dir.getAbsolutePath());
        call.resolve(ret);
    }

    @PluginMethod
    public void pickMapDirectory(PluginCall call) {
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE);
        intent.addFlags(
            Intent.FLAG_GRANT_READ_URI_PERMISSION |
            Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION
        );
        startActivityForResult(call, intent, "onMapDirectoryPicked");
    }

    @ActivityCallback
    private void onMapDirectoryPicked(PluginCall call, ActivityResult result) {
        if (result.getResultCode() != Activity.RESULT_OK || result.getData() == null) {
            call.reject("Seleção de pasta cancelada.");
            return;
        }
        Uri treeUri = result.getData().getData();
        if (treeUri == null) {
            call.reject("Não foi possível obter a URI da pasta selecionada.");
            return;
        }

        try {
            getContext().getContentResolver().takePersistableUriPermission(
                treeUri,
                Intent.FLAG_GRANT_READ_URI_PERMISSION
            );
        } catch (Exception ignored) {
        }

        String resolvedPath = MapPathResolver.resolveTreeUriToPath(treeUri);
        if (resolvedPath == null) {
            call.reject("Não foi possível converter a pasta selecionada para um caminho local. Informe o caminho manualmente.");
            return;
        }

        MapPathResolver.saveMapDirectory(getContext(), resolvedPath, treeUri.toString());
        JSObject ret = new JSObject();
        ret.put("path", resolvedPath);
        ret.put("treeUri", treeUri.toString());
        call.resolve(ret);
    }

    @PluginMethod
    public void listMapModules(PluginCall call) {
        String customPath = call.getString("dirPath");
        String kindFilter = call.getString("kind", "");
        String dirPath = (customPath != null && !customPath.isEmpty())
            ? customPath
            : MapPathResolver.getSavedMapDirectory(getContext());

        executor.execute(() -> {
            List<File> files = MapPathResolver.scanMapFiles(dirPath);
            JSArray modules = new JSArray();
            for (File f : files) {
                JSObject meta = MapSqliteRepository.inspectMapModule(f);
                if (meta == null) {
                    continue;
                }
                if (kindFilter != null && !kindFilter.trim().isEmpty()) {
                    String modKind = meta.optString("moduleKind", "map");
                    if (!kindFilter.equalsIgnoreCase(modKind)) {
                        continue;
                    }
                }
                modules.put(meta);
            }
            JSObject ret = new JSObject();
            ret.put("dirPath", dirPath);
            ret.put("modules", modules);
            call.resolve(ret);
        });
    }

    @PluginMethod
    public void getChapterMapMarkers(PluginCall call) {
        Integer book = call.getInt("book");
        Integer chapter = call.getInt("chapter");
        String specificModule = call.getString("modulePath");

        if (book == null || chapter == null) {
            call.reject("Parâmetros 'book' e 'chapter' são obrigatórios.");
            return;
        }

        executor.execute(() -> {
            Map<Integer, JSArray> merged = new HashMap<>();
            List<File> filesToCheck;

            if (specificModule != null && !specificModule.trim().isEmpty()) {
                filesToCheck = Collections.singletonList(new File(specificModule));
            } else {
                String dirPath = MapPathResolver.getSavedMapDirectory(getContext());
                filesToCheck = MapPathResolver.scanMapFiles(dirPath);
            }

            for (File f : filesToCheck) {
                JSObject meta = MapSqliteRepository.inspectMapModule(f);
                if (meta == null || !meta.optBoolean("hasMapVerse", false)) {
                    continue;
                }
                String modTitle = meta.optString("title", f.getName());
                String modKind = meta.optString("moduleKind", "map");
                Map<Integer, List<JSObject>> modMarkers =
                    MapSqliteRepository.getChapterVerseMaps(f, modTitle, modKind, book, chapter);

                for (Map.Entry<Integer, List<JSObject>> e : modMarkers.entrySet()) {
                    JSArray arr = merged.get(e.getKey());
                    if (arr == null) {
                        arr = new JSArray();
                        merged.put(e.getKey(), arr);
                    }
                    for (JSObject item : e.getValue()) {
                        arr.put(item);
                    }
                }
            }

            JSObject versesObj = new JSObject();
            for (Map.Entry<Integer, JSArray> e : merged.entrySet()) {
                versesObj.put(String.valueOf(e.getKey()), e.getValue());
            }

            JSObject ret = new JSObject();
            ret.put("book", book);
            ret.put("chapter", chapter);
            ret.put("verses", versesObj);
            call.resolve(ret);
        });
    }

    @PluginMethod
    public void getMapIndex(PluginCall call) {
        String modulePath = call.getString("modulePath");
        if (modulePath == null || modulePath.trim().isEmpty()) {
            call.reject("Parâmetro 'modulePath' é obrigatório.");
            return;
        }
        executor.execute(() -> {
            JSArray items = MapSqliteRepository.getMapIndex(new File(modulePath));
            JSObject ret = new JSObject();
            ret.put("items", items);
            call.resolve(ret);
        });
    }

    @PluginMethod
    public void getMapEntry(PluginCall call) {
        String modulePath = call.getString("modulePath");
        String id = call.getString("id", "");
        Integer rowId = call.getInt("rowid", -1);
        String title = call.getString("title", "");

        if (modulePath == null || modulePath.trim().isEmpty()) {
            call.reject("Parâmetro 'modulePath' é obrigatório.");
            return;
        }
        executor.execute(() -> {
            JSObject entry = MapSqliteRepository.getMapEntry(
                getContext(),
                new File(modulePath),
                id,
                rowId != null ? rowId : -1,
                title
            );
            if (entry == null) {
                call.reject("Entrada visual não encontrada no módulo.");
                return;
            }
            call.resolve(entry);
        });
    }

    @PluginMethod
    public void searchMaps(PluginCall call) {
        String query = call.getString("query", "");
        String specificModule = call.getString("modulePath");
        String kindFilter = call.getString("kind", "");
        int limit = call.getInt("limit", 15);

        if (query == null || query.trim().isEmpty()) {
            JSObject empty = new JSObject();
            empty.put("results", new JSArray());
            call.resolve(empty);
            return;
        }

        executor.execute(() -> {
            JSArray all = new JSArray();
            List<File> filesToCheck = (specificModule != null && !specificModule.trim().isEmpty())
                ? Collections.singletonList(new File(specificModule))
                : MapPathResolver.scanMapFiles(MapPathResolver.getSavedMapDirectory(getContext()));

            for (File f : filesToCheck) {
                JSObject meta = MapSqliteRepository.inspectMapModule(f);
                if (meta == null) {
                    continue;
                }
                String modKind = meta.optString("moduleKind", "map");
                if (kindFilter != null && !kindFilter.trim().isEmpty() && !kindFilter.equalsIgnoreCase(modKind)) {
                    continue;
                }
                String modTitle = meta.optString("title", f.getName());
                JSArray hits = MapSqliteRepository.searchMaps(f, modTitle, modKind, query, limit);
                for (int i = 0; i < hits.length(); i++) {
                    all.put(hits.opt(i));
                }
            }
            JSObject ret = new JSObject();
            ret.put("results", all);
            call.resolve(ret);
        });
    }

    /**
     * GET JSON nos web services REST do Google Maps fora da WebView.
     *
     * Places (nearbysearch), Directions e Elevation não devolvem
     * Access-Control-Allow-Origin: fetch direto da WebView é bloqueado por
     * CORS e vira "falha de rede" mesmo com internet e chave válida.
     * HttpURLConnection nativo não passa pela política de mesma origem.
     *
     * Restrito por segurança a https://maps.googleapis.com nos caminhos dos
     * recursos de mapas do app; a URL (que carrega a chave do recurso)
     * nunca entra em log nem em mensagem de erro. Recusa de chave/API não
     * ativada volta no corpo JSON (status REQUEST_DENIED) para o JS nomear
     * o recurso; só falha de transporte rejeita, com mensagem genérica.
     */
    @PluginMethod
    public void googleMapsRestGet(PluginCall call) {
        String rawUrl = call.getString("url", "");
        Integer timeoutObj = call.getInt("timeoutMs", 20000);
        int timeoutMs = timeoutObj != null ? timeoutObj : 20000;
        if (timeoutMs < 1000) timeoutMs = 1000;
        if (timeoutMs > 30000) timeoutMs = 30000;

        final URL url;
        try {
            url = new URL(rawUrl != null ? rawUrl.trim() : "");
        } catch (Exception e) {
            call.reject("Pedido ao Google Maps inválido.");
            return;
        }
        String path = url.getPath() != null ? url.getPath() : "";
        boolean allowedPath =
            path.equals("/maps/api/place/nearbysearch/json")
                || path.equals("/maps/api/directions/json")
                || path.equals("/maps/api/elevation/json")
                || path.equals("/maps/api/geocode/json")
                || path.equals("/maps/api/streetview/metadata");
        if (!"https".equalsIgnoreCase(url.getProtocol())
            || !"maps.googleapis.com".equalsIgnoreCase(url.getHost())
            || !allowedPath) {
            call.reject("Pedido ao Google Maps inválido.");
            return;
        }

        final int connectTimeoutMs = timeoutMs;
        executor.execute(() -> {
            HttpURLConnection conn = null;
            try {
                conn = (HttpURLConnection) url.openConnection();
                conn.setRequestMethod("GET");
                conn.setConnectTimeout(connectTimeoutMs);
                conn.setReadTimeout(connectTimeoutMs);
                conn.setRequestProperty("Accept", "application/json");
                conn.setRequestProperty("User-Agent", "EstudoBiblico Android");
                int status = conn.getResponseCode();
                InputStream in = status >= 400 ? conn.getErrorStream() : conn.getInputStream();
                String body = "";
                if (in != null) {
                    try (InputStream stream = in) {
                        ByteArrayOutputStream out = new ByteArrayOutputStream();
                        byte[] buffer = new byte[8192];
                        int read;
                        while ((read = stream.read(buffer)) != -1) {
                            out.write(buffer, 0, read);
                            if (out.size() > 2_000_000) {
                                call.reject("Resposta do Google Maps grande demais.");
                                return;
                            }
                        }
                        body = new String(out.toByteArray(), StandardCharsets.UTF_8);
                    }
                }
                JSObject ret = new JSObject();
                ret.put("status", status);
                ret.put("body", body);
                String contentType = conn.getContentType();
                ret.put("contentType", contentType != null ? contentType : "");
                call.resolve(ret);
            } catch (Exception e) {
                // Sem URL nem detalhe: a URL carrega a chave do recurso.
                call.reject("Falha de rede ao consultar o Google Maps.");
            } finally {
                if (conn != null) conn.disconnect();
            }
        });
    }

    /**
     * Endereços permitidos para pacotes de dados (catálogo em
     * data-packages-catalog.js). Conferido no endereço inicial e a cada
     * redirecionamento — pacote novo em host novo exige atualizar esta lista.
     *
     * - Nenhum host com http permitido: o Nave traduzido vem embutido no
     *   aplicativo (17/12/2026) e a exceção de texto claro do JustVerses
     *   foi removida (res/xml/network_security_config.xml).
     * - huggingface.co e datasets-server.huggingface.co: só https.
     * - *.huggingface.co e *.hf.co (só https): CDN do Hugging Face para onde
     *   o /resolve/ redireciona (ex.: cdn-lfs.huggingface.co,
     *   cas-bridge.xethub.hf.co), conforme a época/infra do HF.
     */
    private static boolean isAllowedDataPackageUrl(URL url) {
        if (url == null) return false;
        String protocol = url.getProtocol() != null
            ? url.getProtocol().toLowerCase(Locale.ROOT) : "";
        String host = url.getHost() != null
            ? url.getHost().toLowerCase(Locale.ROOT) : "";
        if (host.isEmpty()) return false;
        if (!"https".equals(protocol)) return false;
        return "huggingface.co".equals(host)
            || "datasets-server.huggingface.co".equals(host)
            || host.endsWith(".huggingface.co")
            || host.endsWith(".hf.co");
    }

    private static boolean isRedirectStatus(int status) {
        return status == 301 || status == 302 || status == 303
            || status == 307 || status == 308;
    }

    /**
     * Baixa um pacote de dados fora da WebView (HttpURLConnection nativo).
     *
     * O fetch da WebView (origem https://localhost) bloqueia por conteúdo
     * misto/CORS em pacotes baixáveis.
     * Aqui não há CORS nem conteúdo misto: redirecionamentos são seguidos
     * manualmente (máx. 5) validando o host a cada salto, com teto de
     * bytes, timeouts, progresso via notifyListeners("dataPackageProgress",
     * {downloadId, received, total}) e cancelamento cooperativo por
     * cancelDataPackageDownload. Grava em arquivo temporário no cache
     * (stream, sem segurar o pacote inteiro nem Base64 na RAM — pacote
     * de 120 MB passava de 500 MB de heap) e retorna {status, filePath,
     * contentType, totalBytes}; o JS lê via convertFileSrc. Temporários
     * de downloads anteriores são limpos a cada novo download.
     * Erros sempre em pt-BR e sem a URL.
     */
    @PluginMethod
    public void downloadDataPackage(PluginCall call) {
        String rawUrl = call.getString("url", "");
        String downloadIdRaw = call.getString("downloadId", "");
        final String downloadId = downloadIdRaw != null && !downloadIdRaw.trim().isEmpty()
            ? downloadIdRaw.trim()
            : "pacote-" + System.nanoTime();
        Integer maxBytesObj = call.getInt("maxBytes", DATA_PACKAGE_MAX_BYTES);
        int requestedMax = maxBytesObj != null ? maxBytesObj : DATA_PACKAGE_MAX_BYTES;
        final int maxBytes = Math.max(1, Math.min(requestedMax, DATA_PACKAGE_MAX_BYTES));

        final URL initialUrl;
        try {
            initialUrl = new URL(rawUrl != null ? rawUrl.trim() : "");
        } catch (Exception e) {
            call.reject("Endereço de download do pacote inválido. Nada foi instalado.");
            return;
        }
        if (!isAllowedDataPackageUrl(initialUrl)) {
            call.reject("Endereço de download não permitido para pacotes de dados. Nada foi instalado.");
            return;
        }

        final AtomicBoolean cancelled = new AtomicBoolean(false);
        dataPackageCancellations.put(downloadId, cancelled);

        executor.execute(() -> {
            HttpURLConnection conn = null;
            File tempFile = null;
            boolean resolved = false;
            URL current = initialUrl;
            int redirects = 0;
            try {
                for (;;) {
                    if (cancelled.get()) {
                        call.reject("Download cancelado. Nada foi instalado.");
                        return;
                    }
                    conn = (HttpURLConnection) current.openConnection();
                    dataPackageConnections.put(downloadId, conn);
                    conn.setRequestMethod("GET");
                    conn.setInstanceFollowRedirects(false);
                    conn.setConnectTimeout(20000);
                    conn.setReadTimeout(60000);
                    conn.setRequestProperty("Accept", "*/*");
                    conn.setRequestProperty("Accept-Encoding", "identity");
                    conn.setRequestProperty("User-Agent", "EstudoBiblico Android");

                    int status = conn.getResponseCode();

                    if (isRedirectStatus(status)) {
                        String location = conn.getHeaderField("Location");
                        conn.disconnect();
                        dataPackageConnections.remove(downloadId);
                        conn = null;
                        if (location == null || location.trim().isEmpty()) {
                            call.reject("O servidor redirecionou o download sem informar o novo endereço. Tente de novo mais tarde.");
                            return;
                        }
                        if (redirects >= DATA_PACKAGE_MAX_REDIRECTS) {
                            call.reject("O servidor redirecionou o download vezes demais. Tente de novo mais tarde; se persistir, o servidor pode estar fora do ar.");
                            return;
                        }
                        URL next;
                        try {
                            next = new URL(current, location.trim());
                        } catch (Exception e) {
                            call.reject("O servidor redirecionou o download para um endereço inválido. Nada foi instalado.");
                            return;
                        }
                        if (!isAllowedDataPackageUrl(next)) {
                            call.reject("O servidor tentou redirecionar o download para um endereço não permitido. Nada foi instalado.");
                            return;
                        }
                        current = next;
                        redirects += 1;
                        continue;
                    }

                    if (status < 200 || status >= 300) {
                        call.reject("O servidor respondeu HTTP " + status
                            + " ao baixar o pacote. Confira a internet e tente de novo; se persistir, o servidor pode estar fora do ar.");
                        return;
                    }

                    long total = conn.getContentLength();
                    if (total > maxBytes) {
                        call.reject("Pacote maior que o limite de segurança do aplicativo; download interrompido. Nada foi instalado.");
                        return;
                    }

                    File cacheDir = getContext().getCacheDir();
                    File[] oldTemps = cacheDir.listFiles(
                        (dir, name) -> name.startsWith("data-package-") && name.endsWith(".bin"));
                    if (oldTemps != null) {
                        for (File old : oldTemps) {
                            //noinspection ResultOfMethodCallIgnored
                            old.delete();
                        }
                    }
                    String safeId = downloadId.replaceAll("[^A-Za-z0-9._-]", "_");
                    tempFile = new File(cacheDir, "data-package-" + safeId + ".bin");
                    long received = 0;
                    long lastNotified = 0;
                    try (InputStream stream = conn.getInputStream();
                         OutputStream out = new FileOutputStream(tempFile)) {
                        byte[] buffer = new byte[65536];
                        int read;
                        while ((read = stream.read(buffer)) != -1) {
                            if (cancelled.get()) {
                                call.reject("Download cancelado. Nada foi instalado.");
                                return;
                            }
                            received += read;
                            if (received > maxBytes) {
                                call.reject("Pacote maior que o limite de segurança do aplicativo; download interrompido. Nada foi instalado.");
                                return;
                            }
                            out.write(buffer, 0, read);
                            if (received - lastNotified >= 262144 || received == total) {
                                lastNotified = received;
                                JSObject progress = new JSObject();
                                progress.put("downloadId", downloadId);
                                progress.put("received", received);
                                progress.put("total", total);
                                notifyListeners("dataPackageProgress", progress);
                            }
                        }
                    }

                    if (cancelled.get()) {
                        call.reject("Download cancelado. Nada foi instalado.");
                        return;
                    }
                    if (received == 0) {
                        call.reject("O pacote baixado veio vazio. Confira a internet e tente de novo; se persistir, o servidor pode estar fora do ar.");
                        return;
                    }
                    if (total > 0 && received < total) {
                        call.reject("O download veio incompleto (conexão interrompida). Confira a internet e tente baixar de novo.");
                        return;
                    }

                    JSObject ret = new JSObject();
                    ret.put("status", status);
                    ret.put("filePath", tempFile.getAbsolutePath());
                    String contentType = conn.getContentType();
                    ret.put("contentType", contentType != null ? contentType : "");
                    ret.put("totalBytes", received);
                    resolved = true;
                    call.resolve(ret);
                    return;
                }
            } catch (SocketTimeoutException e) {
                if (cancelled.get()) {
                    call.reject("Download cancelado. Nada foi instalado.");
                } else {
                    call.reject("O download demorou demais e foi interrompido (tempo esgotado). Confira a internet e tente de novo.");
                }
            } catch (UnknownHostException e) {
                if (cancelled.get()) {
                    call.reject("Download cancelado. Nada foi instalado.");
                } else {
                    call.reject("Não foi possível alcançar o servidor do pacote. Confira a internet (Wi-Fi ou dados móveis) e tente de novo.");
                }
            } catch (Exception e) {
                // Sem URL nem detalhe técnico: só a causa provável, em pt-BR.
                if (cancelled.get()) {
                    call.reject("Download cancelado. Nada foi instalado.");
                } else {
                    call.reject("Falha de rede ao baixar o pacote. Confira a internet e tente de novo; se persistir, o servidor pode estar fora do ar.");
                }
            } finally {
                if (!resolved && tempFile != null && tempFile.exists()) {
                    //noinspection ResultOfMethodCallIgnored
                    tempFile.delete();
                }
                if (conn != null) {
                    dataPackageConnections.remove(downloadId);
                    conn.disconnect();
                }
                dataPackageCancellations.remove(downloadId);
            }
        });
    }

    /**
     * Cancela um download de pacote em andamento: marca a bandeira que a
     * leitura confere entre blocos e desconecta a conexão ativa para
     * destravar uma leitura parada. Resolve {cancelled} sem erro mesmo se
     * o download já tiver terminado.
     */
    @PluginMethod
    public void cancelDataPackageDownload(PluginCall call) {
        String downloadIdRaw = call.getString("downloadId", "");
        String downloadId = downloadIdRaw != null ? downloadIdRaw.trim() : "";
        boolean found = false;
        if (!downloadId.isEmpty()) {
            AtomicBoolean cancelled = dataPackageCancellations.get(downloadId);
            if (cancelled != null) {
                cancelled.set(true);
                found = true;
            }
            HttpURLConnection conn = dataPackageConnections.get(downloadId);
            if (conn != null) {
                conn.disconnect();
                found = true;
            }
        }
        JSObject ret = new JSObject();
        ret.put("cancelled", found);
        call.resolve(ret);
    }

    @Override
    protected void handleOnDestroy() {
        super.handleOnDestroy();
        executor.shutdownNow();
    }
}

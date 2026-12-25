package com.fabio.estudobiblico.plugins;

import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import android.net.ConnectivityManager;
import android.net.LinkProperties;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.os.PowerManager;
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
import java.io.IOException;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.io.RandomAccessFile;
import java.net.ConnectException;
import java.net.HttpURLConnection;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.SocketException;
import java.net.SocketTimeoutException;
import java.net.UnknownHostException;
import java.net.URL;
import java.net.URLDecoder;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.text.Normalizer;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.Callable;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

import javax.net.ssl.SSLException;

/**
 * Plugin Capacitor `GoogleDriveBackup` (Fase 5).
 * - OAuth 2.0 nativo com PKCE via navegador do sistema + callback loopback 127.0.0.1.
 * - Escopos: `drive.file` (backup: só arquivos criados pelo app) +
 *   `drive.readonly` (somente leitura, para enxergar a pasta "Módulos
 *   criados" do Fabio, criada fora do app, e baixar módulos novos dela;
 *   pedido dele em 21/12/2026) + `drive` (escrita, pedido dele em
 *   25/12/2026: módulo que ele adicionar em EstudoBiblico/Download
 *   sobe sozinho para a subpasta certa de "Módulos criados", para o
 *   outro aparelho baixar; atualização tira o antigo de lá). Sem o
 *   readonly, o Drive esconde essa pasta do aplicativo; sem o drive
 *   de escrita, o aplicativo não cria arquivo dentro dela nem tira o
 *   antigo — por isso conectar de novo uma vez é necessário para quem
 *   autorizou só leitura. A escrita só é usada nessa pasta, nos
 *   módulos da fila de envio e no antigo do mesmo módulo.
 * - Backup incremental por SHA-256 organizado em EstudoBiblicoDigital/{Biblioteca,Cadernos,Traducoes,Preferencias,ArquivosDoAplicativo}.
 * - ArquivosDoAplicativo espelha os arquivos de EstudoBiblico/ e Documents/EstudoBiblico/
 *   (módulos, bancos, backups e dados salvos), com manifesto e conferência.
 *   Fora: biblioteca do cartão (ex.: gospel/), pasta mysword/, arquivos com nome de
 *   segredo/chave e os arquivos convertidos (pedido do Fabio em 20/12/2026, são muitos):
 *   pastas Exportacoes/ e PDFs_Separados/ e PDFs corrigidos gerados pelo aplicativo.
 *   Nada é apagado do aparelho nem do Drive; só não entra no backup.
 * - Restauração segura com validação SQLite antes de substituir o catálogo local.
 */
@CapacitorPlugin(name = "GoogleDriveBackup")
public class GoogleDriveBackupPlugin extends Plugin {

    private static final String PREFS_NAME = "estudo_biblico_gdrive_oauth_v1";
    private static final String DRIVE_SCOPE =
        "https://www.googleapis.com/auth/drive.file https://www.googleapis.com/auth/drive.readonly"
            + " https://www.googleapis.com/auth/drive";
    private static final String DRIVE_READONLY_SCOPE = "https://www.googleapis.com/auth/drive.readonly";
    // Escrita no Drive (Fabio, 25/12/2026): subir módulo vindo de
    // EstudoBiblico/Download para "Módulos criados" e tirar o antigo
    // do mesmo módulo de lá. Comparação por token exato: o escopo de
    // leitura (.../drive.readonly) contém o de escrita como prefixo.
    private static final String DRIVE_WRITE_SCOPE = "https://www.googleapis.com/auth/drive";

    private boolean hasGrantedScope(String scope) {
        String granted = prefs().getString("granted_scope", "");
        for (String token : granted.split("\\s+")) {
            if (scope.equals(token)) return true;
        }
        return false;
    }

    private boolean canReadDriveModules() {
        return hasGrantedScope(DRIVE_READONLY_SCOPE) || hasGrantedScope(DRIVE_WRITE_SCOPE);
    }

    private boolean canWriteDriveModules() {
        return hasGrantedScope(DRIVE_WRITE_SCOPE);
    }

    // Pasta dos módulos criados pelo Fabio no Drive (subpastas Bíblia,
    // Dicionários e Comentários, com os módulos MySword, e Go Bible, com
    // os módulos próprios .ebapp do aplicativo — Fabio, 21/12/2026).
    // Procurada pelo nome, sem ID fixo no código: se ele recriar a
    // pasta, continua funcionando. Subpasta que não existir é só
    // anotada em missingSubfolders, sem derrubar as demais.
    private static final String MODULES_ROOT_FOLDER = "Módulos criados";
    // Documento de erros do aplicativo (Fabio, 25/12/2026): pasta
    // própria dentro de Módulos criados, um arquivo estável por
    // aparelho, para a MJ ler periodicamente e corrigir sem o Fabio
    // precisar mandar log. Criada pelo aplicativo se não existir.
    private static final String ERRORS_FOLDER = "Erros do aplicativo";
    private static final String[] MODULES_SUBFOLDERS = { "Bíblia", "Dicionários", "Comentários", "Go Bible" };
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
    private static final String SUB_APP_FILES = "ArquivosDoAplicativo";
    private static final String SUB_SYNC = "Sincronizacao";
    private static final String FILE_APP_MANIFEST = "manifesto.json";

    private static final String FILE_LIBRARY = "biblioteca_catalogo.eblib";
    private static final String FILE_NOTEBOOKS = "cadernos_notebook.json";
    private static final String FILE_TRANSLATIONS = "traducoes_ptbr.json";
    private static final String FILE_PREFS = "preferencias_app.json";
    private static final String FILE_SYNC = "notas-editor-marcacoes.json";
    // Configurações entre aparelhos (Fabio, 21/12/2026): arquivo leve
    // só com todas as configurações, para o celular receber e aplicar
    // sem baixar Biblioteca nem os arquivos das pastas (5,31 GB).
    private static final String FILE_SETTINGS = "configuracoes.json";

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

    // Conexão abortada no meio ("Software caused connection abort",
    // captura do Fabio em 21/12/2026 às 21:48 na sincronização): rede
    // móvel/Wi-Fi derruba o socket e a rodada inteira morria com o erro
    // cru em inglês. Operação idempotente do Drive (consultar, baixar,
    // sobrescrever o mesmo arquivo, pedir token) tenta de novo com
    // espera crescente; erro definitivo (autorização, HTTP 4xx) não
    // repete. Vale para sincronização, configurações e backup.
    private static boolean isTransientNetworkError(Throwable t) {
        for (Throwable cur = t; cur != null; cur = cur.getCause()) {
            if (cur instanceof IOException) return true;
            String msg = cur.getMessage() == null ? "" : cur.getMessage();
            if (msg.contains("connection abort") || msg.contains("Connection reset")
                    || msg.contains("Broken pipe") || msg.contains("timed out")) return true;
            if (msg.startsWith("Google Drive HTTP 429") || msg.startsWith("Google Drive HTTP 5")) return true;
        }
        return false;
    }

    private static <T> T withNetworkRetry(Callable<T> task) throws Exception {
        Exception last = null;
        for (int attempt = 1; attempt <= 3; attempt++) {
            try {
                return task.call();
            } catch (Exception e) {
                last = e;
                if (attempt == 3 || !isTransientNetworkError(e)) throw e;
                try { Thread.sleep(1200L * attempt); }
                catch (InterruptedException ie) { Thread.currentThread().interrupt(); throw e; }
            }
        }
        throw last;
    }

    // Motivo real da falha de rede em pt-BR, distinguindo as causas:
    // antes qualquer IOException virava "rede instável", escondendo se
    // era sem internet/DNS, tempo esgotado, conexão cortada, TLS ou
    // erro temporário do servidor do Google (caso do Fabio no A55 em
    // 22/12/2026: a troca do código por token caiu duas vezes e o
    // aviso não dizia o porquê). Devolve null se não for falha de rede.
    private static String networkFailureDetail(Throwable t) {
        for (Throwable cur = t; cur != null; cur = cur.getCause()) {
            String msg = cur.getMessage() == null ? "" : cur.getMessage();
            if (cur instanceof UnknownHostException) {
                return "o aparelho não conseguiu localizar o servidor do Google (sem internet ou falha de DNS)";
            }
            if (cur instanceof SocketTimeoutException) {
                return "o Google não respondeu dentro do prazo (tempo esgotado esperando a resposta)";
            }
            if (cur instanceof ConnectException) {
                return "o aparelho não conseguiu abrir a conexão com o Google";
            }
            if (cur instanceof SSLException) {
                return "falhou a conexão segura (TLS) com o Google";
            }
            if (msg.startsWith("Google Drive HTTP 429")) {
                return "o Google pediu para esperar um pouco (limite temporário, HTTP 429)";
            }
            if (msg.startsWith("Google Drive HTTP 5")) {
                String code = msg.length() >= 21 ? msg.substring(18, 21) : "5xx";
                return "o servidor do Google respondeu com erro temporário (HTTP " + code + ")";
            }
            if (cur instanceof SocketException || msg.contains("connection abort")
                    || msg.contains("Connection reset") || msg.contains("Broken pipe")) {
                return "a conexão com o Google foi cortada no meio do caminho";
            }
            if (cur instanceof IOException && !msg.startsWith("token_attempts_exhausted")) {
                return "falha de rede ao falar com o Google";
            }
        }
        return null;
    }

    // Rede ativa explícita: a conexão sai pela rede padrão validada
    // do aparelho (Network.openConnection usa o resolvedor DNS
    // daquela rede), em vez de depender do vínculo de rede do
    // processo — que, com o aplicativo em segundo plano durante a
    // autorização no navegador, pode estar sem rede no A55 mesmo com
    // o navegador navegando (UnknownHostException na troca do código,
    // capturas do Fabio em 25/12/2026). Sem rede ativa ou sem
    // permissão de estado, cai na abertura comum.
    private HttpURLConnection openDriveConnection(String urlStr) throws Exception {
        URL url = new URL(urlStr);
        try {
            ConnectivityManager cm = (ConnectivityManager)
                getContext().getSystemService(Context.CONNECTIVITY_SERVICE);
            if (cm != null) {
                Network active = cm.getActiveNetwork();
                if (active != null) {
                    return (HttpURLConnection) active.openConnection(url);
                }
            }
        } catch (Exception ignored) {
            // Estado de rede indisponível: caminho comum abaixo.
        }
        return (HttpURLConnection) url.openConnection();
    }

    // Espera a rede ficar utilizável (internet validada) antes de
    // gastar uma tentativa: voltando do navegador, a rede do
    // aplicativo pode levar segundos para ser liberada de novo.
    private void waitForUsableNetwork(long timeoutMs) {
        long deadline = System.currentTimeMillis() + timeoutMs;
        while (System.currentTimeMillis() < deadline) {
            try {
                ConnectivityManager cm = (ConnectivityManager)
                    getContext().getSystemService(Context.CONNECTIVITY_SERVICE);
                if (cm == null) return;
                Network active = cm.getActiveNetwork();
                if (active != null) {
                    NetworkCapabilities caps = cm.getNetworkCapabilities(active);
                    if (caps != null
                            && caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
                            && caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED)) {
                        return;
                    }
                }
            } catch (Exception ignored) {
                return;
            }
            try { Thread.sleep(500L); }
            catch (InterruptedException ie) { Thread.currentThread().interrupt(); return; }
        }
    }

    // Diagnóstico real e seguro para a tela: servidor chamado, tipo
    // da falha e estado da rede do aparelho (Wi-Fi/celular, validada,
    // VPN, DNS privado). Nunca inclui código, token nem segredo.
    private String networkDiagnostic(String host, Throwable t) {
        StringBuilder sb = new StringBuilder();
        sb.append("Diagnóstico: servidor ").append(host);
        Throwable root = t;
        while (root != null && root.getCause() != null
                && !"token_attempts_exhausted".equals(root.getMessage())) {
            root = root.getCause();
        }
        if (root != null) {
            sb.append("; falha ").append(root.getClass().getSimpleName());
            String m = root.getMessage();
            if (m != null && !m.trim().isEmpty() && m.length() <= 120
                    && !m.contains("client_secret") && !m.contains("code=")) {
                sb.append(" (").append(m.trim()).append(")");
            }
        }
        try {
            ConnectivityManager cm = (ConnectivityManager)
                getContext().getSystemService(Context.CONNECTIVITY_SERVICE);
            Network active = cm != null ? cm.getActiveNetwork() : null;
            if (active == null) {
                sb.append("; nenhuma rede ativa no aparelho");
            } else {
                NetworkCapabilities caps = cm.getNetworkCapabilities(active);
                String transport = "rede ativa";
                if (caps != null) {
                    if (caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI)) transport = "Wi-Fi";
                    else if (caps.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR)) transport = "dados móveis";
                    else if (caps.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET)) transport = "cabo";
                    sb.append("; ").append(transport);
                    sb.append(caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED)
                        ? " com internet validada" : " sem internet validada");
                    if (caps.hasTransport(NetworkCapabilities.TRANSPORT_VPN)) sb.append(", via VPN");
                } else {
                    sb.append("; ").append(transport);
                }
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                    LinkProperties lp = cm.getLinkProperties(active);
                    if (lp != null && lp.isPrivateDnsActive()) {
                        sb.append(", DNS privado ativo");
                        String dns = lp.getPrivateDnsServerName();
                        if (dns != null && !dns.isEmpty()) sb.append(" (").append(dns).append(")");
                    }
                }
            }
        } catch (Exception ignored) {
            sb.append("; estado da rede não lido");
        }
        sb.append(".");
        return sb.toString();
    }

    // Mensagem em pt-BR para a tela: erro cru de rede nunca aparece,
    // mas o motivo real (DNS, prazo, corte, TLS, HTTP temporário) sim.
    private String friendlyDriveError(Exception e, String fallback) {
        String detail = networkFailureDetail(e);
        if (detail != null) {
            return "A conexão com o Google Drive falhou: " + detail + ". "
                + networkDiagnostic("www.googleapis.com", e) + " "
                + "Nada foi apagado; tente de novo com internet estável.";
        }
        String msg = e.getMessage();
        return msg != null && !msg.trim().isEmpty() ? msg : fallback;
    }

    // Perda de rede/DNS (Fabio, 25/12/2026, capturas das 14:30): o
    // lote baixou 2 módulos e depois tentou dezenas de arquivos um a
    // um com o mesmo UnknownHostException ("nenhuma rede ativa no
    // aparelho") — a rede do processo caiu no meio (segundo plano/
    // restrição do A55 ou troca de rede) e cada arquivo repetia a
    // falha por extenso no relatório. Quem chama precisa saber que
    // foi perda de rede para PARAR o lote e guardar os pendentes,
    // não para tentar o próximo arquivo: código DRIVE_NETWORK_LOST.
    private static boolean isNetworkLoss(Throwable t) {
        for (Throwable cur = t; cur != null; cur = cur.getCause()) {
            if (cur instanceof UnknownHostException
                    || cur instanceof ConnectException
                    || cur instanceof SocketException
                    || cur instanceof SocketTimeoutException) return true;
            String msg = cur.getMessage() == null ? "" : cur.getMessage();
            if (msg.contains("connection abort") || msg.contains("Connection reset")
                    || msg.contains("Broken pipe")) return true;
        }
        return false;
    }

    private void rejectDriveError(PluginCall call, Exception e, String fallback) {
        if (isNetworkLoss(e)) {
            call.reject(friendlyDriveError(e, fallback), "DRIVE_NETWORK_LOST");
        } else {
            call.reject(friendlyDriveError(e, fallback));
        }
    }

    // Lote de download de módulos em primeiro plano discreto, mesmo
    // tratamento da conexão OAuth: sem isso, sair do aplicativo (ou
    // a restrição de bateria do A55) derruba a rede do processo no
    // meio do lote mesmo com o aparelho online. O JS abre no início
    // do lote e fecha no fim (inclusive quando para por perda de
    // rede); o serviço tem teto próprio e some sozinho.
    @PluginMethod
    public void beginDriveModuleBatch(PluginCall call) {
        DriveOAuthForegroundService.start(getContext(),
            "Go Bible — sincronizando módulos com o Drive",
            "O envio e o download continuam aqui mesmo se você sair do aplicativo.",
            60L * 60L * 1000L);
        JSObject out = new JSObject();
        out.put("ok", true);
        call.resolve(out);
    }

    @PluginMethod
    public void endDriveModuleBatch(PluginCall call) {
        DriveOAuthForegroundService.stop(getContext());
        JSObject out = new JSObject();
        out.put("ok", true);
        call.resolve(out);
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
        // Só a existência: o valor do Client Secret nunca sai do nativo.
        out.put("clientSecretSaved", !sp.getString("client_secret", "").isEmpty());
        out.put("clientIdHint", maskClientId(sp.getString("client_id", "")));
        out.put("lastBackupAt", sp.getLong("last_backup_at", 0L));
        out.put("lastBackupSummary", sp.getString("last_backup_summary", ""));
        out.put("lastRestoreAt", sp.getLong("last_restore_at", 0L));
        // Só sabe ler a pasta de módulos quem já autorizou o escopo de
        // leitura; conexão antiga (só drive.file) precisa reconectar 1 vez.
        // Enviar módulo para lá exige também o escopo de escrita
        // (25/12/2026); quem autorizou só leitura reconecta 1 vez.
        out.put("canReadDriveModules", canReadDriveModules());
        out.put("canWriteDriveModules", canWriteDriveModules());
        call.resolve(out);
    }

    // Mostrar/copiar o Client ID salvo inteiro (Fabio, 22/12/2026 às
    // 00:05, captura do tablet): o status só traz a máscara
    // (clientIdHint) e o campo dizia "Deixe vazio para reutilizar o
    // Client ID salvo" — sem caminho para pegar o valor inteiro e
    // colar no celular para conectar o Drive lá. Este método devolve
    // SOMENTE o Client ID, a pedido explícito do toque em
    // Mostrar/Copiar nas Configurações; o Client Secret nunca sai
    // daqui (nem mascarado, nem junto).
    @PluginMethod
    public void getSavedClientId(PluginCall call) {
        String clientId = prefs().getString("client_id", "").trim();
        if (clientId.isEmpty()) {
            call.reject("Não há Client ID salvo neste aparelho. Informe o Client ID OAuth 2.0 no formulário e conecte o Google Drive.");
            return;
        }
        JSObject out = new JSObject();
        out.put("clientId", clientId);
        call.resolve(out);
    }

    @PluginMethod
    public void disconnectDrive(PluginCall call) {
        prefs().edit()
            .remove("access_token")
            .remove("refresh_token")
            .remove("expires_at")
            .remove("granted_scope")
            .remove("hash_library")
            .remove("hash_notebooks")
            .remove("hash_translations")
            .remove("hash_prefs")
            .apply();
        SharedPreferences.Editor hashEditor = prefs().edit();
        for (String key : prefs().getAll().keySet()) {
            if (key.startsWith("hash_appfile_")) hashEditor.remove(key);
        }
        hashEditor.apply();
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
        final String savedClientId = sp.getString("client_id", "").trim();
        final String clientId = !rawClientId.isEmpty() ? rawClientId : savedClientId;
        // O Client Secret salvo só vale para o Client ID salvo: trocar
        // o ID e deixar o campo vazio não pode reusar o segredo do
        // cliente anterior (o Google recusaria com invalid_client).
        final String clientSecret = !rawClientSecret.isEmpty() ? rawClientSecret
            : (clientId.equals(savedClientId) ? sp.getString("client_secret", "").trim() : "");

        if (clientId.isEmpty()) {
            call.reject("Informe o Client ID OAuth 2.0 (tipo App para computador) antes de conectar.");
            return;
        }
        // Cliente "App para computador" exige o Client Secret na troca
        // do código por token, mesmo com PKCE (caso do Fabio em
        // 22/12/2026: o celular tinha só o Client ID copiado do tablet,
        // o navegador autorizou, mas a troca foi recusada e nada
        // conectou). Sem ele, nem abrir o navegador: consentimento
        // desperdiçado e página de sucesso mentirosa.
        if (clientSecret.isEmpty()) {
            call.reject("Falta o Client Secret deste cliente OAuth: sem ele o Google autoriza no navegador, mas recusa concluir a conexão. "
                + "Pegue o Client Secret do mesmo cliente em console.cloud.google.com → APIs e serviços → Credenciais, "
                + "cole no campo Client Secret em Configurações → Dados & Offline → Backup e toque em Conectar Google Drive.");
            return;
        }
        // Client ID/Secret novos só são gravados depois que o token
        // chega e é salvo: tentativa recusada não substitui a
        // credencial que já funcionava neste aparelho.

        runAsync(call, () -> {
            ServerSocket server = null;
            // Enquanto o navegador está na frente autorizando, o
            // aplicativo fica em segundo plano: sem WakeLock o Android
            // pode suspender a CPU e derrubar o servidor local de
            // retorno e a troca do código por token (no A55, mais
            // agressivo em bateria que o tablet, a troca caiu duas
            // vezes em 22/12/2026). WakeLock parcial com teto de
            // 10 minutos, liberado no fim do fluxo, dê certo ou não.
            PowerManager.WakeLock wakeLock = null;
            try {
                PowerManager pm = (PowerManager) getContext().getSystemService(Context.POWER_SERVICE);
                if (pm != null) {
                    wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "EstudoBiblico:DriveOAuth");
                    wakeLock.setReferenceCounted(false);
                    wakeLock.acquire(10 * 60 * 1000L);
                }
            } catch (Exception ignored) { wakeLock = null; }
            try {
                server = new ServerSocket(0, 1, InetAddress.getByName("127.0.0.1"));
                // 5 minutos para autorizar no navegador (escolher conta,
                // confirmar, verificação em duas etapas): os 3 minutos
                // anteriores podiam vencer com o Fabio ainda na tela
                // do Google, e o retorno caía num servidor já fechado.
                server.setSoTimeout(300_000);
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

                // Serviço em primeiro plano ANTES de abrir o
                // navegador: WakeLock segura a CPU, mas não a
                // importância do processo nem a rede em segundo
                // plano — no A55 a troca do código morria com
                // UnknownHostException mesmo com o navegador
                // alcançando o Google (25/12/2026). O serviço mantém
                // o processo em primeiro plano até o token salvar.
                DriveOAuthForegroundService.start(getContext());
                Intent browserIntent = new Intent(Intent.ACTION_VIEW, Uri.parse(authUrl));
                browserIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                getContext().startActivity(browserIntent);

                // Laço de retorno: /callback traz o código; se a
                // troca falhar ANTES de sair do aparelho (DNS/conexão,
                // código não consumido), a página de erro ganha botão
                // real "Tentar de novo agora" (/retry no mesmo
                // servidor local) que repete a troca com o mesmo
                // código, sem autorizar tudo de novo. Sucesso só com
                // token salvo; recusa definitiva não oferece botão.
                String pendingForm = null;
                int manualRetries = 0;
                while (true) {
                    Socket client;
                    try {
                        client = server.accept();
                    } catch (SocketTimeoutException acceptTimeout) {
                        throw new IllegalStateException(
                            "A autorização no navegador não foi concluída em 5 minutos e nada foi conectado. "
                            + "Volte ao aplicativo e toque em Conectar Google Drive para tentar de novo.");
                    }
                    client.setSoTimeout(30_000);
                    try (BufferedReader br = new BufferedReader(new InputStreamReader(client.getInputStream(), StandardCharsets.UTF_8));
                         OutputStream os = client.getOutputStream()) {
                        String requestLine = br.readLine();
                        String[] requestParts = requestLine != null ? requestLine.split(" ") : new String[0];
                        String target = requestParts.length > 1 ? requestParts[1] : "";
                        boolean isRetry = target.startsWith("/retry");
                        try {
                            String formBody;
                            if (isRetry) {
                                if (pendingForm == null) {
                                    throw new IllegalStateException("Não há tentativa pendente para repetir. Volte ao aplicativo e toque em Conectar Google Drive.");
                                }
                                manualRetries++;
                                formBody = pendingForm;
                            } else {
                                Map<String, String> params = parseQueryFromRequestLine(requestLine);
                                if (params.containsKey("error")) {
                                    throw new IllegalStateException(
                                        "Autorização cancelada ou recusada no Google. Volte ao aplicativo e toque em Conectar Google Drive para tentar de novo.");
                                }
                                String code = params.get("code");
                                String returnedState = params.get("state");
                                if (code == null || code.isEmpty()) {
                                    throw new IllegalStateException("Código de autorização não recebido do navegador. Volte ao aplicativo e tente conectar de novo.");
                                }
                                if (returnedState == null || !state.equals(returnedState)) {
                                    throw new IllegalStateException("Falha de verificação de segurança (state inválido). Volte ao aplicativo e tente conectar de novo.");
                                }
                                StringBuilder form = new StringBuilder();
                                form.append("code=").append(urlEnc(code));
                                form.append("&client_id=").append(urlEnc(clientId));
                                form.append("&client_secret=").append(urlEnc(clientSecret));
                                form.append("&redirect_uri=").append(urlEnc(redirectUri));
                                form.append("&grant_type=authorization_code");
                                form.append("&code_verifier=").append(urlEnc(codeVerifier));
                                formBody = form.toString();
                                pendingForm = formBody;
                            }

                            // Rede do aplicativo pode levar segundos
                            // para voltar depois do navegador.
                            waitForUsableNetwork(20_000L);
                            JSONObject tokenJson;
                            try {
                                tokenJson = postTokenFormJson(formBody, true);
                            } catch (Exception tokenError) {
                                // Botão de repetir só quando o pedido
                                // não chegou ao Google (código válido)
                                // e ainda há repetição manual.
                                boolean canRetry = isPreSendNetworkError(tokenError)
                                    && manualRetries < 3;
                                String message = friendlyOAuthTokenError(tokenError);
                                try {
                                    writeOAuthCallbackPage(os, false, escapeHtmlText(message), canRetry);
                                } catch (Exception ignored) { /* navegador já fechou */ }
                                if (canRetry) {
                                    continue;
                                }
                                call.reject(message);
                                break;
                            }
                            String accessToken = tokenJson.optString("access_token", "");
                            String refreshToken = tokenJson.optString("refresh_token", "");
                            String grantedScope = tokenJson.optString("scope", "");
                            long expiresIn = tokenJson.optLong("expires_in", 3500L);
                            if (accessToken.isEmpty()) {
                                throw new IllegalStateException("O Google não retornou o token de acesso. Volte ao aplicativo e tente conectar de novo.");
                            }
                            SharedPreferences.Editor ed = prefs().edit();
                            ed.putString("client_id", clientId);
                            ed.putString("client_secret", clientSecret);
                            ed.putString("access_token", accessToken);
                            ed.putLong("expires_at", System.currentTimeMillis() + (expiresIn * 1000L) - 60_000L);
                            if (!refreshToken.isEmpty()) {
                                ed.putString("refresh_token", refreshToken);
                            }
                            if (!grantedScope.isEmpty()) {
                                ed.putString("granted_scope", grantedScope);
                            }
                            ed.apply();
                            pendingForm = null;
                            writeOAuthCallbackPage(os, true,
                                "Você já pode fechar esta aba e voltar ao <strong>Go Bible</strong>.", false);
                            JSObject out = new JSObject();
                            out.put("ok", true);
                            out.put("connected", true);
                            out.put("hasRefreshToken", !prefs().getString("refresh_token", "").isEmpty());
                            out.put("canReadDriveModules", canReadDriveModules());
                            out.put("canWriteDriveModules", canWriteDriveModules());
                            call.resolve(out);
                            break;
                        } catch (Exception flowError) {
                            String message = flowError.getMessage() != null && !flowError.getMessage().trim().isEmpty()
                                ? flowError.getMessage()
                                : "Tempo esgotado ou erro ao conectar com o Google Drive.";
                            try {
                                writeOAuthCallbackPage(os, false, escapeHtmlText(message), false);
                            } catch (Exception ignored) { /* navegador já fechou */ }
                            call.reject(message);
                            break;
                        }
                    } finally {
                        try { client.close(); } catch (Exception ignored) {}
                    }
                }
            } catch (Exception e) {
                String detail = networkFailureDetail(e);
                if (detail != null) {
                    call.reject("Não foi possível conectar: " + detail + " e nada foi conectado. "
                        + "Confira a internet do aparelho e toque em Conectar Google Drive para tentar de novo.");
                } else {
                    call.reject(e.getMessage() != null && !e.getMessage().trim().isEmpty()
                        ? e.getMessage()
                        : "Tempo esgotado ou erro ao conectar com o Google Drive.");
                }
            } finally {
                if (server != null) {
                    try { server.close(); } catch (Exception ignored) {}
                }
                if (wakeLock != null) {
                    try { if (wakeLock.isHeld()) wakeLock.release(); } catch (Exception ignored) {}
                }
                DriveOAuthForegroundService.stop(getContext());
            }
        });
    }



    // Página do retorno OAuth no navegador: sucesso só depois do
    // token salvo; falha diz o motivo em pt-BR e o próximo passo.
    private static void writeOAuthCallbackPage(OutputStream os, boolean ok, String messageHtml, boolean canRetry) throws Exception {
        String title = ok ? "Google Drive conectado!" : "Não foi possível conectar";
        String html = "<!DOCTYPE html><html><head><meta charset=\"utf-8\"><title>"
            + (ok ? "Conectado" : "Não conectado") + "</title>"
            + "<style>body{font-family:sans-serif;padding:32px;text-align:center;background:#f5f1e8;color:#1f2328;}"
            + ".box{max-width:420px;margin:40px auto;padding:24px;border-radius:12px;background:#fff;box-shadow:0 4px 16px rgba(0,0,0,.1);}</style>"
            + "</head><body><div class=\"box\"><h2>" + title + "</h2>"
            + "<p>" + messageHtml + "</p>"
            + (canRetry
                ? "<p><a href=\"/retry\" style=\"display:inline-block;padding:14px 28px;border-radius:999px;"
                  + "background:#24496e;color:#fff;text-decoration:none;font-weight:700;font-size:17px\">"
                  + "Tentar de novo agora</a></p>"
                  + "<p>Sem autorizar de novo: o código continua válido porque o pedido nem saiu do aparelho.</p>"
                : "")
            + "</div></body></html>";
        byte[] bodyBytes = html.getBytes(StandardCharsets.UTF_8);
        String httpResp = "HTTP/1.1 200 OK\r\n"
            + "Content-Type: text/html; charset=utf-8\r\n"
            + "Content-Length: " + bodyBytes.length + "\r\n"
            + "Connection: close\r\n\r\n";
        os.write(httpResp.getBytes(StandardCharsets.UTF_8));
        os.write(bodyBytes);
        os.flush();
    }

    private static String escapeHtmlText(String text) {
        return String.valueOf(text)
            .replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")
            .replace("\"", "&quot;");
    }

    // Erro da troca/renovação de token em pt-BR acionável: o corpo cru
    // do Google (invalid_client, client_secret is missing...) virava
    // só "Falha ao conectar" na tela e escondia o que faltava.
    private String friendlyOAuthTokenError(Exception e) {
        return friendlyOAuthTokenError(e, true);
    }

    // connecting=true: troca do código na conexão nova ("nada foi
    // conectado" é verdade). connecting=false: renovação de quem já
    // está conectado — a redação não pode dizer que desconectou.
    private String friendlyOAuthTokenError(Exception e, boolean connecting) {
        String msg = e.getMessage() != null ? e.getMessage() : "";
        if (msg.startsWith("invalid_grant_after_transient")) {
            return "A primeira tentativa de concluir a conexão caiu no meio do caminho e pode ter consumido "
                + "o código de autorização, que só vale uma vez; nas novas tentativas automáticas o Google "
                + "recusou o mesmo código. Nada foi conectado. Toque em Conectar Google Drive para autorizar de novo.";
        }
        if (msg.contains("client_secret is missing") || msg.contains("invalid_client")
                || msg.contains("client secret is invalid")) {
            return "O Google recusou concluir a conexão porque o Client Secret falta ou não confere com este Client ID. "
                + "Confira o Client Secret do mesmo cliente em console.cloud.google.com → APIs e serviços → Credenciais, "
                + "cole no campo Client Secret em Configurações → Dados & Offline → Backup e toque em Conectar Google Drive.";
        }
        if (msg.contains("invalid_grant")) {
            return "O código de autorização expirou ou já foi usado. Volte ao aplicativo e toque em Conectar Google Drive para autorizar de novo.";
        }
        if (msg.contains("redirect_uri_mismatch")) {
            return "O Google recusou o endereço de retorno deste cliente OAuth. Confira se o cliente é do tipo App para computador em console.cloud.google.com → APIs e serviços → Credenciais e tente conectar de novo.";
        }
        String detail = networkFailureDetail(e);
        if (detail != null) {
            boolean exhausted = msg.startsWith("token_attempts_exhausted");
            return "Não foi possível concluir a conexão com o Google: " + detail + ". "
                + (exhausted ? "Tentei várias vezes automaticamente, esperando a rede voltar. " : "")
                + networkDiagnostic("oauth2.googleapis.com", e) + " "
                + (connecting ? "Nada foi conectado. " : "")
                + "Confira a internet do aparelho (trocar entre Wi-Fi e dados móveis pode ajudar) "
                + (connecting ? "e toque em Conectar Google Drive para tentar de novo." : "e tente de novo.");
        }
        if (msg.startsWith("Google Drive HTTP ")) {
            String code = msg.length() >= 21 ? msg.substring(18, 21) : "";
            return "O Google recusou concluir a conexão" + (code.isEmpty() ? "" : " (HTTP " + code + ")")
                + (connecting ? " e nada foi conectado. Volte ao aplicativo e toque em Conectar Google Drive para tentar de novo."
                              : ". Tente de novo.");
        }
        return "O Google não concluiu a conexão. Volte ao aplicativo e toque em Conectar Google Drive para tentar de novo.";
    }

    // =========================================================================
    // 2b. MÓDULOS CRIADOS NO DRIVE (leitura da pasta do Fabio + download)
    // =========================================================================

    /**
     * Lista os arquivos das subpastas Bíblia/Dicionários/Comentários
     * (MySword) e Go Bible (módulos próprios .ebapp) da pasta
     * "Módulos criados". Só leitura: nada é alterado no Drive.
     * Exige o escopo drive.readonly; sem ele, o Drive não mostra a pasta
     * (foi criada fora do aplicativo) e a resposta pede reconexão.
     */
    @PluginMethod
    public void listDriveModuleFiles(PluginCall call) {
        runAsync(call, () -> {
            try {
                if (!canReadDriveModules()) {
                    JSObject out = new JSObject();
                    out.put("ok", false);
                    out.put("needsReconnect", true);
                    out.put("message", "Para enxergar a pasta Módulos criados, toque em \"Reconectar e autorizar leitura do Drive\" em Configurações → Fontes → Módulos do Drive (o mesmo botão está em Dados & Offline → Backup) e autorize a leitura uma vez. O backup continua como está.");
                    call.resolve(out);
                    return;
                }
                String token = ensureValidAccessToken();
                String rootId = findFolderId(token, MODULES_ROOT_FOLDER, null);
                if (rootId == null || rootId.isEmpty()) {
                    JSObject out = new JSObject();
                    out.put("ok", false);
                    out.put("folderMissing", true);
                    out.put("message", "Não achei a pasta \"Módulos criados\" no seu Google Drive. Confira se ela existe com esse nome, com as subpastas Bíblia, Dicionários, Comentários e Go Bible.");
                    call.resolve(out);
                    return;
                }
                JSArray files = new JSArray();
                JSArray missing = new JSArray();
                for (String sub : MODULES_SUBFOLDERS) {
                    String subId = findFolderId(token, sub, rootId);
                    if (subId == null || subId.isEmpty()) {
                        missing.put(sub);
                        continue;
                    }
                    listFolderFiles(token, subId, sub, files);
                }
                JSObject out = new JSObject();
                out.put("ok", true);
                out.put("files", files);
                out.put("missingSubfolders", missing);
                call.resolve(out);
            } catch (Exception e) {
                rejectDriveError(call, e, "Falha ao procurar módulos no Google Drive.");
            }
        });
    }

    private void listFolderFiles(String token, String folderId, String category, JSArray out) throws Exception {
        String pageToken = "";
        do {
            String q = "'" + folderId + "' in parents and trashed=false"
                + " and mimeType!='application/vnd.google-apps.folder'";
            String url = DRIVE_FILES_API + "?q=" + urlEnc(q)
                + "&fields=" + urlEnc("nextPageToken,files(id,name,size,md5Checksum,modifiedTime,mimeType)")
                + "&pageSize=200&orderBy=name"
                + (pageToken.isEmpty() ? "" : "&pageToken=" + urlEnc(pageToken));
            JSONObject res = getJson(url, token);
            JSONArray arr = res.optJSONArray("files");
            if (arr != null) {
                for (int i = 0; i < arr.length(); i++) {
                    JSONObject f = arr.getJSONObject(i);
                    JSObject item = new JSObject();
                    item.put("id", f.optString("id", ""));
                    item.put("name", f.optString("name", ""));
                    item.put("category", category);
                    item.put("sizeBytes", f.optLong("size", 0L));
                    item.put("md5", f.optString("md5Checksum", ""));
                    item.put("modifiedTime", f.optString("modifiedTime", ""));
                    out.put(item);
                }
            }
            pageToken = res.optString("nextPageToken", "");
        } while (!pageToken.isEmpty());
    }

    /**
     * Baixa um módulo da pasta do Drive para EstudoBiblico/Download, de
     * onde o organizador registra como qualquer módulo movido para lá.
     * Baixa para temporário .part, confere tamanho e MD5 (quando o Drive
     * informa) e só então renomeia. Nunca apaga a origem no Drive nem
     * arquivo antigo do aparelho: versão nova tem nome novo e convive
     * com a antiga, que continua onde estava.
     */
    @PluginMethod
    public void downloadDriveModuleFile(PluginCall call) {
        final String fileId = call.getString("fileId", "").trim();
        final String fileName = call.getString("fileName", "").trim();
        final long expectedSize = call.getLong("sizeBytes", 0L);
        final String expectedMd5 = call.getString("md5", "").trim();
        if (fileId.isEmpty() || fileName.isEmpty()
                || fileName.contains("/") || fileName.contains("\\")
                || fileName.startsWith(".")) {
            call.reject("Arquivo de módulo inválido para baixar do Google Drive.");
            return;
        }
        runAsync(call, () -> {
            File part = null;
            try {
                File downloadDir = AppWorkspaceStorage.getDownloadInboxDir();
                if (downloadDir == null) {
                    throw new IllegalStateException("Pasta EstudoBiblico/Download indisponível neste aparelho.");
                }
                if (!downloadDir.exists() && !downloadDir.mkdirs()) {
                    throw new IllegalStateException("Não consegui criar a pasta EstudoBiblico/Download.");
                }
                File dest = new File(downloadDir, fileName);
                if (dest.isFile() && expectedSize > 0 && dest.length() == expectedSize
                        && (expectedMd5.isEmpty() || expectedMd5.equalsIgnoreCase(md5File(dest)))) {
                    JSObject out = new JSObject();
                    out.put("ok", true);
                    out.put("alreadyThere", true);
                    out.put("path", dest.getAbsolutePath());
                    out.put("sizeBytes", dest.length());
                    call.resolve(out);
                    return;
                }
                part = new File(downloadDir, fileName + ".part");
                // Espera a rede validada e repete queda transitória
                // até 3 vezes com espera crescente (mesmo tratamento
                // do OAuth): troca Wi-Fi/dados ou liberação da rede
                // do processo leva segundos e não pode derrubar o
                // lote inteiro. Perda de rede depois disso sobe com
                // código DRIVE_NETWORK_LOST e o JS para o lote,
                // guardando os pendentes para retomar sozinho.
                Exception lastNetworkError = null;
                for (int attempt = 1; attempt <= 3; attempt++) {
                    try {
                        waitForUsableNetwork(attempt == 1 ? 8_000L : 15_000L);
                        String token = ensureValidAccessToken();
                        downloadDriveFileToFileWithProgress(token, fileId, part, fileName, expectedSize, false);
                        lastNetworkError = null;
                        break;
                    } catch (Exception e) {
                        if (!isNetworkLoss(e) || attempt == 3) throw e;
                        lastNetworkError = e;
                        if (part.exists()) {
                            //noinspection ResultOfMethodCallIgnored
                            part.delete();
                        }
                        try { Thread.sleep(2_000L * attempt); }
                        catch (InterruptedException ie) {
                            Thread.currentThread().interrupt();
                            throw e;
                        }
                    }
                }
                if (lastNetworkError != null) throw lastNetworkError;
                if (expectedSize > 0 && part.length() != expectedSize) {
                    throw new IllegalStateException(
                        "O download de " + fileName + " veio incompleto e foi descartado; o módulo antigo continua como estava.");
                }
                if (!expectedMd5.isEmpty() && !expectedMd5.equalsIgnoreCase(md5File(part))) {
                    throw new IllegalStateException(
                        "A conferência de " + fileName + " não bateu e o download foi descartado; o módulo antigo continua como estava.");
                }
                if (dest.exists() && !dest.delete()) {
                    throw new IllegalStateException("Não consegui substituir " + fileName + " em EstudoBiblico/Download.");
                }
                if (!part.renameTo(dest)) {
                    copyFile(part, dest);
                    //noinspection ResultOfMethodCallIgnored
                    part.delete();
                }
                part = null;
                JSObject out = new JSObject();
                out.put("ok", true);
                out.put("alreadyThere", false);
                out.put("path", dest.getAbsolutePath());
                out.put("sizeBytes", dest.length());
                call.resolve(out);
            } catch (Exception e) {
                rejectDriveError(call, e, "Falha ao baixar módulo do Google Drive.");
            } finally {
                if (part != null && part.exists()) {
                    // Temporário incompleto não vira módulo nem fica na pasta.
                    //noinspection ResultOfMethodCallIgnored
                    part.delete();
                }
            }
        });
    }

    /**
     * Sobe um módulo registrado (vindo de EstudoBiblico/Download) para a
     * subpasta certa de "Módulos criados" (Fabio, 25/12/2026), para o
     * outro aparelho baixar pelo caminho de sempre. Envio retomável em
     * pedaços de 8 MiB (arquivo de 214 MB não cabe no envio simples):
     * queda de rede no meio consulta a sessão e continua do ponto
     * confirmado pelo Drive, sem recomeçar do zero. Só depois de o
     * arquivo novo estar conferido (tamanho e MD5) é que os antigos do
     * mesmo módulo (replaceIds, vindos da listagem dessa pasta) vão
     * para a lixeira do Drive — nada fora de "Módulos criados" é
     * tocado e lixeira é recuperável. Exige o escopo de escrita; sem
     * ele, responde needsReconnect sem enviar nada.
     */
    @PluginMethod
    public void uploadDriveModuleFile(PluginCall call) {
        final String path = call.getString("path", "").trim();
        final String fileName = call.getString("fileName", "").trim();
        final String category = call.getString("category", "").trim();
        final List<String> replaceIds = new ArrayList<>();
        JSArray rawReplace = call.getArray("replaceIds");
        if (rawReplace != null) {
            for (int i = 0; i < rawReplace.length(); i++) {
                String id = rawReplace.optString(i, "").trim();
                if (!id.isEmpty()) replaceIds.add(id);
            }
        }
        boolean categoryOk = false;
        for (String sub : MODULES_SUBFOLDERS) {
            if (sub.equals(category)) categoryOk = true;
        }
        if (path.isEmpty() || fileName.isEmpty() || !categoryOk
                || fileName.contains("/") || fileName.contains("\\")
                || fileName.startsWith(".")) {
            call.reject("Arquivo de módulo inválido para enviar ao Google Drive.");
            return;
        }
        runAsync(call, () -> {
            try {
                if (!canWriteDriveModules()) {
                    JSObject out = new JSObject();
                    out.put("ok", false);
                    out.put("needsReconnect", true);
                    out.put("message", "Para o aplicativo enviar módulos de EstudoBiblico/Download para a pasta Módulos criados, toque em \"Reconectar e autorizar leitura e envio do Drive\" em Configurações → Fontes → Módulos do Drive e autorize uma vez. O módulo fica aguardando e sobe sozinho depois.");
                    call.resolve(out);
                    return;
                }
                File file = new File(path);
                if (!file.isFile() || file.length() <= 0
                        || !fileName.equals(file.getName())
                        || !isInsideModuleRoots(file)) {
                    throw new IllegalStateException(
                        "O módulo " + fileName + " não está mais no lugar registrado neste aparelho; nada foi enviado.");
                }
                waitForUsableNetwork(8_000L);
                String token = ensureValidAccessToken();
                String rootId = findFolderId(token, MODULES_ROOT_FOLDER, null);
                if (rootId == null || rootId.isEmpty()) {
                    JSObject out = new JSObject();
                    out.put("ok", false);
                    out.put("folderMissing", true);
                    out.put("message", "Não achei a pasta \"Módulos criados\" no seu Google Drive; o módulo fica aguardando envio. Confira se ela existe com esse nome.");
                    call.resolve(out);
                    return;
                }
                String subId = findFolderId(token, category, rootId);
                if (subId == null || subId.isEmpty()) {
                    subId = findOrCreateFolder(token, category, rootId);
                }
                String localMd5 = md5File(file);
                JSONObject uploaded = resumableUploadModule(token, file, fileName, subId);
                String newId = uploaded.optString("id", "");
                if (newId.isEmpty() || !verifyDriveFile(token, newId, file.length(), localMd5)) {
                    if (!newId.isEmpty()) {
                        try { trashDriveFile(token, newId); } catch (Exception ignored) { }
                    }
                    throw new IllegalStateException(
                        "A conferência do envio de " + fileName + " não bateu; o arquivo enviado foi descartado e o antigo continua no Drive.");
                }
                int replaced = 0;
                int replaceFailed = 0;
                for (String oldId : replaceIds) {
                    if (oldId.equals(newId)) continue;
                    try {
                        trashDriveFile(ensureValidAccessToken(), oldId);
                        replaced++;
                    } catch (Exception e) {
                        replaceFailed++;
                    }
                }
                JSObject out = new JSObject();
                out.put("ok", true);
                out.put("id", newId);
                out.put("sizeBytes", file.length());
                out.put("modifiedTime", uploaded.optString("modifiedTime", ""));
                out.put("replacedCount", replaced);
                out.put("replaceFailedCount", replaceFailed);
                call.resolve(out);
            } catch (Exception e) {
                rejectDriveError(call, e, "Falha ao enviar módulo ao Google Drive.");
            }
        });
    }

    /**
     * Lista dos módulos instalados neste aparelho (Fabio,
     * 25/12/2026): arquivo JSON estável na raiz de "Módulos criados"
     * — lista-modulos-tablet.json ou lista-modulos-celular.json — para
     * a MJ sempre saber os nomes dos módulos que ele tem em cada
     * aparelho e cruzar com candidatos. O JS só chama quando a
     * impressão digital da lista muda (primeira vez completa; sem
     * mudança, não reenvia). Atualiza o mesmo arquivo no lugar
     * (upsert), nunca apaga nada e nunca cria cópia nova. Exige o
     * escopo de escrita; sem ele, responde needsReconnect sem enviar.
     */
    @PluginMethod
    public void uploadModuleInventoryJson(PluginCall call) {
        final String fileName = call.getString("fileName", "").trim();
        final String json = call.getString("inventoryJson", "");
        if (!"lista-modulos-tablet.json".equals(fileName)
                && !"lista-modulos-celular.json".equals(fileName)) {
            call.reject("Nome de lista de módulos inválido para enviar ao Google Drive.");
            return;
        }
        if (json == null || json.trim().isEmpty()) {
            call.reject("Nada para enviar: lista de módulos vazia.");
            return;
        }
        runAsync(call, () -> {
            try {
                if (!canWriteDriveModules()) {
                    JSObject out = new JSObject();
                    out.put("ok", false);
                    out.put("needsReconnect", true);
                    out.put("message", "Para o aplicativo manter a lista de módulos instalados no Drive, toque em \"Reconectar e autorizar leitura e envio do Drive\" em Configurações → Fontes → Módulos do Drive e autorize uma vez; a lista sobe sozinha depois.");
                    call.resolve(out);
                    return;
                }
                byte[] bytes = json.getBytes(StandardCharsets.UTF_8);
                waitForUsableNetwork(8_000L);
                String fileId = withNetworkRetry(() -> {
                    String token = ensureValidAccessToken();
                    String rootId = findFolderId(token, MODULES_ROOT_FOLDER, null);
                    if (rootId == null || rootId.isEmpty()) return null;
                    upsertDriveFile(token, fileName, "application/json", rootId, bytes);
                    return findFileIdByName(token, fileName, rootId);
                });
                if (fileId == null || fileId.isEmpty()) {
                    JSObject out = new JSObject();
                    out.put("ok", false);
                    out.put("folderMissing", true);
                    out.put("message", "Não achei a pasta \"Módulos criados\" no seu Google Drive; a lista de módulos fica aguardando envio. Confira se ela existe com esse nome.");
                    call.resolve(out);
                    return;
                }
                long now = System.currentTimeMillis();
                prefs().edit().putLong("last_module_inventory_at", now).apply();
                JSObject out = new JSObject();
                out.put("ok", true);
                out.put("id", fileId);
                out.put("fileName", fileName);
                out.put("path", MODULES_ROOT_FOLDER + "/" + fileName);
                out.put("bytes", bytes.length);
                out.put("sentAt", now);
                call.resolve(out);
            } catch (Exception e) {
                rejectDriveError(call, e, "Falha ao enviar a lista de módulos ao Google Drive.");
            }
        });
    }

    /**
     * Documento de erros deste aparelho (Fabio, 25/12/2026): o JS
     * monta o documento completo (o que aconteceu, onde, quando,
     * aparelho, versão, contexto, sem segredo) e só chama quando há
     * erro novo ou mudança — repetição não reenvia. Arquivo estável
     * por aparelho em "Módulos criados/Erros do aplicativo"
     * (erros-go-bible-tablet.md / erros-go-bible-celular.md),
     * atualizado no lugar (upsert), nunca apaga nada. Nome fora da
     * lista e documento gigante são recusados aqui, não só no JS.
     * Exige o escopo de escrita; sem ele, needsReconnect sem enviar.
     */
    @PluginMethod
    public void uploadErrorReport(PluginCall call) {
        final String fileName = call.getString("fileName", "").trim();
        final String document = call.getString("document", "");
        if (!"erros-go-bible-tablet.md".equals(fileName)
                && !"erros-go-bible-celular.md".equals(fileName)) {
            call.reject("Nome de documento de erros inválido para enviar ao Google Drive.");
            return;
        }
        if (document == null || document.trim().isEmpty()) {
            call.reject("Nada para enviar: documento de erros vazio.");
            return;
        }
        final byte[] bytes = document.getBytes(StandardCharsets.UTF_8);
        if (bytes.length > 512 * 1024) {
            call.reject("Documento de erros grande demais para enviar ao Google Drive.");
            return;
        }
        runAsync(call, () -> {
            try {
                if (!canWriteDriveModules()) {
                    JSObject out = new JSObject();
                    out.put("ok", false);
                    out.put("needsReconnect", true);
                    out.put("message", "Para o aplicativo enviar o documento de erros ao Drive, toque em \"Reconectar e autorizar leitura e envio do Drive\" em Configurações \u2192 Fontes \u2192 Módulos do Drive e autorize uma vez; os erros sobem sozinhos depois.");
                    call.resolve(out);
                    return;
                }
                waitForUsableNetwork(8_000L);
                String fileId = withNetworkRetry(() -> {
                    String token = ensureValidAccessToken();
                    String rootId = findFolderId(token, MODULES_ROOT_FOLDER, null);
                    if (rootId == null || rootId.isEmpty()) return null;
                    String errorsId = findOrCreateFolder(token, ERRORS_FOLDER, rootId);
                    upsertDriveFile(token, fileName, "text/markdown; charset=UTF-8", errorsId, bytes);
                    return findFileIdByName(token, fileName, errorsId);
                });
                if (fileId == null || fileId.isEmpty()) {
                    JSObject out = new JSObject();
                    out.put("ok", false);
                    out.put("folderMissing", true);
                    out.put("message", "Não achei a pasta \"Módulos criados\" no seu Google Drive; o documento de erros fica aguardando envio.");
                    call.resolve(out);
                    return;
                }
                long now = System.currentTimeMillis();
                prefs().edit().putLong("last_error_report_at", now).apply();
                JSObject out = new JSObject();
                out.put("ok", true);
                out.put("id", fileId);
                out.put("fileName", fileName);
                out.put("path", MODULES_ROOT_FOLDER + "/" + ERRORS_FOLDER + "/" + fileName);
                out.put("bytes", bytes.length);
                out.put("sentAt", now);
                call.resolve(out);
            } catch (Exception e) {
                rejectDriveError(call, e, "Falha ao enviar o documento de erros ao Google Drive.");
            }
        });
    }

    /**
     * Caixa de entrada/saída aplicativo <-> MJ no Drive (Fabio,
     * 25/12/2026): subpasta "caixa-mj" dentro de "Módulos criados".
     * O aplicativo só envia/lê JSON de uma lista fechada de nomes
     * (pedidos/uso/auditoria por aparelho; sugestões e respostas
     * da MJ). Nada vindo do Drive é executado: é texto para
     * mostrar. Upsert no mesmo arquivo, nada apagado.
     */
    private static final String MJ_BOX_FOLDER = "caixa-mj";

    private boolean isMjBoxUploadName(String fileName) {
        return fileName.matches("^(pedidos|uso|auditoria)-(tablet|celular)\\.json$");
    }

    private boolean isMjBoxDownloadName(String fileName) {
        return "sugestoes-mj.json".equals(fileName)
            || "respostas-mj.json".equals(fileName);
    }

    @PluginMethod
    public void uploadMjBoxJson(PluginCall call) {
        final String fileName = call.getString("fileName", "").trim();
        final String json = call.getString("json", "");
        if (!isMjBoxUploadName(fileName)) {
            call.reject("Nome de arquivo da caixa da MJ inválido para enviar ao Google Drive.");
            return;
        }
        if (json == null || json.trim().isEmpty()
                || json.getBytes(StandardCharsets.UTF_8).length > 512 * 1024) {
            call.reject("Nada para enviar: arquivo da caixa da MJ vazio ou grande demais.");
            return;
        }
        final byte[] bytes = json.getBytes(StandardCharsets.UTF_8);
        runAsync(call, () -> {
            try {
                if (!canWriteDriveModules()) {
                    JSObject out = new JSObject();
                    out.put("ok", false);
                    out.put("needsReconnect", true);
                    out.put("message", "Para o aplicativo enviar a caixa da MJ ao Drive, toque em \"Reconectar e autorizar leitura e envio do Drive\" em Configurações \u2192 Fontes \u2192 Módulos do Drive e autorize uma vez; sobe sozinho depois.");
                    call.resolve(out);
                    return;
                }
                waitForUsableNetwork(8_000L);
                String fileId = withNetworkRetry(() -> {
                    String token = ensureValidAccessToken();
                    String rootId = findFolderId(token, MODULES_ROOT_FOLDER, null);
                    if (rootId == null || rootId.isEmpty()) return null;
                    String boxId = findOrCreateFolder(token, MJ_BOX_FOLDER, rootId);
                    upsertDriveFile(token, fileName, "application/json", boxId, bytes);
                    return findFileIdByName(token, fileName, boxId);
                });
                JSObject out = new JSObject();
                out.put("ok", fileId != null && !fileId.isEmpty());
                out.put("folderMissing", fileId == null || fileId.isEmpty());
                out.put("fileName", fileName);
                out.put("path", MODULES_ROOT_FOLDER + "/" + MJ_BOX_FOLDER + "/" + fileName);
                out.put("sentAt", System.currentTimeMillis());
                call.resolve(out);
            } catch (Exception e) {
                rejectDriveError(call, e, "Falha ao enviar arquivo da caixa da MJ ao Google Drive.");
            }
        });
    }

    @PluginMethod
    public void downloadMjBoxJson(PluginCall call) {
        final String fileName = call.getString("fileName", "").trim();
        if (!isMjBoxDownloadName(fileName)) {
            call.reject("Nome de arquivo da caixa da MJ inválido para ler do Google Drive.");
            return;
        }
        runAsync(call, () -> {
            try {
                if (!canReadDriveModules()) {
                    JSObject out = new JSObject();
                    out.put("ok", false);
                    out.put("needsReconnect", true);
                    call.resolve(out);
                    return;
                }
                waitForUsableNetwork(8_000L);
                String content = withNetworkRetry(() -> {
                    String token = ensureValidAccessToken();
                    String rootId = findFolderId(token, MODULES_ROOT_FOLDER, null);
                    if (rootId == null || rootId.isEmpty()) return null;
                    String boxId = findFolderId(token, MJ_BOX_FOLDER, rootId);
                    if (boxId == null || boxId.isEmpty()) return null;
                    String fileId = findFileIdByName(token, fileName, boxId);
                    if (fileId == null || fileId.isEmpty()) return null;
                    byte[] bytes = downloadDriveFileBytes(token, fileId);
                    if (bytes.length > 512 * 1024) return null;
                    return new String(bytes, StandardCharsets.UTF_8);
                });
                JSObject out = new JSObject();
                out.put("ok", content != null);
                out.put("missing", content == null);
                out.put("fileName", fileName);
                if (content != null) out.put("json", content);
                call.resolve(out);
            } catch (Exception e) {
                rejectDriveError(call, e, "Falha ao ler arquivo da caixa da MJ do Google Drive.");
            }
        });
    }

    /**
     * Print para a MJ (Fabio, 25/12/2026): sobe imagem + áudio
     * opcional + documento de contexto (texto dele, transcrição
     * quando houver, tela/passagem, aparelho, versão, data/hora)
     * para "Módulos criados/caixa-mj/prints". Só arquivo da fila
     * interna de prints (files/prints-mj) pode subir — caminho
     * arbitrário do aparelho nunca é enviado. Nome fechado por
     * padrão; nada é apagado do Drive.
     */
    @PluginMethod
    public void uploadMjPrint(PluginCall call) {
        final String baseName = call.getString("baseName", "").trim();
        final String imagePath = call.getString("imagePath", "").trim();
        final String audioPath = call.getString("audioPath", "").trim();
        final String document = call.getString("document", "");
        if (!baseName.matches("^print-(tablet|celular)-[0-9]{8}-[0-9]{6}-[a-z0-9]{4,8}$")) {
            call.reject("Nome de print inválido para enviar ao Google Drive.");
            return;
        }
        if (document == null || document.trim().isEmpty()
                || document.getBytes(StandardCharsets.UTF_8).length > 128 * 1024) {
            call.reject("Documento do print vazio ou grande demais.");
            return;
        }
        // Remessa de vários prints (Fabio, 25/12/2026): imagePaths
        // traz todos em ordem; imagePath sozinho continua valendo
        // para remessa antiga de um print só.
        final List<File> imageFiles = new ArrayList<>();
        JSArray imagePaths = call.getArray("imagePaths");
        if (imagePaths != null && imagePaths.length() > 0) {
            if (imagePaths.length() > 20) {
                call.reject("Prints demais numa remessa só.");
                return;
            }
            for (int i = 0; i < imagePaths.length(); i++) {
                String path = imagePaths.optString(i, "").trim();
                if (!path.isEmpty()) imageFiles.add(new File(path));
            }
        }
        if (imageFiles.isEmpty() && !imagePath.isEmpty()) {
            imageFiles.add(new File(imagePath));
        }
        final File audioFile = audioPath.isEmpty() ? null : new File(audioPath);
        if (imageFiles.isEmpty()) {
            call.reject("Imagem do print não está na fila interna do aplicativo.");
            return;
        }
        for (File imageFile : imageFiles) {
            if (!isInsidePrintsQueue(imageFile) || !imageFile.isFile()
                    || imageFile.length() == 0
                    || imageFile.length() > 25L * 1024L * 1024L) {
                call.reject("Imagem do print não está na fila interna do aplicativo.");
                return;
            }
        }
        if (audioFile != null && (!isInsidePrintsQueue(audioFile)
                || !audioFile.isFile() || audioFile.length() == 0
                || audioFile.length() > 25L * 1024L * 1024L)) {
            call.reject("Áudio do print não está na fila interna do aplicativo.");
            return;
        }
        runAsync(call, () -> {
            try {
                if (!canWriteDriveModules()) {
                    JSObject out = new JSObject();
                    out.put("ok", false);
                    out.put("needsReconnect", true);
                    out.put("message", "Para enviar o print à MJ, toque em \"Reconectar e autorizar leitura e envio do Drive\" em Configurações → Fontes → Módulos do Drive e autorize uma vez; o print fica guardado e sobe sozinho depois.");
                    call.resolve(out);
                    return;
                }
                List<byte[]> imageBytesList = new ArrayList<>();
                for (File imageFile : imageFiles) {
                    imageBytesList.add(readFileBytes(imageFile));
                }
                byte[] audioBytes = audioFile == null
                    ? null : readFileBytes(audioFile);
                waitForUsableNetwork(8_000L);
                String folderId = withNetworkRetry(() -> {
                    String token = ensureValidAccessToken();
                    String rootId = findFolderId(token, MODULES_ROOT_FOLDER, null);
                    if (rootId == null || rootId.isEmpty()) return null;
                    String boxId = findOrCreateFolder(token, MJ_BOX_FOLDER, rootId);
                    String printsId = findOrCreateFolder(token, "prints", boxId);
                    for (int i = 0; i < imageFiles.size(); i++) {
                        String imageExt = extensionOf(
                            imageFiles.get(i).getName(), "png");
                        String imageMime = "jpg".equals(imageExt)
                                || "jpeg".equals(imageExt)
                            ? "image/jpeg" : "webp".equals(imageExt)
                            ? "image/webp" : "image/png";
                        String imageName = imageFiles.size() > 1
                            ? baseName + "-" + (i + 1) + "." + imageExt
                            : baseName + "." + imageExt;
                        upsertDriveFile(token, imageName,
                            imageMime, printsId, imageBytesList.get(i));
                    }
                    if (audioBytes != null) {
                        String audioExt = extensionOf(audioFile.getName(), "webm");
                        String audioMime = "m4a".equals(audioExt)
                            ? "audio/mp4" : "ogg".equals(audioExt)
                            ? "audio/ogg" : "mp3".equals(audioExt)
                            ? "audio/mpeg" : "wav".equals(audioExt)
                            ? "audio/wav" : "audio/webm";
                        upsertDriveFile(token, baseName + "." + audioExt,
                            audioMime, printsId, audioBytes);
                    }
                    upsertDriveFile(token, baseName + ".md",
                        "text/markdown; charset=UTF-8", printsId,
                        document.getBytes(StandardCharsets.UTF_8));
                    return printsId;
                });
                JSObject out = new JSObject();
                out.put("ok", folderId != null && !folderId.isEmpty());
                out.put("folderMissing", folderId == null || folderId.isEmpty());
                out.put("path", MODULES_ROOT_FOLDER + "/" + MJ_BOX_FOLDER
                    + "/prints/" + baseName + ".md");
                out.put("sentAt", System.currentTimeMillis());
                call.resolve(out);
            } catch (Exception e) {
                rejectDriveError(call, e, "Falha ao enviar o print à MJ pelo Google Drive.");
            }
        });
    }

    private boolean isInsidePrintsQueue(File file) {
        try {
            String dir = PrintMjPlugin.printsDir(getContext())
                .getCanonicalPath();
            return file.getCanonicalPath()
                .startsWith(dir + File.separator);
        } catch (Exception e) {
            return false;
        }
    }

    private byte[] readFileBytes(File file) throws Exception {
        try (FileInputStream in = new FileInputStream(file);
             ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            byte[] buffer = new byte[64 * 1024];
            int read;
            while ((read = in.read(buffer)) > 0) {
                out.write(buffer, 0, read);
            }
            return out.toByteArray();
        }
    }

    private String extensionOf(String name, String fallback) {
        int dot = name == null ? -1 : name.lastIndexOf('.');
        if (dot < 0 || dot == name.length() - 1) return fallback;
        String ext = name.substring(dot + 1).toLowerCase(Locale.ROOT);
        return ext.matches("[a-z0-9]{2,5}") ? ext : fallback;
    }

    // Só sobe arquivo de módulo já registrado dentro de
    // EstudoBiblico/Modulos (ou ainda em EstudoBiblico/Download):
    // caminho arbitrário do aparelho nunca é enviado.
    private boolean isInsideModuleRoots(File file) {
        try {
            String canonical = file.getCanonicalPath();
            File modules = AppWorkspaceStorage.getSubfolder("modules");
            File inbox = AppWorkspaceStorage.getDownloadInboxDir();
            return (modules != null && canonical.startsWith(modules.getCanonicalPath() + File.separator))
                || (inbox != null && canonical.startsWith(inbox.getCanonicalPath() + File.separator));
        } catch (Exception e) {
            return false;
        }
    }

    private void trashDriveFile(String token, String fileId) throws Exception {
        HttpURLConnection conn = openDriveConnection(
            DRIVE_FILES_API + "/" + fileId + "?fields=id,trashed");
        conn.setRequestMethod("POST");
        conn.setRequestProperty("X-HTTP-Method-Override", "PATCH");
        conn.setRequestProperty("Authorization", "Bearer " + token);
        conn.setRequestProperty("Content-Type", "application/json; charset=UTF-8");
        conn.setDoOutput(true);
        conn.setConnectTimeout(25_000);
        conn.setReadTimeout(30_000);
        try (OutputStream os = conn.getOutputStream()) {
            os.write("{\"trashed\":true}".getBytes(StandardCharsets.UTF_8));
            os.flush();
        }
        readResponseOrThrow(conn);
    }

    // Envio retomável do Drive: abre sessão com os metadados e manda
    // pedaços de 8 MiB. Resposta 308 diz até onde o Drive confirmou;
    // queda de rede consulta a sessão (Content-Range bytes */total) e
    // continua dali. Sessão expirada (404) reabre uma vez.
    private JSONObject resumableUploadModule(
            String token, File file, String fileName, String parentId) throws Exception {
        long total = file.length();
        String sessionUri = null;
        long offset = 0L;
        int networkFailures = 0;
        boolean sessionRestarted = false;
        boolean retried401 = false;
        final long chunkSize = 8L * 1024L * 1024L;
        while (true) {
            try {
                if (sessionUri == null) {
                    JSONObject meta = new JSONObject();
                    meta.put("name", fileName);
                    JSONArray parents = new JSONArray();
                    parents.put(parentId);
                    meta.put("parents", parents);
                    HttpURLConnection conn = openDriveConnection(
                        DRIVE_UPLOAD_API + "?uploadType=resumable"
                            + "&fields=" + urlEnc("id,name,size,md5Checksum,modifiedTime"));
                    conn.setRequestMethod("POST");
                    conn.setRequestProperty("Authorization", "Bearer " + token);
                    conn.setRequestProperty("Content-Type", "application/json; charset=UTF-8");
                    conn.setRequestProperty("X-Upload-Content-Type", "application/octet-stream");
                    conn.setRequestProperty("X-Upload-Content-Length", String.valueOf(total));
                    conn.setDoOutput(true);
                    conn.setConnectTimeout(30_000);
                    conn.setReadTimeout(60_000);
                    try (OutputStream os = conn.getOutputStream()) {
                        os.write(meta.toString().getBytes(StandardCharsets.UTF_8));
                        os.flush();
                    }
                    int code = conn.getResponseCode();
                    if (code == 401 && !retried401) {
                        conn.disconnect();
                        retried401 = true;
                        token = ensureValidAccessToken(true);
                        continue;
                    }
                    if (code < 200 || code >= 300) {
                        throw new IllegalStateException(
                            "Erro HTTP " + code + " ao abrir o envio de " + fileName + " ao Google Drive.");
                    }
                    sessionUri = conn.getHeaderField("Location");
                    conn.disconnect();
                    if (sessionUri == null || sessionUri.isEmpty()) {
                        throw new IllegalStateException(
                            "O Google Drive não abriu a sessão de envio de " + fileName + ".");
                    }
                    offset = 0L;
                }

                long end = Math.min(offset + chunkSize, total);
                int length = (int) (end - offset);
                HttpURLConnection conn = openDriveConnection(sessionUri);
                conn.setRequestMethod("PUT");
                conn.setRequestProperty("Authorization", "Bearer " + token);
                conn.setRequestProperty("Content-Type", "application/octet-stream");
                conn.setRequestProperty("Content-Range",
                    "bytes " + offset + "-" + (end - 1) + "/" + total);
                conn.setDoOutput(true);
                conn.setConnectTimeout(30_000);
                conn.setReadTimeout(300_000);
                conn.setFixedLengthStreamingMode(length);
                try (OutputStream os = conn.getOutputStream();
                     RandomAccessFile raf = new RandomAccessFile(file, "r")) {
                    raf.seek(offset);
                    byte[] buf = new byte[65536];
                    int remaining = length;
                    while (remaining > 0) {
                        int n = raf.read(buf, 0, Math.min(buf.length, remaining));
                        if (n <= 0) break;
                        os.write(buf, 0, n);
                        remaining -= n;
                    }
                    os.flush();
                }
                int code = conn.getResponseCode();
                if (code == 308) {
                    offset = confirmedOffset(conn.getHeaderField("Range"), end);
                    conn.disconnect();
                    networkFailures = 0;
                    emitUploadProgress(fileName, offset, total);
                    continue;
                }
                if (code == 401 && !retried401) {
                    conn.disconnect();
                    retried401 = true;
                    token = ensureValidAccessToken(true);
                    continue;
                }
                if (code == 404 && !sessionRestarted) {
                    conn.disconnect();
                    sessionRestarted = true;
                    sessionUri = null;
                    continue;
                }
                String body = readResponseOrThrow(conn);
                emitUploadProgress(fileName, total, total);
                return new JSONObject(body.isEmpty() ? "{}" : body);
            } catch (IOException e) {
                networkFailures++;
                if (networkFailures > 5) throw e;
                // Consulta a sessão para saber o ponto confirmado e
                // continua dali quando a rede voltar; sem sessão,
                // reabre. Perda de rede definitiva sobe para o JS
                // guardar o pendente e retomar sozinho.
                waitForUsableNetwork(15_000L);
                try { Thread.sleep(2_000L * networkFailures); }
                catch (InterruptedException ie) {
                    Thread.currentThread().interrupt();
                    throw e;
                }
                if (sessionUri != null) {
                    try {
                        HttpURLConnection probe = openDriveConnection(sessionUri);
                        probe.setRequestMethod("PUT");
                        probe.setRequestProperty("Authorization", "Bearer " + token);
                        probe.setRequestProperty("Content-Range", "bytes */" + total);
                        probe.setRequestProperty("Content-Length", "0");
                        probe.setConnectTimeout(30_000);
                        probe.setReadTimeout(60_000);
                        int probeCode = probe.getResponseCode();
                        if (probeCode == 308) {
                            offset = confirmedOffset(probe.getHeaderField("Range"), offset);
                            probe.disconnect();
                        } else if (probeCode >= 200 && probeCode < 300) {
                            String body = readResponseOrThrow(probe);
                            emitUploadProgress(fileName, total, total);
                            return new JSONObject(body.isEmpty() ? "{}" : body);
                        } else if (probeCode == 404 && !sessionRestarted) {
                            probe.disconnect();
                            sessionRestarted = true;
                            sessionUri = null;
                        } else {
                            probe.disconnect();
                            throw e;
                        }
                    } catch (IOException probeError) {
                        if (networkFailures >= 5) throw probeError;
                    }
                }
            }
        }
    }

    // "Range: bytes=0-8388607" -> próximo byte a enviar (8388608).
    private static long confirmedOffset(String rangeHeader, long fallback) {
        if (rangeHeader == null) return fallback;
        int dash = rangeHeader.lastIndexOf('-');
        if (dash < 0) return fallback;
        try {
            return Long.parseLong(rangeHeader.substring(dash + 1).trim()) + 1L;
        } catch (NumberFormatException e) {
            return fallback;
        }
    }

    private void emitUploadProgress(String fileName, long doneBytes, long totalBytes) {
        JSObject ev = new JSObject();
        ev.put("fileName", fileName);
        ev.put("uploading", true);
        ev.put("doneBytes", doneBytes);
        ev.put("totalBytes", totalBytes);
        ev.put("percent", totalBytes > 0
            ? (int) Math.min(100L, doneBytes * 100L / totalBytes) : 0);
        notifyListeners("driveModuleUploadProgress", ev);
    }

    private void downloadDriveFileToFileWithProgress(
            String token, String fileId, File dest, String fileName, long totalBytes, boolean retried401) throws Exception {
        HttpURLConnection conn = openDriveConnection(
            DRIVE_FILES_API + "/" + fileId + "?alt=media");
        conn.setRequestMethod("GET");
        conn.setRequestProperty("Authorization", "Bearer " + token);
        conn.setConnectTimeout(30_000);
        conn.setReadTimeout(300_000);
        int code = conn.getResponseCode();
        if (code == 401) {
            conn.disconnect();
            if (retried401) {
                throw new IllegalStateException(
                    "A autorização expirou. Reconecte a conta em Configurações → Fontes → Módulos do Drive para continuar o download.");
            }
            String fresh = ensureValidAccessToken(true);
            downloadDriveFileToFileWithProgress(fresh, fileId, dest, fileName, totalBytes, true);
            return;
        }
        if (code < 200 || code >= 300) {
            throw new IllegalStateException("Erro HTTP " + code + " ao baixar " + fileName + " do Google Drive.");
        }
        long done = 0L;
        long lastEmit = 0L;
        try (InputStream is = conn.getInputStream(); OutputStream os = new FileOutputStream(dest)) {
            byte[] buf = new byte[65536];
            int n;
            while ((n = is.read(buf)) > 0) {
                os.write(buf, 0, n);
                done += n;
                long now = System.currentTimeMillis();
                if (now - lastEmit >= 400L) {
                    lastEmit = now;
                    JSObject ev = new JSObject();
                    ev.put("fileName", fileName);
                    ev.put("doneBytes", done);
                    ev.put("totalBytes", totalBytes);
                    ev.put("percent", totalBytes > 0
                        ? (int) Math.min(100L, done * 100L / totalBytes) : 0);
                    notifyListeners("driveModuleDownloadProgress", ev);
                }
            }
            os.flush();
        } finally {
            conn.disconnect();
        }
    }

    private static String md5File(File f) throws Exception {
        MessageDigest md = MessageDigest.getInstance("MD5");
        try (InputStream in = new FileInputStream(f)) {
            byte[] buf = new byte[65536];
            int n;
            while ((n = in.read(buf)) > 0) md.update(buf, 0, n);
        }
        return toHex(md.digest());
    }

    @PluginMethod
    public void getAppFoldersBackupPreview(PluginCall call) {
        runAsync(call, () -> {
            try {
                AppScan scan = scanAppFolders();
                JSObject out = new JSObject();
                out.put("ok", true);
                out.put("fileCount", scan.files.size());
                out.put("totalBytes", scan.totalBytes);
                out.put("excludedSecretCount", scan.excludedSecretCount);
                out.put("excludedConvertedCount", scan.excludedConvertedCount);
                out.put("excludedConvertedBytes", scan.excludedConvertedBytes);
                out.put("unreadableCount", scan.unreadableCount);
                JSArray roots = new JSArray();
                for (AppRoot root : appRoots()) {
                    JSObject item = new JSObject();
                    item.put("id", root.id);
                    item.put("path", root.dir.getAbsolutePath());
                    item.put("exists", root.dir.isDirectory());
                    int count = 0; long bytes = 0;
                    for (AppFile f : scan.files) if (f.rootId.equals(root.id)) { count++; bytes += f.size; }
                    item.put("fileCount", count);
                    item.put("totalBytes", bytes);
                    roots.put(item);
                }
                out.put("roots", roots);
                call.resolve(out);
            } catch (Exception e) {
                call.reject(e.getMessage() != null ? e.getMessage() : "Falha ao contar os arquivos das pastas do aplicativo.");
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
        final boolean includeAppFolders = !Boolean.FALSE.equals(call.getBoolean("includeAppFolders", true));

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
                                // Streaming: banco de 24k livros nunca inteiro na RAM.
                                String existingId = findFileIdByName(token, FILE_LIBRARY, libFolderId);
                                upsertDriveFileStream(token, FILE_LIBRARY, libFolderId, snapshot, existingId);
                                sp.edit().putString("hash_library", sha).apply();
                                uploaded++;
                                report.put(makeReportItem(FILE_LIBRARY, "uploaded", snapshot.length()));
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

                JSObject appFiles = null;
                if (includeAppFolders) {
                    appFiles = syncAppFoldersToDrive(token, rootId, forceFull, report);
                    uploaded += appFiles.optInt("uploadedCount", 0);
                    skipped += appFiles.optInt("skippedCount", 0);
                }

                long now = System.currentTimeMillis();
                String summary = uploaded + " enviado(s), " + skipped + " inalterado(s)"
                    + (appFiles != null ? "; pastas do aplicativo: " + appFiles.optInt("fileCount", 0)
                        + " arquivo(s), " + appFiles.optInt("verifiedCount", 0) + " conferido(s)" : "");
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
                if (appFiles != null) out.put("appFiles", appFiles);
                call.resolve(out);
            } catch (Exception e) {
                call.reject(friendlyDriveError(e, "Falha ao enviar backup ao Google Drive."));
            }
        });
    }

    // =========================================================================
    // 4. RESTAURAÇÃO A PARTIR DO GOOGLE DRIVE
    // =========================================================================

    private JSObject restoreItem(String nome, String estado, int esperado, int obtido) {
        JSObject item = new JSObject();
        item.put("nome", nome);
        item.put("estado", estado);
        item.put("esperado", esperado);
        item.put("obtido", obtido);
        return item;
    }

    @PluginMethod
    public void restoreFromDrive(PluginCall call) {
        final boolean restoreLibrary = Boolean.TRUE.equals(call.getBoolean("restoreLibrary", true));
        final boolean restoreNotebooks = Boolean.TRUE.equals(call.getBoolean("restoreNotebooks", true));
        final boolean restoreTranslations = Boolean.TRUE.equals(call.getBoolean("restoreTranslations", true));
        final boolean restorePrefs = Boolean.TRUE.equals(call.getBoolean("restorePrefs", true));
        final boolean restoreAppFolders = !Boolean.FALSE.equals(call.getBoolean("restoreAppFolders", true));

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
                            File tmpDb = new File(getContext().getCacheDir(),
                                "drive_lib_restore_" + System.currentTimeMillis() + ".db");
                            try {
                                downloadDriveFileToFile(token, fileId, tmpDb);
                                if (tmpDb.length() > 0) {
                                    // Troca coordenada pelo LibraryCatalogDb
                                    // (lock de escrita + fechar/reabrir + migrações),
                                    // nunca sobrescrever o arquivo com o banco aberto.
                                    new LibraryCatalogDb(getContext())
                                        .restoreLocalBackup(tmpDb.getAbsolutePath());
                                    libraryRestored = true;
                                }
                            } finally {
                                //noinspection ResultOfMethodCallIgnored
                                tmpDb.delete();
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

                JSObject appFiles = null;
                if (restoreAppFolders) {
                    appFiles = restoreAppFoldersFromDrive(token, rootId);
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
                if (appFiles != null) out.put("appFiles", appFiles);
                // B1: lista por item pedido; JS finaliza cadernos/
                // traduções/preferências após gravar e reler.
                JSONArray restoreItems = new JSONArray();
                if (restoreLibrary) restoreItems.put(restoreItem("Biblioteca", libraryRestored ? "restaurado" : "ausente", 1, libraryRestored ? 1 : 0));
                if (restoreNotebooks) restoreItems.put(restoreItem("Cadernos", notebooksJson.isEmpty() ? "ausente" : "restaurado", 1, notebooksJson.isEmpty() ? 0 : 1));
                if (restoreTranslations) restoreItems.put(restoreItem("Traduções", translationsJson.isEmpty() ? "ausente" : "restaurado", 1, translationsJson.isEmpty() ? 0 : 1));
                if (restorePrefs) restoreItems.put(restoreItem("Preferências", prefsJson.isEmpty() ? "ausente" : "restaurado", 1, prefsJson.isEmpty() ? 0 : 1));
                if (restoreAppFolders) {
                    boolean found = appFiles != null && appFiles.optBoolean("manifestFound", false);
                    int expected = appFiles == null ? 0 : appFiles.optInt("fileCount", 0);
                    int obtained = appFiles == null ? 0 : appFiles.optInt("restoredCount", 0);
                    restoreItems.put(restoreItem("Pastas do aplicativo", !found ? "ausente" : (obtained >= expected ? "restaurado" : "falhou"), expected, obtained));
                }
                out.put("restoreItems", restoreItems);
                call.resolve(out);
            } catch (Exception e) {
                call.reject(friendlyDriveError(e, "Falha ao restaurar backup do Google Drive."));
            }
        });
    }


    // =========================================================================
    // SINCRONIZAÇÃO ENTRE APARELHOS (Fabio, 21/12/2026 — tablet x A55)
    // Arquivo dedicado, separado do backup completo: só notas, textos
    // do Editor e marcações (pacote autoral montado no JS). Módulos das
    // pastas mysword, Biblioteca e arquivos do aparelho NÃO entram —
    // cada aparelho mantém os seus módulos, independentes.
    // =========================================================================

    @PluginMethod
    public void downloadSyncJson(PluginCall call) {
        downloadNamedJson(call, FILE_SYNC, "syncJson",
            "Falha ao baixar a sincronização do Google Drive.");
    }

    @PluginMethod
    public void downloadSettingsJson(PluginCall call) {
        downloadNamedJson(call, FILE_SETTINGS, "settingsJson",
            "Falha ao baixar as configurações do Google Drive.");
    }

    private void downloadNamedJson(PluginCall call, String fileName, String outKey, String fallback) {
        runAsync(call, () -> {
            try {
                String json = withNetworkRetry(() -> {
                    String token = ensureValidAccessToken();
                    String rootId = findFolderId(token, ROOT_FOLDER_NAME, null);
                    String syncFolderId = rootId == null ? null : findFolderId(token, SUB_SYNC, rootId);
                    String fileId = syncFolderId == null ? null : findFileIdByName(token, fileName, syncFolderId);
                    return fileId == null ? null
                        : new String(downloadDriveFileBytes(token, fileId), StandardCharsets.UTF_8);
                });
                JSObject out = new JSObject();
                out.put("ok", true);
                out.put("exists", json != null);
                out.put(outKey, json == null ? "" : json);
                call.resolve(out);
            } catch (Exception e) {
                call.reject(friendlyDriveError(e, fallback));
            }
        });
    }

    @PluginMethod
    public void uploadSyncJson(PluginCall call) {
        uploadNamedJson(call, FILE_SYNC, call.getString("syncJson", ""),
            "Nada para sincronizar: pacote vazio.",
            "Falha ao enviar a sincronização ao Google Drive.", "last_sync_at");
    }

    @PluginMethod
    public void uploadSettingsJson(PluginCall call) {
        uploadNamedJson(call, FILE_SETTINGS, call.getString("settingsJson", ""),
            "Nada para enviar: configurações vazias.",
            "Falha ao enviar as configurações ao Google Drive.", "last_settings_sent_at");
    }

    private void uploadNamedJson(PluginCall call, String fileName, String json,
                                 String emptyMsg, String fallback, String lastAtKey) {
        if (json == null || json.trim().isEmpty()) {
            call.reject(emptyMsg);
            return;
        }
        runAsync(call, () -> {
            try {
                byte[] bytes = json.getBytes(StandardCharsets.UTF_8);
                withNetworkRetry(() -> {
                    String token = ensureValidAccessToken();
                    String rootId = findOrCreateFolder(token, ROOT_FOLDER_NAME, null);
                    String syncFolderId = findOrCreateFolder(token, SUB_SYNC, rootId);
                    upsertDriveFile(token, fileName, "application/json", syncFolderId, bytes);
                    return null;
                });
                long now = System.currentTimeMillis();
                prefs().edit().putLong(lastAtKey, now).apply();
                JSObject out = new JSObject();
                out.put("ok", true);
                out.put("syncedAt", now);
                out.put("bytes", bytes.length);
                call.resolve(out);
            } catch (Exception e) {
                call.reject(friendlyDriveError(e, fallback));
            }
        });
    }

    // =========================================================================
    // PASTAS DO APLICATIVO: ESPELHO COMPLETO COM MANIFESTO E CONFERÊNCIA
    // =========================================================================

    private static class AppRoot {
        final String id; final File dir;
        AppRoot(String id, File dir) { this.id = id; this.dir = dir; }
    }

    private static class AppFile {
        final String rootId; final String relativePath; final File file; final long size;
        String sha256 = ""; String md5 = "";
        AppFile(String rootId, String relativePath, File file) {
            this.rootId = rootId; this.relativePath = relativePath; this.file = file; this.size = file.length();
        }
        String key() { return rootId + "/" + relativePath; }
    }

    private static class AppScan {
        final List<AppFile> files = new ArrayList<>();
        long totalBytes = 0; int excludedSecretCount = 0; int unreadableCount = 0;
        int excludedConvertedCount = 0; long excludedConvertedBytes = 0;
    }

    private List<AppRoot> appRoots() {
        List<AppRoot> roots = new ArrayList<>();
        File ext = Environment.getExternalStorageDirectory();
        roots.add(new AppRoot("EstudoBiblico", new File(ext, "EstudoBiblico")));
        File docs = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOCUMENTS);
        roots.add(new AppRoot("Documents-EstudoBiblico", new File(docs, "EstudoBiblico")));
        return roots;
    }

    private AppScan scanAppFolders() throws Exception {
        AppScan scan = new AppScan();
        for (AppRoot root : appRoots()) {
            if (!root.dir.isDirectory()) continue;
            String rootCanonical = root.dir.getCanonicalPath();
            List<File> stack = new ArrayList<>();
            stack.add(root.dir);
            while (!stack.isEmpty()) {
                File dir = stack.remove(stack.size() - 1);
                File[] children = dir.listFiles();
                if (children == null) { scan.unreadableCount++; continue; }
                for (File child : children) {
                    String canonical = child.getCanonicalPath();
                    if (!canonical.equals(rootCanonical) && !canonical.startsWith(rootCanonical + File.separator)) {
                        scan.unreadableCount++;
                        continue;
                    }
                    if (child.isDirectory()) { stack.add(child); continue; }
                    if (!child.isFile()) continue;
                    String rel = root.dir.toPath().relativize(child.toPath()).toString().replace(File.separatorChar, '/');
                    if (isConvertedOutput(rel, child.getName())) {
                        scan.excludedConvertedCount++;
                        scan.excludedConvertedBytes += child.length();
                        continue;
                    }
                    if (isSecretFileName(child.getName())) { scan.excludedSecretCount++; continue; }
                    if (!child.canRead()) { scan.unreadableCount++; continue; }
                    AppFile item = new AppFile(root.id, rel, child);
                    scan.files.add(item);
                    scan.totalBytes += item.size;
                }
            }
        }
        scan.files.sort(Comparator.comparing(AppFile::key));
        return scan;
    }

    // Arquivos convertidos ficam fora do backup (Fabio, 20/12/2026: são muitos).
    // Saídas de conversão conhecidas: Exportacoes/ (EPUB->PDF, tradutor de
    // documentos e exportações) e PDFs_Separados/ (PDFs corrigidos do
    // Organizador), nas duas raízes; e, em qualquer pasta, o PDF corrigido
    // gerado pelo aplicativo, reconhecido pelo sufixo. A pasta da Biblioteca
    // (Modulos/Biblioteca) NÃO é excluída: nela o convertido não se distingue
    // do livro, e excluir a pasta tiraria os livros do backup.
    private static boolean isConvertedOutput(String relativePath, String fileName) {
        String rel = normalizeForCompare(relativePath);
        int slash = rel.indexOf('/');
        String firstSegment = slash >= 0 ? rel.substring(0, slash) : "";
        if ("exportacoes".equals(firstSegment) || "pdfs_separados".equals(firstSegment)) return true;
        String n = normalizeForCompare(fileName);
        if (!n.endsWith(".pdf")) return false;
        return n.contains("(paginas separadas)") || n.contains("(corrigido e separado)")
            || n.contains("(texto vertical corrigido)") || n.contains("(corrigido por ia)")
            || n.contains("(ocr ia)") || n.contains("(ocr local)");
    }

    private static String normalizeForCompare(String value) {
        String s = Normalizer.normalize(value == null ? "" : value, Normalizer.Form.NFD);
        return s.replaceAll("\\p{M}+", "").toLowerCase(Locale.ROOT).trim();
    }

    private static boolean isSecretFileName(String name) {
        String n = name.toLowerCase(Locale.ROOT);
        return n.contains("api-key") || n.contains("api_key") || n.contains("apikey")
            || n.contains("client_secret") || n.contains("secret") || n.contains("token")
            || n.contains("credential") || n.equals(".env") || n.endsWith(".env")
            || n.startsWith("id_rsa") || n.endsWith(".pem") || n.endsWith(".key");
    }

    private void emitBackupProgress(String phase, int current, int total, String file, long doneBytes, long totalBytes) {
        JSObject data = new JSObject();
        data.put("phase", phase);
        data.put("current", current);
        data.put("total", total);
        data.put("file", file);
        data.put("doneBytes", doneBytes);
        data.put("totalBytes", totalBytes);
        data.put("percent", totalBytes > 0 ? (int) Math.min(100, (doneBytes * 100L) / totalBytes)
            : (total > 0 ? (current * 100) / total : 100));
        notifyListeners("backupProgress", data);
    }

    private JSObject syncAppFoldersToDrive(String token, String rootId, boolean forceFull, JSArray report) throws Exception {
        AppScan scan = scanAppFolders();
        String appFolderId = findOrCreateFolder(token, SUB_APP_FILES, rootId);
        Map<String, String> folderCache = new HashMap<>();
        folderCache.put("", appFolderId);
        JSONArray manifestFiles = new JSONArray();
        int uploaded = 0, skipped = 0, verified = 0;
        long doneBytes = 0;
        SharedPreferences sp = prefs();

        for (int i = 0; i < scan.files.size(); i++) {
            AppFile item = scan.files.get(i);
            hashAppFile(item);
            String parentRel = parentRelativePath(item.rootId + "/" + item.relativePath);
            String parentId = ensureDriveFolderPath(token, appFolderId, parentRel, folderCache);
            String fileName = item.file.getName();
            String hashKey = "hash_appfile_" + sha256Bytes(item.key().getBytes(StandardCharsets.UTF_8));
            String existingId = findFileIdByName(token, fileName, parentId);
            boolean unchanged = !forceFull && item.sha256.equals(sp.getString(hashKey, "")) && existingId != null;
            String driveId;
            if (unchanged && verifyDriveFile(token, existingId, item.size, item.md5)) {
                skipped++; verified++; driveId = existingId;
            } else {
                driveId = upsertDriveFileStream(token, fileName, parentId, item.file, existingId);
                if (!verifyDriveFile(token, driveId, item.size, item.md5)) {
                    throw new IllegalStateException("Conferência falhou após enviar " + item.key() + " ao Google Drive.");
                }
                sp.edit().putString(hashKey, item.sha256).apply();
                uploaded++; verified++;
            }
            JSONObject entry = new JSONObject();
            entry.put("root", item.rootId);
            entry.put("path", item.relativePath);
            entry.put("sizeBytes", item.size);
            entry.put("sha256", item.sha256);
            entry.put("driveFileId", driveId);
            manifestFiles.put(entry);
            doneBytes += item.size;
            emitBackupProgress("backup", i + 1, scan.files.size(), item.key(), doneBytes, scan.totalBytes);
        }

        JSONObject manifest = new JSONObject();
        manifest.put("schema", "go_bible_app_folders_backup_v1");
        manifest.put("generatedAt", System.currentTimeMillis());
        manifest.put("fileCount", scan.files.size());
        manifest.put("totalBytes", scan.totalBytes);
        manifest.put("excludedSecretCount", scan.excludedSecretCount);
        manifest.put("excludedConvertedCount", scan.excludedConvertedCount);
        manifest.put("excludedConvertedBytes", scan.excludedConvertedBytes);
        manifest.put("unreadableCount", scan.unreadableCount);
        manifest.put("excluded", "Biblioteca do cartão (ex.: gospel/), pasta mysword/, chaves de API, arquivos com nome de segredo e arquivos convertidos (Exportacoes/, PDFs_Separados/ e PDFs corrigidos gerados) ficam fora.");
        manifest.put("files", manifestFiles);
        byte[] manifestBytes = manifest.toString().getBytes(StandardCharsets.UTF_8);
        upsertDriveFile(token, FILE_APP_MANIFEST, "application/json", appFolderId, manifestBytes);
        report.put(makeReportItem(SUB_APP_FILES + "/" + FILE_APP_MANIFEST, "uploaded", manifestBytes.length));

        JSObject out = new JSObject();
        out.put("fileCount", scan.files.size());
        out.put("totalBytes", scan.totalBytes);
        out.put("uploadedCount", uploaded);
        out.put("skippedCount", skipped);
        out.put("verifiedCount", verified);
        out.put("excludedSecretCount", scan.excludedSecretCount);
        out.put("excludedConvertedCount", scan.excludedConvertedCount);
        out.put("excludedConvertedBytes", scan.excludedConvertedBytes);
        out.put("unreadableCount", scan.unreadableCount);
        return out;
    }

    private JSObject restoreAppFoldersFromDrive(String token, String rootId) throws Exception {
        JSObject out = new JSObject();
        String appFolderId = findFolderId(token, SUB_APP_FILES, rootId);
        if (appFolderId == null) {
            out.put("manifestFound", false); out.put("restoredCount", 0); out.put("totalBytes", 0);
            return out;
        }
        String manifestId = findFileIdByName(token, FILE_APP_MANIFEST, appFolderId);
        if (manifestId == null) {
            out.put("manifestFound", false); out.put("restoredCount", 0); out.put("totalBytes", 0);
            return out;
        }
        JSONObject manifest = new JSONObject(new String(downloadDriveFileBytes(token, manifestId), StandardCharsets.UTF_8));
        JSONArray files = manifest.optJSONArray("files");
        if (files == null) files = new JSONArray();
        Map<String, File> rootsById = new HashMap<>();
        for (AppRoot root : appRoots()) rootsById.put(root.id, root.dir);
        long totalBytes = manifest.optLong("totalBytes", 0L);
        long doneBytes = 0;
        int restored = 0;
        List<String> failures = new ArrayList<>();

        for (int i = 0; i < files.length(); i++) {
            JSONObject entry = files.optJSONObject(i);
            if (entry == null) continue;
            String rootIdEntry = entry.optString("root", "");
            String rel = entry.optString("path", "");
            String driveId = entry.optString("driveFileId", "");
            long size = entry.optLong("sizeBytes", 0L);
            String sha = entry.optString("sha256", "");
            try {
                File rootDir = rootsById.get(rootIdEntry);
                if (rootDir == null || rel.isEmpty() || driveId.isEmpty() || isSecretFileName(new File(rel).getName())) {
                    throw new IllegalArgumentException("Entrada inválida no manifesto.");
                }
                File dest = new File(rootDir, rel);
                String rootCanonical = rootDir.getCanonicalPath();
                String destCanonical = dest.getCanonicalPath();
                if (!destCanonical.startsWith(rootCanonical + File.separator)) {
                    throw new IllegalArgumentException("Caminho fora da pasta do aplicativo.");
                }
                File parent = dest.getParentFile();
                if (parent != null && !parent.exists() && !parent.mkdirs()) {
                    throw new IllegalStateException("Não foi possível criar " + parent.getAbsolutePath());
                }
                File tmp = new File(parent, dest.getName() + ".restaurando-" + System.currentTimeMillis());
                try {
                    downloadDriveFileToFile(token, driveId, tmp);
                    if (tmp.length() != size || (!sha.isEmpty() && !sha.equals(sha256File(tmp)))) {
                        throw new IllegalStateException("Conferência SHA-256 falhou.");
                    }
                    if (dest.exists() && !dest.delete()) throw new IllegalStateException("Não foi possível substituir o arquivo atual.");
                    if (!tmp.renameTo(dest)) {
                        copyFile(tmp, dest);
                        //noinspection ResultOfMethodCallIgnored
                        tmp.delete();
                    }
                } finally {
                    if (tmp.exists()) { //noinspection ResultOfMethodCallIgnored
                        tmp.delete(); }
                }
                restored++;
            } catch (Exception e) {
                failures.add(rootIdEntry + "/" + rel + ": " + (e.getMessage() != null ? e.getMessage() : "erro"));
            }
            doneBytes += size;
            emitBackupProgress("restore", i + 1, files.length(), rootIdEntry + "/" + rel, doneBytes, totalBytes);
        }

        out.put("manifestFound", true);
        out.put("restoredCount", restored);
        out.put("fileCount", files.length());
        out.put("totalBytes", totalBytes);
        out.put("failureCount", failures.size());
        JSArray failureArray = new JSArray();
        for (String failure : failures) failureArray.put(failure);
        out.put("failures", failureArray);
        if (!failures.isEmpty()) {
            throw new IllegalStateException("Restauração das pastas terminou com " + failures.size()
                + " falha(s) de " + files.length() + " arquivo(s). Primeira: " + failures.get(0));
        }
        return out;
    }

    private static String parentRelativePath(String path) {
        int idx = path.lastIndexOf('/');
        return idx > 0 ? path.substring(0, idx) : "";
    }

    private String ensureDriveFolderPath(String token, String baseId, String relPath, Map<String, String> cache) throws Exception {
        if (relPath == null || relPath.isEmpty()) return baseId;
        String cached = cache.get(relPath);
        if (cached != null) return cached;
        String parentRel = parentRelativePath(relPath);
        String parentId = ensureDriveFolderPath(token, baseId, parentRel, cache);
        String name = relPath.substring(relPath.lastIndexOf('/') + 1);
        String id = findOrCreateFolder(token, name, parentId);
        cache.put(relPath, id);
        return id;
    }

    private void hashAppFile(AppFile item) throws Exception {
        MessageDigest sha = MessageDigest.getInstance("SHA-256");
        MessageDigest md5 = MessageDigest.getInstance("MD5");
        try (InputStream in = new FileInputStream(item.file)) {
            byte[] buf = new byte[65536]; int n;
            while ((n = in.read(buf)) > 0) { sha.update(buf, 0, n); md5.update(buf, 0, n); }
        }
        item.sha256 = toHex(sha.digest());
        item.md5 = toHex(md5.digest());
    }

    private boolean verifyDriveFile(String token, String fileId, long size, String md5) throws Exception {
        if (fileId == null || fileId.isEmpty()) return false;
        String url = DRIVE_FILES_API + "/" + fileId + "?fields=id,size,md5Checksum";
        JSONObject meta = getJson(url, token);
        long remoteSize = meta.optLong("size", -1L);
        String remoteMd5 = meta.optString("md5Checksum", "");
        return remoteSize == size && (remoteMd5.isEmpty() || remoteMd5.equalsIgnoreCase(md5));
    }

    private String upsertDriveFileStream(String token, String name, String parentId, File file, String existingId) throws Exception {
        return upsertDriveFileStream(token, name, parentId, file, existingId, false);
    }

    private String upsertDriveFileStream(String token, String name, String parentId, File file, String existingId, boolean retried401) throws Exception {
        String id = existingId;
        if (id == null || id.isEmpty()) {
            JSONObject meta = new JSONObject();
            meta.put("name", name);
            JSONArray parents = new JSONArray(); parents.put(parentId); meta.put("parents", parents);
            JSONObject created = postJson(DRIVE_FILES_API + "?fields=id", token, meta.toString());
            id = created.optString("id", "");
            if (id.isEmpty()) throw new IllegalStateException("Falha ao criar " + name + " no Google Drive.");
        }
        HttpURLConnection conn = openDriveConnection(DRIVE_UPLOAD_API + "/" + id + "?uploadType=media");
        conn.setRequestMethod("POST");
        conn.setRequestProperty("X-HTTP-Method-Override", "PATCH");
        conn.setRequestProperty("Authorization", "Bearer " + token);
        conn.setRequestProperty("Content-Type", "application/octet-stream");
        conn.setDoOutput(true);
        conn.setConnectTimeout(30_000);
        conn.setReadTimeout(300_000);
        conn.setFixedLengthStreamingMode(file.length());
        try (OutputStream os = conn.getOutputStream(); InputStream in = new FileInputStream(file)) {
            byte[] buf = new byte[65536]; int n;
            while ((n = in.read(buf)) > 0) os.write(buf, 0, n);
            os.flush();
        }
        int code = conn.getResponseCode();
        if (code == 401 && !retried401) {
            // Token venceu no meio de um envio longo: renova e tenta 1 vez.
            conn.disconnect();
            String fresh = ensureValidAccessToken(true);
            return upsertDriveFileStream(fresh, name, parentId, file, id, true);
        }
        readResponseOrThrow(conn);
        return id;
    }

    private void downloadDriveFileToFile(String token, String fileId, File dest) throws Exception {
        downloadDriveFileToFile(token, fileId, dest, false);
    }

    private void downloadDriveFileToFile(String token, String fileId, File dest, boolean retried401) throws Exception {
        HttpURLConnection conn = openDriveConnection(DRIVE_FILES_API + "/" + fileId + "?alt=media");
        conn.setRequestMethod("GET");
        conn.setRequestProperty("Authorization", "Bearer " + token);
        conn.setConnectTimeout(30_000);
        conn.setReadTimeout(300_000);
        int code = conn.getResponseCode();
        if (code == 401 && !retried401) {
            conn.disconnect();
            String fresh = ensureValidAccessToken(true);
            downloadDriveFileToFile(fresh, fileId, dest, true);
            return;
        }
        if (code < 200 || code >= 300) throw new IllegalStateException("Erro HTTP " + code + " ao baixar arquivo do Google Drive.");
        try (InputStream is = conn.getInputStream(); OutputStream os = new FileOutputStream(dest)) {
            byte[] buf = new byte[65536]; int n;
            while ((n = is.read(buf)) > 0) os.write(buf, 0, n);
            os.flush();
        } finally { conn.disconnect(); }
    }

    private static void copyFile(File from, File to) throws Exception {
        try (InputStream in = new FileInputStream(from); OutputStream out = new FileOutputStream(to)) {
            byte[] buf = new byte[65536]; int n;
            while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
            out.flush();
        }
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
        withNetworkRetry(() -> {
            upsertDriveFile(token, fileName, "application/json", folderId, bytes);
            return null;
        });
        sp.edit().putString(hashPrefKey, sha).apply();
        report.put(makeReportItem(fileName, "uploaded", bytes.length));
        return new int[] { 1, 0 };
    }

    private String ensureValidAccessToken() throws Exception {
        return ensureValidAccessToken(false);
    }

    private String ensureValidAccessToken(boolean forceRefresh) throws Exception {
        SharedPreferences sp = prefs();
        String access = sp.getString("access_token", "");
        long expiresAt = sp.getLong("expires_at", 0L);
        if (!forceRefresh && !access.isEmpty() && System.currentTimeMillis() < expiresAt) {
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

        JSONObject resp;
        try {
            resp = postTokenFormJson(form.toString(), false);
        } catch (Exception e) {
            String msg = e.getMessage() != null ? e.getMessage() : "";
            if (msg.contains("invalid_grant")) {
                // Autorização revogada/expirada: limpa os tokens para a
                // tela parar de mostrar "Conectado" zumbi e orienta reconectar.
                sp.edit()
                    .remove("access_token")
                    .remove("refresh_token")
                    .remove("expires_at")
                    .apply();
                throw new IllegalStateException(
                    "A autorização do Google Drive expirou ou foi revogada. Toque em Conectar Google Drive para autorizar de novo; nenhum backup foi apagado da nuvem.");
            }
            // Qualquer outra falha (rede, prazo, HTTP temporário,
            // segredo) sai traduzida com o motivo real, nunca crua.
            throw new IllegalStateException(friendlyOAuthTokenError(e, false));
        }
        String nextAccess = resp.optString("access_token", "");
        long expiresIn = resp.optLong("expires_in", 3500L);
        if (nextAccess.isEmpty()) {
            throw new IllegalStateException("Não foi possível renovar o acesso ao Google Drive.");
        }

        SharedPreferences.Editor editor = sp.edit()
            .putString("access_token", nextAccess)
            .putLong("expires_at", System.currentTimeMillis() + (expiresIn * 1000L) - 60_000L);
        // Se o Google rotacionar o refresh_token, guarda o novo.
        String rotatedRefresh = resp.optString("refresh_token", "");
        if (!rotatedRefresh.isEmpty()) {
            editor.putString("refresh_token", rotatedRefresh);
        }
        String refreshedScope = resp.optString("scope", "");
        if (!refreshedScope.isEmpty()) {
            editor.putString("granted_scope", refreshedScope);
        }
        editor.apply();
        return nextAccess;
    }

    // Drive q: escapar barra invertida antes do apóstrofo (docs do Drive).
    private static String escapeDriveQueryValue(String value) {
        return String.valueOf(value).replace("\\", "\\\\").replace("'", "\\'");
    }

    private String findFolderId(String token, String name, String parentId) throws Exception {
        StringBuilder q = new StringBuilder();
        q.append("mimeType='application/vnd.google-apps.folder' and trashed=false and name='")
         .append(escapeDriveQueryValue(name)).append("'");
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
        String q = "trashed=false and name='" + escapeDriveQueryValue(name) + "' and '" + parentId + "' in parents";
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
            HttpURLConnection conn = openDriveConnection(url);
            conn.setRequestMethod("POST");
            conn.setRequestProperty("X-HTTP-Method-Override", "PATCH");
            conn.setRequestProperty("Authorization", "Bearer " + token);
            conn.setRequestProperty("Content-Type", mimeType);
            conn.setDoOutput(true);
            conn.setConnectTimeout(30_000);
            conn.setReadTimeout(120_000);
            conn.setFixedLengthStreamingMode(content.length);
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

        HttpURLConnection conn = openDriveConnection(DRIVE_UPLOAD_API + "?uploadType=multipart&fields=id");
        conn.setRequestMethod("POST");
        conn.setRequestProperty("Authorization", "Bearer " + token);
        conn.setRequestProperty("Content-Type", "multipart/related; boundary=" + boundary);
        conn.setDoOutput(true);
        conn.setConnectTimeout(30_000);
        conn.setReadTimeout(120_000);
        conn.setFixedLengthStreamingMode(payload.length);
        try (OutputStream os = conn.getOutputStream()) {
            os.write(payload);
            os.flush();
        }
        readResponseOrThrow(conn);
    }

    private byte[] downloadDriveFileBytes(String token, String fileId) throws Exception {
        return withNetworkRetry(() -> downloadDriveFileBytesOnce(token, fileId));
    }

    private byte[] downloadDriveFileBytesOnce(String token, String fileId) throws Exception {
        String url = DRIVE_FILES_API + "/" + fileId + "?alt=media";
        HttpURLConnection conn = openDriveConnection(url);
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

    private static JSObject makeReportItem(String name, String status, long sizeBytes) {
        JSObject obj = new JSObject();
        obj.put("name", name);
        obj.put("status", status);
        obj.put("sizeBytes", sizeBytes);
        return obj;
    }

    private JSONObject getJson(String urlStr, String bearerToken) throws Exception {
        HttpURLConnection conn = openDriveConnection(urlStr);
        conn.setRequestMethod("GET");
        conn.setRequestProperty("Authorization", "Bearer " + bearerToken);
        conn.setConnectTimeout(25_000);
        conn.setReadTimeout(30_000);
        return new JSONObject(readResponseOrThrow(conn));
    }

    private JSONObject postJson(String urlStr, String bearerToken, String jsonBody) throws Exception {
        HttpURLConnection conn = openDriveConnection(urlStr);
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

    // Pedido de token (troca do código e renovação) com nova
    // tentativa automática e prazo generoso: antes era tentativa
    // única de 25s/30s, sem repetir — no A55 a troca caiu duas vezes
    // seguidas em 22/12/2026 ("rede instável") enquanto no tablet
    // funcionava, e cada queda obrigava autorizar tudo de novo no
    // navegador. Agora são até 3 tentativas (conectar 30s, esperar a
    // resposta 60s, espera crescente entre elas) e só repete em
    // falha transitória (rede/prazo/HTTP 429/5xx); recusa definitiva
    // do Google (segredo, código, retorno) não repete.
    // Código de autorização é de uso único: se a tentativa que caiu
    // chegou ao Google, a repetição volta invalid_grant — isso é
    // marcado à parte para o aviso dizer a verdade em vez de
    // "código expirado". Renovação usa refresh_token reutilizável,
    // repetir é seguro.
    private JSONObject postTokenFormJson(String formBody, boolean singleUseCode) throws Exception {
        Exception last = null;
        boolean mayHaveReachedGoogle = false;
        // Falha antes de sair do aparelho (DNS não resolveu, conexão
        // não abriu) não consome o código de uso único: repetir é
        // seguro e é o caso do A55 em 25/12/2026 — 3 tentativas em
        // ~6s não bastavam para a rede do aplicativo voltar depois
        // do navegador. São até 6 tentativas com espera crescente
        // (2+4+8+15+25s), esperando rede validada antes de cada uma.
        // Falha que pode ter chegado ao Google (prazo, corte no meio)
        // com código de uso único: teto de 3, como antes.
        // Renovação (refresh_token reutilizável): 6 em qualquer
        // falha transitória.
        for (int attempt = 1; attempt <= 6; attempt++) {
            try {
                if (attempt > 1) waitForUsableNetwork(20_000L);
                return postFormJsonOnce(TOKEN_URL, formBody, 30_000, 60_000);
            } catch (Exception e) {
                last = e;
                String msg = e.getMessage() == null ? "" : e.getMessage();
                if (singleUseCode && mayHaveReachedGoogle && msg.contains("invalid_grant")) {
                    throw new IllegalStateException("invalid_grant_after_transient: " + msg);
                }
                if (!isTransientNetworkError(e)) throw e;
                boolean neverLeftDevice = isPreSendNetworkError(e);
                if (!neverLeftDevice) mayHaveReachedGoogle = true;
                int maxAttempts = (singleUseCode && mayHaveReachedGoogle) ? 3 : 6;
                if (attempt >= maxAttempts) {
                    throw new IOException("token_attempts_exhausted", e);
                }
                long[] waits = { 2000L, 4000L, 8000L, 15000L, 25000L };
                try { Thread.sleep(waits[Math.min(attempt - 1, waits.length - 1)]); }
                catch (InterruptedException ie) { Thread.currentThread().interrupt(); throw e; }
            }
        }
        throw last;
    }

    // A falha aconteceu antes de qualquer byte sair: DNS não
    // resolveu ou a conexão nem abriu. O Google não viu o pedido,
    // então o código de autorização continua válido para repetir.
    private static boolean isPreSendNetworkError(Throwable t) {
        for (Throwable cur = t; cur != null; cur = cur.getCause()) {
            if (cur instanceof UnknownHostException || cur instanceof ConnectException) {
                return true;
            }
        }
        return false;
    }

    private JSONObject postFormJsonOnce(String urlStr, String formBody,
                                               int connectTimeoutMs, int readTimeoutMs) throws Exception {
        HttpURLConnection conn = openDriveConnection(urlStr);
        conn.setRequestMethod("POST");
        conn.setRequestProperty("Content-Type", "application/x-www-form-urlencoded; charset=UTF-8");
        conn.setDoOutput(true);
        conn.setConnectTimeout(connectTimeoutMs);
        conn.setReadTimeout(readTimeoutMs);
        try {
            try (OutputStream os = conn.getOutputStream()) {
                os.write(formBody.getBytes(StandardCharsets.UTF_8));
                os.flush();
            }
            return new JSONObject(readResponseOrThrow(conn));
        } finally {
            conn.disconnect();
        }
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

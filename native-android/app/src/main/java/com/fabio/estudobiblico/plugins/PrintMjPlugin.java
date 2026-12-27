package com.fabio.estudobiblico.plugins;

import android.Manifest;
import android.app.Activity;
import android.content.ContentResolver;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.database.ContentObserver;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.os.Handler;
import android.os.Looper;
import android.provider.MediaStore;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import android.util.Base64;

import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.lang.reflect.Proxy;
import java.util.ArrayList;
import java.util.Locale;
import java.util.concurrent.Executors;

/**
 * Print para a MJ (Fabio, 25/12/2026): NENHUM botão nem opção
 * visível no aplicativo. Só o ato de tirar um print com o Go Bible
 * na tela abre a caixinha de envio (prévia + texto e/ou áudio).
 *
 * Detecção, sem permissão invasiva além do necessário:
 * - Android 14+: API oficial de detecção de captura
 *   (Activity.ScreenCaptureCallback, permissão normal
 *   DETECT_SCREEN_CAPTURE; ele pode desligar nas configurações do
 *   Android). A API só avisa que houve print, sem entregar a imagem.
 * - Reserva em qualquer Android: observador do MediaStore enquanto
 *   o aplicativo está em primeiro plano, procurando imagem nova na
 *   pasta de capturas. Print de outro aplicativo, com o Go Bible
 *   atrás, não dispara nada.
 * - Para ler a imagem do print é preciso permissão de imagens
 *   (READ_MEDIA_IMAGES no Android 13+; no Android 12 ou menos,
 *   READ_EXTERNAL_STORAGE já declarada) ou o acesso total a
 *   arquivos que ele já concedeu para os módulos. Sem leitura, a
 *   caixinha abre explicando e o botão de permitir fica só nela.
 * - Compartilhar uma imagem para o Go Bible (ACTION_SEND image/*)
 *   abre a mesma caixinha; quem compartilha concede a leitura
 *   daquela imagem, sem permissão nova.
 *
 * A imagem é copiada para a fila interna (files/prints-mj), fora
 * do cache regenerável. Nada sai do aparelho sem ele confirmar na
 * caixinha; o envio ao Drive é do GoogleDriveBackupPlugin.
 */
@CapacitorPlugin(name = "PrintMj")
public class PrintMjPlugin extends Plugin {
    private static final int REQ_IMAGE_PERMISSION = 4711;
    private static final int REQ_AUDIO_PERMISSION = 4712;
    private static final long SCREENSHOT_WINDOW_MS = 20_000L;
    private static final long PERMISSION_RETRY_WINDOW_MS = 180_000L;

    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private ContentObserver mediaObserver;
    private Object screenCaptureCallback;
    private boolean foreground = false;
    private long observerStartedAt = 0L;
    private String lastEmittedKey = "";
    private long lastScreenshotAt = 0L;
    private JSObject pendingPrint;
    private SpeechRecognizer recognizer;
    private String transcriptFinal = "";
    private String transcriptPartial = "";
    private boolean transcribing = false;
    private Intent transcriptionIntent;
    private PluginCall pendingPermissionCall;

    public static File printsDir(Context context) {
        File dir = new File(context.getFilesDir(), "prints-mj");
        if (!dir.exists()) dir.mkdirs();
        return dir;
    }

    @Override
    public void load() {
        super.load();
        registerScreenCaptureCallback();
        startMediaObserver();
        handleSharedIntent(getActivity() != null
            ? getActivity().getIntent() : null);
    }

    @Override
    protected void handleOnResume() {
        super.handleOnResume();
        foreground = true;
    }

    @Override
    protected void handleOnPause() {
        foreground = false;
        super.handleOnPause();
    }

    @Override
    protected void handleOnDestroy() {
        stopMediaObserver();
        unregisterScreenCaptureCallback();
        destroyRecognizer();
        super.handleOnDestroy();
    }

    @Override
    protected void handleOnNewIntent(Intent intent) {
        super.handleOnNewIntent(intent);
        handleSharedIntent(intent);
    }

    /* ---------- detecção oficial Android 14+ (reflexão) -------- */

    private void registerScreenCaptureCallback() {
        if (Build.VERSION.SDK_INT < 34 || getActivity() == null) return;
        try {
            Class<?> callbackClass =
                Class.forName("android.app.Activity$ScreenCaptureCallback");
            screenCaptureCallback = Proxy.newProxyInstance(
                callbackClass.getClassLoader(),
                new Class<?>[]{callbackClass},
                (proxy, method, args) -> {
                    if ("onScreenCaptured".equals(method.getName())) {
                        onScreenshotDetected();
                    }
                    return null;
                });
            Activity.class.getMethod("registerScreenCaptureCallback",
                    java.util.concurrent.Executor.class, callbackClass)
                .invoke(getActivity(), Executors.newSingleThreadExecutor(),
                    screenCaptureCallback);
        } catch (Exception ignored) {
            // Sem a API oficial neste aparelho: vale o observador.
            screenCaptureCallback = null;
        }
    }

    private void unregisterScreenCaptureCallback() {
        if (screenCaptureCallback == null || getActivity() == null) return;
        try {
            Class<?> callbackClass =
                Class.forName("android.app.Activity$ScreenCaptureCallback");
            Activity.class.getMethod("unregisterScreenCaptureCallback",
                    callbackClass)
                .invoke(getActivity(), screenCaptureCallback);
        } catch (Exception ignored) {
        }
        screenCaptureCallback = null;
    }

    /* ---------- reserva: observador do MediaStore -------------- */

    private void startMediaObserver() {
        try {
            observerStartedAt = System.currentTimeMillis();
            mediaObserver = new ContentObserver(mainHandler) {
                @Override
                public void onChange(boolean selfChange, Uri uri) {
                    if (!foreground) return;
                    // A imagem pode ainda estar sendo gravada.
                    mainHandler.postDelayed(
                        () -> findLatestScreenshot(SCREENSHOT_WINDOW_MS, false),
                        700L);
                }
            };
            getContext().getContentResolver().registerContentObserver(
                MediaStore.Images.Media.EXTERNAL_CONTENT_URI,
                true, mediaObserver);
        } catch (Exception ignored) {
            mediaObserver = null;
        }
    }

    private void stopMediaObserver() {
        try {
            if (mediaObserver != null) {
                getContext().getContentResolver()
                    .unregisterContentObserver(mediaObserver);
            }
        } catch (Exception ignored) {
        }
        mediaObserver = null;
    }

    private void onScreenshotDetected() {
        lastScreenshotAt = System.currentTimeMillis();
        // Espera o sistema gravar a imagem e tenta algumas vezes.
        for (long delay : new long[]{500L, 1500L, 3000L}) {
            mainHandler.postDelayed(
                () -> findLatestScreenshot(SCREENSHOT_WINDOW_MS, true), delay);
        }
        // Se a imagem não puder ser lida, a caixinha abre mesmo
        // assim explicando a permissão (só dentro dela).
        mainHandler.postDelayed(() -> {
            if (System.currentTimeMillis() - lastScreenshotAt >= 3200L
                    && !canReadImages()) {
                emitNeedsPermission();
            }
        }, 3400L);
    }

    private boolean canReadImages() {
        try {
            if (Build.VERSION.SDK_INT >= 30
                    && Environment.isExternalStorageManager()) {
                return true;
            }
            String permission = Build.VERSION.SDK_INT >= 33
                ? Manifest.permission.READ_MEDIA_IMAGES
                : Manifest.permission.READ_EXTERNAL_STORAGE;
            return ContextCompat.checkSelfPermission(getContext(), permission)
                == PackageManager.PERMISSION_GRANTED;
        } catch (Exception e) {
            return false;
        }
    }

    /** Acha o print mais novo, copia para a fila e avisa o JS. */
    private synchronized void findLatestScreenshot(long windowMs,
                                                   boolean fromOfficialApi) {
        if (!foreground && !fromOfficialApi) return;
        if (!canReadImages()) return;
        long sinceSec = (System.currentTimeMillis() - windowMs) / 1000L;
        String pathColumn = Build.VERSION.SDK_INT >= 29
            ? MediaStore.Images.Media.RELATIVE_PATH
            : MediaStore.Images.Media.DATA;
        String[] projection = {
            MediaStore.Images.Media._ID,
            MediaStore.Images.Media.DISPLAY_NAME,
            MediaStore.Images.Media.DATE_ADDED,
            MediaStore.Images.Media.MIME_TYPE,
            pathColumn
        };
        String selection = MediaStore.Images.Media.DATE_ADDED + " >= ? AND ("
            + pathColumn + " LIKE ? OR "
            + MediaStore.Images.Media.DISPLAY_NAME + " LIKE ?)";
        String[] args = {
            String.valueOf(sinceSec), "%Screenshot%", "Screenshot%"
        };
        try (Cursor cursor = getContext().getContentResolver().query(
                MediaStore.Images.Media.EXTERNAL_CONTENT_URI, projection,
                selection, args,
                MediaStore.Images.Media.DATE_ADDED + " DESC")) {
            if (cursor == null || !cursor.moveToFirst()) return;
            long id = cursor.getLong(0);
            String name = cursor.getString(1);
            long dateAdded = cursor.getLong(2);
            String mime = cursor.getString(3);
            if (dateAdded * 1000L < observerStartedAt - 2000L
                    && !fromOfficialApi) {
                return;
            }
            String key = id + ":" + dateAdded;
            if (key.equals(lastEmittedKey)) return;
            Uri uri = Uri.withAppendedPath(
                MediaStore.Images.Media.EXTERNAL_CONTENT_URI,
                String.valueOf(id));
            File copied = copyToPrintsDir(uri, mime, name);
            if (copied == null) return;
            lastEmittedKey = key;
            emitPrint(copied, "print");
        } catch (Exception ignored) {
            // Sem leitura do MediaStore: a caixinha de permissão cobre.
        }
    }

    private File copyToPrintsDir(Uri uri, String mime, String displayName) {
        try {
            String ext = ".png";
            if (mime != null && mime.contains("jpeg")) ext = ".jpg";
            else if (mime != null && mime.contains("webp")) ext = ".webp";
            else if (displayName != null
                    && displayName.toLowerCase(Locale.ROOT).endsWith(".jpg")) {
                ext = ".jpg";
            }
            File dest = new File(printsDir(getContext()),
                "print-" + System.currentTimeMillis() + ext);
            try (InputStream in = getContext().getContentResolver()
                        .openInputStream(uri);
                 OutputStream out = new FileOutputStream(dest)) {
                if (in == null) return null;
                byte[] buffer = new byte[64 * 1024];
                int read;
                long total = 0L;
                while ((read = in.read(buffer)) > 0) {
                    total += read;
                    if (total > 25L * 1024L * 1024L) {
                        dest.delete();
                        return null;
                    }
                    out.write(buffer, 0, read);
                }
            }
            return dest.length() > 0 ? dest : null;
        } catch (Exception e) {
            return null;
        }
    }

    private void emitPrint(File image, String source) {
        JSObject data = new JSObject();
        data.put("imagePath", image.getAbsolutePath());
        data.put("source", source);
        data.put("capturedAt", System.currentTimeMillis());
        pendingPrint = data;
        notifyListeners("printDetected", data);
    }

    private void emitNeedsPermission() {
        JSObject data = new JSObject();
        data.put("needsImagePermission", true);
        data.put("source", "print");
        data.put("capturedAt", lastScreenshotAt);
        pendingPrint = data;
        notifyListeners("printDetected", data);
    }

    /* ---------- imagem compartilhada para o Go Bible ----------- */

    private void handleSharedIntent(Intent intent) {
        try {
            if (intent == null
                    || !Intent.ACTION_SEND.equals(intent.getAction())) {
                return;
            }
            String type = intent.getType();
            if (type == null || !type.startsWith("image/")) return;
            Uri uri = Build.VERSION.SDK_INT >= 33
                ? intent.getParcelableExtra(Intent.EXTRA_STREAM, Uri.class)
                : intent.getParcelableExtra(Intent.EXTRA_STREAM);
            if (uri == null) return;
            // Consome a intenção para não reabrir a caixinha ao girar
            // a tela ou voltar ao aplicativo.
            intent.removeExtra(Intent.EXTRA_STREAM);
            intent.setAction(Intent.ACTION_MAIN);
            new Thread(() -> {
                File copied = copyToPrintsDir(uri, type, null);
                if (copied != null) {
                    mainHandler.post(() -> emitPrint(copied, "compartilhado"));
                }
            }, "gb-print-share").start();
        } catch (Exception ignored) {
        }
    }

    /* ---------- métodos para o JS ------------------------------ */

    @PluginMethod
    public void getPendingPrint(PluginCall call) {
        JSObject out = new JSObject();
        if (pendingPrint != null) {
            out.put("pending", pendingPrint);
            pendingPrint = null;
        }
        call.resolve(out);
    }

    @PluginMethod
    public void requestImagePermission(PluginCall call) {
        if (canReadImages()) {
            JSObject out = new JSObject();
            out.put("granted", true);
            call.resolve(out);
            findLatestScreenshot(PERMISSION_RETRY_WINDOW_MS, true);
            return;
        }
        String permission = Build.VERSION.SDK_INT >= 33
            ? Manifest.permission.READ_MEDIA_IMAGES
            : Manifest.permission.READ_EXTERNAL_STORAGE;
        pendingPermissionCall = call;
        ActivityCompat.requestPermissions(getActivity(),
            new String[]{permission}, REQ_IMAGE_PERMISSION);
    }

    @PluginMethod
    public void requestAudioPermission(PluginCall call) {
        if (ContextCompat.checkSelfPermission(getContext(),
                Manifest.permission.RECORD_AUDIO)
                == PackageManager.PERMISSION_GRANTED) {
            JSObject out = new JSObject();
            out.put("granted", true);
            call.resolve(out);
            return;
        }
        pendingPermissionCall = call;
        ActivityCompat.requestPermissions(getActivity(),
            new String[]{Manifest.permission.RECORD_AUDIO},
            REQ_AUDIO_PERMISSION);
    }

    @Override
    protected void handleRequestPermissionsResult(int requestCode,
            String[] permissions, int[] grantResults) {
        super.handleRequestPermissionsResult(requestCode, permissions,
            grantResults);
        boolean granted = grantResults.length > 0
            && grantResults[0] == PackageManager.PERMISSION_GRANTED;
        if (pendingPermissionCall != null
                && (requestCode == REQ_IMAGE_PERMISSION
                    || requestCode == REQ_AUDIO_PERMISSION)) {
            JSObject out = new JSObject();
            out.put("granted", granted);
            pendingPermissionCall.resolve(out);
            pendingPermissionCall = null;
        }
        if (requestCode == REQ_IMAGE_PERMISSION && granted) {
            mainHandler.postDelayed(
                () -> findLatestScreenshot(PERMISSION_RETRY_WINDOW_MS, true),
                400L);
        }
    }

    /** Grava o áudio da caixinha (base64 do JS) na fila interna. */
    @PluginMethod
    public void saveVoiceNote(PluginCall call) {
        String base64 = call.getString("base64", "");
        String extension = call.getString("extension", "webm");
        if (!extension.matches("webm|ogg|m4a|mp3|wav")) extension = "webm";
        if (base64 == null || base64.isEmpty()
                || base64.length() > 20 * 1024 * 1024) {
            call.reject("Áudio vazio ou grande demais.");
            return;
        }
        try {
            byte[] bytes = Base64.decode(base64, Base64.DEFAULT);
            File dest = new File(printsDir(getContext()),
                "audio-" + System.currentTimeMillis() + "." + extension);
            try (OutputStream out = new FileOutputStream(dest)) {
                out.write(bytes);
            }
            JSObject out = new JSObject();
            out.put("audioPath", dest.getAbsolutePath());
            out.put("bytes", dest.length());
            call.resolve(out);
        } catch (Exception e) {
            call.reject("Não consegui guardar o áudio neste aparelho.");
        }
    }

    /** Apaga arquivos da fila interna (enviado ou cancelado). */
    @PluginMethod
    public void discardFiles(PluginCall call) {
        try {
            String dir = printsDir(getContext()).getCanonicalPath();
            org.json.JSONArray paths = call.getArray("paths");
            int removed = 0;
            if (paths != null) {
                for (int i = 0; i < paths.length(); i++) {
                    File file = new File(paths.optString(i, ""));
                    if (file.getCanonicalPath().startsWith(dir + File.separator)
                            && file.delete()) {
                        removed++;
                    }
                }
            }
            JSObject out = new JSObject();
            out.put("removed", removed);
            call.resolve(out);
        } catch (Exception e) {
            call.reject("Não consegui limpar a fila de prints.");
        }
    }

    /* ---------- transcrição no aparelho (melhor esforço) ------- */

    @PluginMethod
    public void startTranscription(PluginCall call) {
        mainHandler.post(() -> {
            JSObject out = new JSObject();
            try {
                if (!SpeechRecognizer.isRecognitionAvailable(getContext())) {
                    out.put("started", false);
                    call.resolve(out);
                    return;
                }
                destroyRecognizer();
                transcriptFinal = "";
                transcriptPartial = "";
                recognizer = SpeechRecognizer.createSpeechRecognizer(getContext());
                recognizer.setRecognitionListener(new RecognitionListener() {
                    @Override public void onReadyForSpeech(android.os.Bundle p) {}
                    @Override public void onBeginningOfSpeech() {}
                    @Override public void onRmsChanged(float rms) {}
                    @Override public void onBufferReceived(byte[] b) {}
                    @Override public void onEndOfSpeech() {}
                    @Override public void onError(int error) {
                        // O reconhecedor para na primeira pausa/erro;
                        // sem reiniciar, a transcrição cortava a fala
                        // (print do Fabio 27/12). Guarda o parcial e
                        // continua ouvindo enquanto ele grava.
                        if (!transcriptPartial.isEmpty()) {
                            transcriptFinal = (transcriptFinal + " "
                                + transcriptPartial).trim();
                            transcriptPartial = "";
                        }
                        restartTranscription();
                    }
                    @Override public void onEvent(int type, android.os.Bundle p) {}

                    @Override
                    public void onResults(android.os.Bundle results) {
                        ArrayList<String> texts = results.getStringArrayList(
                            SpeechRecognizer.RESULTS_RECOGNITION);
                        if (texts != null && !texts.isEmpty()) {
                            String text = texts.get(0).trim();
                            if (!text.isEmpty()) {
                                transcriptFinal = (transcriptFinal + " " + text)
                                    .trim();
                            }
                        }
                        transcriptPartial = "";
                        restartTranscription();
                    }

                    @Override
                    public void onPartialResults(android.os.Bundle partial) {
                        ArrayList<String> texts = partial.getStringArrayList(
                            SpeechRecognizer.RESULTS_RECOGNITION);
                        if (texts != null && !texts.isEmpty()) {
                            transcriptPartial = texts.get(0).trim();
                        }
                    }
                });
                Intent intent = new Intent(
                    RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
                intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL,
                    RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
                intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE, "pt-BR");
                intent.putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true);
                intent.putExtra(
                    RecognizerIntent.EXTRA_PREFER_OFFLINE, true);
                transcriptionIntent = intent;
                transcribing = true;
                recognizer.startListening(intent);
                out.put("started", true);
            } catch (Exception e) {
                out.put("started", false);
            }
            call.resolve(out);
        });
    }

    @PluginMethod
    public void stopTranscription(PluginCall call) {
        mainHandler.post(() -> {
            transcribing = false;
            String text = (transcriptFinal + " " + transcriptPartial).trim();
            destroyRecognizer();
            JSObject out = new JSObject();
            out.put("transcript", text);
            call.resolve(out);
        });
    }

    private void restartTranscription() {
        if (!transcribing || recognizer == null
                || transcriptionIntent == null) return;
        mainHandler.postDelayed(() -> {
            if (!transcribing || recognizer == null) return;
            try {
                recognizer.startListening(transcriptionIntent);
            } catch (Exception ignored) {
                // Disputa de microfone: o áudio fica guardado e a
                // transcrição parcial já acumulada é entregue.
            }
        }, 350);
    }

    private void destroyRecognizer() {
        transcribing = false;
        try {
            if (recognizer != null) {
                recognizer.stopListening();
                recognizer.destroy();
            }
        } catch (Exception ignored) {
        }
        recognizer = null;
    }
}

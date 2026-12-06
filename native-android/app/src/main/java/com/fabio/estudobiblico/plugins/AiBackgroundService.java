package com.fabio.estudobiblico.plugins;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.IBinder;
import android.os.PowerManager;

import androidx.core.app.NotificationCompat;

import com.fabio.estudobiblico.MainActivity;
import com.getcapacitor.JSObject;

import java.util.ArrayList;
import java.util.List;

/**
 * Serviço em primeiro plano (Foreground Service) para manter tarefas longas
 * da IA e a Auditoria Off-line de PDFs rodando mesmo fora do app ou com a tela desligada.
 * - Mantém PARTIAL_WAKE_LOCK com renovação automática enquanto ativo (libera ao pausar ou parar).
 * - Executa a Auditoria Off-line de PDFs em thread Java nativa (NativePdfAuditWorker),
 *   sem depender do JavaScript do WebView.
 * - Exibe notificação persistente com progresso e botões Pausar / Retomar / Parar.
 */
public class AiBackgroundService extends Service {

    public static final String CHANNEL_ID = "estudo_biblico_ai_bg_channel";
    public static final int NOTIFICATION_ID = 4107;
    public static final int NOTIFICATION_DONE_ID = 4108;

    public static final String ACTION_START_OR_UPDATE = "com.fabio.estudobiblico.AI_BG_START_UPDATE";
    public static final String ACTION_STOP_SERVICE = "com.fabio.estudobiblico.AI_BG_STOP_SERVICE";
    public static final String ACTION_NOTIF_PAUSE = "com.fabio.estudobiblico.AI_BG_NOTIF_PAUSE";
    public static final String ACTION_NOTIF_RESUME = "com.fabio.estudobiblico.AI_BG_NOTIF_RESUME";
    public static final String ACTION_NOTIF_STOP = "com.fabio.estudobiblico.AI_BG_NOTIF_STOP";
    public static final String ACTION_START_NATIVE_AUDIT = "com.fabio.estudobiblico.AI_BG_START_NATIVE_AUDIT";

    public static final String EXTRA_TITLE = "title";
    public static final String EXTRA_DETAIL = "detail";
    public static final String EXTRA_DONE = "done";
    public static final String EXTRA_TOTAL = "total";
    public static final String EXTRA_STATUS = "status";
    public static final String EXTRA_INSTANCE = "instance";

    private static final long WAKELOCK_SLICE_MS = 60L * 60L * 1000L;      // 60 min por janela
    private static final long WAKELOCK_RENEW_AFTER_MS = 25L * 60L * 1000L; // renova a cada 25 min
    private static final long NOTIF_THROTTLE_MS = 850L;
    private static final long JS_EVENT_THROTTLE_MS = 320L;

    // Estado estático compartilhado no mesmo processo com MainActivity e AiBackgroundPlugin
    private static final Object STATIC_LOCK = new Object();
    private static volatile AiBackgroundService sInstance = null;
    private static volatile boolean sTaskActive = false;
    private static String sStagedAuditTitle = "";
    private static List<NativePdfAuditWorker.AuditItem> sStagedAuditQueue = null;
    private static String sLastNativeAuditSnapshotJson = "";

    private final Object stateLock = new Object();
    private final Object wakeLockMutex = new Object();

    private PowerManager.WakeLock wakeLock;
    private long lastWakeLockAcquireAt = 0L;
    private boolean isForegroundStarted = false;
    private long lastNotifPostedAt = 0L;
    private long lastJsDispatchAt = 0L;

    private NativePdfAuditWorker nativeAuditWorker = null;

    private String lastTitle = "Assistente IA em segundo plano";
    private String lastDetail = "Processando tarefa...";
    private int lastDone = 0;
    private int lastTotal = 0;
    private String lastStatus = "running";
    private String lastInstance = "free";

    // =========================================================================
    // CONTROLE ESTÁTICO (USADO POR MainActivity E AiBackgroundPlugin)
    // =========================================================================

    public static boolean isTaskActive() {
        if (sTaskActive) return true;
        AiBackgroundService inst = sInstance;
        return inst != null && inst.isNativeAuditRunningLocal();
    }

    public static boolean isNativeAuditRunning() {
        AiBackgroundService inst = sInstance;
        return inst != null && inst.isNativeAuditRunningLocal();
    }

    public static void stageNativeAuditQueue(String title, List<NativePdfAuditWorker.AuditItem> items) {
        synchronized (STATIC_LOCK) {
            sStagedAuditTitle = (title != null && !title.trim().isEmpty())
                ? title.trim()
                : "Auditoria Off-line (OCR & Orientação)";
            sStagedAuditQueue = items != null ? new ArrayList<>(items) : new ArrayList<>();
        }
    }

    public static boolean pauseNativeAudit() {
        AiBackgroundService inst = sInstance;
        if (inst == null) return false;
        return inst.handlePauseNativeAudit();
    }

    public static boolean resumeNativeAudit() {
        AiBackgroundService inst = sInstance;
        if (inst == null) return false;
        return inst.handleResumeNativeAudit();
    }

    public static boolean stopNativeAudit() {
        AiBackgroundService inst = sInstance;
        if (inst == null) return false;
        return inst.handleStopNativeAudit();
    }

    public static JSObject getNativeAuditSnapshot() {
        AiBackgroundService inst = sInstance;
        if (inst != null && inst.nativeAuditWorker != null) {
            JSObject live = inst.nativeAuditWorker.getSnapshot();
            if (live != null) {
                synchronized (STATIC_LOCK) {
                    sLastNativeAuditSnapshotJson = live.toString();
                }
                return live;
            }
        }
        synchronized (STATIC_LOCK) {
            if (sLastNativeAuditSnapshotJson != null && !sLastNativeAuditSnapshotJson.isEmpty()) {
                try {
                    return new JSObject(sLastNativeAuditSnapshotJson);
                } catch (Exception ignored) {
                }
            }
        }
        JSObject idle = new JSObject();
        idle.put("running", false);
        idle.put("paused", false);
        idle.put("mode", "");
        idle.put("done", 0);
        idle.put("target", 0);
        idle.put("total", 0);
        idle.put("ok", 0);
        idle.put("foundLayoutFix", 0);
        idle.put("needsAiCount", 0);
        idle.put("errors", 0);
        idle.put("currentTitle", "");
        idle.put("statusMsg", "");
        idle.put("finishReason", "");
        idle.put("finishedAt", 0L);
        idle.put("lastAuditUpdateSeq", 0);
        return idle;
    }

    // =========================================================================
    // CICLO DE VIDA DO SERVIÇO
    // =========================================================================

    @Override
    public void onCreate() {
        super.onCreate();
        sInstance = this;
        nativeAuditWorker = new NativePdfAuditWorker(getApplicationContext());
        ensureNotificationChannel();
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent == null) {
            return START_NOT_STICKY;
        }

        String action = intent.getAction();

        if (ACTION_STOP_SERVICE.equals(action)) {
            if (isNativeAuditRunningLocal()) {
                nativeAuditWorker.stop();
            }
            shutdownSelf();
            return START_NOT_STICKY;
        }

        if (ACTION_START_NATIVE_AUDIT.equals(action)) {
            startStagedNativeAudit();
            return START_NOT_STICKY;
        }

        if (ACTION_NOTIF_PAUSE.equals(action)) {
            if (isNativeAuditRunningLocal()) {
                handlePauseNativeAudit();
            } else {
                synchronized (stateLock) {
                    lastStatus = "paused";
                }
                releaseWakeLock();
                postNotification(true);
                AiBackgroundPlugin.dispatchControlAction("pause");
            }
            return START_NOT_STICKY;
        }

        if (ACTION_NOTIF_RESUME.equals(action)) {
            if (isNativeAuditRunningLocal()) {
                handleResumeNativeAudit();
            } else {
                synchronized (stateLock) {
                    lastStatus = "running";
                }
                acquireOrRenewWakeLock(true);
                postNotification(true);
                AiBackgroundPlugin.dispatchControlAction("resume");
            }
            return START_NOT_STICKY;
        }

        if (ACTION_NOTIF_STOP.equals(action)) {
            if (isNativeAuditRunningLocal()) {
                handleStopNativeAudit();
            } else {
                AiBackgroundPlugin.dispatchControlAction("stop");
                shutdownSelf();
            }
            return START_NOT_STICKY;
        }

        // ACTION_START_OR_UPDATE (tarefas coordenadas pelo JS: Organizador IA, OCR em lote, etc.)
        synchronized (stateLock) {
            String t = intent.getStringExtra(EXTRA_TITLE);
            String d = intent.getStringExtra(EXTRA_DETAIL);
            String st = intent.getStringExtra(EXTRA_STATUS);
            String inst = intent.getStringExtra(EXTRA_INSTANCE);

            if (t != null && !t.trim().isEmpty()) lastTitle = t.trim();
            if (d != null) lastDetail = d.trim();
            lastDone = Math.max(0, intent.getIntExtra(EXTRA_DONE, lastDone));
            lastTotal = Math.max(0, intent.getIntExtra(EXTRA_TOTAL, lastTotal));
            if (st != null && !st.trim().isEmpty()) lastStatus = st.trim();
            if (inst != null && !inst.trim().isEmpty()) lastInstance = inst.trim();
        }

        boolean isPaused;
        synchronized (stateLock) {
            isPaused = "paused".equals(lastStatus);
        }

        if (isPaused) {
            releaseWakeLock();
        } else {
            acquireOrRenewWakeLock(false);
        }

        sTaskActive = true;
        postNotification(true);
        return START_NOT_STICKY;
    }

    @Override
    public void onDestroy() {
        if (nativeAuditWorker != null && nativeAuditWorker.isRunning()) {
            nativeAuditWorker.stop();
        }
        releaseWakeLock();
        synchronized (stateLock) {
            isForegroundStarted = false;
        }
        sTaskActive = false;
        if (sInstance == this) {
            sInstance = null;
        }
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    // =========================================================================
    // EXECUÇÃO NATIVA DA AUDITORIA OFF-LINE DE PDFs
    // =========================================================================

    private boolean isNativeAuditRunningLocal() {
        return nativeAuditWorker != null && nativeAuditWorker.isRunning();
    }

    private void startStagedNativeAudit() {
        String title;
        List<NativePdfAuditWorker.AuditItem> queue;
        synchronized (STATIC_LOCK) {
            title = sStagedAuditTitle;
            queue = sStagedAuditQueue;
            sStagedAuditQueue = null;
        }

        // Android 12+ exige startForeground() imediato após startForegroundService()
        synchronized (stateLock) {
            lastTitle = (title != null && !title.isEmpty()) ? title : "Auditoria Off-line (OCR & Orientação)";
            lastDetail = "Preparando fila nativa off-line (0 tokens IA)...";
            lastDone = 0;
            lastTotal = queue != null ? queue.size() : 0;
            lastStatus = "running";
            lastInstance = "free";
        }

        cancelDoneNotification();
        sTaskActive = true;
        acquireOrRenewWakeLock(true);
        postNotification(true);

        if (queue == null || queue.isEmpty()) {
            shutdownSelf();
            return;
        }

        if (nativeAuditWorker == null) {
            nativeAuditWorker = new NativePdfAuditWorker(getApplicationContext());
        }

        boolean started = nativeAuditWorker.start(lastTitle, queue, new NativePdfAuditWorker.ProgressCallback() {
            @Override
            public void onProgress(JSObject snapshot, boolean forceNotification) {
                if (snapshot == null) return;
                synchronized (STATIC_LOCK) {
                    sLastNativeAuditSnapshotJson = snapshot.toString();
                }

                boolean isPausedNow = snapshot.optBoolean("paused", false);
                String curItem = snapshot.optString("currentTitle", "");
                String msg = snapshot.optString("statusMsg", "");
                String detailLine = !curItem.isEmpty()
                    ? (curItem + (msg.isEmpty() ? "" : " • " + msg))
                    : msg;

                synchronized (stateLock) {
                    lastTitle = snapshot.optString("title", lastTitle);
                    lastDetail = detailLine;
                    lastDone = Math.max(0, snapshot.optInt("done", lastDone));
                    lastTotal = Math.max(0, snapshot.optInt("total", lastTotal));
                    lastStatus = isPausedNow ? "paused" : "running";
                    lastInstance = "free";
                }

                if (isPausedNow) {
                    releaseWakeLock();
                } else {
                    acquireOrRenewWakeLock(false);
                }

                postNotification(forceNotification);
                dispatchSnapshotToJs(snapshot, forceNotification);
            }

            @Override
            public void onFinished(JSObject snapshot, boolean stoppedByUser, String finalMessage) {
                if (snapshot != null) {
                    synchronized (STATIC_LOCK) {
                        sLastNativeAuditSnapshotJson = snapshot.toString();
                    }
                    AiBackgroundPlugin.dispatchNativeAuditUpdate(snapshot);
                }

                String doneTitle = snapshot != null
                    ? snapshot.optString("title", "Auditoria Off-line (PDFs)")
                    : "Auditoria Off-line (PDFs)";
                shutdownSelf();

                if (!stoppedByUser && finalMessage != null && !finalMessage.trim().isEmpty()) {
                    postCompletionNotification(doneTitle, finalMessage.trim());
                }
            }
        });

        if (!started) {
            shutdownSelf();
        }
    }

    private boolean handlePauseNativeAudit() {
        if (!isNativeAuditRunningLocal()) return false;
        releaseWakeLock();
        return nativeAuditWorker.pause();
    }

    private boolean handleResumeNativeAudit() {
        if (!isNativeAuditRunningLocal()) return false;
        acquireOrRenewWakeLock(true);
        return nativeAuditWorker.resume();
    }

    private boolean handleStopNativeAudit() {
        if (!isNativeAuditRunningLocal()) return false;
        return nativeAuditWorker.stop();
    }

    private void dispatchSnapshotToJs(JSObject snapshot, boolean force) {
        long now = System.currentTimeMillis();
        if (!force && (now - lastJsDispatchAt) < JS_EVENT_THROTTLE_MS) {
            return;
        }
        lastJsDispatchAt = now;
        AiBackgroundPlugin.dispatchNativeAuditUpdate(snapshot);
    }

    // =========================================================================
    // NOTIFICAÇÕES E WAKELOCK
    // =========================================================================

    private void shutdownSelf() {
        releaseWakeLock();
        sTaskActive = false;
        synchronized (stateLock) {
            if (isForegroundStarted) {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                    stopForeground(STOP_FOREGROUND_REMOVE);
                } else {
                    stopForeground(true);
                }
                isForegroundStarted = false;
            }
        }
        try {
            NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null) {
                nm.cancel(NOTIFICATION_ID);
            }
        } catch (Exception ignored) {
        }
        stopSelf();
    }

    private void ensureNotificationChannel() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return;
        NotificationChannel ch = new NotificationChannel(
            CHANNEL_ID,
            "Tarefas da IA e Auditoria em Segundo Plano",
            NotificationManager.IMPORTANCE_LOW
        );
        ch.setDescription("Progresso e controles (Pausar, Retomar, Parar) das tarefas de IA e auditoria off-line de PDFs.");
        ch.setShowBadge(false);
        nm.createNotificationChannel(ch);
    }

    private void postNotification(boolean force) {
        long now = System.currentTimeMillis();
        synchronized (stateLock) {
            if (isForegroundStarted && !force && (now - lastNotifPostedAt) < NOTIF_THROTTLE_MS) {
                return;
            }
            lastNotifPostedAt = now;
            Notification notif = buildNotificationLocked();
            if (!isForegroundStarted) {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    startForeground(NOTIFICATION_ID, notif, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC);
                } else {
                    startForeground(NOTIFICATION_ID, notif);
                }
                isForegroundStarted = true;
            } else {
                try {
                    NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
                    if (nm != null) {
                        nm.notify(NOTIFICATION_ID, notif);
                    }
                } catch (Exception ignored) {
                }
            }
        }
    }

    private void cancelDoneNotification() {
        try {
            NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null) {
                nm.cancel(NOTIFICATION_DONE_ID);
            }
        } catch (Exception ignored) {
        }
    }

    private void postCompletionNotification(String title, String message) {
        try {
            NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm == null) return;

            int piFlags = PendingIntent.FLAG_UPDATE_CURRENT
                | (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M ? PendingIntent.FLAG_IMMUTABLE : 0);

            Intent openAppIntent = new Intent(this, MainActivity.class);
            openAppIntent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
            PendingIntent contentPi = PendingIntent.getActivity(this, 108, openAppIntent, piFlags);

            int smallIcon = getApplicationInfo().icon != 0
                ? getApplicationInfo().icon
                : android.R.drawable.stat_sys_download_done;

            Notification doneNotif = new NotificationCompat.Builder(this, CHANNEL_ID)
                .setSmallIcon(smallIcon)
                .setContentTitle(title)
                .setContentText(message)
                .setStyle(new NotificationCompat.BigTextStyle().bigText(message))
                .setContentIntent(contentPi)
                .setAutoCancel(true)
                .setOngoing(false)
                .setPriority(NotificationCompat.PRIORITY_LOW)
                .build();

            nm.notify(NOTIFICATION_DONE_ID, doneNotif);
        } catch (Exception ignored) {
        }
    }

    private Notification buildNotificationLocked() {
        int piFlags = PendingIntent.FLAG_UPDATE_CURRENT
            | (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M ? PendingIntent.FLAG_IMMUTABLE : 0);

        Intent openAppIntent = new Intent(this, MainActivity.class);
        openAppIntent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent contentPi = PendingIntent.getActivity(this, 100, openAppIntent, piFlags);

        boolean isPaused = "paused".equals(lastStatus);
        boolean isCooldown = "cooldown".equals(lastStatus);
        boolean isNativeAudit = isNativeAuditRunningLocal();
        String instTag = isNativeAudit ? "Off-line" : ("pro".equalsIgnoreCase(lastInstance) ? "Pro" : "Free");
        String stateTag = isPaused ? "PAUSADO" : (isCooldown ? "Aguardando cota" : "Em andamento");
        String titleLine = "[" + instTag + "] " + lastTitle;

        String bodyLine = lastDetail;
        if (lastTotal > 0) {
            int pct = Math.min(100, Math.round((lastDone * 100f) / Math.max(1, lastTotal)));
            bodyLine = stateTag + " • " + lastDone + "/" + lastTotal + " (" + pct + "%)" +
                (lastDetail.isEmpty() ? "" : " — " + lastDetail);
        } else if (!stateTag.isEmpty()) {
            bodyLine = stateTag + (lastDetail.isEmpty() ? "" : " — " + lastDetail);
        }

        int smallIcon = getApplicationInfo().icon != 0
            ? getApplicationInfo().icon
            : android.R.drawable.ic_popup_sync;

        NotificationCompat.Builder builder = new NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(smallIcon)
            .setContentTitle(titleLine)
            .setContentText(bodyLine)
            .setStyle(new NotificationCompat.BigTextStyle().bigText(bodyLine))
            .setContentIntent(contentPi)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .setCategory(NotificationCompat.CATEGORY_PROGRESS);

        if (lastTotal > 0) {
            builder.setProgress(lastTotal, Math.min(lastDone, lastTotal), false);
        } else {
            builder.setProgress(0, 0, !isPaused);
        }

        // Botão 1: Pausar ou Retomar
        if (isPaused) {
            Intent resumeInt = new Intent(this, AiBackgroundService.class);
            resumeInt.setAction(ACTION_NOTIF_RESUME);
            PendingIntent resumePi = PendingIntent.getService(this, 101, resumeInt, piFlags);
            builder.addAction(android.R.drawable.ic_media_play, "Retomar", resumePi);
        } else {
            Intent pauseInt = new Intent(this, AiBackgroundService.class);
            pauseInt.setAction(ACTION_NOTIF_PAUSE);
            PendingIntent pausePi = PendingIntent.getService(this, 102, pauseInt, piFlags);
            builder.addAction(android.R.drawable.ic_media_pause, "Pausar", pausePi);
        }

        // Botão 2: Parar
        Intent stopInt = new Intent(this, AiBackgroundService.class);
        stopInt.setAction(ACTION_NOTIF_STOP);
        PendingIntent stopPi = PendingIntent.getService(this, 103, stopInt, piFlags);
        builder.addAction(android.R.drawable.ic_menu_close_clear_cancel, "Parar", stopPi);

        return builder.build();
    }

    private void acquireOrRenewWakeLock(boolean force) {
        synchronized (wakeLockMutex) {
            try {
                if (wakeLock == null) {
                    PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
                    if (pm != null) {
                        wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "EstudoBiblico:AiBackgroundWakeLock");
                        wakeLock.setReferenceCounted(false);
                    }
                }
                long now = System.currentTimeMillis();
                if (wakeLock != null && (force || !wakeLock.isHeld() || (now - lastWakeLockAcquireAt) >= WAKELOCK_RENEW_AFTER_MS)) {
                    wakeLock.acquire(WAKELOCK_SLICE_MS);
                    lastWakeLockAcquireAt = now;
                }
            } catch (Exception ignored) {
            }
        }
    }

    private void releaseWakeLock() {
        synchronized (wakeLockMutex) {
            try {
                if (wakeLock != null && wakeLock.isHeld()) {
                    wakeLock.release();
                }
                lastWakeLockAcquireAt = 0L;
            } catch (Exception ignored) {
            }
        }
    }
}

// FIM AiBackgroundService.java

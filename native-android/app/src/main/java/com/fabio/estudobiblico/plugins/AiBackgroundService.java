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

/**
 * Serviço em primeiro plano (Foreground Service) para manter tarefas longas
 * da IA e do OCR off-line funcionando mesmo com a tela desligada ou em outro app.
 * - Mantém PARTIAL_WAKE_LOCK somente enquanto ativo (libera ao pausar ou parar).
 * - Exibe notificação persistente com progresso e botões Pausar / Retomar / Parar.
 */
public class AiBackgroundService extends Service {

    public static final String CHANNEL_ID = "estudo_biblico_ai_bg_channel";
    public static final int NOTIFICATION_ID = 4107;

    public static final String ACTION_START_OR_UPDATE = "com.fabio.estudobiblico.AI_BG_START_UPDATE";
    public static final String ACTION_STOP_SERVICE = "com.fabio.estudobiblico.AI_BG_STOP_SERVICE";
    public static final String ACTION_NOTIF_PAUSE = "com.fabio.estudobiblico.AI_BG_NOTIF_PAUSE";
    public static final String ACTION_NOTIF_RESUME = "com.fabio.estudobiblico.AI_BG_NOTIF_RESUME";
    public static final String ACTION_NOTIF_STOP = "com.fabio.estudobiblico.AI_BG_NOTIF_STOP";

    public static final String EXTRA_TITLE = "title";
    public static final String EXTRA_DETAIL = "detail";
    public static final String EXTRA_DONE = "done";
    public static final String EXTRA_TOTAL = "total";
    public static final String EXTRA_STATUS = "status";
    public static final String EXTRA_INSTANCE = "instance";

    private static final long MAX_WAKELOCK_MS = 3L * 60L * 60L * 1000L; // 3 horas de teto de segurança

    private PowerManager.WakeLock wakeLock;
    private boolean isForegroundStarted = false;

    private String lastTitle = "Assistente IA em segundo plano";
    private String lastDetail = "Processando tarefa...";
    private int lastDone = 0;
    private int lastTotal = 0;
    private String lastStatus = "running";
    private String lastInstance = "free";

    @Override
    public void onCreate() {
        super.onCreate();
        ensureNotificationChannel();
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent == null) {
            return START_NOT_STICKY;
        }

        String action = intent.getAction();
        if (ACTION_STOP_SERVICE.equals(action)) {
            shutdownSelf();
            return START_NOT_STICKY;
        }

        if (ACTION_NOTIF_PAUSE.equals(action)) {
            lastStatus = "paused";
            releaseWakeLock();
            postNotification();
            AiBackgroundPlugin.dispatchControlAction("pause");
            return START_NOT_STICKY;
        }

        if (ACTION_NOTIF_RESUME.equals(action)) {
            lastStatus = "running";
            acquireWakeLock();
            postNotification();
            AiBackgroundPlugin.dispatchControlAction("resume");
            return START_NOT_STICKY;
        }

        if (ACTION_NOTIF_STOP.equals(action)) {
            AiBackgroundPlugin.dispatchControlAction("stop");
            shutdownSelf();
            return START_NOT_STICKY;
        }

        // ACTION_START_OR_UPDATE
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

        if ("paused".equals(lastStatus)) {
            releaseWakeLock();
        } else {
            acquireWakeLock();
        }

        postNotification();
        return START_NOT_STICKY;
    }

    @Override
    public void onDestroy() {
        releaseWakeLock();
        isForegroundStarted = false;
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    private void shutdownSelf() {
        releaseWakeLock();
        if (isForegroundStarted) {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                stopForeground(STOP_FOREGROUND_REMOVE);
            } else {
                stopForeground(true);
            }
            isForegroundStarted = false;
        }
        NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm != null) {
            nm.cancel(NOTIFICATION_ID);
        }
        stopSelf();
    }

    private void ensureNotificationChannel() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return;
        NotificationChannel ch = new NotificationChannel(
            CHANNEL_ID,
            "Tarefas da IA em Segundo Plano",
            NotificationManager.IMPORTANCE_LOW
        );
        ch.setDescription("Progresso e controles (Pausar, Retomar, Parar) das tarefas de IA e OCR off-line.");
        ch.setShowBadge(false);
        nm.createNotificationChannel(ch);
    }

    private void postNotification() {
        Notification notif = buildNotification();
        if (!isForegroundStarted) {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                startForeground(NOTIFICATION_ID, notif, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC);
            } else {
                startForeground(NOTIFICATION_ID, notif);
            }
            isForegroundStarted = true;
        } else {
            NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null) {
                nm.notify(NOTIFICATION_ID, notif);
            }
        }
    }

    private Notification buildNotification() {
        int piFlags = PendingIntent.FLAG_UPDATE_CURRENT
            | (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M ? PendingIntent.FLAG_IMMUTABLE : 0);

        Intent openAppIntent = new Intent(this, MainActivity.class);
        openAppIntent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent contentPi = PendingIntent.getActivity(this, 100, openAppIntent, piFlags);

        boolean isPaused = "paused".equals(lastStatus);
        boolean isCooldown = "cooldown".equals(lastStatus);
        String instTag = "pro".equalsIgnoreCase(lastInstance) ? "Pro" : "Free";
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

    private void acquireWakeLock() {
        try {
            if (wakeLock == null) {
                PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
                if (pm != null) {
                    wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "EstudoBiblico:AiBackgroundWakeLock");
                    wakeLock.setReferenceCounted(false);
                }
            }
            if (wakeLock != null && !wakeLock.isHeld()) {
                wakeLock.acquire(MAX_WAKELOCK_MS);
            }
        } catch (Exception ignored) {
        }
    }

    private void releaseWakeLock() {
        try {
            if (wakeLock != null && wakeLock.isHeld()) {
                wakeLock.release();
            }
        } catch (Exception ignored) {
        }
    }
}

// FIM AiBackgroundService.java

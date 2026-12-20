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
import android.util.Log;

import androidx.core.app.NotificationCompat;

import com.fabio.estudobiblico.MainActivity;

/**
 * Serviço em primeiro plano só da verificação de abertura do Go Bible
 * (pedido do Fabio, 18/12/2026): a imagem de abertura fica na tela até a
 * verificação concluir e, se ele sair para outro aplicativo no meio, a
 * verificação continua rodando em segundo plano.
 *
 * - Serviço dedicado, separado do AiBackgroundService: parar a verificação
 *   nunca derruba tarefa de IA/auditoria, e vice-versa.
 * - PARTIAL_WAKE_LOCK só durante a verificação, com teto de tempo, liberado
 *   ao concluir/falhar/parar.
 * - Notificação discreta em pt-BR com progresso, removida ao concluir.
 *   Sem permissão de notificação (Android 13+), o serviço roda igual e a
 *   notificação simplesmente não aparece — nada de pedir permissão só para
 *   uma verificação de abertura.
 * - Quem mantém o JavaScript andando fora de foco é a MainActivity:
 *   batimento nativo de 1s enquanto isActive() e a atividade fora de
 *   foco (onResume + resumeTimers + window.__gbBackgroundTick), porque
 *   retomar os timers uma única vez não impedia o Chromium de
 *   estrangular/congelar os timers da página oculta (defeito relatado
 *   em 20/12/2026, verificação parada em 111/150). Limite honesto:
 *   pintura da tela oculta só volta ao reabrir; organização, pré-cargas,
 *   consultas e a montagem das telas de teste (DOM) continuam em
 *   segundo plano, com prazos vencendo por relógio de verdade.
 */
public class PreflightBackgroundService extends Service {

    public static final String CHANNEL_ID = "go_bible_preflight_channel";
    public static final int NOTIFICATION_ID = 4111;

    public static final String ACTION_START_OR_UPDATE =
        "com.fabio.estudobiblico.PREFLIGHT_START_UPDATE";
    public static final String ACTION_STOP =
        "com.fabio.estudobiblico.PREFLIGHT_STOP";

    public static final String EXTRA_DETAIL = "detail";
    public static final String EXTRA_DONE = "done";
    public static final String EXTRA_TOTAL = "total";

    // Teto do WakeLock: a verificação leva bem menos que isso; o teto só
    // existe para nunca segurar o aparelho acordado se algo travar.
    private static final long WAKELOCK_TIMEOUT_MS = 15L * 60L * 1000L;
    private static final long NOTIF_THROTTLE_MS = 700L;

    // Estado compartilhado entre a thread principal (ciclo de vida) e
    // a thread do plugin (updateProgress/stopActive): tudo sob este
    // lock, inclusive wakeLock e foregroundStarted.
    private static final Object STATE_LOCK = new Object();
    private static boolean sActive = false;
    private static PreflightBackgroundService sInstance = null;

    private PowerManager.WakeLock wakeLock;
    private boolean foregroundStarted = false;
    private long lastNotifPostedAt = 0L;
    private String lastDetail = "Verificando e pré-carregando";
    private int lastDone = 0;
    private int lastTotal = 0;

    public static boolean isActive() {
        synchronized (STATE_LOCK) {
            return sActive;
        }
    }

    /**
     * Atualização direta na instância: chamar startService com o
     * aplicativo em segundo plano pode ser recusado pelo Android, e o
     * progresso da notificação ficaria parado justamente fora de foco.
     */
    public static boolean updateProgress(String detail, int done, int total) {
        synchronized (STATE_LOCK) {
            PreflightBackgroundService inst = sInstance;
            if (inst == null || !sActive) return false;
            if (detail != null && !detail.trim().isEmpty()) {
                inst.lastDetail = detail.trim();
            }
            inst.lastDone = Math.max(0, done);
            inst.lastTotal = Math.max(0, total);
            inst.postNotificationLocked(false);
            return true;
        }
    }

    public static boolean stopActive() {
        PreflightBackgroundService inst;
        synchronized (STATE_LOCK) {
            inst = sInstance;
        }
        if (inst == null) return false;
        inst.shutdownSelf();
        return true;
    }

    @Override
    public void onCreate() {
        super.onCreate();
        synchronized (STATE_LOCK) {
            sInstance = this;
        }
        ensureNotificationChannel();
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        String action = intent != null ? intent.getAction() : null;
        if (ACTION_STOP.equals(action)) {
            shutdownSelf();
            return START_NOT_STICKY;
        }

        synchronized (STATE_LOCK) {
            if (intent != null) {
                String detail = intent.getStringExtra(EXTRA_DETAIL);
                if (detail != null && !detail.trim().isEmpty()) {
                    lastDetail = detail.trim();
                }
                lastDone = Math.max(0, intent.getIntExtra(EXTRA_DONE, lastDone));
                lastTotal = Math.max(0, intent.getIntExtra(EXTRA_TOTAL, lastTotal));
            }
            sActive = true;
            acquireWakeLockLocked();
            postNotificationLocked(!foregroundStarted);
        }
        return START_NOT_STICKY;
    }

    @Override
    public void onDestroy() {
        synchronized (STATE_LOCK) {
            if (sInstance == this) sInstance = null;
            sActive = false;
            foregroundStarted = false;
            releaseWakeLockLocked();
        }
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    private void shutdownSelf() {
        synchronized (STATE_LOCK) {
            sActive = false;
            releaseWakeLockLocked();
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                    stopForeground(STOP_FOREGROUND_REMOVE);
                } else {
                    stopForeground(true);
                }
            } catch (Exception ignored) {
            }
            foregroundStarted = false;
        }
        stopSelf();
    }

    private void ensureNotificationChannel() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        try {
            NotificationManager nm =
                (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm == null || nm.getNotificationChannel(CHANNEL_ID) != null) return;
            NotificationChannel channel = new NotificationChannel(
                CHANNEL_ID,
                "Verificação de abertura",
                NotificationManager.IMPORTANCE_LOW);
            channel.setDescription(
                "Progresso da verificação de abertura do Go Bible enquanto ela roda em segundo plano.");
            channel.setShowBadge(false);
            nm.createNotificationChannel(channel);
        } catch (Exception ignored) {
        }
    }

    private Notification buildNotification() {
        Intent openIntent = new Intent(this, MainActivity.class);
        openIntent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        int pendingFlags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            pendingFlags |= PendingIntent.FLAG_IMMUTABLE;
        }
        PendingIntent contentIntent =
            PendingIntent.getActivity(this, 4111, openIntent, pendingFlags);

        String text = lastTotal > 0
            ? lastDetail + " · " + lastDone + "/" + lastTotal
            : lastDetail;

        NotificationCompat.Builder builder = new NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(android.R.drawable.stat_sys_download_done)
            .setContentTitle("Go Bible — verificação de abertura")
            .setContentText(text)
            .setContentIntent(contentIntent)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setSilent(true)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .setCategory(NotificationCompat.CATEGORY_PROGRESS);
        if (lastTotal > 0) {
            builder.setProgress(lastTotal, Math.min(lastDone, lastTotal), false);
        }
        return builder.build();
    }

    // Chamado sempre com STATE_LOCK segurado.
    private void postNotificationLocked(boolean force) {
        long now = System.currentTimeMillis();
        if (!force && foregroundStarted && (now - lastNotifPostedAt) < NOTIF_THROTTLE_MS) {
            return;
        }
        lastNotifPostedAt = now;
        Notification notification = buildNotification();
        if (foregroundStarted) {
            try {
                NotificationManager nm =
                    (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
                if (nm != null) nm.notify(NOTIFICATION_ID, notification);
            } catch (Exception ignored) {
                // Sem permissão de notificação: só a notificação some.
            }
            return;
        }
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                startForeground(
                    NOTIFICATION_ID,
                    notification,
                    ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC);
            } else {
                startForeground(NOTIFICATION_ID, notification);
            }
            foregroundStarted = true;
        } catch (Exception firstFailure) {
            // Não silenciar: sem startForeground a tempo, o Android
            // mata o processo (RemoteServiceException). Tenta a forma
            // simples; se também falhar, encerra o serviço de forma
            // limpa em vez de deixar o sistema derrubar o aplicativo.
            // A verificação em si continua na WebView.
            try {
                startForeground(NOTIFICATION_ID, notification);
                foregroundStarted = true;
            } catch (Exception secondFailure) {
                Log.e("GoBiblePreflight",
                    "startForeground recusado; encerrando serviço da verificação",
                    secondFailure);
                sActive = false;
                foregroundStarted = false;
                releaseWakeLockLocked();
                stopSelf();
            }
        }
    }

    // Chamado sempre com STATE_LOCK segurado.
    private void acquireWakeLockLocked() {
        try {
            if (wakeLock != null && wakeLock.isHeld()) return;
            PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
            if (pm == null) return;
            wakeLock = pm.newWakeLock(
                PowerManager.PARTIAL_WAKE_LOCK, "GoBible:PreflightWakeLock");
            wakeLock.setReferenceCounted(false);
            wakeLock.acquire(WAKELOCK_TIMEOUT_MS);
        } catch (Exception ignored) {
        }
    }

    // Chamado sempre com STATE_LOCK segurado.
    private void releaseWakeLockLocked() {
        try {
            if (wakeLock != null && wakeLock.isHeld()) {
                wakeLock.release();
            }
        } catch (Exception ignored) {
        }
        wakeLock = null;
    }
}

// FIM PreflightBackgroundService.java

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
import androidx.core.content.ContextCompat;

import com.fabio.estudobiblico.MainActivity;

/**
 * Serviço em primeiro plano da cópia automática dos módulos das
 * pastas externas para a pasta do aplicativo (Fabio, 21/12/2026 às
 * 22:39): roda em segundo plano, sem janela atrapalhando — só a
 * notificação com o status (progresso com contagem real de módulos
 * conferidos e, no fim, quantos foram copiados e quantos ficaram
 * na pasta externa).
 *
 * - Uma rodada por vez: gatilho novo durante a cópia agenda mais
 *   uma rodada ao terminar, sem duas cópias disputando o registro.
 * - WakeLock parcial só durante a rodada, com teto de tempo; a
 *   cópia de dezenas de módulos pode levar bem mais que a
 *   verificação de abertura, então o teto é generoso e renovado a
 *   cada rodada agendada.
 * - Sem permissão de notificação (Android 13+), a cópia roda igual
 *   e a notificação simplesmente não aparece.
 * - Ao terminar com cópia nova registrada, avisa o aplicativo
 *   (BibleCorePlugin.notifyExternalModulesCopied) para a lista
 *   trocar para os recursos da pasta do aplicativo sem esperar a
 *   próxima abertura.
 */
public class ExternalModuleCopyService extends Service {

    public static final String CHANNEL_ID = "go_bible_module_copy_channel";
    public static final int NOTIFICATION_ID = 4113;
    public static final String ACTION_START =
            "com.fabio.estudobiblico.EXTERNAL_MODULE_COPY_START";

    private static final long WAKELOCK_TIMEOUT_MS = 6L * 60L * 60L * 1000L;
    private static final long NOTIF_THROTTLE_MS = 700L;

    private static final Object STATE_LOCK = new Object();
    private static boolean sRunning = false;
    private static boolean sRerunRequested = false;

    private PowerManager.WakeLock wakeLock;
    private boolean foregroundStarted = false;
    private long lastNotifPostedAt = 0L;
    private String lastDetail = "Conferindo módulos das pastas externas";
    private int lastDone = 0;
    private int lastTotal = 0;

    /**
     * Acorda o serviço se houver módulo externo esperando cópia.
     * Chamado pelo plugin na abertura e depois de registrar/
     * atualizar fontes; sem mudança desde a última rodada completa
     * não acorda nada nem mostra notificação à toa.
     */
    public static void scheduleIfNeeded(Context context, SourceRegistryDb registryDb) {
        if (context == null || registryDb == null) return;
        try {
            if (!ExternalModuleCopier.needsRun(context, registryDb)) return;
            Intent intent = new Intent(context, ExternalModuleCopyService.class);
            intent.setAction(ACTION_START);
            ContextCompat.startForegroundService(context, intent);
        } catch (Exception e) {
            // Segundo plano recusado pelo Android (aplicativo fora
            // de foco): a próxima abertura tenta de novo; o módulo
            // continua sendo usado na pasta externa até lá.
            Log.w("GoBibleModuleCopy", "cópia em segundo plano não iniciada", e);
        }
    }

    @Override
    public void onCreate() {
        super.onCreate();
        ensureNotificationChannel();
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        synchronized (STATE_LOCK) {
            if (sRunning) {
                sRerunRequested = true;
                return START_NOT_STICKY;
            }
            sRunning = true;
            sRerunRequested = false;
        }
        acquireWakeLock();
        postNotification(true);
        Thread worker = new Thread(this::runRounds, "go-bible-module-copy");
        worker.setDaemon(true);
        worker.start();
        return START_NOT_STICKY;
    }

    private void runRounds() {
        ExternalModuleCopier.Result lastResult = null;
        try {
            while (true) {
                SourceRegistryDb registryDb = new SourceRegistryDb(this);
                SqlReadOnlyPool sqlPool = new SqlReadOnlyPool(4);
                try {
                    lastResult = ExternalModuleCopier.run(
                            this, registryDb, sqlPool,
                            (detail, done, total) -> {
                                lastDetail = detail;
                                lastDone = done;
                                lastTotal = total;
                                postNotification(false);
                            });
                } finally {
                    try {
                        sqlPool.closeAll();
                    } catch (Exception ignored) {
                    }
                    try {
                        registryDb.close();
                    } catch (Exception ignored) {
                    }
                }
                synchronized (STATE_LOCK) {
                    if (!sRerunRequested) break;
                    sRerunRequested = false;
                }
                acquireWakeLock();
            }
        } catch (Exception e) {
            Log.e("GoBibleModuleCopy", "rodada de cópia interrompida", e);
        } finally {
            synchronized (STATE_LOCK) {
                sRunning = false;
                sRerunRequested = false;
            }
            finishWithStatus(lastResult);
        }
    }

    private void finishWithStatus(ExternalModuleCopier.Result result) {
        releaseWakeLock();
        boolean copiedSomething = result != null && result.copied > 0;
        boolean leftPending = result != null && result.pendingLeft() > 0;
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                stopForeground(STOP_FOREGROUND_REMOVE);
            } else {
                stopForeground(true);
            }
        } catch (Exception ignored) {
        }
        foregroundStarted = false;
        if (result != null && (copiedSomething || leftPending)) {
            // Status final fica na notificação até o Fabio dispensar:
            // é a única janela desta cópia, como ele pediu.
            try {
                NotificationManager nm =
                        (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
                if (nm != null) nm.notify(NOTIFICATION_ID, buildFinalNotification(result));
            } catch (Exception ignored) {
                // Sem permissão de notificação: só o status some.
            }
        }
        if (copiedSomething) {
            BibleCorePlugin.notifyExternalModulesCopied(result);
        }
        stopSelf();
    }

    @Override
    public void onDestroy() {
        releaseWakeLock();
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    private void ensureNotificationChannel() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        try {
            NotificationManager nm =
                    (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm == null || nm.getNotificationChannel(CHANNEL_ID) != null) return;
            NotificationChannel channel = new NotificationChannel(
                    CHANNEL_ID,
                    "Cópia de módulos",
                    NotificationManager.IMPORTANCE_LOW);
            channel.setDescription(
                    "Status da cópia dos módulos das pastas externas para a pasta do Go Bible.");
            channel.setShowBadge(false);
            nm.createNotificationChannel(channel);
        } catch (Exception ignored) {
        }
    }

    private PendingIntent openAppIntent() {
        Intent openIntent = new Intent(this, MainActivity.class);
        openIntent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        int pendingFlags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            pendingFlags |= PendingIntent.FLAG_IMMUTABLE;
        }
        return PendingIntent.getActivity(this, NOTIFICATION_ID, openIntent, pendingFlags);
    }

    private Notification buildProgressNotification() {
        String text = lastTotal > 0
                ? lastDetail + " · " + lastDone + "/" + lastTotal + " módulos"
                : lastDetail;
        NotificationCompat.Builder builder = new NotificationCompat.Builder(this, CHANNEL_ID)
                .setSmallIcon(android.R.drawable.stat_sys_download)
                .setContentTitle("Go Bible — copiando módulos")
                .setContentText(text)
                .setContentIntent(openAppIntent())
                .setOngoing(true)
                .setOnlyAlertOnce(true)
                .setSilent(true)
                .setPriority(NotificationCompat.PRIORITY_LOW)
                .setCategory(NotificationCompat.CATEGORY_PROGRESS);
        if (lastTotal > 0) {
            builder.setProgress(lastTotal, Math.min(lastDone, lastTotal), false);
        } else {
            builder.setProgress(0, 0, true);
        }
        return builder.build();
    }

    private Notification buildFinalNotification(ExternalModuleCopier.Result result) {
        StringBuilder text = new StringBuilder();
        if (result.copied > 0) {
            text.append(result.copied)
                    .append(result.copied == 1
                            ? " módulo copiado para a pasta do aplicativo"
                            : " módulos copiados para a pasta do aplicativo");
        }
        if (result.pendingLeft() > 0) {
            if (text.length() > 0) text.append(". ");
            text.append(result.pendingLeft())
                    .append(result.pendingLeft() == 1
                            ? " continua na pasta externa"
                            : " continuam na pasta externa");
            if (result.noSpace > 0) {
                text.append(" (sem espaço no armazenamento)");
            } else if (result.unavailable > 0 && result.failed == 0) {
                text.append(" (pasta externa não encontrada)");
            }
            text.append(" e será tentado de novo na próxima abertura");
        }
        return new NotificationCompat.Builder(this, CHANNEL_ID)
                .setSmallIcon(android.R.drawable.stat_sys_download_done)
                .setContentTitle("Go Bible — cópia de módulos")
                .setContentText(text.toString())
                .setStyle(new NotificationCompat.BigTextStyle().bigText(text.toString()))
                .setContentIntent(openAppIntent())
                .setAutoCancel(true)
                .setOnlyAlertOnce(true)
                .setSilent(true)
                .setPriority(NotificationCompat.PRIORITY_LOW)
                .build();
    }

    private void postNotification(boolean force) {
        long now = System.currentTimeMillis();
        if (!force && foregroundStarted && (now - lastNotifPostedAt) < NOTIF_THROTTLE_MS) {
            return;
        }
        lastNotifPostedAt = now;
        Notification notification = buildProgressNotification();
        if (foregroundStarted) {
            try {
                NotificationManager nm =
                        (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
                if (nm != null) nm.notify(NOTIFICATION_ID, notification);
            } catch (Exception ignored) {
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
            try {
                startForeground(NOTIFICATION_ID, notification);
                foregroundStarted = true;
            } catch (Exception secondFailure) {
                // Sem startForeground a tempo o Android mata o
                // processo; a rodada continua na thread e a próxima
                // abertura retoma o que faltar (cópia já feita não
                // é refeita).
                Log.e("GoBibleModuleCopy",
                        "startForeground recusado; cópia segue sem notificação",
                        secondFailure);
            }
        }
    }

    private void acquireWakeLock() {
        try {
            if (wakeLock != null && wakeLock.isHeld()) return;
            PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
            if (pm == null) return;
            wakeLock = pm.newWakeLock(
                    PowerManager.PARTIAL_WAKE_LOCK, "GoBible:ModuleCopyWakeLock");
            wakeLock.setReferenceCounted(false);
            wakeLock.acquire(WAKELOCK_TIMEOUT_MS);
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
        wakeLock = null;
    }
}

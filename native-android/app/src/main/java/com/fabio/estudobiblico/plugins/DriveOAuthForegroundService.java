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
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.util.Log;

import androidx.core.app.NotificationCompat;
import androidx.core.content.ContextCompat;

import com.fabio.estudobiblico.MainActivity;

/**
 * Serviço em primeiro plano só durante a conexão OAuth do Google
 * Drive (Fabio, 25/12/2026): enquanto o navegador do sistema está na
 * frente autorizando, o aplicativo fica em segundo plano e o Android
 * (mais agressivo no A55 que no tablet) pode congelar o processo ou
 * bloquear a rede dele — o navegador alcançava o Google e devolvia o
 * código ao retorno local, mas a troca do código por token morria com
 * UnknownHostException ("sem internet ou falha de DNS") mesmo com
 * internet funcionando no aparelho. WakeLock sozinho não resolve:
 * ele segura a CPU, não a importância do processo nem o acesso à
 * rede em segundo plano. Este serviço mantém o processo em primeiro
 * plano (notificação discreta) do toque em Conectar até o token ser
 * salvo ou a tentativa falhar, com teto de 10 minutos.
 */
public class DriveOAuthForegroundService extends Service {

    public static final String CHANNEL_ID = "go_bible_drive_oauth_channel";
    public static final int NOTIFICATION_ID = 4114;
    public static final String ACTION_START =
            "com.fabio.estudobiblico.DRIVE_OAUTH_START";
    public static final String ACTION_STOP =
            "com.fabio.estudobiblico.DRIVE_OAUTH_STOP";

    private static final long MAX_RUN_MS = 10L * 60L * 1000L;
    public static final String EXTRA_TITLE = "gb_title";
    public static final String EXTRA_TEXT = "gb_text";
    public static final String EXTRA_MAX_MS = "gb_max_ms";
    private final Handler handler = new Handler(Looper.getMainLooper());
    private final Runnable autoStop = this::stopSelf;

    public static void start(Context context) {
        start(context, null, null, MAX_RUN_MS);
    }

    // Mesmo serviço para o lote de download de módulos do Drive
    // (25/12/2026): título/texto próprios e teto maior, porque lote
    // grande leva mais que a autorização no navegador.
    public static void start(Context context, String title, String text, long maxMs) {
        if (context == null) return;
        try {
            Intent intent = new Intent(context, DriveOAuthForegroundService.class);
            intent.setAction(ACTION_START);
            if (title != null) intent.putExtra(EXTRA_TITLE, title);
            if (text != null) intent.putExtra(EXTRA_TEXT, text);
            intent.putExtra(EXTRA_MAX_MS, maxMs);
            ContextCompat.startForegroundService(context, intent);
        } catch (Exception e) {
            // Sem o serviço a conexão ainda tenta pelo caminho antigo
            // (WakeLock + novas tentativas); não bloquear por isso.
            Log.w("GoBibleDriveOAuth", "serviço de conexão não iniciado", e);
        }
    }

    public static void stop(Context context) {
        if (context == null) return;
        try {
            Intent intent = new Intent(context, DriveOAuthForegroundService.class);
            intent.setAction(ACTION_STOP);
            context.startService(intent);
        } catch (Exception ignored) {
            try {
                context.stopService(new Intent(context, DriveOAuthForegroundService.class));
            } catch (Exception ignored2) {
            }
        }
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        String action = intent != null ? intent.getAction() : null;
        if (ACTION_STOP.equals(action)) {
            handler.removeCallbacks(autoStop);
            stopForeground(true);
            stopSelf();
            return START_NOT_STICKY;
        }
        ensureNotificationChannel();
        String title = intent != null ? intent.getStringExtra(EXTRA_TITLE) : null;
        String text = intent != null ? intent.getStringExtra(EXTRA_TEXT) : null;
        long maxMs = intent != null
                ? intent.getLongExtra(EXTRA_MAX_MS, MAX_RUN_MS) : MAX_RUN_MS;
        Notification notification = buildNotification(title, text);
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                startForeground(NOTIFICATION_ID, notification,
                        ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC);
            } else {
                startForeground(NOTIFICATION_ID, notification);
            }
        } catch (Exception firstFailure) {
            try {
                startForeground(NOTIFICATION_ID, notification);
            } catch (Exception secondFailure) {
                Log.e("GoBibleDriveOAuth", "startForeground recusado", secondFailure);
                stopSelf();
                return START_NOT_STICKY;
            }
        }
        handler.removeCallbacks(autoStop);
        handler.postDelayed(autoStop, Math.max(60_000L, maxMs));
        return START_NOT_STICKY;
    }

    @Override
    public void onDestroy() {
        handler.removeCallbacks(autoStop);
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    private void ensureNotificationChannel() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager nm =
                (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null || nm.getNotificationChannel(CHANNEL_ID) != null) return;
        NotificationChannel channel = new NotificationChannel(
                CHANNEL_ID, "Conexão com o Google Drive",
                NotificationManager.IMPORTANCE_LOW);
        channel.setDescription("Mantém a conexão com o Google Drive ativa enquanto você autoriza no navegador.");
        channel.setShowBadge(false);
        nm.createNotificationChannel(channel);
    }

    private Notification buildNotification(String title, String text) {
        Intent open = new Intent(this, MainActivity.class);
        open.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent contentIntent = PendingIntent.getActivity(
                this, 0, open,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        return new NotificationCompat.Builder(this, CHANNEL_ID)
                .setSmallIcon(android.R.drawable.stat_sys_upload)
                .setContentTitle(title != null && !title.isEmpty()
                        ? title : "Go Bible — conectando ao Google Drive")
                .setContentText(text != null && !text.isEmpty()
                        ? text : "Autorizando no navegador; a conexão termina sozinha aqui.")
                .setContentIntent(contentIntent)
                .setOngoing(true)
                .setOnlyAlertOnce(true)
                .setSilent(true)
                .setPriority(NotificationCompat.PRIORITY_LOW)
                .build();
    }
}

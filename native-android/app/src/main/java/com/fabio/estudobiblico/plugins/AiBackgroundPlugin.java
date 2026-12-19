package com.fabio.estudobiblico.plugins;

import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.PowerManager;
import android.provider.Settings;

import androidx.core.content.ContextCompat;

import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

import org.json.JSONArray;

import java.lang.ref.WeakReference;
import java.util.List;

/**
 * Plugin Capacitor `AiBackground` — Segundo Plano Nativo (v2).
 * - Controla o AiBackgroundService (Foreground Service + WakeLock + Notificação persistente).
 * - Repassa toques nos botões Pausar / Retomar / Parar da notificação para o JavaScript.
 * - Inicia e controla a Auditoria Off-line de PDFs diretamente em thread nativa Java
 *   (independente do WebView) e expõe verificação/pedido de isenção de otimização de bateria.
 */
@CapacitorPlugin(
    name = "AiBackground",
    permissions = {
        @Permission(
            alias = "notifications",
            strings = { "android.permission.POST_NOTIFICATIONS" }
        )
    }
)
public class AiBackgroundPlugin extends Plugin {

    private static volatile WeakReference<AiBackgroundPlugin> activeInstance = new WeakReference<>(null);

    @Override
    public void load() {
        super.load();
        activeInstance = new WeakReference<>(this);
    }

    @Override
    protected void handleOnDestroy() {
        AiBackgroundPlugin cur = activeInstance.get();
        if (cur == this) {
            activeInstance = new WeakReference<>(null);
        }
        super.handleOnDestroy();
    }

    public static void dispatchControlAction(String action) {
        AiBackgroundPlugin plugin = activeInstance.get();
        if (plugin == null) return;
        JSObject payload = new JSObject();
        payload.put("action", action);
        plugin.notifyListeners("controlAction", payload);
    }

    public static void dispatchNativeAuditUpdate(JSObject snapshot) {
        AiBackgroundPlugin plugin = activeInstance.get();
        if (plugin == null || snapshot == null) return;
        plugin.notifyListeners("nativeAuditUpdate", snapshot);
    }

    @PluginMethod
    public void isSupported(PluginCall call) {
        JSObject out = new JSObject();
        out.put("supported", true);
        out.put("nativePdfAuditSupported", true);
        out.put("sdkInt", Build.VERSION.SDK_INT);
        out.put("hasNotificationPermission", hasNotificationPermission());
        out.put("ignoringBatteryOptimizations", isIgnoringBatteryOptimizationsInternal());
        call.resolve(out);
    }

    @PluginMethod
    public void isBatteryOptimizationIgnored(PluginCall call) {
        JSObject out = new JSObject();
        out.put("ignored", isIgnoringBatteryOptimizationsInternal());
        out.put("sdkInt", Build.VERSION.SDK_INT);
        call.resolve(out);
    }

    @PluginMethod
    public void requestIgnoreBatteryOptimizations(PluginCall call) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M || isIgnoringBatteryOptimizationsInternal()) {
            JSObject out = new JSObject();
            out.put("opened", false);
            out.put("ignored", true);
            call.resolve(out);
            return;
        }
        Context ctx = getContext();
        try {
            Intent intent = new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS);
            intent.setData(Uri.parse("package:" + ctx.getPackageName()));
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            ctx.startActivity(intent);
            JSObject out = new JSObject();
            out.put("opened", true);
            out.put("ignored", false);
            call.resolve(out);
        } catch (Exception e) {
            try {
                Intent fallback = new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS);
                fallback.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                ctx.startActivity(fallback);
                JSObject out = new JSObject();
                out.put("opened", true);
                out.put("ignored", false);
                call.resolve(out);
            } catch (Exception e2) {
                JSObject out = new JSObject();
                out.put("opened", false);
                out.put("ignored", false);
                out.put("error", e2.getMessage());
                call.resolve(out);
            }
        }
    }

    @PluginMethod
    public void requestNotificationPermission(PluginCall call) {
        if (Build.VERSION.SDK_INT < 33 || hasNotificationPermission()) {
            JSObject out = new JSObject();
            out.put("granted", true);
            call.resolve(out);
            return;
        }
        requestPermissionForAlias("notifications", call, "onNotificationPermResult");
    }

    @PermissionCallback
    private void onNotificationPermResult(PluginCall call) {
        JSObject out = new JSObject();
        out.put("granted", getPermissionState("notifications") == PermissionState.GRANTED || hasNotificationPermission());
        call.resolve(out);
    }

    // =========================================================================
    // AUDITORIA OFF-LINE DE PDFs 100% NATIVA (INDEPENDENTE DO WEBVIEW)
    // =========================================================================

    @PluginMethod
    public void startNativePdfAudit(PluginCall call) {
        if (AiBackgroundService.isNativeAuditRunning()) {
            JSObject out = new JSObject();
            out.put("ok", false);
            out.put("started", false);
            out.put("alreadyRunning", true);
            out.put("snapshot", AiBackgroundService.getNativeAuditSnapshot());
            call.resolve(out);
            return;
        }

        String title = call.getString("title", "Auditoria Off-line (OCR & Orientação)");
        JSONArray rawItems = call.getData() != null ? call.getData().optJSONArray("items") : null;
        List<NativePdfAuditWorker.AuditItem> items = NativePdfAuditWorker.parseItemsFromJson(rawItems);

        if (items.isEmpty()) {
            JSObject out = new JSObject();
            out.put("ok", false);
            out.put("started", false);
            out.put("error", "Nenhum PDF enviado para a fila nativa.");
            call.resolve(out);
            return;
        }

        AiBackgroundService.stageNativeAuditQueue(title, items);

        if (Build.VERSION.SDK_INT >= 33 && !hasNotificationPermission()) {
            try {
                requestPermissionForAlias("notifications", call, "onStartNativeAuditAfterPerm");
                return;
            } catch (Exception ignored) {
            }
        }
        launchNativeAuditService(call, items.size());
    }

    @PermissionCallback
    private void onStartNativeAuditAfterPerm(PluginCall call) {
        JSONArray rawItems = call.getData() != null ? call.getData().optJSONArray("items") : null;
        int count = rawItems != null ? rawItems.length() : 0;
        launchNativeAuditService(call, count);
    }

    private void launchNativeAuditService(PluginCall call, int queuedCount) {
        try {
            Context ctx = getContext();
            Intent intent = new Intent(ctx, AiBackgroundService.class);
            intent.setAction(AiBackgroundService.ACTION_START_NATIVE_AUDIT);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                ContextCompat.startForegroundService(ctx, intent);
            } else {
                ctx.startService(intent);
            }
            JSObject out = new JSObject();
            out.put("ok", true);
            out.put("started", true);
            out.put("total", queuedCount);
            call.resolve(out);
        } catch (Exception e) {
            JSObject out = new JSObject();
            out.put("ok", false);
            out.put("started", false);
            out.put("error", e.getMessage());
            call.resolve(out);
        }
    }

    @PluginMethod
    public void pauseNativePdfAudit(PluginCall call) {
        JSObject out = new JSObject();
        out.put("ok", AiBackgroundService.pauseNativeAudit());
        call.resolve(out);
    }

    @PluginMethod
    public void resumeNativePdfAudit(PluginCall call) {
        JSObject out = new JSObject();
        out.put("ok", AiBackgroundService.resumeNativeAudit());
        call.resolve(out);
    }

    @PluginMethod
    public void stopNativePdfAudit(PluginCall call) {
        JSObject out = new JSObject();
        out.put("ok", AiBackgroundService.stopNativeAudit());
        call.resolve(out);
    }

    @PluginMethod
    public void getNativePdfAuditStatus(PluginCall call) {
        call.resolve(AiBackgroundService.getNativeAuditSnapshot());
    }

    // =========================================================================
    // SERVIÇO GENÉRICO DE NOTIFICAÇÃO E WAKELOCK (TAREFAS JS)
    // =========================================================================

    @PluginMethod
    public void startService(PluginCall call) {
        if (Build.VERSION.SDK_INT >= 33 && !hasNotificationPermission()) {
            try {
                requestPermissionForAlias("notifications", call, "onStartAfterPerm");
                return;
            } catch (Exception ignored) {
            }
        }
        launchOrUpdateService(call, true);
    }

    @PermissionCallback
    private void onStartAfterPerm(PluginCall call) {
        launchOrUpdateService(call, true);
    }

    @PluginMethod
    public void updateService(PluginCall call) {
        // Atualização de progresso nunca usa startService comum: em
        // segundo plano ele é recusado (Android 8+). Se o serviço já
        // está em primeiro plano, startForegroundService entrega a
        // atualização e o onStartCommand renova o startForeground;
        // se não há tarefa ativa, atualizar é operação vazia.
        if (!AiBackgroundService.isTaskActive()) {
            JSObject out = new JSObject();
            out.put("ok", false);
            out.put("error", "Nenhuma tarefa em segundo plano para atualizar.");
            call.resolve(out);
            return;
        }
        launchOrUpdateService(call, true);
    }

    @PluginMethod
    public void stopService(PluginCall call) {
        try {
            Context ctx = getContext();
            Intent intent = new Intent(ctx, AiBackgroundService.class);
            intent.setAction(AiBackgroundService.ACTION_STOP_SERVICE);
            // stopService, nunca startService: com a tela apagada o
            // startService lança IllegalStateException (Android 8+) e
            // o serviço continuaria rodando. Parar pelo stopService
            // destrói o serviço (onDestroy libera WakeLock/notificação
            // e para a auditoria nativa, se houver).
            ctx.stopService(intent);
            JSObject out = new JSObject();
            out.put("ok", true);
            call.resolve(out);
        } catch (Exception e) {
            JSObject out = new JSObject();
            out.put("ok", false);
            out.put("error", e.getMessage());
            call.resolve(out);
        }
    }

    private void launchOrUpdateService(PluginCall call, boolean useForegroundStart) {
        try {
            Context ctx = getContext();
            Intent intent = new Intent(ctx, AiBackgroundService.class);
            intent.setAction(AiBackgroundService.ACTION_START_OR_UPDATE);
            intent.putExtra(AiBackgroundService.EXTRA_TITLE, call.getString("title", "Tarefa da IA"));
            intent.putExtra(AiBackgroundService.EXTRA_DETAIL, call.getString("detail", ""));
            intent.putExtra(AiBackgroundService.EXTRA_DONE, call.getInt("done", 0));
            intent.putExtra(AiBackgroundService.EXTRA_TOTAL, call.getInt("total", 0));
            intent.putExtra(AiBackgroundService.EXTRA_STATUS, call.getString("status", "running"));
            intent.putExtra(AiBackgroundService.EXTRA_INSTANCE, call.getString("instance", "free"));

            if (useForegroundStart && Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                ContextCompat.startForegroundService(ctx, intent);
            } else {
                ctx.startService(intent);
            }

            JSObject out = new JSObject();
            out.put("ok", true);
            call.resolve(out);
        } catch (Exception e) {
            JSObject out = new JSObject();
            out.put("ok", false);
            out.put("error",
                "O Android não deixou atualizar a tarefa em segundo plano agora.");
            call.resolve(out);
        }
    }

    // =========================================================================
    // VERIFICAÇÃO DE ABERTURA (SERVIÇO DEDICADO, SEM PEDIR PERMISSÃO)
    // =========================================================================

    /**
     * Mantém a verificação de abertura rodando se o Fabio sair para outro
     * aplicativo no meio (18/12/2026). Serviço dedicado
     * (PreflightBackgroundService), separado das tarefas de IA. Não pede
     * POST_NOTIFICATIONS: sem a permissão, o serviço roda e só a
     * notificação não aparece — pedir permissão só para a abertura seria
     * desproporcional. Falha ao iniciar volta em pt-BR para o JS degradar
     * com aviso honesto, sem travar a abertura.
     */
    @PluginMethod
    public void startPreflightService(PluginCall call) {
        launchPreflightService(call, true);
    }

    @PluginMethod
    public void updatePreflightService(PluginCall call) {
        // Direto na instância: startService em segundo plano pode ser
        // recusado pelo Android e o progresso pararia fora de foco.
        boolean updated = PreflightBackgroundService.updateProgress(
            call.getString("detail", "Verificando e pré-carregando"),
            call.getInt("done", 0),
            call.getInt("total", 0));
        JSObject out = new JSObject();
        out.put("ok", updated);
        call.resolve(out);
    }

    @PluginMethod
    public void stopPreflightService(PluginCall call) {
        try {
            if (PreflightBackgroundService.stopActive()) {
                JSObject out = new JSObject();
                out.put("ok", true);
                call.resolve(out);
                return;
            }
            Context ctx = getContext();
            Intent intent = new Intent(ctx, PreflightBackgroundService.class);
            intent.setAction(PreflightBackgroundService.ACTION_STOP);
            // stopService: seguro em segundo plano (startService não é).
            ctx.stopService(intent);
            JSObject out = new JSObject();
            out.put("ok", true);
            call.resolve(out);
        } catch (Exception e) {
            JSObject out = new JSObject();
            out.put("ok", false);
            out.put("error", "Não foi possível encerrar o serviço da verificação de abertura.");
            call.resolve(out);
        }
    }

    private void launchPreflightService(PluginCall call, boolean useForegroundStart) {
        try {
            Context ctx = getContext();
            Intent intent = new Intent(ctx, PreflightBackgroundService.class);
            intent.setAction(PreflightBackgroundService.ACTION_START_OR_UPDATE);
            intent.putExtra(
                PreflightBackgroundService.EXTRA_DETAIL,
                call.getString("detail", "Verificando e pré-carregando"));
            intent.putExtra(PreflightBackgroundService.EXTRA_DONE, call.getInt("done", 0));
            intent.putExtra(PreflightBackgroundService.EXTRA_TOTAL, call.getInt("total", 0));

            if (useForegroundStart && Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                ContextCompat.startForegroundService(ctx, intent);
            } else {
                ctx.startService(intent);
            }

            JSObject out = new JSObject();
            out.put("ok", true);
            out.put("hasNotificationPermission", hasNotificationPermission());
            call.resolve(out);
        } catch (Exception e) {
            JSObject out = new JSObject();
            out.put("ok", false);
            out.put("error",
                "O Android não deixou manter a verificação de abertura em segundo plano.");
            call.resolve(out);
        }
    }

    private boolean hasNotificationPermission() {
        if (Build.VERSION.SDK_INT < 33) return true;
        return ContextCompat.checkSelfPermission(getContext(), "android.permission.POST_NOTIFICATIONS")
            == PackageManager.PERMISSION_GRANTED;
    }

    private boolean isIgnoringBatteryOptimizationsInternal() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) return true;
        PowerManager pm = (PowerManager) getContext().getSystemService(Context.POWER_SERVICE);
        return pm == null || pm.isIgnoringBatteryOptimizations(getContext().getPackageName());
    }
}

// FIM AiBackgroundPlugin.java

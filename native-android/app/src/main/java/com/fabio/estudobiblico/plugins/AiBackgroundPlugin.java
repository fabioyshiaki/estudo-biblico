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
        launchOrUpdateService(call, false);
    }

    @PluginMethod
    public void stopService(PluginCall call) {
        try {
            Context ctx = getContext();
            Intent intent = new Intent(ctx, AiBackgroundService.class);
            intent.setAction(AiBackgroundService.ACTION_STOP_SERVICE);
            ctx.startService(intent);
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
            out.put("error", e.getMessage());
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

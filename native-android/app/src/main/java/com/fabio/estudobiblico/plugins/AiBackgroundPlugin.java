package com.fabio.estudobiblico.plugins;

import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.os.Build;

import androidx.core.content.ContextCompat;

import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

import java.lang.ref.WeakReference;

/**
 * Plugin Capacitor `AiBackground` — Fase 4.
 * Controla o AiBackgroundService (Foreground Service + WakeLock + Notificação persistente)
 * e repassa toques nos botões Pausar / Retomar / Parar da notificação para o JavaScript.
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

    @PluginMethod
    public void isSupported(PluginCall call) {
        JSObject out = new JSObject();
        out.put("supported", true);
        out.put("sdkInt", Build.VERSION.SDK_INT);
        out.put("hasNotificationPermission", hasNotificationPermission());
        call.resolve(out);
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

    @PluginMethod
    public void startService(PluginCall call) {
        if (Build.VERSION.SDK_INT >= 33 && !hasNotificationPermission()) {
            // Solicita permissão de forma não bloqueante se ainda não foi concedida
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
        // Inicia o serviço mesmo que o usuário recuse a notificação (não quebra o fluxo)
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
}

// FIM AiBackgroundPlugin.java

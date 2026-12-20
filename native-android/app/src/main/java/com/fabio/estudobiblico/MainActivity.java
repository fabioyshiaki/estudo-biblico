package com.fabio.estudobiblico;

import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.view.ActionMode;
import android.view.Menu;
import android.view.MenuInflater;
import android.view.MotionEvent;
import android.view.View;
import android.webkit.WebView;
import android.widget.PopupMenu;

import com.getcapacitor.BridgeActivity;
import com.fabio.estudobiblico.plugins.AiBackgroundPlugin;
import com.fabio.estudobiblico.plugins.AiBackgroundService;
import com.fabio.estudobiblico.plugins.BibleCorePlugin;
import com.fabio.estudobiblico.plugins.GoogleDriveBackupPlugin;
import com.fabio.estudobiblico.plugins.LibraryReaderPlugin;
import com.fabio.estudobiblico.plugins.MapReaderPlugin;
import com.fabio.estudobiblico.plugins.PreflightBackgroundService;

public class MainActivity extends BridgeActivity {
    private boolean lastStylusPrimary = false;
    private boolean lastStylusSecondary = false;
    private boolean lastStylusTailEraser = false;

    private void forwardStylusButtons(MotionEvent ev) {
        if (ev == null || ev.getPointerCount() < 1) return;
        int toolType = ev.getToolType(0);
        if (toolType != MotionEvent.TOOL_TYPE_STYLUS && toolType != MotionEvent.TOOL_TYPE_ERASER) {
            return;
        }
        int bs = ev.getButtonState();
        boolean primary = (bs & MotionEvent.BUTTON_STYLUS_PRIMARY) != 0;
        boolean secondary = (bs & MotionEvent.BUTTON_STYLUS_SECONDARY) != 0;
        boolean tailEraser = (toolType == MotionEvent.TOOL_TYPE_ERASER);
        if (primary == lastStylusPrimary && secondary == lastStylusSecondary && tailEraser == lastStylusTailEraser) {
            return;
        }
        lastStylusPrimary = primary;
        lastStylusSecondary = secondary;
        lastStylusTailEraser = tailEraser;
        final String js = "(function(){var s={primary:" + primary + ",secondary:" + secondary
            + ",tailEraser:" + tailEraser + ",raw:" + bs + ",ts:Date.now()};"
            + "window.__gobibleStylusHw=s;"
            + "try{window.dispatchEvent(new CustomEvent('gobible:stylus-hw',{detail:s}));}catch(e){}"
            + "try{var f=document.querySelector('iframe[name=\"eb-split-pane\"]');"
            + "if(f&&f.contentWindow){f.contentWindow.__gobibleStylusHw=s;"
            + "f.contentWindow.dispatchEvent(new f.contentWindow.CustomEvent('gobible:stylus-hw',{detail:s}));}}catch(e){}"
            + "})();";
        runOnUiThread(() -> {
            try {
                if (getBridge() != null && getBridge().getWebView() != null) {
                    getBridge().getWebView().evaluateJavascript(js, null);
                }
            } catch (Exception ignored) {}
        });
    }

    @Override
    public boolean dispatchTouchEvent(MotionEvent ev) {
        forwardStylusButtons(ev);
        return super.dispatchTouchEvent(ev);
    }

    @Override
    public boolean dispatchGenericMotionEvent(MotionEvent ev) {
        forwardStylusButtons(ev);
        return super.dispatchGenericMotionEvent(ev);
    }

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(BibleCorePlugin.class);
        registerPlugin(MapReaderPlugin.class);
        registerPlugin(LibraryReaderPlugin.class);
        registerPlugin(AiBackgroundPlugin.class);
        registerPlugin(GoogleDriveBackupPlugin.class);
        super.onCreate(savedInstanceState);
    }

    @Override
    public ActionMode onWindowStartingActionMode(ActionMode.Callback callback) {
        ActionMode silent = startSilentActionMode(callback, ActionMode.TYPE_PRIMARY);
        if (silent != null) return silent;
        return super.onWindowStartingActionMode(callback);
    }

    @Override
    public ActionMode onWindowStartingActionMode(ActionMode.Callback callback, int type) {
        ActionMode silent = startSilentActionMode(callback, type);
        if (silent != null) return silent;
        return super.onWindowStartingActionMode(callback, type);
    }

    @Override
    public void onActionModeStarted(ActionMode mode) {
        super.onActionModeStarted(mode);
        if (mode != null && !(mode instanceof SilentActionMode) && mode.getMenu() != null) {
            mode.getMenu().clear();
        }
    }

    private ActionMode startSilentActionMode(ActionMode.Callback callback, int type) {
        if (callback == null || getWindow() == null) return null;
        View anchor = getWindow().getDecorView();
        if (anchor == null) return null;

        try {
            Menu dummyMenu = new PopupMenu(this, anchor).getMenu();
            SilentActionMode mode = new SilentActionMode(callback, dummyMenu, type);
            boolean created = callback.onCreateActionMode(mode, dummyMenu);
            dummyMenu.clear();
            if (!created) return null;
            return mode;
        } catch (Exception ignored) {
            return null;
        }
    }

    private final class SilentActionMode extends ActionMode {
        private final ActionMode.Callback callback;
        private final Menu menu;
        private CharSequence title;
        private CharSequence subtitle;
        private View customView;
        private boolean finished = false;

        SilentActionMode(ActionMode.Callback callback, Menu menu, int type) {
            this.callback = callback;
            this.menu = menu;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                setType(type);
            }
        }

        @Override
        public void setTitle(CharSequence title) {
            this.title = title;
        }

        @Override
        public void setTitle(int resId) {
            this.title = getString(resId);
        }

        @Override
        public void setSubtitle(CharSequence subtitle) {
            this.subtitle = subtitle;
        }

        @Override
        public void setSubtitle(int resId) {
            this.subtitle = getString(resId);
        }

        @Override
        public void setCustomView(View view) {
            this.customView = view;
        }

        @Override
        public void invalidate() {
            if (menu != null) {
                menu.clear();
            }
        }

        @Override
        public void finish() {
            if (finished) return;
            finished = true;
            if (callback != null) {
                try {
                    callback.onDestroyActionMode(this);
                } catch (Exception ignored) {
                }
            }
        }

        @Override
        public Menu getMenu() {
            return menu;
        }

        @Override
        public CharSequence getTitle() {
            return title;
        }

        @Override
        public CharSequence getSubtitle() {
            return subtitle;
        }

        @Override
        public View getCustomView() {
            return customView;
        }

        @Override
        public MenuInflater getMenuInflater() {
            return MainActivity.this.getMenuInflater();
        }
    }

    // Batimento nativo fora de foco (defeito relatado pelo Fabio em
    // 20/12/2026: verificação parada em 111/150 ao sair para outro
    // aplicativo). Retomar os timers uma única vez no onPause/onStop
    // não bastava: com a atividade parada, o Chromium estrangula/
    // congela setTimeout e requestAnimationFrame da página oculta e o
    // JavaScript fica onde estava, mesmo com o serviço em primeiro
    // plano e o WakeLock vivos. Enquanto houver tarefa de IA/auditoria
    // ou verificação de abertura ativa e a atividade fora de foco, este
    // batimento de 1s reacorda a WebView (onResume + resumeTimers) e
    // chama window.__gbBackgroundTick, que vence os prazos da
    // verificação por relógio de verdade. Para ao voltar o foco, ao
    // encerrar a tarefa/serviço ou ao destruir a atividade.
    private final Handler backgroundTickHandler = new Handler(Looper.getMainLooper());
    private boolean backgroundTickRunning = false;
    private final Runnable backgroundTick = new Runnable() {
        @Override
        public void run() {
            if (!AiBackgroundService.isTaskActive()
                    && !PreflightBackgroundService.isActive()) {
                backgroundTickRunning = false;
                return;
            }
            wakeWebViewOnce();
            backgroundTickHandler.postDelayed(this, 1000L);
        }
    };

    private void wakeWebViewOnce() {
        try {
            if (getBridge() != null) {
                WebView wv = getBridge().getWebView();
                if (wv != null) {
                    wv.onResume();
                    wv.resumeTimers();
                    wv.evaluateJavascript(
                        "window.__gbBackgroundTick&&window.__gbBackgroundTick();",
                        null);
                }
            }
        } catch (Exception ignored) {
        }
    }

    private void startBackgroundTickIfNeeded() {
        if (!AiBackgroundService.isTaskActive()
                && !PreflightBackgroundService.isActive()) return;
        wakeWebViewOnce();
        if (!backgroundTickRunning) {
            backgroundTickRunning = true;
            backgroundTickHandler.postDelayed(backgroundTick, 1000L);
        }
    }

    private void stopBackgroundTick() {
        backgroundTickRunning = false;
        backgroundTickHandler.removeCallbacks(backgroundTick);
    }

    @Override
    public void onResume() {
        super.onResume();
        // De volta ao foco: timers normais da página bastam.
        stopBackgroundTick();
    }

    @Override
    public void onUserLeaveHint() {
        super.onUserLeaveHint();
        // Saiu para outro aplicativo: começa a reacordar antes mesmo do
        // onPause/onStop, sem esperar a atividade parar por completo.
        startBackgroundTickIfNeeded();
    }

    @Override
    public void onPause() {
        super.onPause();
        startBackgroundTickIfNeeded();
    }

    @Override
    public void onStop() {
        super.onStop();
        startBackgroundTickIfNeeded();
    }

    @Override
    public void onDestroy() {
        stopBackgroundTick();
        super.onDestroy();
    }
}

// FIM MainActivity.java

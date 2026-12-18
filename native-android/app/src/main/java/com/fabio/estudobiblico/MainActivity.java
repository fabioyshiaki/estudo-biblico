package com.fabio.estudobiblico;

import android.os.Build;
import android.os.Bundle;
import android.view.ActionMode;
import android.view.Menu;
import android.view.MenuInflater;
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

    @Override
    public void onPause() {
        super.onPause();
        keepWebViewTimersAliveIfNeeded();
    }

    @Override
    public void onStop() {
        super.onStop();
        keepWebViewTimersAliveIfNeeded();
    }

    private void keepWebViewTimersAliveIfNeeded() {
        // Tarefa de IA/auditoria OU verificação de abertura em andamento:
        // sem isto, o Android suspende os timers da WebView fora de foco e
        // o JavaScript para onde estava (defeito relatado em 18/12/2026).
        if (!AiBackgroundService.isTaskActive()
                && !PreflightBackgroundService.isActive()) return;
        try {
            if (getBridge() != null) {
                WebView wv = getBridge().getWebView();
                if (wv != null) {
                    wv.onResume();
                    wv.resumeTimers();
                }
            }
        } catch (Exception ignored) {
        }
    }
}

// FIM MainActivity.java

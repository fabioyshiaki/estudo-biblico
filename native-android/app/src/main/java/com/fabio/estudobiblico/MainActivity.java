package com.fabio.estudobiblico;

import android.os.Bundle;
import android.webkit.WebView;

import com.getcapacitor.BridgeActivity;
import com.fabio.estudobiblico.plugins.AiBackgroundPlugin;
import com.fabio.estudobiblico.plugins.AiBackgroundService;
import com.fabio.estudobiblico.plugins.BibleCorePlugin;
import com.fabio.estudobiblico.plugins.GoogleDriveBackupPlugin;
import com.fabio.estudobiblico.plugins.LibraryReaderPlugin;
import com.fabio.estudobiblico.plugins.MapReaderPlugin;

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
        if (!AiBackgroundService.isTaskActive()) return;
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

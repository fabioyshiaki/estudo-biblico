package com.fabio.estudobiblico;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;
import com.fabio.estudobiblico.plugins.AiBackgroundPlugin;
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
}

// FIM MainActivity.java

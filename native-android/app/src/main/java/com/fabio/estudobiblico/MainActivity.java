package com.fabio.estudobiblico;

import android.app.ActivityManager;
import android.content.ComponentCallbacks2;
import android.content.Context;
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
import com.fabio.estudobiblico.plugins.PrintMjPlugin;

import java.io.File;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;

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
        registerPlugin(PrintMjPlugin.class);
        super.onCreate(savedInstanceState);
        // Prioridade do renderizador da WebView (25/12/2026): por
        // padrão o Android rebaixa o processo renderizador quando a
        // página some da tela (waivedWhenNotVisible) e ele vira
        // candidato a encerramento em segundo plano — o aplicativo
        // "fecha" e volta refazendo a abertura, enquanto aplicativos
        // comuns mantêm a tela. Declarar importância sem dispensa
        // mantém o renderizador na mesma faixa do aplicativo.
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                    && getBridge() != null && getBridge().getWebView() != null) {
                getBridge().getWebView().setRendererPriorityPolicy(
                    WebView.RENDERER_PRIORITY_IMPORTANT, false);
            }
        } catch (Exception ignored) {
        }
        // Limpeza automática do cache regenerável (pedido do Fabio em
        // 20/12/2026, depois de limpar 2 GB de cache na mão): em
        // segundo plano, sem travar a abertura.
        new Thread(this::trimRegenerableCache, "gb-cache-trim").start();
    }

    // Só as pastas de cache do Android (interna e externa): capas,
    // páginas renderizadas, mapas e temporários que o aplicativo
    // regenera sozinho. Nunca toca em módulos, livros, bancos,
    // anotações nem arquivos do Fabio (isso fica fora do cache).
    // Regra: apaga o que tem mais de 7 dias e, se o total passar de
    // 500 MB, apaga os mais antigos até caber — poupando o que foi
    // mexido na última hora (temporário em uso).
    private void trimRegenerableCache() {
        try {
            List<File> files = new ArrayList<>();
            collectCacheFiles(getCacheDir(), files);
            collectCacheFiles(getExternalCacheDir(), files);
            long now = System.currentTimeMillis();
            long maxAgeMs = 7L * 24L * 60L * 60L * 1000L;
            long total = 0L;
            List<File> kept = new ArrayList<>();
            for (File f : files) {
                long len = f.length();
                if (now - f.lastModified() > maxAgeMs) {
                    if (!f.delete()) {
                        kept.add(f);
                        total += len;
                    }
                } else {
                    kept.add(f);
                    total += len;
                }
            }
            long maxBytes = 500L * 1024L * 1024L;
            if (total <= maxBytes) return;
            Collections.sort(kept,
                (a, b) -> Long.compare(a.lastModified(), b.lastModified()));
            long protectMs = 60L * 60L * 1000L;
            for (File f : kept) {
                if (total <= maxBytes) break;
                if (now - f.lastModified() < protectMs) continue;
                long len = f.length();
                if (f.delete()) total -= len;
            }
        } catch (Exception ignored) {
            // Cache é regenerável: falhar a limpeza nunca quebra o uso.
        }
    }

    private void collectCacheFiles(File dir, List<File> out) {
        if (dir == null) return;
        File[] children = dir.listFiles();
        if (children == null) return;
        for (File child : children) {
            if (child.isDirectory()) {
                collectCacheFiles(child, out);
            } else if (child.isFile()) {
                out.add(child);
            }
        }
    }

    @Override
    public void onTrimMemory(int level) {
        super.onTrimMemory(level);
        // Pressão de memória: soltar o cache em memória da WebView,
        // podar o cache em disco e avisar o JavaScript para fazer a
        // mesma limpeza de caches pesados do sair de foco e soltar
        // as imagens decodificadas, em vez de esperar o Android
        // matar o processo em segundo plano. O nível "interface
        // oculta" (20) também é repassado ao JavaScript (revisão de
        // 25/12/2026): era o aviso exato da troca de aplicativo e
        // ficava de fora, então o emagrecimento dependia só do
        // visibilitychange da página. No nível 20, só o aviso ao
        // JS — sem limpar cache em disco a cada troca. Junto vai a
        // medição (heap Java usado, limite normal e ampliado do
        // aparelho, RAM livre) para o log do aplicativo mostrar os
        // números reais — é com eles que se decide se o largeHeap
        // pode sair sem risco para o Organizador; não tirar no escuro.
        if (level >= ComponentCallbacks2.TRIM_MEMORY_RUNNING_LOW) {
            if (level != ComponentCallbacks2.TRIM_MEMORY_UI_HIDDEN) {
                try {
                    if (getBridge() != null && getBridge().getWebView() != null) {
                        getBridge().getWebView().clearCache(false);
                    }
                } catch (Exception ignored) {
                }
                new Thread(this::trimRegenerableCache, "gb-cache-trim").start();
            }
            final String js = "window.__gbTrimMemory&&window.__gbTrimMemory("
                + level + "," + memorySnapshotJsObject() + ");";
            runOnUiThread(() -> {
                try {
                    if (getBridge() != null && getBridge().getWebView() != null) {
                        getBridge().getWebView().evaluateJavascript(js, null);
                    }
                } catch (Exception ignored) {
                }
            });
        }
    }

    // Fotografia da memória para o log do aplicativo (só números,
    // nenhum dado do usuário): heap Java usado agora, limite
    // normal (memoryClass) e ampliado (largeMemoryClass, o teto
    // com largeHeap ligado) e RAM livre/total do aparelho.
    private String memorySnapshotJsObject() {
        long heapUsedMb = -1L;
        long availMemMb = -1L;
        long totalMemMb = -1L;
        int memoryClassMb = -1;
        int largeMemoryClassMb = -1;
        boolean lowMemory = false;
        try {
            Runtime rt = Runtime.getRuntime();
            heapUsedMb = (rt.totalMemory() - rt.freeMemory())
                / (1024L * 1024L);
        } catch (Exception ignored) {
        }
        try {
            ActivityManager am = (ActivityManager)
                getSystemService(Context.ACTIVITY_SERVICE);
            if (am != null) {
                memoryClassMb = am.getMemoryClass();
                largeMemoryClassMb = am.getLargeMemoryClass();
                ActivityManager.MemoryInfo info =
                    new ActivityManager.MemoryInfo();
                am.getMemoryInfo(info);
                availMemMb = info.availMem / (1024L * 1024L);
                totalMemMb = info.totalMem / (1024L * 1024L);
                lowMemory = info.lowMemory;
            }
        } catch (Exception ignored) {
        }
        return "{heapUsedMb:" + heapUsedMb
            + ",memoryClassMb:" + memoryClassMb
            + ",largeMemoryClassMb:" + largeMemoryClassMb
            + ",availMemMb:" + availMemMb
            + ",totalMemMb:" + totalMemMb
            + ",lowMemory:" + lowMemory + "}";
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

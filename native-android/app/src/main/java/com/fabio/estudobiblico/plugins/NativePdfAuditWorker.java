package com.fabio.estudobiblico.plugins;

import android.content.Context;
import android.os.Process;
import android.util.Log;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.LinkedList;
import java.util.List;

/**
 * Executor nativo 100% independente do WebView para a Auditoria Off-line de PDFs.
 * - Roda em thread dedicada dentro do `AiBackgroundService` (Foreground Service + WakeLock),
 *   mantendo o processamento contínuo mesmo ao sair do aplicativo ou desligar a tela.
 * - Suporta Pausar, Retomar e Parar tanto pela notificação do Android quanto pela interface JS.
 * - Salva todos os resultados diretamente no SQLite `PdfTextCacheDb`.
 */
public class NativePdfAuditWorker {

    public interface ProgressCallback {
        void onProgress(JSObject snapshot, boolean forceNotification);
        void onFinished(JSObject snapshot, boolean stoppedByUser, String finalMessage);
    }

    public static final class AuditItem {
        public final String path;
        public final String title;
        public final boolean forceRefresh;
        public final int pageCountHint;

        public AuditItem(String path, String title, boolean forceRefresh, int pageCountHint) {
            this.path = path == null ? "" : path.trim();
            this.title = (title == null || title.trim().isEmpty()) ? this.path : title.trim();
            this.forceRefresh = forceRefresh;
            this.pageCountHint = Math.max(0, pageCountHint);
        }
    }

    private final Context appContext;
    private final Object stateLock = new Object();
    private final Object pauseMonitor = new Object();

    private Thread workerThread = null;
    private ProgressCallback activeCallback = null;

    private boolean running = false;
    private boolean paused = false;
    private volatile boolean stopRequested = false;

    private String jobTitle = "Auditoria Off-line (OCR & Orientação)";
    private int done = 0;
    private int total = 0;
    private int okCount = 0;
    private int foundLayoutFix = 0;
    private int needsLocalCount = 0;
    private int errorsCount = 0;
    private String currentTitle = "";
    private String statusMsg = "";
    private String finishReason = "";
    private long finishedAt = 0L;
    private int lastAuditUpdateSeq = 0;
    private String lastAuditUpdateJson = "";
    private final LinkedList<String> recentLogsJson = new LinkedList<>();

    public NativePdfAuditWorker(Context context) {
        this.appContext = context.getApplicationContext();
    }

    public boolean isRunning() {
        synchronized (stateLock) {
            return running;
        }
    }

    public boolean isPaused() {
        synchronized (stateLock) {
            return running && paused;
        }
    }

    public static List<AuditItem> parseItemsFromJson(JSONArray arr) {
        List<AuditItem> out = new ArrayList<>();
        if (arr == null) return out;
        for (int i = 0; i < arr.length(); i++) {
            JSONObject obj = arr.optJSONObject(i);
            if (obj == null) continue;
            String path = obj.optString("path", "").trim();
            if (path.isEmpty()) continue;
            String title = obj.optString("title", "");
            boolean force = obj.optBoolean("forceRefresh", false);
            int pageHint = obj.optInt("pageCount", 0);
            out.add(new AuditItem(path, title, force, pageHint));
        }
        return out;
    }

    public boolean start(String title, List<AuditItem> queue, ProgressCallback callback) {
        if (queue == null || queue.isEmpty()) return false;

        synchronized (stateLock) {
            if (running) return false;
            running = true;
            paused = false;
            stopRequested = false;
            activeCallback = callback;
            jobTitle = (title != null && !title.trim().isEmpty())
                ? title.trim()
                : "Auditoria Off-line (OCR & Orientação)";
            done = 0;
            total = queue.size();
            okCount = 0;
            foundLayoutFix = 0;
            needsLocalCount = 0;
            errorsCount = 0;
            currentTitle = "";
            statusMsg = "Iniciando auditoria off-line nativa (0 tokens IA)...";
            finishReason = "";
            finishedAt = 0L;
            recentLogsJson.clear();
        }

        final List<AuditItem> localQueue = new ArrayList<>(queue);
        Thread t = new Thread(() -> executeLoop(localQueue), "NativePdfAuditWorker");
        t.setDaemon(true);
        synchronized (stateLock) {
            workerThread = t;
        }
        t.start();
        return true;
    }

    public boolean pause() {
        ProgressCallback cb;
        JSObject snap;
        synchronized (stateLock) {
            if (!running || paused || stopRequested) return false;
            paused = true;
            statusMsg = "Auditoria off-line pausada.";
            cb = activeCallback;
            snap = buildSnapshotLocked();
        }
        if (cb != null) cb.onProgress(snap, true);
        return true;
    }

    public boolean resume() {
        ProgressCallback cb;
        JSObject snap;
        synchronized (stateLock) {
            if (!running || !paused || stopRequested) return false;
            paused = false;
            statusMsg = "Retomando auditoria off-line...";
            cb = activeCallback;
            snap = buildSnapshotLocked();
        }
        synchronized (pauseMonitor) {
            pauseMonitor.notifyAll();
        }
        if (cb != null) cb.onProgress(snap, true);
        return true;
    }

    public boolean stop() {
        Thread toInterrupt;
        synchronized (stateLock) {
            if (!running) return false;
            stopRequested = true;
            paused = false;
            statusMsg = "Interrompendo auditoria off-line...";
            toInterrupt = workerThread;
        }
        synchronized (pauseMonitor) {
            pauseMonitor.notifyAll();
        }
        // Cancelamento cooperativo primeiro: a flag faz o laço parar
        // entre livros sem interromper I/O no meio (interrupt imediato
        // gerava ClosedByInterruptException no PdfTextCacheDb/PDFBox).
        // Só se o livro atual não sair em 3s é que interrompe.
        if (toInterrupt != null) {
            final Thread stuck = toInterrupt;
            Thread grace = new Thread(() -> {
                try {
                    Thread.sleep(3000L);
                } catch (InterruptedException ignored) {
                    return;
                }
                synchronized (stateLock) {
                    if (!running || !stopRequested || workerThread != stuck) return;
                }
                try { stuck.interrupt(); } catch (Exception ignored) {}
            }, "NativePdfAuditStopGrace");
            grace.setDaemon(true);
            grace.start();
        }
        return true;
    }

    public JSObject getSnapshot() {
        synchronized (stateLock) {
            return buildSnapshotLocked();
        }
    }

    private void executeLoop(List<AuditItem> queue) {
        int prevPrio = Process.THREAD_PRIORITY_DEFAULT;
        try {
            prevPrio = Process.getThreadPriority(Process.myTid());
            Process.setThreadPriority(Process.THREAD_PRIORITY_BACKGROUND);
        } catch (Exception ignored) {
        }

        PdfTextCacheDb cacheDb = null;
        PdfGeometryAndSpreadEngine geoEngine = null;
        String fatalErr = "";

        try {
            cacheDb = new PdfTextCacheDb(appContext);
            geoEngine = new PdfGeometryAndSpreadEngine(appContext, cacheDb);

            emitProgress(true);

            final int qSize = queue.size();
            for (int i = 0; i < qSize; i++) {
                if (!waitWhilePausedAndCheckContinue()) {
                    break;
                }

                AuditItem item = queue.get(i);
                synchronized (stateLock) {
                    currentTitle = item.title;
                    statusMsg = "Verificando " + (i + 1) + "/" + qSize + " (etapas 1-3: folha girada, duplas, OCR nativo • 0 tokens)...";
                }
                emitProgress(i == 0);

                try {
                    JSObject res = geoEngine.auditPdfOffline(item.path, item.forceRefresh);
                    String st = res != null ? res.optString("ocrStatus", "unknown") : "unknown";
                    boolean needsRot = res != null && res.optBoolean("needsRotation", false);
                    boolean hasSpread = res != null && res.optBoolean("hasSpreadPages", false);
                    int spreadCnt = res != null ? res.optInt("spreadPagesCount", 0) : 0;
                    int rotCnt = res != null ? res.optInt("rotatedPagesCount", 0) : 0;
                    int normalSpreadCnt = res != null ? res.optInt("normalSpreadPagesCount", 0) : 0;
                    int rotatedSpreadCnt = res != null ? res.optInt("rotatedSpreadPagesCount", 0) : 0;
                    int singleVerticalCnt = res != null ? res.optInt("singleVerticalPagesCount", 0) : 0;
                    int uncertainSpreadCnt = res != null ? res.optInt("uncertainSpreadPagesCount", 0) : 0;
                    int failedPages = res != null ? res.optInt("failedPages", 0) : 0;
                    int pageCount = res != null ? res.optInt("pageCount", item.pageCountHint) : item.pageCountHint;
                    String note = res != null ? res.optString("note", "") : "";

                    String detail = buildLogDetail(st, normalSpreadCnt, rotatedSpreadCnt,
                        singleVerticalCnt, uncertainSpreadCnt);
                    JSObject updateObj = buildAuditUpdateObj(
                        item.path, st, hasSpread, spreadCnt, needsRot, rotCnt, true, failedPages, pageCount, note,
                        normalSpreadCnt, rotatedSpreadCnt, singleVerticalCnt, uncertainSpreadCnt
                    );

                    synchronized (stateLock) {
                        okCount++;
                        if ("needs_local".equals(st)) needsLocalCount++;
                        if (hasSpread || uncertainSpreadCnt > 0) foundLayoutFix++;
                        done = i + 1;
                        statusMsg = okCount + " verificado(s) • " + foundLayoutFix + " com folha dupla/dúvida • " + needsLocalCount + " p/ correção local";
                        lastAuditUpdateSeq++;
                        lastAuditUpdateJson = updateObj.toString();
                        pushLogLocked(!"needs_local".equals(st), item.title, detail);
                    }
                } catch (Throwable itemErr) {
                    boolean isOom = itemErr instanceof OutOfMemoryError;
                    if (isOom) {
                        System.gc();
                    }
                    String errMsg = isOom
                        ? "PDF muito grande/complexo (memória insuficiente)"
                        : friendlyError(itemErr,
                            "Não foi possível verificar este PDF; ele foi encaminhado para a correção local.");
                    String errNote = "Erro na verificação off-line: " + errMsg;

                    try {
                        geoEngine.markPdfAuditStatus(item.path, "needs_local", errNote, false, true);
                    } catch (Exception ignored) {
                    }

                    JSObject updateObj = buildAuditUpdateObj(
                        item.path, "needs_local", false, 0, false, 0, true, 0, item.pageCountHint, errNote,
                        0, 0, 0, 0
                    );

                    synchronized (stateLock) {
                        errorsCount++;
                        needsLocalCount++;
                        done = i + 1;
                        statusMsg = okCount + " verificado(s) • " + foundLayoutFix + " com folha dupla/dúvida • " + needsLocalCount + " p/ correção local";
                        lastAuditUpdateSeq++;
                        lastAuditUpdateJson = updateObj.toString();
                        pushLogLocked(false, item.title, "Encaminhado p/ correção local (erro): " + errMsg);
                    }
                }

                if ((i + 1) % 40 == 0) {
                    System.gc();
                }

                emitProgress(false);
            }
        } catch (Throwable fatal) {
            fatalErr = friendlyError(fatal,
                "A auditoria off-line parou por um erro inesperado. Os livros já verificados foram mantidos; tente de novo.");
        } finally {
            if (geoEngine != null) {
                try { geoEngine.close(); } catch (Exception ignored) {}
            }
            if (cacheDb != null) {
                try { cacheDb.close(); } catch (Exception ignored) {}
            }
            try {
                Process.setThreadPriority(prevPrio);
            } catch (Exception ignored) {
            }

            ProgressCallback cb;
            JSObject finalSnap;
            boolean wasStopped;
            String finalMsg;

            synchronized (stateLock) {
                wasStopped = stopRequested;
                if (!fatalErr.isEmpty()) {
                    finalMsg = fatalErr;
                    finishReason = "error";
                } else if (wasStopped) {
                    finalMsg = "Auditoria parada em " + done + "/" + total + ".";
                    finishReason = "stopped";
                } else {
                    finalMsg = "Auditoria off-line concluída: " + okCount + " PDF(s) analisados, " +
                        foundLayoutFix + " com folha dupla/dúvida, " + needsLocalCount + " p/ correção local (0 tokens, sem IA).";
                    finishReason = "completed";
                }
                running = false;
                paused = false;
                currentTitle = "";
                statusMsg = finalMsg;
                finishedAt = System.currentTimeMillis();
                workerThread = null;
                cb = activeCallback;
                activeCallback = null;
                finalSnap = buildSnapshotLocked();
            }

            if (cb != null) {
                cb.onFinished(finalSnap, wasStopped, finalMsg);
            }
        }
    }

    private boolean waitWhilePausedAndCheckContinue() {
        while (true) {
            boolean shouldWait;
            synchronized (stateLock) {
                if (stopRequested) return false;
                shouldWait = paused;
            }
            if (!shouldWait) return true;
            synchronized (pauseMonitor) {
                try {
                    pauseMonitor.wait(1000L);
                } catch (InterruptedException ie) {
                    if (stopRequested) return false;
                }
            }
        }
    }

    private void emitProgress(boolean forceNotif) {
        ProgressCallback cb;
        JSObject snap;
        synchronized (stateLock) {
            cb = activeCallback;
            snap = buildSnapshotLocked();
        }
        if (cb != null) {
            cb.onProgress(snap, forceNotif);
        }
    }

    private void pushLogLocked(boolean ok, String title, String detail) {
        String safeTitle = title == null ? "" : title;
        String safeDetail = detail == null ? "" : detail;
        String text = (ok ? "✓ " : "✗ ") + safeTitle + (safeDetail.isEmpty() ? "" : (": " + safeDetail));
        JSObject lg = new JSObject();
        lg.put("ok", ok);
        lg.put("err", !ok);
        lg.put("title", safeTitle);
        lg.put("detail", safeDetail);
        lg.put("text", text);
        recentLogsJson.addFirst(lg.toString());
        while (recentLogsJson.size() > 30) {
            recentLogsJson.removeLast();
        }
    }

    private static String buildLogDetail(
        String st,
        int normalSpreadCnt,
        int rotatedSpreadCnt,
        int singleVerticalCnt,
        int uncertainSpreadCnt
    ) {
        String base;
        if ("digital".equals(st)) base = "Digital OK";
        else if ("ocr_cached".equals(st)) base = "OCR Local OK";
        else if ("needs_ocr".equals(st)) base = "Precisa OCR";
        else if ("needs_local".equals(st)) base = "Correção local";
        else base = st;

        StringBuilder sb = new StringBuilder(base);
        if (rotatedSpreadCnt > 0) {
            sb.append(" • Etapa 1: ").append(rotatedSpreadCnt).append(" folha(s) dupla(s) girada(s)");
        }
        if (normalSpreadCnt > 0) {
            sb.append(" • Etapa 2: ").append(normalSpreadCnt).append(" folha(s) dupla(s) deitada(s)");
        }
        if (uncertainSpreadCnt > 0) {
            sb.append(" • ").append(uncertainSpreadCnt).append(" folha(s) duvidosa(s) sem cortar");
        }
        if (singleVerticalCnt > 0) {
            sb.append(" • ").append(singleVerticalCnt).append(" pág. simples vertical(is) sem virar");
        }
        return sb.toString();
    }

    private static JSObject buildAuditUpdateObj(
        String path,
        String ocrStatus,
        boolean hasSpreadPages,
        int spreadPagesCount,
        boolean needsRotation,
        int rotatedPagesCount,
        boolean rotationChecked,
        int failedPages,
        int pageCount,
        String note,
        int normalSpreadPagesCount,
        int rotatedSpreadPagesCount,
        int singleVerticalPagesCount,
        int uncertainSpreadPagesCount
    ) {
        JSObject obj = new JSObject();
        obj.put("path", path == null ? "" : path);
        obj.put("ocrStatus", ocrStatus == null ? "unchecked" : ocrStatus);
        obj.put("hasSpreadPages", hasSpreadPages);
        obj.put("spreadPagesCount", spreadPagesCount);
        obj.put("needsRotation", needsRotation);
        obj.put("rotatedPagesCount", rotatedPagesCount);
        obj.put("rotationChecked", rotationChecked);
        obj.put("layoutAuditVersion", PdfTextCacheDb.CURRENT_LAYOUT_AUDIT_VERSION);
        obj.put("layoutChecked", true);
        obj.put("normalSpreadPagesCount", normalSpreadPagesCount);
        obj.put("rotatedSpreadPagesCount", rotatedSpreadPagesCount);
        obj.put("singleVerticalPagesCount", singleVerticalPagesCount);
        obj.put("uncertainSpreadPagesCount", uncertainSpreadPagesCount);
        obj.put("failedPages", failedPages);
        obj.put("pageCount", pageCount);
        obj.put("note", note == null ? "" : note);
        return obj;
    }

    private JSObject buildSnapshotLocked() {
        JSObject snap = new JSObject();
        snap.put("running", running);
        snap.put("paused", paused);
        snap.put("mode", running ? "audit" : "");
        snap.put("title", jobTitle);
        snap.put("done", done);
        snap.put("target", total);
        snap.put("total", total);
        snap.put("ok", okCount);
        snap.put("foundLayoutFix", foundLayoutFix);
        snap.put("needsLocalCount", needsLocalCount);
        snap.put("needsAiCount", needsLocalCount); // compatibilidade com a UI atual
        snap.put("errors", errorsCount);
        snap.put("currentTitle", currentTitle);
        snap.put("statusMsg", statusMsg);
        snap.put("finishReason", finishReason);
        snap.put("finishedAt", finishedAt);
        snap.put("lastAuditUpdateSeq", lastAuditUpdateSeq);

        if (lastAuditUpdateJson != null && !lastAuditUpdateJson.isEmpty()) {
            try {
                snap.put("lastAuditUpdate", new JSObject(lastAuditUpdateJson));
            } catch (Exception ignored) {
            }
        }

        JSArray logsArr = new JSArray();
        for (String lgStr : recentLogsJson) {
            try {
                logsArr.put(new JSObject(lgStr));
            } catch (Exception ignored) {
            }
        }
        snap.put("recentLogs", logsArr);
        return snap;
    }
    // Erro para a tela sempre em pt-BR: mensagem nossa conhecida passa,
    // exceção técnica crua vai só para o log.
    private static String friendlyError(Throwable e, String fallbackPtBr) {
        String m = e == null ? null : e.getMessage();
        if (m != null) {
            String t = m.trim();
            String[] prefixes = {
                "PDF ", "Arquivo PDF", "Não foi possível", "Tempo limite",
                "Falha ", "Erro ", "Nenhum ", "Nenhuma ", "Página ",
                "PDF muito grande", "PDF protegido", "PDF sem páginas"
            };
            for (String prefix : prefixes) {
                if (t.startsWith(prefix)) return t;
            }
        }
        Log.e("NativePdfAudit", fallbackPtBr + " [detalhe técnico: " + e + "]", e);
        return fallbackPtBr;
    }

}

// FIM NativePdfAuditWorker.java

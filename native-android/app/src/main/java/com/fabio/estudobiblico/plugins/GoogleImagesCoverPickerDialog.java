package com.fabio.estudobiblico.plugins;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.AlertDialog;
import android.app.Dialog;
import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Color;
import android.net.Uri;
import android.util.Base64;
import android.view.Gravity;
import android.view.ViewGroup;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebResourceRequest;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.concurrent.ExecutorService;

/**
 * Seletor interativo de capas via Google Imagens (WebView nativo).
 * - Abre a busca do Google Imagens com o título do livro.
 * - Ao tocar em qualquer imagem, pergunta se o usuário deseja usá-la como capa.
 * - Baixa/decodifica a imagem escolhida, redimensiona para até `maxWidth` px e salva em JPEG.
 */
public class GoogleImagesCoverPickerDialog {

    public interface Callback {
        void onCoverSaved(String coverPath);
        void onCancelled();
        void onError(String message);
    }

    private static final String INJECT_JS =
        "(function(){" +
        "if(window.__ebCoverPickerInstalled) return;" +
        "window.__ebCoverPickerInstalled = true;" +
        "document.addEventListener('click', function(ev){" +
        "  try {" +
        "    var el = ev.target;" +
        "    var img = (el && el.tagName === 'IMG') ? el : (el && el.closest ? el.closest('img') : null);" +
        "    if(!img && el && el.closest){" +
        "      var box = el.closest('div, a');" +
        "      if(box) img = box.querySelector('img');" +
        "    }" +
        "    if(!img) return;" +
        "    var w = img.naturalWidth || img.width || 0;" +
        "    var h = img.naturalHeight || img.height || 0;" +
        "    if(w < 60 && h < 60) return;" +
        "    var src = img.getAttribute('data-iurl') || img.getAttribute('data-src') || img.currentSrc || img.src || '';" +
        "    if(!src || src.indexOf('gstatic.com/images/branding') >= 0 || src.indexOf('googlelogo') >= 0) return;" +
        "    ev.preventDefault();" +
        "    ev.stopPropagation();" +
        "    if(window.EbCoverBridge && window.EbCoverBridge.onImageTapped){" +
        "      window.EbCoverBridge.onImageTapped(src);" +
        "    }" +
        "  } catch(e){}" +
        "}, true);" +
        "})();";

    @SuppressLint({"SetJavaScriptEnabled", "AddJavascriptInterface"})
    public static void show(
        final Activity activity,
        final ExecutorService ioExecutor,
        final long bookId,
        final String bookTitle,
        final String bookAuthor,
        final int maxWidth,
        final Callback callback
    ) {
        if (activity == null || activity.isFinishing()) {
            if (callback != null) callback.onError("Tela do aplicativo indisponível.");
            return;
        }

        activity.runOnUiThread(() -> {
            final Dialog dialog = new Dialog(activity, android.R.style.Theme_DeviceDefault_Light_NoActionBar_Fullscreen);
            final boolean[] finished = { false };

            LinearLayout root = new LinearLayout(activity);
            root.setOrientation(LinearLayout.VERTICAL);
            root.setLayoutParams(new ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            ));

            // Barra superior do navegador de capas
            LinearLayout topBar = new LinearLayout(activity);
            topBar.setOrientation(LinearLayout.HORIZONTAL);
            topBar.setGravity(Gravity.CENTER_VERTICAL);
            topBar.setBackgroundColor(Color.parseColor("#1f2937"));
            int padH = dp(activity, 12);
            int padV = dp(activity, 8);
            topBar.setPadding(padH, padV, padH, padV);

            TextView titleTv = new TextView(activity);
            titleTv.setText("Toque na imagem para usar como capa");
            titleTv.setTextColor(Color.WHITE);
            titleTv.setTextSize(14f);
            LinearLayout.LayoutParams titleLp = new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f);
            titleTv.setLayoutParams(titleLp);

            Button closeBtn = new Button(activity);
            closeBtn.setText("Fechar");
            closeBtn.setAllCaps(false);
            closeBtn.setOnClickListener(v -> {
                if (!finished[0]) {
                    finished[0] = true;
                    dialog.dismiss();
                    if (callback != null) callback.onCancelled();
                }
            });

            topBar.addView(titleTv);
            topBar.addView(closeBtn);
            root.addView(topBar, new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT
            ));

            final WebView webView = new WebView(activity);
            WebSettings ws = webView.getSettings();
            ws.setJavaScriptEnabled(true);
            ws.setDomStorageEnabled(true);
            ws.setLoadWithOverviewMode(true);
            ws.setUseWideViewPort(true);
            ws.setBuiltInZoomControls(true);
            ws.setDisplayZoomControls(false);

            webView.addJavascriptInterface(new Object() {
                @JavascriptInterface
                public void onImageTapped(final String imageUrl) {
                    if (imageUrl == null || imageUrl.trim().isEmpty()) return;
                    activity.runOnUiThread(() -> {
                        if (finished[0] || activity.isFinishing()) return;
                        new AlertDialog.Builder(activity)
                            .setTitle("Usar esta imagem como capa?")
                            .setMessage("Deseja salvar a imagem selecionada como capa de \"" + safeText(bookTitle) + "\"?")
                            .setPositiveButton("Sim, usar como capa", (d, which) -> {
                                Toast.makeText(activity, "Salvando capa...", Toast.LENGTH_SHORT).show();
                                ioExecutor.execute(() -> {
                                    try {
                                        String savedPath = downloadAndSaveCover(
                                            activity.getApplicationContext(),
                                            bookId,
                                            imageUrl.trim(),
                                            Math.max(320, Math.min(800, maxWidth))
                                        );
                                        activity.runOnUiThread(() -> {
                                            if (!finished[0]) {
                                                finished[0] = true;
                                                dialog.dismiss();
                                                if (callback != null) callback.onCoverSaved(savedPath);
                                            }
                                        });
                                    } catch (Exception ex) {
                                        final String err = ex.getMessage() != null ? ex.getMessage() : "Falha ao baixar imagem.";
                                        activity.runOnUiThread(() ->
                                            Toast.makeText(activity, "Erro: " + err + " (tente outra imagem)", Toast.LENGTH_LONG).show()
                                        );
                                    }
                                });
                            })
                            .setNegativeButton("Cancelar", null)
                            .show();
                    });
                }
            }, "EbCoverBridge");

            webView.setWebChromeClient(new WebChromeClient());
            webView.setWebViewClient(new WebViewClient() {
                @Override
                public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                    // A ponte EbCoverBridge só pode existir em página do
                    // Google: qualquer navegação para outro domínio é
                    // bloqueada aqui, nunca carrega com a ponte ativa.
                    String target = request != null && request.getUrl() != null
                        ? request.getUrl().toString() : "";
                    return !isGoogleSearchUrl(target);
                }

                @Override
                public void onPageFinished(WebView view, String url) {
                    super.onPageFinished(view, url);
                    if (isGoogleSearchUrl(url)) {
                        view.evaluateJavascript(INJECT_JS, null);
                    }
                }
            });

            root.addView(webView, new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                0,
                1f
            ));

            dialog.setContentView(root);
            dialog.setOnCancelListener(d -> {
                if (!finished[0]) {
                    finished[0] = true;
                    if (callback != null) callback.onCancelled();
                }
            });
            dialog.setOnDismissListener(d -> {
                try {
                    webView.stopLoading();
                    webView.destroy();
                } catch (Exception ignored) {}
            });

            String query = buildSearchQuery(bookTitle, bookAuthor);
            String searchUrl = "https://www.google.com/search?tbm=isch&q=" + Uri.encode(query);
            webView.loadUrl(searchUrl);
            dialog.show();
        });
    }

    private static String buildSearchQuery(String title, String author) {
        String t = safeText(title);
        String a = safeText(author);
        if (!a.isEmpty() && !t.toLowerCase().contains(a.toLowerCase())) {
            return "capa livro " + t + " " + a;
        }
        return "capa livro " + t;
    }

    private static String safeText(String s) {
        return s == null ? "" : s.trim();
    }

    private static int dp(Context ctx, int value) {
        return Math.round(value * ctx.getResources().getDisplayMetrics().density);
    }

    private static boolean isGoogleSearchUrl(String url) {
        if (url == null) return false;
        try {
            Uri uri = Uri.parse(url);
            String host = uri.getHost();
            if (host == null || !"https".equalsIgnoreCase(uri.getScheme())) return false;
            String h = host.toLowerCase(java.util.Locale.US);
            return h.equals("google.com") || h.endsWith(".google.com");
        } catch (Exception e) {
            return false;
        }
    }

    // Teto de bytes da imagem de capa: acima disso é recusada antes de
    // decodificar, para uma imagem gigante não derrubar o aplicativo.
    private static final int MAX_COVER_BYTES = 12 * 1024 * 1024;
    private static final int MAX_DECODE_PX = 1200;

    private static Bitmap decodeCoverBytes(byte[] bytes) {
        BitmapFactory.Options bounds = new BitmapFactory.Options();
        bounds.inJustDecodeBounds = true;
        BitmapFactory.decodeByteArray(bytes, 0, bytes.length, bounds);
        if (bounds.outWidth <= 0 || bounds.outHeight <= 0) return null;
        int sample = 1;
        while (bounds.outWidth / (sample * 2) >= MAX_DECODE_PX
                || bounds.outHeight / (sample * 2) >= MAX_DECODE_PX) {
            sample *= 2;
        }
        BitmapFactory.Options opts = new BitmapFactory.Options();
        opts.inSampleSize = sample;
        return BitmapFactory.decodeByteArray(bytes, 0, bytes.length, opts);
    }

    private static String downloadAndSaveCover(Context ctx, long bookId, String imageUrl, int maxWidth) throws Exception {
        Bitmap bmp;
        if (imageUrl.startsWith("data:image/")) {
            int comma = imageUrl.indexOf(',');
            if (comma < 0) throw new IllegalArgumentException("Imagem inválida. Tente outra imagem.");
            byte[] decoded = Base64.decode(imageUrl.substring(comma + 1), Base64.DEFAULT);
            if (decoded.length > MAX_COVER_BYTES) {
                throw new IllegalStateException("Imagem grande demais para capa. Tente outra imagem.");
            }
            bmp = decodeCoverBytes(decoded);
        } else {
            URL target = new URL(imageUrl);
            String protocol = target.getProtocol();
            if (!"https".equalsIgnoreCase(protocol) && !"http".equalsIgnoreCase(protocol)) {
                throw new IllegalArgumentException("Endereço de imagem não permitido. Tente outra imagem.");
            }
            HttpURLConnection conn = (HttpURLConnection) target.openConnection();
            try {
                conn.setConnectTimeout(12000);
                conn.setReadTimeout(15000);
                conn.setInstanceFollowRedirects(true);
                conn.setRequestProperty("User-Agent", "Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 Chrome/120.0 Mobile Safari/537.36");
                int code = conn.getResponseCode();
                if (code < 200 || code >= 300) {
                    throw new IllegalStateException("Não foi possível baixar esta imagem (servidor respondeu " + code + "). Tente outra imagem.");
                }
                ByteArrayOutputStream buffer = new ByteArrayOutputStream();
                try (InputStream is = conn.getInputStream()) {
                    byte[] chunk = new byte[32 * 1024];
                    int read;
                    while ((read = is.read(chunk)) > 0) {
                        if (buffer.size() + read > MAX_COVER_BYTES) {
                            throw new IllegalStateException("Imagem grande demais para capa. Tente outra imagem.");
                        }
                        buffer.write(chunk, 0, read);
                    }
                }
                bmp = decodeCoverBytes(buffer.toByteArray());
            } finally {
                // Fecha sempre, inclusive em HTTP não-2xx.
                conn.disconnect();
            }
        }

        if (bmp == null || bmp.getWidth() < 30 || bmp.getHeight() < 30) {
            if (bmp != null) bmp.recycle();
            throw new IllegalStateException("Não foi possível decodificar esta imagem. Tente outra imagem.");
        }

        Bitmap finalBmp = bmp;
        if (bmp.getWidth() > maxWidth) {
            int targetH = Math.max(1, Math.round((float) bmp.getHeight() * maxWidth / bmp.getWidth()));
            finalBmp = Bitmap.createScaledBitmap(bmp, maxWidth, targetH, true);
            if (finalBmp != bmp) bmp.recycle();
        }

        File coversDir = new File(ctx.getFilesDir(), "library_covers");
        if (!coversDir.exists()) coversDir.mkdirs();

        String fileName = (bookId > 0 ? ("book_" + bookId) : ("book_" + System.currentTimeMillis()))
            + "_" + System.currentTimeMillis() + ".jpg";
        File outFile = new File(coversDir, fileName);

        try (FileOutputStream fos = new FileOutputStream(outFile)) {
            finalBmp.compress(Bitmap.CompressFormat.JPEG, 90, fos);
            fos.flush();
        } finally {
            finalBmp.recycle();
        }

        return outFile.getAbsolutePath();
    }
}

// FIM GoogleImagesCoverPickerDialog.java

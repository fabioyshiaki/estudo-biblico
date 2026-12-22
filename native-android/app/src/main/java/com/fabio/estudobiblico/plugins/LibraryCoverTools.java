package com.fabio.estudobiblico.plugins;

import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.pdf.PdfRenderer;
import android.os.ParcelFileDescriptor;

import com.getcapacitor.JSObject;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Comparator;
import java.util.List;
import java.util.Locale;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * Ferramentas nativas de Capas da Biblioteca (v1.0):
 * - Renderização de capas em alta definição (até 640px, JPEG 90) com cache separado em disco.
 * - Análise visual off-line da 1ª página do PDF para identificar:
 *   • pdf_visual_cover (capa ilustrada/colorida no PDF)
 *   • text_only_doc (documento de texto sem capa — folha branca com linhas de texto)
 *   • blank_cover (página em branco / sem capa)
 * - Extração definitiva da capa do PDF para armazenamento interno (`filesDir/library_covers`).
 * - Busca e download automático de capas da Internet (Google Books + Open Library) via
 *   HttpURLConnection nativo (sem bloqueio CORS do WebView).
 */
public final class LibraryCoverTools {

    private static final long HQ_COVER_CACHE_MAX_BYTES = 240L * 1024L * 1024L; // 240 MB
    private static final int TRIM_EVERY_N_WRITES = 45;
    private static final int CONNECT_TIMEOUT_MS = 8500;
    private static final int READ_TIMEOUT_MS = 11000;
    private static final int MAX_DOWNLOAD_BYTES = 6 * 1024 * 1024;

    private static final AtomicInteger hqWriteCounter = new AtomicInteger(0);

    private LibraryCoverTools() {}

    private static File getHqCacheDir(Context ctx) {
        if (ctx == null) return null;
        File base = ctx.getApplicationContext().getCacheDir();
        if (base == null) return null;
        File dir = new File(base, "lib_covers_hq");
        if (!dir.exists()) dir.mkdirs();
        return dir;
    }

    private static File getPersistentCoversDir(Context ctx) {
        if (ctx == null) return null;
        File base = ctx.getApplicationContext().getFilesDir();
        if (base == null) return null;
        File dir = new File(base, "library_covers");
        if (!dir.exists()) dir.mkdirs();
        return dir;
    }

    private static String sha1Hex(String raw) {
        try {
            MessageDigest md = MessageDigest.getInstance("SHA-1");
            byte[] dig = md.digest(raw.getBytes(StandardCharsets.UTF_8));
            StringBuilder sb = new StringBuilder(dig.length * 2);
            for (byte b : dig) {
                sb.append(Character.forDigit((b >> 4) & 0xF, 16));
                sb.append(Character.forDigit(b & 0xF, 16));
            }
            return sb.toString();
        } catch (Exception e) {
            return Integer.toHexString(raw.hashCode());
        }
    }

    private static boolean writeJpegAtomically(Bitmap bmp, int quality, File target) {
        if (bmp == null || target == null) return false;
        File parent = target.getParentFile();
        if (parent != null && !parent.exists()) parent.mkdirs();
        File tmp = new File(parent, target.getName() + "." + Thread.currentThread().getId() + ".tmp");
        try (FileOutputStream fos = new FileOutputStream(tmp)) {
            boolean ok = bmp.compress(Bitmap.CompressFormat.JPEG, quality, fos);
            fos.flush();
            if (!ok) {
                tmp.delete();
                return false;
            }
        } catch (Exception e) {
            tmp.delete();
            return false;
        }
        if (target.exists()) target.delete();
        if (!tmp.renameTo(target)) {
            tmp.delete();
            return false;
        }
        return target.exists() && target.length() > 150;
    }

    private static void trimDirLru(File dir, long maxBytes) {
        if (dir == null || !dir.exists() || !dir.isDirectory()) return;
        File[] files = dir.listFiles();
        if (files == null || files.length == 0) return;

        long total = 0L;
        for (File f : files) {
            if (f != null && f.isFile()) total += f.length();
        }
        if (total <= maxBytes) return;

        Arrays.sort(files, new Comparator<File>() {
            @Override
            public int compare(File a, File b) {
                return Long.compare(a.lastModified(), b.lastModified());
            }
        });

        long targetBytes = (long) (maxBytes * 0.80d);
        for (File f : files) {
            if (total <= targetBytes) break;
            if (f == null || !f.isFile()) continue;
            long len = f.length();
            if (f.delete()) total -= len;
        }
    }

    private static Bitmap scaleBitmapCrisp(Bitmap src, int maxW) {
        if (src == null) return null;
        if (maxW <= 0 || src.getWidth() <= maxW) return src;
        int newH = Math.max(1, Math.round(src.getHeight() * ((float) maxW / (float) src.getWidth())));
        Bitmap scaled = Bitmap.createScaledBitmap(src, maxW, newH, true);
        if (scaled != src) src.recycle();
        return scaled;
    }

    private static Bitmap decodeFileToBitmap(File file, int maxW) {
        try {
            BitmapFactory.Options opts = new BitmapFactory.Options();
            opts.inJustDecodeBounds = true;
            BitmapFactory.decodeFile(file.getAbsolutePath(), opts);
            if (opts.outWidth <= 0 || opts.outHeight <= 0) return null;
            int sample = 1;
            while ((opts.outWidth / sample) > maxW * 2) sample *= 2;
            opts.inSampleSize = sample;
            opts.inJustDecodeBounds = false;
            Bitmap bmp = BitmapFactory.decodeFile(file.getAbsolutePath(), opts);
            return scaleBitmapCrisp(bmp, maxW);
        } catch (Exception e) {
            return null;
        }
    }

    private static Bitmap renderPdfFirstPageBitmap(File pdfFile, int targetW) {
        if (pdfFile == null || !pdfFile.exists() || !pdfFile.isFile()) return null;
        ParcelFileDescriptor pfd = null;
        PdfRenderer renderer = null;
        PdfRenderer.Page page = null;
        try {
            pfd = ParcelFileDescriptor.open(pdfFile, ParcelFileDescriptor.MODE_READ_ONLY);
            renderer = new PdfRenderer(pfd);
            if (renderer.getPageCount() <= 0) return null;
            page = renderer.openPage(0);
            int ptW = Math.max(1, page.getWidth());
            int ptH = Math.max(1, page.getHeight());
            float scale = (float) targetW / (float) ptW;
            int bmpW = Math.max(1, Math.round(ptW * scale));
            int bmpH = Math.max(1, Math.min(Math.round(targetW * 1.95f), Math.round(ptH * scale)));
            Bitmap bmp = Bitmap.createBitmap(bmpW, bmpH, Bitmap.Config.ARGB_8888);
            Canvas c = new Canvas(bmp);
            c.drawColor(Color.WHITE);
            page.render(bmp, null, null, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY);
            return bmp;
        } catch (Exception e) {
            return null;
        } finally {
            if (page != null) try { page.close(); } catch (Exception ignored) {}
            if (renderer != null) try { renderer.close(); } catch (Exception ignored) {}
            if (pfd != null) try { pfd.close(); } catch (Exception ignored) {}
        }
    }

    private static void cleanupOldSavedCoversForBook(File coversDir, long bookId, String keepFileName) {
        if (coversDir == null || bookId <= 0) return;
        String prefix = "book_" + bookId + "_";
        File[] list = coversDir.listFiles();
        if (list == null) return;
        for (File f : list) {
            if (f == null || !f.isFile()) continue;
            String n = f.getName();
            if (n.startsWith(prefix) && !n.equals(keepFileName)) {
                f.delete();
            }
        }
    }

    /**
     * "Limpar cache de capas" não apaga mais capa nenhuma (ordem do Fabio,
     * 21/12/2026: banco de capas salvo no aplicativo). O cache antigo em
     * disco continua no lugar e é importado para o banco quando a capa é
     * pedida; a limpeza de leitura/páginas continua no motor PDF/EPUB.
     */
    public static void clearHqCoverCache(Context ctx) {
        // Intencionalmente sem exclusão: capas salvas ficam.
    }

    private static JSObject coverStoreResult(CoverStoreDb.Entry entry, boolean preferFile, boolean cached) {
        if (entry == null || entry.file == null) return null;
        JSObject out = new JSObject();
        out.put("ok", true);
        out.put("cached", cached);
        out.put("coverStore", true);
        if (preferFile) {
            out.put("filePath", entry.file.getAbsolutePath());
            return out;
        }
        String dataUrl = CoverStoreDb.fileToDataUrl(entry.file);
        if (dataUrl.isEmpty()) return null;
        out.put("dataUrl", dataUrl);
        return out;
    }

    // =========================================================================
    // 1. RENDERIZAÇÃO DE CAPA EM ALTA QUALIDADE (ATÉ 640PX, JPEG 90)
    // =========================================================================

    public static JSObject renderHighQualityCover(
        Context ctx,
        EpubPdfEngine fallbackEngine,
        String rawBookPath,
        String format,
        String savedCoverPath,
        int maxWidth,
        boolean preferFile
    ) {
        int targetW = Math.max(160, Math.min(640, maxWidth <= 0 ? 400 : maxWidth));
        String fmt = format == null ? "" : format.toLowerCase(Locale.ROOT).trim();

        File covFile = (savedCoverPath != null && !savedCoverPath.trim().isEmpty())
            ? LibraryCatalogDb.resolveReadableFile(savedCoverPath)
            : null;
        boolean hasSavedCover = covFile != null && covFile.exists() && covFile.isFile() && covFile.length() > 150;

        File bookFile = LibraryCatalogDb.resolveReadableFile(rawBookPath);
        boolean bookExists = bookFile != null && bookFile.exists() && bookFile.isFile();
        int canonicalW = CoverStoreDb.canonicalWidth(targetW);

        // Banco de capas compartilhado (Biblioteca + Explorador): capa já
        // salva volta direto, sem decodificar o livro de novo.
        if (bookExists) {
            CoverStoreDb.Entry saved = CoverStoreDb.find(
                ctx, bookFile, hasSavedCover ? covFile : null, targetW, false);
            JSObject hit = coverStoreResult(saved, preferFile, true);
            if (hit != null) return hit;
        }

        // Se for EPUB sem capa customizada salva, delega ao EpubPdfEngine,
        // que também consulta/grava no mesmo banco de capas.
        if (!hasSavedCover && "epub".equals(fmt) && fallbackEngine != null) {
            return fallbackEngine.renderCoverThumbnail(rawBookPath, fmt, savedCoverPath, Math.min(480, targetW), preferFile);
        }

        long stamp = hasSavedCover
            ? covFile.lastModified()
            : (bookExists ? bookFile.lastModified() : 0L);

        // Cache antigo (lib_covers_hq): importa para o banco copiando, sem
        // apagar nem mover o arquivo de origem.
        File hqDir = getHqCacheDir(ctx);
        File cacheFile = null;
        if (hqDir != null) {
            int[] legacyWidths = {targetW, 480, 440, 420, 280, 260, 180};
            for (int legacyW : legacyWidths) {
                String key = sha1Hex(
                    (rawBookPath == null ? "" : rawBookPath) + "|" +
                    (savedCoverPath == null ? "" : savedCoverPath) + "|" +
                    stamp + "|" + legacyW + "|hq90"
                );
                File legacy = new File(hqDir, "chq_" + key + ".jpg");
                if (legacyW == targetW) cacheFile = legacy;
                if (bookExists && legacy.exists() && legacy.length() > 150) {
                    CoverStoreDb.Entry imported = CoverStoreDb.putFile(
                        ctx, bookFile, hasSavedCover ? covFile : null, legacy, "biblioteca-cache-antigo");
                    // Só usa a importada se ela atende ao tamanho pedido;
                    // pequena demais gera a canônica nítida abaixo.
                    if (imported != null && imported.width >= Math.round(targetW * 0.9f)) {
                        JSObject hit = coverStoreResult(imported, preferFile, true);
                        if (hit != null) return hit;
                    }
                    break;
                }
            }
        }

        Bitmap bmp = null;
        try {
            if (hasSavedCover) {
                bmp = decodeFileToBitmap(covFile, canonicalW);
            }
            if (bmp == null && "pdf".equals(fmt) && bookExists) {
                bmp = renderPdfFirstPageBitmap(bookFile, canonicalW);
            }

            if (bmp != null) {
                // Grava no banco de capas (vale para Biblioteca e Explorador).
                if (bookExists) {
                    CoverStoreDb.Entry stored = CoverStoreDb.putBitmap(
                        ctx, bookFile, hasSavedCover ? covFile : null, bmp, 90,
                        "biblioteca", targetW);
                    JSObject storedOut = coverStoreResult(stored, preferFile, false);
                    if (storedOut != null) return storedOut;
                }
                JSObject out = new JSObject();
                if (preferFile && cacheFile != null && writeJpegAtomically(bmp, 90, cacheFile)) {
                    out.put("ok", true);
                    out.put("cached", false);
                    out.put("filePath", cacheFile.getAbsolutePath());
                    if (hqWriteCounter.incrementAndGet() % TRIM_EVERY_N_WRITES == 0) {
                        trimDirLru(hqDir, HQ_COVER_CACHE_MAX_BYTES);
                    }
                    return out;
                }
                ByteArrayOutputStream baos = new ByteArrayOutputStream();
                bmp.compress(Bitmap.CompressFormat.JPEG, 90, baos);
                out.put("ok", true);
                out.put("dataUrl", "data:image/jpeg;base64," +
                    android.util.Base64.encodeToString(baos.toByteArray(), android.util.Base64.NO_WRAP));
                return out;
            }
        } finally {
            if (bmp != null && !bmp.isRecycled()) {
                try { bmp.recycle(); } catch (Exception ignored) {}
            }
        }

        if (fallbackEngine != null) {
            return fallbackEngine.renderCoverThumbnail(rawBookPath, fmt, savedCoverPath, Math.min(480, targetW), preferFile);
        }
        JSObject fail = new JSObject();
        fail.put("ok", false);
        return fail;
    }

    // =========================================================================
    // 2. ANÁLISE VISUAL OFF-LINE (DETECTA SEM CAPA E DOCUMENTO DE TEXTO SEM CAPA)
    // =========================================================================

    public static JSObject analyzeBookCover(
        EpubPdfEngine fallbackEngine,
        String rawBookPath,
        String format,
        String savedCoverPath
    ) {
        JSObject out = new JSObject();
        out.put("ok", true);

        String fmt = format == null ? "" : format.toLowerCase(Locale.ROOT).trim();
        File covFile = (savedCoverPath != null && !savedCoverPath.trim().isEmpty())
            ? LibraryCatalogDb.resolveReadableFile(savedCoverPath)
            : null;
        if (covFile != null && covFile.exists() && covFile.isFile() && covFile.length() > 300) {
            out.put("status", "has_saved_cover");
            out.put("label", "Capa salva");
            out.put("needsCover", false);
            return out;
        }

        File bookFile = LibraryCatalogDb.resolveReadableFile(rawBookPath);
        if (bookFile == null || !bookFile.exists() || !bookFile.isFile()) {
            out.put("status", "missing_file");
            out.put("label", "Arquivo indisponível");
            out.put("needsCover", true);
            return out;
        }

        if ("epub".equals(fmt)) {
            boolean hasEpubCover = false;
            if (fallbackEngine != null) {
                try {
                    JSObject probe = fallbackEngine.renderCoverThumbnail(rawBookPath, "epub", "", 160, false);
                    hasEpubCover = probe != null && probe.optBoolean("ok", false);
                } catch (Exception ignored) {
                }
            }
            out.put("status", hasEpubCover ? "epub_cover" : "no_cover");
            out.put("label", hasEpubCover ? "Capa embutida no EPUB" : "Sem capa (EPUB)");
            out.put("needsCover", !hasEpubCover);
            return out;
        }

        if (!"pdf".equals(fmt)) {
            out.put("status", "no_cover");
            out.put("label", "Sem capa");
            out.put("needsCover", true);
            return out;
        }

        Bitmap sample = renderPdfFirstPageBitmap(bookFile, 240);
        if (sample == null) {
            out.put("status", "no_cover");
            out.put("label", "Sem capa (erro ao ler PDF)");
            out.put("needsCover", true);
            return out;
        }

        try {
            int w = sample.getWidth();
            int h = sample.getHeight();
            int total = 0;
            int whitePx = 0;
            int colorfulPx = 0;
            int midTonePx = 0;
            int edgeTotal = 0;
            int edgeNonWhite = 0;

            int stepX = Math.max(1, w / 90);
            int stepY = Math.max(1, h / 120);
            int borderX = Math.max(4, Math.round(w * 0.08f));
            int borderY = Math.max(4, Math.round(h * 0.06f));

            for (int y = 0; y < h; y += stepY) {
                boolean isBorderY = (y < borderY || y >= h - borderY);
                for (int x = 0; x < w; x += stepX) {
                    int px = sample.getPixel(x, y);
                    int r = Color.red(px);
                    int g = Color.green(px);
                    int b = Color.blue(px);
                    int maxC = Math.max(r, Math.max(g, b));
                    int minC = Math.min(r, Math.min(g, b));
                    int chroma = maxC - minC;
                    int lum = ((r * 299) + (g * 587) + (b * 114)) / 1000;

                    total++;
                    boolean isWhite = lum >= 234 && chroma < 22;
                    if (isWhite) whitePx++;
                    if (chroma >= 30) colorfulPx++;
                    if (lum >= 55 && lum <= 212) midTonePx++;

                    if (isBorderY || x < borderX || x >= w - borderX) {
                        edgeTotal++;
                        if (!isWhite) edgeNonWhite++;
                    }
                }
            }

            float whiteRatio = total > 0 ? ((float) whitePx / (float) total) : 1f;
            float colorRatio = total > 0 ? ((float) colorfulPx / (float) total) : 0f;
            float midRatio = total > 0 ? ((float) midTonePx / (float) total) : 0f;
            float edgeInkRatio = edgeTotal > 0 ? ((float) edgeNonWhite / (float) edgeTotal) : 0f;

            out.put("whiteRatio", Math.round(whiteRatio * 1000.0) / 1000.0);
            out.put("colorRatio", Math.round(colorRatio * 1000.0) / 1000.0);
            out.put("edgeInkRatio", Math.round(edgeInkRatio * 1000.0) / 1000.0);

            if (whiteRatio >= 0.985f) {
                out.put("status", "blank_cover");
                out.put("label", "Sem capa (1ª pág. em branco)");
                out.put("needsCover", true);
            } else if (colorRatio >= 0.042f || whiteRatio < 0.72f || edgeInkRatio >= 0.14f || midRatio >= 0.18f) {
                out.put("status", "pdf_visual_cover");
                out.put("label", "Capa visual no PDF");
                out.put("needsCover", false);
            } else {
                out.put("status", "text_only_doc");
                out.put("label", "Documento de texto sem capa");
                out.put("needsCover", true);
            }
            return out;
        } finally {
            sample.recycle();
        }
    }

    // =========================================================================
    // 3. EXTRAÇÃO DEFINITIVA DE CAPA DO PRÓPRIO PDF (ALTA QUALIDADE)
    // =========================================================================

    public static JSObject extractPdfCoverToPersistentFile(
        Context ctx,
        long bookId,
        String rawBookPath,
        int maxWidth
    ) throws Exception {
        File bookFile = LibraryCatalogDb.resolveReadableFile(rawBookPath);
        if (bookFile == null || !bookFile.exists() || !bookFile.isFile()) {
            throw new IllegalArgumentException("Arquivo PDF não encontrado: " + rawBookPath);
        }

        int targetW = Math.max(240, Math.min(640, maxWidth <= 0 ? 540 : maxWidth));
        Bitmap bmp = renderPdfFirstPageBitmap(bookFile, targetW);
        if (bmp == null) {
            throw new IllegalStateException("Não foi possível renderizar a 1ª página deste PDF.");
        }

        try {
            File coversDir = getPersistentCoversDir(ctx);
            if (coversDir == null) throw new IllegalStateException("Diretório interno de capas indisponível.");

            String fileName = "book_" + bookId + "_pdf_" + System.currentTimeMillis() + ".jpg";
            File outFile = new File(coversDir, fileName);
            if (!writeJpegAtomically(bmp, 92, outFile)) {
                throw new IllegalStateException("Falha ao salvar a capa extraída.");
            }
            cleanupOldSavedCoversForBook(coversDir, bookId, fileName);

            JSObject out = new JSObject();
            out.put("ok", true);
            out.put("coverPath", outFile.getAbsolutePath());
            out.put("width", bmp.getWidth());
            out.put("height", bmp.getHeight());
            out.put("source", "pdf");
            return out;
        } finally {
            bmp.recycle();
        }
    }

    // =========================================================================
    // 4. BUSCAR E BAIXAR CAPA DA INTERNET PELOS DADOS DO LIVRO (GOOGLE BOOKS + OPEN LIBRARY)
    // =========================================================================

    public static JSObject downloadCoverFromInternet(
        Context ctx,
        long bookId,
        String title,
        String author,
        String publisher,
        int maxWidth
    ) throws Exception {
        String cleanTitle = sanitizeQueryTitle(title);
        String cleanAuthor = sanitizeQueryAuthor(author);
        String cleanPub = sanitizeQueryPublisher(publisher);

        if (cleanTitle.length() < 2) {
            throw new IllegalArgumentException("Título insuficiente para buscar capa na Internet.");
        }

        List<String> candidateUrls = new ArrayList<>();
        collectGoogleBooksCoverUrls(cleanTitle, cleanAuthor, cleanPub, candidateUrls);
        if (candidateUrls.size() < 2) {
            collectOpenLibraryCoverUrls(cleanTitle, cleanAuthor, candidateUrls);
        }

        if (candidateUrls.isEmpty()) {
            JSObject notFound = new JSObject();
            notFound.put("ok", false);
            notFound.put("found", false);
            notFound.put("message", "Nenhuma capa encontrada na Internet para \"" + cleanTitle + "\".");
            return notFound;
        }

        int targetW = Math.max(240, Math.min(640, maxWidth <= 0 ? 540 : maxWidth));
        File coversDir = getPersistentCoversDir(ctx);
        if (coversDir == null) throw new IllegalStateException("Diretório interno de capas indisponível.");

        for (String candUrl : candidateUrls) {
            byte[] imgBytes = httpGetBytes(candUrl, MAX_DOWNLOAD_BYTES);
            if (imgBytes == null || imgBytes.length < 2200) continue;

            Bitmap rawBmp = null;
            Bitmap finalBmp = null;
            try {
                rawBmp = BitmapFactory.decodeByteArray(imgBytes, 0, imgBytes.length);
                if (rawBmp == null) continue;
                if (rawBmp.getWidth() < 75 || rawBmp.getHeight() < 95) continue;

                finalBmp = scaleBitmapCrisp(rawBmp, targetW);
                rawBmp = null; // reciclado ou reutilizado em finalBmp

                String fileName = "book_" + bookId + "_web_" + System.currentTimeMillis() + ".jpg";
                File outFile = new File(coversDir, fileName);
                if (!writeJpegAtomically(finalBmp, 92, outFile)) continue;
                cleanupOldSavedCoversForBook(coversDir, bookId, fileName);

                JSObject out = new JSObject();
                out.put("ok", true);
                out.put("found", true);
                out.put("coverPath", outFile.getAbsolutePath());
                out.put("sourceUrl", candUrl);
                out.put("width", finalBmp.getWidth());
                out.put("height", finalBmp.getHeight());
                out.put("source", candUrl.contains("openlibrary.org") ? "openlibrary" : "google_books");
                return out;
            } catch (Exception ignored) {
            } finally {
                if (rawBmp != null && !rawBmp.isRecycled()) rawBmp.recycle();
                if (finalBmp != null && !finalBmp.isRecycled()) finalBmp.recycle();
            }
        }

        JSObject fail = new JSObject();
        fail.put("ok", false);
        fail.put("found", false);
        fail.put("message", "Não foi possível baixar uma capa válida para \"" + cleanTitle + "\".");
        return fail;
    }

    public static boolean deletePersistentCoverIfOwned(Context ctx, String savedCoverPath) {
        if (savedCoverPath == null || savedCoverPath.trim().isEmpty()) return false;
        File coversDir = getPersistentCoversDir(ctx);
        if (coversDir == null) return false;
        File f = new File(savedCoverPath);
        try {
            if (f.exists() && f.getCanonicalPath().startsWith(coversDir.getCanonicalPath())) {
                return f.delete();
            }
        } catch (Exception ignored) {
        }
        return false;
    }

    private static void collectGoogleBooksCoverUrls(String title, String author, String publisher, List<String> out) {
        try {
            StringBuilder q = new StringBuilder("intitle:").append(title);
            if (!author.isEmpty()) q.append(" inauthor:").append(author);

            String url = "https://www.googleapis.com/books/v1/volumes?q=" +
                URLEncoder.encode(q.toString(), "UTF-8") +
                "&printType=books&maxResults=5";
            parseGoogleBooksResponse(httpGetString(url), out);

            // Fallback mais amplo sem operadores intitle/inauthor caso não ache nada
            if (out.isEmpty()) {
                String broadQ = (title + (author.isEmpty() ? "" : " " + author) + (publisher.isEmpty() ? "" : " " + publisher)).trim();
                String url2 = "https://www.googleapis.com/books/v1/volumes?q=" +
                    URLEncoder.encode(broadQ, "UTF-8") +
                    "&printType=books&maxResults=5";
                parseGoogleBooksResponse(httpGetString(url2), out);
            }
        } catch (Exception ignored) {
        }
    }

    private static void parseGoogleBooksResponse(String jsonStr, List<String> out) {
        if (jsonStr == null || jsonStr.trim().isEmpty()) return;
        try {
            JSONObject root = new JSONObject(jsonStr);
            JSONArray items = root.optJSONArray("items");
            if (items == null) return;

            String[] keys = new String[] { "extraLarge", "large", "medium", "thumbnail", "smallThumbnail" };
            for (int i = 0; i < items.length() && out.size() < 6; i++) {
                JSONObject item = items.optJSONObject(i);
                if (item == null) continue;
                JSONObject vi = item.optJSONObject("volumeInfo");
                if (vi == null) continue;
                JSONObject links = vi.optJSONObject("imageLinks");
                if (links == null) continue;

                for (String k : keys) {
                    String raw = links.optString(k, "").trim();
                    if (raw.isEmpty()) continue;
                    String clean = raw
                        .replace("http://", "https://")
                        .replace("&edge=curl", "");
                    if (clean.contains("zoom=1")) {
                        String hi = clean.replace("zoom=1", "zoom=2");
                        if (!out.contains(hi)) out.add(hi);
                    }
                    if (!out.contains(clean)) out.add(clean);
                    break;
                }
            }
        } catch (Exception ignored) {
        }
    }

    private static void collectOpenLibraryCoverUrls(String title, String author, List<String> out) {
        try {
            StringBuilder sb = new StringBuilder("https://openlibrary.org/search.json?title=");
            sb.append(URLEncoder.encode(title, "UTF-8"));
            if (!author.isEmpty()) {
                sb.append("&author=").append(URLEncoder.encode(author, "UTF-8"));
            }
            sb.append("&limit=5&fields=cover_i,isbn");

            String jsonStr = httpGetString(sb.toString());
            if (jsonStr == null || jsonStr.trim().isEmpty()) return;

            JSONObject root = new JSONObject(jsonStr);
            JSONArray docs = root.optJSONArray("docs");
            if (docs == null) return;

            for (int i = 0; i < docs.length() && out.size() < 8; i++) {
                JSONObject d = docs.optJSONObject(i);
                if (d == null) continue;
                int coverId = d.optInt("cover_i", 0);
                if (coverId > 0) {
                    String u = "https://covers.openlibrary.org/b/id/" + coverId + "-L.jpg?default=false";
                    if (!out.contains(u)) out.add(u);
                }
            }
        } catch (Exception ignored) {
        }
    }

    private static String sanitizeQueryTitle(String raw) {
        if (raw == null) return "";
        String s = raw
            .replaceAll("(?i)\\.(pdf|epub)$", "")
            .replaceAll("[_]+", " ")
            .replaceAll("\\s*\\([^)]*(?:corrigido|separado|scan|ocr|pt-br|portugu[eê]s|pdf|epub)[^)]*\\)", "")
            .replaceAll("\\s*—\\s*(?:Letra[s]?\\s+[A-Z].*|G[eê]nesis|Êxodo|Salmos|Mateus|Marcos|Lucas|Jo[aã]o|Romanos|Apocalipse)$", "")
            .replaceAll("\\s+", " ")
            .trim();
        return s.length() > 110 ? s.substring(0, 110).trim() : s;
    }

    private static String sanitizeQueryAuthor(String raw) {
        if (raw == null) return "";
        String s = raw.trim();
        if (s.isEmpty() || s.matches("(?i)^(?:an[oô]nimo|desconhecido|unknown|sem\\s+autor|-|—)$")) {
            return "";
        }
        int semi = s.indexOf(';');
        if (semi > 0) s = s.substring(0, semi).trim();
        return s.length() > 60 ? s.substring(0, 60).trim() : s;
    }

    private static String sanitizeQueryPublisher(String raw) {
        if (raw == null) return "";
        String s = raw.trim();
        if (s.isEmpty() || s.matches("(?i)^(?:sem\\s+editora|desconhecida?|unknown|-|—)$")) {
            return "";
        }
        return s.length() > 50 ? s.substring(0, 50).trim() : s;
    }

    private static String httpGetString(String urlStr) {
        byte[] bytes = httpGetBytes(urlStr, 512 * 1024);
        return bytes != null ? new String(bytes, StandardCharsets.UTF_8) : "";
    }

    private static byte[] httpGetBytes(String rawUrl, int maxBytes) {
        String currentUrl = rawUrl;
        for (int redirect = 0; redirect < 4; redirect++) {
            HttpURLConnection conn = null;
            try {
                URL url = new URL(currentUrl);
                conn = (HttpURLConnection) url.openConnection();
                conn.setRequestMethod("GET");
                conn.setConnectTimeout(CONNECT_TIMEOUT_MS);
                conn.setReadTimeout(READ_TIMEOUT_MS);
                conn.setInstanceFollowRedirects(true);
                conn.setRequestProperty("User-Agent", "BibliaEstudoDigital/6.5 (Android)");
                conn.setRequestProperty("Accept", "*/*");

                int code = conn.getResponseCode();
                if (code == HttpURLConnection.HTTP_MOVED_PERM ||
                    code == HttpURLConnection.HTTP_MOVED_TEMP ||
                    code == HttpURLConnection.HTTP_SEE_OTHER ||
                    code == 307 || code == 308) {
                    String loc = conn.getHeaderField("Location");
                    if (loc == null || loc.trim().isEmpty()) return null;
                    currentUrl = new URL(url, loc).toString();
                    continue;
                }
                if (code < 200 || code >= 300) return null;

                try (InputStream is = conn.getInputStream();
                     ByteArrayOutputStream baos = new ByteArrayOutputStream()) {
                    byte[] buf = new byte[8192];
                    int total = 0;
                    int n;
                    while ((n = is.read(buf)) > 0) {
                        total += n;
                        if (total > maxBytes) return null;
                        baos.write(buf, 0, n);
                    }
                    return baos.toByteArray();
                }
            } catch (Exception e) {
                return null;
            } finally {
                if (conn != null) conn.disconnect();
            }
        }
        return null;
    }
}

// FIM LibraryCoverTools.java

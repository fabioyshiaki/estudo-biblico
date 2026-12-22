package com.fabio.estudobiblico.plugins;

import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.pdf.PdfRenderer;
import android.os.Build;
import android.os.Environment;
import android.os.ParcelFileDescriptor;
import android.util.Base64;
import android.webkit.MimeTypeMap;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.Enumeration;
import java.util.List;
import java.util.Locale;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.zip.ZipEntry;
import java.util.zip.ZipFile;

/**
 * Motor nativo do Explorador de Arquivos Dual-Pane (Fase 17A — atualizado para acesso
 * completo às pastas públicas do Android: Download, Documents, Android, interno e SD).
 */
public final class ToolsFileManagerEngine {

    private static final int COPY_BUFFER_SIZE = 32768;

    private ToolsFileManagerEngine() {}

    // =========================================================================
    // GUARDA READ-ONLY (A7): raízes e pastas de módulos registrados nunca
    // são apagadas/renomeadas/movidas pelo Explorador. Arquivo de módulo
    // fora dessas pastas (ex.: Download) só sai pela confirmação com nome
    // na tela do Explorador — único chamador destas operações.
    // =========================================================================

    private static String normalizedPath(File f) {
        try {
            return f.getCanonicalPath();
        } catch (Exception e) {
            return f.getAbsolutePath();
        }
    }

    private static boolean isProtectedPath(File f) {
        String abs = normalizedPath(f);
        String low = abs.toLowerCase(Locale.ROOT);
        String root = Environment.getExternalStorageDirectory().getAbsolutePath();
        if (abs.equals("/") || abs.equals("/storage") || abs.equals("/storage/emulated")
                || abs.equals(root) || abs.equals("/sdcard")) {
            return true;
        }
        // Pastas estruturais do aplicativo e do MySword (a pasta em si e
        // qualquer módulo/pasta dentro da área de módulos registrados).
        if (low.endsWith("/mysword") || low.endsWith("/estudobiblico")
                || low.endsWith("/estudobiblico/modulos")
                || low.endsWith("/estudobiblico/download")) {
            return true;
        }
        boolean inModuleArea = low.contains("/estudobiblico/modulos/")
            || low.contains("/mysword/");
        if (inModuleArea) {
            String name = f.getName().toLowerCase(Locale.ROOT);
            if (f.isDirectory() || name.endsWith(".mybible") || name.endsWith(".ebapp")) {
                return true;
            }
        }
        return false;
    }

    // Link simbólico: o caminho canônico difere do pai canônico +
    // nome. Recursão nunca segue link — apagar/copiar a pasta que
    // contém um link não pode alcançar o alvo dele (que pode ser a
    // área de módulos).
    private static boolean isSymlink(File f) {
        try {
            File parent = f.getAbsoluteFile().getParentFile();
            if (parent == null) return false;
            String expected = new File(parent.getCanonicalPath(), f.getName()).getPath();
            return !expected.equals(f.getCanonicalPath());
        } catch (Exception e) {
            return false;
        }
    }

    private static String protectedMessage(File f) {
        return "Protegido: \"" + f.getName()
            + "\" é raiz ou módulo registrado do aplicativo e não pode ser apagado, renomeado ou movido pelo Explorador.";
    }

    // =========================================================================
    // 1. LISTAGEM DE DIRETÓRIO (PASTAS DO ANDROID, INTERNO, SD E ARQUIVOS)
    // =========================================================================

    private static File resolveTargetDirectory(String rawPath) {
        String primaryRoot = Environment.getExternalStorageDirectory().getAbsolutePath();
        String trimmed = rawPath == null ? "" : rawPath.trim();
        if (trimmed.isEmpty()) {
            return new File(primaryRoot);
        }

        File direct = new File(trimmed);
        if (direct.exists() && direct.isDirectory()) {
            return direct;
        }

        // Resolve atalhos comuns caso o aparelho utilize caminho público distinto
        String low = trimmed.toLowerCase(Locale.ROOT);
        if (low.endsWith("/download") || low.endsWith("/downloads")) {
            File pub = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS);
            if (pub != null) {
                if (!pub.exists()) pub.mkdirs();
                if (pub.exists() && pub.isDirectory()) return pub;
            }
        } else if (low.endsWith("/documents") || low.endsWith("/documentos")) {
            File pub = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOCUMENTS);
            if (pub != null) {
                if (!pub.exists()) pub.mkdirs();
                if (pub.exists() && pub.isDirectory()) return pub;
            }
        } else if (low.endsWith("/dcim")) {
            File pub = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DCIM);
            if (pub != null && pub.exists() && pub.isDirectory()) return pub;
        } else if (low.endsWith("/pictures")) {
            File pub = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_PICTURES);
            if (pub != null && pub.exists() && pub.isDirectory()) return pub;
        }

        return direct;
    }

    private static boolean isAndroidRestrictedSubdir(String absPath) {
        if (absPath == null) return false;
        String low = absPath.toLowerCase(Locale.ROOT);
        return low.endsWith("/android/data")
            || low.contains("/android/data/")
            || low.endsWith("/android/obb")
            || low.contains("/android/obb/");
    }

    private static String resolveSafeParentPath(File dir) {
        if (dir == null) return "";
        String curAbs = dir.getAbsolutePath();
        String primaryRoot = Environment.getExternalStorageDirectory().getAbsolutePath();
        if (curAbs.equals(primaryRoot) || "/sdcard".equals(curAbs)) {
            return "";
        }
        File parent = dir.getParentFile();
        if (parent == null) return "";
        String pAbs = parent.getAbsolutePath();
        // Evita subir para /storage/emulated (diretório intermediário sem leitura no Android)
        if ("/storage/emulated".equals(pAbs) || "/storage".equals(pAbs) || "/".equals(pAbs)) {
            return "";
        }
        return pAbs;
    }

    public static JSObject listDirectory(
        String rawPath,
        boolean showHidden,
        String sortBy,
        String sortDir
    ) throws Exception {
        File dir = resolveTargetDirectory(rawPath);
        if (!dir.exists() || !dir.isDirectory()) {
            throw new IllegalArgumentException("Pasta não encontrada: " + dir.getAbsolutePath());
        }

        String absPath = dir.getAbsolutePath();
        File[] children = dir.listFiles();
        boolean restrictedByAndroid = false;
        boolean permissionMissing = false;
        String warningMsg = "";

        if (children == null) {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R && isAndroidRestrictedSubdir(absPath)) {
                restrictedByAndroid = true;
                warningMsg = "O Android protege Android/data e Android/obb contra leitura direta. Pastas como Download, Documentos, Android/media, EstudoBiblico e o restante do armazenamento têm acesso livre.";
            } else {
                permissionMissing = true;
                warningMsg = "Sem permissão de leitura nesta pasta. Toque em 'Conceder acesso' para liberar os arquivos.";
            }
        }

        List<File> dirs = new ArrayList<>();
        List<File> files = new ArrayList<>();

        if (children != null) {
            for (File f : children) {
                if (f == null) continue;
                if (!showHidden && (f.isHidden() || f.getName().startsWith("."))) continue;
                if (f.isDirectory()) dirs.add(f);
                else if (f.isFile()) files.add(f);
            }
        }

        Comparator<File> cmp = buildComparator(sortBy, sortDir);
        dirs.sort(cmp);
        files.sort(cmp);

        JSArray entries = new JSArray();
        for (File d : dirs) {
            JSObject obj = new JSObject();
            obj.put("name", d.getName());
            obj.put("path", d.getAbsolutePath());
            obj.put("isDirectory", true);
            obj.put("sizeBytes", 0L);
            obj.put("lastModified", d.lastModified());
            obj.put("extension", "");
            obj.put("itemCount", countDirectChildren(d, showHidden));
            obj.put("canWrite", d.canWrite());
            entries.put(obj);
        }

        for (File f : files) {
            String ext = getExtensionLower(f.getName());
            JSObject obj = new JSObject();
            obj.put("name", f.getName());
            obj.put("path", f.getAbsolutePath());
            obj.put("isDirectory", false);
            obj.put("sizeBytes", f.length());
            obj.put("lastModified", f.lastModified());
            obj.put("extension", ext);
            obj.put("isPdf", "pdf".equals(ext));
            obj.put("isEpub", "epub".equals(ext));
            obj.put("canWrite", f.canWrite());
            entries.put(obj);
        }

        JSObject ret = new JSObject();
        ret.put("ok", true);
        ret.put("currentPath", absPath);
        ret.put("parentPath", resolveSafeParentPath(dir));
        ret.put("canRead", children != null && dir.canRead());
        ret.put("canWrite", dir.canWrite());
        ret.put("restrictedByAndroid", restrictedByAndroid);
        ret.put("permissionMissing", permissionMissing);
        ret.put("warning", warningMsg);
        ret.put("folderCount", dirs.size());
        ret.put("fileCount", files.size());
        ret.put("entries", entries);
        return ret;
    }

    private static Comparator<File> buildComparator(String sortBy, String sortDir) {
        final String key = sortBy == null ? "name" : sortBy.trim().toLowerCase(Locale.ROOT);
        final boolean desc = "desc".equalsIgnoreCase(sortDir);

        return (a, b) -> {
            int res;
            if ("date".equals(key)) {
                res = Long.compare(a.lastModified(), b.lastModified());
            } else if ("size".equals(key)) {
                res = Long.compare(a.length(), b.length());
            } else if ("type".equals(key)) {
                res = getExtensionLower(a.getName()).compareTo(getExtensionLower(b.getName()));
            } else {
                res = PtTextOrder.compare(a.getName(), b.getName());
            }
            if (res == 0) {
                res = PtTextOrder.compare(a.getName(), b.getName());
            }
            return desc ? -res : res;
        };
    }

    private static int countDirectChildren(File dir, boolean showHidden) {
        try {
            File[] arr = dir.listFiles();
            if (arr == null) return 0;
            if (showHidden) return arr.length;
            int count = 0;
            for (File f : arr) {
                if (f != null && !f.isHidden() && !f.getName().startsWith(".")) count++;
            }
            return count;
        } catch (Exception e) {
            return 0;
        }
    }

    // =========================================================================
    // 2. CRIAR PASTA, RENOMEAR, EXCLUIR, COPIAR E MOVER
    // =========================================================================

    public static JSObject createFolder(String parentPath, String folderName) throws Exception {
        String cleanName = sanitizeName(folderName);
        if (cleanName.isEmpty()) {
            throw new IllegalArgumentException("Nome da pasta inválido.");
        }
        File parent = new File(parentPath);
        if (!parent.exists() || !parent.isDirectory()) {
            throw new IllegalArgumentException("Pasta de destino não encontrada: " + parentPath);
        }
        File target = new File(parent, cleanName);
        if (target.exists()) {
            throw new IllegalStateException("Já existe um item com esse nome: " + cleanName);
        }
        if (!target.mkdirs()) {
            throw new IllegalStateException("Não foi possível criar a pasta: " + cleanName);
        }
        JSObject ret = new JSObject();
        ret.put("ok", true);
        ret.put("path", target.getAbsolutePath());
        ret.put("name", target.getName());
        return ret;
    }

    public static JSObject renameItem(String path, String newName) throws Exception {
        String cleanName = sanitizeName(newName);
        if (cleanName.isEmpty()) {
            throw new IllegalArgumentException("Novo nome inválido.");
        }
        File src = new File(path);
        if (!src.exists()) {
            throw new IllegalArgumentException("Item não encontrado: " + path);
        }
        if (isProtectedPath(src)) {
            throw new IllegalStateException(protectedMessage(src));
        }
        File parent = src.getParentFile();
        if (parent == null) {
            throw new IllegalArgumentException("Não é possível renomear o diretório raiz.");
        }
        File dst = new File(parent, cleanName);
        if (dst.exists() && !dst.getAbsolutePath().equalsIgnoreCase(src.getAbsolutePath())) {
            throw new IllegalStateException("Já existe outro item chamado \"" + cleanName + "\".");
        }
        if (!src.renameTo(dst)) {
            throw new IllegalStateException("Falha ao renomear para \"" + cleanName + "\".");
        }
        JSObject ret = new JSObject();
        ret.put("ok", true);
        ret.put("fromPath", path);
        ret.put("toPath", dst.getAbsolutePath());
        ret.put("name", dst.getName());
        return ret;
    }

    public static JSObject deleteItems(List<String> paths) {
        int deletedCount = 0;
        int failedCount = 0;
        JSArray errors = new JSArray();

        for (String p : paths) {
            if (p == null || p.trim().isEmpty()) continue;
            File f = new File(p.trim());
            if (!f.exists()) continue;
            if (isProtectedPath(f)) {
                failedCount++;
                errors.put(protectedMessage(f));
                continue;
            }
            if (deleteRecursively(f)) {
                deletedCount++;
            } else {
                failedCount++;
                errors.put("Falha ao apagar: " + f.getName());
            }
        }

        JSObject ret = new JSObject();
        ret.put("ok", failedCount == 0);
        ret.put("deletedCount", deletedCount);
        ret.put("failedCount", failedCount);
        ret.put("errors", errors);
        return ret;
    }

    public static JSObject copyItems(List<String> paths, String destDirPath, boolean overwrite) throws Exception {
        File destDir = new File(destDirPath);
        if (!destDir.exists() || !destDir.isDirectory()) {
            throw new IllegalArgumentException("Pasta de destino inválida: " + destDirPath);
        }

        int copiedCount = 0;
        int failedCount = 0;
        JSArray errors = new JSArray();
        JSArray transferred = new JSArray();

        for (String p : paths) {
            if (p == null || p.trim().isEmpty()) continue;
            File src = new File(p.trim());
            if (!src.exists()) {
                failedCount++;
                errors.put("Não encontrado: " + p);
                continue;
            }
            try {
                if (src.isDirectory() && isSubPath(src, destDir)) {
                    failedCount++;
                    errors.put("Não é possível copiar \"" + src.getName() + "\" para dentro de si mesma.");
                    continue;
                }
                File target = resolveTargetFile(destDir, src.getName(), overwrite);
                if (overwrite && target.exists() && isProtectedPath(target)) {
                    failedCount++;
                    errors.put(protectedMessage(target));
                    continue;
                }
                copyRecursively(src, target);
                copiedCount++;
                JSObject item = new JSObject();
                item.put("fromPath", src.getAbsolutePath());
                item.put("toPath", target.getAbsolutePath());
                transferred.put(item);
            } catch (Exception e) {
                failedCount++;
                errors.put(src.getName() + ": " + e.getMessage());
            }
        }

        JSObject ret = new JSObject();
        ret.put("ok", failedCount == 0);
        ret.put("copiedCount", copiedCount);
        ret.put("failedCount", failedCount);
        ret.put("errors", errors);
        ret.put("transferred", transferred);
        return ret;
    }

    public static JSObject moveItems(List<String> paths, String destDirPath, boolean overwrite) throws Exception {
        File destDir = new File(destDirPath);
        if (!destDir.exists() || !destDir.isDirectory()) {
            throw new IllegalArgumentException("Pasta de destino inválida: " + destDirPath);
        }

        int movedCount = 0;
        int failedCount = 0;
        JSArray errors = new JSArray();
        JSArray transferred = new JSArray();

        for (String p : paths) {
            if (p == null || p.trim().isEmpty()) continue;
            File src = new File(p.trim());
            if (!src.exists()) {
                failedCount++;
                errors.put("Não encontrado: " + p);
                continue;
            }
            try {
                if (isProtectedPath(src)) {
                    failedCount++;
                    errors.put(protectedMessage(src));
                    continue;
                }
                if (src.isDirectory() && isSubPath(src, destDir)) {
                    failedCount++;
                    errors.put("Não é possível mover \"" + src.getName() + "\" para dentro de si mesma.");
                    continue;
                }
                File parent = src.getParentFile();
                if (parent != null && parent.getCanonicalPath().equals(destDir.getCanonicalPath())) {
                    continue;
                }
                File target = resolveTargetFile(destDir, src.getName(), overwrite);
                if (overwrite && target.exists() && isProtectedPath(target)) {
                    failedCount++;
                    errors.put(protectedMessage(target));
                    continue;
                }
                if (overwrite && target.exists()) {
                    deleteRecursively(target);
                }
                if (src.renameTo(target)) {
                    movedCount++;
                } else {
                    copyRecursively(src, target);
                    deleteRecursively(src);
                    movedCount++;
                }
                JSObject item = new JSObject();
                item.put("fromPath", src.getAbsolutePath());
                item.put("toPath", target.getAbsolutePath());
                transferred.put(item);
            } catch (Exception e) {
                failedCount++;
                errors.put(src.getName() + ": " + e.getMessage());
            }
        }

        JSObject ret = new JSObject();
        ret.put("ok", failedCount == 0);
        ret.put("movedCount", movedCount);
        ret.put("failedCount", failedCount);
        ret.put("errors", errors);
        ret.put("transferred", transferred);
        return ret;
    }

    // =========================================================================
    // 3. PROPRIEDADES DETALHADAS DE ARQUIVO OU PASTA
    // =========================================================================

    public static JSObject getProperties(String path) throws Exception {
        File f = new File(path);
        if (!f.exists()) {
            throw new IllegalArgumentException("Item não encontrado: " + path);
        }

        JSObject ret = new JSObject();
        ret.put("ok", true);
        ret.put("name", f.getName());
        ret.put("path", f.getAbsolutePath());
        ret.put("parentPath", f.getParent() != null ? f.getParent() : "");
        ret.put("isDirectory", f.isDirectory());
        ret.put("lastModified", f.lastModified());
        ret.put("canRead", f.canRead());
        ret.put("canWrite", f.canWrite());
        ret.put("isHidden", f.isHidden());

        if (f.isDirectory()) {
            long[] stats = new long[3];
            measureDirStats(f, stats, 0);
            ret.put("sizeBytes", stats[0]);
            ret.put("totalFiles", stats[1]);
            ret.put("totalFolders", stats[2]);
            ret.put("mimeType", "inode/directory");
            ret.put("extension", "");
        } else {
            String ext = getExtensionLower(f.getName());
            String mime = MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext);
            ret.put("sizeBytes", f.length());
            ret.put("extension", ext);
            ret.put("mimeType", mime != null ? mime : "application/octet-stream");
            if ("pdf".equals(ext)) {
                ret.put("pageCount", getPdfPageCount(f));
            } else if ("epub".equals(ext)) {
                EpubMeta meta = readEpubMeta(f, false, 0);
                if (meta != null) {
                    ret.put("docTitle", meta.title);
                    ret.put("docAuthor", meta.author);
                }
            }
        }
        return ret;
    }

    private static void measureDirStats(File dir, long[] stats, int depth) {
        if (depth > 18) return;
        File[] list = dir.listFiles();
        if (list == null) return;
        for (File child : list) {
            if (child == null) continue;
            if (child.isDirectory()) {
                stats[2]++;
                measureDirStats(child, stats, depth + 1);
            } else if (child.isFile()) {
                stats[1]++;
                stats[0] += child.length();
            }
        }
    }

    // =========================================================================
    // 4. PRÉVIA DE PDF E EPUB (CAPA + METADADOS COM CACHE EM DISCO)
    // =========================================================================

    public static JSObject getDocumentPreview(Context ctx, String path, int maxWidth) {
        return getDocumentPreview(ctx, path, maxWidth, false);
    }

    public static JSObject getDocumentPreview(Context ctx, String path, int maxWidth, boolean preferFile) {
        JSObject out = new JSObject();
        File f = new File(path == null ? "" : path.trim());
        if (!f.exists() || !f.isFile()) {
            out.put("ok", false);
            return out;
        }

        String ext = getExtensionLower(f.getName());
        int targetW = Math.max(140, Math.min(420, maxWidth <= 0 ? 280 : maxWidth));

        out.put("ok", true);
        out.put("path", f.getAbsolutePath());
        out.put("name", f.getName());
        out.put("format", ext);
        out.put("sizeBytes", f.length());
        out.put("lastModified", f.lastModified());

        int canonicalW = CoverStoreDb.canonicalWidth(targetW);

        // Banco de capas compartilhado (Biblioteca + Explorador): capa já
        // salva volta direto do arquivo, sem renderizar/decodificar de novo
        // e sem Base64 quando a tela aceita arquivo local.
        CoverStoreDb.Entry savedCover = CoverStoreDb.find(ctx, f, null, targetW, true);
        if (savedCover != null && putCoverResult(out, savedCover, preferFile)) {
            if ("pdf".equals(ext)) {
                out.put("title", stripExt(f.getName()));
                out.put("author", "");
                out.put("pageCount", getPdfPageCount(f));
                return out;
            }
            if ("epub".equals(ext)) {
                EpubMeta meta = readEpubMeta(f, false, 0);
                out.put("title", (meta != null && !meta.title.isEmpty()) ? meta.title : stripExt(f.getName()));
                out.put("author", meta != null ? meta.author : "");
                out.put("pageCount", 0);
                return out;
            }
        }

        // Cache antigo do Explorador (tools_doc_covers): importa para o
        // banco copiando, sem apagar nem mover a origem.
        File cacheDir = getCoverCacheDir(ctx);
        File cachedImg = null;
        if (cacheDir != null) {
            int[] legacyWidths = {targetW, 480, 440, 420, 280, 260, 180};
            for (int legacyW : legacyWidths) {
                String cacheKey = sha1Hex(f.getAbsolutePath() + "|" + f.length() + "|" + f.lastModified() + "|" + legacyW);
                File legacy = new File(cacheDir, "fm_" + cacheKey + ".jpg");
                if (legacyW == targetW) cachedImg = legacy;
                if (legacy.exists() && legacy.length() > 150) {
                    CoverStoreDb.Entry imported = CoverStoreDb.putFile(
                        ctx, f, null, legacy, "explorador-cache-antigo");
                    if (imported != null && imported.width >= Math.round(targetW * 0.9f)
                            && putCoverResult(out, imported, preferFile)) {
                        if ("pdf".equals(ext)) {
                            out.put("title", stripExt(f.getName()));
                            out.put("author", "");
                            out.put("pageCount", getPdfPageCount(f));
                            return out;
                        }
                        if ("epub".equals(ext)) {
                            EpubMeta meta = readEpubMeta(f, false, 0);
                            out.put("title", (meta != null && !meta.title.isEmpty()) ? meta.title : stripExt(f.getName()));
                            out.put("author", meta != null ? meta.author : "");
                            out.put("pageCount", 0);
                            return out;
                        }
                    }
                    break;
                }
            }
        }

        if ("pdf".equals(ext)) {
            int pages = getPdfPageCount(f);
            out.put("title", stripExt(f.getName()));
            out.put("author", "");
            out.put("pageCount", pages);

            Bitmap bmp = renderPdfCoverBitmap(f, canonicalW);
            if (bmp != null) {
                try {
                    CoverStoreDb.Entry stored = CoverStoreDb.putBitmap(
                        ctx, f, null, bmp, 88, "explorador", targetW);
                    if (stored == null || !putCoverResult(out, stored, preferFile)) {
                        String dataUrl = bitmapToJpegDataUrl(bmp, 86, cachedImg);
                        if (dataUrl != null) out.put("coverDataUrl", dataUrl);
                    }
                } finally {
                    bmp.recycle();
                }
            }
            return out;
        }

        if ("epub".equals(ext)) {
            EpubMeta meta = readEpubMeta(f, true, canonicalW);
            out.put("title", (meta != null && !meta.title.isEmpty()) ? meta.title : stripExt(f.getName()));
            out.put("author", meta != null ? meta.author : "");
            out.put("pageCount", 0);

            if (meta != null && meta.coverBitmap != null) {
                try {
                    CoverStoreDb.Entry stored = CoverStoreDb.putBitmap(
                        ctx, f, null, meta.coverBitmap, 88, "explorador", targetW);
                    if (stored == null || !putCoverResult(out, stored, preferFile)) {
                        String dataUrl = bitmapToJpegDataUrl(meta.coverBitmap, 86, cachedImg);
                        if (dataUrl != null) out.put("coverDataUrl", dataUrl);
                    }
                } finally {
                    meta.coverBitmap.recycle();
                }
            }
            return out;
        }

        out.put("ok", false);
        return out;
    }

    private static boolean putCoverResult(JSObject out, CoverStoreDb.Entry entry, boolean preferFile) {
        if (out == null || entry == null || entry.file == null) return false;
        out.put("coverStore", true);
        out.put("coverFilePath", entry.file.getAbsolutePath());
        if (preferFile) return true;
        String dataUrl = CoverStoreDb.fileToDataUrl(entry.file);
        if (dataUrl.isEmpty()) return false;
        out.put("coverDataUrl", dataUrl);
        return true;
    }

    private static int getPdfPageCount(File pdfFile) {
        ParcelFileDescriptor pfd = null;
        PdfRenderer renderer = null;
        try {
            pfd = ParcelFileDescriptor.open(pdfFile, ParcelFileDescriptor.MODE_READ_ONLY);
            renderer = new PdfRenderer(pfd);
            return renderer.getPageCount();
        } catch (Exception e) {
            return 0;
        } finally {
            if (renderer != null) try { renderer.close(); } catch (Exception ignored) {}
            if (pfd != null) try { pfd.close(); } catch (Exception ignored) {}
        }
    }

    private static Bitmap renderPdfCoverBitmap(File pdfFile, int targetW) {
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
            int bmpH = Math.max(1, Math.min(Math.round(targetW * 1.85f), Math.round(ptH * scale)));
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

    private static final class EpubMeta {
        String title = "";
        String author = "";
        Bitmap coverBitmap = null;
    }

    private static EpubMeta readEpubMeta(File epubFile, boolean loadCover, int maxWidth) {
        EpubMeta meta = new EpubMeta();
        try (ZipFile zip = new ZipFile(epubFile)) {
            String opfPath = findOpfPath(zip);
            if (opfPath != null) {
                ZipEntry opfEntry = zip.getEntry(opfPath);
                if (opfEntry != null) {
                    String opfXml = readZipEntryUtf8(zip, opfEntry, 512 * 1024);
                    meta.title = extractXmlTagText(opfXml, "title");
                    meta.author = extractXmlTagText(opfXml, "creator");

                    if (loadCover) {
                        String opfDir = "";
                        int slash = opfPath.lastIndexOf('/');
                        if (slash >= 0) opfDir = opfPath.substring(0, slash + 1);
                        String coverHref = findCoverHrefInOpf(opfXml);
                        if (coverHref != null && !coverHref.isEmpty()) {
                            ZipEntry imgEntry = zip.getEntry(opfDir + coverHref);
                            if (imgEntry == null) imgEntry = zip.getEntry(coverHref);
                            if (imgEntry != null) {
                                meta.coverBitmap = decodeZipImage(zip, imgEntry, maxWidth);
                            }
                        }
                    }
                }
            }

            if (loadCover && meta.coverBitmap == null) {
                Enumeration<? extends ZipEntry> entries = zip.entries();
                while (entries.hasMoreElements()) {
                    ZipEntry ze = entries.nextElement();
                    if (ze.isDirectory()) continue;
                    String low = ze.getName().toLowerCase(Locale.ROOT);
                    if (low.contains("cover") && (low.endsWith(".jpg") || low.endsWith(".jpeg") || low.endsWith(".png") || low.endsWith(".webp"))) {
                        meta.coverBitmap = decodeZipImage(zip, ze, maxWidth);
                        if (meta.coverBitmap != null) break;
                    }
                }
            }
        } catch (Exception ignored) {
        }
        return meta;
    }

    private static String findOpfPath(ZipFile zip) {
        try {
            ZipEntry container = zip.getEntry("META-INF/container.xml");
            if (container != null) {
                String xml = readZipEntryUtf8(zip, container, 64 * 1024);
                Matcher m = Pattern.compile("full-path\\s*=\\s*[\"']([^\"']+)[\"']", Pattern.CASE_INSENSITIVE).matcher(xml);
                if (m.find()) return m.group(1).trim();
            }
            Enumeration<? extends ZipEntry> entries = zip.entries();
            while (entries.hasMoreElements()) {
                ZipEntry ze = entries.nextElement();
                if (!ze.isDirectory() && ze.getName().toLowerCase(Locale.ROOT).endsWith(".opf")) {
                    return ze.getName();
                }
            }
        } catch (Exception ignored) {
        }
        return null;
    }

    private static String findCoverHrefInOpf(String opfXml) {
        if (opfXml == null || opfXml.isEmpty()) return null;

        Matcher m3 = Pattern.compile("<item\\b[^>]*properties\\s*=\\s*[\"'][^\"']*cover-image[^\"']*[\"'][^>]*href\\s*=\\s*[\"']([^\"']+)[\"']", Pattern.CASE_INSENSITIVE).matcher(opfXml);
        if (m3.find()) return m3.group(1).trim();
        Matcher m3b = Pattern.compile("<item\\b[^>]*href\\s*=\\s*[\"']([^\"']+)[\"'][^>]*properties\\s*=\\s*[\"'][^\"']*cover-image[^\"']*[\"']", Pattern.CASE_INSENSITIVE).matcher(opfXml);
        if (m3b.find()) return m3b.group(1).trim();

        String coverId = null;
        Matcher mm = Pattern.compile("<meta\\b[^>]*name\\s*=\\s*[\"']cover[\"'][^>]*content\\s*=\\s*[\"']([^\"']+)[\"']", Pattern.CASE_INSENSITIVE).matcher(opfXml);
        if (mm.find()) coverId = mm.group(1).trim();
        if (coverId == null) {
            Matcher mm2 = Pattern.compile("<meta\\b[^>]*content\\s*=\\s*[\"']([^\"']+)[\"'][^>]*name\\s*=\\s*[\"']cover[\"']", Pattern.CASE_INSENSITIVE).matcher(opfXml);
            if (mm2.find()) coverId = mm2.group(1).trim();
        }
        if (coverId != null && !coverId.isEmpty()) {
            String escId = Pattern.quote(coverId);
            Matcher mi = Pattern.compile("<item\\b[^>]*id\\s*=\\s*[\"']" + escId + "[\"'][^>]*href\\s*=\\s*[\"']([^\"']+)[\"']", Pattern.CASE_INSENSITIVE).matcher(opfXml);
            if (mi.find()) return mi.group(1).trim();
            Matcher mi2 = Pattern.compile("<item\\b[^>]*href\\s*=\\s*[\"']([^\"']+)[\"'][^>]*id\\s*=\\s*[\"']" + escId + "[\"']", Pattern.CASE_INSENSITIVE).matcher(opfXml);
            if (mi2.find()) return mi2.group(1).trim();
        }

        return null;
    }

    private static String extractXmlTagText(String xml, String localTag) {
        if (xml == null || xml.isEmpty()) return "";
        Matcher m = Pattern.compile("<(?:[a-z0-9_-]+:)?" + localTag + "\\b[^>]*>([\\s\\S]*?)</(?:[a-z0-9_-]+:)?" + localTag + ">", Pattern.CASE_INSENSITIVE).matcher(xml);
        if (!m.find()) return "";
        return m.group(1)
            .replaceAll("<[^>]*>", "")
            .replace("&amp;", "&")
            .replace("&lt;", "<")
            .replace("&gt;", ">")
            .replace("&quot;", "\"")
            .replace("&#39;", "'")
            .replaceAll("\\s+", " ")
            .trim();
    }

    private static String readZipEntryUtf8(ZipFile zip, ZipEntry entry, int maxBytes) throws Exception {
        try (InputStream is = zip.getInputStream(entry);
             ByteArrayOutputStream baos = new ByteArrayOutputStream()) {
            byte[] buf = new byte[4096];
            int total = 0;
            int n;
            while ((n = is.read(buf)) > 0) {
                total += n;
                if (total > maxBytes) break;
                baos.write(buf, 0, n);
            }
            return baos.toString(StandardCharsets.UTF_8.name());
        }
    }

    private static Bitmap decodeZipImage(ZipFile zip, ZipEntry entry, int maxWidth) {
        try (InputStream is = zip.getInputStream(entry);
             ByteArrayOutputStream baos = new ByteArrayOutputStream()) {
            byte[] buf = new byte[8192];
            int total = 0;
            int n;
            while ((n = is.read(buf)) > 0) {
                total += n;
                if (total > 6 * 1024 * 1024) return null;
                baos.write(buf, 0, n);
            }
            byte[] bytes = baos.toByteArray();
            BitmapFactory.Options opts = new BitmapFactory.Options();
            opts.inJustDecodeBounds = true;
            BitmapFactory.decodeByteArray(bytes, 0, bytes.length, opts);
            if (opts.outWidth <= 0 || opts.outHeight <= 0) return null;

            int sample = 1;
            while ((opts.outWidth / sample) > maxWidth * 2) sample *= 2;
            opts.inSampleSize = sample;
            opts.inJustDecodeBounds = false;
            Bitmap bmp = BitmapFactory.decodeByteArray(bytes, 0, bytes.length, opts);
            if (bmp == null) return null;
            if (bmp.getWidth() > maxWidth) {
                int newH = Math.max(1, Math.round(bmp.getHeight() * ((float) maxWidth / (float) bmp.getWidth())));
                Bitmap scaled = Bitmap.createScaledBitmap(bmp, maxWidth, newH, true);
                if (scaled != bmp) bmp.recycle();
                return scaled;
            }
            return bmp;
        } catch (Exception e) {
            return null;
        }
    }

    // =========================================================================
    // HELPERS DE ARQUIVO E CACHE
    // =========================================================================

    private static File getCoverCacheDir(Context ctx) {
        if (ctx == null) return null;
        File base = ctx.getApplicationContext().getCacheDir();
        if (base == null) return null;
        File dir = new File(base, "tools_doc_covers");
        if (!dir.exists()) dir.mkdirs();
        return dir;
    }

    private static String bitmapToJpegDataUrl(Bitmap bmp, int quality, File cacheTarget) {
        try {
            ByteArrayOutputStream baos = new ByteArrayOutputStream();
            if (!bmp.compress(Bitmap.CompressFormat.JPEG, quality, baos)) return null;
            byte[] bytes = baos.toByteArray();
            if (cacheTarget != null) {
                try (FileOutputStream fos = new FileOutputStream(cacheTarget)) {
                    fos.write(bytes);
                } catch (Exception ignored) {}
            }
            return "data:image/jpeg;base64," + Base64.encodeToString(bytes, Base64.NO_WRAP);
        } catch (Exception e) {
            return null;
        }
    }

    private static String fileToDataUrl(File imgFile) {
        try (FileInputStream fis = new FileInputStream(imgFile);
             ByteArrayOutputStream baos = new ByteArrayOutputStream()) {
            byte[] buf = new byte[8192];
            int n;
            while ((n = fis.read(buf)) > 0) baos.write(buf, 0, n);
            return "data:image/jpeg;base64," + Base64.encodeToString(baos.toByteArray(), Base64.NO_WRAP);
        } catch (Exception e) {
            return "";
        }
    }

    private static boolean deleteRecursively(File f) {
        if (f == null) return true;
        if (isSymlink(f)) return f.delete(); // só o link, nunca o alvo
        if (!f.exists()) return true;
        if (f.isDirectory()) {
            File[] children = f.listFiles();
            if (children != null) {
                for (File c : children) {
                    if (!isSymlink(c) && isProtectedPath(c)) return false;
                    if (!deleteRecursively(c)) return false;
                }
            }
        }
        return f.delete();
    }

    private static void copyRecursively(File src, File dst) throws Exception {
        if (isSymlink(src)) {
            throw new IllegalStateException(
                    "Link simbólico não é copiado pelo Explorador: " + src.getName());
        }
        if (src.isDirectory()) {
            if (!dst.exists() && !dst.mkdirs()) {
                throw new IllegalStateException("Falha ao criar pasta: " + dst.getName());
            }
            File[] children = src.listFiles();
            if (children != null) {
                for (File child : children) {
                    copyRecursively(child, new File(dst, child.getName()));
                }
            }
            return;
        }

        File parent = dst.getParentFile();
        if (parent != null && !parent.exists()) parent.mkdirs();

        byte[] buf = new byte[COPY_BUFFER_SIZE];
        try (FileInputStream in = new FileInputStream(src);
             FileOutputStream out = new FileOutputStream(dst)) {
            int n;
            while ((n = in.read(buf)) > 0) {
                out.write(buf, 0, n);
            }
            out.flush();
        }
    }

    private static File resolveTargetFile(File destDir, String name, boolean overwrite) {
        File candidate = new File(destDir, name);
        if (overwrite || !candidate.exists()) return candidate;

        int dot = name.lastIndexOf('.');
        String base = dot > 0 ? name.substring(0, dot) : name;
        String ext = dot > 0 ? name.substring(dot) : "";
        for (int i = 1; i < 999; i++) {
            File next = new File(destDir, base + " (" + i + ")" + ext);
            if (!next.exists()) return next;
        }
        return new File(destDir, base + "_" + System.currentTimeMillis() + ext);
    }

    private static boolean isSubPath(File parent, File child) {
        try {
            String pCanon = parent.getCanonicalPath();
            String cCanon = child.getCanonicalPath();
            return cCanon.equals(pCanon) || cCanon.startsWith(pCanon + File.separator);
        } catch (Exception e) {
            return false;
        }
    }

    private static String sanitizeName(String raw) {
        if (raw == null) return "";
        String clean = raw.trim().replace("/", "").replace("\\", "");
        if (".".equals(clean) || "..".equals(clean)) return "";
        return clean;
    }

    private static String getExtensionLower(String name) {
        if (name == null) return "";
        int dot = name.lastIndexOf('.');
        if (dot <= 0 || dot >= name.length() - 1) return "";
        return name.substring(dot + 1).toLowerCase(Locale.ROOT);
    }

    private static String stripExt(String name) {
        if (name == null) return "";
        int dot = name.lastIndexOf('.');
        return dot > 0 ? name.substring(0, dot) : name;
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
}

// FIM ToolsFileManagerEngine.java

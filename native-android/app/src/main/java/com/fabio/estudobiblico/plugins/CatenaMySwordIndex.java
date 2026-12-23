package com.fabio.estudobiblico.plugins;

import android.content.Context;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;

import com.getcapacitor.JSObject;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Índice compacto da Rede da Catena a partir do comentário
 * MySword Catena Patrística PT instalado (Fabio, 22/12/2026 às
 * 22:55: fica só a Catena do módulo MySword).
 *
 * O MySword não tem tabelas normalizadas de autores/citações/
 * ligações: cada porção de Commentary traz citações separadas
 * por <hr/>, com cabeçalho "<p><b>Autor (ano)</b> — <i>Obra</i></p>".
 * Varre o módulo somente leitura uma vez por versão do arquivo
 * (cache regenerável no cacheDir, chave caminho + tamanho +
 * data; trocou a versão, varre de novo) e devolve só autores,
 * citações distintas e ligações em texto compacto — nunca os
 * textos inteiros das citações para o JavaScript.
 *
 * A impressão digital da citação é a mesma de
 * catena-service.js (FNV-1a com duas sementes sobre autor +
 * obra + corpo HTML), para o id reconstruído abrir o texto.
 */
public final class CatenaMySwordIndex {

    private CatenaMySwordIndex() {
    }

    private static final Pattern HEADING = Pattern.compile(
            "<p[^>]*>\\s*<b>(.*?)</b>\\s*[\\u2014\\u2013-]\\s*<i>(.*?)</i>\\s*</p>",
            Pattern.CASE_INSENSITIVE | Pattern.DOTALL);
    private static final Pattern AUTHOR_YEAR = Pattern.compile(
            "^(.*)\\s*\\(([^()]*)\\)\\s*$");
    private static final Pattern YEAR_NUMBER = Pattern.compile("(\\d{1,4})");
    private static final Pattern TAG = Pattern.compile("<[^>]+>");
    private static final Pattern SEPARATOR =
            Pattern.compile("<hr\\s*/?>", Pattern.CASE_INSENSITIVE);
    private static final Pattern BODY_TEXT =
            Pattern.compile("<p[^>]*>\\s*[^<\\s]", Pattern.CASE_INSENSITIVE);
    private static final String CACHE_FILE = "catena-mysword-index-v1.txt";

    private static String cachedKey = "";
    private static JSObject cachedResult = null;

    private static final class Author {
        final int id;
        final String name;
        final Map<Integer, Integer> yearCounts = new HashMap<>();
        int citations;

        Author(int id, String name) {
            this.id = id;
            this.name = name;
        }

        Integer year() {
            Integer best = null;
            int bestCount = -1;
            for (Map.Entry<Integer, Integer> entry : yearCounts.entrySet()) {
                int count = entry.getValue();
                if (count > bestCount
                        || (count == bestCount && best != null
                            && entry.getKey() < best)) {
                    best = entry.getKey();
                    bestCount = count;
                }
            }
            return best;
        }
    }

    private static final class Citation {
        final int id;
        final String fingerprint;
        final int authorId;
        final Integer year;
        final String work;
        final int book;
        final int chapter;
        final int fromVerse;
        final int toVerse;

        Citation(int id, String fingerprint, int authorId, Integer year,
                String work, int book, int chapter, int fromVerse, int toVerse) {
            this.id = id;
            this.fingerprint = fingerprint;
            this.authorId = authorId;
            this.year = year;
            this.work = work;
            this.book = book;
            this.chapter = chapter;
            this.fromVerse = fromVerse;
            this.toVerse = toVerse;
        }
    }

    public static synchronized JSObject load(Context context, String path) {
        File file = new File(path);
        String key = path + "|" + file.length() + "|" + file.lastModified();
        if (cachedResult != null && key.equals(cachedKey)) {
            return cachedResult;
        }
        long started = System.currentTimeMillis();
        JSObject fromCache = readCache(context, key, file, started);
        if (fromCache != null) {
            cachedKey = key;
            cachedResult = fromCache;
            return fromCache;
        }
        Map<String, Author> authorsByName = new LinkedHashMap<>();
        Map<String, Citation> citationsByFingerprint = new LinkedHashMap<>();
        List<String> links = new ArrayList<>();

        SQLiteDatabase db = SQLiteDatabase.openDatabase(
                path, null,
                SQLiteDatabase.OPEN_READONLY
                        | SQLiteDatabase.NO_LOCALIZED_COLLATORS);
        try (Cursor cursor = db.rawQuery(
                "SELECT Book, Chapter, FromVerse, ToVerse, Data FROM Commentary "
                        + "WHERE Chapter > 0 "
                        + "ORDER BY Book, Chapter, FromVerse, ToVerse", null)) {
            while (cursor.moveToNext()) {
                int book = cursor.getInt(0);
                int chapter = cursor.getInt(1);
                int fromVerse = cursor.getInt(2);
                int toVerse = cursor.getInt(3);
                String data = cursor.getString(4);
                if (book <= 0 || chapter <= 0 || fromVerse <= 0
                        || data == null || data.isEmpty()) {
                    continue;
                }
                if (toVerse < fromVerse) toVerse = fromVerse;
                Matcher separator = SEPARATOR.matcher(data);
                int start = 0;
                while (start <= data.length()) {
                    boolean found = separator.find(start);
                    String block = found
                            ? data.substring(start, separator.start())
                            : data.substring(start);
                    start = found ? separator.end() : data.length() + 1;
                    Matcher heading = HEADING.matcher(block);
                    if (!heading.find()) continue;
                    String[] authorYear = parseAuthorYear(heading.group(1));
                    String authorName = authorYear[0];
                    if (authorName.isEmpty()) continue;
                    Integer year = authorYear[1].isEmpty()
                            ? null : Integer.valueOf(authorYear[1]);
                    String work = stripTags(heading.group(2));
                    String body = block.substring(heading.end());
                    if (!BODY_TEXT.matcher(body).find()) continue;

                    Author author = authorsByName.get(authorName);
                    if (author == null) {
                        author = new Author(authorsByName.size() + 1, authorName);
                        authorsByName.put(authorName, author);
                    }
                    String fingerprint = fingerprint(authorName, work, body);
                    Citation citation = citationsByFingerprint.get(fingerprint);
                    if (citation == null) {
                        citation = new Citation(
                                citationsByFingerprint.size() + 1,
                                fingerprint, author.id, year, work,
                                book, chapter, fromVerse, toVerse);
                        citationsByFingerprint.put(fingerprint, citation);
                        author.citations++;
                        if (year != null) {
                            Integer count = author.yearCounts.get(year);
                            author.yearCounts.put(year, count == null ? 1 : count + 1);
                        }
                    }
                    links.add(citation.id + "," + book + "," + chapter
                            + "," + fromVerse + "," + toVerse);
                }
            }
        } finally {
            db.close();
        }

        StringBuilder authorsText = new StringBuilder();
        for (Author author : authorsByName.values()) {
            Integer year = author.year();
            authorsText.append(author.id).append('\t')
                    .append(escapeField(author.name)).append('\t')
                    .append(year == null ? "" : year.toString()).append('\t')
                    .append(author.citations).append('\n');
        }
        StringBuilder citationsText = new StringBuilder();
        for (Citation citation : citationsByFingerprint.values()) {
            citationsText.append(citation.id).append('\t')
                    .append(citation.fingerprint).append('\t')
                    .append(citation.authorId).append('\t')
                    .append(citation.year == null ? "" : citation.year.toString())
                    .append('\t')
                    .append(escapeField(citation.work)).append('\t')
                    .append(citation.book).append('\t')
                    .append(citation.chapter).append('\t')
                    .append(citation.fromVerse).append('\t')
                    .append(citation.toVerse).append('\n');
        }
        StringBuilder linksText = new StringBuilder();
        for (String link : links) {
            linksText.append(link).append('\n');
        }

        JSObject ret = new JSObject();
        ret.put("path", path);
        ret.put("fileName", file.getName());
        ret.put("fileSize", file.length());
        ret.put("lastModified", file.lastModified());
        ret.put("authorCount", authorsByName.size());
        ret.put("citationCount", citationsByFingerprint.size());
        ret.put("linkCount", links.size());
        ret.put("authorsText", authorsText.toString());
        ret.put("citationsText", citationsText.toString());
        ret.put("linksText", linksText.toString());
        ret.put("elapsedMs", System.currentTimeMillis() - started);
        writeCache(context, key, ret);
        cachedKey = key;
        cachedResult = ret;
        return ret;
    }

    private static JSObject readCache(Context context, String key,
            File moduleFile, long started) {
        if (context == null) return null;
        try {
            File cache = new File(context.getCacheDir(), CACHE_FILE);
            if (!cache.isFile() || cache.length() <= 0) return null;
            byte[] bytes = new byte[(int) cache.length()];
            try (FileInputStream in = new FileInputStream(cache)) {
                int read = 0;
                while (read < bytes.length) {
                    int n = in.read(bytes, read, bytes.length - read);
                    if (n < 0) break;
                    read += n;
                }
                if (read != bytes.length) return null;
            }
            String text = new String(bytes, StandardCharsets.UTF_8);
            int firstBreak = text.indexOf('\n');
            if (firstBreak < 0 || !key.equals(text.substring(0, firstBreak))) {
                return null;
            }
            int secondBreak = text.indexOf('\n', firstBreak + 1);
            if (secondBreak < 0) return null;
            String[] header = text.substring(firstBreak + 1, secondBreak).split(" ");
            if (header.length != 6) return null;
            int authorsLen = Integer.parseInt(header[0]);
            int citationsLen = Integer.parseInt(header[1]);
            int linksLen = Integer.parseInt(header[2]);
            int bodyStart = secondBreak + 1;
            if (bodyStart + authorsLen + citationsLen + linksLen != text.length()) {
                return null;
            }
            JSObject ret = new JSObject();
            ret.put("path", moduleFile.getAbsolutePath());
            ret.put("fileName", moduleFile.getName());
            ret.put("fileSize", moduleFile.length());
            ret.put("lastModified", moduleFile.lastModified());
            ret.put("authorCount", Integer.parseInt(header[3]));
            ret.put("citationCount", Integer.parseInt(header[4]));
            ret.put("linkCount", Integer.parseInt(header[5]));
            ret.put("authorsText",
                    text.substring(bodyStart, bodyStart + authorsLen));
            ret.put("citationsText", text.substring(
                    bodyStart + authorsLen,
                    bodyStart + authorsLen + citationsLen));
            ret.put("linksText", text.substring(
                    bodyStart + authorsLen + citationsLen));
            ret.put("elapsedMs", System.currentTimeMillis() - started);
            return ret;
        } catch (Exception ignored) {
            return null;
        }
    }

    private static void writeCache(Context context, String key, JSObject result) {
        if (context == null) return;
        try {
            String authorsText = result.optString("authorsText", "");
            String citationsText = result.optString("citationsText", "");
            String linksText = result.optString("linksText", "");
            String text = key + "\n"
                    + authorsText.length() + " " + citationsText.length() + " "
                    + linksText.length() + " "
                    + result.optInt("authorCount", 0) + " "
                    + result.optInt("citationCount", 0) + " "
                    + result.optInt("linkCount", 0) + "\n"
                    + authorsText + citationsText + linksText;
            File cache = new File(context.getCacheDir(), CACHE_FILE);
            File temp = new File(context.getCacheDir(), CACHE_FILE + ".tmp");
            try (FileOutputStream out = new FileOutputStream(temp)) {
                out.write(text.getBytes(StandardCharsets.UTF_8));
            }
            if (!temp.renameTo(cache)) {
                // Cache é regenerável: falha aqui só custa varrer de novo.
                temp.delete();
            }
        } catch (Exception ignored) {
            // Cache é regenerável: falha aqui só custa varrer de novo.
        }
    }

    private static String[] parseAuthorYear(String rawAuthor) {
        String clean = stripTags(rawAuthor);
        Matcher match = AUTHOR_YEAR.matcher(clean);
        if (!match.matches()) return new String[]{clean, ""};
        String author = match.group(1).trim();
        String yearText = match.group(2).trim();
        Matcher yearMatch = YEAR_NUMBER.matcher(yearText);
        if (author.isEmpty() || !yearMatch.find()) {
            return new String[]{clean, ""};
        }
        int year = Integer.parseInt(yearMatch.group(1));
        String folded = yearText.toLowerCase(java.util.Locale.ROOT);
        if (folded.contains("a.c") || folded.contains("a. c")) year = -year;
        return new String[]{author, String.valueOf(year)};
    }

    private static String stripTags(String html) {
        String text = TAG.matcher(String.valueOf(html)).replaceAll("");
        text = decodeEntities(text);
        return text.replaceAll("\\s+", " ").trim();
    }

    private static String decodeEntities(String text) {
        String result = text
                .replace("&quot;", "\"")
                .replace("&apos;", "'")
                .replace("&lt;", "<")
                .replace("&gt;", ">")
                .replace("&nbsp;", " ");
        result = decodeNumericEntities(result, true);
        result = decodeNumericEntities(result, false);
        return result.replace("&amp;", "&");
    }

    private static String decodeNumericEntities(String text, boolean hex) {
        Pattern pattern = hex
                ? Pattern.compile("&#x([0-9a-fA-F]+);")
                : Pattern.compile("&#(\\d+);");
        Matcher matcher = pattern.matcher(text);
        StringBuffer out = new StringBuffer();
        while (matcher.find()) {
            int code;
            try {
                code = Integer.parseInt(matcher.group(1), hex ? 16 : 10);
            } catch (NumberFormatException e) {
                code = -1;
            }
            String replacement = code >= 0 && code <= 0x10FFFF
                    ? new String(Character.toChars(code)) : "";
            matcher.appendReplacement(out, Matcher.quoteReplacement(replacement));
        }
        matcher.appendTail(out);
        return out.toString();
    }

    private static String escapeField(String text) {
        return String.valueOf(text)
                .replace("\\", "\\\\")
                .replace("\t", "\\t")
                .replace("\n", "\\n")
                .replace("\r", "");
    }

    /** Mesmo algoritmo de catenaCitationFingerprint() no JS. */
    private static String fingerprint(String author, String work, String bodyHtml) {
        String text = author + "\u0000" + work + "\u0000" + bodyHtml.trim();
        int h1 = 0x811c9dc5;
        int h2 = 0x01000193 ^ 0x9e3779b9;
        for (int i = 0; i < text.length(); i++) {
            int code = text.charAt(i);
            h1 = (h1 ^ code) * 0x01000193;
            h2 = (h2 ^ (code + i)) * 0x85ebca6b;
            h2 ^= h2 >>> 13;
        }
        return String.format(java.util.Locale.ROOT, "%08x%08x", h1, h2);
    }
}

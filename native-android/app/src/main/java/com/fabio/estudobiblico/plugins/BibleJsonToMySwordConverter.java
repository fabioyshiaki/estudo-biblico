package com.fabio.estudobiblico.plugins;

import android.database.sqlite.SQLiteDatabase;
import android.database.sqlite.SQLiteStatement;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import java.text.Normalizer;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.Iterator;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Conversor nativo de Bíblias JSON e C (Edição Pastoral, Aparecida, Ave Maria, bible_data.c)
 * colocadas em EstudoBiblico/Download/ para módulos nativos MySword (.bbl.mybible)
 * salvos em EstudoBiblico/Modulos/Biblias/.
 */
public final class BibleJsonToMySwordConverter {

    private static final Pattern C_VERSE_LINE = Pattern.compile(
            "^\\s*\\{\\s*(\\d+)\\s*,\\s*(\\d+)\\s*,\\s*(\\d+)\\s*,\\s*\"((?:[^\"\\\\]|\\\\.)*)\"\\s*,\\s*\"((?:[^\"\\\\]|\\\\.)*)\"\\s*\\}\\s*,?\\s*$"
    );

    private static final Map<String, Integer> BOOK_KEY_MAP = buildBookKeyMap();

    private BibleJsonToMySwordConverter() {
    }

    private static final class BibleProfile {
        final String outputFileName;
        final String abbr;
        final String title;
        final String comments;

        BibleProfile(String outputFileName, String abbr, String title, String comments) {
            this.outputFileName = outputFileName;
            this.abbr = abbr;
            this.title = title;
            this.comments = comments;
        }
    }

    private static final class VerseRow {
        final int book;
        final int chapter;
        final int verse;
        final String scripture;

        VerseRow(int book, int chapter, int verse, String scripture) {
            this.book = book;
            this.chapter = chapter;
            this.verse = verse;
            this.scripture = scripture;
        }
    }

    public static JSObject convertInboxBibles(File downloadDir, File destBiblesDir, File backupsDir) {
        JSObject summary = new JSObject();
        JSArray converted = new JSArray();
        int convertedCount = 0;

        if (downloadDir == null || !downloadDir.exists() || !downloadDir.isDirectory()) {
            summary.put("convertedCount", 0);
            summary.put("moved", converted);
            return summary;
        }

        File targetDir = destBiblesDir;
        if (targetDir == null) {
            targetDir = new File(new File(AppWorkspaceStorage.getSubfolder("modules"), "Biblias").getAbsolutePath());
        }
        if (!targetDir.exists()) {
            targetDir.mkdirs();
        }

        File archiveDir = new File(
                backupsDir != null ? backupsDir : new File(AppWorkspaceStorage.getRootDir(), "Backups"),
                "FontesConvertidas"
        );

        List<File> candidates = collectCandidateFiles(downloadDir);
        for (File srcFile : candidates) {
            try {
                String low = srcFile.getName().toLowerCase(Locale.ROOT);
                BibleProfile profile = resolveProfile(srcFile.getName());
                List<VerseRow> verses = null;

                if (low.endsWith(".json")) {
                    verses = parseJsonBibleIfSupported(srcFile);
                } else if (low.endsWith(".c")) {
                    verses = parseCBibleIfSupported(srcFile);
                }

                if (verses == null || verses.size() < 200) {
                    continue;
                }

                File outFile = new File(targetDir, profile.outputFileName);
                writeMySwordBibleDatabase(outFile, profile, verses);

                if (outFile.exists() && outFile.length() > 16384) {
                    archiveSourceFile(srcFile, archiveDir);
                    convertedCount++;

                    JSObject entry = new JSObject();
                    entry.put("name", profile.outputFileName + " (de " + srcFile.getName() + ")");
                    entry.put("fromPath", srcFile.getAbsolutePath());
                    entry.put("toPath", outFile.getAbsolutePath());
                    entry.put("destinationKey", "modulesBibles");
                    entry.put("destinationLabel", "Módulos → Bíblias (" + verses.size() + " vers.)");
                    converted.put(entry);
                }
            } catch (Exception ignored) {
                // Se não for uma Bíblia suportada ou estiver corrompido, deixa para o fluxo normal do inbox
            }
        }

        summary.put("convertedCount", convertedCount);
        summary.put("moved", converted);
        return summary;
    }

    private static List<File> collectCandidateFiles(File downloadDir) {
        List<File> list = new ArrayList<>();
        File[] top = downloadDir.listFiles();
        if (top == null) return list;

        for (File f : top) {
            if (f == null || f.isHidden()) continue;
            if (f.isFile() && f.canRead() && isCandidateFileName(f.getName())) {
                list.add(f);
            } else if (f.isDirectory()) {
                File[] sub = f.listFiles();
                if (sub == null) continue;
                for (File sf : sub) {
                    if (sf != null && !sf.isHidden() && sf.isFile() && sf.canRead()
                            && isCandidateFileName(sf.getName())) {
                        list.add(sf);
                    }
                }
            }
        }
        return list;
    }

    private static boolean isCandidateFileName(String name) {
        if (name == null) return false;
        String low = name.trim().toLowerCase(Locale.ROOT);
        if (low.contains("backup") || low.startsWith("epigraph") || low.startsWith("deuterocanon")) {
            return false;
        }
        return low.endsWith(".json") || low.endsWith(".c");
    }

    private static BibleProfile resolveProfile(String fileName) {
        String low = fileName != null ? fileName.toLowerCase(Locale.ROOT) : "";
        if (low.contains("pastoral")) {
            return new BibleProfile(
                    "Pastoral.bbl.mybible",
                    "Pastoral",
                    "Bíblia Edição Pastoral",
                    "Convertida automaticamente a partir de " + fileName
            );
        }
        if (low.contains("aparecida")) {
            return new BibleProfile(
                    "Aparecida.bbl.mybible",
                    "Aparecida",
                    "Bíblia de Aparecida",
                    "Convertida automaticamente a partir de " + fileName
            );
        }
        if (low.contains("avemaria") || low.contains("ave_maria") || low.contains("ave-maria")) {
            return new BibleProfile(
                    "AveMaria.bbl.mybible",
                    "Ave Maria",
                    "Bíblia Ave Maria",
                    "Convertida automaticamente a partir de " + fileName
            );
        }
        if (low.contains("cnbb")) {
            return new BibleProfile(
                    "CNBB.bbl.mybible",
                    "CNBB",
                    "Bíblia Sagrada CNBB",
                    "Convertida automaticamente a partir de " + fileName
            );
        }
        if (low.contains("capuchinho") || low.contains("difusora")) {
            return new BibleProfile(
                    "Capuchinhos.bbl.mybible",
                    "Capuchinhos",
                    "Bíblia Difusora (Freis Capuchinhos)",
                    "Convertida automaticamente a partir de " + fileName
            );
        }
        if (low.equals("bible_data.c") || low.contains("jerusal")) {
            return new BibleProfile(
                    "Jerusalem_Importada.bbl.mybible",
                    "BJ (Imp.)",
                    "Bíblia de Jerusalém (Importada)",
                    "Convertida automaticamente a partir de " + fileName
            );
        }

        String base = fileName != null ? fileName.replaceFirst("\\.[^.]+$", "") : "Biblia";
        String cleanBase = base.replaceAll("[^A-Za-z0-9_-]", "");
        if (cleanBase.isEmpty()) cleanBase = "BibliaImportada";
        String shortAbbr = cleanBase.length() > 14 ? cleanBase.substring(0, 14) : cleanBase;
        return new BibleProfile(
                cleanBase + ".bbl.mybible",
                shortAbbr,
                "Bíblia " + base,
                "Convertida automaticamente a partir de " + fileName
        );
    }

    private static List<VerseRow> parseJsonBibleIfSupported(File file) throws Exception {
        // Verifica rapidamente o cabeçalho antes de carregar arquivos JSON grandes que não sejam Bíblias
        String head = readFileHeadUtf8(file, 4096);
        if (head.isEmpty() || !head.trim().startsWith("{")) {
            return null;
        }
        if (!head.contains("\"capitulos\"") && !head.contains("\"antigoTestamento\"")) {
            return null;
        }

        String fullText = readFileUtf8(file);
        JSONObject root = new JSONObject(fullText);

        // Formato 1: bibliaAveMaria.json { "antigoTestamento": [...], "novoTestamento": [...] }
        if (root.has("antigoTestamento") || root.has("novoTestamento")) {
            List<VerseRow> rows = new ArrayList<>(35500);
            extractTestamentArray(root.optJSONArray("antigoTestamento"), "antigo", rows);
            extractTestamentArray(root.optJSONArray("novoTestamento"), "novo", rows);
            return rows;
        }

        // Formato 2: pastoral.json / aparecida.json { "Gn": { "nome": "...", "capitulos": [...] }, ... }
        List<VerseRow> rows = new ArrayList<>(35500);
        Iterator<String> keys = root.keys();
        while (keys.hasNext()) {
            String key = keys.next();
            JSONObject bookObj = root.optJSONObject(key);
            if (bookObj == null) continue;
            JSONArray chaptersArr = bookObj.optJSONArray("capitulos");
            if (chaptersArr == null) continue;

            String nome = bookObj.optString("nome", "");
            String abrev = bookObj.optString("abreviacao", key);
            String testamento = bookObj.optString("testamento", "");
            int bookId = resolveBookId(nome, abrev, testamento, chaptersArr.length());
            if (bookId <= 0) continue;

            extractChaptersArray(bookId, chaptersArr, rows);
        }

        return rows;
    }

    private static void extractTestamentArray(JSONArray arr, String testamentHint, List<VerseRow> out) {
        if (arr == null) return;
        for (int i = 0; i < arr.length(); i++) {
            JSONObject bookObj = arr.optJSONObject(i);
            if (bookObj == null) continue;
            JSONArray chaptersArr = bookObj.optJSONArray("capitulos");
            if (chaptersArr == null) continue;

            String nome = bookObj.optString("nome", "");
            String abrev = bookObj.optString("abreviacao", "");
            int bookId = resolveBookId(nome, abrev, testamentHint, chaptersArr.length());
            if (bookId <= 0) continue;

            extractChaptersArray(bookId, chaptersArr, out);
        }
    }

    private static void extractChaptersArray(int bookId, JSONArray chaptersArr, List<VerseRow> out) {
        for (int c = 0; c < chaptersArr.length(); c++) {
            JSONObject chObj = chaptersArr.optJSONObject(c);
            if (chObj == null) continue;
            int chapterNum = chObj.optInt("capitulo", c + 1);
            if (chapterNum <= 0) continue;
            JSONArray versesArr = chObj.optJSONArray("versiculos");
            if (versesArr == null) continue;

            for (int v = 0; v < versesArr.length(); v++) {
                JSONObject vObj = versesArr.optJSONObject(v);
                if (vObj == null) continue;
                int verseNum = vObj.optInt("versiculo", v + 1);
                String text = cleanVerseScripture(vObj.optString("texto", ""));
                if (verseNum > 0 && !text.isEmpty()) {
                    out.add(new VerseRow(bookId, chapterNum, verseNum, text));
                }
            }
        }
    }

    private static List<VerseRow> parseCBibleIfSupported(File file) throws Exception {
        String head = readFileHeadUtf8(file, 4096);
        if (!head.contains("Verso") && !head.contains("biblia[]")) {
            return null;
        }

        List<VerseRow> rows = new ArrayList<>(35500);
        int lastBook = -1;
        int lastChapter = -1;
        int lastVerse = 0;

        try (BufferedReader br = new BufferedReader(
                new InputStreamReader(new FileInputStream(file), StandardCharsets.UTF_8), 32768)) {
            String line;
            while ((line = br.readLine()) != null) {
                if (line.indexOf('{') < 0 || line.indexOf('"') < 0) continue;
                Matcher m = C_VERSE_LINE.matcher(line);
                if (!m.matches()) continue;

                int rawBook = Integer.parseInt(m.group(1));
                int chapter = Integer.parseInt(m.group(2));
                int verse = Integer.parseInt(m.group(3));
                String bookName = unescapeCString(m.group(4));
                String rawText = unescapeCString(m.group(5));
                String text = cleanVerseScripture(rawText);

                if (chapter <= 0 || verse <= 0 || text.isEmpty()) continue;

                String testHint = rawBook >= 47 ? "novo" : "antigo";
                int bookId = resolveBookId(bookName, "", testHint, 0);
                if (bookId <= 0) continue;

                // Filtra cabeçalhos espúrios gravados como versículo no arquivo C (ex.: {1, 20, 20, "Gênesis", "Abraão em Gerara"})
                boolean isSpuriousHeading = (bookId == lastBook && chapter == lastChapter)
                        && (verse == chapter)
                        && (verse > lastVerse + 1)
                        && (text.length() < 85)
                        && !endsWithSentencePunctuation(text);
                if (isSpuriousHeading) {
                    continue;
                }

                rows.add(new VerseRow(bookId, chapter, verse, text));
                lastBook = bookId;
                lastChapter = chapter;
                lastVerse = verse;
            }
        }

        return rows;
    }

    private static boolean endsWithSentencePunctuation(String text) {
        if (text == null || text.isEmpty()) return false;
        char c = text.charAt(text.length() - 1);
        return c == '.' || c == '!' || c == '?' || c == ';' || c == ':' || c == '"' || c == '”' || c == '»';
    }

    private static String unescapeCString(String s) {
        if (s == null || s.isEmpty()) return "";
        StringBuilder sb = new StringBuilder(s.length());
        for (int i = 0; i < s.length(); i++) {
            char ch = s.charAt(i);
            if (ch == '\\' && i + 1 < s.length()) {
                char next = s.charAt(++i);
                if (next == 'n') sb.append('\n');
                else if (next == 'r') sb.append(' ');
                else if (next == 't') sb.append(' ');
                else sb.append(next);
            } else {
                sb.append(ch);
            }
        }
        return sb.toString();
    }

    private static String cleanVerseScripture(String raw) {
        if (raw == null) return "";
        String s = raw
                .replace("\u00AD", "")
                .replace("\u200B", "")
                .replace("\uFEFF", "")
                .replace('\u00A0', ' ')
                .replace("\r\n", "\n")
                .replace('\r', '\n');

        // Converte quebras poéticas (<br> ou \n) em marcador nativo MySword <CM>
        s = s.replaceAll("(?i)<br\\s*/?>\\s*\\n?", "<CM>");
        s = s.replaceAll("\\s*\\n+\\s*", "<CM>");
        s = s.replaceAll("(<CM>){2,}", "<CM>");
        s = s.replaceAll("^(?:<CM>)+", "");
        s = s.replaceAll("(?:<CM>)+$", "");

        // Remove asterisco solto de chamada de nota no final de frase (ex.: Ave Maria)
        s = s.replaceAll("([.?!\"”’')\\]])\\*", "$1");
        s = s.replaceAll("\\s{2,}", " ");
        return s.trim();
    }

    private static void writeMySwordBibleDatabase(File outFile, BibleProfile profile, List<VerseRow> verses) throws Exception {
        File tmpFile = new File(outFile.getParentFile(), outFile.getName() + ".tmp");
        if (tmpFile.exists()) {
            tmpFile.delete();
        }

        boolean hasOt = false;
        boolean hasNt = false;
        boolean hasDc = false;
        for (VerseRow r : verses) {
            if (r.book >= 1 && r.book <= 39) hasOt = true;
            else if (r.book >= 40 && r.book <= 66) hasNt = true;
            else if (r.book >= 67) hasDc = true;
        }

        SQLiteDatabase db = null;
        try {
            db = SQLiteDatabase.openOrCreateDatabase(tmpFile, null);
            db.beginTransaction();
            try {
                db.execSQL(
                        "CREATE TABLE Details (" +
                                "Description NVARCHAR(255), " +
                                "Title NVARCHAR(255), " +
                                "Abbreviation NVARCHAR(50), " +
                                "Comments TEXT, " +
                                "Version TEXT, " +
                                "VersionDate DATETIME, " +
                                "PublishDate TEXT, " +
                                "RightToLeft BOOL, " +
                                "OT BOOL, " +
                                "NT BOOL, " +
                                "Apocrypha BOOL, " +
                                "Strong BOOL, " +
                                "Language NVARCHAR(10)" +
                                ")"
                );

                db.execSQL(
                        "CREATE TABLE Bible (" +
                                "Book INT, " +
                                "Chapter INT, " +
                                "Verse INT, " +
                                "Scripture TEXT" +
                                ")"
                );

                SQLiteStatement insDetails = db.compileStatement(
                        "INSERT INTO Details (Description, Title, Abbreviation, Comments, Version, PublishDate, RightToLeft, OT, NT, Apocrypha, Strong, Language) " +
                                "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
                );
                insDetails.bindString(1, profile.title);
                insDetails.bindString(2, profile.title);
                insDetails.bindString(3, profile.abbr);
                insDetails.bindString(4, profile.comments);
                insDetails.bindString(5, "1.0");
                insDetails.bindString(6, "2026");
                insDetails.bindLong(7, 0);
                insDetails.bindLong(8, hasOt ? 1 : 0);
                insDetails.bindLong(9, hasNt ? 1 : 0);
                insDetails.bindLong(10, hasDc ? 1 : 0);
                insDetails.bindLong(11, 0);
                insDetails.bindString(12, "pt");
                insDetails.executeInsert();
                insDetails.close();

                SQLiteStatement insBible = db.compileStatement(
                        "INSERT INTO Bible (Book, Chapter, Verse, Scripture) VALUES (?, ?, ?, ?)"
                );
                for (VerseRow r : verses) {
                    insBible.clearBindings();
                    insBible.bindLong(1, r.book);
                    insBible.bindLong(2, r.chapter);
                    insBible.bindLong(3, r.verse);
                    insBible.bindString(4, r.scripture);
                    insBible.executeInsert();
                }
                insBible.close();

                db.execSQL("CREATE INDEX bible_index ON Bible (Book, Chapter, Verse)");
                db.setTransactionSuccessful();
            } finally {
                db.endTransaction();
            }
        } finally {
            if (db != null) {
                try {
                    db.close();
                } catch (Exception ignored) {
                }
            }
        }

        if (outFile.exists()) {
            outFile.delete();
        }
        if (!tmpFile.renameTo(outFile)) {
            copyFile(tmpFile, outFile);
            tmpFile.delete();
        }
    }

    private static void archiveSourceFile(File srcFile, File archiveDir) {
        try {
            if (!archiveDir.exists()) {
                archiveDir.mkdirs();
            }
            File dest = new File(archiveDir, srcFile.getName());
            if (dest.exists()) {
                String base = srcFile.getName();
                dest = new File(archiveDir, System.currentTimeMillis() + "_" + base);
            }
            if (!srcFile.renameTo(dest)) {
                copyFile(srcFile, dest);
                srcFile.delete();
            }
        } catch (Exception ignored) {
        }
    }

    private static void copyFile(File src, File dst) throws Exception {
        byte[] buf = new byte[16384];
        try (FileInputStream in = new FileInputStream(src);
             FileOutputStream out = new FileOutputStream(dst)) {
            int n;
            while ((n = in.read(buf)) > 0) {
                out.write(buf, 0, n);
            }
        }
    }

    private static String readFileHeadUtf8(File file, int maxBytes) throws Exception {
        byte[] buf = new byte[maxBytes];
        try (FileInputStream in = new FileInputStream(file)) {
            int n = in.read(buf, 0, maxBytes);
            if (n <= 0) return "";
            return new String(buf, 0, n, StandardCharsets.UTF_8);
        }
    }

    private static String readFileUtf8(File file) throws Exception {
        ByteArrayOutputStream baos = new ByteArrayOutputStream((int) Math.min(file.length(), 8 * 1024 * 1024));
        byte[] buf = new byte[16384];
        try (FileInputStream in = new FileInputStream(file)) {
            int n;
            while ((n = in.read(buf)) > 0) {
                baos.write(buf, 0, n);
            }
        }
        return baos.toString("UTF-8");
    }

    private static String normalizeKey(String raw) {
        if (raw == null) return "";
        String nfd = Normalizer.normalize(raw, Normalizer.Form.NFD);
        String noAccents = nfd.replaceAll("\\p{InCombiningDiacriticalMarks}+", "");
        String low = noAccents.toLowerCase(Locale.ROOT)
                .replace("º", "")
                .replace("ª", "")
                .replaceAll("^iii\\s+", "3")
                .replaceAll("^ii\\s+", "2")
                .replaceAll("^i\\s+", "1")
                .replaceAll("[^a-z0-9]", "");
        return low;
    }

    private static int resolveBookId(String name, String abbr, String testamentHint, int chaptersCount) {
        String rawNameLow = name != null ? name.trim().toLowerCase(Locale.ROOT) : "";
        String rawAbbrLow = abbr != null ? abbr.trim().toLowerCase(Locale.ROOT) : "";
        String testLow = testamentHint != null ? testamentHint.trim().toLowerCase(Locale.ROOT) : "";

        // Desambiguação explícita entre Jó (18) e João (43)
        if ("jó".equals(rawNameLow) || "jó".equals(rawAbbrLow) || "job".equals(rawNameLow)) {
            return 18;
        }
        if (rawNameLow.contains("joão") && !rawNameLow.startsWith("1") && !rawNameLow.startsWith("2") && !rawNameLow.startsWith("3")) {
            return 43;
        }

        String normName = normalizeKey(name);
        String normAbbr = normalizeKey(abbr);

        if ("jo".equals(normName) || "jo".equals(normAbbr)) {
            if (testLow.startsWith("ant") || "at".equals(testLow) || "ot".equals(testLow)) return 18;
            if (testLow.startsWith("nov") || "nt".equals(testLow)) return 43;
            return chaptersCount > 25 ? 18 : 43;
        }

        Integer hit = BOOK_KEY_MAP.get(normName);
        if (hit != null) return hit;

        hit = BOOK_KEY_MAP.get(normAbbr);
        if (hit != null) return hit;

        // Prefixo sem "sao" / "livro de" / "carta de"
        String stripped = normName
                .replaceFirst("^(?:evangelhode|evangelhosegundo|sao|livrodo|livrode|cartade|epistolade|profeciade)", "");
        hit = BOOK_KEY_MAP.get(stripped);
        if (hit != null) return hit;

        return 0;
    }

    private static Map<String, Integer> buildBookKeyMap() {
        Map<String, Integer> m = new HashMap<>();
        putKeys(m, 1, "gn", "gen", "genesis");
        putKeys(m, 2, "ex", "exo", "exodo");
        putKeys(m, 3, "lv", "lev", "levitico");
        putKeys(m, 4, "nm", "num", "numeros");
        putKeys(m, 5, "dt", "deut", "deuteronomio");
        putKeys(m, 6, "js", "jos", "josue");
        putKeys(m, 7, "jz", "jui", "juizes");
        putKeys(m, 8, "rt", "rut", "rute");
        putKeys(m, 9, "1sm", "1sam", "1samuel", "isamuel");
        putKeys(m, 10, "2sm", "2sam", "2samuel", "iisamuel");
        putKeys(m, 11, "1rs", "1re", "1reis", "ireis");
        putKeys(m, 12, "2rs", "2re", "2reis", "iireis");
        putKeys(m, 13, "1cr", "1cro", "1cronicas", "icronicas");
        putKeys(m, 14, "2cr", "2cro", "2cronicas", "iicronicas");
        putKeys(m, 15, "ed", "esd", "esdras");
        putKeys(m, 16, "ne", "nee", "neemias");
        putKeys(m, 17, "et", "est", "ester");
        putKeys(m, 18, "job");
        putKeys(m, 19, "sl", "sal", "salmo", "salmos");
        putKeys(m, 20, "pv", "pr", "prov", "proverbios");
        putKeys(m, 21, "ec", "ecl", "eclesiastes", "coelet", "qohelet");
        putKeys(m, 22, "ct", "cant", "cantares", "cantico", "canticos", "canticodoscanticos", "cantaresdesalomao");
        putKeys(m, 23, "is", "isa", "isaias");
        putKeys(m, 24, "jr", "jer", "jeremias");
        putKeys(m, 25, "lm", "lam", "lamentacoes", "lamentacoesdejeremias");
        putKeys(m, 26, "ez", "eze", "ezequiel");
        putKeys(m, 27, "dn", "dan", "daniel");
        putKeys(m, 28, "os", "ose", "oseias");
        putKeys(m, 29, "jl", "joe", "joel");
        putKeys(m, 30, "am", "amo", "amos");
        putKeys(m, 31, "ob", "ab", "abd", "obadias", "abdias");
        putKeys(m, 32, "jn", "jon", "jonas");
        putKeys(m, 33, "mq", "miq", "miqueias");
        putKeys(m, 34, "na", "nau", "naum");
        putKeys(m, 35, "hc", "hab", "habacuque", "habacuc");
        putKeys(m, 36, "sf", "sof", "sofonias");
        putKeys(m, 37, "ag", "age", "ageu");
        putKeys(m, 38, "zc", "zac", "zacarias");
        putKeys(m, 39, "ml", "mal", "malaquias");
        putKeys(m, 40, "mt", "mat", "mateus", "saomateus");
        putKeys(m, 41, "mc", "mar", "marcos", "saomarcos");
        putKeys(m, 42, "lc", "luc", "lucas", "saolucas");
        putKeys(m, 43, "joa", "joao", "saojoao");
        putKeys(m, 44, "at", "ato", "atos", "atosdosapostolos");
        putKeys(m, 45, "rm", "rom", "romanos");
        putKeys(m, 46, "1co", "1cor", "1corintios", "icorintios");
        putKeys(m, 47, "2co", "2cor", "2corintios", "iicorintios");
        putKeys(m, 48, "gl", "gal", "galatas");
        putKeys(m, 49, "ef", "efe", "efesios");
        putKeys(m, 50, "fp", "fl", "fil", "filipenses");
        putKeys(m, 51, "cl", "col", "colossenses");
        putKeys(m, 52, "1ts", "1tes", "1tessalonicenses", "itessalonicenses");
        putKeys(m, 53, "2ts", "2tes", "2tessalonicenses", "iitessalonicenses");
        putKeys(m, 54, "1tm", "1tim", "1timoteo", "itimoteo");
        putKeys(m, 55, "2tm", "2tim", "2timoteo", "iitimoteo");
        putKeys(m, 56, "tt", "tit", "tito");
        putKeys(m, 57, "fm", "flm", "filemom", "filemon");
        putKeys(m, 58, "hb", "heb", "hebreus");
        putKeys(m, 59, "tg", "tia", "tiago", "saotiago");
        putKeys(m, 60, "1pe", "1pd", "1ped", "1pedro", "ipedro");
        putKeys(m, 61, "2pe", "2pd", "2ped", "2pedro", "iipedro");
        putKeys(m, 62, "1jo", "1joao", "ijoao", "1saojoao");
        putKeys(m, 63, "2jo", "2joao", "iijoao", "2saojoao");
        putKeys(m, 64, "3jo", "3joao", "iiijoao", "3saojoao");
        putKeys(m, 65, "jd", "jud", "judas", "saojudas");
        putKeys(m, 66, "ap", "apo", "apocalipse");
        putKeys(m, 67, "tb", "tob", "tobias");
        putKeys(m, 68, "jt", "jdt", "judite");
        putKeys(m, 69, "sb", "sab", "sabedoria");
        putKeys(m, 70, "eclo", "ecli", "sir", "eclesiastico", "siracida", "siracides", "benSira".toLowerCase(Locale.ROOT));
        putKeys(m, 71, "br", "bar", "baruc", "baruque");
        putKeys(m, 72, "1mc", "1mac", "1macabeus", "imacabeus");
        putKeys(m, 73, "2mc", "2mac", "2macabeus", "iimacabeus");
        return m;
    }

    private static void putKeys(Map<String, Integer> map, int id, String... keys) {
        for (String k : keys) {
            if (k != null && !k.isEmpty()) {
                map.put(k, id);
            }
        }
    }
}

// FIM BibleJsonToMySwordConverter.java

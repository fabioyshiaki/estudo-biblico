package com.fabio.estudobiblico.plugins;

import android.os.Environment;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;

import java.io.File;
import java.io.FileOutputStream;
import java.nio.charset.StandardCharsets;
import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.Map;

/**
 * Gerenciador da pasta pública de trabalho do aplicativo no armazenamento interno do Android
 * (/storage/emulated/0/EstudoBiblico — mesmo nível de Documents e Download).
 * - Cria automaticamente a pasta de entrada `Download/` e todas as subpastas de destino
 *   para Backups, Bancos de Dados (isolados por autor/projeto), Módulos, Dados Brutos e Exportações.
 * - Fornece o catálogo de pastas de destino exibido no popup quando algum arquivo em
 *   `EstudoBiblico/Download` não é reconhecido automaticamente.
 * - Detecta os arquivos do ecossistema Clear-Bible e localiza `macula_bible.db`.
 */
public final class AppWorkspaceStorage {

    public static final String ROOT_FOLDER_NAME = "EstudoBiblico";

    private static final LinkedHashMap<String, String> SUBFOLDERS = new LinkedHashMap<>();
    private static final LinkedHashMap<String, String> FOLDER_LABELS = new LinkedHashMap<>();

    static {
        addFolder("downloadInbox", "Download", "Caixa de Entrada (Download)");

        addFolder("backups", "Backups", "Backups (Geral)");
        addFolder("backupsExegesis", "Backups/Exegese", "Backups → Exegese");
        addFolder("backupsSettings", "Backups/Configuracoes", "Backups → Configurações");

        addFolder("databases", "Bancos", "Bancos de Dados (Geral)");
        addFolder("maculaDbDir", "Bancos/MACULA", "Bancos → Texto Original (Clear-Bible)");
        addFolder("centerBlcDbDir", "Bancos/CenterBLC", "Bancos → CenterBLC (Septuaginta / N1904)");
        addFolder("stepBibleDbDir", "Bancos/STEPBible", "Bancos → STEPBible (Tyndale House)");
        addFolder("etcbcDbDir", "Bancos/ETCBC", "Bancos → ETCBC (BHSA / Peshitta)");
        addFolder("bibCritDbDir", "Bancos/BibCrit", "Bancos → BibCrit (Crítica Textual)");
        addFolder("openTextDbDir", "Bancos/OpenText", "Bancos → OpenText.org (SFL NT)");
        addFolder("openScripturesDbDir", "Bancos/OpenScriptures", "Bancos → Open Scriptures (BDB Raízes)");
        addFolder("chJensenDbDir", "Bancos/CHJensen", "Bancos → C. H. Jensen (Papéis Semânticos)");
        addFolder("nuBereaDbDir", "Bancos/NuBerea", "Bancos → NuBerea (Gramática Unificada)");
        addFolder("sacrificesDbDir", "Bancos/Sacrificios", "Bancos → Sistema Sacrificial Bíblico");
        addFolder("peopleDbDir", "Bancos/Pessoas", "Bancos → Pessoas / Genealogia");
        addFolder("indicesDbDir", "Bancos/Indices", "Bancos → Índices Auxiliares");

        addFolder("modules", "Modulos", "Módulos (Geral)");
        addFolder("modulesBibles", "Modulos/Biblias", "Módulos → Bíblias");
        addFolder("modulesCommentaries", "Modulos/Comentarios", "Módulos → Comentários");
        addFolder("modulesDictionaries", "Modulos/Dicionarios", "Módulos → Dicionários e Léxicos");
        addFolder("modulesLibrary", "Modulos/Biblioteca", "Módulos → Biblioteca (PDF / EPUB)");
        addFolder("modulesMaps", "Modulos/Mapas", "Módulos → Mapas e Geografia");
        addFolder("modulesExegesis", "Modulos/Exegese", "Módulos → Exegese e Livros");
        addFolder("modulesApplications", "Modulos/Aplicacoes", "Módulos → Aplicações (.ebapp)");

        addFolder("rawData", "DadosBrutos", "Dados Brutos");
        addFolder("clearBibleRoot", "DadosBrutos/ClearBible", "Dados Brutos → Clear-Bible");
        addFolder("clearMaculaHebrew", "DadosBrutos/ClearBible/macula-hebrew", "Dados Brutos → MACULA Hebrew");
        addFolder("clearMaculaGreek", "DadosBrutos/ClearBible/macula-greek", "Dados Brutos → MACULA Greek");
        addFolder("clearNtConditionals", "DadosBrutos/ClearBible/nt-conditionals", "Dados Brutos → NT Conditionals");
        addFolder("clearSpeakerQuotations", "DadosBrutos/ClearBible/speaker-quotations", "Dados Brutos → Speaker Quotations");

        addFolder("exports", "Exportacoes", "Exportações");
    }

    private static void addFolder(String key, String relativePath, String label) {
        SUBFOLDERS.put(key, relativePath);
        FOLDER_LABELS.put(key, label);
    }

    private AppWorkspaceStorage() {
    }

    public static File getRootDir() {
        File extRoot = Environment.getExternalStorageDirectory();
        if (extRoot == null) {
            extRoot = new File("/storage/emulated/0");
        }
        return new File(extRoot, ROOT_FOLDER_NAME);
    }

    public static File getDownloadInboxDir() {
        return getSubfolder("downloadInbox");
    }

    public static File getSubfolder(String key) {
        String rel = SUBFOLDERS.get(key);
        if (rel == null || rel.trim().isEmpty()) {
            return getRootDir();
        }
        return new File(getRootDir(), rel);
    }

    public static String getFolderLabel(String key) {
        String lbl = FOLDER_LABELS.get(key);
        return lbl != null ? lbl : (key != null ? key : ROOT_FOLDER_NAME);
    }

    public static boolean isValidDestinationKey(String key) {
        return key != null && SUBFOLDERS.containsKey(key) && !"downloadInbox".equals(key);
    }

    public static boolean isExternalDbDestinationKey(String key) {
        return "centerBlcDbDir".equals(key)
                || "stepBibleDbDir".equals(key)
                || "etcbcDbDir".equals(key)
                || "bibCritDbDir".equals(key)
                || "openTextDbDir".equals(key)
                || "openScripturesDbDir".equals(key)
                || "chJensenDbDir".equals(key)
                || "nuBereaDbDir".equals(key)
                || "sacrificesDbDir".equals(key);
    }

    /**
     * Determina a subpasta isolada de autor dentro de `EstudoBiblico/Bancos/` a partir do
     * `project_id` gravado em `source_meta` (ou do nome do arquivo como fallback).
     */
    public static String resolveExternalDbDestinationKey(String projectId, String fileName) {
        String pid = projectId != null ? projectId.trim().toLowerCase(Locale.ROOT) : "";
        String fname = fileName != null ? fileName.trim().toLowerCase(Locale.ROOT) : "";
        String combined = pid + " " + fname;

        if (pid.startsWith("centerblc") || combined.contains("centerblc")) {
            return "centerBlcDbDir";
        }
        if (pid.startsWith("stepbible") || combined.contains("stepbible")) {
            return "stepBibleDbDir";
        }
        if (pid.startsWith("etcbc") || combined.contains("etcbc") || combined.contains("bhsa") || combined.contains("peshitta")) {
            return "etcbcDbDir";
        }
        if (pid.startsWith("bibcrit") || combined.contains("bibcrit")) {
            return "bibCritDbDir";
        }
        if (pid.startsWith("opentext") || combined.contains("opentext")) {
            return "openTextDbDir";
        }
        if (pid.startsWith("openscriptures") || pid.contains("hebrew_lexicon") || combined.contains("hebrew_lexicon")) {
            return "openScripturesDbDir";
        }
        if (pid.startsWith("chjensen") || pid.contains("semantic_roles") || combined.contains("semantic_roles")) {
            return "chJensenDbDir";
        }
        if (pid.startsWith("nuberea") || combined.contains("nuberea")) {
            return "nuBereaDbDir";
        }
        if (pid.startsWith("biblical_sacrifices") || pid.contains("sacrific") || combined.contains("sacrific")) {
            return "sacrificesDbDir";
        }
        return "databases";
    }

    public static File getDefaultMaculaDbFile() {
        return new File(getSubfolder("maculaDbDir"), "macula_bible.db");
    }

    public static boolean isInsideDownloadInbox(String candidatePath) {
        if (candidatePath == null || candidatePath.trim().isEmpty()) return false;
        try {
            String inboxCanon = getDownloadInboxDir().getCanonicalPath();
            String fileCanon = new File(candidatePath.trim()).getCanonicalPath();
            return fileCanon.startsWith(inboxCanon + File.separator);
        } catch (Exception e) {
            return false;
        }
    }

    public static boolean isInsideMaculaDbDir(String candidatePath) {
        if (candidatePath == null || candidatePath.trim().isEmpty()) return false;
        try {
            String dirCanon = getSubfolder("maculaDbDir").getCanonicalPath();
            String fileCanon = new File(candidatePath.trim()).getCanonicalPath();
            return fileCanon.equals(dirCanon) || fileCanon.startsWith(dirCanon + File.separator);
        } catch (Exception e) {
            return false;
        }
    }

    public static JSArray getDestinationChoices() {
        String[] orderedKeys = new String[]{
                "modulesBibles",
                "modulesCommentaries",
                "modulesDictionaries",
                "modulesLibrary",
                "modulesMaps",
                "modulesExegesis",
                "modulesApplications",
                "maculaDbDir",
                "centerBlcDbDir",
                "stepBibleDbDir",
                "etcbcDbDir",
                "bibCritDbDir",
                "openTextDbDir",
                "openScripturesDbDir",
                "chJensenDbDir",
                "nuBereaDbDir",
                "sacrificesDbDir",
                "peopleDbDir",
                "indicesDbDir",
                "backups",
                "backupsExegesis",
                "backupsSettings",
                "clearMaculaHebrew",
                "clearMaculaGreek",
                "clearNtConditionals",
                "clearSpeakerQuotations",
                "exports"
        };

        JSArray arr = new JSArray();
        for (String key : orderedKeys) {
            String rel = SUBFOLDERS.get(key);
            if (rel == null) continue;
            JSObject obj = new JSObject();
            obj.put("key", key);
            obj.put("label", getFolderLabel(key));
            obj.put("relativePath", ROOT_FOLDER_NAME + "/" + rel);
            obj.put("path", getSubfolder(key).getAbsolutePath());
            arr.put(obj);
        }
        return arr;
    }

    /**
     * Garante a criação da pasta raiz /storage/emulated/0/EstudoBiblico e de todas as subpastas.
     */
    public static JSObject ensureWorkspaceTree() {
        File root = getRootDir();
        boolean rootCreated = false;
        if (!root.exists()) {
            rootCreated = root.mkdirs();
        }
        boolean rootReady = root.exists() && root.isDirectory();

        int createdCount = rootCreated ? 1 : 0;
        int existingCount = (rootReady && !rootCreated) ? 1 : 0;
        int failedCount = rootReady ? 0 : 1;

        JSObject foldersMap = new JSObject();
        JSArray createdPaths = new JSArray();
        JSArray failedPaths = new JSArray();

        foldersMap.put("root", root.getAbsolutePath());

        for (Map.Entry<String, String> entry : SUBFOLDERS.entrySet()) {
            File dir = new File(root, entry.getValue());
            boolean existed = dir.exists() && dir.isDirectory();
            if (!existed) {
                if (dir.mkdirs()) {
                    createdCount++;
                    createdPaths.put(dir.getAbsolutePath());
                } else if (dir.exists() && dir.isDirectory()) {
                    existingCount++;
                } else {
                    failedCount++;
                    failedPaths.put(dir.getAbsolutePath());
                }
            } else {
                existingCount++;
            }
            foldersMap.put(entry.getKey(), dir.getAbsolutePath());
        }

        if (rootReady) {
            writeReadmeIfMissing(root);
        }

        JSObject ret = new JSObject();
        ret.put("ok", rootReady && failedCount == 0);
        ret.put("rootPath", root.getAbsolutePath());
        ret.put("downloadInboxPath", getDownloadInboxDir().getAbsolutePath());
        ret.put("canWrite", rootReady && root.canWrite());
        ret.put("createdCount", createdCount);
        ret.put("existingCount", existingCount);
        ret.put("failedCount", failedCount);
        ret.put("folders", foldersMap);
        ret.put("destinations", getDestinationChoices());
        ret.put("createdPaths", createdPaths);
        ret.put("failedPaths", failedPaths);
        return ret;
    }

    /**
     * Inspeciona os arquivos baixados do ecossistema Clear-Bible e os bancos SQLite prontos
     * dentro de EstudoBiblico/DadosBrutos/ClearBible e EstudoBiblico/Bancos/MACULA.
     */
    public static JSObject inspectClearBibleWorkspace(String savedMaculaDbPath) {
        JSObject treeInfo = ensureWorkspaceTree();

        File heDir = getSubfolder("clearMaculaHebrew");
        File grDir = getSubfolder("clearMaculaGreek");
        File condDir = getSubfolder("clearNtConditionals");
        File spkDir = getSubfolder("clearSpeakerQuotations");
        File maculaDir = getSubfolder("maculaDbDir");

        JSArray items = new JSArray();
        int foundEssential = 0;
        int totalEssential = 0;

        // 1. MACULA Hebrew — TSV principal
        totalEssential++;
        File heTsv = findFirstExistingFile(heDir, new String[]{
                "WLC/tsv/macula-hebrew.tsv",
                "macula-hebrew.tsv",
                "macula-hebrew-main/WLC/tsv/macula-hebrew.tsv",
                "tsv/macula-hebrew.tsv"
        });
        if (heTsv != null) foundEssential++;
        items.put(buildCheckItem(
                "macula_hebrew_tsv",
                "MACULA Hebrew (WLC TSV)",
                heDir.getAbsolutePath(),
                "WLC/tsv/macula-hebrew.tsv",
                "https://github.com/Clear-Bible/macula-hebrew/blob/main/WLC/tsv/macula-hebrew.tsv",
                true,
                heTsv
        ));

        // 2. MACULA Hebrew — Árvores Lowfat (Onda 3)
        File heLowfatDir = findFirstExistingDir(heDir, new String[]{
                "WLC/lowfat",
                "macula-hebrew-main/WLC/lowfat",
                "lowfat"
        });
        items.put(buildCheckDirItem(
                "macula_hebrew_lowfat",
                "MACULA Hebrew (Árvores Sintáticas Lowfat — Onda 3)",
                heDir.getAbsolutePath(),
                "WLC/lowfat/",
                "https://github.com/Clear-Bible/macula-hebrew/tree/main/WLC/lowfat",
                false,
                heLowfatDir
        ));

        // 3. MACULA Greek — SBLGNT TSV
        totalEssential++;
        File grSblTsv = findFirstExistingFile(grDir, new String[]{
                "SBLGNT/tsv/macula-greek-SBLGNT.tsv",
                "macula-greek-SBLGNT.tsv",
                "macula-greek-main/SBLGNT/tsv/macula-greek-SBLGNT.tsv",
                "tsv/macula-greek-SBLGNT.tsv"
        });
        if (grSblTsv != null) foundEssential++;
        items.put(buildCheckItem(
                "macula_greek_sblgnt_tsv",
                "MACULA Greek — SBLGNT (TSV)",
                grDir.getAbsolutePath(),
                "SBLGNT/tsv/macula-greek-SBLGNT.tsv",
                "https://github.com/Clear-Bible/macula-greek/blob/main/SBLGNT/tsv/macula-greek-SBLGNT.tsv",
                true,
                grSblTsv
        ));

        // 4. MACULA Greek — Nestle 1904 TSV
        totalEssential++;
        File grN1904Tsv = findFirstExistingFile(grDir, new String[]{
                "Nestle1904/tsv/macula-greek-Nestle1904.tsv",
                "macula-greek-Nestle1904.tsv",
                "macula-greek-main/Nestle1904/tsv/macula-greek-Nestle1904.tsv",
                "tsv/macula-greek-Nestle1904.tsv"
        });
        if (grN1904Tsv != null) foundEssential++;
        items.put(buildCheckItem(
                "macula_greek_n1904_tsv",
                "MACULA Greek — Nestle 1904 (TSV)",
                grDir.getAbsolutePath(),
                "Nestle1904/tsv/macula-greek-Nestle1904.tsv",
                "https://github.com/Clear-Bible/macula-greek/blob/main/Nestle1904/tsv/macula-greek-Nestle1904.tsv",
                true,
                grN1904Tsv
        ));

        // 5. MACULA Greek — Camadas extras Clear (synonyms, adjunct-types, wordsense, mappings)
        File grClearDir = findFirstExistingDir(grDir, new String[]{
                "sources/Clear",
                "macula-greek-main/sources/Clear",
                "Clear"
        });
        items.put(buildCheckDirItem(
                "macula_greek_clear_sources",
                "MACULA Greek — Sinônimos, Adjuntos e Sentidos (sources/Clear)",
                grDir.getAbsolutePath(),
                "sources/Clear/",
                "https://github.com/Clear-Bible/macula-greek/tree/main/sources/Clear",
                false,
                grClearDir
        ));

        // 6. MACULA Greek — Árvores Lowfat (Onda 3)
        File grLowfatDir = findFirstExistingDir(grDir, new String[]{
                "SBLGNT/lowfat",
                "macula-greek-main/SBLGNT/lowfat",
                "Nestle1904/lowfat",
                "macula-greek-main/Nestle1904/lowfat"
        });
        items.put(buildCheckDirItem(
                "macula_greek_lowfat",
                "MACULA Greek (Árvores Sintáticas Lowfat — Onda 3)",
                grDir.getAbsolutePath(),
                "SBLGNT/lowfat/",
                "https://github.com/Clear-Bible/macula-greek/tree/main/SBLGNT/lowfat",
                false,
                grLowfatDir
        ));

        // 7. NT Conditionals — SBLGNT JSON
        totalEssential++;
        File condSbl = findFirstExistingFile(condDir, new String[]{
                "data/json/nt-conditionals-sblgnt.json",
                "nt-conditionals-sblgnt.json",
                "nt-conditionals-main/data/json/nt-conditionals-sblgnt.json",
                "json/nt-conditionals-sblgnt.json"
        });
        if (condSbl != null) foundEssential++;
        items.put(buildCheckItem(
                "nt_conditionals_sblgnt",
                "NT Conditionals — SBLGNT (JSON)",
                condDir.getAbsolutePath(),
                "data/json/nt-conditionals-sblgnt.json",
                "https://github.com/Clear-Bible/nt-conditionals/blob/main/data/json/nt-conditionals-sblgnt.json",
                true,
                condSbl
        ));

        // 8. NT Non-Conditionals — SBLGNT JSON
        totalEssential++;
        File nonCondSbl = findFirstExistingFile(condDir, new String[]{
                "data/json/nt-non-conditionals-sblgnt.json",
                "nt-non-conditionals-sblgnt.json",
                "nt-conditionals-main/data/json/nt-non-conditionals-sblgnt.json",
                "json/nt-non-conditionals-sblgnt.json"
        });
        if (nonCondSbl != null) foundEssential++;
        items.put(buildCheckItem(
                "nt_non_conditionals_sblgnt",
                "NT Non-Conditionals — SBLGNT (JSON)",
                condDir.getAbsolutePath(),
                "data/json/nt-non-conditionals-sblgnt.json",
                "https://github.com/Clear-Bible/nt-conditionals/blob/main/data/json/nt-non-conditionals-sblgnt.json",
                true,
                nonCondSbl
        ));

        // 9. Speaker Quotations — Ficha de Falantes
        totalEssential++;
        File spkChars = findFirstExistingFile(spkDir, new String[]{
                "json/character_detail.semantic_data.json",
                "character_detail.semantic_data.json",
                "speaker-quotations-main/json/character_detail.semantic_data.json",
                "tsv/character_detail.semantic_data.tsv",
                "character_detail.semantic_data.tsv",
                "speaker-quotations-main/tsv/character_detail.semantic_data.tsv"
        });
        if (spkChars != null) foundEssential++;
        items.put(buildCheckItem(
                "speaker_characters",
                "Speaker Quotations — Falantes (JSON/TSV)",
                spkDir.getAbsolutePath(),
                "json/character_detail.semantic_data.json",
                "https://github.com/Clear-Bible/speaker-quotations/blob/main/json/character_detail.semantic_data.json",
                true,
                spkChars
        ));

        // 10. Speaker Quotations — Projeções Clear
        totalEssential++;
        File spkProj = findFirstExistingFile(spkDir, new String[]{
                "json/SpeakerProjections-clear.json",
                "SpeakerProjections-clear.json",
                "speaker-quotations-main/json/SpeakerProjections-clear.json"
        });
        if (spkProj != null) foundEssential++;
        items.put(buildCheckItem(
                "speaker_projections_clear",
                "Speaker Quotations — Projeções Clear (JSON)",
                spkDir.getAbsolutePath(),
                "json/SpeakerProjections-clear.json",
                "https://github.com/Clear-Bible/speaker-quotations/blob/main/json/SpeakerProjections-clear.json",
                true,
                spkProj
        ));

        // 11. Speaker Quotations — Fluxo de citações por palavra (depth + clearId)
        totalEssential++;
        File spkAlign = findFirstExistingFile(spkDir, new String[]{
                "tsv/alignment-quotations-clear.tsv",
                "alignment-quotations-clear.tsv",
                "speaker-quotations-main/tsv/alignment-quotations-clear.tsv"
        });
        if (spkAlign != null) foundEssential++;
        items.put(buildCheckItem(
                "speaker_alignment_clear",
                "Speaker Quotations — Citações por Palavra (TSV)",
                spkDir.getAbsolutePath(),
                "tsv/alignment-quotations-clear.tsv",
                "https://github.com/Clear-Bible/speaker-quotations/blob/main/tsv/alignment-quotations-clear.tsv",
                true,
                spkAlign
        ));

        // Banco SQLite compilado pronto para leitura pelo app
        File resolvedDb = resolveActiveMaculaDbFile(savedMaculaDbPath);
        boolean dbReady = resolvedDb != null && resolvedDb.exists() && resolvedDb.isFile() && resolvedDb.canRead();

        JSObject ret = new JSObject();
        ret.put("ok", true);
        ret.put("rootPath", treeInfo.optString("rootPath", getRootDir().getAbsolutePath()));
        ret.put("downloadInboxPath", getDownloadInboxDir().getAbsolutePath());
        ret.put("folders", treeInfo.optJSONObject("folders"));
        ret.put("maculaDbDir", maculaDir.getAbsolutePath());
        ret.put("maculaDbExpectedPath", getDefaultMaculaDbFile().getAbsolutePath());
        ret.put("maculaDbPath", dbReady ? resolvedDb.getAbsolutePath() : "");
        ret.put("maculaDbExists", dbReady);
        ret.put("maculaDbSizeBytes", dbReady ? resolvedDb.length() : 0L);
        ret.put("foundEssentialCount", foundEssential);
        ret.put("totalEssentialCount", totalEssential);
        ret.put("allEssentialRawPresent", foundEssential >= totalEssential);
        ret.put("items", items);
        return ret;
    }

    public static File resolveActiveMaculaDbFile(String savedPath) {
        if (savedPath != null && !savedPath.trim().isEmpty()) {
            File custom = new File(savedPath.trim());
            if (custom.exists() && custom.isFile() && custom.canRead()) {
                return custom;
            }
        }
        File defFile = getDefaultMaculaDbFile();
        if (defFile.exists() && defFile.isFile() && defFile.canRead()) {
            return defFile;
        }
        File maculaDir = getSubfolder("maculaDbDir");
        File[] list = maculaDir.listFiles();
        if (list != null) {
            for (File f : list) {
                if (f != null && f.isFile() && f.canRead()) {
                    String low = f.getName().toLowerCase();
                    if (low.endsWith(".db") || low.endsWith(".sqlite") || low.endsWith(".sqlite3")) {
                        return f;
                    }
                }
            }
        }
        return null;
    }

    private static File findFirstExistingFile(File baseDir, String[] relCandidates) {
        if (baseDir == null || !baseDir.exists()) return null;
        for (String rel : relCandidates) {
            File f = new File(baseDir, rel);
            if (f.exists() && f.isFile() && f.length() > 0L) {
                return f;
            }
        }
        return null;
    }

    private static File findFirstExistingDir(File baseDir, String[] relCandidates) {
        if (baseDir == null || !baseDir.exists()) return null;
        for (String rel : relCandidates) {
            File d = new File(baseDir, rel);
            if (d.exists() && d.isDirectory()) {
                String[] children = d.list();
                if (children != null && children.length > 0) {
                    return d;
                }
            }
        }
        return null;
    }

    private static JSObject buildCheckItem(
            String id,
            String label,
            String targetFolder,
            String expectedRelPath,
            String sourceUrl,
            boolean required,
            File foundFile
    ) {
        boolean exists = foundFile != null && foundFile.exists() && foundFile.isFile();
        JSObject obj = new JSObject();
        obj.put("id", id);
        obj.put("label", label);
        obj.put("kind", "file");
        obj.put("required", required);
        obj.put("targetFolder", targetFolder);
        obj.put("expectedRelPath", expectedRelPath);
        obj.put("sourceUrl", sourceUrl);
        obj.put("exists", exists);
        obj.put("foundPath", exists ? foundFile.getAbsolutePath() : "");
        obj.put("sizeBytes", exists ? foundFile.length() : 0L);
        return obj;
    }

    private static JSObject buildCheckDirItem(
            String id,
            String label,
            String targetFolder,
            String expectedRelPath,
            String sourceUrl,
            boolean required,
            File foundDir
    ) {
        boolean exists = foundDir != null && foundDir.exists() && foundDir.isDirectory();
        int entriesCount = 0;
        if (exists) {
            String[] list = foundDir.list();
            entriesCount = list != null ? list.length : 0;
        }
        JSObject obj = new JSObject();
        obj.put("id", id);
        obj.put("label", label);
        obj.put("kind", "directory");
        obj.put("required", required);
        obj.put("targetFolder", targetFolder);
        obj.put("expectedRelPath", expectedRelPath);
        obj.put("sourceUrl", sourceUrl);
        obj.put("exists", exists);
        obj.put("foundPath", exists ? foundDir.getAbsolutePath() : "");
        obj.put("entriesCount", entriesCount);
        return obj;
    }

    private static void writeReadmeIfMissing(File root) {
        File readme = new File(root, "LEIA-ME_PASTAS.txt");
        if (readme.exists()) return;
        String text = ""
                + "ESTUDO BIBLICO DIGITAL — PASTA PUBLICA DE DADOS E MODULOS\n"
                + "=========================================================\n\n"
                + "Esta pasta fica na raiz do armazenamento interno (no mesmo nivel de Documents e Download)\n"
                + "para que voce possa acessar, organizar e fazer backup dos seus arquivos facilmente.\n\n"
                + "CAIXA DE ENTRADA AUTOMATICA:\n"
                + "- Download/                    : solte aqui bancos SQLite compilados (macula_bible.db,\n"
                + "                                 centerblc_lxx.db, stepbible_data.db, biblical_sacrifices.db,\n"
                + "                                 etc.), modulos, PDFs, EPUBs, mapas ou backups. O aplicativo\n"
                + "                                 move cada item automaticamente para a pasta correta por autor.\n\n"
                + "PASTAS DE DESTINO:\n"
                + "- Backups/                     : backups de notas, marcacoes e configuracoes.\n"
                + "- Bancos/MACULA/               : base Clear-Bible (macula_bible.db).\n"
                + "- Bancos/CenterBLC/            : bases CenterBLC (centerblc_lxx.db, centerblc_n1904.db).\n"
                + "- Bancos/STEPBible/            : base Tyndale House (stepbible_data.db).\n"
                + "- Bancos/ETCBC/                : bases ETCBC (etcbc_bhsa.db, etcbc_peshitta.db).\n"
                + "- Bancos/BibCrit/              : base BibCrit (bibcrit.db).\n"
                + "- Bancos/OpenText/             : base OpenText.org (opentext_nt.db).\n"
                + "- Bancos/OpenScriptures/       : base Open Scriptures (hebrew_lexicon.db).\n"
                + "- Bancos/CHJensen/             : base C. H. Jensen (semantic_roles_bh.db).\n"
                + "- Bancos/NuBerea/              : base NuBerea (nuberea_unified_grammar.db).\n"
                + "- Bancos/Sacrificios/          : base Sistema Sacrificial Biblico (biblical_sacrifices.db).\n"
                + "- Bancos/Pessoas/              : banco de genealogia/pessoas (peopleData.mybible).\n"
                + "- Bancos/Indices/              : bancos auxiliares e indices locais.\n"
                + "- Modulos/Biblias/             : modulos biblicos (.bbl.mybible, .ont, .nt, .ot, .bblx).\n"
                + "- Modulos/Comentarios/         : modulos de comentarios (.cmt.mybible, .cmtx).\n"
                + "- Modulos/Dicionarios/         : modulos de dicionarios e lexicos (.dct.mybible, .dctx).\n"
                + "- Modulos/Biblioteca/          : livros PDF e EPUB.\n"
                + "- Modulos/Mapas/               : mapas offline (.map.mybible, .mbtiles, .geojson, .kml).\n"
                + "- Modulos/Exegese/             : modulos e recursos da Mesa Exegetica.\n"
                + "- DadosBrutos/ClearBible/      : arquivos essenciais extraidos dos 4 repositorios Clear-Bible.\n"
                + "- Exportacoes/                 : arquivos e estudos exportados pelo aplicativo.\n";
        try (FileOutputStream fos = new FileOutputStream(readme)) {
            fos.write(text.getBytes(StandardCharsets.UTF_8));
        } catch (Exception ignored) {
        }
    }
}

// FIM AppWorkspaceStorage.java

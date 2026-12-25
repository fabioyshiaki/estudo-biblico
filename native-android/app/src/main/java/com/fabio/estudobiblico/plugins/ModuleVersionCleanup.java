package com.fabio.estudobiblico.plugins;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;

import java.io.File;
import java.text.Normalizer;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Limpeza de versões antigas do mesmo módulo (Fabio, 21/12/2026 às
 * 22:33, capturas de Modulos/Comentarios e Modulos/Dicionarios com
 * várias versões acumuladas: "o aplicativo está juntando as versões
 * antigas, apague e só deixe a mais nova").
 *
 * Regra, com as travas que ele pediu na mesma ordem:
 * - Só entra arquivo de módulo REGISTRADO (registro nativo) e dentro
 *   de EstudoBiblico/Modulos/ — arquivo fora dos módulos registrados
 *   (pasta mysword externa, Biblioteca, arquivo solto não registrado)
 *   nunca é tocado.
 * - Mesmo módulo é identidade conferida, não só nome parecido: mesmo
 *   nome-base do arquivo (sem a versão e sem sufixo de download
 *   repetido) E mesma abreviação interna ou mesmo título interno, no
 *   mesmo tipo (Bíblia/Comentário/Dicionário/Aplicação/Livro). A
 *   versão vale em qualquer posição do nome, não só no sufixo _vX.Y
 *   (caso Fabio, 25/12/2026: MMM_PT_COMPLETO_AT_NT_v14_sem_nomes_
 *   hebraicos.bbl.mybible vindo do Telegram é a v14 do MMM_PT que já
 *   estava no aparelho — antes duplicava, porque "v14" no meio não
 *   era lido como versão e o nome-base diferia). Variante de nome
 *   (descritores de pacote/cobertura como COMPLETO, AT, NT, sem/com
 *   nomes hebraicos) é o mesmo módulo quando a identidade interna
 *   confere: abreviação E título-núcleo internos iguais, ou núcleo
 *   do nome igual com abreviação ou título-núcleo iguais. Descritor
 *   contraditório explícito (com × sem, só AT × só NT, idioma
 *   diferente) nunca funde: são edições diferentes e as duas ficam.
 *   Troca de tipo (módulo transformado, ex.: Profecias dicionário
 *   v1.0 -> comentário v1.2) só entra com abreviação E título iguais
 *   e versão estritamente mais antiga que a que fica.
 * - Fica a versão mais nova (sem versão no nome conta como a mais
 *   antiga; empate de versão fica a cópia mais recente, sem sufixo de
 *   download repetido). As demais do mesmo módulo são apagadas do
 *   aparelho e do registro.
 * - A que fica precisa estar registrada, existir e ter tamanho > 0
 *   antes de qualquer exclusão: se a versão nova falhar no download
 *   ou no registro, ela não vira "a que fica" e a antiga continua.
 * - Falha ao apagar um arquivo mantém arquivo e registro dele e é
 *   relatada; nunca finge sucesso.
 * - Favorito de versão apagada passa para a que fica.
 *
 * Roda depois da sincronização do registro (baixar/registrar versão
 * nova e também a limpeza das já acumuladas, na abertura), igual no
 * tablet e no celular — é código nativo compartilhado, sem tela.
 *
 * Módulos próprios aposentados (Fabio, 22/12/2026, relatório de
 * abertura com 41 Aplicações registradas): .ebapp de aplicação
 * removida (Casa e Cotidiano, Inscrições Antigas, Epigrafia Antiga,
 * Pseudoepígrafos) e de módulo já transformado em MySword
 * (Profecias, 613 Mandamentos, Catena Patrística) não fica como órfão registrado nem
 * gera aviso. A limpeza apaga só o arquivo .ebapp registrado dentro
 * de EstudoBiblico/Modulos/Aplicacoes/ e o registro dele — dado
 * salvo do Fabio (notas, marcações, estudos) não mora nesses
 * arquivos e não é tocado. Transformado só sai com o MySword
 * sucessor registrado e íntegro no aparelho: se o sucessor faltar
 * ou estiver danificado, o .ebapp fica. CatenaPatristica.ebapp
 * entrou em 22/12/2026 às 22:55 (Fabio: "deixa só o catena do
 * módulo mysword"), com sucessor CatenaPatristicaPT: Comentários,
 * Rede da Catena, Dossiê, Conectivos, Biografia da Palavra e
 * Grafo já leem o comentário MySword.
 */
public final class ModuleVersionCleanup {

    private ModuleVersionCleanup() {
    }

    private static final String[] MODULE_EXTENSIONS = {
            ".bbl.mybible", ".cmt.mybible", ".dct.mybible", ".bok.mybible",
            ".map.mybible", ".dev.mybible", ".ebapp", ".mybible"
    };

    /**
     * Versão em qualquer posição do nome: "_v14_", "_v1.4" no fim,
     * "versao_14", "ver2" — sempre com separador antes e depois, para
     * "Vida" ou "Nivel2" não virarem versão. Com mais de um token de
     * versão no nome, vale o último.
     */
    private static final Pattern VERSION_TOKEN = Pattern.compile(
            "(?:^|[_\\-\\s.])(?:v|vers[aã]o|ver)[._\\-\\s]?(\\d+(?:\\.\\d+)*)(?=$|[_\\-\\s.])",
            Pattern.CASE_INSENSITIVE);
    /** Versão solta com ponto no título interno ("AquiferPT 1.1"). */
    private static final Pattern BARE_DOTTED_VERSION = Pattern.compile(
            "(?<![\\w])\\d+(?:\\.\\d+)+(?![\\w])");
    private static final Pattern DUPLICATE_SUFFIX =
            Pattern.compile("\\s*\\(\\d+\\)$");

    /**
     * Descritores de pacote/cobertura que não mudam a obra: saem do
     * núcleo do nome/título na comparação de variante. Lista estreita
     * de propósito — palavra que pode ser título ("nova", "vida")
     * nunca entra, e descritor contraditório explícito (com × sem,
     * só AT × só NT) continua separando edições diferentes.
     */
    private static final Set<String> VARIANT_DESCRIPTORS = new HashSet<>(Arrays.asList(
            "completo", "completa", "completos", "completas", "integral",
            "at", "nt", "sem", "com", "nome", "nomes",
            "hebraico", "hebraica", "hebraicos", "hebraicas"));

    /**
     * Nome-base normalizado do .ebapp aposentado -> abreviação do
     * MySword sucessor que precisa estar registrado e íntegro para
     * ele sair ("" = aplicação removida, sem sucessor).
     */
    private static final Map<String, String> RETIRED_EBAPPS = new LinkedHashMap<>();
    static {
        RETIRED_EBAPPS.put("casacotidiano", "");
        RETIRED_EBAPPS.put("inscricoesantigas", "");
        RETIRED_EBAPPS.put("epigrafiaantiga", "");
        RETIRED_EBAPPS.put("pseudepigrafosocp", "");
        RETIRED_EBAPPS.put("profeciasptarc", "profeciaspayne");
        RETIRED_EBAPPS.put("mandamentos613ptarc", "m613pt");
        RETIRED_EBAPPS.put("catenapatristica", "catenapatristicapt");
    }

    static final class ParsedName {
        final String base;
        /** Núcleo do nome sem descritores de variante ("mmmpt"). */
        final String coreBase;
        /** Palavras do nome sem a versão, para as travas de variante. */
        final Set<String> tokens;
        final int[] version; // null = sem versão no nome
        final boolean duplicateSuffix;

        ParsedName(String base, String coreBase, Set<String> tokens,
                int[] version, boolean duplicateSuffix) {
            this.base = base;
            this.coreBase = coreBase;
            this.tokens = tokens;
            this.version = version;
            this.duplicateSuffix = duplicateSuffix;
        }
    }

    static final class Item {
        long id;
        String path;
        String fileName;
        String kind;
        String abbrNorm;
        String titleNorm;
        /** Título interno sem versão nem descritores de variante. */
        String titleCoreNorm;
        /** Palavras do título interno, para as travas de variante. */
        Set<String> titleTokens;
        boolean favorite;
        long lastModified;
        long fileSize;
        ParsedName parsed;
    }

    /**
     * Apaga as versões antigas acumuladas e devolve o resumo
     * {deletedCount, deletedNames, failedCount, failedNames}.
     * Nunca lança: falha vira relato, sem derrubar quem chamou.
     */
    public static JSObject cleanupOldVersions(SourceRegistryDb registryDb, SqlReadOnlyPool sqlPool) {
        JSObject ret = new JSObject();
        JSArray deletedNames = new JSArray();
        JSArray failedNames = new JSArray();
        ret.put("deletedCount", 0);
        ret.put("deletedNames", deletedNames);
        ret.put("failedCount", 0);
        ret.put("failedNames", failedNames);
        if (registryDb == null) return ret;
        try {
            List<Item> items = collectRegisteredItems(registryDb);
            List<List<Item>> clusters = clusterSameModule(items);
            List<String> removedRecords = new ArrayList<>();
            int deleted = 0;
            // Aposentados primeiro: fora dos agrupamentos de versão,
            // para um .ebapp transformado nunca "vencer" o sucessor.
            deleted += cleanupRetiredEbApps(registryDb, sqlPool, items,
                    removedRecords, deletedNames, failedNames);
            for (List<Item> cluster : clusters) {
                if (cluster.size() < 2) continue;
                Item winner = pickWinner(cluster);
                if (winner == null || !winnerFileIsSound(winner)) continue;
                boolean winnerFavorite = winner.favorite;
                for (Item loser : cluster) {
                    if (loser == winner) continue;
                    if (!isEligibleLoser(winner, loser)) continue;
                    if (deleteLoserFile(loser, sqlPool)) {
                        deleted++;
                        removedRecords.add(loser.path);
                        if (deletedNames.length() < 80) deletedNames.put(loser.fileName);
                        if (loser.favorite) winnerFavorite = true;
                    } else {
                        if (failedNames.length() < 40) failedNames.put(loser.fileName);
                    }
                }
                if (winnerFavorite && !winner.favorite && winner.id > 0) {
                    try {
                        registryDb.setModuleFavorite(winner.id, true);
                    } catch (Exception ignored) {
                        // Favorito é conveniência; não desfaz a limpeza.
                    }
                }
            }
            if (!removedRecords.isEmpty()) {
                registryDb.deleteModuleRecords(removedRecords);
            }
            ret.put("deletedCount", deleted);
            ret.put("failedCount", failedNames.length());
        } catch (Exception ignored) {
            // Limpeza nunca derruba abertura/organização; o que não
            // apagou fica para a próxima rodada.
        }
        return ret;
    }

    /**
     * Apaga .ebapp aposentado registrado dentro de
     * Modulos/Aplicacoes/ (arquivo + registro). Transformado só com
     * o sucessor MySword registrado e íntegro; falha ao apagar
     * mantém arquivo e registro e é relatada, sem fingir sucesso.
     */
    private static int cleanupRetiredEbApps(SourceRegistryDb registryDb,
            SqlReadOnlyPool sqlPool, List<Item> items,
            List<String> removedRecords, JSArray deletedNames,
            JSArray failedNames) {
        int deleted = 0;
        for (Item item : items) {
            String successorAbbr = RETIRED_EBAPPS.get(item.parsed.base);
            if (successorAbbr == null) continue;
            if (!item.fileName.toLowerCase(Locale.ROOT).endsWith(".ebapp")) continue;
            if (!"application".equals(item.kind)) continue;
            if (!isInsideApplicationsFolder(item.path)) continue;
            if (!successorAbbr.isEmpty()
                    && !successorIsRegisteredAndSound(registryDb, successorAbbr)) {
                continue;
            }
            if (deleteLoserFile(item, sqlPool)) {
                deleted++;
                removedRecords.add(item.path);
                if (deletedNames.length() < 80) deletedNames.put(item.fileName);
            } else if (failedNames.length() < 40) {
                failedNames.put(item.fileName);
            }
        }
        return deleted;
    }

    /** Sucessor MySword registrado (qualquer pasta) e íntegro. */
    private static boolean successorIsRegisteredAndSound(
            SourceRegistryDb registryDb, String successorAbbr) {
        JSArray rows = registryDb.listAllModuleRecords();
        for (int i = 0; i < rows.length(); i++) {
            JSObject row;
            try {
                row = JSObject.fromJSONObject(rows.getJSONObject(i));
            } catch (Exception e) {
                continue;
            }
            if (!successorAbbr.equals(normalizeIdentity(row.optString("abbr", "")))) {
                continue;
            }
            Item candidate = new Item();
            candidate.path = row.optString("path", "");
            if (!candidate.path.isEmpty() && winnerFileIsSound(candidate)) {
                return true;
            }
        }
        return false;
    }

    /** Só EstudoBiblico/Modulos/Aplicacoes/ (qualquer volume). */
    static boolean isInsideApplicationsFolder(String path) {
        if (path == null) return false;
        String normalized = path.replace('\\', '/').toLowerCase(Locale.ROOT);
        if (normalized.contains("/../") || normalized.endsWith("/..")) return false;
        return normalized.contains("/estudobiblico/modulos/aplicacoes/");
    }

    private static List<Item> collectRegisteredItems(SourceRegistryDb registryDb) {
        List<Item> items = new ArrayList<>();
        JSArray rows = registryDb.listAllModuleRecords();
        for (int i = 0; i < rows.length(); i++) {
            JSObject row;
            try {
                row = JSObject.fromJSONObject(rows.getJSONObject(i));
            } catch (Exception e) {
                continue;
            }
            String path = row.optString("path", "");
            String fileName = row.optString("fileName", "");
            if (path == null || path.trim().isEmpty()) continue;
            if (fileName == null || fileName.trim().isEmpty()) {
                fileName = new File(path).getName();
            }
            ParsedName parsed = parseModuleFileName(fileName);
            if (parsed == null || parsed.base.isEmpty()) continue;
            if (!isInsideAppModulesFolder(path)) continue;
            Item item = new Item();
            item.id = row.optLong("id", -1);
            item.path = path;
            item.fileName = fileName;
            item.kind = row.optString("resourceKind", "");
            item.abbrNorm = normalizeIdentity(row.optString("abbr", ""));
            // Título de reserva vem do nome do arquivo e traz a
            // versão junto ("..._v14_sem_..."); ela não diferencia o
            // módulo, esteja onde estiver no título.
            item.titleNorm = titleNormOf(row.optString("title", ""));
            item.titleCoreNorm = titleCoreOf(row.optString("title", ""));
            item.titleTokens = new HashSet<>(
                    tokenize(row.optString("title", "")));
            item.favorite = row.optBoolean("isFavorite", false);
            item.lastModified = row.optLong("lastModified", 0);
            item.fileSize = row.optLong("fileSize", 0);
            item.parsed = parsed;
            items.add(item);
        }
        return items;
    }

    /**
     * Agrupa só o que é o mesmo módulo (sameModuleIdentity). Os
     * candidatos são os que dividem alguma chave — nome-base, núcleo
     * do nome, abreviação ou título-núcleo internos — porque a
     * variante de nome (MMM_PT × MMM_PT_COMPLETO_AT_NT_v14_...) não
     * divide o nome-base com a versão anterior. Nome parecido com
     * abreviação e título diferentes são módulos diferentes e nunca
     * se apagam entre si.
     */
    static List<List<Item>> clusterSameModule(List<Item> items) {
        int n = items.size();
        int[] parent = new int[n];
        for (int i = 0; i < n; i++) parent[i] = i;
        Map<String, List<Integer>> byKey = new LinkedHashMap<>();
        for (int i = 0; i < n; i++) {
            Item item = items.get(i);
            addCandidateKey(byKey, "base|" + item.parsed.base, i);
            if (!item.parsed.coreBase.isEmpty()) {
                addCandidateKey(byKey, "core|" + item.parsed.coreBase, i);
            }
            if (item.abbrNorm != null && !item.abbrNorm.isEmpty()) {
                addCandidateKey(byKey, "abbr|" + item.abbrNorm, i);
            }
            if (item.titleCoreNorm != null && !item.titleCoreNorm.isEmpty()) {
                addCandidateKey(byKey, "title|" + item.titleCoreNorm, i);
            }
        }
        for (List<Integer> group : byKey.values()) {
            for (int i = 0; i < group.size(); i++) {
                for (int j = i + 1; j < group.size(); j++) {
                    int x = group.get(i);
                    int y = group.get(j);
                    if (find(parent, x) != find(parent, y)
                            && sameModuleIdentity(items.get(x), items.get(y))) {
                        union(parent, x, y);
                    }
                }
            }
        }
        Map<Integer, List<Item>> byRoot = new LinkedHashMap<>();
        for (int i = 0; i < n; i++) {
            int root = find(parent, i);
            List<Item> cluster = byRoot.get(root);
            if (cluster == null) {
                cluster = new ArrayList<>();
                byRoot.put(root, cluster);
            }
            cluster.add(items.get(i));
        }
        return new ArrayList<>(byRoot.values());
    }

    private static void addCandidateKey(
            Map<String, List<Integer>> byKey, String key, int index) {
        List<Integer> group = byKey.get(key);
        if (group == null) {
            group = new ArrayList<>();
            byKey.put(key, group);
        }
        group.add(index);
    }

    static boolean sameModuleIdentity(Item a, Item b) {
        if (a.parsed == null || b.parsed == null) return false;
        boolean sameBase = a.parsed.base.equals(b.parsed.base);
        boolean sameAbbr = a.abbrNorm != null && !a.abbrNorm.isEmpty()
                && a.abbrNorm.equals(b.abbrNorm);
        boolean sameTitle = a.titleNorm != null && !a.titleNorm.isEmpty()
                && a.titleNorm.equals(b.titleNorm);
        boolean sameTitleCore = a.titleCoreNorm != null
                && a.titleCoreNorm.length() >= 4
                && a.titleCoreNorm.equals(b.titleCoreNorm);
        boolean sameCore = a.parsed.coreBase.length() >= 3
                && a.parsed.coreBase.equals(b.parsed.coreBase);
        // Variante de nome só funde sem descritor contraditório
        // explícito: "com nomes hebraicos" × "sem nomes hebraicos",
        // só AT × só NT e idioma diferente são edições diferentes.
        boolean variant = variantCompatible(a.parsed.tokens, b.parsed.tokens)
                && variantCompatible(a.titleTokens, b.titleTokens)
                && ((sameAbbr && sameTitleCore)
                        || (sameCore && (sameAbbr || sameTitleCore)));
        if (a.kind != null && a.kind.equals(b.kind)) {
            return (sameBase && (sameAbbr || sameTitle)) || variant;
        }
        // Tipo diferente (módulo transformado): só com os dois iguais.
        return (sameBase && sameAbbr && sameTitle)
                || (variant && sameAbbr && sameTitleCore);
    }

    /** Descritores explícitos contraditórios separam edições. */
    static boolean variantCompatible(Set<String> a, Set<String> b) {
        if (a == null || b == null) return true;
        if ((a.contains("sem") && b.contains("com"))
                || (a.contains("com") && b.contains("sem"))) {
            return false;
        }
        boolean aAtOnly = a.contains("at") && !a.contains("nt");
        boolean bAtOnly = b.contains("at") && !b.contains("nt");
        boolean aNtOnly = a.contains("nt") && !a.contains("at");
        boolean bNtOnly = b.contains("nt") && !b.contains("at");
        if ((aAtOnly && bNtOnly) || (aNtOnly && bAtOnly)) return false;
        if ((a.contains("completo") || a.contains("completa")
                || a.contains("integral")) && b.contains("parcial")) {
            return false;
        }
        if ((b.contains("completo") || b.contains("completa")
                || b.contains("integral")) && a.contains("parcial")) {
            return false;
        }
        Set<String> langA = languageTokens(a);
        Set<String> langB = languageTokens(b);
        if (!langA.isEmpty() && !langB.isEmpty()) {
            boolean shared = false;
            for (String lang : langA) {
                if (langB.contains(lang)) shared = true;
            }
            if (!shared) return false;
        }
        return true;
    }

    private static Set<String> languageTokens(Set<String> tokens) {
        Set<String> langs = new HashSet<>();
        for (String token : tokens) {
            if ("pt".equals(token) || "ptbr".equals(token)
                    || "portugues".equals(token)) {
                langs.add("pt");
            } else if ("en".equals(token) || "eng".equals(token)
                    || "ingles".equals(token)) {
                langs.add("en");
            } else if ("es".equals(token) || "esp".equals(token)
                    || "espanol".equals(token)) {
                langs.add("es");
            }
        }
        return langs;
    }

    /**
     * Quem fica: maior versão; sem versão é a mais antiga. Empate:
     * cópia mais recente, sem sufixo de download repetido, caminho
     * mais curto. Arquivo ausente/vazio nunca é quem fica.
     */
    static Item pickWinner(List<Item> cluster) {
        Item winner = null;
        for (Item item : cluster) {
            if (!winnerFileIsSound(item)) continue;
            if (winner == null || compareForWinner(item, winner) > 0) {
                winner = item;
            }
        }
        return winner;
    }

    private static int compareForWinner(Item a, Item b) {
        int byVersion = compareVersions(a.parsed.version, b.parsed.version);
        if (byVersion != 0) return byVersion;
        if (a.parsed.duplicateSuffix != b.parsed.duplicateSuffix) {
            return a.parsed.duplicateSuffix ? -1 : 1;
        }
        if (a.lastModified != b.lastModified) {
            return a.lastModified > b.lastModified ? 1 : -1;
        }
        if (a.fileSize != b.fileSize) {
            return a.fileSize > b.fileSize ? 1 : -1;
        }
        return Integer.compare(b.path.length(), a.path.length());
    }

    /**
     * Quem sai: no mesmo tipo, toda versão que não é a que fica
     * (antiga ou cópia repetida da mesma). Em tipo diferente, só a
     * estritamente mais antiga — mesma versão em dois tipos pode ser
     * uso intencional dos dois e fica.
     */
    static boolean isEligibleLoser(Item winner, Item loser) {
        if (winner.kind != null && winner.kind.equals(loser.kind)) return true;
        return compareVersions(loser.parsed.version, winner.parsed.version) < 0;
    }

    /**
     * A que fica precisa existir, ter conteúdo e ser um SQLite
     * legível no cabeçalho — versão nova corrompida não derruba a
     * antiga. (O registro logo antes já inspecionou tabela/dados;
     * isto protege também a rodada de limpeza das acumuladas, com
     * registro de uma abertura anterior.)
     */
    private static boolean winnerFileIsSound(Item item) {
        try {
            File file = new File(item.path);
            if (!file.isFile() || file.length() <= 0) return false;
            byte[] header = new byte[16];
            try (java.io.FileInputStream in = new java.io.FileInputStream(file)) {
                int read = 0;
                while (read < header.length) {
                    int n = in.read(header, read, header.length - read);
                    if (n < 0) break;
                    read += n;
                }
                if (read < header.length) return false;
            }
            String magic = new String(header, 0, 15, java.nio.charset.StandardCharsets.US_ASCII);
            return "SQLite format 3".equals(magic);
        } catch (Exception e) {
            return false;
        }
    }

    private static boolean deleteLoserFile(Item loser, SqlReadOnlyPool sqlPool) {
        try {
            if (!isInsideAppModulesFolder(loser.path)) return false;
            File target = new File(loser.path);
            if (target.isDirectory()) return false;
            if (sqlPool != null) {
                try {
                    sqlPool.closePath(loser.path);
                } catch (Exception ignored) {
                }
            }
            // Já ausente: só o registro sai, sem fingir que apagou.
            return !target.exists() || target.delete();
        } catch (Exception e) {
            return false;
        }
    }

    /**
     * Só dentro de EstudoBiblico/Modulos/ (qualquer volume: interno ou
     * cartão), nunca na Biblioteca de livros nem fora das pastas do
     * aplicativo. Caminho com ".." é recusado.
     */
    static boolean isInsideAppModulesFolder(String path) {
        if (path == null) return false;
        String normalized = path.replace('\\', '/').toLowerCase(Locale.ROOT);
        if (normalized.contains("/../") || normalized.endsWith("/..")) return false;
        if (normalized.contains("/estudobiblico/modulos/biblioteca/")) return false;
        return normalized.contains("/estudobiblico/modulos/");
    }

    /**
     * "Dicionario_Biblico_Wycliffe_v1.4.dct.mybible" ->
     * base "dicionariobiblicowycliffe", versão [1,4].
     * "MMM_PT_COMPLETO_AT_NT_v14_sem_nomes_hebraicos.bbl.mybible" ->
     * versão [14] (no meio do nome), núcleo "mmmpt" — o mesmo núcleo
     * de "MMM_PT.bbl.mybible", sem versão.
     * "Dicionário Bíblico Wycliffe.mybible" -> mesma base, sem versão.
     * Sufixo de download repetido "(1)" sai antes da comparação.
     */
    static ParsedName parseModuleFileName(String fileName) {
        if (fileName == null) return null;
        String raw = fileName.trim();
        String lower = raw.toLowerCase(Locale.ROOT);
        String ext = null;
        for (String candidate : MODULE_EXTENSIONS) {
            if (lower.endsWith(candidate)) {
                ext = candidate;
                break;
            }
        }
        if (ext == null) return null;
        String stem = raw.substring(0, raw.length() - ext.length());
        boolean duplicate = false;
        Matcher dup = DUPLICATE_SUFFIX.matcher(stem);
        while (dup.find()) {
            duplicate = true;
            stem = stem.substring(0, dup.start());
            dup = DUPLICATE_SUFFIX.matcher(stem);
        }
        int[] version = null;
        Matcher versioned = VERSION_TOKEN.matcher(stem);
        StringBuffer cleaned = new StringBuffer();
        while (versioned.find()) {
            String[] parts = versioned.group(1).split("\\.");
            version = new int[parts.length];
            for (int i = 0; i < parts.length; i++) {
                try {
                    version[i] = Integer.parseInt(parts[i]);
                } catch (NumberFormatException e) {
                    version[i] = 0;
                }
            }
            versioned.appendReplacement(cleaned, " ");
        }
        versioned.appendTail(cleaned);
        stem = cleaned.toString();
        List<String> tokens = tokenize(stem);
        return new ParsedName(normalizeIdentity(stem), coreOf(tokens),
                new HashSet<>(tokens), version, duplicate);
    }

    /** Palavras normalizadas: sem acento, minúsculas, só letra/dígito. */
    static List<String> tokenize(String value) {
        List<String> tokens = new ArrayList<>();
        if (value == null) return tokens;
        String decomposed = Normalizer.normalize(value, Normalizer.Form.NFD);
        StringBuilder current = new StringBuilder();
        for (int i = 0; i < decomposed.length(); i++) {
            char c = decomposed.charAt(i);
            if (Character.getType(c) == Character.NON_SPACING_MARK) continue;
            if (Character.isLetterOrDigit(c)) {
                current.append(Character.toLowerCase(c));
            } else if (current.length() > 0) {
                tokens.add(current.toString());
                current.setLength(0);
            }
        }
        if (current.length() > 0) tokens.add(current.toString());
        return tokens;
    }

    /** Núcleo: palavras juntas sem descritores de variante. */
    static String coreOf(List<String> tokens) {
        StringBuilder out = new StringBuilder();
        for (String token : tokens) {
            if (!VARIANT_DESCRIPTORS.contains(token)) out.append(token);
        }
        return out.toString();
    }

    private static String stripTitleVersion(String title) {
        if (title == null) return "";
        String withoutToken = VERSION_TOKEN.matcher(title).replaceAll(" ");
        return BARE_DOTTED_VERSION.matcher(withoutToken).replaceAll(" ");
    }

    /** Título interno normalizado, sem a versão onde ela estiver. */
    static String titleNormOf(String title) {
        StringBuilder out = new StringBuilder();
        for (String token : tokenize(stripTitleVersion(title))) {
            out.append(token);
        }
        return out.toString();
    }

    /** Título-núcleo interno: sem versão nem descritores de variante. */
    static String titleCoreOf(String title) {
        return coreOf(tokenize(stripTitleVersion(title)));
    }

    /** Sem versão = mais antiga que qualquer versão. */
    static int compareVersions(int[] a, int[] b) {
        if (a == null && b == null) return 0;
        if (a == null) return -1;
        if (b == null) return 1;
        int len = Math.max(a.length, b.length);
        for (int i = 0; i < len; i++) {
            int diff = (i < a.length ? a[i] : 0) - (i < b.length ? b[i] : 0);
            if (diff != 0) return diff > 0 ? 1 : -1;
        }
        return 0;
    }

    /** Acento, caixa, espaço e pontuação não diferenciam identidade. */
    static String normalizeIdentity(String value) {
        if (value == null) return "";
        String decomposed = Normalizer.normalize(value, Normalizer.Form.NFD);
        StringBuilder out = new StringBuilder();
        for (int i = 0; i < decomposed.length(); i++) {
            char c = decomposed.charAt(i);
            if (Character.getType(c) == Character.NON_SPACING_MARK) continue;
            if (Character.isLetterOrDigit(c)) {
                out.append(Character.toLowerCase(c));
            }
        }
        return out.toString();
    }

    private static int find(int[] parent, int i) {
        int root = i;
        while (parent[root] != root) root = parent[root];
        while (parent[i] != root) {
            int next = parent[i];
            parent[i] = root;
            i = next;
        }
        return root;
    }

    private static void union(int[] parent, int a, int b) {
        int ra = find(parent, a);
        int rb = find(parent, b);
        if (ra != rb) parent[rb] = ra;
    }
}

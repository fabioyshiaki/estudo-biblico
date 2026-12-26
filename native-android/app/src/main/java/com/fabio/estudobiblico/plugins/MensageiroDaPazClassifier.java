package com.fabio.estudobiblico.plugins;

import java.text.Normalizer;
import java.util.Locale;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Reconhecimento do Jornal Mensageiro da Paz pelo nome/caminho do arquivo
 * (ordem do Fabio, 26/12/2026). Sem baixar e sem OCR: o reconhecimento do
 * acervo (1.236 PDFs, 1930–2001) mostrou dois padrões reais —
 * 1) MENSAGEIRO DA PAZ_&lt;edição&gt;_&lt;ano&gt;_&lt;mês 001–012&gt;[_parte][_extra].pdf
 *    (edição pode ser faixa 023-024, 1205-1209 ou 1173-A; mês pode ser
 *    faixa 005-006; hífen pode separar a edição do ano: 023-024-1956);
 * 2) 1996–2001: nome só do mês (JANEIRO.pdf, JUNHO 1.pdf, FEVREIRO.pdf)
 *    com o ano na pasta e a pasta do jornal acima — nome de mês sozinho,
 *    sem a pasta do Mensageiro, nunca classifica (não é prova de jornal).
 * Classificação Pessoal hierárquica: Mensageiro da Paz/ANO/MM - Mês;
 * edição de dois meses fica na subclasse combinada
 * (05 - Maio e 06 - Junho), sem duplicar o exemplar.
 * Divergência nome × pasta do ano: classifica pelo nome do arquivo e
 * sinaliza (divergent), nunca pelo ano da pasta.
 */
public final class MensageiroDaPazClassifier {

    public static final String ROOT = "Mensageiro da Paz";

    private static final String[] MONTH_NAMES = {
        "", "Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho",
        "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"
    };

    // Nome dobrado (maiúsculas, sem acentos). Edição: número, faixa de
    // números ou número-letra; separadores _ ou - entre edição/ano/mês.
    private static final Pattern MAIN_PATTERN = Pattern.compile(
        "^MENSAGEIRO[ _]+DA[ _]+PAZ[ _-]+\\d+(?:-\\d+|-[A-Z])?[_-](\\d{4})[_-](\\d{1,3})(?:-(\\d{1,3}))?(?:[_ ].*)?$");

    // Nome só do mês (+ parte opcional), já dobrado; FEVREIRO é a grafia
    // real de um exemplar de 1998 e vale Fevereiro.
    private static final Pattern MONTH_ONLY_PATTERN = Pattern.compile(
        "^(JANEIRO|FEVEREIRO|FEVREIRO|MARCO|ABRIL|MAIO|JUNHO|JULHO|AGOSTO|SETEMBRO|OUTUBRO|NOVEMBRO|DEZEMBRO)(?:[ _-]+\\d+)?$");

    private static final Pattern YEAR_FOLDER = Pattern.compile("^(19|20)\\d{2}$");
    private static final Pattern COMBINING_MARKS = Pattern.compile("\\p{M}+");

    private MensageiroDaPazClassifier() {
    }

    public static final class Result {
        public final String categoryPath;
        public final int year;
        public final int monthStart;
        public final int monthEnd;
        /** Ano do nome difere do ano da pasta: classificado pelo nome. */
        public final boolean divergent;

        Result(String categoryPath, int year, int monthStart, int monthEnd, boolean divergent) {
            this.categoryPath = categoryPath;
            this.year = year;
            this.monthStart = monthStart;
            this.monthEnd = monthEnd;
            this.divergent = divergent;
        }
    }

    private static String fold(String value) {
        if (value == null) return "";
        return COMBINING_MARKS
            .matcher(Normalizer.normalize(value.trim(), Normalizer.Form.NFD))
            .replaceAll("")
            .toUpperCase(Locale.ROOT);
    }

    private static String stripExtension(String fileName) {
        int dot = fileName.lastIndexOf('.');
        return dot > 0 ? fileName.substring(0, dot).trim() : fileName.trim();
    }

    private static String monthLabel(int month) {
        return String.format(Locale.ROOT, "%02d - %s", month, MONTH_NAMES[month]);
    }

    private static Result build(int year, int monthStart, int monthEnd, boolean divergent) {
        if (year < 1900 || year > 2099) return null;
        if (monthStart < 1 || monthStart > 12) return null;
        if (monthEnd < monthStart || monthEnd > 12) return null;
        String monthPart = monthEnd > monthStart
            ? monthLabel(monthStart) + " e " + monthLabel(monthEnd)
            : monthLabel(monthStart);
        return new Result(
            ROOT + "/" + year + "/" + monthPart, year, monthStart, monthEnd, divergent);
    }

    /**
     * Reconhece pelo caminho completo (nome + pastas). Retorna null quando
     * não é exemplar do Mensageiro da Paz pelos padrões reais.
     */
    public static Result classify(String fullPath) {
        if (fullPath == null || fullPath.trim().isEmpty()) return null;
        String clean = fullPath.replace('\\', '/').trim();
        int slash = clean.lastIndexOf('/');
        String fileName = slash >= 0 ? clean.substring(slash + 1) : clean;
        String parentPath = slash > 0 ? clean.substring(0, slash) : "";
        String[] parentSegs = parentPath.isEmpty() ? new String[0] : parentPath.split("/");

        // Ano da pasta-mãe (só para divergência e para o padrão nome-do-mês).
        int folderYear = 0;
        boolean underMensageiroFolder = false;
        for (int i = 0; i < parentSegs.length; i++) {
            String seg = fold(parentSegs[i]);
            if (seg.contains("MENSAGEIRO")) underMensageiroFolder = true;
            if (i == parentSegs.length - 1 && YEAR_FOLDER.matcher(seg).matches()) {
                folderYear = Integer.parseInt(seg);
            }
        }

        String base = fold(stripExtension(fileName));

        Matcher main = MAIN_PATTERN.matcher(base);
        if (main.matches()) {
            int year = Integer.parseInt(main.group(1));
            int monthStart = Integer.parseInt(main.group(2));
            int monthEnd = main.group(3) != null ? Integer.parseInt(main.group(3)) : monthStart;
            boolean divergent = folderYear > 0 && folderYear != year;
            return build(year, monthStart, monthEnd, divergent);
        }

        Matcher monthOnly = MONTH_ONLY_PATTERN.matcher(base);
        if (monthOnly.matches() && underMensageiroFolder && folderYear > 0) {
            int month = monthNumber(monthOnly.group(1));
            return build(folderYear, month, month, false);
        }

        return null;
    }

    private static int monthNumber(String foldedMonth) {
        switch (foldedMonth) {
            case "JANEIRO": return 1;
            case "FEVEREIRO":
            case "FEVREIRO": return 2;
            case "MARCO": return 3;
            case "ABRIL": return 4;
            case "MAIO": return 5;
            case "JUNHO": return 6;
            case "JULHO": return 7;
            case "AGOSTO": return 8;
            case "SETEMBRO": return 9;
            case "OUTUBRO": return 10;
            case "NOVEMBRO": return 11;
            case "DEZEMBRO": return 12;
            default: return 0;
        }
    }

    /**
     * A classificação atual pode ser substituída pela do Mensageiro sem
     * apagar escolha manual do Fabio: vazia, já do Mensageiro (qualquer
     * forma) ou derivada da pasta do jornal (mensageiro/ANO etc.).
     * Classificação manual de outro assunto nunca é sobrescrita.
     */
    public static boolean isReplaceableCategory(String currentCategory) {
        if (currentCategory == null || currentCategory.trim().isEmpty()) return true;
        String folded = fold(currentCategory);
        return folded.contains("MENSAGEIRO");
    }
}

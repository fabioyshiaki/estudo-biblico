package com.fabio.estudobiblico.plugins;

import java.text.Normalizer;
import java.util.Comparator;
import java.util.Locale;
import java.util.regex.Pattern;

/**
 * Ordenação alfabética em português (regra do Fabio, 20/12/2026):
 * letra acentuada fica JUNTO da letra base (Ávila e Ângelo entre os A,
 * Ôlander entre os O) — nunca depois do Z. compareToIgnoreCase e
 * COLLATE NOCASE só dobram ASCII, por isso toda lista visível ordena
 * pela chave dobrada daqui (ou pela coluna *_sort gravada com ela).
 */
public final class PtTextOrder {

    private PtTextOrder() {
    }

    // Pré-compilado: replaceAll recompila o padrão a cada chamada, e o
    // preenchimento das chaves da Biblioteca chama sortKey 3× por livro
    // (24.321 livros = ~73 mil compilações na primeira abertura após a
    // v12, dentro da checagem de abertura — relato do Fabio, 20/12/2026).
    private static final Pattern COMBINING_MARKS = Pattern.compile("\\p{M}+");

    /** Chave de ordenação sem acentos, em maiúsculas. */
    public static String sortKey(String value) {
        if (value == null) return "";
        String folded = COMBINING_MARKS
                .matcher(Normalizer.normalize(value.trim(), Normalizer.Form.NFD))
                .replaceAll("");
        folded = folded.replace("æ", "ae").replace("Æ", "AE")
                .replace("œ", "oe").replace("Œ", "OE")
                .replace("ß", "ss")
                .replace("ø", "o").replace("Ø", "O")
                .replace("đ", "d").replace("Đ", "D")
                .replace("ł", "l").replace("Ł", "L")
                .replace("þ", "th").replace("Þ", "TH");
        return folded.toUpperCase(Locale.ROOT);
    }

    /** Comparador pt-BR: chave dobrada, desempate pelo texto original. */
    public static int compare(String a, String b) {
        String sa = a == null ? "" : a;
        String sb = b == null ? "" : b;
        int byKey = sortKey(sa).compareTo(sortKey(sb));
        if (byKey != 0) return byKey;
        return sa.compareToIgnoreCase(sb);
    }

    public static final Comparator<String> COMPARATOR = PtTextOrder::compare;
}

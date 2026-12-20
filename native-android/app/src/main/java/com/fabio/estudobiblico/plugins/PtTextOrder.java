package com.fabio.estudobiblico.plugins;

import java.text.Normalizer;
import java.util.Comparator;
import java.util.Locale;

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

    /** Chave de ordenação sem acentos, em maiúsculas. */
    public static String sortKey(String value) {
        if (value == null) return "";
        String folded = Normalizer.normalize(value.trim(), Normalizer.Form.NFD)
                .replaceAll("\\p{M}+", "");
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

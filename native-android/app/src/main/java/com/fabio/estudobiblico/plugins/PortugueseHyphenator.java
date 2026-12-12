package com.fabio.estudobiblico.plugins;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

/**
 * Hifenizador silábico leve para Português (pt-BR) e compatível com Latim/Inglês.
 * Evita "rios brancos" na justificação de textos em páginas de livro (padrão Calibre / TeX).
 */
final class PortugueseHyphenator {

    private PortugueseHyphenator() {}

    /**
     * Retorna os índices válidos de quebra silábica dentro de `word`
     * (cada índice `k` significa que `word.substring(0, k) + "-"` fica na linha atual
     * e `word.substring(k)` vai para a próxima linha).
     */
    static List<Integer> findBreakPoints(String word) {
        List<Integer> breaks = new ArrayList<>();
        if (word == null) return breaks;
        int len = word.length();
        if (len < 6) return breaks;

        // Só hifeniza palavras puramente alfabéticas (sem URLs, números ou hífens já existentes)
        for (int i = 0; i < len; i++) {
            char c = word.charAt(i);
            if (!Character.isLetter(c)) return breaks;
        }

        String low = word.toLowerCase(Locale.ROOT);
        int minLeft = 2;
        int minRight = 2;

        int i = 0;
        while (i < len) {
            // Avança até a próxima vogal
            while (i < len && !isVowel(low.charAt(i))) i++;
            if (i >= len) break;

            // Consome núcleo vocálico (ditongo/tritongo simples)
            int vStart = i;
            i++;
            while (i < len && isVowel(low.charAt(i)) && !isHiatus(low.charAt(i - 1), low.charAt(i))) {
                i++;
            }

            // Se a próxima letra for vogal formando hiato (ex.: pa-ís, sa-ú-de, po-e-ta)
            if (i < len && isVowel(low.charAt(i))) {
                addIfValid(breaks, i, len, minLeft, minRight);
                continue;
            }

            // Conta consoantes entre este núcleo vocálico e o próximo
            int cStart = i;
            while (i < len && !isVowel(low.charAt(i))) i++;
            int cEnd = i;
            if (cEnd >= len) break; // Consoantes finais da palavra

            int cCount = cEnd - cStart;
            int splitPos;
            if (cCount == 1) {
                // V-CV (ex.: ca-sa, li-vro)
                splitPos = cStart;
            } else if (cCount == 2) {
                char c1 = low.charAt(cStart);
                char c2 = low.charAt(cStart + 1);
                if (isInseparableCluster(c1, c2)) {
                    // V-CCV (ex.: li-vro, a-bra-ço, fi-lho, ca-nhão)
                    splitPos = cStart;
                } else {
                    // VC-CV (ex.: car-ta, pas-so, ter-ra, mun-do)
                    splitPos = cStart + 1;
                }
            } else if (cCount == 3) {
                char c2 = low.charAt(cStart + 1);
                char c3 = low.charAt(cStart + 2);
                if (isInseparableCluster(c2, c3)) {
                    // VC-CCV (ex.: en-trar, com-prar, ex-pli-car)
                    splitPos = cStart + 1;
                } else {
                    // VCC-CV (ex.: pers-pec-ti-va, trans-por-te)
                    splitPos = cStart + 2;
                }
            } else {
                // 4+ consoantes (ex.: ins-trui-do -> ins-trui-do)
                char last2a = low.charAt(cEnd - 2);
                char last2b = low.charAt(cEnd - 1);
                splitPos = isInseparableCluster(last2a, last2b) ? (cEnd - 2) : (cEnd - 1);
            }

            if (splitPos > vStart) {
                addIfValid(breaks, splitPos, len, minLeft, minRight);
            }
        }

        return breaks;
    }

    private static void addIfValid(List<Integer> out, int pos, int len, int minLeft, int minRight) {
        if (pos >= minLeft && (len - pos) >= minRight) {
            if (out.isEmpty() || out.get(out.size() - 1) < pos) {
                out.add(pos);
            }
        }
    }

    private static boolean isVowel(char c) {
        return "aeiouáàâãéêíóôõúü".indexOf(c) >= 0;
    }

    private static boolean isStrongVowel(char c) {
        return "aeoáàâãéêóôõ".indexOf(c) >= 0;
    }

    private static boolean isHiatus(char a, char b) {
        // Vogais idênticas (co-o-pe-rar, crê-em) ou duas vogais abertas/fortes (po-e-ta, ca-os)
        if (a == b) return true;
        if (isStrongVowel(a) && isStrongVowel(b)) return true;
        // Vogal tônica fechada após vogal (sa-í-da, sa-ú-de, ba-ú)
        if (b == 'í' || b == 'ú') return true;
        return false;
    }

    private static boolean isInseparableCluster(char c1, char c2) {
        // Dígrafos inseparáveis em português
        if ((c1 == 'c' || c1 == 'l' || c1 == 'n') && c2 == 'h') return true;
        // Encontros consonantais com L ou R
        if (c2 == 'l' || c2 == 'r') {
            return c1 == 'b' || c1 == 'c' || c1 == 'd' || c1 == 'f'
                || c1 == 'g' || c1 == 'p' || c1 == 't' || c1 == 'v';
        }
        return false;
    }
}

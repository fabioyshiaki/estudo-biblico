package com.fabio.estudobiblico.plugins;

import org.jsoup.nodes.Document;
import org.jsoup.nodes.Element;

import java.util.HashMap;
import java.util.Locale;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.zip.ZipEntry;
import java.util.zip.ZipFile;

/**
 * Parser CSS leve e fiel para folhas de estilo internas e externas (.css) de arquivos EPUB.
 * Extrai regras tipográficas essenciais: itálico, negrito, sublinhado, tachado, sobrescrito,
 * subscrito, tamanho pequeno, alinhamento, recuo de primeira linha, margem esquerda e visibilidade.
 */
final class EpubCssRules {

    private static final Pattern CSS_COMMENT_RE = Pattern.compile("/\\*.*?\\*/", Pattern.DOTALL);
    private static final Pattern CSS_RULE_RE = Pattern.compile("([^{}@]+)\\{([^{}]*)\\}");
    private static final Pattern NUM_UNIT_RE = Pattern.compile("(-?[0-9]+(?:\\.[0-9]+)?)\\s*(em|rem|px|pt|%|ex|cm|mm|in)?", Pattern.CASE_INSENSITIVE);

    static final class RuleStyle {
        Boolean bold;
        Boolean italic;
        Boolean underline;
        Boolean strike;
        Boolean sup;
        Boolean sub;
        Boolean small;
        Boolean hidden;
        EpubDomParser.TextAlign align;
        Boolean noIndent;       // true se text-indent: 0
        Boolean forceIndent;    // true se text-indent > 0
        float leftIndentPt = -1f; // >= 0 se margin-left ou padding-left declarado

        void mergeFrom(RuleStyle other) {
            if (other == null) return;
            if (other.bold != null) this.bold = other.bold;
            if (other.italic != null) this.italic = other.italic;
            if (other.underline != null) this.underline = other.underline;
            if (other.strike != null) this.strike = other.strike;
            if (other.sup != null) this.sup = other.sup;
            if (other.sub != null) this.sub = other.sub;
            if (other.small != null) this.small = other.small;
            if (other.hidden != null) this.hidden = other.hidden;
            if (other.align != null) this.align = other.align;
            if (other.noIndent != null) {
                this.noIndent = other.noIndent;
                if (other.noIndent) this.forceIndent = Boolean.FALSE;
            }
            if (other.forceIndent != null) {
                this.forceIndent = other.forceIndent;
                if (other.forceIndent) this.noIndent = Boolean.FALSE;
            }
            if (other.leftIndentPt >= 0f) {
                this.leftIndentPt = other.leftIndentPt;
            }
        }
    }

    private final Map<String, RuleStyle> bySelector = new HashMap<>();

    void parseCssText(String rawCss) {
        if (rawCss == null || rawCss.trim().isEmpty()) return;
        String clean = CSS_COMMENT_RE.matcher(rawCss).replaceAll(" ");
        Matcher m = CSS_RULE_RE.matcher(clean);
        while (m.find()) {
            String selGroup = m.group(1);
            String decls = m.group(2);
            if (selGroup == null || decls == null) continue;

            RuleStyle parsed = parseDeclarations(decls);
            if (parsed == null) continue;

            for (String rawSel : selGroup.split(",")) {
                String sel = normalizeSimpleSelector(rawSel);
                if (sel == null) continue;
                RuleStyle existing = bySelector.get(sel);
                if (existing == null) {
                    existing = new RuleStyle();
                    bySelector.put(sel, existing);
                }
                existing.mergeFrom(parsed);
            }
        }
    }

    static EpubCssRules loadForDocument(
        ZipFile zip,
        Document rawDoc,
        String entryDir,
        Map<String, String> cssFileCache
    ) {
        EpubCssRules rules = new EpubCssRules();
        if (rawDoc == null) return rules;

        // 1. Folhas de estilo externas referenciadas por <link rel="stylesheet" href="...">
        for (Element link : rawDoc.select("link[href]")) {
            String rel = link.attr("rel").toLowerCase(Locale.ROOT);
            String type = link.attr("type").toLowerCase(Locale.ROOT);
            String href = EpubDomParser.decodeHref(link.attr("href"));
            if (href.isEmpty()) continue;
            if (!rel.contains("stylesheet") && !type.contains("css") && !href.toLowerCase(Locale.ROOT).endsWith(".css")) {
                continue;
            }
            String resolved = EpubDomParser.resolveZipPath(entryDir, href);
            if (resolved.isEmpty()) continue;
            String cssContent = cssFileCache.get(resolved.toLowerCase(Locale.ROOT));
            if (cssContent == null) {
                cssContent = "";
                try {
                    ZipEntry ze = EpubDomParser.findZipEntryCaseInsensitive(zip, resolved);
                    if (ze != null) {
                        cssContent = EpubDomParser.readZipEntryUtf8(zip, ze, 1024 * 1024);
                    }
                } catch (Exception ignored) {
                }
                cssFileCache.put(resolved.toLowerCase(Locale.ROOT), cssContent);
            }
            if (!cssContent.isEmpty()) {
                rules.parseCssText(cssContent);
            }
        }

        // 2. Blocos <style> inline
        for (Element st : rawDoc.select("style")) {
            String data = st.data();
            if (data != null && !data.trim().isEmpty()) {
                rules.parseCssText(data);
            }
        }

        return rules;
    }

    RuleStyle resolveForElement(Element el) {
        RuleStyle out = new RuleStyle();
        if (el == null) return out;

        String tag = el.tagName().toLowerCase(Locale.ROOT);
        // 1. Regra de tag (ex.: "p", "blockquote")
        RuleStyle tagRule = bySelector.get(tag);
        if (tagRule != null) out.mergeFrom(tagRule);

        // 2. Regras de classe (.cls) e tag+classe (tag.cls)
        String clsAttr = el.className();
        if (clsAttr != null && !clsAttr.trim().isEmpty()) {
            for (String token : clsAttr.trim().split("\\s+")) {
                if (token.isEmpty()) continue;
                String lowTok = token.toLowerCase(Locale.ROOT);
                RuleStyle clsRule = bySelector.get("." + lowTok);
                if (clsRule != null) out.mergeFrom(clsRule);
                RuleStyle tagClsRule = bySelector.get(tag + "." + lowTok);
                if (tagClsRule != null) out.mergeFrom(tagClsRule);
            }
        }

        // 3. Regra de ID (#id)
        String idAttr = el.id();
        if (idAttr != null && !idAttr.trim().isEmpty()) {
            RuleStyle idRule = bySelector.get("#" + idAttr.trim().toLowerCase(Locale.ROOT));
            if (idRule != null) out.mergeFrom(idRule);
        }

        // 4. Inline style="" (maior prioridade)
        String inlineStyle = el.attr("style");
        if (inlineStyle != null && !inlineStyle.trim().isEmpty()) {
            RuleStyle inRule = parseDeclarations(inlineStyle);
            if (inRule != null) out.mergeFrom(inRule);
        }

        return out;
    }

    private static String normalizeSimpleSelector(String rawSel) {
        if (rawSel == null) return null;
        String s = rawSel.trim().toLowerCase(Locale.ROOT);
        if (s.isEmpty()) return null;
        // Ignora pseudo-elementos/pseudo-classes como :first-letter, :hover, ::before
        if (s.contains(":")) return null;
        // Para seletores descendentes simples (ex.: "div.body p.italic"), pega o último componente simples
        String[] parts = s.split("[\\s>+~]+");
        String last = parts.length > 0 ? parts[parts.length - 1].trim() : "";
        if (last.isEmpty() || last.equals("*") || last.contains("[")) return null;
        return last;
    }

    private static RuleStyle parseDeclarations(String decls) {
        RuleStyle rs = new RuleStyle();
        boolean any = false;

        for (String part : decls.split(";")) {
            int colon = part.indexOf(':');
            if (colon <= 0) continue;
            String prop = part.substring(0, colon).trim().toLowerCase(Locale.ROOT);
            String val = part.substring(colon + 1).trim().toLowerCase(Locale.ROOT);
            // Remove !important
            if (val.endsWith("!important")) {
                val = val.substring(0, val.length() - "!important".length()).trim();
            }
            if (val.isEmpty()) continue;

            if ("font-style".equals(prop)) {
                if (val.contains("italic") || val.contains("oblique")) {
                    rs.italic = Boolean.TRUE;
                    any = true;
                } else if (val.equals("normal")) {
                    rs.italic = Boolean.FALSE;
                    any = true;
                }
            } else if ("font-weight".equals(prop)) {
                if (val.contains("bold") || val.equals("600") || val.equals("700") || val.equals("800") || val.equals("900")) {
                    rs.bold = Boolean.TRUE;
                    any = true;
                } else if (val.equals("normal") || val.equals("400") || val.equals("300")) {
                    rs.bold = Boolean.FALSE;
                    any = true;
                }
            } else if ("text-decoration".equals(prop)) {
                if (val.contains("underline")) {
                    rs.underline = Boolean.TRUE;
                    any = true;
                }
                if (val.contains("line-through")) {
                    rs.strike = Boolean.TRUE;
                    any = true;
                }
            } else if ("vertical-align".equals(prop)) {
                if (val.contains("super") || val.contains("top")) {
                    if (val.contains("super")) {
                        rs.sup = Boolean.TRUE;
                        any = true;
                    }
                } else if (val.contains("sub")) {
                    rs.sub = Boolean.TRUE;
                    any = true;
                }
            } else if ("font-size".equals(prop)) {
                if (val.contains("small") || val.contains("x-small") || val.contains("xx-small")) {
                    rs.small = Boolean.TRUE;
                    any = true;
                } else {
                    float emVal = parseRelativeEm(val);
                    if (emVal > 0f && emVal <= 0.88f) {
                        rs.small = Boolean.TRUE;
                        any = true;
                    }
                }
            } else if ("text-align".equals(prop)) {
                if (val.contains("center")) {
                    rs.align = EpubDomParser.TextAlign.CENTER;
                    any = true;
                } else if (val.contains("right") || val.contains("end")) {
                    rs.align = EpubDomParser.TextAlign.RIGHT;
                    any = true;
                } else if (val.contains("justify")) {
                    rs.align = EpubDomParser.TextAlign.JUSTIFY;
                    any = true;
                } else if (val.contains("left") || val.contains("start")) {
                    rs.align = EpubDomParser.TextAlign.LEFT;
                    any = true;
                }
            } else if ("text-indent".equals(prop)) {
                float pt = parseLengthToPt(val);
                if (!Float.isNaN(pt)) {
                    if (pt <= 0.5f) {
                        rs.noIndent = Boolean.TRUE;
                    } else {
                        rs.forceIndent = Boolean.TRUE;
                    }
                    any = true;
                }
            } else if ("margin-left".equals(prop) || "padding-left".equals(prop)) {
                float pt = parseLengthToPt(val);
                if (!Float.isNaN(pt) && pt > 0f) {
                    float clamped = Math.min(120f, pt);
                    if (clamped > rs.leftIndentPt) {
                        rs.leftIndentPt = clamped;
                        any = true;
                    }
                }
            } else if ("display".equals(prop) && val.equals("none")) {
                rs.hidden = Boolean.TRUE;
                any = true;
            } else if ("visibility".equals(prop) && val.equals("hidden")) {
                rs.hidden = Boolean.TRUE;
                any = true;
            }
        }

        return any ? rs : null;
    }

    private static float parseRelativeEm(String val) {
        Matcher m = NUM_UNIT_RE.matcher(val);
        if (!m.find()) return -1f;
        try {
            float num = Float.parseFloat(m.group(1));
            String unit = m.group(2) != null ? m.group(2).toLowerCase(Locale.ROOT) : "";
            if ("em".equals(unit) || "rem".equals(unit)) return num;
            if ("%".equals(unit)) return num / 100f;
        } catch (Exception ignored) {
        }
        return -1f;
    }

    private static float parseLengthToPt(String val) {
        Matcher m = NUM_UNIT_RE.matcher(val);
        if (!m.find()) return Float.NaN;
        try {
            float num = Float.parseFloat(m.group(1));
            String unit = m.group(2) != null ? m.group(2).toLowerCase(Locale.ROOT) : "";
            if (num == 0f) return 0f;
            if ("em".equals(unit) || "rem".equals(unit)) return num * 11f;
            if ("ex".equals(unit)) return num * 5.5f;
            if ("pt".equals(unit)) return num;
            if ("px".equals(unit)) return num * 0.75f;
            if ("cm".equals(unit)) return num * 28.35f;
            if ("mm".equals(unit)) return num * 2.835f;
            if ("in".equals(unit)) return num * 72f;
            if ("%".equals(unit)) return (num / 100f) * 320f;
            return num * 0.75f;
        } catch (Exception ignored) {
            return Float.NaN;
        }
    }
}

package com.fabio.estudobiblico.plugins;

import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.pdf.PdfRenderer;

import com.google.android.gms.tasks.Tasks;
import com.google.mlkit.vision.common.InputImage;
import com.google.mlkit.vision.text.Text;
import com.google.mlkit.vision.text.TextRecognizer;
import com.tom_roush.pdfbox.pdmodel.PDDocument;
import com.tom_roush.pdfbox.pdmodel.PDPage;
import com.tom_roush.pdfbox.pdmodel.common.PDRectangle;
import com.tom_roush.pdfbox.text.PDFTextStripper;
import com.tom_roush.pdfbox.text.TextPosition;

import java.io.IOException;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.List;
import java.util.concurrent.TimeUnit;

/**
 * Utilitário geométrico e de orientação 100% OFF-LINE (0 tokens) para PDFs da Biblioteca (v6.2):
 * 1. Detecta orientação incorreta (90°, 180°, 270°) tanto em PDFs digitais (`TextPosition.getDir()`)
 *    quanto em PDFs escaneados (`ML Kit Text.Line.getAngle()` + sondagem de rotação), com caminho
 *    rápido de 1 passagem para páginas normais ou livros uniformemente rotacionados.
 * 2. Calcula proporção de página dupla ("livro aberto") considerando a rotação já corrigida
 *    e gera os retângulos [esquerda, direita] respeitando 0° / 90° / 180° / 270°.
 * 3. Reordena caixas de texto em páginas de 2 colunas para leitura correta (Coluna 1 -> Coluna 2)
 *    preservando cabeçalhos, faixas centrais e rodapés de largura total.
 */
public final class PdfOrientationAndLayoutHelper {

    private static final int ORIENT_SCAN_MAX_SIDE = 760;
    private static final long ORIENT_OCR_TIMEOUT_SEC = 18L;

    private PdfOrientationAndLayoutHelper() {}

    public static class TextBox {
        public String text;
        public float x;
        public float y;
        public float w;
        public float h;
    }

    public static class OrientationResult {
        public final int addClockwiseDeg; // 0, 90, 180, 270
        public final int lettersDetected;
        public final boolean confident;

        public OrientationResult(int addClockwiseDeg, int lettersDetected, boolean confident) {
            this.addClockwiseDeg = normalizeRotation(addClockwiseDeg);
            this.lettersDetected = lettersDetected;
            this.confident = confident;
        }
    }

    private static class EvalScore {
        int cwRot;
        int totalLetters;
        int uprightLetters;
        float uprightScore;
        int hintAddCW;
    }

    public static int normalizeRotation(int rawRot) {
        int r = rawRot % 360;
        return r < 0 ? r + 360 : r;
    }

    public static PDRectangle getEffectiveBox(PDPage page) {
        if (page == null) return PDRectangle.A4;
        PDRectangle cb = page.getCropBox();
        if (cb != null && cb.getWidth() > 1f && cb.getHeight() > 1f) return cb;
        PDRectangle mb = page.getMediaBox();
        return mb != null ? mb : PDRectangle.A4;
    }

    public static boolean isSpreadPageWithRotation(PDPage page, int effectiveRotDeg, float ratioThreshold) {
        if (page == null) return false;
        PDRectangle box = getEffectiveBox(page);
        float w = box.getWidth();
        float h = box.getHeight();
        if (w <= 1f || h <= 1f) return false;
        int rot = normalizeRotation(effectiveRotDeg);
        boolean swapped = (rot == 90 || rot == 270);
        float effW = swapped ? h : w;
        float effH = swapped ? w : h;
        return (effW / effH) >= ratioThreshold;
    }

    /**
     * Calcula os retângulos [visualLeft, visualRight] respeitando a rotação efetiva (0, 90, 180, 270).
     */
    public static PDRectangle[] computeVisualLeftRightRects(PDRectangle box, int rotDeg, float overlap) {
        int rot = normalizeRotation(rotDeg);
        float llx = box.getLowerLeftX();
        float lly = box.getLowerLeftY();
        float urx = box.getUpperRightX();
        float ury = box.getUpperRightY();
        float w = urx - llx;
        float h = ury - lly;

        if (rot == 0) {
            float midX = llx + (w * 0.5f);
            float pad = w * overlap;
            PDRectangle left = makeRect(llx, lly, Math.min(urx, midX + pad), ury);
            PDRectangle right = makeRect(Math.max(llx, midX - pad), lly, urx, ury);
            return new PDRectangle[] { left, right };
        }
        if (rot == 180) {
            float midX = llx + (w * 0.5f);
            float pad = w * overlap;
            PDRectangle left = makeRect(Math.max(llx, midX - pad), lly, urx, ury);
            PDRectangle right = makeRect(llx, lly, Math.min(urx, midX + pad), ury);
            return new PDRectangle[] { left, right };
        }
        if (rot == 90) {
            float midY = lly + (h * 0.5f);
            float pad = h * overlap;
            PDRectangle left = makeRect(llx, lly, urx, Math.min(ury, midY + pad));
            PDRectangle right = makeRect(llx, Math.max(lly, midY - pad), urx, ury);
            return new PDRectangle[] { left, right };
        }
        // rot == 270 (90° anti-horário: topo original vira esquerda, base original vira direita)
        float midY = lly + (h * 0.5f);
        float pad = h * overlap;
        PDRectangle left = makeRect(llx, Math.max(lly, midY - pad), urx, ury);
        PDRectangle right = makeRect(llx, lly, urx, Math.min(ury, midY + pad));
        return new PDRectangle[] { left, right };
    }

    private static PDRectangle makeRect(float llx, float lly, float urx, float ury) {
        PDRectangle r = new PDRectangle();
        r.setLowerLeftX(llx);
        r.setLowerLeftY(lly);
        r.setUpperRightX(urx);
        r.setUpperRightY(ury);
        return r;
    }

    // =========================================================================
    // 1. DETECÇÃO DE ORIENTAÇÃO EM PDF DIGITAL (PDFBOX TextPosition.getDir())
    // =========================================================================

    private static class DigitalOrientationStripper extends PDFTextStripper {
        final int[] votes = new int[4]; // 0->0°, 1->90°, 2->180°, 3->270°
        int totalChars = 0;
        final int pageRotation;

        DigitalOrientationStripper(int pageRotation) throws IOException {
            super();
            this.pageRotation = normalizeRotation(pageRotation);
        }

        @Override
        protected void writeString(String text, List<TextPosition> textPositions) throws IOException {
            if (textPositions != null) {
                for (TextPosition tp : textPositions) {
                    if (tp == null) continue;
                    String uni = tp.getUnicode();
                    if (uni == null || uni.trim().isEmpty()) continue;
                    boolean hasAlnum = false;
                    for (int i = 0; i < uni.length(); i++) {
                        if (Character.isLetterOrDigit(uni.charAt(i))) {
                            hasAlnum = true;
                            break;
                        }
                    }
                    if (!hasAlnum) continue;
                    int dir = snapToRightAngle(tp.getDir());
                    int addCW = normalizeRotation(dir - pageRotation);
                    votes[addCW / 90]++;
                    totalChars++;
                }
            }
            super.writeString(text, textPositions);
        }
    }

    public static OrientationResult detectDigitalPageOrientation(PDDocument doc, int pageNum1Based) {
        try {
            PDPage page = doc.getPage(pageNum1Based - 1);
            int pageRot = normalizeRotation(page.getRotation());
            DigitalOrientationStripper stripper = new DigitalOrientationStripper(pageRot);
            stripper.setStartPage(pageNum1Based);
            stripper.setEndPage(pageNum1Based);
            stripper.getText(doc);

            if (stripper.totalChars < 18) {
                return new OrientationResult(0, stripper.totalChars, false);
            }

            int bestIdx = 0;
            int bestVotes = stripper.votes[0];
            for (int i = 1; i < 4; i++) {
                if (stripper.votes[i] > bestVotes) {
                    bestVotes = stripper.votes[i];
                    bestIdx = i;
                }
            }

            float ratio = (float) bestVotes / (float) stripper.totalChars;
            if (bestIdx != 0 && ratio >= 0.72f) {
                return new OrientationResult(bestIdx * 90, stripper.totalChars, true);
            }
            return new OrientationResult(0, stripper.totalChars, ratio >= 0.65f);
        } catch (Exception ignored) {
            return new OrientationResult(0, 0, false);
        }
    }

    // =========================================================================
    // 2. DETECÇÃO DE ORIENTAÇÃO EM PDF ESCANEADO (ML KIT v2 getAngle + SONDAGEM)
    // =========================================================================

    public static OrientationResult detectScannedPageOrientation(
        PdfRenderer renderer,
        int pageIdx0Based,
        TextRecognizer recognizer,
        Object ocrLock,
        int preferredAddCW
    ) {
        if (renderer == null || pageIdx0Based < 0 || pageIdx0Based >= renderer.getPageCount()) {
            return new OrientationResult(0, 0, false);
        }

        PdfRenderer.Page page = null;
        Bitmap bmp = null;
        try {
            page = renderer.openPage(pageIdx0Based);
            int ptW = Math.max(1, page.getWidth());
            int ptH = Math.max(1, page.getHeight());
            int maxPt = Math.max(ptW, ptH);
            float scale = (float) ORIENT_SCAN_MAX_SIDE / (float) maxPt;
            int bmpW = Math.max(120, Math.round(ptW * scale));
            int bmpH = Math.max(120, Math.round(ptH * scale));

            bmp = Bitmap.createBitmap(bmpW, bmpH, Bitmap.Config.ARGB_8888);
            Canvas c = new Canvas(bmp);
            c.drawColor(Color.WHITE);
            page.render(bmp, null, null, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY);

            int pref = normalizeRotation(preferredAddCW);
            EvalScore[] tested = new EvalScore[4];

            // Caminho rápido: testa o ângulo esperado primeiro (0° por padrão ou ângulo dominante do livro)
            EvalScore first = evaluateBitmapRotation(bmp, recognizer, ocrLock, pref);
            tested[pref / 90] = first;

            if (first.uprightLetters >= 28 && first.totalLetters > 0 &&
                ((float) first.uprightLetters / (float) first.totalLetters) >= 0.74f) {
                return new OrientationResult(pref, first.uprightLetters, true);
            }

            // Se testou 0° e o ML Kit já informou ângulo dominante de linha (+90°, -90°, 180°), confirma direto
            if (pref == 0 && first.hintAddCW != 0) {
                int hint = first.hintAddCW;
                EvalScore hintEval = evaluateBitmapRotation(bmp, recognizer, ocrLock, hint);
                tested[hint / 90] = hintEval;
                if (hintEval.uprightLetters >= 20 && hintEval.uprightScore >= Math.max(first.uprightScore * 1.2f, 12f)) {
                    return new OrientationResult(hint, hintEval.uprightLetters, true);
                }
            }

            // Sonda os ângulos restantes (priorizando 0°, 270°, 90°, 180°)
            int[] order = new int[] { 0, 270, 90, 180 };
            for (int deg : order) {
                int slot = deg / 90;
                if (tested[slot] == null) {
                    tested[slot] = evaluateBitmapRotation(bmp, recognizer, ocrLock, deg);
                    if (deg != 0 && tested[0] != null &&
                        tested[slot].uprightLetters >= 36 &&
                        tested[slot].uprightScore >= Math.max(tested[0].uprightScore * 1.45f, 24f)) {
                        return new OrientationResult(deg, tested[slot].uprightLetters, true);
                    }
                }
            }

            EvalScore zeroScore = tested[0];
            EvalScore best = zeroScore;
            for (int i = 1; i < 4; i++) {
                if (tested[i] != null && (best == null || tested[i].uprightScore > best.uprightScore)) {
                    best = tested[i];
                }
            }

            if (best == null || best.uprightLetters < 14) {
                return new OrientationResult(0, best != null ? best.uprightLetters : 0, false);
            }

            if (best.cwRot != 0) {
                float base0 = zeroScore != null ? zeroScore.uprightScore : 0f;
                if (best.uprightScore >= Math.max(base0 * 1.25f, 10f)) {
                    return new OrientationResult(best.cwRot, best.uprightLetters, true);
                }
            }
            return new OrientationResult(0, zeroScore != null ? zeroScore.uprightLetters : best.uprightLetters, true);
        } catch (Exception ignored) {
            return new OrientationResult(0, 0, false);
        } finally {
            if (bmp != null) bmp.recycle();
            if (page != null) try { page.close(); } catch (Exception ignored) {}
        }
    }

    private static EvalScore evaluateBitmapRotation(
        Bitmap bmp,
        TextRecognizer recognizer,
        Object ocrLock,
        int cwRotDeg
    ) {
        EvalScore es = new EvalScore();
        es.cwRot = normalizeRotation(cwRotDeg);
        try {
            InputImage image = InputImage.fromBitmap(bmp, es.cwRot);
            Text res;
            synchronized (ocrLock) {
                res = Tasks.await(recognizer.process(image), ORIENT_OCR_TIMEOUT_SEC, TimeUnit.SECONDS);
            }
            if (res == null) return es;

            float[] angleBucketWeight = new float[4]; // 0, 90, 180, 270 (sentido horário da linha)
            for (Text.TextBlock blk : res.getTextBlocks()) {
                for (Text.Line line : blk.getLines()) {
                    String txt = line.getText();
                    if (txt == null || txt.isEmpty()) continue;
                    int letters = countValidLetters(txt);
                    if (letters <= 0) continue;

                    float conf = line.getConfidence();
                    float wConf = conf > 0.05f ? Math.min(1f, conf) : 0.65f;
                    float ang = line.getAngle(); // [-180, 180], positivo = horário
                    float absAng = Math.abs(ang);

                    es.totalLetters += letters;
                    float weight = letters * (0.4f + wConf);

                    int snappedCW = snapToRightAngle(ang);
                    angleBucketWeight[snappedCW / 90] += weight;

                    if (absAng <= 28f) {
                        es.uprightLetters += letters;
                        // Bônus leve para palavras completas reais (>= 3 letras)
                        int wordBonus = letters >= 4 ? 1 : 0;
                        es.uprightScore += (weight + wordBonus * 0.5f);
                    }
                }
            }

            if (es.cwRot == 0) {
                int bestB = 0;
                float bestW = angleBucketWeight[0];
                float totalW = angleBucketWeight[0];
                for (int i = 1; i < 4; i++) {
                    totalW += angleBucketWeight[i];
                    if (angleBucketWeight[i] > bestW) {
                        bestW = angleBucketWeight[i];
                        bestB = i;
                    }
                }
                if (bestB != 0 && totalW > 0f && (bestW / totalW) >= 0.62f) {
                    // Se o texto está girado +90° (bestB=1), precisamos girar +270° para ficar em pé
                    es.hintAddCW = normalizeRotation(360 - (bestB * 90));
                }
            }
        } catch (Exception ignored) {
        }
        return es;
    }

    private static int snapToRightAngle(float deg) {
        float norm = deg % 360f;
        if (norm < 0f) norm += 360f;
        int idx = Math.round(norm / 90f) % 4;
        return idx * 90;
    }

    private static int countValidLetters(String s) {
        int c = 0;
        for (int i = 0; i < s.length(); i++) {
            char ch = s.charAt(i);
            if (Character.isLetter(ch)) c++;
        }
        return c;
    }

    // =========================================================================
    // 3. ORDENAÇÃO DE PÁGINAS EM 2 COLUNAS (COLUNA 1 INTEIRA -> COLUNA 2 INTEIRA)
    // =========================================================================

    public static List<TextBox> reorderBoxesInReadingOrder(List<TextBox> rawBoxes) {
        if (rawBoxes == null || rawBoxes.size() <= 1) {
            return rawBoxes != null ? rawBoxes : new ArrayList<>();
        }

        List<TextBox> list = new ArrayList<>(rawBoxes.size());
        for (TextBox b : rawBoxes) {
            if (b != null && b.text != null && !b.text.trim().isEmpty()) {
                list.add(b);
            }
        }
        if (list.size() < 6) {
            sortSimpleReadingOrder(list);
            return list;
        }

        float splitX = detectTwoColumnGutter(list);
        if (splitX <= 0f) {
            sortSimpleReadingOrder(list);
            return list;
        }

        // Separa faixas de largura total (títulos/cabeçalhos/rodapés que cruzam o gutter)
        // das caixas que pertencem à coluna esquerda ou direita
        List<TextBox> fullWidth = new ArrayList<>();
        List<TextBox> colBoxes = new ArrayList<>();
        float margin = 0.015f;

        for (TextBox b : list) {
            float right = b.x + b.w;
            boolean crossesGutter = (b.x < splitX - margin) && (right > splitX + margin);
            if (crossesGutter || b.w >= 0.62f) {
                fullWidth.add(b);
            } else {
                colBoxes.add(b);
            }
        }

        sortSimpleReadingOrder(fullWidth);

        List<TextBox> result = new ArrayList<>(list.size());
        float bandTop = -1f;

        for (TextBox banner : fullWidth) {
            List<TextBox> bandLeft = new ArrayList<>();
            List<TextBox> bandRight = new ArrayList<>();
            for (TextBox cb : colBoxes) {
                float cy = cb.y + (cb.h * 0.5f);
                if (cy > bandTop && cy <= banner.y) {
                    float cx = cb.x + (cb.w * 0.5f);
                    if (cx < splitX) bandLeft.add(cb);
                    else bandRight.add(cb);
                }
            }
            sortSimpleReadingOrder(bandLeft);
            sortSimpleReadingOrder(bandRight);
            result.addAll(bandLeft);
            result.addAll(bandRight);
            result.add(banner);
            bandTop = banner.y;
        }

        List<TextBox> tailLeft = new ArrayList<>();
        List<TextBox> tailRight = new ArrayList<>();
        for (TextBox cb : colBoxes) {
            float cy = cb.y + (cb.h * 0.5f);
            if (cy > bandTop) {
                float cx = cb.x + (cb.w * 0.5f);
                if (cx < splitX) tailLeft.add(cb);
                else tailRight.add(cb);
            }
        }
        sortSimpleReadingOrder(tailLeft);
        sortSimpleReadingOrder(tailRight);
        result.addAll(tailLeft);
        result.addAll(tailRight);

        return result;
    }

    private static float detectTwoColumnGutter(List<TextBox> boxes) {
        float bestX = -1f;
        int bestScore = Integer.MIN_VALUE;

        for (int pct = 38; pct <= 62; pct++) {
            float s = pct / 100f;
            int leftOnly = 0;
            int rightOnly = 0;
            int crossingBody = 0;

            for (TextBox b : boxes) {
                float right = b.x + b.w;
                boolean inBodyY = b.y >= 0.06f && (b.y + b.h) <= 0.94f;
                if (right <= s + 0.012f && b.w <= 0.56f) {
                    leftOnly++;
                } else if (b.x >= s - 0.012f && b.w <= 0.56f) {
                    rightOnly++;
                } else if (inBodyY && b.x < s - 0.012f && right > s + 0.012f) {
                    crossingBody++;
                }
            }

            if (leftOnly >= 4 && rightOnly >= 4) {
                int totalCols = leftOnly + rightOnly;
                if (crossingBody <= Math.max(2, totalCols / 6)) {
                    int score = (Math.min(leftOnly, rightOnly) * 3) - (crossingBody * 6) - Math.abs(pct - 50);
                    if (score > bestScore) {
                        bestScore = score;
                        bestX = s;
                    }
                }
            }
        }
        return bestX;
    }

    private static void sortSimpleReadingOrder(List<TextBox> list) {
        Collections.sort(list, new Comparator<TextBox>() {
            @Override
            public int compare(TextBox a, TextBox b) {
                float tol = Math.max(0.006f, Math.min(a.h, b.h) * 0.55f);
                if (Math.abs(a.y - b.y) <= tol) {
                    return Float.compare(a.x, b.x);
                }
                return Float.compare(a.y, b.y);
            }
        });
    }

    public static String joinBoxesToPlainText(List<TextBox> orderedBoxes) {
        if (orderedBoxes == null || orderedBoxes.isEmpty()) return "";
        StringBuilder sb = new StringBuilder();
        TextBox prev = null;
        for (TextBox b : orderedBoxes) {
            if (b == null || b.text == null) continue;
            String t = b.text.trim();
            if (t.isEmpty()) continue;
            if (prev != null) {
                float tol = Math.max(0.006f, Math.min(prev.h, b.h) * 0.55f);
                boolean sameLine = Math.abs(b.y - prev.y) <= tol && b.x >= prev.x;
                if (sameLine) {
                    sb.append(' ');
                } else {
                    sb.append('\n');
                }
            }
            sb.append(t);
            prev = b;
        }
        return sb.toString().trim();
    }
}

// FIM PdfOrientationAndLayoutHelper.java

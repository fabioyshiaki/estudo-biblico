package com.fabio.estudobiblico.plugins;

import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Matrix;
import android.graphics.Point;
import android.graphics.Rect;
import android.graphics.pdf.PdfRenderer;

import com.google.android.gms.tasks.Tasks;
import com.google.mlkit.vision.common.InputImage;
import com.google.mlkit.vision.text.Text;
import com.google.mlkit.vision.text.TextRecognizer;
import com.tom_roush.pdfbox.cos.COSName;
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
 * Utilitário geométrico e de orientação 100% OFF-LINE (0 tokens) para PDFs da Biblioteca (v6.4):
 * 1. Detecta texto na vertical / invertido (90°, 180°, 270°) tanto em PDFs digitais
 *    (processTextPosition em coordenadas de tela) quanto em PDFs escaneados
 *    (rotação física real do Bitmap via Matrix + vetor real de cornerPoints do ML Kit).
 * 2. Confirma folha dupla pelo conteúdo das duas metades e pela calha central,
 *    depois de girar a folha para a orientação de leitura. Proporção sozinha
 *    nunca confirma: página simples vertical/deitada não pode ser cortada.
 *    A análise avançada renderiza em maior resolução, pontua várias hipóteses
 *    de calha e confirma por OCR local nas duas metades; na dúvida, não corta
 *    (a folha fica para a correção local/manual, nunca para IA neste fluxo).
 * 3. Reordena caixas de texto em páginas de 2 colunas para leitura limpa (Coluna 1 -> Coluna 2).
 */
public final class PdfOrientationAndLayoutHelper {

    private static final int ORIENT_SCAN_MAX_SIDE = 1120;
    private static final int GUTTER_SCAN_MAX_WIDTH = 640;
    private static final long ORIENT_OCR_TIMEOUT_SEC = 20L;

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

    /** Resultado conservador da confirmação visual de uma folha dupla. */
    public static class SpreadContentResult {
        public final boolean confirmed;
        public final boolean uncertain;
        public final float gutterFraction;
        public final float centerInkDensity;
        public final float leftInkShare;
        public final float rightInkShare;
        public final String reason;
        /** Pontuação 0..1 da hipótese (calha + equilíbrio + blocos + OCR). */
        public final float confidenceScore;
        public final int leftOcrLetters;
        public final int rightOcrLetters;
        /** -1 = nenhuma; 0 = metade esquerda em branco; 1 = direita em branco. */
        public final int blankHalfSide;
        /**
         * Frações (0..1 da folha já girada para leitura) de faixa de scanner
         * detectada em cada borda e que deve ficar fora da análise e do
         * recorte: cinza/preto uniforme de borda não é conteúdo da página.
         */
        public final float trimLeftFraction;
        public final float trimRightFraction;
        public final float trimTopFraction;
        public final float trimBottomFraction;
        /** Fração das linhas de corpo com tinta atravessando a calha. */
        public final float crossingRatio;
        /** Densidade de tinta das metades (referência p/ a calha). */
        public final float sideInkDensity;
        /**
         * Bordas internas do conteúdo (frações da folha girada): fim da
         * tinta da metade esquerda e início da tinta da direita. O corte
         * usa essas bordas com margem de segurança e nunca invade texto;
         * -1 quando não medido.
         */
        public final float leftContentRightFraction;
        public final float rightContentLeftFraction;

        public SpreadContentResult(
            boolean confirmed,
            boolean uncertain,
            float gutterFraction,
            float centerInkDensity,
            float leftInkShare,
            float rightInkShare,
            String reason
        ) {
            this(confirmed, uncertain, gutterFraction, centerInkDensity,
                leftInkShare, rightInkShare, reason, 0f, 0, 0, -1, 0f, 0f, 0f, 0f);
        }

        public SpreadContentResult(
            boolean confirmed,
            boolean uncertain,
            float gutterFraction,
            float centerInkDensity,
            float leftInkShare,
            float rightInkShare,
            String reason,
            float confidenceScore,
            int leftOcrLetters,
            int rightOcrLetters
        ) {
            this(confirmed, uncertain, gutterFraction, centerInkDensity,
                leftInkShare, rightInkShare, reason, confidenceScore,
                leftOcrLetters, rightOcrLetters, -1, 0f, 0f, 0f, 0f);
        }

        public SpreadContentResult(
            boolean confirmed,
            boolean uncertain,
            float gutterFraction,
            float centerInkDensity,
            float leftInkShare,
            float rightInkShare,
            String reason,
            float confidenceScore,
            int leftOcrLetters,
            int rightOcrLetters,
            int blankHalfSide,
            float trimLeftFraction,
            float trimRightFraction,
            float trimTopFraction,
            float trimBottomFraction
        ) {
            this(confirmed, uncertain, gutterFraction, centerInkDensity,
                leftInkShare, rightInkShare, reason, confidenceScore,
                leftOcrLetters, rightOcrLetters, blankHalfSide,
                trimLeftFraction, trimRightFraction, trimTopFraction,
                trimBottomFraction, 1f, 0f);
        }

        public SpreadContentResult(
            boolean confirmed,
            boolean uncertain,
            float gutterFraction,
            float centerInkDensity,
            float leftInkShare,
            float rightInkShare,
            String reason,
            float confidenceScore,
            int leftOcrLetters,
            int rightOcrLetters,
            int blankHalfSide,
            float trimLeftFraction,
            float trimRightFraction,
            float trimTopFraction,
            float trimBottomFraction,
            float crossingRatio,
            float sideInkDensity
        ) {
            this(confirmed, uncertain, gutterFraction, centerInkDensity,
                leftInkShare, rightInkShare, reason, confidenceScore,
                leftOcrLetters, rightOcrLetters, blankHalfSide,
                trimLeftFraction, trimRightFraction, trimTopFraction,
                trimBottomFraction, crossingRatio, sideInkDensity, -1f, -1f);
        }

        public SpreadContentResult(
            boolean confirmed,
            boolean uncertain,
            float gutterFraction,
            float centerInkDensity,
            float leftInkShare,
            float rightInkShare,
            String reason,
            float confidenceScore,
            int leftOcrLetters,
            int rightOcrLetters,
            int blankHalfSide,
            float trimLeftFraction,
            float trimRightFraction,
            float trimTopFraction,
            float trimBottomFraction,
            float crossingRatio,
            float sideInkDensity,
            float leftContentRightFraction,
            float rightContentLeftFraction
        ) {
            this.confirmed = confirmed;
            this.uncertain = uncertain;
            this.gutterFraction = Math.max(0.42f, Math.min(0.58f, gutterFraction));
            this.centerInkDensity = centerInkDensity;
            this.leftInkShare = leftInkShare;
            this.rightInkShare = rightInkShare;
            this.reason = reason == null ? "" : reason;
            this.confidenceScore = Math.max(0f, Math.min(1f, confidenceScore));
            this.leftOcrLetters = Math.max(0, leftOcrLetters);
            this.rightOcrLetters = Math.max(0, rightOcrLetters);
            this.blankHalfSide = blankHalfSide;
            this.trimLeftFraction = Math.max(0f, Math.min(0.25f, trimLeftFraction));
            this.trimRightFraction = Math.max(0f, Math.min(0.25f, trimRightFraction));
            this.trimTopFraction = Math.max(0f, Math.min(0.20f, trimTopFraction));
            this.trimBottomFraction = Math.max(0f, Math.min(0.20f, trimBottomFraction));
            this.crossingRatio = Math.max(0f, Math.min(1f, crossingRatio));
            this.sideInkDensity = Math.max(0f, sideInkDensity);
            this.leftContentRightFraction = leftContentRightFraction < 0f
                ? -1f : Math.max(0f, Math.min(1f, leftContentRightFraction));
            this.rightContentLeftFraction = rightContentLeftFraction < 0f
                ? -1f : Math.max(0f, Math.min(1f, rightContentLeftFraction));
        }
    }

    private static class EvalScore {
        int cwRot;
        int totalLetters;
        int uprightLetters;
        int verticalLetters;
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

    public static void clearAuxiliaryPageBoxes(PDPage page) {
        if (page == null || page.getCOSObject() == null) return;
        page.getCOSObject().removeItem(COSName.TRIM_BOX);
        page.getCOSObject().removeItem(COSName.BLEED_BOX);
        page.getCOSObject().removeItem(COSName.ART_BOX);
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
     * Sobrecarga compatível que divide no meio (0.50).
     */
    public static PDRectangle[] computeVisualLeftRightRects(PDRectangle box, int rotDeg, float overlap) {
        return computeVisualLeftRightRects(box, rotDeg, 0.5f, overlap);
    }

    /**
     * Calcula os retângulos [visualLeft, visualRight] usando a fração exata da calha central
     * (`splitFraction` entre 0.40 e 0.60, medida da esquerda visual para a direita visual),
     * respeitando a rotação efetiva da página (0°, 90°, 180°, 270°).
     */
    public static PDRectangle[] computeVisualLeftRightRects(
        PDRectangle box,
        int rotDeg,
        float splitFraction,
        float overlap
    ) {
        int rot = normalizeRotation(rotDeg);
        float frac = Math.max(0.40f, Math.min(0.60f, splitFraction));
        float llx = box.getLowerLeftX();
        float lly = box.getLowerLeftY();
        float urx = box.getUpperRightX();
        float ury = box.getUpperRightY();
        float w = urx - llx;
        float h = ury - lly;

        if (rot == 0) {
            float midX = llx + (w * frac);
            float pad = w * overlap;
            PDRectangle left = makeRect(llx, lly, Math.min(urx, midX + pad), ury);
            PDRectangle right = makeRect(Math.max(llx, midX - pad), lly, urx, ury);
            return new PDRectangle[] { left, right };
        }
        if (rot == 180) {
            float midX = llx + (w * (1f - frac));
            float pad = w * overlap;
            PDRectangle left = makeRect(Math.max(llx, midX - pad), lly, urx, ury);
            PDRectangle right = makeRect(llx, lly, Math.min(urx, midX + pad), ury);
            return new PDRectangle[] { left, right };
        }
        if (rot == 90) {
            float midY = lly + (h * frac);
            float pad = h * overlap;
            PDRectangle left = makeRect(llx, lly, urx, Math.min(ury, midY + pad));
            PDRectangle right = makeRect(llx, Math.max(lly, midY - pad), urx, ury);
            return new PDRectangle[] { left, right };
        }
        // rot == 270 (90° anti-horário: topo original vira esquerda visual, base vira direita visual)
        float midY = lly + (h * (1f - frac));
        float pad = h * overlap;
        PDRectangle left = makeRect(llx, Math.max(lly, midY - pad), urx, ury);
        PDRectangle right = makeRect(llx, lly, urx, Math.min(ury, midY + pad));
        return new PDRectangle[] { left, right };
    }

    /**
     * Retângulo em coordenadas do PDF a partir de uma região visual
     * normalizada (vx: 0=esquerda visual, 1=direita visual; vy: 0=topo
     * visual, 1=base visual) da folha já girada para leitura por
     * {@code rotDeg}. Permite recortar as metades já excluindo faixa de
     * scanner das bordas, em qualquer rotação.
     */
    public static PDRectangle computeVisualRect(
        PDRectangle box, int rotDeg,
        float vx0, float vy0, float vx1, float vy1
    ) {
        int rot = normalizeRotation(rotDeg);
        float llx = box.getLowerLeftX();
        float lly = box.getLowerLeftY();
        float w = box.getUpperRightX() - llx;
        float h = box.getUpperRightY() - lly;
        float ax0 = Math.max(0f, Math.min(1f, Math.min(vx0, vx1)));
        float ax1 = Math.max(0f, Math.min(1f, Math.max(vx0, vx1)));
        float ay0 = Math.max(0f, Math.min(1f, Math.min(vy0, vy1)));
        float ay1 = Math.max(0f, Math.min(1f, Math.max(vy0, vy1)));
        if (rot == 0) {
            return makeRect(llx + ax0 * w, lly + (1f - ay1) * h,
                llx + ax1 * w, lly + (1f - ay0) * h);
        }
        if (rot == 180) {
            return makeRect(llx + (1f - ax1) * w, lly + ay0 * h,
                llx + (1f - ax0) * w, lly + ay1 * h);
        }
        if (rot == 90) {
            // Esquerda visual = base do PDF; topo visual = esquerda do PDF.
            return makeRect(llx + ay0 * w, lly + ax0 * h,
                llx + ay1 * w, lly + ax1 * h);
        }
        // rot == 270: esquerda visual = topo do PDF; topo visual = direita.
        return makeRect(llx + (1f - ay1) * w, lly + (1f - ax1) * h,
            llx + (1f - ay0) * w, lly + (1f - ax0) * h);
    }

    /**
     * Metades [visualLeft, visualRight] na calha detectada, já excluindo as
     * faixas de scanner das bordas (trim* em frações da folha girada).
     */
    public static PDRectangle[] computeVisualLeftRightRectsWithTrim(
        PDRectangle box, int rotDeg, float splitFraction, float overlap,
        float trimLeft, float trimRight, float trimTop, float trimBottom
    ) {
        float frac = Math.max(0.40f, Math.min(0.60f, splitFraction));
        float ov = Math.max(0f, Math.min(0.03f, overlap));
        float left0 = Math.max(0f, Math.min(0.25f, trimLeft));
        float right1 = 1f - Math.max(0f, Math.min(0.25f, trimRight));
        float top0 = Math.max(0f, Math.min(0.20f, trimTop));
        float bottom1 = 1f - Math.max(0f, Math.min(0.20f, trimBottom));
        if (right1 - left0 < 0.50f) { left0 = 0f; right1 = 1f; }
        if (bottom1 - top0 < 0.60f) { top0 = 0f; bottom1 = 1f; }
        PDRectangle left = computeVisualRect(box, rotDeg,
            left0, top0, Math.min(right1, frac + ov), bottom1);
        PDRectangle right = computeVisualRect(box, rotDeg,
            Math.max(left0, frac - ov), top0, right1, bottom1);
        return new PDRectangle[] { left, right };
    }

    /**
     * Metades com margem de segurança ao redor do conteúdo: a folga do
     * corte (overlap) só anda dentro do vão branco entre as bordas de
     * tinta das duas metades, sem invadir o texto do outro lado nem
     * deixar fatia da página vizinha. Sem bordas medidas, cai no corte
     * pela calha com overlap reduzido.
     */
    public static PDRectangle[] computeVisualLeftRightRectsSafe(
        PDRectangle box, int rotDeg, float splitFraction, float overlap,
        float trimLeft, float trimRight, float trimTop, float trimBottom,
        float leftContentRight, float rightContentLeft
    ) {
        float frac = Math.max(0.40f, Math.min(0.60f, splitFraction));
        float ov = Math.max(0f, Math.min(0.03f, overlap));
        float left0 = Math.max(0f, Math.min(0.25f, trimLeft));
        float right1 = 1f - Math.max(0f, Math.min(0.25f, trimRight));
        float top0 = Math.max(0f, Math.min(0.20f, trimTop));
        float bottom1 = 1f - Math.max(0f, Math.min(0.20f, trimBottom));
        if (right1 - left0 < 0.50f) { left0 = 0f; right1 = 1f; }
        if (bottom1 - top0 < 0.60f) { top0 = 0f; bottom1 = 1f; }
        float margin = 0.006f; // folga mínima ao redor da caixa de texto
        float leftEnd = frac + ov;
        float rightStart = frac - ov;
        if (leftContentRight >= 0f && rightContentLeft >= 0f
            && rightContentLeft > leftContentRight) {
            // Garante o texto inteiro de cada lado + margem, mas o corte
            // nunca passa da borda de tinta da página vizinha.
            leftEnd = Math.max(frac, Math.min(rightContentLeft - margin * 0.5f,
                Math.max(leftEnd, leftContentRight + margin)));
            rightStart = Math.min(frac, Math.max(leftContentRight + margin * 0.5f,
                Math.min(rightStart, rightContentLeft - margin)));
            if (leftEnd <= left0 + 0.20f || rightStart >= right1 - 0.20f) {
                leftEnd = frac + ov;
                rightStart = frac - ov;
            }
        }
        PDRectangle left = computeVisualRect(box, rotDeg,
            left0, top0, Math.min(right1, leftEnd), bottom1);
        PDRectangle right = computeVisualRect(box, rotDeg,
            Math.max(left0, rightStart), top0, right1, bottom1);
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
    // 1. DETECÇÃO DA CALHA CENTRAL REAL (GUTTER) PARA PÁGINAS DUPLAS
    // =========================================================================

    /**
     * Localiza a posição horizontal ideal (fração 0.41..0.59 da esquerda visual para a direita)
     * para separar uma página dupla sem cortar colunas de texto.
     * Usa contagem de transições verticais claro/escuro + densidade de tinta: texto gera muitas
     * transições, enquanto tanto margens brancas quanto sombras suaves de lombada têm quase zero.
     */
    public static float detectVisualGutterFraction(PdfRenderer renderer, int pageIdx0Based) {
        if (renderer == null || pageIdx0Based < 0 || pageIdx0Based >= renderer.getPageCount()) {
            return 0.50f;
        }

        PdfRenderer.Page page = null;
        Bitmap bmp = null;
        try {
            page = renderer.openPage(pageIdx0Based);
            int ptW = Math.max(1, page.getWidth());
            int ptH = Math.max(1, page.getHeight());
            float scale = Math.min(1.5f, (float) GUTTER_SCAN_MAX_WIDTH / (float) ptW);
            int bmpW = Math.max(160, Math.round(ptW * scale));
            int bmpH = Math.max(100, Math.round(ptH * scale));

            bmp = Bitmap.createBitmap(bmpW, bmpH, Bitmap.Config.ARGB_8888);
            Canvas c = new Canvas(bmp);
            c.drawColor(Color.WHITE);
            page.render(bmp, null, null, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY);

            int startX = Math.max(2, Math.round(bmpW * 0.40f));
            int endX = Math.min(bmpW - 3, Math.round(bmpW * 0.60f));
            int startY = Math.max(1, Math.round(bmpH * 0.08f));
            int endY = Math.min(bmpH - 2, Math.round(bmpH * 0.92f));
            int bandW = endX - startX + 1;
            int bandH = endY - startY;
            if (bandW < 8 || bandH < 24) return 0.50f;

            int[] pixels = new int[bandW * bandH];
            bmp.getPixels(pixels, 0, bandW, startX, startY, bandW, bandH);

            float[] colEnergy = new float[bandW];
            int yStep = Math.max(1, bandH / 260);
            int samplesPerCol = Math.max(1, bandH / yStep);

            for (int cx = 0; cx < bandW; cx++) {
                int transitions = 0;
                int darkInk = 0;
                int prevLum = -1;

                for (int cy = 0; cy < bandH; cy += yStep) {
                    int px = pixels[cy * bandW + cx];
                    int lum = ((Color.red(px) * 299) + (Color.green(px) * 587) + (Color.blue(px) * 114)) / 1000;
                    if (lum < 175) darkInk++;
                    if (prevLum >= 0 && Math.abs(lum - prevLum) > 26) {
                        transitions++;
                    }
                    prevLum = lum;
                }
                colEnergy[cx] = (transitions * 2.8f) + (darkInk * 0.45f);
            }

            // Suavização horizontal para encontrar o centro da faixa limpa mais larga
            int radius = Math.max(2, Math.min(8, bmpW / 120));
            float bestScore = Float.MAX_VALUE;
            int bestCx = bandW / 2;

            for (int cx = radius; cx < bandW - radius; cx++) {
                float sum = 0f;
                for (int k = -radius; k <= radius; k++) {
                    sum += colEnergy[cx + k];
                }
                float avg = sum / (float) ((radius * 2) + 1);
                float frac = (float) (startX + cx) / (float) bmpW;
                // Preferência suave pelo centro exato (0.50) em caso de empate
                float centerPenalty = Math.abs(frac - 0.50f) * samplesPerCol * 0.14f;
                float totalScore = avg + centerPenalty;
                if (totalScore < bestScore) {
                    bestScore = totalScore;
                    bestCx = cx;
                }
            }

            float bestFrac = (float) (startX + bestCx) / (float) bmpW;
            return Math.max(0.42f, Math.min(0.58f, bestFrac));
        } catch (Exception ignored) {
            return 0.50f;
        } finally {
            if (bmp != null) bmp.recycle();
            if (page != null) try { page.close(); } catch (Exception ignored) {}
        }
    }

    /**
     * Confirma, pelo conteúdo, se a folha é mesmo duas páginas lado a lado.
     *
     * Ordem obrigatória: primeiro gira o bitmap por {@code addClockwiseDeg}
     * (folha dupla girada fica deitada, em orientação de leitura) e só então
     * procura a calha vertical entre as metades. A proporção da folha é só
     * pré-requisito de quem chama; aqui exigimos, ao mesmo tempo:
     * tinta substancial nas duas metades, calha central quase vazia, poucas
     * linhas atravessando o centro e blocos de conteúdo coerentes dos dois
     * lados. Qualquer dúvida retorna {@code confirmed=false}: quem chama não
     * separa a página e a encaminha para revisão/IA.
     */
    public static SpreadContentResult analyzeSpreadContent(
        PdfRenderer renderer,
        int pageIdx0Based,
        int addClockwiseDeg
    ) {
        return analyzeSpreadContent(renderer, pageIdx0Based, addClockwiseDeg, false);
    }

    /**
     * @param bookContext true quando outras folhas do mesmo livro já foram
     *        confirmadas como duplas: nesse contexto, metade em branco
     *        (folha de rosto/prefácio) e folha de rosto esparsa podem ser
     *        confirmadas pela geometria + calha, sem exigir texto denso
     *        nas duas metades.
     */
    public static SpreadContentResult analyzeSpreadContent(
        PdfRenderer renderer,
        int pageIdx0Based,
        int addClockwiseDeg,
        boolean bookContext
    ) {
        if (renderer == null || pageIdx0Based < 0 || pageIdx0Based >= renderer.getPageCount()) {
            return new SpreadContentResult(false, true, 0.50f, 1f, 0f, 0f,
                "não foi possível renderizar a folha para confirmar a página dupla");
        }
        PdfRenderer.Page page = null;
        Bitmap baseBmp = null;
        Bitmap workBmp = null;
        try {
            page = renderer.openPage(pageIdx0Based);
            int ptW = Math.max(1, page.getWidth());
            int ptH = Math.max(1, page.getHeight());
            float scale = Math.min(2.6f, 1500f / (float) Math.max(ptW, ptH));
            int bmpW = Math.max(220, Math.round(ptW * scale));
            int bmpH = Math.max(220, Math.round(ptH * scale));
            baseBmp = Bitmap.createBitmap(bmpW, bmpH, Bitmap.Config.ARGB_8888);
            Canvas canvas = new Canvas(baseBmp);
            canvas.drawColor(Color.WHITE);
            page.render(baseBmp, null, null, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY);

            // 1) Girar primeiro. 2) Separar/confirmar depois.
            workBmp = createRotatedBitmapCopy(baseBmp, addClockwiseDeg);
            return evaluateSpreadInk(workBmp, bookContext);
        } catch (Throwable ignored) {
            return new SpreadContentResult(false, true, 0.50f, 1f, 0f, 0f,
                "falha ao analisar o conteúdo das duas metades");
        } finally {
            if (workBmp != null && workBmp != baseBmp) workBmp.recycle();
            if (baseBmp != null) baseBmp.recycle();
            if (page != null) try { page.close(); } catch (Exception ignored) {}
        }
    }

    private static SpreadContentResult evaluateSpreadInk(Bitmap bmp, boolean bookContext) {
        int w = bmp.getWidth();
        int h = bmp.getHeight();
        if (w < 220 || h < 180) {
            return new SpreadContentResult(false, true, 0.50f, 1f, 0f, 0f,
                "folha pequena demais para confirmação segura");
        }
        float ratio = (float) w / (float) h;
        if (ratio < 1.16f || ratio > 1.90f) {
            return new SpreadContentResult(false, false, 0.50f, 1f, 0f, 0f,
                "proporção incompatível com folha dupla");
        }

        int x0 = Math.round(w * 0.025f);
        int x1 = Math.round(w * 0.975f);
        int y0 = Math.round(h * 0.025f);
        int y1 = Math.round(h * 0.975f);
        int bw = Math.max(1, x1 - x0);
        int bh = Math.max(1, y1 - y0);
        int[] pixels = new int[bw * bh];
        bmp.getPixels(pixels, 0, bw, x0, y0, bw, bh);

        // Limiar adaptativo (Otsu sobre o histograma de luminância, limitado a
        // uma faixa segura): escaneamento amarelado/cinzento não vira "tinta"
        // inteira nem some. Se a página for foto escura de página inteira, a
        // densidade explode e a confirmação falha (dúvida), em vez de cortar.
        int[] lumHist = new int[256];
        int[] lums = new int[pixels.length];
        for (int i = 0; i < pixels.length; i++) {
            int px = pixels[i];
            int lum = ((Color.red(px) * 299) + (Color.green(px) * 587) + (Color.blue(px) * 114)) / 1000;
            lums[i] = lum;
            lumHist[Math.max(0, Math.min(255, lum))]++;
        }
        // Teto do limiar: faixa cinza de scanner (luminância ~150-190) não
        // pode virar "tinta" — ela inflava a metade da borda, destruía o
        // equilíbrio e deslocava a calha (caso real: faixa cinza larga na
        // direita). Texto de livro escaneado é bem mais escuro que isso.
        int inkThreshold = Math.min(otsuThreshold(lumHist, pixels.length), 155);
        boolean[] ink = new boolean[bw * bh];
        for (int i = 0; i < pixels.length; i++) {
            ink[i] = lums[i] < inkThreshold;
        }

        // Faixas sólidas de borda (margem preta/cinza escura do scanner):
        // colunas/linhas contíguas a partir da borda com densidade de tinta
        // altíssima não são página — ficam fora da análise e do recorte.
        // Texto de verdade nunca preenche >55% de uma coluna inteira.
        int trimL = 0;
        int trimR = 0;
        int trimT = 0;
        int trimB = 0;
        int maxTrimX = Math.round(bw * 0.20f);
        int maxTrimY = Math.round(bh * 0.12f);
        // Aparo sólido só em faixa UNIFORME: foto/capa escura tem coluna
        // densa mas variada (desvio alto) e não pode ser comida como se
        // fosse faixa de scanner (caso real: capa cortada dos dois lados).
        float[][] solidColStats = axisLuminanceStats(lums, bw, bh, true);
        float[][] solidRowStats = axisLuminanceStats(lums, bw, bh, false);
        while (trimL < maxTrimX && columnInkDensity(ink, bw, bh, trimL) >= 0.55f
            && solidColStats[1][trimL] <= 40f) trimL++;
        while (trimR < maxTrimX && columnInkDensity(ink, bw, bh, bw - 1 - trimR) >= 0.55f
            && solidColStats[1][bw - 1 - trimR] <= 40f) trimR++;
        while (trimT < maxTrimY && rowInkDensity(ink, bw, trimT) >= 0.55f
            && solidRowStats[1][trimT] <= 40f) trimT++;
        while (trimB < maxTrimY && rowInkDensity(ink, bw, bh - 1 - trimB) >= 0.55f
            && solidRowStats[1][bh - 1 - trimB] <= 40f) trimB++;

        // Faixa CINZA MÉDIA/gradiente de scanner (caso real: faixa cinza na
        // borda direita que continuava nas páginas geradas): luminância
        // acima do teto de tinta (155), então não é "tinta", não dispara o
        // aparo sólido acima e sobrava no recorte. Aqui a faixa é detectada
        // pela luminância: colunas/linhas contíguas a partir da borda com
        // média uniformemente abaixo do papel, pouca variação e quase
        // nenhum pixel de texto. Margem de papel tem média = papel (para);
        // coluna com texto tem pixel escuro/variação (para antes dela) —
        // o aparo não come margem nem texto.
        int paperLum = paperLuminance(lumHist, pixels.length);
        if (paperLum >= 150) {
            float[][] colStats = solidColStats;
            float[][] rowStats = solidRowStats;
            trimL = extendGrayBandTrim(colStats, trimL, 1, maxTrimX, paperLum);
            trimR = extendGrayBandTrim(colStats, trimR, -1, maxTrimX, paperLum);
            trimT = extendGrayBandTrim(rowStats, trimT, 1, maxTrimY, paperLum);
            trimB = extendGrayBandTrim(rowStats, trimB, -1, maxTrimY, paperLum);
        }
        if (bw - trimL - trimR < bw * 0.55f) { trimL = 0; trimR = 0; }
        if (bh - trimT - trimB < bh * 0.70f) { trimT = 0; trimB = 0; }
        // Margem de segurança do aparo: recua um pouco para fora do
        // conteúdo detectado. Preferimos uma franja fina da faixa a
        // comer margem/texto; o revisor aponta faixa restante e o
        // reparo reapara, mas texto cortado não volta.
        float trimLeftFrac = Math.max(0f, (float) (x0 + trimL) / (float) w - 0.004f);
        float trimRightFrac = Math.max(0f, (float) (w - (x0 + bw - trimR)) / (float) w - 0.004f);
        float trimTopFrac = Math.max(0f, (float) (y0 + trimT) / (float) h - 0.005f);
        float trimBottomFrac = Math.max(0f, (float) (h - (y0 + bh - trimB)) / (float) h - 0.005f);
        if (trimL + trimR + trimT + trimB > 0) {
            int nbw = bw - trimL - trimR;
            int nbh = bh - trimT - trimB;
            boolean[] trimmed = new boolean[nbw * nbh];
            for (int y = 0; y < nbh; y++) {
                System.arraycopy(ink, (y + trimT) * bw + trimL, trimmed, y * nbw, nbw);
            }
            ink = trimmed;
            bw = nbw;
            bh = nbh;
        }

        int totalInk = 0;
        for (boolean b : ink) if (b) totalInk++;
        float inkDensity = (float) totalInk / (float) Math.max(1, bw * bh);
        if (totalInk < 250 || inkDensity < 0.0009f) {
            return new SpreadContentResult(false, true, 0.50f, 0f, 0f, 0f,
                "conteúdo insuficiente nas duas metades para confirmar",
                0f, 0, 0, -1, trimLeftFrac, trimRightFrac, trimTopFrac, trimBottomFrac);
        }
        if (inkDensity > 0.34f) {
            return new SpreadContentResult(false, true, 0.50f, inkDensity, 0f, 0f,
                "folha escura/fotográfica demais para confirmar a calha com segurança",
                0f, 0, 0, -1, trimLeftFrac, trimRightFrac, trimTopFrac, trimBottomFrac);
        }

        int[] colInk = new int[bw];
        int[] rowInk = new int[bh];
        for (int y = 0; y < bh; y++) {
            int base = y * bw;
            for (int x = 0; x < bw; x++) {
                if (ink[base + x]) {
                    colInk[x]++;
                    rowInk[y]++;
                }
            }
        }

        // Sombra/linha da lombada e faixa residual de topo/base não são
        // texto atravessando o centro: coluna/linha quase toda escura é
        // artefato físico da digitalização. Sem excluir, a sombra
        // deslocava a calha para a borda dela e inflava a densidade
        // central, fazendo o miolo resistir mesmo com padrão forte
        // (caso real: 31 folhas paisagem restantes).
        boolean[] shadowCol = new boolean[bw];
        for (int x = 0; x < bw; x++) {
            shadowCol[x] = (float) colInk[x] / (float) Math.max(1, bh) >= 0.45f;
        }
        boolean[] shadowRow = new boolean[bh];
        for (int y = 0; y < bh; y++) {
            shadowRow[y] = (float) rowInk[y] / (float) Math.max(1, bw) >= 0.45f;
        }
        int[] colInkAdj = new int[bw];
        for (int x = 0; x < bw; x++) colInkAdj[x] = shadowCol[x] ? 0 : colInk[x];

        // Procura a calha mais vazia entre 38% e 62% da região útil (após
        // aparar faixa de scanner, a calha real pode sair do centro exato),
        // com preferência suave pelo centro.
        int bandHalf = Math.max(3, Math.round(bw * 0.0125f));
        int search0 = Math.round(bw * 0.38f);
        int search1 = Math.round(bw * 0.62f);
        int bestX = bw / 2;
        float bestScore = Float.MAX_VALUE;
        for (int cx = search0; cx <= search1; cx++) {
            int sum = 0;
            int n = 0;
            for (int x = Math.max(0, cx - bandHalf); x <= Math.min(bw - 1, cx + bandHalf); x++) {
                sum += colInkAdj[x];
                n++;
            }
            float density = (float) sum / (float) Math.max(1, n * bh);
            float centerPenalty = Math.abs((float) cx / (float) bw - 0.50f) * 0.035f;
            float score = density + centerPenalty;
            if (score < bestScore) {
                bestScore = score;
                bestX = cx;
            }
        }

        // Centro do vale limpo em volta do mínimo: o ponto isolado de
        // menor densidade vaga folha a folha com ruído de digitalização
        // (larguras de metade variando dezenas de pontos no mesmo livro);
        // o meio da faixa vazia é a calha física e é estável. Se o vale
        // encosta no teto de expansão de um lado só (metade em branco),
        // mantém o mínimo, sem deslocar para dentro da metade vazia.
        {
            float[] colDensity = new float[bw];
            for (int cx = 0; cx < bw; cx++) {
                int sum = 0;
                int n = 0;
                for (int x = Math.max(0, cx - bandHalf); x <= Math.min(bw - 1, cx + bandHalf); x++) {
                    sum += colInkAdj[x];
                    n++;
                }
                colDensity[cx] = (float) sum / (float) Math.max(1, n * bh);
            }
            float valleyThreshold = Math.max(colDensity[bestX] * 2f, 0.0035f);
            int maxExpand = Math.round(bw * 0.07f);
            int valleyL = bestX;
            int valleyR = bestX;
            while (valleyL > search0 && bestX - valleyL < maxExpand
                && colDensity[valleyL - 1] <= valleyThreshold) valleyL--;
            while (valleyR < search1 && valleyR - bestX < maxExpand
                && colDensity[valleyR + 1] <= valleyThreshold) valleyR++;
            boolean cappedL = bestX - valleyL >= maxExpand;
            boolean cappedR = valleyR - bestX >= maxExpand;
            if (!cappedL && !cappedR && valleyR > valleyL) {
                bestX = (valleyL + valleyR) / 2;
            }
        }

        int center0 = Math.max(0, bestX - bandHalf);
        int center1 = Math.min(bw - 1, bestX + bandHalf);
        int leftEnd = Math.max(0, center0 - Math.round(bw * 0.008f));
        int rightStart = Math.min(bw - 1, center1 + Math.round(bw * 0.008f));
        int leftInk = 0;
        int rightInk = 0;
        int centerInk = 0;
        int leftMinX = bw, leftMaxX = -1, leftMinY = bh, leftMaxY = -1;
        int rightMinX = bw, rightMaxX = -1, rightMinY = bh, rightMaxY = -1;
        int crossingRows = 0;
        int bodyRows = 0;

        for (int y = 0; y < bh; y++) {
            int base = y * bw;
            int rowCenter = 0;
            for (int x = 0; x < bw; x++) {
                if (!ink[base + x]) continue;
                if (x < leftEnd) {
                    leftInk++;
                    if (x < leftMinX) leftMinX = x;
                    if (x > leftMaxX) leftMaxX = x;
                    if (y < leftMinY) leftMinY = y;
                    if (y > leftMaxY) leftMaxY = y;
                } else if (x > rightStart) {
                    rightInk++;
                    if (x < rightMinX) rightMinX = x;
                    if (x > rightMaxX) rightMaxX = x;
                    if (y < rightMinY) rightMinY = y;
                    if (y > rightMaxY) rightMaxY = y;
                } else if (x >= center0 && x <= center1
                    && !shadowCol[x] && !shadowRow[y]) {
                    centerInk++;
                    rowCenter++;
                }
            }
            if (!shadowRow[y] && rowInk[y] > Math.max(4, bw * 0.012f)) {
                bodyRows++;
                if (rowCenter > Math.max(2, (center1 - center0 + 1) * 0.10f)) crossingRows++;
            }
        }

        float leftShare = (float) leftInk / (float) totalInk;
        float rightShare = (float) rightInk / (float) totalInk;
        float centerDensity = (float) centerInk /
            (float) Math.max(1, (center1 - center0 + 1) * bh);
        float sideDensity = (float) (leftInk + rightInk) /
            (float) Math.max(1, (leftEnd + (bw - rightStart)) * bh);
        float crossingRatio = bodyRows > 0 ? (float) crossingRows / (float) bodyRows : 1f;
        float gutter = (float) (x0 + trimL + bestX) / (float) w;
        float leftContentRightFrac = leftMaxX >= 0
            ? (float) (x0 + trimL + leftMaxX + 1) / (float) w : -1f;
        float rightContentLeftFrac = rightMinX < bw
            ? (float) (x0 + trimL + rightMinX) / (float) w : -1f;

        boolean bothHalvesHaveContent = leftShare >= 0.20f && rightShare >= 0.20f &&
            Math.min(leftShare, rightShare) >= Math.max(leftShare, rightShare) * 0.34f;
        // Folha de rosto esparsa: pouco texto dos dois lados, mas presente
        // nos dois. A prova vem de calha impecável + OCR esparso (avançada).
        boolean sparseBothHalves = leftShare >= 0.12f && rightShare >= 0.12f &&
            Math.min(leftShare, rightShare) >= Math.max(leftShare, rightShare) * 0.22f;
        // Metade em branco (folha de rosto/prefácio/capítulo): uma metade
        // praticamente vazia e a outra com a página inteira.
        int blankHalfSide = -1;
        if (leftShare <= 0.07f && rightShare >= 0.80f) blankHalfSide = 0;
        else if (rightShare <= 0.07f && leftShare >= 0.80f) blankHalfSide = 1;
        boolean gutterIsClear = centerDensity <= Math.max(0.007f, sideDensity * 0.24f) &&
            (crossingRatio <= 0.20f || crossingRows <= 2);
        boolean gutterIsPristine = centerDensity <= 0.0035f && crossingRows <= 2;

        float leftWidthFrac = leftMaxX >= leftMinX ? (float) (leftMaxX - leftMinX + 1) / (float) bw : 0f;
        float rightWidthFrac = rightMaxX >= rightMinX ? (float) (rightMaxX - rightMinX + 1) / (float) bw : 0f;
        float leftHeightFrac = leftMaxY >= leftMinY ? (float) (leftMaxY - leftMinY + 1) / (float) bh : 0f;
        float rightHeightFrac = rightMaxY >= rightMinY ? (float) (rightMaxY - rightMinY + 1) / (float) bh : 0f;
        int overlapTop = Math.max(leftMinY, rightMinY);
        int overlapBottom = Math.min(leftMaxY, rightMaxY);
        float overlapFrac = overlapBottom >= overlapTop
            ? (float) (overlapBottom - overlapTop + 1) / (float) bh : 0f;
        boolean blocksAreCoherent =
            leftWidthFrac >= 0.12f && leftWidthFrac <= 0.52f &&
            rightWidthFrac >= 0.12f && rightWidthFrac <= 0.52f &&
            leftHeightFrac >= 0.20f && rightHeightFrac >= 0.20f &&
            overlapFrac >= 0.15f;
        float contentWidthFrac = blankHalfSide == 0 ? rightWidthFrac : leftWidthFrac;
        float contentHeightFrac = blankHalfSide == 0 ? rightHeightFrac : leftHeightFrac;
        boolean blankHalfCoherent = blankHalfSide >= 0
            && contentWidthFrac >= 0.15f && contentWidthFrac <= 0.52f
            && contentHeightFrac >= 0.22f;
        // Sombra/linha da lombada na calha é evidência física de livro
        // aberto; sem ela, metade em branco só confirma com contexto do
        // livro (outras folhas duplas já confirmadas).
        boolean spineEvidence = centerDensity >= 0.0015f;

        // Pontuação da hipótese: calha limpa, equilíbrio entre metades,
        // blocos coerentes e poucas linhas atravessando o centro.
        float balanceScore = Math.max(leftShare, rightShare) > 0f
            ? Math.min(leftShare, rightShare) / Math.max(leftShare, rightShare) : 0f;
        float gutterScore = sideDensity > 0f
            ? Math.max(0f, 1f - (centerDensity / Math.max(0.0001f, sideDensity))) : 0f;
        float crossingScore = Math.max(0f, 1f - crossingRatio);
        float blockScore = (blocksAreCoherent ? 1f : 0.35f);
        float score = (gutterScore * 0.38f) + (balanceScore * 0.24f)
            + (crossingScore * 0.18f) + (blockScore * 0.20f);

        if (bothHalvesHaveContent && gutterIsClear && blocksAreCoherent) {
            return new SpreadContentResult(true, false, gutter, centerDensity,
                leftShare, rightShare, "duas metades com conteúdo e calha central confirmadas",
                Math.max(score, 0.72f), 0, 0, -1,
                trimLeftFrac, trimRightFrac, trimTopFrac, trimBottomFrac,
                crossingRatio, sideDensity,
                leftContentRightFrac, rightContentLeftFrac);
        }
        if (sparseBothHalves && gutterIsPristine && blocksAreCoherent) {
            return new SpreadContentResult(true, false, gutter, centerDensity,
                leftShare, rightShare,
                "folha esparsa com conteúdo nas duas metades e calha central limpa",
                Math.max(score, 0.68f), 0, 0, -1,
                trimLeftFrac, trimRightFrac, trimTopFrac, trimBottomFrac,
                crossingRatio, sideDensity,
                leftContentRightFrac, rightContentLeftFrac);
        }
        if (blankHalfCoherent && gutterIsClear && crossingRatio <= 0.12f
            && (bookContext || spineEvidence)) {
            return new SpreadContentResult(true, false, gutter, centerDensity,
                leftShare, rightShare,
                blankHalfSide == 0
                    ? "página dupla com a metade esquerda em branco e calha central confirmada"
                    : "página dupla com a metade direita em branco e calha central confirmada",
                Math.max(score, 0.70f), 0, 0, blankHalfSide,
                trimLeftFrac, trimRightFrac, trimTopFrac, trimBottomFrac,
                crossingRatio, sideDensity,
                leftContentRightFrac, rightContentLeftFrac);
        }

        String reason;
        if (blankHalfSide >= 0 && !bookContext && !spineEvidence) {
            reason = "uma das metades está em branco e ainda não há outras folhas duplas confirmadas neste livro para confirmar pelo contexto";
        } else if (!bothHalvesHaveContent && !sparseBothHalves && blankHalfSide < 0) {
            reason = "uma das metades não tem conteúdo suficiente de página";
        } else if (!gutterIsClear) {
            reason = "o conteúdo atravessa o centro; pode ser página simples";
        } else {
            reason = "os blocos das duas metades não são coerentes com duas páginas";
        }
        // Candidata pela proporção, mas sem confirmação: dúvida explícita.
        return new SpreadContentResult(false, true, gutter, centerDensity,
            leftShare, rightShare, reason, score, 0, 0, blankHalfSide,
            trimLeftFrac, trimRightFrac, trimTopFrac, trimBottomFrac,
            crossingRatio, sideDensity,
            leftContentRightFrac, rightContentLeftFrac);
    }

    private static float columnInkDensity(boolean[] ink, int bw, int bh, int x) {
        if (x < 0 || x >= bw || bh <= 0) return 0f;
        int n = 0;
        for (int y = 0; y < bh; y++) if (ink[y * bw + x]) n++;
        return (float) n / (float) bh;
    }

    private static float rowInkDensity(boolean[] ink, int bw, int y) {
        if (bw <= 0 || y < 0) return 0f;
        int n = 0;
        int base = y * bw;
        if (base + bw > ink.length) return 0f;
        for (int x = 0; x < bw; x++) if (ink[base + x]) n++;
        return (float) n / (float) bw;
    }

    /**
     * Luminância do papel: percentil 90 (região clara dominante da folha,
     * sem cair na borda branca extrema do scanner). A faixa cinza real
     * (~8-10% da largura, cinza médio) escapava do aparo porque a média
     * da coluna é diluída pelo branco de topo/base fora da área da página
     * e ficava a menos de 22 abaixo do papel; os limiares de
     * {@code extendGrayBandTrim} foram sensibilizados de acordo, mantendo
     * as travas de uniformidade/sem-texto que protegem margem e texto.
     */
    private static int paperLuminance(int[] hist, int total) {
        if (total <= 0) return 255;
        long target = Math.round(total * 0.90d);
        long acc = 0;
        for (int i = 0; i < 256; i++) {
            acc += hist[i];
            if (acc >= target) return i;
        }
        return 255;
    }

    /**
     * Estatísticas por coluna (columns=true) ou por linha: [0]=média de
     * luminância, [1]=desvio-padrão, [2]=fração de pixels escuros de texto
     * (luminância < 140). Uma passada sobre os pixels já lidos.
     */
    private static float[][] axisLuminanceStats(int[] lums, int bw, int bh, boolean columns) {
        int n = columns ? bw : bh;
        int per = Math.max(1, columns ? bh : bw);
        double[] sum = new double[n];
        double[] sumSq = new double[n];
        int[] dark = new int[n];
        for (int y = 0; y < bh; y++) {
            int base = y * bw;
            for (int x = 0; x < bw; x++) {
                int lum = lums[base + x];
                int idx = columns ? x : y;
                sum[idx] += lum;
                sumSq[idx] += (double) lum * (double) lum;
                if (lum < 140) dark[idx]++;
            }
        }
        float[][] stats = new float[3][n];
        for (int i = 0; i < n; i++) {
            double mean = sum[i] / per;
            double var = Math.max(0d, (sumSq[i] / per) - (mean * mean));
            stats[0][i] = (float) mean;
            stats[1][i] = (float) Math.sqrt(var);
            stats[2][i] = (float) dark[i] / (float) per;
        }
        return stats;
    }

    /**
     * Estende o aparo de uma borda sobre a faixa cinza média/gradiente.
     * Só anda enquanto a coluna/linha for faixa: média bem abaixo do
     * papel, uniforme e sem texto. Depois de uma faixa já estabelecida,
     * aceita a cauda do gradiente (média ainda abaixo do papel, uniforme
     * e sem texto) até encostar na margem de papel. Sem faixa no início,
     * não apara nada além do que o aparo sólido já fez.
     */
    private static int extendGrayBandTrim(
        float[][] stats, int currentTrim, int dir, int maxTrim, int paperLum
    ) {
        int len = stats[0].length;
        int trim = currentTrim;
        int bandStart = trim;
        while (trim < maxTrim) {
            int idx = dir > 0 ? trim : (len - 1 - trim);
            if (idx < 0 || idx >= len) break;
            float mean = stats[0][idx];
            float std = stats[1][idx];
            float darkFrac = stats[2][idx];
            // darkFrac apertado: coluna com início de texto (sumário
            // encostado na borda) tem pixel escuro e para o aparo antes
            // de comer a primeira letra ("resentação" no caso real).
            boolean strongBand = mean <= paperLum - 14f && std <= 42f && darkFrac <= 0.015f;
            boolean gradientTail = trim - bandStart >= Math.max(3, len / 250)
                && mean <= paperLum - 7f && std <= 32f && darkFrac <= 0.010f;
            if (!strongBand && !gradientTail) break;
            trim++;
        }
        // Faixa fina demais (ruído de borda) não justifica aparo novo.
        if (trim - bandStart < Math.max(2, len / 400)) return currentTrim;
        return trim;
    }

    private static int otsuThreshold(int[] hist, int total) {
        if (total <= 0) return 185;
        long sumAll = 0;
        for (int i = 0; i < 256; i++) sumAll += (long) i * hist[i];
        long sumBg = 0;
        int weightBg = 0;
        double bestVar = -1;
        int best = 185;
        for (int t = 0; t < 256; t++) {
            weightBg += hist[t];
            if (weightBg == 0) continue;
            int weightFg = total - weightBg;
            if (weightFg == 0) break;
            sumBg += (long) t * hist[t];
            double meanBg = (double) sumBg / weightBg;
            double meanFg = (double) (sumAll - sumBg) / weightFg;
            double between = (double) weightBg * weightFg * (meanBg - meanFg) * (meanBg - meanFg);
            if (between > bestVar) {
                bestVar = between;
                best = t;
            }
        }
        // Faixa segura: fora dela o Otsu está separando foto/sombra, não texto.
        return Math.max(120, Math.min(215, best + 1));
    }

    /**
     * Análise avançada de folha dupla: tinta em alta resolução + confirmação
     * por OCR local nas duas metades (depois de girar). Só confirma quando a
     * calha está limpa E as duas metades têm texto legível de página; se uma
     * metade não tem texto (foto, página em branco, página simples), mantém a
     * dúvida e quem chama NÃO corta. Mais lento que a análise só de tinta —
     * é o caminho da correção local, onde precisão vale mais que velocidade.
     */
    public static SpreadContentResult analyzeSpreadContentAdvanced(
        PdfRenderer renderer,
        int pageIdx0Based,
        int addClockwiseDeg,
        TextRecognizer recognizer,
        Object ocrLock
    ) {
        return analyzeSpreadContentAdvanced(renderer, pageIdx0Based,
            addClockwiseDeg, recognizer, ocrLock, false);
    }

    public static SpreadContentResult analyzeSpreadContentAdvanced(
        PdfRenderer renderer,
        int pageIdx0Based,
        int addClockwiseDeg,
        TextRecognizer recognizer,
        Object ocrLock,
        boolean bookContext
    ) {
        SpreadContentResult ink = analyzeSpreadContent(renderer, pageIdx0Based,
            addClockwiseDeg, bookContext);
        if (recognizer == null || renderer == null
            || pageIdx0Based < 0 || pageIdx0Based >= renderer.getPageCount()) {
            return ink;
        }
        // Sem tinta em nenhuma metade nem vale OCR: dúvida/sem corte.
        // Metade em branco/esparsa continua: o OCR da outra metade decide.
        if (ink.leftInkShare < 0.10f && ink.rightInkShare < 0.10f) {
            return ink;
        }
        PdfRenderer.Page page = null;
        Bitmap baseBmp = null;
        Bitmap workBmp = null;
        try {
            page = renderer.openPage(pageIdx0Based);
            int ptW = Math.max(1, page.getWidth());
            int ptH = Math.max(1, page.getHeight());
            float scale = Math.min(2.6f, 1500f / (float) Math.max(ptW, ptH));
            int bmpW = Math.max(220, Math.round(ptW * scale));
            int bmpH = Math.max(220, Math.round(ptH * scale));
            baseBmp = Bitmap.createBitmap(bmpW, bmpH, Bitmap.Config.ARGB_8888);
            Canvas canvas = new Canvas(baseBmp);
            canvas.drawColor(Color.WHITE);
            page.render(baseBmp, null, null, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY);
            workBmp = createRotatedBitmapCopy(baseBmp, addClockwiseDeg);

            int w = workBmp.getWidth();
            int h = workBmp.getHeight();
            int gutterX = Math.round(w * ink.gutterFraction);
            // OCR das metades já fora da faixa de scanner aparada: faixa
            // cinza dentro da região degradava a leitura da metade da borda.
            int regionX0 = Math.min(gutterX - 40, Math.round(w * ink.trimLeftFraction));
            int regionX1 = Math.max(gutterX + 40, Math.round(w * (1f - ink.trimRightFraction)));
            int regionY0 = Math.round(h * ink.trimTopFraction);
            int regionH = Math.max(40, Math.round(h * (1f - ink.trimBottomFraction)) - regionY0);
            regionX0 = Math.max(0, regionX0);
            regionX1 = Math.min(w, regionX1);
            int leftLetters = countOcrLettersInRegion(recognizer, ocrLock, workBmp,
                regionX0, regionY0, Math.max(40, gutterX - regionX0), regionH);
            int rightLetters = countOcrLettersInRegion(recognizer, ocrLock, workBmp,
                Math.min(w - 40, gutterX), regionY0,
                Math.max(40, regionX1 - Math.min(w - 40, gutterX)), regionH);

            boolean bothText = leftLetters >= 24 && rightLetters >= 24
                && Math.min(leftLetters, rightLetters)
                    >= Math.max(leftLetters, rightLetters) * 0.22f;
            // Folha de rosto esparsa: pouco texto, mas dos dois lados.
            boolean sparseText = Math.min(leftLetters, rightLetters) >= 6
                && Math.max(leftLetters, rightLetters) >= 18;
            // Metade em branco: quase nada de um lado, página do outro.
            boolean blankText = Math.min(leftLetters, rightLetters) <= 2
                && Math.max(leftLetters, rightLetters) >= 24;
            float ocrScore = bothText ? 1f
                : (sparseText ? 0.72f : (blankText ? 0.80f
                    : (leftLetters >= 8 && rightLetters >= 8 ? 0.45f : 0.1f)));
            float score = Math.max(0f, Math.min(1f,
                ink.confidenceScore * 0.62f + ocrScore * 0.38f));
            boolean gutterOk = ink.centerInkDensity <= 0.02f;

            // Com contexto do livro, metade em branco/esparsa confirmada
            // pela tinta não é vetada pelo OCR só porque a folha de rosto
            // tem poucas letras (título/autor < 24): basta algum texto do
            // lado do conteúdo e quase nada do lado em branco. Sem
            // contexto, o veto continua valendo integralmente.
            boolean blankTextContext = bookContext && ink.blankHalfSide >= 0
                && Math.min(leftLetters, rightLetters) <= 2
                && Math.max(leftLetters, rightLetters) >= 4;
            boolean sparseTextContext = bookContext
                && Math.min(leftLetters, rightLetters) >= 4
                && Math.max(leftLetters, rightLetters) >= 12;
            if (ink.confirmed && (bothText || sparseText || blankText
                || blankTextContext || sparseTextContext)) {
                return new SpreadContentResult(true, false, ink.gutterFraction,
                    ink.centerInkDensity, ink.leftInkShare, ink.rightInkShare,
                    ink.blankHalfSide >= 0
                        ? ink.reason + " (OCR local)"
                        : "duas metades com texto e calha central confirmadas (OCR local)",
                    Math.max(score, 0.80f), leftLetters, rightLetters,
                    ink.blankHalfSide, ink.trimLeftFraction, ink.trimRightFraction,
                    ink.trimTopFraction, ink.trimBottomFraction,
                    ink.crossingRatio, ink.sideInkDensity,
                    ink.leftContentRightFraction, ink.rightContentLeftFraction);
            }
            // Tinta duvidosa, mas OCR prova duas páginas e a calha não está
            // atravessada: confirma. Esparsa/branco sem tinta confirmada só
            // com contexto do livro. Qualquer outro caso: dúvida.
            if (!ink.confirmed && gutterOk && score >= 0.58f
                && (bothText || (bookContext && (sparseText || blankText)))) {
                int blankSide = blankText
                    ? (leftLetters <= rightLetters ? 0 : 1) : ink.blankHalfSide;
                return new SpreadContentResult(true, false, ink.gutterFraction,
                    ink.centerInkDensity, ink.leftInkShare, ink.rightInkShare,
                    blankText
                        ? "página dupla com uma metade em branco confirmada pelo contexto do livro e OCR local"
                        : "duas metades com texto confirmadas por OCR local e calha limpa",
                    score, leftLetters, rightLetters, blankSide,
                    ink.trimLeftFraction, ink.trimRightFraction,
                    ink.trimTopFraction, ink.trimBottomFraction,
                    ink.crossingRatio, ink.sideInkDensity,
                    ink.leftContentRightFraction, ink.rightContentLeftFraction);
            }
            String reason = ink.confirmed
                ? "uma das metades não tem texto de página confirmado por OCR local ("
                    + leftLetters + " letras à esquerda, " + rightLetters + " à direita)"
                : ink.reason;
            return new SpreadContentResult(false, true, ink.gutterFraction,
                ink.centerInkDensity, ink.leftInkShare, ink.rightInkShare,
                reason, score, leftLetters, rightLetters, ink.blankHalfSide,
                ink.trimLeftFraction, ink.trimRightFraction,
                ink.trimTopFraction, ink.trimBottomFraction,
                ink.crossingRatio, ink.sideInkDensity,
                ink.leftContentRightFraction, ink.rightContentLeftFraction);
        } catch (Throwable ignored) {
            return ink;
        } finally {
            if (workBmp != null && workBmp != baseBmp) workBmp.recycle();
            if (baseBmp != null) baseBmp.recycle();
            if (page != null) try { page.close(); } catch (Exception ignored) {}
        }
    }

    private static int countOcrLettersInRegion(
        TextRecognizer recognizer,
        Object ocrLock,
        Bitmap src,
        int x,
        int y,
        int width,
        int height
    ) {
        Bitmap crop = null;
        try {
            int safeX = Math.max(0, Math.min(src.getWidth() - 1, x));
            int safeY = Math.max(0, Math.min(src.getHeight() - 1, y));
            int safeW = Math.max(1, Math.min(src.getWidth() - safeX, width));
            int safeH = Math.max(1, Math.min(src.getHeight() - safeY, height));
            crop = Bitmap.createBitmap(src, safeX, safeY, safeW, safeH);
            Text res;
            synchronized (ocrLock) {
                res = Tasks.await(
                    recognizer.process(InputImage.fromBitmap(crop, 0)),
                    ORIENT_OCR_TIMEOUT_SEC, TimeUnit.SECONDS);
            }
            if (res == null) return 0;
            int letters = 0;
            for (Text.TextBlock blk : res.getTextBlocks()) {
                for (Text.Line line : blk.getLines()) {
                    String txt = line.getText();
                    if (txt != null) letters += countValidLetters(txt);
                }
            }
            return letters;
        } catch (Exception ignored) {
            return 0;
        } finally {
            if (crop != null) crop.recycle();
        }
    }

    // =========================================================================
    // 2. DETECÇÃO DE ORIENTAÇÃO EM PDF DIGITAL (PROCESSAMENTO CARACTERE A CARACTERE)
    // =========================================================================

    private static class GlyphVectorOrientationStripper extends PDFTextStripper {
        final int[] pairVotes = new int[4];  // 0->0°, 1->+90°CW, 2->+180°, 3->+270°CW
        final int[] dirVotes = new int[4];
        int totalPairs = 0;
        int totalGlyphs = 0;
        final int pageRotation;
        TextPosition prevLtr = null;

        GlyphVectorOrientationStripper(int pageRotation) throws IOException {
            super();
            this.pageRotation = normalizeRotation(pageRotation);
            setSortByPosition(false);
        }

        @Override
        protected void processTextPosition(TextPosition tp) {
            if (tp != null) {
                String u = tp.getUnicode();
                if (u != null && !u.isEmpty() && isLtrLetterOrDigit(u.charAt(0))) {
                    int rawDir = snapToRightAngle(tp.getDir());
                    int visualCW = normalizeRotation(rawDir + pageRotation);
                    int neededFromDir = normalizeRotation(360 - visualCW);
                    dirVotes[neededFromDir / 90]++;
                    totalGlyphs++;

                    if (prevLtr != null) {
                        float dx = tp.getX() - prevLtr.getX();
                        float dy = tp.getY() - prevLtr.getY();
                        float dist = (float) Math.hypot(dx, dy);
                        float maxStep = Math.max(24f, Math.max(tp.getFontSizeInPt(), 10f) * 4.0f);
                        if (dist >= 1.0f && dist <= maxStep) {
                            if (Math.abs(dx) >= Math.abs(dy) * 1.45f) {
                                // dx > 0: L->R normal (add 0°); dx < 0: R->L invertido (add 180°)
                                pairVotes[dx > 0f ? 0 : 2]++;
                                totalPairs++;
                            } else if (Math.abs(dy) >= Math.abs(dx) * 1.45f) {
                                // dy > 0: texto desce na tela -> precisa girar +270° CW
                                // dy < 0: texto sobe na tela  -> precisa girar +90° CW
                                pairVotes[dy > 0f ? 3 : 1]++;
                                totalPairs++;
                            }
                        }
                    }
                    prevLtr = tp;
                } else {
                    prevLtr = null;
                }
            }
            super.processTextPosition(tp);
        }
    }

    private static boolean isLtrLetterOrDigit(char ch) {
        if (!Character.isLetterOrDigit(ch)) return false;
        byte dir = Character.getDirectionality(ch);
        return dir == Character.DIRECTIONALITY_LEFT_TO_RIGHT || dir == Character.DIRECTIONALITY_EUROPEAN_NUMBER;
    }

    public static OrientationResult detectDigitalPageOrientation(PDDocument doc, int pageNum1Based) {
        try {
            PDPage page = doc.getPage(pageNum1Based - 1);
            int pageRot = normalizeRotation(page.getRotation());
            GlyphVectorOrientationStripper stripper = new GlyphVectorOrientationStripper(pageRot);
            stripper.setStartPage(pageNum1Based);
            stripper.setEndPage(pageNum1Based);
            stripper.getText(doc);

            // Prioriza vetores reais (dx, dy) em coordenadas de tela (sempre refletem a exibição real)
            if (stripper.totalPairs >= 16) {
                int bestIdx = 0;
                int bestVotes = stripper.pairVotes[0];
                for (int i = 1; i < 4; i++) {
                    if (stripper.pairVotes[i] > bestVotes) {
                        bestVotes = stripper.pairVotes[i];
                        bestIdx = i;
                    }
                }
                float ratio = (float) bestVotes / (float) stripper.totalPairs;
                if (bestIdx != 0 && ratio >= 0.68f) {
                    return new OrientationResult(bestIdx * 90, stripper.totalPairs, true);
                }
                if (bestIdx == 0 && ratio >= 0.72f) {
                    return new OrientationResult(0, stripper.totalPairs, true);
                }
            }

            // Fallback por direção dos glifos (para casos onde os caracteres têm saltos maiores)
            if (stripper.totalGlyphs >= 24) {
                int bestIdx = 0;
                int bestVotes = stripper.dirVotes[0];
                for (int i = 1; i < 4; i++) {
                    if (stripper.dirVotes[i] > bestVotes) {
                        bestVotes = stripper.dirVotes[i];
                        bestIdx = i;
                    }
                }
                float ratio = (float) bestVotes / (float) stripper.totalGlyphs;
                if (bestIdx != 0 && ratio >= 0.75f) {
                    return new OrientationResult(bestIdx * 90, stripper.totalGlyphs, true);
                }
                if (bestIdx == 0 && ratio >= 0.78f) {
                    return new OrientationResult(0, stripper.totalGlyphs, true);
                }
            }

            return new OrientationResult(0, Math.max(stripper.totalPairs, stripper.totalGlyphs), false);
        } catch (Exception ignored) {
            return new OrientationResult(0, 0, false);
        }
    }

    // =========================================================================
    // 3. DETECÇÃO VISUAL DE ORIENTAÇÃO (ROTAÇÃO FÍSICA DO BITMAP + CORNERPOINTS)
    // =========================================================================

    public static OrientationResult detectScannedPageOrientation(
        PdfRenderer renderer,
        int pageIdx0Based,
        TextRecognizer recognizer,
        Object ocrLock,
        int preferredAddCW
    ) {
        return detectScannedPageOrientation(renderer, pageIdx0Based,
            recognizer, ocrLock, preferredAddCW, false);
    }

    /**
     * @param sparseSidewaysOk true só para folha candidata a dupla girada
     *        (primeiras folhas / proporção de dupla girada): folha de rosto
     *        esparsa tem poucas letras e nunca alcançava os limiares normais
     *        (14-34 letras), então a orientação lateral não era confirmada e
     *        a folha sumia da etapa 1 sem virar nem dúvida. Com poucos
     *        letras mas vantagem clara do giro lateral sobre a leitura em
     *        pé, confirma a ORIENTAÇÃO — quem decide o corte continua sendo
     *        a confirmação das duas metades + calha; sem ela, é dúvida
     *        para o manual, nunca corte.
     */
    public static OrientationResult detectScannedPageOrientation(
        PdfRenderer renderer,
        int pageIdx0Based,
        TextRecognizer recognizer,
        Object ocrLock,
        int preferredAddCW,
        boolean sparseSidewaysOk
    ) {
        if (renderer == null || pageIdx0Based < 0 || pageIdx0Based >= renderer.getPageCount()) {
            return new OrientationResult(0, 0, false);
        }

        PdfRenderer.Page page = null;
        Bitmap baseBmp = null;
        try {
            page = renderer.openPage(pageIdx0Based);
            int ptW = Math.max(1, page.getWidth());
            int ptH = Math.max(1, page.getHeight());
            int maxPt = Math.max(ptW, ptH);
            float scale = (float) ORIENT_SCAN_MAX_SIDE / (float) maxPt;
            int bmpW = Math.max(160, Math.round(ptW * scale));
            int bmpH = Math.max(160, Math.round(ptH * scale));

            baseBmp = Bitmap.createBitmap(bmpW, bmpH, Bitmap.Config.ARGB_8888);
            Canvas c = new Canvas(baseBmp);
            c.drawColor(Color.WHITE);
            page.render(baseBmp, null, null, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY);

            if (!hasQuickVisualInk(baseBmp)) {
                return new OrientationResult(0, 0, false);
            }

            int pref = normalizeRotation(preferredAddCW);
            EvalScore[] tested = new EvalScore[4];

            // 1. Testa o ângulo preferido (0° por padrão ou ângulo já detectado em páginas anteriores)
            EvalScore first = evaluateRotatedBitmap(baseBmp, recognizer, ocrLock, pref);
            tested[pref / 90] = first;

            if (first.uprightLetters >= 32 &&
                first.totalLetters > 0 &&
                first.verticalLetters * 4 <= first.uprightLetters &&
                ((float) first.uprightLetters / (float) first.totalLetters) >= 0.78f) {
                return new OrientationResult(pref, first.uprightLetters, true);
            }

            // 2. Se testou 0° e os cornerPoints já denunciaram texto vertical/invertido, valida direto
            if (pref == 0 && first.hintAddCW != 0) {
                int hint = first.hintAddCW;
                EvalScore hintEval = evaluateRotatedBitmap(baseBmp, recognizer, ocrLock, hint);
                tested[hint / 90] = hintEval;
                boolean hintSideways = hint == 90 || hint == 270;
                if (hintEval.uprightLetters >= 18 &&
                    hintEval.uprightScore >= Math.max(first.uprightScore * 1.25f, 14f)) {
                    return new OrientationResult(hint, hintEval.uprightLetters, true);
                }
                if (sparseSidewaysOk && hintSideways
                    && hintEval.uprightLetters >= 8
                    && hintEval.uprightScore >= Math.max(first.uprightScore * 1.6f, 9f)
                    && first.uprightLetters <= hintEval.uprightLetters) {
                    return new OrientationResult(hint, hintEval.uprightLetters, true);
                }
            }

            // 3. Sonda os ângulos restantes fisicamente (270°, 90°, 0°, 180°)
            int[] order = new int[] { 0, 270, 90, 180 };
            for (int deg : order) {
                int slot = deg / 90;
                if (tested[slot] == null) {
                    tested[slot] = evaluateRotatedBitmap(baseBmp, recognizer, ocrLock, deg);
                    if (deg != 0 && tested[0] != null &&
                        tested[slot].uprightLetters >= 34 &&
                        tested[slot].verticalLetters * 4 <= tested[slot].uprightLetters &&
                        tested[slot].uprightScore >= Math.max(tested[0].uprightScore * 1.35f, 22f)) {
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
                // Folha de rosto girada esparsa: poucas letras no total,
                // mas o giro lateral lê e a leitura em pé não.
                if (sparseSidewaysOk && best != null
                    && (best.cwRot == 90 || best.cwRot == 270)
                    && best.uprightLetters >= 8) {
                    float base0 = zeroScore != null ? zeroScore.uprightScore : 0f;
                    int zeroLetters = zeroScore != null ? zeroScore.uprightLetters : 0;
                    if (best.uprightScore >= Math.max(base0 * 1.6f, 9f)
                        && zeroLetters <= best.uprightLetters) {
                        return new OrientationResult(best.cwRot, best.uprightLetters, true);
                    }
                }
                return new OrientationResult(0, best != null ? best.uprightLetters : 0, false);
            }

            if (best.cwRot != 0) {
                float base0 = zeroScore != null ? zeroScore.uprightScore : 0f;
                if (best.uprightScore >= Math.max(base0 * 1.25f, 12f)) {
                    return new OrientationResult(best.cwRot, best.uprightLetters, true);
                }
                // Giro lateral/invertido leu MELHOR que em pé, mas sem
                // vantagem suficiente para confirmar: orientação
                // DESCONHECIDA, nunca "em pé confiante". Era este
                // fallback que marcava folha dupla girada escaneada
                // (Resenha) como página simples em pé: o separador a
                // tratava como candidata fraca descartável, a dúvida
                // sumia (uncertain=0) e o OCR rodava sobre a folha
                // dupla inteira, gerando versão só-OCR sem separar.
                // Desconhecida entra na hipótese girada/dúvida com
                // folha e motivo, e nunca autoriza corte sozinha.
                return new OrientationResult(0, best.uprightLetters, false);
            }
            return new OrientationResult(0, zeroScore != null ? zeroScore.uprightLetters : best.uprightLetters, true);
        } catch (Exception ignored) {
            return new OrientationResult(0, 0, false);
        } finally {
            if (baseBmp != null) baseBmp.recycle();
            if (page != null) try { page.close(); } catch (Exception ignored) {}
        }
    }

    private static Bitmap createRotatedBitmapCopy(Bitmap src, int cwRotDeg) {
        int rot = normalizeRotation(cwRotDeg);
        if (rot == 0) return src;
        Matrix m = new Matrix();
        m.postRotate(rot);
        return Bitmap.createBitmap(src, 0, 0, src.getWidth(), src.getHeight(), m, true);
    }

    private static EvalScore evaluateRotatedBitmap(
        Bitmap baseBmp,
        TextRecognizer recognizer,
        Object ocrLock,
        int cwRotDeg
    ) {
        EvalScore es = new EvalScore();
        es.cwRot = normalizeRotation(cwRotDeg);
        Bitmap workBmp = null;

        try {
            workBmp = createRotatedBitmapCopy(baseBmp, es.cwRot);
            InputImage image = InputImage.fromBitmap(workBmp, 0);
            Text res;
            synchronized (ocrLock) {
                res = Tasks.await(recognizer.process(image), ORIENT_OCR_TIMEOUT_SEC, TimeUnit.SECONDS);
            }
            if (res == null) return es;

            float[] dirWeight = new float[4]; // 0=L->R, 1=T->B(+90CW), 2=R->L(180), 3=B->T(+270CW)

            for (Text.TextBlock blk : res.getTextBlocks()) {
                for (Text.Line line : blk.getLines()) {
                    String txt = line.getText();
                    if (txt == null || txt.isEmpty()) continue;
                    int letters = countValidLetters(txt);
                    if (letters <= 0) continue;

                    float conf = line.getConfidence();
                    float wConf = conf > 0.05f ? Math.min(1f, conf) : 0.65f;
                    float weight = letters * (0.4f + wConf);

                    int lineDirCW = resolveLineDirectionCW(line, letters);
                    es.totalLetters += letters;
                    dirWeight[lineDirCW / 90] += weight;

                    if (lineDirCW == 0) {
                        es.uprightLetters += letters;
                        int realWords = countLongWords(txt);
                        es.uprightScore += (weight + (realWords * 1.2f));
                    } else if (lineDirCW == 90 || lineDirCW == 270) {
                        es.verticalLetters += letters;
                    }
                }
            }

            if (es.cwRot == 0) {
                int bestB = 0;
                float bestW = dirWeight[0];
                float totalW = dirWeight[0];
                for (int i = 1; i < 4; i++) {
                    totalW += dirWeight[i];
                    if (dirWeight[i] > bestW) {
                        bestW = dirWeight[i];
                        bestB = i;
                    }
                }
                if (bestB != 0 && totalW > 0f && (bestW / totalW) >= 0.55f) {
                    // lineDirCW = bestB*90 -> giro horário necessário para ficar em pé = 360 - lineDirCW
                    es.hintAddCW = normalizeRotation(360 - (bestB * 90));
                }
            }
        } catch (Exception ignored) {
        } finally {
            if (workBmp != null && workBmp != baseBmp) {
                workBmp.recycle();
            }
        }
        return es;
    }

    /**
     * Determina a direção real de leitura da linha no bitmap atual (0=L->R, 90=T->B, 180=R->L, 270=B->T)
     * usando primeiramente `cornerPoints` (invariante a bugs de getAngle) e validando pela proporção da caixa.
     */
    private static int resolveLineDirectionCW(Text.Line line, int letters) {
        Point[] pts = line.getCornerPoints();
        if (pts != null && pts.length >= 2 && pts[0] != null && pts[1] != null) {
            float dx = pts[1].x - pts[0].x;
            float dy = pts[1].y - pts[0].y;
            float absDx = Math.abs(dx);
            float absDy = Math.abs(dy);
            if (Math.hypot(dx, dy) >= 8f) {
                if (absDx >= absDy * 1.35f) {
                    return dx >= 0f ? 0 : 180;
                }
                if (absDy >= absDx * 1.35f) {
                    return dy >= 0f ? 90 : 270;
                }
            }
        }

        float ang = line.getAngle();
        if (!Float.isNaN(ang) && Math.abs(ang) > 30f) {
            return snapToRightAngle(ang);
        }

        Rect box = line.getBoundingBox();
        if (box != null && letters >= 4 && box.height() > box.width() * 1.35f) {
            return 90;
        }
        return 0;
    }

    private static boolean hasQuickVisualInk(Bitmap bmp) {
        if (bmp == null) return false;
        int w = bmp.getWidth();
        int h = bmp.getHeight();
        if (w < 40 || h < 40) return false;

        int step = Math.max(10, Math.min(20, Math.min(w, h) / 60));
        int sampled = 0;
        int dark = 0;
        for (int y = Math.round(h * 0.06f); y < Math.round(h * 0.94f); y += step) {
            for (int x = Math.round(w * 0.06f); x < Math.round(w * 0.94f); x += step) {
                int px = bmp.getPixel(x, y);
                int lum = ((Color.red(px) * 299) + (Color.green(px) * 587) + (Color.blue(px) * 114)) / 1000;
                sampled++;
                if (lum < 220) dark++;
            }
        }
        return sampled > 0 && ((float) dark / (float) sampled) >= 0.006f;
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
            if (Character.isLetter(s.charAt(i))) c++;
        }
        return c;
    }

    private static int countLongWords(String s) {
        int words = 0;
        int run = 0;
        for (int i = 0; i < s.length(); i++) {
            if (Character.isLetter(s.charAt(i))) {
                run++;
            } else {
                if (run >= 3) words++;
                run = 0;
            }
        }
        if (run >= 3) words++;
        return words;
    }

    // =========================================================================
    // 4. ORDENAÇÃO DE PÁGINAS EM 2 COLUNAS (COLUNA 1 INTEIRA -> COLUNA 2 INTEIRA)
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

    /**
     * Coordenada segura para ordenação: NaN/Infinity (caixa vinda de OCR ou
     * de texto digital degenerado) nunca pode entrar no comparador — NaN
     * quebra qualquer ordem e o TimSort responde com
     * IllegalArgumentException ("Comparison method violates its general
     * contract!"), que já subiu crua para a tela na correção local.
     */
    private static float safeCoord(float v, float fallback) {
        if (Float.isNaN(v)) return fallback;
        if (v == Float.POSITIVE_INFINITY) return 2f;
        if (v == Float.NEGATIVE_INFINITY) return -1f;
        return v;
    }

    /**
     * Ordem de leitura com ORDEM TOTAL consistente.
     *
     * O comparador antigo era por tolerância de linha
     * (|a.y-b.y| <= tol ? comparar x : comparar y). Tolerância não é
     * transitiva: com a≈b e b≈c na mesma "linha", mas a bem acima de c,
     * o x invertido cria ciclo a<b<c<a e, com muitas caixas, o TimSort
     * lança IllegalArgumentException. Aqui cada caixa recebe uma chave
     * própria (função só dela): linha quantizada a partir do centro
     * vertical, depois x, y, w, h e texto como desempates. Chave por
     * caixa = ordem total, sem ciclo possível, qualquer que seja o
     * conjunto de caixas. A quantização (~1,2% da altura da página,
     * menor que uma linha de corpo de livro) mantém caixas da mesma
     * linha juntas ordenadas por x; caixa exatamente na fronteira pode
     * cair na linha vizinha, o que só troca a ordem de leitura de uma
     * linha — nunca quebra a ordenação.
     */
    private static void sortSimpleReadingOrder(List<TextBox> list) {
        Collections.sort(list, new Comparator<TextBox>() {
            @Override
            public int compare(TextBox a, TextBox b) {
                int c = Long.compare(lineKey(a), lineKey(b));
                if (c != 0) return c;
                c = Float.compare(safeCoord(a.x, 0f), safeCoord(b.x, 0f));
                if (c != 0) return c;
                c = Float.compare(safeCoord(a.y, 1f), safeCoord(b.y, 1f));
                if (c != 0) return c;
                c = Float.compare(safeCoord(a.w, 0f), safeCoord(b.w, 0f));
                if (c != 0) return c;
                c = Float.compare(safeCoord(a.h, 0f), safeCoord(b.h, 0f));
                if (c != 0) return c;
                String ta = a.text == null ? "" : a.text;
                String tb = b.text == null ? "" : b.text;
                return ta.compareTo(tb);
            }

            private long lineKey(TextBox box) {
                float centerY = safeCoord(box.y, 1f)
                    + (safeCoord(box.h, 0f) * 0.5f);
                return Math.round(centerY / 0.012f);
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
                float tol = Math.max(0.006f,
                    Math.min(safeCoord(prev.h, 0f), safeCoord(b.h, 0f)) * 0.55f);
                boolean sameLine = Math.abs(safeCoord(b.y, 1f) - safeCoord(prev.y, 1f)) <= tol
                    && safeCoord(b.x, 0f) >= safeCoord(prev.x, 0f);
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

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

        public SpreadContentResult(
            boolean confirmed,
            boolean uncertain,
            float gutterFraction,
            float centerInkDensity,
            float leftInkShare,
            float rightInkShare,
            String reason
        ) {
            this.confirmed = confirmed;
            this.uncertain = uncertain;
            this.gutterFraction = Math.max(0.42f, Math.min(0.58f, gutterFraction));
            this.centerInkDensity = centerInkDensity;
            this.leftInkShare = leftInkShare;
            this.rightInkShare = rightInkShare;
            this.reason = reason == null ? "" : reason;
            this.confidenceScore = 0f;
            this.leftOcrLetters = 0;
            this.rightOcrLetters = 0;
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
            return evaluateSpreadInk(workBmp);
        } catch (Throwable ignored) {
            return new SpreadContentResult(false, true, 0.50f, 1f, 0f, 0f,
                "falha ao analisar o conteúdo das duas metades");
        } finally {
            if (workBmp != null && workBmp != baseBmp) workBmp.recycle();
            if (baseBmp != null) baseBmp.recycle();
            if (page != null) try { page.close(); } catch (Exception ignored) {}
        }
    }

    private static SpreadContentResult evaluateSpreadInk(Bitmap bmp) {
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
        int inkThreshold = otsuThreshold(lumHist, pixels.length);
        boolean[] ink = new boolean[bw * bh];
        int totalInk = 0;
        for (int i = 0; i < pixels.length; i++) {
            boolean isInk = lums[i] < inkThreshold;
            ink[i] = isInk;
            if (isInk) totalInk++;
        }
        float inkDensity = (float) totalInk / (float) Math.max(1, bw * bh);
        if (totalInk < 350 || inkDensity < 0.0012f) {
            return new SpreadContentResult(false, true, 0.50f, 0f, 0f, 0f,
                "conteúdo insuficiente nas duas metades para confirmar");
        }
        if (inkDensity > 0.34f) {
            return new SpreadContentResult(false, true, 0.50f, inkDensity, 0f, 0f,
                "folha escura/fotográfica demais para confirmar a calha com segurança");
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

        // Procura a calha mais vazia entre 42% e 58%, com preferência pelo centro.
        int bandHalf = Math.max(3, Math.round(bw * 0.0125f));
        int search0 = Math.round(bw * 0.42f);
        int search1 = Math.round(bw * 0.58f);
        int bestX = bw / 2;
        float bestScore = Float.MAX_VALUE;
        for (int cx = search0; cx <= search1; cx++) {
            int sum = 0;
            int n = 0;
            for (int x = Math.max(0, cx - bandHalf); x <= Math.min(bw - 1, cx + bandHalf); x++) {
                sum += colInk[x];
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
                } else if (x >= center0 && x <= center1) {
                    centerInk++;
                    rowCenter++;
                }
            }
            if (rowInk[y] > Math.max(4, bw * 0.012f)) {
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
        float gutter = (float) (x0 + bestX) / (float) w;

        boolean bothHalvesHaveContent = leftShare >= 0.20f && rightShare >= 0.20f &&
            Math.min(leftShare, rightShare) >= Math.max(leftShare, rightShare) * 0.34f;
        boolean gutterIsClear = centerDensity <= Math.max(0.007f, sideDensity * 0.24f) &&
            crossingRatio <= 0.20f;

        float leftWidthFrac = leftMaxX >= leftMinX ? (float) (leftMaxX - leftMinX + 1) / (float) bw : 0f;
        float rightWidthFrac = rightMaxX >= rightMinX ? (float) (rightMaxX - rightMinX + 1) / (float) bw : 0f;
        float leftHeightFrac = leftMaxY >= leftMinY ? (float) (leftMaxY - leftMinY + 1) / (float) bh : 0f;
        float rightHeightFrac = rightMaxY >= rightMinY ? (float) (rightMaxY - rightMinY + 1) / (float) bh : 0f;
        int overlapTop = Math.max(leftMinY, rightMinY);
        int overlapBottom = Math.min(leftMaxY, rightMaxY);
        float overlapFrac = overlapBottom >= overlapTop
            ? (float) (overlapBottom - overlapTop + 1) / (float) bh : 0f;
        boolean blocksAreCoherent =
            leftWidthFrac >= 0.20f && leftWidthFrac <= 0.50f &&
            rightWidthFrac >= 0.20f && rightWidthFrac <= 0.50f &&
            leftHeightFrac >= 0.30f && rightHeightFrac >= 0.30f &&
            overlapFrac >= 0.24f;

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
                Math.max(score, 0.72f), 0, 0);
        }

        String reason;
        if (!bothHalvesHaveContent) {
            reason = "uma das metades não tem conteúdo suficiente de página";
        } else if (!gutterIsClear) {
            reason = "o conteúdo atravessa o centro; pode ser página simples";
        } else {
            reason = "os blocos das duas metades não são coerentes com duas páginas";
        }
        // Candidata pela proporção, mas sem confirmação: dúvida explícita.
        return new SpreadContentResult(false, true, gutter, centerDensity,
            leftShare, rightShare, reason, score, 0, 0);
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
        SpreadContentResult ink = analyzeSpreadContent(renderer, pageIdx0Based, addClockwiseDeg);
        if (recognizer == null || renderer == null
            || pageIdx0Based < 0 || pageIdx0Based >= renderer.getPageCount()) {
            return ink;
        }
        // Sem tinta nas duas metades nem vale OCR: continua dúvida/sem corte.
        if (ink.leftInkShare < 0.10f || ink.rightInkShare < 0.10f) {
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
            int leftLetters = countOcrLettersInRegion(recognizer, ocrLock, workBmp,
                0, 0, Math.max(40, gutterX), h);
            int rightLetters = countOcrLettersInRegion(recognizer, ocrLock, workBmp,
                Math.min(w - 40, gutterX), 0, w - Math.min(w - 40, gutterX), h);

            boolean bothText = leftLetters >= 24 && rightLetters >= 24
                && Math.min(leftLetters, rightLetters)
                    >= Math.max(leftLetters, rightLetters) * 0.22f;
            float ocrScore = bothText ? 1f
                : (leftLetters >= 8 && rightLetters >= 8 ? 0.45f : 0.1f);
            float score = Math.max(0f, Math.min(1f,
                ink.confidenceScore * 0.62f + ocrScore * 0.38f));

            if (ink.confirmed && bothText) {
                return new SpreadContentResult(true, false, ink.gutterFraction,
                    ink.centerInkDensity, ink.leftInkShare, ink.rightInkShare,
                    "duas metades com texto e calha central confirmadas (OCR local)",
                    Math.max(score, 0.80f), leftLetters, rightLetters);
            }
            // Tinta duvidosa, mas OCR prova duas páginas de texto e a calha
            // não está atravessada: confirma. Qualquer outro caso: dúvida.
            boolean gutterOk = ink.centerInkDensity <= 0.02f;
            if (!ink.confirmed && bothText && gutterOk && score >= 0.62f) {
                return new SpreadContentResult(true, false, ink.gutterFraction,
                    ink.centerInkDensity, ink.leftInkShare, ink.rightInkShare,
                    "duas metades com texto confirmadas por OCR local e calha limpa",
                    score, leftLetters, rightLetters);
            }
            String reason = ink.confirmed && !bothText
                ? "uma das metades não tem texto de página confirmado por OCR local"
                : ink.reason;
            return new SpreadContentResult(false, true, ink.gutterFraction,
                ink.centerInkDensity, ink.leftInkShare, ink.rightInkShare,
                reason, score, leftLetters, rightLetters);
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
                if (hintEval.uprightLetters >= 18 &&
                    hintEval.uprightScore >= Math.max(first.uprightScore * 1.25f, 14f)) {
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
                return new OrientationResult(0, best != null ? best.uprightLetters : 0, false);
            }

            if (best.cwRot != 0) {
                float base0 = zeroScore != null ? zeroScore.uprightScore : 0f;
                if (best.uprightScore >= Math.max(base0 * 1.25f, 12f)) {
                    return new OrientationResult(best.cwRot, best.uprightLetters, true);
                }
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

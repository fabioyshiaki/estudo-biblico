/**
 * Camada transparente de texto selecionável, destaque de busca e links clicáveis
 * de passagens bíblicas (PT/EN/ES) sobre páginas de PDF (v6.2).
 * - Consome as caixas normalizadas (0..1) retornadas por `getPdfPageTextLayout`
 *   (PdfBox digital + ML Kit OCR local off-line, 0 tokens de IA).
 * - Usa `width: auto` + medição real das letras via `Range.getBoundingClientRect()`
 *   para calcular `scaleX` com precisão até a borda direita de cada linha.
 * - Mantém `ResizeObserver` por camada para realinhar automaticamente ao carregar imagem
 *   ou alterar zoom/rotação.
 * - Intercepta `copy` dentro da camada de PDF para remover soft-hyphens (\u00AD) e unir
 *   palavras hifenizadas no fim da linha sem afetar hífens reais (ex.: apresenta-se).
 * - Sobrepõe botões discretos clicáveis (`data-bible-ref`) exatamente sobre cada passagem
 *   bíblica reconhecida na página (inclusive em caixas adjacentes ou quebra de linha).
 */

import {
  isPdfGeometryAvailable,
  getPdfPageTextLayout
} from '../formats/library-pdf-ocr-service.js';
import { findBibleReferencesInText } from '../core/bible-refs.js';

const MAX_LAYOUT_CACHE = 45;
const PDF_BREF_STYLE_ID = 'lib-pdf-bref-layer-styles';

const pageLayoutCache = new Map();     // key -> layoutRes
const pageLayoutInFlight = new Map();  // key -> Promise<layoutRes>

const PT_ENCLITICS_RE = /^(?:se|me|te|nos|vos|lo|la|los|las|no|na|lhe|lhes|o|a|os|as)\b/i;

function setBounded(map, key, val, limit) {
  if (map.has(key)) map.delete(key);
  map.set(key, val);
  while (map.size > limit) {
    const oldest = map.keys().next().value;
    if (oldest === undefined) break;
    map.delete(oldest);
  }
}

export function ensurePdfBibleRefLayerStyles() {
  if (typeof document === 'undefined') return;
  if (document.getElementById(PDF_BREF_STYLE_ID)) return;

  const st = document.createElement('style');
  st.id = PDF_BREF_STYLE_ID;
  st.textContent = `
    .lib-pdf-bref-layer {
      position: absolute;
      inset: 0;
      z-index: 4;
      pointer-events: none;
      overflow: hidden;
    }
    .lib-pdf-bref-hit {
      position: absolute;
      pointer-events: auto;
      margin: 0;
      padding: 0;
      border: 0;
      border-bottom: 1.5px solid rgba(27, 107, 62, 0.72);
      border-radius: 3px;
      background: rgba(27, 107, 62, 0.13);
      cursor: pointer;
      touch-action: manipulation;
      -webkit-tap-highlight-color: rgba(27, 107, 62, 0.28);
      transition: background 0.12s ease;
    }
    .lib-pdf-bref-hit:active {
      background: rgba(27, 107, 62, 0.30);
    }
    .lib-pdf-page-frame[data-pdf-mode="night"] .lib-pdf-bref-hit {
      border-bottom-color: rgba(92, 212, 138, 0.78);
      background: rgba(92, 212, 138, 0.16);
    }
    .lib-pdf-page-frame[data-pdf-mode="night"] .lib-pdf-bref-hit:active {
      background: rgba(92, 212, 138, 0.34);
    }
  `;
  document.head.appendChild(st);
}

export function normalizePdfSearchQuery(raw) {
  return String(raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

export function cleanCopiedPdfText(rawText) {
  let txt = String(rawText || '');
  if (!txt) return '';

  // Remove soft-hyphens (\u00AD) usados em quebras de linha de PDFs/OCR antigos
  txt = txt.replace(/\u00AD[\s]*/g, '');

  // Une palavras quebradas por hífen no fim de uma caixa ("evange- lho" -> "evangelho"),
  // preservando hífens internos sem espaço ("apresenta-se") e pronomes enclíticos ("apresenta- se")
  txt = txt.replace(/([A-Za-zÀ-ÖØ-öø-ÿ])-\s+([a-zà-öø-ÿ]+)/g, (match, leftChar, rightWord) => {
    if (PT_ENCLITICS_RE.test(rightWord)) {
      return `${leftChar}-${rightWord}`;
    }
    return `${leftChar}${rightWord}`;
  });

  // Limpa espaços redundantes preservando eventuais quebras de parágrafo
  return txt
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function clearPdfTextLayerSessionCache(path = '') {
  const clean = String(path || '').trim();
  if (!clean) {
    pageLayoutCache.clear();
    pageLayoutInFlight.clear();
    return;
  }
  const prefix = `${clean}::`;
  for (const k of Array.from(pageLayoutCache.keys())) {
    if (k.startsWith(prefix)) pageLayoutCache.delete(k);
  }
  for (const k of Array.from(pageLayoutInFlight.keys())) {
    if (k.startsWith(prefix)) pageLayoutInFlight.delete(k);
  }
}

export async function fetchPdfPageLayoutCached(path, pageNumber, {
  useOcrFallback = true,
  forceRefresh = false
} = {}) {
  if (!path || !isPdfGeometryAvailable()) return null;
  const p = Math.max(1, Math.trunc(Number(pageNumber) || 1));
  const key = `${path}::${p}`;

  if (!forceRefresh && pageLayoutCache.has(key)) {
    return pageLayoutCache.get(key);
  }
  if (!forceRefresh && pageLayoutInFlight.has(key)) {
    return pageLayoutInFlight.get(key);
  }

  const prom = getPdfPageTextLayout(path, p, {
    useOcrFallback,
    forceRefresh
  }).then((res) => {
    if (res && res.ok) {
      setBounded(pageLayoutCache, key, res, MAX_LAYOUT_CACHE);
    }
    return res;
  }).catch(() => null).finally(() => {
    pageLayoutInFlight.delete(key);
  });

  pageLayoutInFlight.set(key, prom);
  return prom;
}

function measureIntrinsicTextWidth(span, textLen) {
  const textNode = span.firstChild;
  if (
    textNode &&
    textNode.nodeType === 3 &&
    textLen > 0 &&
    typeof document !== 'undefined' &&
    typeof document.createRange === 'function'
  ) {
    try {
      const range = document.createRange();
      const maxEnd = textNode.nodeValue ? textNode.nodeValue.length : textLen;
      range.setStart(textNode, 0);
      range.setEnd(textNode, Math.min(textLen, maxEnd));
      const rect = range.getBoundingClientRect();
      if (rect && rect.width > 0.5) {
        return rect.width;
      }
    } catch (err) {
      // usa fallback abaixo
    }
  }
  const boxRect = span.getBoundingClientRect();
  return (boxRect && boxRect.width) || span.scrollWidth || span.offsetWidth || 0;
}

function bindPdfLayerCopySanitizer(layerEl) {
  if (!layerEl || layerEl.getAttribute('data-copy-bound') === '1') return;
  layerEl.setAttribute('data-copy-bound', '1');

  layerEl.addEventListener('copy', (ev) => {
    if (!ev || !ev.clipboardData || typeof window === 'undefined' || !window.getSelection) return;
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed) return;
    const raw = String(sel.toString() || '');
    if (!raw.trim()) return;
    const cleaned = cleanCopiedPdfText(raw);
    if (!cleaned) return;
    ev.clipboardData.setData('text/plain', cleaned);
    ev.preventDefault();
  });
}

function bindPdfLayerResizeObserver(layerEl) {
  if (!layerEl || typeof ResizeObserver !== 'function') return;
  if (layerEl._ebPdfRo) {
    try { layerEl._ebPdfRo.disconnect(); } catch (err) { /* noop */ }
    layerEl._ebPdfRo = null;
  }
  let lastW = 0;
  let lastH = 0;
  const ro = new ResizeObserver(() => {
    if (!layerEl.isConnected) {
      ro.disconnect();
      layerEl._ebPdfRo = null;
      return;
    }
    const w = layerEl.clientWidth || 0;
    const h = layerEl.clientHeight || 0;
    if (w >= 40 && h >= 40 && (Math.abs(w - lastW) >= 2 || Math.abs(h - lastH) >= 2)) {
      lastW = w;
      lastH = h;
      syncPdfTextLayerMetrics(layerEl);
    }
  });
  ro.observe(layerEl);
  layerEl._ebPdfRo = ro;
}

/**
 * Escala o tamanho da fonte e o fator horizontal (scaleX) de cada caixa transparente
 * medindo a largura real dos caracteres (sem width fixo), mantendo seleção e alças
 * perfeitamente alinhadas do início ao fim de cada linha em qualquer nível de zoom.
 */
export function syncPdfTextLayerMetrics(layerEl) {
  if (!layerEl) return;
  const containerW = layerEl.clientWidth || 0;
  const containerH = layerEl.clientHeight || 0;
  if (containerW < 40 || containerH < 40) return;

  const spans = layerEl.querySelectorAll('.lib-pdf-text-box');
  for (let i = 0; i < spans.length; i++) {
    const sp = spans[i];
    const normH = Number(sp.getAttribute('data-bh')) || 0;
    const normW = Number(sp.getAttribute('data-bw')) || 0;
    const rawLen = Number(sp.getAttribute('data-tlen')) || 0;
    const targetH = Math.max(8, normH * containerH);
    const targetW = Math.max(3, normW * containerW);

    sp.style.width = 'auto';
    sp.style.fontSize = `${Math.max(7, targetH * 0.88).toFixed(2)}px`;
    sp.style.lineHeight = `${targetH.toFixed(2)}px`;
    sp.style.transform = 'none';

    const naturalW = measureIntrinsicTextWidth(sp, rawLen);
    if (naturalW > 0.8 && targetW > 1.5) {
      const ratio = Math.max(0.35, Math.min(3.2, targetW / naturalW));
      sp.style.transform = `scaleX(${ratio.toFixed(4)})`;
    }
  }
}

/**
 * Preenche a camada transparente de seleção de texto em `layerEl` com as caixas `boxes`.
 */
export function renderPdfTextLayer(layerEl, boxes = []) {
  if (!layerEl) return 0;
  layerEl.innerHTML = '';
  bindPdfLayerCopySanitizer(layerEl);

  if (!Array.isArray(boxes) || !boxes.length) return 0;

  const frag = document.createDocumentFragment();
  let rendered = 0;

  for (let i = 0; i < boxes.length; i++) {
    const b = boxes[i];
    if (!b || !b.t) continue;
    const text = String(b.t).trim();
    if (!text) continue;

    const x = Math.max(0, Math.min(1, Number(b.x) || 0));
    const y = Math.max(0, Math.min(1, Number(b.y) || 0));
    const w = Math.max(0.003, Math.min(1 - x, Number(b.w) || 0.02));
    const h = Math.max(0.005, Math.min(1 - y, Number(b.h) || 0.02));

    const span = document.createElement('span');
    span.className = 'lib-pdf-text-box';
    span.textContent = `${text} `;
    span.style.left = `${(x * 100).toFixed(3)}%`;
    span.style.top = `${(y * 100).toFixed(3)}%`;
    span.style.width = 'auto';
    span.style.height = `${(h * 100).toFixed(3)}%`;
    span.setAttribute('data-bw', w.toFixed(4));
    span.setAttribute('data-bh', h.toFixed(4));
    span.setAttribute('data-tlen', String(text.length));
    frag.appendChild(span);
    rendered++;
  }

  layerEl.appendChild(frag);
  bindPdfLayerResizeObserver(layerEl);
  window.requestAnimationFrame(() => syncPdfTextLayerMetrics(layerEl));
  return rendered;
}

/**
 * Desenha marcações translúcidas sobre todas as ocorrências da consulta `searchQuery`
 * na página, estimando a faixa horizontal exata da palavra dentro de cada linha.
 */
export function renderPdfSearchHighlights(hlLayerEl, boxes = [], searchQuery = '') {
  if (!hlLayerEl) return { count: 0, firstEl: null };
  hlLayerEl.innerHTML = '';

  const normQ = normalizePdfSearchQuery(searchQuery);
  if (normQ.length < 2 || !Array.isArray(boxes) || !boxes.length) {
    return { count: 0, firstEl: null };
  }

  const terms = normQ.split(' ').filter((t) => t.length >= 2);
  const probes = terms.length > 1 ? [normQ, ...terms] : [normQ];

  const frag = document.createDocumentFragment();
  let count = 0;
  let firstEl = null;

  for (let i = 0; i < boxes.length; i++) {
    const b = boxes[i];
    if (!b || !b.t) continue;
    const normLine = normalizePdfSearchQuery(b.t);
    if (!normLine) continue;

    const bx = Math.max(0, Math.min(1, Number(b.x) || 0));
    const by = Math.max(0, Math.min(1, Number(b.y) || 0));
    const bw = Math.max(0.004, Math.min(1 - bx, Number(b.w) || 0.02));
    const bh = Math.max(0.006, Math.min(1 - by, Number(b.h) || 0.02));
    const lineLen = Math.max(1, normLine.length);

    let matchedOnLine = false;
    for (let pIdx = 0; pIdx < probes.length; pIdx++) {
      const needle = probes[pIdx];
      let pos = 0;
      let localGuard = 0;
      while ((pos = normLine.indexOf(needle, pos)) >= 0 && localGuard++ < 12) {
        const relStart = pos / lineLen;
        const relWidth = Math.max(0.06, needle.length / lineLen);
        const mx = Math.max(0, Math.min(0.99, bx + (bw * relStart) - 0.003));
        const mw = Math.max(0.015, Math.min(1 - mx, (bw * relWidth) + 0.006));
        const my = Math.max(0, by - 0.002);
        const mh = Math.min(1 - my, bh + 0.004);

        const mark = document.createElement('div');
        mark.className = 'lib-pdf-hl-mark';
        mark.style.left = `${(mx * 100).toFixed(3)}%`;
        mark.style.top = `${(my * 100).toFixed(3)}%`;
        mark.style.width = `${(mw * 100).toFixed(3)}%`;
        mark.style.height = `${(mh * 100).toFixed(3)}%`;
        frag.appendChild(mark);

        if (!firstEl) firstEl = mark;
        count++;
        matchedOnLine = true;
        pos += needle.length;
      }
      if (pIdx === 0 && matchedOnLine && probes.length > 1) break;
    }
  }

  hlLayerEl.appendChild(frag);
  return { count, firstEl };
}

// ============================================================================
// CAMADA CLICÁVEL DE PASSAGENS BÍBLICAS SOBRE A PÁGINA DO PDF (PT / EN / ES)
// ============================================================================

function groupPdfBoxesIntoLines(boxes) {
  const lines = [];
  for (let i = 0; i < boxes.length; i++) {
    const raw = boxes[i];
    if (!raw || !raw.t) continue;
    const text = String(raw.t).replace(/\s+/g, ' ').trim();
    if (!text) continue;

    const x = Math.max(0, Math.min(1, Number(raw.x) || 0));
    const y = Math.max(0, Math.min(1, Number(raw.y) || 0));
    const w = Math.max(0.003, Math.min(1 - x, Number(raw.w) || 0.02));
    const h = Math.max(0.005, Math.min(1 - y, Number(raw.h) || 0.02));
    const box = { text, x, y, w, h, right: x + w, bottom: y + h, cy: y + (h * 0.5) };

    const prevLine = lines.length ? lines[lines.length - 1] : null;
    const prevSeg = prevLine ? prevLine.segments[prevLine.segments.length - 1] : null;

    let sameLine = false;
    if (prevSeg) {
      const yTol = Math.max(0.007, Math.min(box.h, prevSeg.box.h) * 0.62);
      const horizGap = box.x - prevSeg.box.right;
      sameLine = (
        Math.abs(box.cy - prevSeg.box.cy) <= yTol &&
        horizGap >= -0.015 &&
        horizGap <= 0.048
      );
    }

    if (sameLine && prevLine) {
      const sep = prevLine.text.endsWith('-') ? '' : ' ';
      const startChar = prevLine.text.length + sep.length;
      prevLine.text += sep + text;
      prevLine.segments.push({
        box,
        startChar,
        endChar: startChar + text.length,
        textLen: text.length
      });
      prevLine.minX = Math.min(prevLine.minX, box.x);
      prevLine.minY = Math.min(prevLine.minY, box.y);
      prevLine.maxRight = Math.max(prevLine.maxRight, box.right);
      prevLine.maxBottom = Math.max(prevLine.maxBottom, box.bottom);
    } else {
      lines.push({
        text,
        minX: box.x,
        minY: box.y,
        maxRight: box.right,
        maxBottom: box.bottom,
        segments: [{
          box,
          startChar: 0,
          endChar: text.length,
          textLen: text.length
        }]
      });
    }
  }
  return lines;
}

function computeRectForLineRange(line, rangeStart, rangeEnd) {
  let minX = 1;
  let minY = 1;
  let maxRight = 0;
  let maxBottom = 0;
  let found = false;

  for (let i = 0; i < line.segments.length; i++) {
    const seg = line.segments[i];
    const ovStart = Math.max(rangeStart, seg.startChar);
    const ovEnd = Math.min(rangeEnd, seg.endChar);
    if (ovEnd <= ovStart) continue;

    const len = Math.max(1, seg.textLen);
    const relStart = (ovStart - seg.startChar) / len;
    const relEnd = (ovEnd - seg.startChar) / len;
    const sx = seg.box.x + (seg.box.w * relStart);
    const sr = seg.box.x + (seg.box.w * relEnd);

    minX = Math.min(minX, sx);
    minY = Math.min(minY, seg.box.y);
    maxRight = Math.max(maxRight, sr);
    maxBottom = Math.max(maxBottom, seg.box.bottom);
    found = true;
  }

  if (!found) return null;

  const padX = 0.0025;
  const padY = 0.0015;
  const left = Math.max(0, minX - padX);
  const top = Math.max(0, minY - padY);
  const width = Math.min(1 - left, Math.max(0.022, (maxRight - minX) + (padX * 2)));
  const height = Math.min(1 - top, Math.max(0.011, (maxBottom - minY) + (padY * 2)));
  return { left, top, width, height };
}

function createPdfBrefButton(rect, hit) {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'lib-pdf-bref-hit';
  btn.style.left = `${(rect.left * 100).toFixed(3)}%`;
  btn.style.top = `${(rect.top * 100).toFixed(3)}%`;
  btn.style.width = `${(rect.width * 100).toFixed(3)}%`;
  btn.style.height = `${(rect.height * 100).toFixed(3)}%`;
  btn.setAttribute('data-bible-ref', `${hit.book}.${hit.chapter}.${hit.verse}`);
  btn.setAttribute('data-bref-label', hit.label);
  btn.setAttribute('data-bref-processed', '1');
  btn.setAttribute('title', `Abrir ${hit.label} na Bíblia`);
  btn.setAttribute('aria-label', `Abrir ${hit.label} na Bíblia`);
  return btn;
}

/**
 * Desenha botões discretos clicáveis sobre todas as passagens bíblicas encontradas
 * nas caixas de texto da página do PDF (em PT, EN e ES), inclusive referências
 * divididas entre caixas na mesma linha ou quebradas para a linha seguinte.
 */
export function renderPdfBibleRefLinks(brefLayerEl, boxes = []) {
  if (!brefLayerEl) return { count: 0, refs: [] };
  ensurePdfBibleRefLayerStyles();
  brefLayerEl.innerHTML = '';

  if (!Array.isArray(boxes) || !boxes.length) {
    return { count: 0, refs: [] };
  }

  const lines = groupPdfBoxesIntoLines(boxes);
  if (!lines.length) {
    return { count: 0, refs: [] };
  }

  const frag = document.createDocumentFragment();
  const refs = [];
  const usedLineRanges = lines.map(() => []);
  let count = 0;

  // 1. Referências contidas na mesma linha visual
  for (let li = 0; li < lines.length; li++) {
    const line = lines[li];
    const hits = findBibleReferencesInText(line.text, { includeChapterOnly: true });
    for (let hi = 0; hi < hits.length; hi++) {
      const hit = hits[hi];
      const rect = computeRectForLineRange(line, hit.start, hit.end);
      if (!rect) continue;
      frag.appendChild(createPdfBrefButton(rect, hit));
      usedLineRanges[li].push([hit.start, hit.end]);
      refs.push(hit);
      count++;
    }
  }

  // 2. Referências quebradas entre o fim de uma linha e o início da linha seguinte (ex.: "1 Coríntios\n13:4")
  for (let li = 0; li < lines.length - 1; li++) {
    const curLine = lines[li];
    const nextLine = lines[li + 1];

    const vGap = nextLine.minY - curLine.maxBottom;
    const sameCol = Math.abs(nextLine.minX - curLine.minX) <= 0.18;
    if (!sameCol || vGap < -0.008 || vGap > 0.036) continue;

    const tailLen = Math.min(curLine.text.length, 30);
    const tailOffset = curLine.text.length - tailLen;
    const tailStr = curLine.text.slice(tailOffset);
    const headStr = nextLine.text.slice(0, Math.min(nextLine.text.length, 26));
    const joined = `${tailStr} ${headStr}`;
    const boundaryPos = tailStr.length;

    const crossHits = findBibleReferencesInText(joined, { includeChapterOnly: true });
    for (let hi = 0; hi < crossHits.length; hi++) {
      const hit = crossHits[hi];
      if (!(hit.start < boundaryPos && hit.end > boundaryPos + 1)) continue;

      const curStart = tailOffset + hit.start;
      const curEnd = curLine.text.length;
      const nextStart = 0;
      const nextEnd = hit.end - (boundaryPos + 1);

      const overlapsCur = usedLineRanges[li].some(([s, e]) => curStart < e && curEnd > s);
      const overlapsNext = usedLineRanges[li + 1].some(([s, e]) => nextStart < e && nextEnd > s);
      if (overlapsCur || overlapsNext) continue;

      const rectCur = computeRectForLineRange(curLine, curStart, curEnd);
      const rectNext = computeRectForLineRange(nextLine, nextStart, nextEnd);
      if (rectCur) {
        frag.appendChild(createPdfBrefButton(rectCur, hit));
        usedLineRanges[li].push([curStart, curEnd]);
        count++;
      }
      if (rectNext) {
        frag.appendChild(createPdfBrefButton(rectNext, hit));
        usedLineRanges[li + 1].push([nextStart, nextEnd]);
        count++;
      }
      if (rectCur || rectNext) {
        refs.push(hit);
      }
    }
  }

  brefLayerEl.appendChild(frag);
  return { count, refs };
}

// FIM library-reader-pdf-layer.js

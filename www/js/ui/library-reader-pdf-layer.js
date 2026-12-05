/**
 * Camada transparente de texto selecionável e destaque de busca sobre páginas de PDF (v6.1.3).
 * - Consome as caixas normalizadas (0..1) retornadas por `getPdfPageTextLayout`
 *   (PdfBox digital + ML Kit OCR local off-line, 0 tokens de IA).
 * - Usa `width: auto` + medição real das letras via `Range.getBoundingClientRect()`
 *   para calcular `scaleX` com precisão até a borda direita de cada linha (evitando
 *   seleção cortada na metade do texto e deslocamento das alças).
 * - Mantém `ResizeObserver` por camada para realinhar automaticamente ao carregar imagem
 *   ou alterar zoom/rotação.
 * - Intercepta `copy` dentro da camada de PDF para remover soft-hyphens (\u00AD) e unir
 *   palavras hifenizadas no fim da linha sem afetar hífens reais (ex.: apresenta-se).
 */

import {
  isPdfGeometryAvailable,
  getPdfPageTextLayout
} from '../formats/library-pdf-ocr-service.js';

const MAX_LAYOUT_CACHE = 45;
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

// FIM library-reader-pdf-layer.js

/**
 * Camada transparente de texto selecionável e destaque de busca sobre páginas de PDF.
 * - Consome as caixas normalizadas (0..1) retornadas por `getPdfPageTextLayout`
 *   (PdfBox digital + ML Kit OCR local off-line, 0 tokens de IA).
 * - Mantém cache LRU leve em memória por sessão para troca rápida de páginas e modo contínuo.
 * - Ajusta `fontSize` e `scaleX` de cada linha proporcionalmente ao quadro da página
 *   para manter seleção com o dedo e marcação de busca alinhadas em qualquer nível de zoom.
 */

import {
  isPdfGeometryAvailable,
  getPdfPageTextLayout
} from '../formats/library-pdf-ocr-service.js';

const MAX_LAYOUT_CACHE = 45;
const pageLayoutCache = new Map();     // key -> layoutRes
const pageLayoutInFlight = new Map();  // key -> Promise<layoutRes>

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

/**
 * Escala o tamanho da fonte e a largura horizontal (scaleX) de cada caixa de texto
 * transparente para coincidir com a tinta real da imagem em qualquer nível de zoom.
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
    const targetH = Math.max(8, normH * containerH);
    const targetW = Math.max(4, normW * containerW);

    sp.style.fontSize = `${Math.max(7, targetH * 0.84).toFixed(2)}px`;
    sp.style.lineHeight = `${targetH.toFixed(2)}px`;
    sp.style.transform = 'none';

    const naturalW = sp.scrollWidth || sp.offsetWidth || 0;
    if (naturalW > 2 && targetW > 2) {
      const ratio = Math.max(0.45, Math.min(2.2, targetW / naturalW));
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
    span.style.width = `${(w * 100).toFixed(3)}%`;
    span.style.height = `${(h * 100).toFixed(3)}%`;
    span.setAttribute('data-bw', w.toFixed(4));
    span.setAttribute('data-bh', h.toFixed(4));
    frag.appendChild(span);
    rendered++;
  }

  layerEl.appendChild(frag);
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
      // Se encontrou a frase completa na linha, não duplica destacando cada termo solto
      if (pIdx === 0 && matchedOnLine && probes.length > 1) break;
    }
  }

  hlLayerEl.appendChild(frag);
  return { count, firstEl };
}

// FIM library-reader-pdf-layer.js

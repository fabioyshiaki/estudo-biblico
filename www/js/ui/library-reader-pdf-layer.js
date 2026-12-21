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
 * - Seleção por toque longo + arrastar própria (`attachPdfTextSelection`): a seleção
 *   nativa do WebView Android não dispara de forma confiável sobre spans absolutos
 *   transparentes com `transform: scaleX` dentro de um palco rolável com
 *   `touch-action: pan-x pan-y` (era o defeito "não seleciona mais texto" mesmo em
 *   PDF digital/corrigido com camada de texto). O controlador seleciona a palavra sob
 *   o dedo, estende arrastando e entrega uma `Selection` nativa de verdade, então
 *   destaque, alças, barra Copiar/Pesquisar/Enviar e o sanitizador de cópia seguem
 *   funcionando. Toque curto continua virando página/abrindo passagem; pinça com
 *   2 dedos e caneta (marcações) nunca entram neste caminho.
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
      /* Acima da camada de texto (z 4) só para o toque curto abrir a passagem;
         o toque longo sobre a passagem é tratado pelo controlador de seleção
         no quadro da página, que suprime o clique resultante. */
      z-index: 5;
      pointer-events: none;
      overflow: hidden;
    }
    /* Máscara invisível por padrão (Fabio, 21/12/2026): a passagem continua
       clicável, sem o risco verde por cima do texto atrapalhando a leitura.
       A marcação só aparece com a opção ligada nos Ajustes de leitura. */
    .lib-pdf-bref-hit {
      position: absolute;
      pointer-events: auto;
      margin: 0;
      padding: 0;
      border: 0;
      border-radius: 3px;
      background: transparent;
      cursor: pointer;
      touch-action: manipulation;
      -webkit-tap-highlight-color: transparent;
      transition: background 0.12s ease;
    }
    .lib-pdf-bref-hit:focus-visible {
      outline: 2px solid rgba(27, 107, 62, 0.85);
      outline-offset: 1px;
    }
    .lib-pdf-bref-layer--marks-visible .lib-pdf-bref-hit {
      border-bottom: 1.5px solid rgba(27, 107, 62, 0.72);
      background: rgba(27, 107, 62, 0.13);
      -webkit-tap-highlight-color: rgba(27, 107, 62, 0.28);
    }
    .lib-pdf-bref-layer--marks-visible .lib-pdf-bref-hit:active {
      background: rgba(27, 107, 62, 0.30);
    }
    .lib-pdf-page-frame[data-pdf-mode="night"] .lib-pdf-bref-layer--marks-visible .lib-pdf-bref-hit {
      border-bottom-color: rgba(92, 212, 138, 0.78);
      background: rgba(92, 212, 138, 0.16);
    }
    .lib-pdf-page-frame[data-pdf-mode="night"] .lib-pdf-bref-layer--marks-visible .lib-pdf-bref-hit:active {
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

// ============================================================================
// SELEÇÃO POR TOQUE LONGO + ARRASTAR SOBRE A CAMADA DE TEXTO DO PDF
// ============================================================================

// 260 ms: rápido o bastante para parecer imediato, mas acima de um toque
// curto comum (100-200 ms). Os 380 ms anteriores somados à tolerância de
// só 12 px faziam o dedo "tentar várias vezes": micro-movimento natural ao
// segurar cancelava o temporizador para sempre, sem nenhum retorno.
const PDF_SELECT_LONG_PRESS_MS = 260;
const PDF_SELECT_MOVE_TOLERANCE_PX = 26;
// Toque antes de a camada de caixas ficar pronta (debounce + busca nativa/
// OCR da página) não pode ser perdido: ele fica enfileirado, com o dedo
// ainda na tela, até as caixas chegarem ou este prazo vencer.
const PDF_SELECT_LAYER_WAIT_MS = 2500;
const PDF_SELECT_LAYER_RETRY_MS = 70;
const PDF_WORD_CHAR_RE = /[0-9A-Za-zÀ-ÖØ-öø-ÿĀ-ſƀ-ɏͰ-Ͽἀ-῿'’ʼ-]/;

/** Limites [início, fim) da palavra em `offset` (ou da mais próxima). */
export function pdfWordBoundsAt(text, offset) {
  const s = String(text || '');
  if (!s) return null;
  let i = Math.max(0, Math.min(s.length, Math.trunc(Number(offset) || 0)));
  if (i >= s.length || !PDF_WORD_CHAR_RE.test(s[i])) {
    // Caiu em espaço/pontuação: procura a palavra vizinha mais próxima.
    let left = i - 1;
    while (left >= 0 && !PDF_WORD_CHAR_RE.test(s[left])) left--;
    let right = i;
    while (right < s.length && !PDF_WORD_CHAR_RE.test(s[right])) right++;
    if (left < 0 && right >= s.length) return null;
    i = (left >= 0 && (right >= s.length || (i - left) <= (right - i))) ? left : right;
  }
  let start = i;
  while (start > 0 && PDF_WORD_CHAR_RE.test(s[start - 1])) start--;
  let end = i + 1;
  while (end < s.length && PDF_WORD_CHAR_RE.test(s[end])) end++;
  // Hífen/apóstrofo só fica dentro da palavra se houver letra dos dois lados.
  while (start < end && (s[start] === '-' || s[start] === "'" || s[start] === '’')) start++;
  while (end > start && (s[end - 1] === '-' || s[end - 1] === "'" || s[end - 1] === '’')) end--;
  return end > start ? { start, end } : null;
}

function collectPdfCaretCandidates(layerEl, clientX, clientY) {
  // Só as caixas da própria página e das vizinhas cujo quadro está perto do
  // dedo. Antes varria TODAS as caixas do palco medindo cada uma com
  // getBoundingClientRect: no modo contínuo são milhares de spans (raio de
  // 18 páginas), o que atrasava o reconhecimento e cada movimento do arrasto.
  const out = [];
  const stageEl = layerEl.closest('.lib-reader-stage');
  const layers = stageEl
    ? stageEl.querySelectorAll('.lib-pdf-text-layer')
    : [layerEl];
  for (let li = 0; li < layers.length; li++) {
    const layer = layers[li];
    if (layer !== layerEl) {
      const lr = layer.getBoundingClientRect();
      if (clientY < lr.top - 90 || clientY > lr.bottom + 90 ||
          clientX < lr.left - 90 || clientX > lr.right + 90) continue;
    }
    const spans = layer.querySelectorAll('.lib-pdf-text-box');
    for (let i = 0; i < spans.length; i++) {
      const sp = spans[i];
      if (!sp.firstChild || sp.firstChild.nodeType !== 3) continue;
      const r = sp.getBoundingClientRect();
      if (r.width < 2 || r.height < 2) continue;
      out.push({ span: sp, rect: r });
    }
  }
  return out;
}

function pdfCaretAtPoint(layerEl, clientX, clientY, candidates = null) {
  // 1. Caret nativo, quando o WebView acerta o span sob o dedo.
  try {
    if (typeof document !== 'undefined' && typeof document.caretRangeFromPoint === 'function') {
      const range = document.caretRangeFromPoint(clientX, clientY);
      const node = range && range.startContainer;
      if (node && node.nodeType === 3 && node.parentElement &&
          node.parentElement.closest('.lib-pdf-text-layer')) {
        return { node, offset: range.startOffset };
      }
    }
  } catch (err) { /* usa a geometria abaixo */ }

  // 2. Geometria das caixas: linha mais próxima na vertical e posição
  // proporcional na horizontal. Cobre toque sobre botão de passagem
  // (camada acima), entre linhas e onde o caret nativo falha no span
  // transparente/transformado. Vale também para a página vizinha no
  // modo contínuo. `candidates` traz retângulos já medidos (cache da
  // seleção em andamento) para o arrasto não remediar a página inteira.
  const pool = candidates || collectPdfCaretCandidates(layerEl, clientX, clientY);
  let best = null;
  let bestScore = Infinity;
  for (let i = 0; i < pool.length; i++) {
    const r = pool[i].rect;
    const cy = r.top + (r.height / 2);
    const dy = Math.abs(clientY - cy);
    if (dy > Math.max(36, r.height * 2)) continue;
    const dx = clientX < r.left ? (r.left - clientX)
      : (clientX > r.right ? (clientX - r.right) : 0);
    const score = (dy * 3) + dx;
    if (score < bestScore) {
      bestScore = score;
      best = pool[i];
    }
  }
  if (!best) return null;
  const node = best.span.firstChild;
  const len = node.nodeValue ? node.nodeValue.length : 0;
  if (!len) return null;
  const rel = Math.max(0, Math.min(1, (clientX - best.rect.left) / best.rect.width));
  return { node, offset: Math.round(rel * len) };
}

function comparePdfCaret(aNode, aOffset, bNode, bOffset) {
  if (aNode === bNode) return aOffset === bOffset ? 0 : (aOffset < bOffset ? -1 : 1);
  try {
    const range = document.createRange();
    range.setStart(aNode, aOffset);
    range.setEnd(aNode, aOffset);
    // comparePoint: -1 = ponto antes do início, 0 = igual, 1 = depois.
    const cmp = range.comparePoint(bNode, bOffset);
    return cmp > 0 ? -1 : (cmp < 0 ? 1 : 0);
  } catch (err) {
    return 0;
  }
}

/**
 * Toque longo sobre o texto seleciona a palavra; arrastar estende a seleção
 * (inclusive para a página vizinha no modo contínuo); soltar mantém a seleção
 * para a barra Copiar/Pesquisar/Enviar. Não interfere em: toque curto/arrasto
 * rápido (virar página e rolagem), pinça de 2 dedos (zoom), caneta stylus
 * (marcações da Exegese) nem toque curto em passagem bíblica (abre a Bíblia;
 * só o clique depois de um toque longo de seleção é suprimido).
 */
export function attachPdfTextSelection(layerEl) {
  if (!layerEl || layerEl.getAttribute('data-select-bound') === '1') return;
  const frameEl = layerEl.closest('.lib-pdf-page-frame') || layerEl.parentElement || layerEl;
  layerEl.setAttribute('data-select-bound', '1');

  let timer = null;
  let startX = 0;
  let startY = 0;
  let lastX = 0;
  let lastY = 0;
  let touchDown = false;
  let pressDeadline = 0;
  let selecting = false;
  let anchor = null; // { node, start, end } palavra inicial
  let caretCandidates = null; // retângulos medidos 1x por seleção
  let moveRaf = 0;
  let suppressClickUntil = 0;

  function clearTimer() {
    if (timer) {
      window.clearTimeout(timer);
      timer = null;
    }
  }

  function markSelectionGesture() {
    // Avisa o controlador de gestos do palco para não virar a página ao
    // soltar o dedo depois de selecionar (mesmo se a seleção recolher).
    const stageEl = frameEl.closest('.lib-reader-stage');
    if (stageEl) stageEl.setAttribute('data-pdf-selection-at', String(Date.now()));
  }

  function applySelectionTo(clientX, clientY, knownCaret = null) {
    if (!anchor || typeof window === 'undefined' || !window.getSelection) return false;
    const caret = knownCaret || pdfCaretAtPoint(layerEl, clientX, clientY, caretCandidates);
    if (!caret) return false;
    const word = pdfWordBoundsAt(caret.node.nodeValue || '', caret.offset);
    if (!word) return false;
    const sel = window.getSelection();
    if (!sel || typeof sel.setBaseAndExtent !== 'function') return false;
    const forward = comparePdfCaret(
      anchor.node, anchor.start, caret.node, word.end) <= 0;
    try {
      if (forward) {
        sel.setBaseAndExtent(anchor.node, anchor.start, caret.node, word.end);
      } else {
        sel.setBaseAndExtent(anchor.node, anchor.end, caret.node, word.start);
      }
    } catch (err) {
      return false;
    }
    markSelectionGesture();
    return true;
  }

  function beginSelection(clientX, clientY) {
    caretCandidates = collectPdfCaretCandidates(layerEl, clientX, clientY);
    const caret = pdfCaretAtPoint(layerEl, clientX, clientY, caretCandidates);
    if (!caret) { caretCandidates = null; return false; }
    const word = pdfWordBoundsAt(caret.node.nodeValue || '', caret.offset);
    if (!word) { caretCandidates = null; return false; }
    anchor = { node: caret.node, start: word.start, end: word.end };
    selecting = true;
    const ok = applySelectionTo(clientX, clientY, caret);
    if (ok) {
      try {
        if (navigator && typeof navigator.vibrate === 'function') navigator.vibrate(12);
      } catch (err) { /* sem vibração, sem problema */ }
    } else {
      selecting = false;
      anchor = null;
      caretCandidates = null;
    }
    return ok;
  }

  function tryBeginSelection() {
    timer = null;
    if (!touchDown || selecting) return;
    if (beginSelection(lastX, lastY)) return;
    // Camada de caixas ainda não chegou (página recém-aberta/virada): o
    // toque fica enfileirado com o dedo na tela e tenta de novo até as
    // caixas aparecerem, em vez de exigir soltar e tocar outra vez.
    if (Date.now() < pressDeadline) {
      timer = window.setTimeout(tryBeginSelection, PDF_SELECT_LAYER_RETRY_MS);
    }
  }

  frameEl.addEventListener('touchstart', (ev) => {
    clearTimer();
    selecting = false;
    anchor = null;
    caretCandidates = null;
    touchDown = false;
    if (!ev.touches || ev.touches.length !== 1) return; // pinça é do zoom
    const t = ev.touches[0];
    if (t.touchType === 'stylus') return; // caneta é das marcações
    const target = ev.target && ev.target.nodeType === 1 ? ev.target : null;
    if (target && target.closest('button:not(.lib-pdf-bref-hit), input, textarea, select, a, .lib-reader-drawer')) {
      return;
    }
    // Sem exigir caixas já prontas: em página recém-aberta a camada chega
    // de forma assíncrona e o toque antigo era simplesmente descartado.
    touchDown = true;
    startX = lastX = t.clientX;
    startY = lastY = t.clientY;
    pressDeadline = Date.now() + PDF_SELECT_LONG_PRESS_MS + PDF_SELECT_LAYER_WAIT_MS;
    timer = window.setTimeout(tryBeginSelection, PDF_SELECT_LONG_PRESS_MS);
  }, { passive: true });

  frameEl.addEventListener('touchmove', (ev) => {
    if (!ev.touches || ev.touches.length !== 1) {
      clearTimer();
      if (!selecting) touchDown = false;
      return;
    }
    const t = ev.touches[0];
    lastX = t.clientX;
    lastY = t.clientY;
    if (selecting) {
      // Arrastando a seleção: nem rola o palco nem vira a página. Um
      // quadro por vez (rAF) com retângulos em cache: sem remediar a
      // página a cada evento de movimento.
      if (ev.cancelable) ev.preventDefault();
      if (!moveRaf) {
        moveRaf = window.requestAnimationFrame(() => {
          moveRaf = 0;
          if (selecting) applySelectionTo(lastX, lastY);
        });
      }
      return;
    }
    if (timer && Math.hypot(t.clientX - startX, t.clientY - startY) > PDF_SELECT_MOVE_TOLERANCE_PX) {
      clearTimer(); // virou rolagem/arrasto de página, não toque longo
      touchDown = false;
    }
  }, { passive: false });

  function finishTouch() {
    clearTimer();
    touchDown = false;
    if (moveRaf) {
      window.cancelAnimationFrame(moveRaf);
      moveRaf = 0;
      if (selecting) applySelectionTo(lastX, lastY); // fecha no ponto final
    }
    if (selecting) {
      suppressClickUntil = Date.now() + 700;
      markSelectionGesture();
    }
    selecting = false;
    anchor = null;
    caretCandidates = null;
  }
  frameEl.addEventListener('touchend', finishTouch, { passive: true });
  frameEl.addEventListener('touchcancel', finishTouch, { passive: true });

  // O menu nativo de toque longo (callout) não deve competir com a seleção
  // própria + barra do app sobre a página.
  frameEl.addEventListener('contextmenu', (ev) => {
    const target = ev.target && ev.target.nodeType === 1 ? ev.target : null;
    if (target && target.closest('.lib-pdf-text-layer, .lib-pdf-bref-layer, .lib-pdf-page-img')) {
      ev.preventDefault();
    }
  });

  // Toque longo sobre uma passagem bíblica seleciona o texto; o clique que o
  // WebView dispara ao soltar não pode abrir a Bíblia por cima da seleção.
  frameEl.addEventListener('click', (ev) => {
    if (Date.now() > suppressClickUntil) return;
    const target = ev.target && ev.target.nodeType === 1 ? ev.target : null;
    if (target && target.closest('.lib-pdf-bref-hit')) {
      ev.preventDefault();
      ev.stopPropagation();
    }
  }, true);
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
  // O ResizeObserver e o requestAnimationFrame da montagem chamavam esta
  // medição duas vezes seguidas no mesmo tamanho, no meio da rolagem.
  const signature = `${containerW}x${containerH}:${spans.length}`;
  if (layerEl._ebPdfMetricsSignature === signature) return;
  layerEl._ebPdfMetricsSignature = signature;

  // Em três passadas (escrever, medir, escrever): antes cada caixa era
  // escrita e medida em seguida, forçando o WebView a recalcular o layout
  // da página centenas de vezes por camada — o engasgo ao rolar.
  const jobs = [];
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
    jobs.push({ sp, rawLen, targetW, naturalW: 0 });
  }
  for (const job of jobs) {
    job.naturalW = measureIntrinsicTextWidth(job.sp, job.rawLen);
  }
  for (const job of jobs) {
    if (job.naturalW > 0.8 && job.targetW > 1.5) {
      const ratio = Math.max(0.35, Math.min(3.2, job.targetW / job.naturalW));
      job.sp.style.transform = `scaleX(${ratio.toFixed(4)})`;
    }
  }
}

/**
 * Preenche a camada transparente de seleção de texto em `layerEl` com as caixas `boxes`.
 */
export function renderPdfTextLayer(layerEl, boxes = []) {
  if (!layerEl) return 0;
  layerEl.innerHTML = '';
  layerEl._ebPdfMetricsSignature = '';
  bindPdfLayerCopySanitizer(layerEl);
  attachPdfTextSelection(layerEl);

  if (!Array.isArray(boxes) || !boxes.length) return 0;

  const frag = document.createDocumentFragment();
  let rendered = 0;

  for (let i = 0; i < boxes.length; i++) {
    const b = boxes[i];
    if (!b || !b.t) continue;
    const text = String(b.t).trim();
    if (!text) continue;

    // Caixa totalmente fora da página visível (ex.: texto da metade vizinha
    // numa folha separada, com x >= 1) não vira span: antes ela era presa em
    // left/top 100% com overflow escondido — invisível, não selecionável no
    // lugar certo e ainda poluía a seleção/cópia. Caixa parcial é recortada.
    const rawX = Number(b.x) || 0;
    const rawY = Number(b.y) || 0;
    const rawW = Number(b.w) || 0.02;
    const rawH = Number(b.h) || 0.02;
    if (rawX >= 1 || rawY >= 1 || rawX + rawW <= 0 || rawY + rawH <= 0) continue;
    const x = Math.max(0, Math.min(1, rawX));
    const y = Math.max(0, Math.min(1, rawY));
    const w = Math.max(0.003, Math.min(1 - x, rawX + rawW - x));
    const h = Math.max(0.005, Math.min(1 - y, rawY + rawH - y));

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
        const mx = Math.max(0, Math.min(0.99, bx + (bw * relStart) - 0.0012));
        const mw = Math.max(0.012, Math.min(1 - mx, (bw * relWidth) + 0.0024));
        const tight = tightPdfMarkVertical(by, bh);
        const my = tight.top;
        const mh = tight.height;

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

/**
 * A caixa de texto que vem do nativo é mais alta que a letra escrita: no PDF
 * digital ela vai da linha de base menos a altura inteira da fonte até 24%
 * abaixo da base (PdfGeometryAndSpreadEngine), e no OCR é a caixa da linha
 * inteira. Pintar a marcação nessa altura fazia a caixinha verde da passagem
 * (e o destaque de busca) descer muito abaixo da referência, invadindo a
 * linha seguinte (captura do Fabio, 21/12/2026, HarperCollins pág. 58).
 * A marcação visível fica só no tamanho do texto: recua 10% do topo e
 * termina logo abaixo da linha de base (78% da caixa), sem mudar a caixa de
 * seleção/cópia, que continua a original.
 */
function tightPdfMarkVertical(top, height) {
  const h = Math.max(0.004, Number(height) || 0.02);
  const t = Math.max(0, Math.min(1, (Number(top) || 0) + (h * 0.10)));
  return { top: t, height: Math.min(1 - t, Math.max(0.005, h * 0.78)) };
}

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

  const padX = 0.0012;
  const left = Math.max(0, minX - padX);
  const width = Math.min(1 - left, Math.max(0.014, (maxRight - minX) + (padX * 2)));
  const tight = tightPdfMarkVertical(minY, maxBottom - minY);
  return { left, top: tight.top, width, height: tight.height };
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
export function setPdfBibleRefMarksVisible(rootEl, visible) {
  if (!rootEl || typeof rootEl.querySelectorAll !== 'function') return;
  ensurePdfBibleRefLayerStyles();
  rootEl.querySelectorAll('.lib-pdf-bref-layer').forEach((layer) => {
    layer.classList.toggle('lib-pdf-bref-layer--marks-visible', Boolean(visible));
  });
}

export function renderPdfBibleRefLinks(brefLayerEl, boxes = [], { marksVisible = false } = {}) {
  if (!brefLayerEl) return { count: 0, refs: [] };
  ensurePdfBibleRefLayerStyles();
  brefLayerEl.classList.toggle('lib-pdf-bref-layer--marks-visible', Boolean(marksVisible));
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

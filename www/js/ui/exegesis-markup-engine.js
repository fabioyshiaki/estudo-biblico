/**
 * Motor de Marcações Simultâneas em 4 Camadas + Seletor Tátil Próprio (sem caixa do Android) (v2).
 * - Opera EXCLUSIVAMENTE dentro de contêineres da réplica de Exegese (`.exg-markup-root`
 *   e `.exg-pdf-marks-layer`), nunca interferindo nas telas padrão nem nos arquivos originais.
 * - Usa seleção tátil própria (`user-select: none` + toque longo ~270ms + arraste ou toque
 *   na palavra final para estender), evitando o popup do sistema Android (`Copy / Select all /
 *   Compartilhar / Ler em voz alta`) que cobria a interface do aplicativo.
 * - Combina simultaneamente até 4 estilos independentes no mesmo trecho (HTML e PDF):
 *   1. Realce (Marca-texto)
 *   2. Cor da letra (HTML direto e PDF via composição `mix-blend-mode`)
 *   3. Caixa em torno do texto (Contínua / Tracejada / Dupla)
 *   4. Linha abaixo do texto (Simples / Dupla / Pontilhada / Ondulada)
 */

import {
  MARK_HIGHLIGHT_COLORS,
  MARK_ACCENT_COLORS,
  MARK_BOX_STYLES,
  MARK_UNDERLINE_STYLES,
  normalizeMarkStyles,
  hasAnyMarkStyle,
  saveExegesisMark,
  deleteExegesisMark,
  clearMarksInRange,
  listStylePresets,
  saveStylePreset,
  deleteStylePreset
} from '../formats/exegesis-annotations-store.js';

const SKIP_SELECTOR = [
  '[data-exg-skip-markup="1"]',
  '.verse-num',
  '.v-fn-btn',
  '.v-companion-bar',
  '.verse-xref-btn',
  '.v-map-pin-btn',
  '.verse-people-btn',
  '.verse-event-btn',
  '.verse-note-btn',
  '.verse-study-tray',
  '.exg-replica-edit-badge'
].join(', ');

const LONG_PRESS_MS = 270;
const MOVE_CANCEL_PX = 12;

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function ensureCustomSelectionStyles() {
  if (typeof document === 'undefined') return;
  if (document.getElementById('exg-custom-sel-styles')) return;
  const st = document.createElement('style');
  st.id = 'exg-custom-sel-styles';
  st.textContent = `
    .exg-custom-sel-mode .exg-markup-root,
    .exg-custom-sel-mode .exg-markup-root * {
      -webkit-user-select: none !important;
      user-select: none !important;
      -webkit-touch-callout: none !important;
    }
    .exg-sel-overlay {
      position: absolute;
      inset: 0;
      pointer-events: none;
      z-index: 6;
    }
    .exg-sel-box {
      position: absolute;
      background: rgba(56, 189, 248, 0.34);
      border-bottom: 2px solid #38bdf8;
      border-radius: 3px;
      pointer-events: none;
      box-sizing: border-box;
    }
    html[data-theme="paper"] .exg-sel-box,
    html[data-theme="light"] .exg-sel-box,
    html[data-theme="sepia"] .exg-sel-box {
      background: rgba(37, 99, 235, 0.24);
      border-bottom-color: #2563eb;
    }
  `;
  document.head.appendChild(st);
}

function isSkippedElement(el) {
  if (!el || el.nodeType !== 1) return false;
  try {
    return el.matches(SKIP_SELECTOR);
  } catch (err) {
    return false;
  }
}

function collectValidTextNodes(rootEl) {
  const nodes = [];
  let offset = 0;

  function walk(node) {
    if (!node) return;
    if (node.nodeType === 1 && node !== rootEl && isSkippedElement(node)) {
      return;
    }
    if (node.nodeType === 3) {
      const val = node.nodeValue || '';
      const len = val.length;
      if (len > 0) {
        nodes.push({ node, start: offset, end: offset + len });
        offset += len;
      }
      return;
    }
    const children = node.childNodes;
    for (let i = 0; i < children.length; i++) {
      walk(children[i]);
    }
  }

  walk(rootEl);
  return { nodes, totalLength: offset };
}

function buildRangeFromFlatOffsets(nodes, startOff, endOff) {
  if (!Array.isArray(nodes) || !nodes.length || endOff <= startOff) return null;
  let startNode = null;
  let startLocal = 0;
  let endNode = null;
  let endLocal = 0;

  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i];
    if (!startNode && startOff >= n.start && startOff < n.end) {
      startNode = n.node;
      startLocal = startOff - n.start;
    }
    if (endOff > n.start && endOff <= n.end) {
      endNode = n.node;
      endLocal = endOff - n.start;
    }
    if (startNode && endNode) break;
  }

  if (!startNode || !endNode) return null;
  try {
    const r = document.createRange();
    r.setStart(startNode, startLocal);
    r.setEnd(endNode, endLocal);
    return r;
  } catch (err) {
    return null;
  }
}

function findFlatOffsetAtPoint(rootEl, nodes, clientX, clientY) {
  if (!rootEl || !nodes.length) return -1;

  try {
    let hitNode = null;
    let hitOffset = 0;
    if (typeof document.caretRangeFromPoint === 'function') {
      const r = document.caretRangeFromPoint(clientX, clientY);
      if (r && r.startContainer) {
        hitNode = r.startContainer;
        hitOffset = r.startOffset;
      }
    } else if (typeof document.caretPositionFromPoint === 'function') {
      const p = document.caretPositionFromPoint(clientX, clientY);
      if (p && p.offsetNode) {
        hitNode = p.offsetNode;
        hitOffset = p.offset;
      }
    }

    if (hitNode && hitNode.nodeType === 3) {
      const found = nodes.find((n) => n.node === hitNode);
      if (found) {
        const len = (found.node.nodeValue || '').length;
        return found.start + Math.max(0, Math.min(len - 1, hitOffset));
      }
    }
  } catch (err) {
    // Segue para hit-test geométrico exato
  }

  let bestEntry = null;
  let bestDist = Infinity;
  const probe = document.createRange();

  for (let i = 0; i < nodes.length; i++) {
    const entry = nodes[i];
    try {
      probe.selectNodeContents(entry.node);
      const rects = probe.getClientRects();
      for (let j = 0; j < rects.length; j++) {
        const rc = rects[j];
        if (!rc || (rc.width < 1 && rc.height < 1)) continue;
        const dx = clientX < rc.left ? (rc.left - clientX) : (clientX > rc.right ? (clientX - rc.right) : 0);
        const dy = clientY < rc.top ? (rc.top - clientY) : (clientY > rc.bottom ? (clientY - rc.bottom) : 0);
        const dist = (dy * 4) + dx;
        if (dist < bestDist) {
          bestDist = dist;
          bestEntry = entry;
          if (dist === 0) break;
        }
      }
      if (bestDist === 0) break;
    } catch (err) {
      // continua
    }
  }

  if (!bestEntry || bestDist > 42) return -1;

  const txt = bestEntry.node.nodeValue || '';
  const len = txt.length;
  if (len <= 1) return bestEntry.start;

  let chosen = 0;
  let minCharDist = Infinity;
  for (let idx = 0; idx < len; idx++) {
    try {
      probe.setStart(bestEntry.node, idx);
      probe.setEnd(bestEntry.node, idx + 1);
      const rc = probe.getBoundingClientRect();
      if (!rc || (!rc.width && !rc.height)) continue;
      const cx = (rc.left + rc.right) * 0.5;
      const cy = (rc.top + rc.bottom) * 0.5;
      const d = (Math.abs(clientY - cy) * 3) + Math.abs(clientX - cx);
      if (d < minCharDist) {
        minCharDist = d;
        chosen = idx;
      }
    } catch (err) {
      // ignora
    }
  }

  return bestEntry.start + chosen;
}

function expandToWordBounds(flatText, flatOffset) {
  const len = flatText.length;
  if (!len || flatOffset < 0) return null;

  let idx = Math.max(0, Math.min(len - 1, flatOffset));
  if (/\s/.test(flatText[idx])) {
    if (idx > 0 && !/\s/.test(flatText[idx - 1])) idx -= 1;
    else if (idx + 1 < len && !/\s/.test(flatText[idx + 1])) idx += 1;
    else return null;
  }

  let s = idx;
  let e = idx + 1;
  while (s > 0 && !/\s/.test(flatText[s - 1])) s--;
  while (e < len && !/\s/.test(flatText[e])) e++;

  const rawToken = flatText.slice(s, e);
  const leadMatch = /^[,;:"'“”‘’()[\]{}«»¡¿!?]+/.exec(rawToken);
  const trailMatch = /[,;:"'“”‘’()[\]{}«»¡¿!?.]+$/.exec(rawToken);
  if (leadMatch && leadMatch[0].length < (e - s)) s += leadMatch[0].length;
  if (trailMatch && trailMatch[0].length < (e - s)) e -= trailMatch[0].length;

  if (e <= s || !flatText.slice(s, e).trim()) {
    return { start: idx, end: idx + 1 };
  }
  return { start: s, end: e };
}

function computeFlatOffset(rootEl, targetContainer, targetOffset) {
  let acc = 0;
  let found = -1;

  function walk(node) {
    if (found >= 0 || !node) return;
    if (node.nodeType === 1 && node !== rootEl && isSkippedElement(node)) return;
    if (node === targetContainer) {
      if (node.nodeType === 3) {
        const len = (node.nodeValue || '').length;
        found = acc + Math.max(0, Math.min(len, Number(targetOffset) || 0));
        return;
      }
      const children = node.childNodes;
      const limit = Math.max(0, Math.min(children.length, Number(targetOffset) || 0));
      for (let i = 0; i < limit; i++) {
        walk(children[i]);
        if (found >= 0) return;
      }
      found = acc;
      return;
    }
    if (node.nodeType === 3) {
      acc += (node.nodeValue || '').length;
      return;
    }
    const children = node.childNodes;
    for (let i = 0; i < children.length; i++) {
      walk(children[i]);
      if (found >= 0) return;
    }
  }

  walk(rootEl);
  return found >= 0 ? found : acc;
}

export function unwrapExegesisMarks(rootEl) {
  if (!rootEl) return;
  const spans = Array.from(rootEl.querySelectorAll('span.exg-mk'));
  if (!spans.length) return;

  for (let i = spans.length - 1; i >= 0; i--) {
    const sp = spans[i];
    const parent = sp.parentNode;
    if (!parent) continue;
    while (sp.firstChild) {
      parent.insertBefore(sp.firstChild, sp);
    }
    parent.removeChild(sp);
  }
  try {
    rootEl.normalize();
  } catch (err) {
    // ignora
  }
}

function mergeCoveringMarks(coveringMarks, segStart, segEnd) {
  const ordered = coveringMarks.slice().sort((a, b) => (a.updatedAt || 0) - (b.updatedAt || 0));
  let hl = '';
  let txt = '';
  let box = '';
  let boxSt = 'solid';
  let boxMark = null;
  let und = '';
  let undSt = 'solid';
  const ids = [];

  for (const m of ordered) {
    if (!m) continue;
    if (m.id) ids.push(m.id);
    const st = normalizeMarkStyles(m.styles);
    if (st.highlightColor) hl = st.highlightColor;
    if (st.textColor) txt = st.textColor;
    if (st.boxColor) {
      box = st.boxColor;
      boxSt = st.boxStyle || 'solid';
      boxMark = m;
    }
    if (st.underlineColor) {
      und = st.underlineColor;
      undSt = st.underlineStyle || 'solid';
    }
  }

  return {
    hl,
    txt,
    box,
    boxSt,
    boxStart: Boolean(boxMark && segStart <= boxMark.startOffset),
    boxEnd: Boolean(boxMark && segEnd >= boxMark.endOffset),
    und,
    undSt,
    ids
  };
}

export function applyExegesisMarksToElement(rootEl, marks = []) {
  if (!rootEl) return 0;
  unwrapExegesisMarks(rootEl);

  const validMarks = (Array.isArray(marks) ? marks : []).filter((m) => (
    m &&
    Number(m.endOffset) > Number(m.startOffset) &&
    hasAnyMarkStyle(m.styles)
  ));

  if (!validMarks.length) return 0;

  const { nodes } = collectValidTextNodes(rootEl);
  if (!nodes.length) return 0;

  let wrappedCount = 0;

  for (let i = 0; i < nodes.length; i++) {
    const entry = nodes[i];
    const overlapping = validMarks.filter((m) => m.endOffset > entry.start && m.startOffset < entry.end);
    if (!overlapping.length) continue;

    const cutSet = new Set([entry.start, entry.end]);
    for (const m of overlapping) {
      if (m.startOffset > entry.start && m.startOffset < entry.end) cutSet.add(m.startOffset);
      if (m.endOffset > entry.start && m.endOffset < entry.end) cutSet.add(m.endOffset);
    }
    const cuts = Array.from(cutSet).sort((a, b) => a - b);

    const frag = document.createDocumentFragment();
    const rawStr = entry.node.nodeValue || '';

    for (let c = 0; c < cuts.length - 1; c++) {
      const a = cuts[c];
      const b = cuts[c + 1];
      if (b <= a) continue;

      const sliceText = rawStr.slice(a - entry.start, b - entry.start);
      if (!sliceText) continue;

      const covering = overlapping.filter((m) => m.startOffset <= a && m.endOffset >= b);
      if (!covering.length) {
        frag.appendChild(document.createTextNode(sliceText));
        continue;
      }

      const merged = mergeCoveringMarks(covering, a, b);
      const span = document.createElement('span');
      span.className = 'exg-mk';
      if (merged.hl) span.setAttribute('data-mk-hl', merged.hl);
      if (merged.txt) span.setAttribute('data-mk-txt', merged.txt);
      if (merged.box) {
        span.setAttribute('data-mk-box', merged.box);
        span.setAttribute('data-mk-box-st', merged.boxSt);
        if (merged.boxStart) span.setAttribute('data-mk-box-s', '1');
        if (merged.boxEnd) span.setAttribute('data-mk-box-e', '1');
      }
      if (merged.und) {
        span.setAttribute('data-mk-und', merged.und);
        span.setAttribute('data-mk-und-st', merged.undSt);
      }
      if (merged.ids.length) {
        span.setAttribute('data-mk-ids', merged.ids.join(','));
      }
      span.textContent = sliceText;
      frag.appendChild(span);
      wrappedCount++;
    }

    if (entry.node.parentNode) {
      entry.node.parentNode.replaceChild(frag, entry.node);
    }
  }

  return wrappedCount;
}

export function extractPdfSelectionRects(range, textLayerEl) {
  if (!range || !textLayerEl) return [];
  const layerRect = textLayerEl.getBoundingClientRect();
  if (!layerRect || layerRect.width < 20 || layerRect.height < 20) return [];

  const rawRects = Array.from(range.getClientRects ? range.getClientRects() : []);
  if (!rawRects.length) return [];

  const norm = [];
  for (const r of rawRects) {
    if (!r || r.width < 2 || r.height < 2) continue;
    const left = Math.max(layerRect.left, r.left);
    const right = Math.min(layerRect.right, r.right);
    const top = Math.max(layerRect.top, r.top);
    const bottom = Math.min(layerRect.bottom, r.bottom);
    if (right <= left + 1 || bottom <= top + 1) continue;

    norm.push({
      x: Math.max(0, Math.min(1, (left - layerRect.left) / layerRect.width)),
      y: Math.max(0, Math.min(1, (top - layerRect.top) / layerRect.height)),
      w: Math.max(0.004, Math.min(1, (right - left) / layerRect.width)),
      h: Math.max(0.006, Math.min(1, (bottom - top) / layerRect.height))
    });
  }

  norm.sort((a, b) => (Math.abs(a.y - b.y) <= 0.008 ? a.x - b.x : a.y - b.y));
  const merged = [];
  for (const r of norm) {
    const prev = merged[merged.length - 1];
    if (
      prev &&
      Math.abs(prev.y - r.y) <= Math.max(0.008, Math.min(prev.h, r.h) * 0.5) &&
      r.x <= (prev.x + prev.w + 0.015)
    ) {
      const nextRight = Math.max(prev.x + prev.w, r.x + r.w);
      const nextTop = Math.min(prev.y, r.y);
      const nextBottom = Math.max(prev.y + prev.h, r.y + r.h);
      prev.y = nextTop;
      prev.w = nextRight - prev.x;
      prev.h = nextBottom - nextTop;
    } else {
      merged.push({ ...r });
    }
  }
  return merged;
}

export function renderPdfExegesisMarks(layerEl, marks = []) {
  if (!layerEl) return 0;
  layerEl.innerHTML = '';

  const valid = (Array.isArray(marks) ? marks : []).filter(
    (m) => m && Array.isArray(m.pdfRects) && m.pdfRects.length > 0 && hasAnyMarkStyle(m.styles)
  );
  if (!valid.length) return 0;

  const frag = document.createDocumentFragment();
  let count = 0;

  for (const m of valid) {
    const st = normalizeMarkStyles(m.styles);
    for (const r of m.pdfRects) {
      const leftPct = `${(Math.max(0, Math.min(1, Number(r.x) || 0)) * 100).toFixed(3)}%`;
      const topPct = `${(Math.max(0, Math.min(1, Number(r.y) || 0)) * 100).toFixed(3)}%`;
      const widthPct = `${(Math.max(0.005, Math.min(1, Number(r.w) || 0.02)) * 100).toFixed(3)}%`;
      const heightPct = `${(Math.max(0.006, Math.min(1, Number(r.h) || 0.02)) * 100).toFixed(3)}%`;

      if (st.highlightColor) {
        const hl = document.createElement('div');
        hl.className = 'exg-pdf-mk-hl';
        hl.setAttribute('data-mk-hl', st.highlightColor);
        hl.setAttribute('data-mk-id', m.id);
        hl.style.left = leftPct;
        hl.style.top = topPct;
        hl.style.width = widthPct;
        hl.style.height = heightPct;
        frag.appendChild(hl);
      }

      if (st.textColor) {
        const tc = document.createElement('div');
        tc.className = 'exg-pdf-mk-txt';
        tc.setAttribute('data-mk-txt', st.textColor);
        tc.setAttribute('data-mk-id', m.id);
        tc.style.left = leftPct;
        tc.style.top = topPct;
        tc.style.width = widthPct;
        tc.style.height = heightPct;
        frag.appendChild(tc);
      }

      if (st.boxColor || st.underlineColor) {
        const deco = document.createElement('div');
        deco.className = 'exg-pdf-mk-deco';
        if (st.boxColor) {
          deco.setAttribute('data-mk-box', st.boxColor);
          deco.setAttribute('data-mk-box-st', st.boxStyle || 'solid');
        }
        if (st.underlineColor) {
          deco.setAttribute('data-mk-und', st.underlineColor);
          deco.setAttribute('data-mk-und-st', st.underlineStyle || 'solid');
        }
        deco.setAttribute('data-mk-id', m.id);
        deco.style.left = leftPct;
        deco.style.top = topPct;
        deco.style.width = widthPct;
        deco.style.height = heightPct;
        frag.appendChild(deco);
      }
      count++;
    }
  }

  layerEl.appendChild(frag);
  return count;
}

function readRootMeta(rootEl) {
  const chapterIndexRaw = rootEl.getAttribute('data-exg-ch-idx');
  return {
    rootEl,
    targetKey: rootEl.getAttribute('data-exg-target-key') || '',
    resourceKind: rootEl.getAttribute('data-exg-kind') || 'bible',
    modulePath: rootEl.getAttribute('data-exg-mod-path') || '',
    moduleLabel: rootEl.getAttribute('data-exg-mod-label') || '',
    book: Number(rootEl.getAttribute('data-exg-book')) || 0,
    chapter: Number(rootEl.getAttribute('data-exg-chapter')) || 0,
    verse: Number(rootEl.getAttribute('data-exg-verse')) || 0,
    entryWord: rootEl.getAttribute('data-exg-word') || '',
    pageNumber: Number(rootEl.getAttribute('data-exg-page')) || 0,
    chapterIndex: chapterIndexRaw !== null && chapterIndexRaw !== '' ? Number(chapterIndexRaw) : -1
  };
}

export function readSelectionInsideExegesis(scopeEl) {
  if (!scopeEl || typeof window === 'undefined' || !window.getSelection) return null;
  const sel = window.getSelection();
  if (!sel || sel.isCollapsed || sel.rangeCount <= 0) return null;

  const quote = String(sel.toString() || '').replace(/\s+/g, ' ').trim();
  if (!quote) return null;

  const range = sel.getRangeAt(0);
  const common = range.commonAncestorContainer;
  const commonEl = common && common.nodeType === 1 ? common : (common && common.parentElement);
  if (!commonEl || !scopeEl.contains(commonEl)) return null;

  const rootEl = commonEl.closest('.exg-markup-root');
  if (!rootEl || !scopeEl.contains(rootEl)) return null;

  const meta = readRootMeta(rootEl);
  if (!meta.targetKey) return null;

  const isPdfLayer = meta.resourceKind === 'library_pdf' || rootEl.classList.contains('lib-pdf-text-layer');
  let startOffset = 0;
  let endOffset = quote.length;
  let pdfRects = [];

  if (isPdfLayer) {
    pdfRects = extractPdfSelectionRects(range, rootEl);
    if (!pdfRects.length) return null;
  } else {
    const s = computeFlatOffset(rootEl, range.startContainer, range.startOffset);
    const e = computeFlatOffset(rootEl, range.endContainer, range.endOffset);
    startOffset = Math.min(s, e);
    endOffset = Math.max(s, e);
    if (endOffset <= startOffset) return null;
  }

  return {
    ...meta,
    startOffset,
    endOffset,
    quote,
    pdfRects,
    rect: range.getBoundingClientRect()
  };
}

async function copyTextSafely(text) {
  const clean = String(text || '').trim();
  if (!clean) return false;
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(clean);
      return true;
    }
  } catch (err) {
    // usa fallback abaixo
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = clean;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return Boolean(ok);
  } catch (err) {
    return false;
  }
}

export function createExegesisMarkupController({
  scopeEl,
  onMarksChanged = () => {},
  onCreateNoteFromSelection = () => {},
  onLookupTerm = null,
  onToast = () => {}
} = {}) {
  if (!scopeEl) return { destroy() {}, hide() {}, openForSelection() {} };

  ensureCustomSelectionStyles();
  scopeEl.classList.add('exg-custom-sel-mode');

  let destroyed = false;
  let activeSel = null;
  let activeVisualOverlay = null;
  let presets = [];
  let expanded = false;

  let pressTimer = null;
  let pressInfo = null;
  let isDraggingSel = false;
  let suppressNextClick = false;

  const draft = {
    highlightColor: 'yellow',
    textColor: '',
    boxColor: '',
    boxStyle: 'solid',
    underlineColor: '',
    underlineStyle: 'solid'
  };

  const dock = document.createElement('div');
  dock.className = 'exg-mk-dock hidden';
  dock.setAttribute('data-bref-skip', '1');
  dock.setAttribute('data-ai-no-translate', '1');
  document.body.appendChild(dock);

  function clearVisualHighlight() {
    if (activeVisualOverlay) {
      activeVisualOverlay.remove();
      activeVisualOverlay = null;
    }
  }

  function paintSelectionHighlight(rootEl, range) {
    clearVisualHighlight();
    if (!rootEl || !range) return;

    const host = rootEl.closest('.exg-pdf-page-box') || rootEl.closest('.exg-rep-scroll');
    if (!host) return;
    if (window.getComputedStyle(host).position === 'static') {
      host.style.position = 'relative';
    }

    const hostRect = host.getBoundingClientRect();
    const clientRects = Array.from(range.getClientRects ? range.getClientRects() : []);
    if (!clientRects.length) return;

    const ov = document.createElement('div');
    ov.className = 'exg-sel-overlay';
    const scrollL = host.scrollLeft || 0;
    const scrollT = host.scrollTop || 0;

    for (const rc of clientRects) {
      if (!rc || rc.width < 1.5 || rc.height < 2) continue;
      const box = document.createElement('div');
      box.className = 'exg-sel-box';
      box.style.left = `${(rc.left - hostRect.left + scrollL).toFixed(1)}px`;
      box.style.top = `${(rc.top - hostRect.top + scrollT).toFixed(1)}px`;
      box.style.width = `${rc.width.toFixed(1)}px`;
      box.style.height = `${rc.height.toFixed(1)}px`;
      ov.appendChild(box);
    }

    host.appendChild(ov);
    activeVisualOverlay = ov;
  }

  function clearBrowserSelection() {
    try {
      const s = window.getSelection && window.getSelection();
      if (s && typeof s.removeAllRanges === 'function') s.removeAllRanges();
    } catch (err) {
      // ignora
    }
  }

  function cancelPendingPress() {
    if (pressTimer) {
      window.clearTimeout(pressTimer);
      pressTimer = null;
    }
    pressInfo = null;
    isDraggingSel = false;
  }

  function hide() {
    cancelPendingPress();
    clearVisualHighlight();
    clearBrowserSelection();
    activeSel = null;
    expanded = false;
    dock.classList.add('hidden');
  }

  async function refreshPresets() {
    presets = await listStylePresets().catch(() => []);
  }

  function setCustomSelectionBounds(rootEl, nodes, flatText, startOff, endOff, anchorBounds = null) {
    const s = Math.max(0, Math.min(flatText.length, Math.min(startOff, endOff)));
    const e = Math.max(s, Math.min(flatText.length, Math.max(startOff, endOff)));
    if (e <= s) return false;

    const range = buildRangeFromFlatOffsets(nodes, s, e);
    if (!range) return false;

    const meta = readRootMeta(rootEl);
    if (!meta.targetKey) return false;

    const quote = flatText.slice(s, e).replace(/\s+/g, ' ').trim();
    if (!quote) return false;

    const isPdfLayer = meta.resourceKind === 'library_pdf' || rootEl.classList.contains('lib-pdf-text-layer');
    const pdfRects = isPdfLayer ? extractPdfSelectionRects(range, rootEl) : [];
    if (isPdfLayer && !pdfRects.length) return false;

    paintSelectionHighlight(rootEl, range);

    activeSel = {
      ...meta,
      nodes,
      flatText,
      anchorBounds: anchorBounds || { start: s, end: e },
      startOffset: s,
      endOffset: e,
      quote,
      pdfRects,
      rect: range.getBoundingClientRect()
    };
    renderDock();
    return true;
  }

  function buildSwatchRow(layerKey, palette, selectedId) {
    return `
      <div class="exg-mk-swatches">
        <button type="button" class="exg-mk-swatch exg-mk-swatch--none${!selectedId ? ' is-active' : ''}" data-mk-pick="${layerKey}" data-mk-val="" title="Nenhum">&times;</button>
        ${palette.map((c) => `
          <button
            type="button"
            class="exg-mk-swatch${selectedId === c.id ? ' is-active' : ''}"
            data-mk-pick="${layerKey}"
            data-mk-val="${c.id}"
            style="--sw:${c.swatch};"
            title="${escapeHtml(c.label)}"
            aria-label="${escapeHtml(c.label)}"
          ></button>
        `).join('')}
      </div>
    `;
  }

  function buildPreviewStyleAttrs() {
    const attrs = [];
    if (draft.highlightColor) attrs.push(`data-mk-hl="${draft.highlightColor}"`);
    if (draft.textColor) attrs.push(`data-mk-txt="${draft.textColor}"`);
    if (draft.boxColor) {
      attrs.push(`data-mk-box="${draft.boxColor}"`);
      attrs.push(`data-mk-box-st="${draft.boxStyle || 'solid'}"`);
      attrs.push('data-mk-box-s="1"');
      attrs.push('data-mk-box-e="1"');
    }
    if (draft.underlineColor) {
      attrs.push(`data-mk-und="${draft.underlineColor}"`);
      attrs.push(`data-mk-und-st="${draft.underlineStyle || 'solid'}"`);
    }
    return attrs.join(' ');
  }

  function renderDock() {
    if (destroyed || !activeSel) {
      dock.classList.add('hidden');
      return;
    }

    const previewTxt = activeSel.quote.length > 34
      ? `${activeSel.quote.slice(0, 32).trim()}…`
      : activeSel.quote;
    const canApply = hasAnyMarkStyle(draft);
    const canLookup = typeof onLookupTerm === 'function' && activeSel.quote.length <= 42;

    dock.innerHTML = `
      <div class="exg-mk-dock-head">
        <div style="display:flex;flex-direction:column;min-width:0;max-width:210px;">
          <span class="exg-mk-preview-wrap">
            <span class="exg-mk" ${buildPreviewStyleAttrs()}>${escapeHtml(previewTxt)}</span>
          </span>
          <span style="font-size:10.5px;color:var(--text-muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">Toque em outra palavra p/ estender</span>
        </div>
        <div class="exg-mk-dock-quick">
          <button type="button" class="exg-mk-btn exg-mk-btn--primary" id="exg-mk-apply" ${canApply ? '' : 'disabled'}>Aplicar</button>
          <button type="button" class="exg-mk-btn exg-mk-btn--note" id="exg-mk-note" title="Criar nota ancorada neste trecho">+ Nota</button>
          <button type="button" class="exg-mk-btn" id="exg-mk-toggle">${expanded ? 'Recolher' : '4 Estilos'}</button>
          <button type="button" class="exg-mk-btn" id="exg-mk-copy" title="Copiar trecho selecionado">Copiar</button>
          ${canLookup ? '<button type="button" class="exg-mk-btn" id="exg-mk-dict" title="Consultar no Dicionário da Exegese">Dic.</button>' : ''}
          <button type="button" class="exg-mk-btn" id="exg-mk-clear" title="Remover marcações deste trecho">Limpar</button>
          <button type="button" class="exg-mk-btn exg-mk-btn--icon" id="exg-mk-close" aria-label="Fechar">&times;</button>
        </div>
      </div>

      <div class="exg-mk-presets-row">
        ${presets.map((p) => `
          <button type="button" class="exg-mk-preset-chip" data-mk-preset="${escapeHtml(p.id)}" title="Aplicar combinação ${escapeHtml(p.name)}">
            ${escapeHtml(p.name)}
          </button>
        `).join('')}
        ${expanded ? '<button type="button" class="exg-mk-preset-chip exg-mk-preset-chip--save" id="exg-mk-save-preset">+ Salvar estilo</button>' : ''}
      </div>

      ${expanded ? `
        <div class="exg-mk-layers">
          <div class="exg-mk-layer-row">
            <span class="exg-mk-layer-lbl">1. Realce</span>
            ${buildSwatchRow('highlightColor', MARK_HIGHLIGHT_COLORS, draft.highlightColor)}
          </div>
          <div class="exg-mk-layer-row">
            <span class="exg-mk-layer-lbl">2. Cor da letra</span>
            ${buildSwatchRow('textColor', MARK_ACCENT_COLORS, draft.textColor)}
          </div>
          <div class="exg-mk-layer-row">
            <span class="exg-mk-layer-lbl">3. Caixa</span>
            <div class="exg-mk-layer-body">
              ${buildSwatchRow('boxColor', MARK_ACCENT_COLORS, draft.boxColor)}
              <div class="exg-mk-styles-row">
                ${MARK_BOX_STYLES.map((st) => `
                  <button type="button" class="exg-mk-style-btn${draft.boxStyle === st.id ? ' is-active' : ''}" data-mk-box-st="${st.id}">${escapeHtml(st.label)}</button>
                `).join('')}
              </div>
            </div>
          </div>
          <div class="exg-mk-layer-row">
            <span class="exg-mk-layer-lbl">4. Linha abaixo</span>
            <div class="exg-mk-layer-body">
              ${buildSwatchRow('underlineColor', MARK_ACCENT_COLORS, draft.underlineColor)}
              <div class="exg-mk-styles-row">
                ${MARK_UNDERLINE_STYLES.map((st) => `
                  <button type="button" class="exg-mk-style-btn${draft.underlineStyle === st.id ? ' is-active' : ''}" data-mk-und-st="${st.id}">${escapeHtml(st.label)}</button>
                `).join('')}
              </div>
            </div>
          </div>
        </div>
      ` : ''}
    `;

    dock.classList.remove('hidden');
  }

  async function applyDraftToSelection(customStyles = null, { mergeStyles = true } = {}) {
    if (!activeSel) return;
    const styles = normalizeMarkStyles(customStyles || draft);
    if (!hasAnyMarkStyle(styles)) {
      onToast('Escolha ao menos um estilo (realce, cor da letra, caixa ou linha abaixo).');
      return;
    }

    const selSnap = activeSel;
    try {
      await saveExegesisMark({
        targetKey: selSnap.targetKey,
        resourceKind: selSnap.resourceKind,
        modulePath: selSnap.modulePath,
        moduleLabel: selSnap.moduleLabel,
        book: selSnap.book,
        chapter: selSnap.chapter,
        verse: selSnap.verse,
        entryWord: selSnap.entryWord,
        pageNumber: selSnap.pageNumber,
        chapterIndex: selSnap.chapterIndex,
        startOffset: selSnap.startOffset,
        endOffset: selSnap.endOffset,
        quote: selSnap.quote,
        pdfRects: selSnap.pdfRects,
        styles,
        mergeStyles
      });
      hide();
      onMarksChanged(selSnap.targetKey);
      onToast('Marcação salva na Exegese.');
    } catch (err) {
      onToast((err && err.message) || 'Não foi possível salvar a marcação.');
    }
  }

  dock.addEventListener('mousedown', (ev) => ev.preventDefault());

  dock.addEventListener('click', async (ev) => {
    const pickBtn = ev.target.closest('[data-mk-pick]');
    if (pickBtn) {
      const k = pickBtn.getAttribute('data-mk-pick');
      const v = pickBtn.getAttribute('data-mk-val') || '';
      if (k && Object.prototype.hasOwnProperty.call(draft, k)) {
        draft[k] = v;
        renderDock();
      }
      return;
    }

    const boxStBtn = ev.target.closest('[data-mk-box-st]');
    if (boxStBtn) {
      draft.boxStyle = boxStBtn.getAttribute('data-mk-box-st') || 'solid';
      if (!draft.boxColor) draft.boxColor = 'blue';
      renderDock();
      return;
    }

    const undStBtn = ev.target.closest('[data-mk-und-st]');
    if (undStBtn) {
      draft.underlineStyle = undStBtn.getAttribute('data-mk-und-st') || 'solid';
      if (!draft.underlineColor) draft.underlineColor = 'red';
      renderDock();
      return;
    }

    const presetBtn = ev.target.closest('[data-mk-preset]');
    if (presetBtn) {
      const pid = presetBtn.getAttribute('data-mk-preset');
      const found = presets.find((p) => p.id === pid);
      if (found && found.styles) {
        Object.assign(draft, normalizeMarkStyles(found.styles));
        await applyDraftToSelection(found.styles, { mergeStyles: false });
      }
      return;
    }

    if (ev.target.closest('#exg-mk-apply')) {
      await applyDraftToSelection(draft, { mergeStyles: true });
      return;
    }

    if (ev.target.closest('#exg-mk-toggle')) {
      expanded = !expanded;
      renderDock();
      return;
    }

    if (ev.target.closest('#exg-mk-copy')) {
      const quote = activeSel ? activeSel.quote : '';
      const ok = await copyTextSafely(quote);
      onToast(ok ? 'Trecho copiado.' : 'Não foi possível copiar o trecho.');
      return;
    }

    if (ev.target.closest('#exg-mk-dict')) {
      const term = activeSel ? activeSel.quote : '';
      hide();
      if (term && typeof onLookupTerm === 'function') {
        onLookupTerm(term);
      }
      return;
    }

    if (ev.target.closest('#exg-mk-note')) {
      const selSnap = activeSel;
      hide();
      if (selSnap) onCreateNoteFromSelection(selSnap);
      return;
    }

    if (ev.target.closest('#exg-mk-clear')) {
      const selSnap = activeSel;
      if (!selSnap) return;
      const removed = await clearMarksInRange(selSnap.targetKey, selSnap.startOffset, selSnap.endOffset);
      hide();
      onMarksChanged(selSnap.targetKey);
      onToast(removed > 0 ? `${removed} marcação(ões) removida(s).` : 'Nenhuma marcação encontrada neste trecho.');
      return;
    }

    if (ev.target.closest('#exg-mk-save-preset')) {
      if (!hasAnyMarkStyle(draft)) {
        onToast('Configure ao menos um estilo antes de salvar.');
        return;
      }
      const name = window.prompt('Nome para este estilo rápido combinado (ex.: Promessa, Verbo, Citação):', '');
      if (!name || !name.trim()) return;
      try {
        await saveStylePreset(name.trim(), draft);
        await refreshPresets();
        renderDock();
        onToast(`Estilo "${name.trim()}" salvo.`);
      } catch (err) {
        onToast((err && err.message) || 'Não foi possível salvar o estilo.');
      }
      return;
    }

    if (ev.target.closest('#exg-mk-close')) {
      hide();
    }
  });

  // --- Eventos táteis próprios (sem disparar menu nativo do Android) ---
  function getPoint(ev) {
    if (ev.touches && ev.touches.length) {
      return { x: ev.touches[0].clientX, y: ev.touches[0].clientY };
    }
    if (ev.changedTouches && ev.changedTouches.length) {
      return { x: ev.changedTouches[0].clientX, y: ev.changedTouches[0].clientY };
    }
    return { x: ev.clientX, y: ev.clientY };
  }

  const onPointerStart = (ev) => {
    if (destroyed) return;
    if (ev.type === 'mousedown' && ev.button !== 0) return;
    const rootEl = ev.target && ev.target.closest ? ev.target.closest('.exg-markup-root') : null;
    if (!rootEl || !scopeEl.contains(rootEl)) return;
    if (ev.target.closest('button, a, input, select, textarea, [data-exg-skip-markup="1"]')) return;

    const pt = getPoint(ev);
    cancelPendingPress();

    pressTimer = window.setTimeout(async () => {
      pressTimer = null;
      if (destroyed || !rootEl.isConnected) return;
      const { nodes } = collectValidTextNodes(rootEl);
      if (!nodes.length) return;
      const flatText = nodes.map((n) => n.node.nodeValue || '').join('');
      const hitOff = findFlatOffsetAtPoint(rootEl, nodes, pt.x, pt.y);
      const wordBounds = expandToWordBounds(flatText, hitOff);
      if (!wordBounds) return;

      if (!presets.length) await refreshPresets();
      clearBrowserSelection();

      pressInfo = {
        rootEl,
        nodes,
        flatText,
        startX: pt.x,
        startY: pt.y,
        anchorBounds: wordBounds
      };
      isDraggingSel = true;
      suppressNextClick = true;

      if (navigator.vibrate) {
        try { navigator.vibrate(14); } catch (e) { /* noop */ }
      }
      setCustomSelectionBounds(rootEl, nodes, flatText, wordBounds.start, wordBounds.end, wordBounds);
    }, LONG_PRESS_MS);

    pressInfo = {
      rootEl,
      nodes: null,
      flatText: '',
      startX: pt.x,
      startY: pt.y,
      anchorBounds: null
    };
  };

  const onPointerMove = (ev) => {
    if (destroyed || !pressInfo) return;
    const pt = getPoint(ev);

    if (!isDraggingSel) {
      if (Math.hypot(pt.x - pressInfo.startX, pt.y - pressInfo.startY) > MOVE_CANCEL_PX) {
        cancelPendingPress();
      }
      return;
    }

    if (ev.cancelable) ev.preventDefault();
    const hitOff = findFlatOffsetAtPoint(pressInfo.rootEl, pressInfo.nodes, pt.x, pt.y);
    const curWord = expandToWordBounds(pressInfo.flatText, hitOff);
    if (!curWord) return;

    const s = Math.min(pressInfo.anchorBounds.start, curWord.start);
    const e = Math.max(pressInfo.anchorBounds.end, curWord.end);
    setCustomSelectionBounds(pressInfo.rootEl, pressInfo.nodes, pressInfo.flatText, s, e, pressInfo.anchorBounds);
  };

  const onPointerEnd = () => {
    if (pressTimer) {
      window.clearTimeout(pressTimer);
      pressTimer = null;
    }
    if (isDraggingSel) {
      isDraggingSel = false;
      pressInfo = null;
      window.setTimeout(() => { suppressNextClick = false; }, 120);
      return;
    }
    pressInfo = null;
  };

  const onContextMenu = (ev) => {
    if (ev.target && ev.target.closest && ev.target.closest('.exg-markup-root')) {
      ev.preventDefault();
    }
  };

  const onScopeClick = async (ev) => {
    if (destroyed) return;
    if (suppressNextClick) {
      suppressNextClick = false;
      ev.preventDefault();
      ev.stopPropagation();
      return;
    }

    // Se já existe uma palavra selecionada e o usuário tocou em outra palavra no mesmo bloco, estende o trecho!
    if (activeSel && activeSel.rootEl && activeSel.rootEl.isConnected) {
      const sameRoot = ev.target && ev.target.closest ? ev.target.closest('.exg-markup-root') : null;
      if (sameRoot === activeSel.rootEl && !ev.target.closest('button, a, [data-exg-skip-markup="1"]')) {
        const pt = getPoint(ev);
        const hitOff = findFlatOffsetAtPoint(activeSel.rootEl, activeSel.nodes, pt.x, pt.y);
        const wordBounds = expandToWordBounds(activeSel.flatText, hitOff);
        if (wordBounds) {
          ev.stopPropagation();
          const anc = activeSel.anchorBounds || { start: activeSel.startOffset, end: activeSel.endOffset };
          const s = Math.min(anc.start, wordBounds.start);
          const e = Math.max(anc.end, wordBounds.end);
          setCustomSelectionBounds(activeSel.rootEl, activeSel.nodes, activeSel.flatText, s, e, anc);
          return;
        }
      }
    }

    // Toque em uma marcação já aplicada abre a barra pronta para editar ou remover
    const mkSpan = ev.target && ev.target.closest ? ev.target.closest('.exg-mk[data-mk-ids]') : null;
    if (!mkSpan) return;
    if (ev.target.closest('a, button, [data-strong], [data-morph], [data-lemma-lookup], [data-bible-ref], [data-dct-lookup]')) {
      return;
    }

    const rootEl = mkSpan.closest('.exg-markup-root');
    if (!rootEl) return;
    if (!presets.length) await refreshPresets();

    const { nodes } = collectValidTextNodes(rootEl);
    const flatText = nodes.map((n) => n.node.nodeValue || '').join('');
    const firstText = mkSpan.firstChild && mkSpan.firstChild.nodeType === 3 ? mkSpan.firstChild : null;
    const hitNode = firstText ? nodes.find((n) => n.node === firstText) : null;
    const sOff = hitNode ? hitNode.start : 0;
    const eOff = hitNode ? hitNode.end : (mkSpan.textContent || '').length;

    draft.highlightColor = mkSpan.getAttribute('data-mk-hl') || '';
    draft.textColor = mkSpan.getAttribute('data-mk-txt') || '';
    draft.boxColor = mkSpan.getAttribute('data-mk-box') || '';
    draft.boxStyle = mkSpan.getAttribute('data-mk-box-st') || 'solid';
    draft.underlineColor = mkSpan.getAttribute('data-mk-und') || '';
    draft.underlineStyle = mkSpan.getAttribute('data-mk-und-st') || 'solid';
    expanded = true;

    setCustomSelectionBounds(rootEl, nodes, flatText, sOff, eOff, { start: sOff, end: eOff });
  };

  scopeEl.addEventListener('touchstart', onPointerStart, { passive: true });
  scopeEl.addEventListener('touchmove', onPointerMove, { passive: false });
  scopeEl.addEventListener('touchend', onPointerEnd, { passive: true });
  scopeEl.addEventListener('touchcancel', onPointerEnd, { passive: true });
  scopeEl.addEventListener('mousedown', onPointerStart);
  window.addEventListener('mousemove', onPointerMove);
  window.addEventListener('mouseup', onPointerEnd);
  scopeEl.addEventListener('contextmenu', onContextMenu);
  scopeEl.addEventListener('click', onScopeClick);
  refreshPresets();

  return {
    hide,
    openForSelection: () => {},
    async removeMarkById(markId, targetKey = '') {
      await deleteExegesisMark(markId);
      onMarksChanged(targetKey);
    },
    async removePresetById(presetId) {
      await deleteStylePreset(presetId);
      await refreshPresets();
      renderDock();
    },
    destroy() {
      destroyed = true;
      cancelPendingPress();
      clearVisualHighlight();
      scopeEl.classList.remove('exg-custom-sel-mode');
      scopeEl.removeEventListener('touchstart', onPointerStart);
      scopeEl.removeEventListener('touchmove', onPointerMove);
      scopeEl.removeEventListener('touchend', onPointerEnd);
      scopeEl.removeEventListener('touchcancel', onPointerEnd);
      scopeEl.removeEventListener('mousedown', onPointerStart);
      window.removeEventListener('mousemove', onPointerMove);
      window.removeEventListener('mouseup', onPointerEnd);
      scopeEl.removeEventListener('contextmenu', onContextMenu);
      scopeEl.removeEventListener('click', onScopeClick);
      dock.remove();
    }
  };
}

// FIM exegesis-markup-engine.js

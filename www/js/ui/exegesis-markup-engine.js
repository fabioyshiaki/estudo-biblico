/**
 * Motor de Marcações da Exegese para Caneta de Tablet (v3.2 — Lenovo Pen).
 * - Botão 2 da caneta Lenovo (secundário, configurável) apaga somente enquanto
 *   estiver pressionado (hold-to-erase); soltar volta à ferramenta anterior.
 * - Apagamento contínuo sem tirar a caneta da tela (usa `elementsFromPoint` sob a ponta
 *   da caneta em cada `pointermove`).
 * - Pílula flutuante compacta: exibe a letra "A" com a formatação ativa quando recolhida,
 *   abre a lista com as 4 letras "A" formatadas + paleta ao tocar, e usa somente o ícone
 *   de borracha no lugar do nome.
 */

import {
  normalizeMarkStyles,
  hasAnyMarkStyle,
  deleteExegesisMark
} from '../formats/exegesis-annotations-store.js';
import {
  isStylusEraserHeld,
  subscribeStylusEraserHold,
  preventStylusContextMenu
} from './stylus-hardware-buttons.js';
import { mountStylusDock } from './stylus-dock-component.js';
import {
  createLaserOverlay, detectAutoShape, selectItemsInLasso,
  eraseStrokeByArea, strokeHitTest, drawRichStroke, pointInPolygon
} from './stylus-stroke-renderer.js';

const PEN_TEXT_MARKS_KEY = 'estudo_biblico_exegesis_pen_text_marks_v1';
const PEN_FREE_STROKES_KEY = 'estudo_biblico_exegesis_pen_strokes_v1';
const PEN_PREFS_KEY = 'estudo_biblico_exegesis_pen_prefs_v1';
const MAX_UNDO_STEPS = 30;

const ERASER_ICON_SVG =
  '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" ' +
  'stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
  '<path d="m7 21-4.3-4.3c-1-1-1-2.5 0-3.4l9.6-9.6c1-1 2.5-1 3.4 0l5.6 5.6c1 1 1 2.5 0 3.4L13 21"></path>' +
  '<path d="M22 21H7"></path>' +
  '<path d="m5 11 9 9"></path></svg>';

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
  '.verse-more-btn',
  '.verse-measure-btn',
  '.verse-study-tray',
  '.exg-replica-edit-badge'
].join(', ');

export const EXEGESIS_COLOR_PALETTES = Object.freeze([
  {
    id: 'standard',
    label: 'Padrão',
    colors: [
      { id: 'std_1', name: 'Amarelo', hex: '#facc15' },
      { id: 'std_2', name: 'Verde', hex: '#22c55e' },
      { id: 'std_3', name: 'Azul', hex: '#3b82f6' },
      { id: 'std_4', name: 'Rosa', hex: '#ec4899' },
      { id: 'std_5', name: 'Laranja', hex: '#f97316' },
      { id: 'std_6', name: 'Roxo', hex: '#a855f7' },
      { id: 'std_7', name: 'Vermelho', hex: '#ef4444' }
    ]
  },
  {
    id: 'pastel',
    label: 'Pastéis',
    colors: [
      { id: 'pas_1', name: 'Manteiga', hex: '#fde68a' },
      { id: 'pas_2', name: 'Menta', hex: '#a7f3d0' },
      { id: 'pas_3', name: 'Celeste', hex: '#bae6fd' },
      { id: 'pas_4', name: 'Lavanda', hex: '#ddd6fe' },
      { id: 'pas_5', name: 'Pêssego', hex: '#fed7aa' },
      { id: 'pas_6', name: 'Rosé', hex: '#fbcfe8' },
      { id: 'pas_7', name: 'Sálvia', hex: '#cbd5e1' }
    ]
  },
  {
    id: 'fluorescent',
    label: 'Fluorescentes',
    colors: [
      { id: 'flu_1', name: 'Amarelo Neon', hex: '#f4ff00' },
      { id: 'flu_2', name: 'Limão Neon', hex: '#39ff14' },
      { id: 'flu_3', name: 'Ciano Neon', hex: '#00f5ff' },
      { id: 'flu_4', name: 'Magenta Neon', hex: '#ff2bd6' },
      { id: 'flu_5', name: 'Laranja Neon', hex: '#ff6b00' },
      { id: 'flu_6', name: 'Violeta Neon', hex: '#b84dff' },
      { id: 'flu_7', name: 'Coral Neon', hex: '#ff3864' }
    ]
  },
  {
    id: 'earthy',
    label: 'Clássicos',
    colors: [
      { id: 'ear_1', name: 'Ocre', hex: '#ca8a04' },
      { id: 'ear_2', name: 'Oliva', hex: '#65a30d' },
      { id: 'ear_3', name: 'Petróleo', hex: '#0f766e' },
      { id: 'ear_4', name: 'Terracota', hex: '#c2410c' },
      { id: 'ear_5', name: 'Vinho', hex: '#9f1239' },
      { id: 'ear_6', name: 'Ameixa', hex: '#6d28d9' },
      { id: 'ear_7', name: 'Grafite', hex: '#475569' }
    ]
  },
  {
    id: 'ocean',
    label: 'Oceano & Botânico',
    colors: [
      { id: 'ocn_1', name: 'Turquesa', hex: '#14b8a6' },
      { id: 'ocn_2', name: 'Esmeralda', hex: '#10b981' },
      { id: 'ocn_3', name: 'Cobalto', hex: '#2563eb' },
      { id: 'ocn_4', name: 'Índigo', hex: '#4f46e5' },
      { id: 'ocn_5', name: 'Água', hex: '#06b6d4' },
      { id: 'ocn_6', name: 'Musgo', hex: '#4d7c0f' },
      { id: 'ocn_7', name: 'Orquídea', hex: '#c026d3' }
    ]
  },
  {
    id: 'contrast',
    label: 'Alto Contraste',
    colors: [
      { id: 'con_1', name: 'Ouro', hex: '#d97706' },
      { id: 'con_2', name: 'Carmim', hex: '#dc2626' },
      { id: 'con_3', name: 'Azul Real', hex: '#1d4ed8' },
      { id: 'con_4', name: 'Verde Forte', hex: '#15803d' },
      { id: 'con_5', name: 'Púrpura', hex: '#7e22ce' },
      { id: 'con_6', name: 'Ciano Escuro', hex: '#0e7490' },
      { id: 'con_7', name: 'Magenta', hex: '#be185d' }
    ]
  }
]);

const ROW_CONFIGS = Object.freeze([
  { id: 'highlight', label: 'Realce' },
  { id: 'underline', label: 'Sublinhado' },
  { id: 'text', label: 'Cor da letra' },
  { id: 'box', label: 'Caixa' }
]);

const penStateListeners = new Set();

function getLetterClassForTool(toolId) {
  if (toolId === 'underline') return 'exg-pm-a-btn--und';
  if (toolId === 'text') return 'exg-pm-a-btn--txt';
  if (toolId === 'box') return 'exg-pm-a-btn--box';
  return 'exg-pm-a-btn--hl';
}

function loadPenPrefs() {
  try {
    const raw = window.localStorage.getItem(PEN_PREFS_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    if (parsed && typeof parsed === 'object') {
      return {
        active: Boolean(parsed.active),
        tool: ['highlight', 'underline', 'text', 'box', 'eraser'].includes(parsed.tool) ? parsed.tool : 'highlight',
        lastMarkTool: ['highlight', 'underline', 'text', 'box'].includes(parsed.lastMarkTool) ? parsed.lastMarkTool : 'highlight',
        colorHex: typeof parsed.colorHex === 'string' && parsed.colorHex ? parsed.colorHex : '#facc15',
        drawMode: parsed.drawMode === 'line' ? 'line' : 'text',
        eraserMode: parsed.eraserMode === 'spot' ? 'spot' : 'stroke',
        dockTool: ['pen', 'pencil', 'highlighter', 'tape', 'eraser', 'lasso', 'precision', 'laser']
          .includes(parsed.dockTool) ? parsed.dockTool : 'pen',
        size: [0.8, 1.2, 1.6].includes(Number(parsed.size)) ? Number(parsed.size) : 1.2,
        precisionMode: parsed.precisionMode === 'arrow' ? 'arrow' : 'shape',
        palettesByRow: {
          highlight: (parsed.palettesByRow && parsed.palettesByRow.highlight) || 'standard',
          underline: (parsed.palettesByRow && parsed.palettesByRow.underline) || 'standard',
          text: (parsed.palettesByRow && parsed.palettesByRow.text) || 'standard',
          box: (parsed.palettesByRow && parsed.palettesByRow.box) || 'standard'
        }
      };
    }
  } catch (err) { /* noop */ }
  return {
    active: false,
    tool: 'highlight',
    lastMarkTool: 'highlight',
    colorHex: '#facc15',
    drawMode: 'text',
    eraserMode: 'stroke',
    dockTool: 'pen',
    size: 1.2,
    precisionMode: 'shape',
    palettesByRow: {
      highlight: 'standard',
      underline: 'standard',
      text: 'standard',
      box: 'standard'
    }
  };
}

let penState = loadPenPrefs();

function savePenPrefs() {
  try {
    window.localStorage.setItem(PEN_PREFS_KEY, JSON.stringify(penState));
  } catch (err) { /* noop */ }
}

function notifyPenStateChanged() {
  savePenPrefs();
  const snap = getPenMarkupState();
  for (const fn of penStateListeners) {
    try { fn(snap); } catch (err) { /* noop */ }
  }
}

export function getPenMarkupState() {
  return {
    ...penState,
    palettesByRow: { ...penState.palettesByRow }
  };
}

export function subscribePenMarkupState(fn) {
  if (typeof fn !== 'function') return () => {};
  penStateListeners.add(fn);
  return () => penStateListeners.delete(fn);
}

export function setPenMarkupTool(partial = {}) {
  if (!partial || typeof partial !== 'object') return getPenMarkupState();
  if (typeof partial.active === 'boolean') penState.active = partial.active;
  if (['highlight', 'underline', 'text', 'box', 'eraser'].includes(partial.tool)) {
    penState.tool = partial.tool;
    if (partial.tool !== 'eraser') {
      penState.lastMarkTool = partial.tool;
    }
  }
  if (typeof partial.colorHex === 'string' && partial.colorHex.trim()) {
    penState.colorHex = partial.colorHex.trim();
  }
  if (partial.drawMode === 'text' || partial.drawMode === 'line') {
    penState.drawMode = partial.drawMode;
  }
  if (partial.eraserMode === 'stroke' || partial.eraserMode === 'spot') {
    penState.eraserMode = partial.eraserMode;
  }
  if (['pen', 'pencil', 'highlighter', 'tape', 'eraser', 'lasso', 'precision', 'laser']
    .includes(partial.dockTool)) {
    penState.dockTool = partial.dockTool;
  }
  if (Number(partial.size) >= 0.4 && Number(partial.size) <= 4) {
    penState.size = Number(partial.size);
  }
  if (partial.precisionMode === 'shape' || partial.precisionMode === 'arrow') {
    penState.precisionMode = partial.precisionMode;
  }
  if (partial.palettesByRow && typeof partial.palettesByRow === 'object') {
    penState.palettesByRow = { ...penState.palettesByRow, ...partial.palettesByRow };
  }
  notifyPenStateChanged();
  return getPenMarkupState();
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function hexToRgba(hex, alpha = 0.36) {
  const clean = String(hex || '').replace('#', '').trim();
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return `rgba(250, 204, 21, ${alpha})`;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function genId(prefix = 'pmk') {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

function loadPenTextMarksMap() {
  try {
    const raw = window.localStorage.getItem(PEN_TEXT_MARKS_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch (err) {
    return {};
  }
}

function savePenTextMarksMap(map) {
  try {
    window.localStorage.setItem(PEN_TEXT_MARKS_KEY, JSON.stringify(map));
  } catch (err) { /* noop */ }
}

export function getPenTextMarksForTarget(targetKey) {
  if (!targetKey) return [];
  const map = loadPenTextMarksMap();
  const list = map[targetKey];
  return Array.isArray(list) ? list : [];
}

function addPenTextMark({ targetKey, startOffset, endOffset, quote = '', layer, hex }) {
  if (!targetKey || endOffset <= startOffset || !layer || !hex) return null;
  const map = loadPenTextMarksMap();
  const list = Array.isArray(map[targetKey]) ? map[targetKey].slice() : [];
  const rec = {
    id: genId('ptm'),
    targetKey,
    startOffset: Math.max(0, Math.trunc(startOffset)),
    endOffset: Math.max(0, Math.trunc(endOffset)),
    quote: String(quote || '').slice(0, 240),
    layer,
    hex,
    updatedAt: Date.now()
  };
  list.push(rec);
  map[targetKey] = list;
  savePenTextMarksMap(map);
  return rec;
}

function erasePenTextMarksAt(targetKey, startOff, endOff, mode = 'stroke') {
  if (!targetKey) return 0;
  const map = loadPenTextMarksMap();
  const list = Array.isArray(map[targetKey]) ? map[targetKey] : [];
  if (!list.length) return 0;

  let changed = 0;
  const nextList = [];

  for (const m of list) {
    const overlaps = m.endOffset > startOff && m.startOffset < endOff;
    if (!overlaps) {
      nextList.push(m);
      continue;
    }
    changed++;
    if (mode === 'spot') {
      if (m.startOffset < startOff) {
        nextList.push({ ...m, id: genId('ptm'), endOffset: startOff, updatedAt: Date.now() });
      }
      if (m.endOffset > endOff) {
        nextList.push({ ...m, id: genId('ptm'), startOffset: endOff, updatedAt: Date.now() });
      }
    }
  }

  if (changed > 0) {
    if (nextList.length) map[targetKey] = nextList;
    else delete map[targetKey];
    savePenTextMarksMap(map);
  }
  return changed;
}

function loadFreeStrokesMap() {
  try {
    const raw = window.localStorage.getItem(PEN_FREE_STROKES_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch (err) {
    return {};
  }
}

function saveFreeStrokesMap(map) {
  try {
    window.localStorage.setItem(PEN_FREE_STROKES_KEY, JSON.stringify(map));
  } catch (err) { /* noop */ }
}

export function getFreeStrokesForCanvas(canvasKey) {
  if (!canvasKey) return [];
  const map = loadFreeStrokesMap();
  const list = map[canvasKey];
  return Array.isArray(list) ? list : [];
}

function addFreeStroke(canvasKey, stroke) {
  if (!canvasKey || !stroke) return null;
  const map = loadFreeStrokesMap();
  const list = Array.isArray(map[canvasKey]) ? map[canvasKey].slice() : [];
  const rec = {
    id: genId('pfs'),
    ...stroke,
    updatedAt: Date.now()
  };
  list.push(rec);
  map[canvasKey] = list;
  saveFreeStrokesMap(map);
  return rec;
}

function distPointToSegment(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = (dx * dx) + (dy * dy);
  if (lenSq <= 0.000001) return { dist: Math.hypot(px - x1, py - y1), t: 0 };
  let t = ((px - x1) * dx + (py - y1) * dy) / lenSq;
  t = Math.max(0, Math.min(1, t));
  const projX = x1 + (t * dx);
  const projY = y1 + (t * dy);
  return { dist: Math.hypot(px - projX, py - projY), t };
}

function eraseFreeStrokesAtPoint(canvasKey, px, py, hostW, hostH, mode = 'stroke') {
  if (!canvasKey || hostW <= 0 || hostH <= 0) return 0;
  const map = loadFreeStrokesMap();
  const list = Array.isArray(map[canvasKey]) ? map[canvasKey] : [];
  if (!list.length) return 0;

  const hitRadiusPx = 18;
  const cutHalfPx = 14;
  let changed = 0;
  const nextList = [];

  for (const s of list) {
    if (Array.isArray(s.points) && s.points.length) {
      const pxPts = s.points.map((pt) => ({ x: pt.x * hostW, y: pt.y * hostH, pressure: pt.pressure }));
      if (!strokeHitTest({ points: pxPts }, { x: px, y: py }, hitRadiusPx + 8)) {
        nextList.push(s);
        continue;
      }
      changed++;
      if (mode === 'spot') {
        const parts = eraseStrokeByArea([{ ...s, points: pxPts }], { x: px, y: py }, cutHalfPx);
        parts.forEach((part) => {
          const pts = part.points.map((pt) => ({
            x: pt.x / hostW, y: pt.y / hostH, pressure: pt.pressure
          }));
          nextList.push({
            ...part, id: genId('pfs'), points: pts,
            x1: pts[0].x, y1: pts[0].y,
            x2: pts[pts.length - 1].x, y2: pts[pts.length - 1].y
          });
        });
      }
      continue;
    }
    const x1 = s.x1 * hostW;
    const y1 = s.y1 * hostH;
    const x2 = s.x2 * hostW;
    const y2 = s.y2 * hostH;

    if (s.tool === 'box') {
      const left = Math.min(x1, x2);
      const right = Math.max(x1, x2);
      const top = Math.min(y1, y2);
      const bottom = Math.max(y1, y2);
      const nearTop = distPointToSegment(px, py, left, top, right, top).dist <= hitRadiusPx;
      const nearBot = distPointToSegment(px, py, left, bottom, right, bottom).dist <= hitRadiusPx;
      const nearL = distPointToSegment(px, py, left, top, left, bottom).dist <= hitRadiusPx;
      const nearR = distPointToSegment(px, py, right, top, right, bottom).dist <= hitRadiusPx;
      const inside = px >= left && px <= right && py >= top && py <= bottom;
      if (nearTop || nearBot || nearL || nearR || (mode === 'stroke' && inside)) {
        changed++;
        continue;
      }
      nextList.push(s);
      continue;
    }

    const { dist, t } = distPointToSegment(px, py, x1, y1, x2, y2);
    const tol = s.tool === 'highlight' ? hitRadiusPx + 6 : hitRadiusPx;
    if (dist > tol) {
      nextList.push(s);
      continue;
    }

    changed++;
    if (mode === 'spot') {
      const segLen = Math.hypot(x2 - x1, y2 - y1);
      if (segLen > cutHalfPx * 2.4) {
        const dt = cutHalfPx / segLen;
        const tA = t - dt;
        const tB = t + dt;
        if (tA > 0.04) {
          nextList.push({
            ...s,
            id: genId('pfs'),
            x2: (x1 + (x2 - x1) * tA) / hostW,
            y2: (y1 + (y2 - y1) * tA) / hostH
          });
        }
        if (tB < 0.96) {
          nextList.push({
            ...s,
            id: genId('pfs'),
            x1: (x1 + (x2 - x1) * tB) / hostW,
            y1: (y1 + (y2 - y1) * tB) / hostH
          });
        }
      }
    }
  }

  if (changed > 0) {
    if (nextList.length) map[canvasKey] = nextList;
    else delete map[canvasKey];
    saveFreeStrokesMap(map);
  }
  return changed;
}

export function ensureExegesisPenMarkupStyles() {
  if (typeof document === 'undefined') return;
  let st = document.getElementById('exg-pen-markup-styles');
  if (!st) {
    st = document.createElement('style');
    st.id = 'exg-pen-markup-styles';
    document.head.appendChild(st);
  }

  st.textContent = `
    .exg-pm-wrap {
      display: flex;
      flex-direction: column;
      gap: 10px;
      padding: 6px 0 4px;
    }
    .exg-pm-row {
      display: flex;
      align-items: center;
      gap: 6px;
      width: 100%;
    }
    .exg-pm-pal-sel {
      width: 96px;
      min-width: 88px;
      height: 34px;
      padding: 0 5px;
      border-radius: 8px;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.18));
      background: var(--bg-app, #f5f1e8);
      color: var(--text-main, #1f2328);
      font-family: inherit;
      font-size: 12px;
      font-weight: 700;
      flex-shrink: 0;
      box-sizing: border-box;
    }
    .exg-pm-letters {
      flex: 1 1 auto;
      display: grid;
      grid-template-columns: repeat(7, minmax(0, 1fr));
      gap: 4px;
    }
    .exg-pm-a-btn {
      height: 34px;
      min-width: 0;
      padding: 0;
      border-radius: 7px;
      border: 1.5px solid transparent;
      background: transparent;
      color: var(--text-main, #1f2328);
      font-family: var(--reader-font-family, Georgia, serif);
      font-size: 16px;
      font-weight: 800;
      line-height: 1;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
      box-sizing: border-box;
      transition: transform 0.1s ease, box-shadow 0.12s ease;
    }
    .exg-pm-a-btn:active {
      transform: scale(0.93);
    }
    .exg-pm-a-btn.is-active {
      box-shadow: 0 0 0 2px var(--accent, #274c77);
      border-color: var(--accent, #274c77) !important;
    }
    .exg-pm-a-btn--hl > span {
      padding: 2px 6px;
      border-radius: 4px;
      color: var(--text-main, #1f2328);
      background: var(--pm-hl-bg);
    }
    .exg-pm-a-btn--und > span {
      padding: 0 3px 1px;
      color: var(--text-main, #1f2328);
      border-bottom: 3px solid var(--pm-col);
    }
    .exg-pm-a-btn--txt > span {
      color: var(--pm-col);
    }
    .exg-pm-a-btn--box > span {
      padding: 1px 5px;
      border-radius: 4px;
      color: var(--text-main, #1f2328);
      border: 2px solid var(--pm-col);
    }
    .exg-pm-ctrl-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      flex-wrap: wrap;
      padding-top: 6px;
      border-top: 1px solid var(--border, rgba(31, 35, 40, 0.12));
    }
    .exg-pm-ctrl-label {
      font-size: 12.2px;
      font-weight: 700;
      color: var(--text-muted, #5a616a);
    }
    .exg-pm-hint {
      font-size: 12px;
      line-height: 1.4;
      color: var(--text-muted, #5a616a);
      background: var(--bg-app, #f5f1e8);
      border: 1px solid var(--border, rgba(31, 35, 40, 0.12));
      border-radius: 8px;
      padding: 7px 9px;
    }
    .exg-pen-svg-layer {
      position: absolute;
      inset: 0;
      width: 100%;
      height: 100%;
      pointer-events: none;
      z-index: 5;
      overflow: visible;
    }
    .exg-pen-live-preview {
      position: absolute;
      inset: 0;
      width: 100%;
      height: 100%;
      pointer-events: none;
      z-index: 8;
      overflow: visible;
    }
    .exg-pen-status-pill {
      position: fixed;
      right: 10px;
      bottom: calc(12px + env(safe-area-inset-bottom, 0px));
      z-index: 1490;
      max-width: calc(100vw - 20px);
      display: inline-flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 5px;
      padding: 5px 8px;
      border-radius: 14px;
      border: 1.5px solid var(--accent, #274c77);
      background: var(--bg-surface, #ffffff);
      color: var(--text-main, #1f2328);
      box-shadow: 0 8px 24px rgba(0, 0, 0, 0.22);
      font-family: var(--font-ui, system-ui, sans-serif);
      font-size: 12px;
      font-weight: 700;
    }
    .exg-pen-status-pill.hidden,
    .exg-pen-picker-pop.hidden {
      display: none !important;
    }
    .exg-pen-a-trigger {
      min-height: 30px;
      padding: 2px 7px 2px 6px;
      border-radius: 8px;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.2));
      background: var(--bg-app, #f5f1e8);
      color: var(--text-main, #1f2328);
      display: inline-flex;
      align-items: center;
      gap: 4px;
      cursor: pointer;
    }
    .exg-pen-a-trigger.is-open {
      border-color: var(--accent, #274c77);
      box-shadow: 0 0 0 1.5px var(--accent-soft, rgba(39, 76, 119, 0.2));
    }
    .exg-pen-a-glyph {
      font-family: var(--reader-font-family, Georgia, serif);
      font-size: 15px;
      font-weight: 800;
      line-height: 1;
      display: inline-flex;
      align-items: center;
      justify-content: center;
    }
    .exg-pen-a-caret {
      font-size: 10px;
      opacity: 0.72;
      line-height: 1;
    }
    .exg-pen-picker-pop {
      position: fixed;
      right: 10px;
      bottom: calc(58px + env(safe-area-inset-bottom, 0px));
      z-index: 1495;
      padding: 8px 10px;
      border-radius: 12px;
      border: 1.5px solid var(--accent, #274c77);
      background: var(--bg-surface, #ffffff);
      color: var(--text-main, #1f2328);
      box-shadow: 0 12px 30px rgba(0, 0, 0, 0.28);
      display: flex;
      flex-direction: column;
      gap: 8px;
      min-width: 196px;
      max-width: calc(100vw - 20px);
    }
    .exg-pen-picker-a-row {
      display: grid;
      grid-template-columns: repeat(4, minmax(0, 1fr));
      gap: 6px;
    }
    .exg-pen-picker-colors {
      display: grid;
      grid-template-columns: repeat(7, minmax(0, 1fr));
      gap: 6px;
      padding-top: 6px;
      border-top: 1px solid var(--border, rgba(31, 35, 40, 0.12));
    }
    .exg-pen-swatch-btn {
      width: 22px;
      height: 22px;
      margin: 0 auto;
      border-radius: 999px;
      border: 2px solid transparent;
      cursor: pointer;
      padding: 0;
      box-sizing: border-box;
    }
    .exg-pen-swatch-btn.is-active {
      border-color: var(--text-main, #1f2328);
      box-shadow: 0 0 0 2px var(--accent, #274c77);
    }
    .exg-pen-pill-select {
      min-height: 30px;
      padding: 0 6px;
      border-radius: 8px;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.2));
      background: var(--bg-app, #f5f1e8);
      color: var(--text-main, #1f2328);
      font-family: inherit;
      font-size: 12px;
      font-weight: 700;
    }
    .exg-pen-pill-btn {
      min-height: 30px;
      padding: 0 8px;
      border-radius: 8px;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.2));
      background: var(--bg-app, #f5f1e8);
      color: var(--text-main, #1f2328);
      font-family: inherit;
      font-size: 12px;
      font-weight: 700;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      justify-content: center;
    }
    .exg-pen-pill-btn--icon {
      min-width: 32px;
      padding: 0 6px;
    }
    .exg-pen-pill-btn:disabled {
      opacity: 0.45;
      cursor: default;
    }
    .exg-pen-pill-btn.is-active {
      background: var(--accent, #274c77);
      border-color: var(--accent, #274c77);
      color: var(--accent-text, #ffffff);
    }
  `;
}

export function renderExegesisMarkupMenuSection(hostEl, { onChanged = () => {} } = {}) {
  if (!hostEl) return;
  ensureExegesisPenMarkupStyles();

  const st = getPenMarkupState();

  const buildRowHtml = (row) => {
    const palId = st.palettesByRow[row.id] || 'standard';
    const pal = EXEGESIS_COLOR_PALETTES.find((p) => p.id === palId) || EXEGESIS_COLOR_PALETTES[0];
    const letterCls = getLetterClassForTool(row.id);

    return `
      <div class="exg-pm-row">
        <select class="exg-pm-pal-sel" data-pm-pal-row="${row.id}" aria-label="Paleta de ${escapeHtml(row.label)}" title="${escapeHtml(row.label)} — escolher paleta de 7 cores">
          ${EXEGESIS_COLOR_PALETTES.map((p) => `
            <option value="${p.id}"${p.id === pal.id ? ' selected' : ''}>${escapeHtml(p.label)}</option>
          `).join('')}
        </select>
        <div class="exg-pm-letters">
          ${pal.colors.map((c) => {
            const isAct = st.active && st.tool === row.id && st.colorHex.toLowerCase() === c.hex.toLowerCase();
            const styleStr = `--pm-col:${c.hex};--pm-hl-bg:${hexToRgba(c.hex, 0.42)};`;
            return `
              <button
                type="button"
                class="exg-pm-a-btn ${letterCls}${isAct ? ' is-active' : ''}"
                style="${styleStr}"
                data-pm-pick-tool="${row.id}"
                data-pm-pick-hex="${c.hex}"
                title="${escapeHtml(row.label)} — ${escapeHtml(c.name)}"
                aria-label="${escapeHtml(row.label)} ${escapeHtml(c.name)}"
              ><span>A</span></button>
            `;
          }).join('')}
        </div>
      </div>
    `;
  };

  hostEl.innerHTML = `
    <div class="exg-pm-wrap">
      ${ROW_CONFIGS.map(buildRowHtml).join('')}

      <div class="exg-pm-ctrl-row">
        <span class="exg-pm-ctrl-label">Traço da caneta</span>
        <div class="ms-ov-seg">
          <button type="button" class="ms-ov-pill${st.drawMode === 'text' ? ' is-active' : ''}" data-pm-draw-mode="text">Seguir texto</button>
          <button type="button" class="ms-ov-pill${st.drawMode === 'line' ? ' is-active' : ''}" data-pm-draw-mode="line">Linha reta livre</button>
        </div>
      </div>

      <div class="exg-pm-ctrl-row">
        <span class="exg-pm-ctrl-label">Borracha (Caneta)</span>
        <div class="ms-ov-seg">
          <button type="button" class="ms-ov-pill${st.active && st.tool === 'eraser' && st.eraserMode === 'stroke' ? ' is-active' : ''}" data-pm-eraser="stroke">Traço inteiro</button>
          <button type="button" class="ms-ov-pill${st.active && st.tool === 'eraser' && st.eraserMode === 'spot' ? ' is-active' : ''}" data-pm-eraser="spot">Onde tocar</button>
        </div>
      </div>

      <div class="exg-pm-ctrl-row">
        <span class="exg-pm-ctrl-label">${st.active ? 'Caneta ativa no Estudo' : 'Caneta desativada'}</span>
        <button type="button" class="ms-ov-pill${!st.active ? ' is-active' : ''}" id="exg-pm-off">
          ${st.active ? 'Desativar caneta' : 'Desativada'}
        </button>
      </div>

      <div class="exg-pm-hint">
        Responde <strong>somente à caneta</strong>. Segure o <strong>botão da caneta</strong> para apagar continuamente; com o dedo, você rola e seleciona o texto normalmente.
      </div>
    </div>
  `;

  hostEl.querySelectorAll('[data-pm-pal-row]').forEach((sel) => {
    sel.addEventListener('change', (ev) => {
      const rowId = sel.getAttribute('data-pm-pal-row');
      const nextPal = ev.target.value || 'standard';
      setPenMarkupTool({ palettesByRow: { [rowId]: nextPal } });
      renderExegesisMarkupMenuSection(hostEl, { onChanged });
      onChanged();
    });
  });

  hostEl.querySelectorAll('[data-pm-pick-tool]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const tool = btn.getAttribute('data-pm-pick-tool') || 'highlight';
      const hex = btn.getAttribute('data-pm-pick-hex') || '#facc15';
      const cur = getPenMarkupState();
      const sameActive = cur.active && cur.tool === tool && cur.colorHex.toLowerCase() === hex.toLowerCase();
      setPenMarkupTool({
        active: !sameActive,
        tool,
        colorHex: hex
      });
      renderExegesisMarkupMenuSection(hostEl, { onChanged });
      onChanged();
    });
  });

  hostEl.querySelectorAll('[data-pm-draw-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      setPenMarkupTool({ drawMode: btn.getAttribute('data-pm-draw-mode') || 'text' });
      renderExegesisMarkupMenuSection(hostEl, { onChanged });
      onChanged();
    });
  });

  hostEl.querySelectorAll('[data-pm-eraser]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const eMode = btn.getAttribute('data-pm-eraser') || 'stroke';
      const cur = getPenMarkupState();
      const sameActive = cur.active && cur.tool === 'eraser' && cur.eraserMode === eMode;
      setPenMarkupTool({
        active: !sameActive,
        tool: 'eraser',
        eraserMode: eMode
      });
      renderExegesisMarkupMenuSection(hostEl, { onChanged });
      onChanged();
    });
  });

  hostEl.querySelector('#exg-pm-off')?.addEventListener('click', () => {
    setPenMarkupTool({ active: false });
    renderExegesisMarkupMenuSection(hostEl, { onChanged });
    onChanged();
  });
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
    // Segue para hit-test geométrico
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
    } catch (err) { /* noop */ }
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
    } catch (err) { /* noop */ }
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
  return e > s ? { start: s, end: e } : { start: idx, end: idx + 1 };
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
  } catch (err) { /* noop */ }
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
  let hlHex = '';
  let txtHex = '';
  let boxHex = '';
  let undHex = '';
  const ids = [];

  for (const m of ordered) {
    if (!m) continue;
    if (m.id) ids.push(m.id);

    if (m.hex && m.layer) {
      if (m.layer === 'highlight') { hlHex = m.hex; hl = ''; }
      else if (m.layer === 'underline') { undHex = m.hex; und = ''; }
      else if (m.layer === 'text') { txtHex = m.hex; txt = ''; }
      else if (m.layer === 'box') { boxHex = m.hex; box = ''; boxMark = m; }
      continue;
    }

    const st = normalizeMarkStyles(m.styles);
    const isHex = (v) => typeof v === 'string' && v.startsWith('#');
    if (st.highlightColor) {
      if (isHex(st.highlightColor)) { hlHex = st.highlightColor; hl = ''; }
      else { hl = st.highlightColor; hlHex = ''; }
    }
    if (st.textColor) {
      if (isHex(st.textColor)) { txtHex = st.textColor; txt = ''; }
      else { txt = st.textColor; txtHex = ''; }
    }
    if (st.boxColor) {
      if (isHex(st.boxColor)) { boxHex = st.boxColor; box = ''; }
      else { box = st.boxColor; boxHex = ''; }
      boxSt = st.boxStyle || 'solid';
      boxMark = m;
    }
    if (st.underlineColor) {
      if (isHex(st.underlineColor)) { undHex = st.underlineColor; und = ''; }
      else { und = st.underlineColor; undHex = ''; }
      undSt = st.underlineStyle || 'solid';
    }
  }

  return {
    hl, txt, box, boxSt, und, undSt,
    hlHex, txtHex, boxHex, undHex,
    boxStart: Boolean(boxMark && segStart <= boxMark.startOffset),
    boxEnd: Boolean(boxMark && segEnd >= boxMark.endOffset),
    ids
  };
}

export function applyExegesisMarksToElement(rootEl, legacyMarks = []) {
  if (!rootEl) return 0;
  unwrapExegesisMarks(rootEl);

  const targetKey = rootEl.getAttribute('data-exg-target-key') || '';
  const penMarks = targetKey ? getPenTextMarksForTarget(targetKey) : [];

  const validLegacy = (Array.isArray(legacyMarks) ? legacyMarks : []).filter((m) => (
    m && Number(m.endOffset) > Number(m.startOffset) && hasAnyMarkStyle(m.styles)
  ));
  const validPen = penMarks.filter((m) => (
    m && Number(m.endOffset) > Number(m.startOffset) && m.layer && m.hex
  ));

  const allMarks = [...validLegacy, ...validPen];
  if (!allMarks.length) return 0;

  const { nodes } = collectValidTextNodes(rootEl);
  if (!nodes.length) return 0;

  let wrappedCount = 0;

  for (let i = 0; i < nodes.length; i++) {
    const entry = nodes[i];
    const overlapping = allMarks.filter((m) => m.endOffset > entry.start && m.startOffset < entry.end);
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

      if (merged.hlHex) {
        span.style.backgroundColor = hexToRgba(merged.hlHex, 0.36);
        span.style.borderRadius = '3px';
      }
      if (merged.txtHex) {
        span.style.color = merged.txtHex;
      }
      if (merged.undHex) {
        span.style.textDecorationLine = 'underline';
        span.style.textDecorationColor = merged.undHex;
        span.style.textDecorationThickness = '2.5px';
        span.style.textUnderlineOffset = '3px';
      }
      if (merged.boxHex) {
        span.style.borderTop = `2px solid ${merged.boxHex}`;
        span.style.borderBottom = `2px solid ${merged.boxHex}`;
        if (merged.boxStart) {
          span.style.borderLeft = `2px solid ${merged.boxHex}`;
          span.style.borderTopLeftRadius = '4px';
          span.style.borderBottomLeftRadius = '4px';
          span.style.paddingLeft = '2px';
        }
        if (merged.boxEnd) {
          span.style.borderRight = `2px solid ${merged.boxHex}`;
          span.style.borderTopRightRadius = '4px';
          span.style.borderBottomRightRadius = '4px';
          span.style.paddingRight = '2px';
        }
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

function buildSvgStrokeElement(stroke) {
  const ns = 'http://www.w3.org/2000/svg';
  const x1Pct = `${(stroke.x1 * 100).toFixed(3)}%`;
  const y1Pct = `${(stroke.y1 * 100).toFixed(3)}%`;
  const x2Pct = `${(stroke.x2 * 100).toFixed(3)}%`;
  const y2Pct = `${(stroke.y2 * 100).toFixed(3)}%`;

  if (stroke.tool === 'box') {
    const rect = document.createElementNS(ns, 'rect');
    const left = Math.min(stroke.x1, stroke.x2);
    const top = Math.min(stroke.y1, stroke.y2);
    const w = Math.max(0.006, Math.abs(stroke.x2 - stroke.x1));
    const h = Math.max(0.008, Math.abs(stroke.y2 - stroke.y1));
    rect.setAttribute('x', `${(left * 100).toFixed(3)}%`);
    rect.setAttribute('y', `${(top * 100).toFixed(3)}%`);
    rect.setAttribute('width', `${(w * 100).toFixed(3)}%`);
    rect.setAttribute('height', `${(h * 100).toFixed(3)}%`);
    rect.setAttribute('rx', '4');
    rect.setAttribute('fill', 'none');
    rect.setAttribute('stroke', stroke.hex);
    rect.setAttribute('stroke-width', '2.5');
    return rect;
  }

  const line = document.createElementNS(ns, 'line');
  line.setAttribute('x1', x1Pct);
  line.setAttribute('y1', y1Pct);
  line.setAttribute('x2', x2Pct);
  line.setAttribute('y2', y2Pct);
  line.setAttribute('stroke-linecap', 'round');

  if (stroke.tool === 'highlight') {
    line.setAttribute('stroke', stroke.hex);
    line.setAttribute('stroke-opacity', '0.38');
    line.setAttribute('stroke-width', '18');
  } else if (stroke.tool === 'underline') {
    line.setAttribute('stroke', stroke.hex);
    line.setAttribute('stroke-opacity', '0.94');
    line.setAttribute('stroke-width', '3');
  } else {
    line.setAttribute('stroke', stroke.hex);
    line.setAttribute('stroke-opacity', '0.9');
    line.setAttribute('stroke-width', '4.5');
  }
  return line;
}

export function renderFreehandStrokesForContainer(hostEl, canvasKey = '') {
  if (!hostEl) return 0;
  const key = canvasKey || hostEl.getAttribute('data-exg-canvas-key') || '';
  if (!key) return 0;

  if (window.getComputedStyle(hostEl).position === 'static') {
    hostEl.style.position = 'relative';
  }

  let svg = hostEl.querySelector(':scope > svg.exg-pen-svg-layer');
  const strokes = getFreeStrokesForCanvas(key);

  if (!strokes.length) {
    if (svg) svg.remove();
    hostEl.querySelector(':scope > canvas.exg-pen-canvas-layer')?.remove();
    return 0;
  }

  if (!svg) {
    svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('class', 'exg-pen-svg-layer');
    svg.setAttribute('aria-hidden', 'true');
    hostEl.appendChild(svg);
  }
  svg.innerHTML = '';

  const rich = [];
  for (const s of strokes) {
    if (Array.isArray(s.points) && s.points.length) rich.push(s);
    else svg.appendChild(buildSvgStrokeElement(s));
  }
  // CAN-5: traços ricos (caneta/lápis/marca-texto/fita/precisão) em canvas
  let canvas = hostEl.querySelector(':scope > canvas.exg-pen-canvas-layer');
  if (!rich.length) {
    if (canvas) canvas.remove();
    return strokes.length;
  }
  if (!canvas) {
    canvas = document.createElement('canvas');
    canvas.className = 'exg-pen-canvas-layer';
    canvas.setAttribute('aria-hidden', 'true');
    canvas.style.cssText = 'position:absolute;inset:0;pointer-events:none;z-index:6;';
    hostEl.appendChild(canvas);
  }
  const w = Math.max(1, hostEl.scrollWidth || hostEl.clientWidth || 300);
  const h = Math.max(1, hostEl.scrollHeight || hostEl.clientHeight || 300);
  canvas.width = w;
  canvas.height = h;
  canvas.style.width = `${w}px`;
  canvas.style.height = `${h}px`;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, w, h);
  for (const s of rich) {
    drawRichStroke(ctx, {
      ...s,
      points: s.points.map((pt) => ({ x: pt.x * w, y: pt.y * h, pressure: pt.pressure }))
    }, { scale: 3.3 });
  }
  return strokes.length;
}

export function extractPdfSelectionRects(range, textLayerEl) {
  if (!range || !textLayerEl) return [];
  const layerRect = textLayerEl.getBoundingClientRect();
  if (!layerRect || layerRect.width < 20 || layerRect.height < 20) return [];
  const rawRects = Array.from(range.getClientRects ? range.getClientRects() : []);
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
  return norm;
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
        hl.style.cssText = `left:${leftPct};top:${topPct};width:${widthPct};height:${heightPct};`;
        frag.appendChild(hl);
      }
      count++;
    }
  }
  layerEl.appendChild(frag);
  return count;
}

export function readSelectionInsideExegesis() {
  return null;
}


export function createExegesisMarkupController({
  scopeEl,
  onMarksChanged = () => {},
  onToast = () => {}
} = {}) {
  if (!scopeEl) return { destroy() {}, hide() {}, refreshFreehand() {} };

  ensureExegesisPenMarkupStyles();

  let destroyed = false;
  let activePenPointerId = null;
  let penSession = null;
  let livePreviewSvg = null;
  let lockedScrollEl = null;
  let barrelEraserActive = false;

  const undoStack = [];

  function pushUndoSnapshot() {
    undoStack.push({
      textMap: JSON.stringify(loadPenTextMarksMap()),
      strokesMap: JSON.stringify(loadFreeStrokesMap())
    });
    while (undoStack.length > MAX_UNDO_STEPS) {
      undoStack.shift();
    }
  }

  function performUndo() {
    if (!undoStack.length) return;
    const snap = undoStack.pop();
    try {
      savePenTextMarksMap(JSON.parse(snap.textMap || '{}'));
      saveFreeStrokesMap(JSON.parse(snap.strokesMap || '{}'));
    } catch (err) { /* noop */ }
    repaintAllInScope();
    renderStatusPill();
    onMarksChanged('');
    onToast('Ação desfeita.');
  }

  function repaintAllInScope() {
    if (destroyed) return;
    scopeEl.querySelectorAll('.exg-markup-root').forEach((el) => {
      applyExegesisMarksToElement(el);
    });
    scopeEl.querySelectorAll('[data-exg-canvas-key]').forEach((host) => {
      renderFreehandStrokesForContainer(host);
    });
  }

  // CAN-5: barra unificada de canetas no lugar da pílula antiga.
  // Camada de marcação (realce/sublinhado/cor da letra/caixa) e
  // Seguir texto/Livre ficam nos controles extras da barra.
  const dockHost = document.createElement('div');
  dockHost.setAttribute('data-bref-skip', '1');
  dockHost.setAttribute('data-ai-no-translate', '1');
  dockHost.style.cssText = 'position:fixed;inset:0;z-index:1490;pointer-events:none;display:none;';
  document.body.appendChild(dockHost);
  let dock = null;
  let laserCanvas = null;
  let laser = null;
  let lassoSelection = null;

  const selBar = document.createElement('div');
  selBar.setAttribute('data-bref-skip', '1');
  selBar.style.cssText = 'position:fixed;left:50%;transform:translateX(-50%);bottom:170px;'
    + 'z-index:1496;display:none;gap:8px;align-items:center;background:#26282c;color:#fff;'
    + 'border-radius:999px;padding:8px 14px;font-size:13px;font-weight:700;'
    + 'box-shadow:0 10px 28px rgba(0,0,0,.35);';
  document.body.appendChild(selBar);

  function renderSelBar() {
    if (!lassoSelection || (!lassoSelection.strokeIds.size && !lassoSelection.markIds.size)) {
      selBar.style.display = 'none';
      selBar.innerHTML = '';
      return;
    }
    const total = lassoSelection.strokeIds.size + lassoSelection.markIds.size;
    selBar.innerHTML = `<span>${total} ${total === 1 ? 'selecionado' : 'selecionados'}</span>
      <button type="button" data-sel="recolor" style="border:0;border-radius:999px;padding:7px 12px;min-height:36px;font-weight:700;cursor:pointer;">Recolorir</button>
      <button type="button" data-sel="delete" style="border:0;border-radius:999px;padding:7px 12px;min-height:36px;font-weight:700;cursor:pointer;">Apagar</button>
      <button type="button" data-sel="clear" style="border:0;border-radius:999px;padding:7px 12px;min-height:36px;font-weight:700;cursor:pointer;">Cancelar</button>`;
    selBar.style.display = 'flex';
    selBar.querySelectorAll('[data-sel]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const act = btn.getAttribute('data-sel');
        if (act === 'clear') { lassoSelection = null; renderSelBar(); return; }
        pushUndoSnapshot();
        const hex = getPenMarkupState().colorHex;
        const sMap = loadFreeStrokesMap();
        Object.keys(sMap).forEach((key) => {
          sMap[key] = (sMap[key] || []).filter((st) => {
            if (!lassoSelection.strokeIds.has(st.id)) return true;
            if (act === 'recolor') st.hex = hex;
            return act === 'recolor';
          });
          if (!sMap[key].length) delete sMap[key];
        });
        saveFreeStrokesMap(sMap);
        const tMap = loadPenTextMarksMap();
        Object.keys(tMap).forEach((key) => {
          tMap[key] = (tMap[key] || []).filter((m) => {
            if (!lassoSelection.markIds.has(m.id)) return true;
            if (act === 'recolor') m.hex = hex;
            return act === 'recolor';
          });
          if (!tMap[key].length) delete tMap[key];
        });
        savePenTextMarksMap(tMap);
        lassoSelection = null;
        renderSelBar();
        repaintAllInScope();
        onMarksChanged('');
        renderStatusPill();
      });
    });
  }

  function dockStateFromPen(st) {
    return {
      tool: barrelEraserActive ? 'eraser' : (st.dockTool || 'pen'),
      color: st.colorHex || '#facc15',
      size: st.size || 1.2,
      eraserMode: st.eraserMode === 'spot' ? 'area' : 'stroke',
      precisionMode: st.precisionMode || 'shape'
    };
  }

  function extraControlsHtml(st) {
    const layerBtn = (id, label) => `<button type="button" data-dock-action="layer:${id}"
      title="${label}" aria-label="${label}"
      style="border:0;background:transparent;color:#e8eaed;font-size:12px;font-weight:700;
      padding:6px 7px;border-radius:999px;cursor:pointer;${st.tool === id ? 'background:rgba(29,140,248,.35);' : ''}">${label}</button>`;
    return `<div style="display:flex;align-items:center;gap:2px;flex-wrap:wrap;justify-content:center;">
      ${layerBtn('highlight', 'Realce')}${layerBtn('underline', 'Sublinhado')}
      ${layerBtn('text', 'Cor da letra')}${layerBtn('box', 'Caixa')}
      <button type="button" data-dock-action="mode" title="Alternar Seguir texto / Livre"
        style="border:0;background:rgba(255,255,255,.12);color:#fff;font-size:12px;font-weight:700;
        padding:6px 10px;border-radius:999px;cursor:pointer;">${st.drawMode === 'line' ? 'Livre' : 'Seguir texto'}</button>
      <button type="button" data-dock-action="undo" title="Desfazer"
        style="border:0;background:transparent;color:#e8eaed;font-size:12px;font-weight:700;
        padding:6px 8px;border-radius:999px;cursor:pointer;">&#8630; Desfazer</button>
      <button type="button" data-dock-action="close" title="Fechar" aria-label="Fechar"
        style="border:0;background:transparent;color:#e8eaed;font-size:16px;font-weight:700;
        padding:4px 9px;border-radius:999px;cursor:pointer;">&times;</button>
    </div>`;
  }

  function renderStatusPill() {
    if (destroyed) return;
    const st = getPenMarkupState();
    if (!st.active && !barrelEraserActive) {
      if (dock) { dock.destroy(); dock = null; }
      dockHost.style.display = 'none';
      return;
    }
    dockHost.style.display = 'block';
    if (!dock) {
      dock = mountStylusDock({
        hostEl: dockHost,
        context: 'marcacoes',
        initialState: dockStateFromPen(st),
        extraControlsHtml: extraControlsHtml(st),
        onStateChange: (next) => {
          const cur = getPenMarkupState();
          setPenMarkupTool({
            active: true,
            dockTool: next.tool,
            colorHex: next.color,
            size: next.size,
            eraserMode: next.eraserMode === 'area' ? 'spot' : 'stroke',
            precisionMode: next.precisionMode,
            tool: next.tool === 'eraser' ? 'eraser'
              : next.tool === 'highlighter' ? 'highlight'
                : (cur.lastMarkTool || 'highlight')
          });
        },
        onAction: (action) => {
          if (action === 'close') {
            barrelEraserActive = false;
            setPenMarkupTool({ active: false });
          } else if (action === 'undo') {
            performUndo();
          } else if (action === 'mode') {
            const cur = getPenMarkupState();
            setPenMarkupTool({ drawMode: cur.drawMode === 'line' ? 'text' : 'line' });
            if (dock) { dock.destroy(); dock = null; renderStatusPill(); }
          } else if (action && action.startsWith('layer:')) {
            setPenMarkupTool({ active: true, tool: action.slice(6) });
            if (dock) { dock.destroy(); dock = null; renderStatusPill(); }
          }
        }
      });
      const dockEl = dockHost.querySelector('.gb-dock');
      if (dockEl) dockEl.style.pointerEvents = 'auto';
    } else {
      dock.setState(dockStateFromPen(st));
    }
    dock.setHwEraserHeld(barrelEraserActive);
  }

  function clearLivePreview() {
    if (livePreviewSvg) {
      livePreviewSvg.remove();
      livePreviewSvg = null;
    }
  }

  function unlockScrollEl() {
    if (lockedScrollEl) {
      lockedScrollEl.style.touchAction = '';
      lockedScrollEl = null;
    }
  }

  function getElementsUnderPoint(clientX, clientY) {
    if (typeof document.elementsFromPoint === 'function') {
      return document.elementsFromPoint(clientX, clientY) || [];
    }
    if (typeof document.elementFromPoint === 'function') {
      const el = document.elementFromPoint(clientX, clientY);
      return el ? [el] : [];
    }
    return [];
  }

  function findTargetsUnderPoint(clientX, clientY) {
    const els = getElementsUnderPoint(clientX, clientY);
    let rootEl = null;
    let canvasHost = null;
    let mkSpan = null;

    for (const el of els) {
      if (!el || el.nodeType !== 1 || !scopeEl.contains(el)) continue;
      if (!mkSpan && el.closest) {
        const mk = el.closest('.exg-mk[data-mk-ids]');
        if (mk && scopeEl.contains(mk)) mkSpan = mk;
      }
      if (!rootEl && el.closest) {
        const r = el.closest('.exg-markup-root');
        if (r && scopeEl.contains(r)) rootEl = r;
      }
      if (!canvasHost && el.closest) {
        const c = el.closest('[data-exg-canvas-key], .exg-pdf-page-box, .exg-canvas-inner');
        if (c && scopeEl.contains(c)) canvasHost = c;
      }
      if (rootEl && canvasHost && mkSpan) break;
    }
    return { rootEl, canvasHost, mkSpan };
  }

  function getHostPoint(hostEl, clientX, clientY) {
    const r = hostEl.getBoundingClientRect();
    const w = Math.max(1, hostEl.scrollWidth || r.width);
    const h = Math.max(1, hostEl.scrollHeight || r.height);
    const px = Math.max(0, Math.min(w, (clientX - r.left) + (hostEl.scrollLeft || 0)));
    const py = Math.max(0, Math.min(h, (clientY - r.top) + (hostEl.scrollTop || 0)));
    return { px, py, w, h, nx: px / w, ny: py / h };
  }

  function refreshAllFreehandCanvases() {
    if (destroyed) return;
    scopeEl.querySelectorAll('[data-exg-canvas-key]').forEach((host) => {
      renderFreehandStrokesForContainer(host);
    });
  }

  function applyPenEraseAtPoint(ev, sessionObj = null) {
    const st = getPenMarkupState();
    const eMode = st.eraserMode || 'stroke';
    const { rootEl, canvasHost, mkSpan } = findTargetsUnderPoint(ev.clientX, ev.clientY);
    let erasedSomething = false;

    const ensureUndoRecorded = () => {
      if (sessionObj && !sessionObj.undoRecorded) {
        pushUndoSnapshot();
        sessionObj.undoRecorded = true;
      }
    };

    const canvasKey = canvasHost ? canvasHost.getAttribute('data-exg-canvas-key') : '';
    if (canvasHost && canvasKey) {
      const pt = getHostPoint(canvasHost, ev.clientX, ev.clientY);
      const beforeStrokes = getFreeStrokesForCanvas(canvasKey).length;
      if (beforeStrokes > 0) {
        ensureUndoRecorded();
        const removedStrokes = eraseFreeStrokesAtPoint(canvasKey, pt.px, pt.py, pt.w, pt.h, eMode);
        if (removedStrokes > 0) {
          renderFreehandStrokesForContainer(canvasHost, canvasKey);
          erasedSomething = true;
        }
      }
    }

    if (rootEl) {
      const targetKey = rootEl.getAttribute('data-exg-target-key') || '';
      const existingMarks = targetKey ? getPenTextMarksForTarget(targetKey) : [];
      if (targetKey && existingMarks.length > 0) {
        const { nodes } = collectValidTextNodes(rootEl);
        if (nodes.length) {
          const flatText = nodes.map((n) => n.node.nodeValue || '').join('');
          const off = findFlatOffsetAtPoint(rootEl, nodes, ev.clientX, ev.clientY);
          const wb = expandToWordBounds(flatText, off);
          if (wb) {
            ensureUndoRecorded();
            const removedTxt = erasePenTextMarksAt(targetKey, wb.start, wb.end, eMode);
            if (removedTxt > 0) {
              applyExegesisMarksToElement(rootEl);
              erasedSomething = true;
            }
          }
        }
      }

      if (mkSpan && eMode === 'stroke') {
        const ids = (mkSpan.getAttribute('data-mk-ids') || '').split(',').filter((id) => id && !id.startsWith('ptm_'));
        if (ids.length) {
          Promise.all(ids.map((id) => deleteExegesisMark(id).catch(() => {}))).then(() => {
            onMarksChanged(targetKey);
          });
          erasedSomething = true;
        }
      }
    }

    if (erasedSomething) {
      renderStatusPill();
    }
    return erasedSomething;
  }

  const onPointerDown = (ev) => {
    if (destroyed) return;
    if (ev.pointerType !== 'pen') return;

    const st = getPenMarkupState();
    const isHardwareEraser = isStylusEraserHeld(ev);
    barrelEraserActive = isHardwareEraser;

    if (!st.active && !isHardwareEraser) return;

    if (ev.target && ev.target.closest && ev.target.closest('button, a, input, select, textarea')) {
      return;
    }

    ev.preventDefault();
    activePenPointerId = ev.pointerId;

    const scrollHost = (ev.target && ev.target.closest && ev.target.closest('.exg-rep-scroll')) || scopeEl;
    lockedScrollEl = scrollHost;
    lockedScrollEl.style.touchAction = 'none';

    try { scopeEl.setPointerCapture(ev.pointerId); } catch (err) { /* noop */ }

    const effectiveTool = isHardwareEraser ? 'eraser' : st.tool;

    if (effectiveTool === 'eraser') {
      penSession = { mode: 'eraser', fromHold: isHardwareEraser, undoRecorded: false };
      renderStatusPill();
      applyPenEraseAtPoint(ev, penSession);
      return;
    }

    const { rootEl, canvasHost } = findTargetsUnderPoint(ev.clientX, ev.clientY);
    const dockTool = st.dockTool || 'pen';

    if (dockTool === 'laser') {
      if (!laserCanvas) {
        laserCanvas = document.createElement('canvas');
        laserCanvas.setAttribute('aria-hidden', 'true');
        laserCanvas.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:1480;';
        document.body.appendChild(laserCanvas);
      }
      laserCanvas.width = window.innerWidth;
      laserCanvas.height = window.innerHeight;
      if (laser) laser.destroy();
      laser = createLaserOverlay(laserCanvas);
      laser.addPoint(ev.clientX, ev.clientY);
      penSession = { mode: 'laser' };
      return;
    }

    if (dockTool === 'lasso') {
      penSession = { mode: 'lasso', points: [{ x: ev.clientX, y: ev.clientY }] };
      return;
    }

    const freeTool = ['pen', 'pencil', 'highlighter', 'tape', 'precision'].includes(dockTool);
    if (freeTool && (st.drawMode === 'line' || dockTool === 'tape' || dockTool === 'precision')) {
      const canvasKey = canvasHost ? canvasHost.getAttribute('data-exg-canvas-key') : '';
      if (!canvasHost || !canvasKey) {
        activePenPointerId = null;
        unlockScrollEl();
        return;
      }
      if (window.getComputedStyle(canvasHost).position === 'static') {
        canvasHost.style.position = 'relative';
      }
      const startPt = getHostPoint(canvasHost, ev.clientX, ev.clientY);
      // fita: tocar numa existente revela/esconde
      if (dockTool === 'tape') {
        const tapes = getFreeStrokesForCanvas(canvasKey).filter((x) => x.tool === 'tape');
        const hit = [...tapes].reverse().find((x) => strokeHitTest(
          { points: (x.points || []).map((pt) => ({ x: pt.x * startPt.w, y: pt.y * startPt.h })) },
          { x: startPt.px, y: startPt.py }, 34));
        if (hit) {
          pushUndoSnapshot();
          const map = loadFreeStrokesMap();
          const rec = (map[canvasKey] || []).find((x) => x.id === hit.id);
          if (rec) {
            rec.revealed = !rec.revealed;
            saveFreeStrokesMap(map);
            renderFreehandStrokesForContainer(canvasHost, canvasKey);
          }
          penSession = { mode: 'tape-toggle' };
          return;
        }
      }
      penSession = {
        mode: 'free',
        host: canvasHost,
        canvasKey,
        tool: dockTool,
        hex: st.colorHex,
        size: st.size || 1.2,
        precisionMode: st.precisionMode || 'shape',
        points: [{ x: startPt.nx, y: startPt.ny, pressure: ev.pressure > 0 ? ev.pressure : 0.5 }]
      };
      clearLivePreview();
      livePreviewSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      livePreviewSvg.setAttribute('class', 'exg-pen-live-preview');
      livePreviewSvg.setAttribute('aria-hidden', 'true');
      canvasHost.appendChild(livePreviewSvg);
      return;
    }

    if (st.drawMode === 'line') {
      const canvasKey = canvasHost ? canvasHost.getAttribute('data-exg-canvas-key') : '';
      if (!canvasHost || !canvasKey) {
        activePenPointerId = null;
        unlockScrollEl();
        return;
      }
      if (window.getComputedStyle(canvasHost).position === 'static') {
        canvasHost.style.position = 'relative';
      }
      const startPt = getHostPoint(canvasHost, ev.clientX, ev.clientY);
      penSession = {
        mode: 'line',
        host: canvasHost,
        canvasKey,
        tool: effectiveTool,
        hex: st.colorHex,
        x1: startPt.nx,
        y1: startPt.ny,
        x2: startPt.nx,
        y2: startPt.ny
      };

      clearLivePreview();
      livePreviewSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      livePreviewSvg.setAttribute('class', 'exg-pen-live-preview');
      livePreviewSvg.setAttribute('aria-hidden', 'true');
      canvasHost.appendChild(livePreviewSvg);
      return;
    }

    if (!rootEl) {
      activePenPointerId = null;
      unlockScrollEl();
      return;
    }

    const { nodes } = collectValidTextNodes(rootEl);
    if (!nodes.length) {
      activePenPointerId = null;
      unlockScrollEl();
      return;
    }
    const flatText = nodes.map((n) => n.node.nodeValue || '').join('');
    const hitOff = findFlatOffsetAtPoint(rootEl, nodes, ev.clientX, ev.clientY);
    const wb = expandToWordBounds(flatText, hitOff);
    if (!wb) {
      activePenPointerId = null;
      unlockScrollEl();
      return;
    }

    penSession = {
      mode: 'text',
      rootEl,
      targetKey: rootEl.getAttribute('data-exg-target-key') || '',
      nodes,
      flatText,
      anchorStart: wb.start,
      anchorEnd: wb.end,
      curStart: wb.start,
      curEnd: wb.end,
      layer: effectiveTool,
      hex: st.colorHex
    };
  };

  const onPointerMove = (ev) => {
    if (destroyed || ev.pointerType !== 'pen') return;

    if (activePenPointerId === null) {
      const hoverBarrel = isStylusEraserHeld(ev);
      if (hoverBarrel !== barrelEraserActive) {
        barrelEraserActive = hoverBarrel;
        renderStatusPill();
      }
      return;
    }

    if (ev.pointerId !== activePenPointerId || !penSession) return;
    ev.preventDefault();

    const barrelNow = isStylusEraserHeld(ev);
    if (barrelNow && penSession.mode !== 'eraser') {
      barrelEraserActive = true;
      clearLivePreview();
      penSession = { mode: 'eraser', fromHold: true, undoRecorded: false };
      renderStatusPill();
    } else if (!barrelNow && penSession.mode === 'eraser' && penSession.fromHold) {
      // Soltou o botão: para de apagar na hora e volta à ferramenta anterior.
      barrelEraserActive = false;
      penSession = { mode: 'hold-released', undoRecorded: false };
      renderStatusPill();
      return;
    }

    if (penSession.mode === 'eraser') {
      applyPenEraseAtPoint(ev, penSession);
      return;
    }

    if (penSession.mode === 'laser') {
      laser?.addPoint(ev.clientX, ev.clientY);
      return;
    }

    if (penSession.mode === 'lasso') {
      penSession.points.push({ x: ev.clientX, y: ev.clientY });
      return;
    }

    if (penSession.mode === 'free') {
      const pt = getHostPoint(penSession.host, ev.clientX, ev.clientY);
      const last = penSession.points[penSession.points.length - 1];
      if (Math.hypot((pt.nx - last.x) * pt.w, (pt.ny - last.y) * pt.h) < 3) return;
      penSession.points.push({
        x: pt.nx, y: pt.ny, pressure: ev.pressure > 0 ? ev.pressure : 0.5
      });
      if (livePreviewSvg) {
        const pts = penSession.points.map(
          (q) => `${(q.x * 100).toFixed(2)},${(q.y * 100).toFixed(2)}`).join(' ');
        livePreviewSvg.innerHTML = `<polyline points="${pts}" fill="none"
          stroke="${penSession.hex}" stroke-width="${Math.max(2, penSession.size * 3.3)}"
          stroke-linecap="round" stroke-linejoin="round" opacity="0.85"
          vector-effect="non-scaling-stroke" transform="scale(1,1)" />`;
        livePreviewSvg.setAttribute('viewBox', '0 0 100 100');
        livePreviewSvg.setAttribute('preserveAspectRatio', 'none');
      }
      return;
    }

    if (penSession.mode === 'line') {
      const pt = getHostPoint(penSession.host, ev.clientX, ev.clientY);
      penSession.x2 = pt.nx;
      penSession.y2 = pt.ny;
      if (livePreviewSvg) {
        livePreviewSvg.innerHTML = '';
        let y1 = penSession.y1;
        let y2 = penSession.y2;
        if (penSession.tool === 'box') {
          const minHNorm = 24 / Math.max(1, pt.h);
          if (Math.abs(y2 - y1) < minHNorm) {
            const mid = (y1 + y2) * 0.5;
            y1 = Math.max(0, mid - (minHNorm * 0.5));
            y2 = Math.min(1, mid + (minHNorm * 0.5));
          }
        }
        livePreviewSvg.appendChild(buildSvgStrokeElement({
          tool: penSession.tool,
          hex: penSession.hex,
          x1: penSession.x1,
          y1,
          x2: penSession.x2,
          y2
        }));
      }
      return;
    }

    if (penSession.mode === 'text') {
      const off = findFlatOffsetAtPoint(penSession.rootEl, penSession.nodes, ev.clientX, ev.clientY);
      const wb = expandToWordBounds(penSession.flatText, off);
      if (wb) {
        penSession.curStart = Math.min(penSession.anchorStart, wb.start);
        penSession.curEnd = Math.max(penSession.anchorEnd, wb.end);
      }
    }
  };

  const finishPenGesture = (ev) => {
    if (ev && activePenPointerId !== null && ev.pointerId !== activePenPointerId) return;
    const sess = penSession;
    penSession = null;
    activePenPointerId = null;
    barrelEraserActive = isStylusEraserHeld(null);
    clearLivePreview();
    unlockScrollEl();

    if (ev) {
      try { scopeEl.releasePointerCapture(ev.pointerId); } catch (err) { /* noop */ }
    }
    if (!sess || destroyed) {
      renderStatusPill();
      return;
    }

    if (sess.mode === 'free') {
      const hostRect = sess.host.getBoundingClientRect();
      const w = Math.max(1, sess.host.scrollWidth || hostRect.width);
      const h = Math.max(1, sess.host.scrollHeight || hostRect.height);
      let points = sess.points;
      let shape = '';
      if (sess.tool === 'precision') {
        if (sess.precisionMode === 'arrow') {
          shape = 'arrow';
          points = [points[0], points[points.length - 1]];
        } else {
          const found = detectAutoShape(points.map((q) => ({ x: q.x * w, y: q.y * h })));
          if (found) {
            shape = found.shape;
            points = found.points.map((q) => ({ x: q.x / w, y: q.y / h, pressure: 0.5 }));
          }
        }
      }
      const first = points[0];
      const last = points[points.length - 1];
      if (points.length > 1 || sess.tool === 'tape') {
        pushUndoSnapshot();
        addFreeStroke(sess.canvasKey, {
          tool: sess.tool,
          hex: sess.hex,
          widthMm: sess.size,
          ...(shape ? { shape } : {}),
          points,
          x1: first.x, y1: first.y, x2: last.x, y2: last.y
        });
        renderFreehandStrokesForContainer(sess.host, sess.canvasKey);
      }
    } else if (sess.mode === 'lasso') {
      const poly = sess.points;
      const strokeIds = new Set();
      const markIds = new Set();
      scopeEl.querySelectorAll('[data-exg-canvas-key]').forEach((host) => {
        const key = host.getAttribute('data-exg-canvas-key');
        const r = host.getBoundingClientRect();
        const w = Math.max(1, host.scrollWidth || r.width);
        const h = Math.max(1, host.scrollHeight || r.height);
        getFreeStrokesForCanvas(key).forEach((st) => {
          const cx = Array.isArray(st.points) && st.points.length
            ? st.points.reduce((a, q) => a + q.x, 0) / st.points.length
            : (st.x1 + st.x2) / 2;
          const cy = Array.isArray(st.points) && st.points.length
            ? st.points.reduce((a, q) => a + q.y, 0) / st.points.length
            : (st.y1 + st.y2) / 2;
          const client = {
            x: r.left + cx * w - (host.scrollLeft || 0),
            y: r.top + cy * h - (host.scrollTop || 0)
          };
          if (pointInPolygon(client, poly)) strokeIds.add(st.id);
        });
      });
      scopeEl.querySelectorAll('.exg-mk[data-mk-ids]').forEach((span) => {
        const r = span.getBoundingClientRect();
        if (!pointInPolygon({ x: r.left + r.width / 2, y: r.top + r.height / 2 }, poly)) return;
        (span.getAttribute('data-mk-ids') || '').split(',')
          .filter((id) => id.startsWith('ptm_'))
          .forEach((id) => markIds.add(id));
      });
      lassoSelection = (strokeIds.size || markIds.size) ? { strokeIds, markIds } : null;
      renderSelBar();
    } else if (sess.mode === 'line') {
      const hostRect = sess.host.getBoundingClientRect();
      const w = Math.max(1, sess.host.scrollWidth || hostRect.width);
      const h = Math.max(1, sess.host.scrollHeight || hostRect.height);
      const distPx = Math.hypot((sess.x2 - sess.x1) * w, (sess.y2 - sess.y1) * h);
      if (distPx >= 6) {
        let y1 = sess.y1;
        let y2 = sess.y2;
        if (sess.tool === 'box') {
          const minHNorm = 24 / h;
          if (Math.abs(y2 - y1) < minHNorm) {
            const mid = (y1 + y2) * 0.5;
            y1 = Math.max(0, mid - (minHNorm * 0.5));
            y2 = Math.min(1, mid + (minHNorm * 0.5));
          }
        }
        pushUndoSnapshot();
        addFreeStroke(sess.canvasKey, {
          tool: sess.tool,
          hex: sess.hex,
          x1: sess.x1,
          y1,
          x2: sess.x2,
          y2
        });
        renderFreehandStrokesForContainer(sess.host, sess.canvasKey);
      }
    } else if (sess.mode === 'text' && sess.targetKey && sess.curEnd > sess.curStart) {
      const quote = sess.flatText.slice(sess.curStart, sess.curEnd).trim();
      pushUndoSnapshot();
      addPenTextMark({
        targetKey: sess.targetKey,
        startOffset: sess.curStart,
        endOffset: sess.curEnd,
        quote,
        layer: sess.layer,
        hex: sess.hex
      });
      applyExegesisMarksToElement(sess.rootEl);
      onMarksChanged(sess.targetKey);
    }

    renderStatusPill();
  };

  const onTouchMoveGuard = (ev) => {
    if (activePenPointerId !== null && ev.cancelable) {
      ev.preventDefault();
    }
  };

  scopeEl.addEventListener('pointerdown', onPointerDown);
  scopeEl.addEventListener('pointermove', onPointerMove);
  scopeEl.addEventListener('pointerup', finishPenGesture);
  scopeEl.addEventListener('pointercancel', finishPenGesture);
  scopeEl.addEventListener('touchmove', onTouchMoveGuard, { passive: false });

  const unsubStylusHold = subscribeStylusEraserHold((held) => {
    if (destroyed) return;
    barrelEraserActive = held;
    if (!held && penSession && penSession.mode === 'eraser' && penSession.fromHold) {
      penSession = { mode: 'hold-released', undoRecorded: false };
    }
    renderStatusPill();
  });
  const unpreventContextMenu = preventStylusContextMenu(scopeEl);
  const unsubState = subscribePenMarkupState(renderStatusPill);
  renderStatusPill();

  return {
    hide: () => {
        clearLivePreview();
      renderStatusPill();
    },
    openForSelection: () => {},
    refreshFreehand: refreshAllFreehandCanvases,
    undo: performUndo,
    async removeMarkById(markId, targetKey = '') {
      pushUndoSnapshot();
      if (String(markId || '').startsWith('ptm_') && targetKey) {
        const map = loadPenTextMarksMap();
        if (Array.isArray(map[targetKey])) {
          map[targetKey] = map[targetKey].filter((m) => m.id !== markId);
          savePenTextMarksMap(map);
        }
      } else {
        await deleteExegesisMark(markId);
      }
      onMarksChanged(targetKey);
      renderStatusPill();
    },
    destroy() {
      destroyed = true;
      clearLivePreview();
      unlockScrollEl();
      unsubState();
      unsubStylusHold();
      unpreventContextMenu();
      scopeEl.removeEventListener('pointerdown', onPointerDown);
      scopeEl.removeEventListener('pointermove', onPointerMove);
      scopeEl.removeEventListener('pointerup', finishPenGesture);
      scopeEl.removeEventListener('pointercancel', finishPenGesture);
      scopeEl.removeEventListener('touchmove', onTouchMoveGuard);
      if (dock) { dock.destroy(); dock = null; }
      if (laser) { laser.destroy(); laser = null; }
      laserCanvas?.remove();
      dockHost.remove();
      selBar.remove();
    }
  };
}

// FIM exegesis-markup-engine.js

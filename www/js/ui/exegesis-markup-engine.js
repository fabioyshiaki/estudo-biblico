/**
 * Motor de Marcações e Escrita Estilo Notein (v4.0 — Go Bible).
 * - Estojo flutuante idêntico ao Notein (8 instrumentos 3D + cores 2×5 + favoritos
 *   + 3 espessuras + encolhimento em miniatura 64×64 arrastável).
 * - Caneta (Esferográfica / Caneta-tinteiro + forma rápida ao segurar + sublinhar/contornar/cor da letra),
 *   Lápis (Grafite / Arco-íris), Marca-texto (Seguir texto / Linha reta / Livre em camada inferior),
 *   Fita de estudo (Reta / Curva, listrada ou sólida, 1 toque para revelar ou cobrir),
 *   Borracha (Traço inteiro / Por área / Circular + filtro Tudo / Marca-texto / Só fitas + botão físico Lenovo),
 *   Laço (Livre / Retangular com mover, redimensionar, recolorir, duplicar, copiar texto e apagar),
 *   Caneta de Formas (14 formas geométricas + automática + preenchimento opcional)
 *   e Ponteiro Laser (Rastro / Ponto com permanência configurável).
 * - 100% retrocompatível com todas as marcações e traços já salvos pelo usuário.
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
import { mountStylusDock, NOTEIN_TOOL_DEFS } from './stylus-dock-component.js';
import { renderNoteinToolSvg } from './notein-pen-icons.js';
import {
  createLaserOverlay,
  detectAutoShape,
  eraseStrokeByArea,
  strokeHitTest,
  drawRichStroke,
  pointInPolygon
} from './stylus-stroke-renderer.js';

const PEN_TEXT_MARKS_KEY = 'estudo_biblico_exegesis_pen_text_marks_v1';
const PEN_FREE_STROKES_KEY = 'estudo_biblico_exegesis_pen_strokes_v1';
const PEN_PREFS_KEY = 'estudo_biblico_exegesis_pen_prefs_v1';
const MAX_UNDO_STEPS = 35;
const MAX_CANVAS_DIM = 4096;
const MAX_CANVAS_AREA = 8000000;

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

const SHORT_TOOL_LABELS = Object.freeze({
  pen: 'Caneta',
  pencil: 'Lápis',
  highlighter: 'Marca-texto',
  tape: 'Fita',
  eraser: 'Borracha',
  lasso: 'Laço',
  precision: 'Formas',
  laser: 'Laser'
});

const penStateListeners = new Set();
let activeControllerBridge = null;

function loadPenPrefs() {
  try {
    const raw = window.localStorage.getItem(PEN_PREFS_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    if (parsed && typeof parsed === 'object') {
      return {
        active: Boolean(parsed.active),
        collapsed: Boolean(parsed.collapsed),
        fingerWrite: Boolean(parsed.fingerWrite),
        tool: ['highlight', 'underline', 'text', 'box', 'eraser'].includes(parsed.tool) ? parsed.tool : 'highlight',
        lastMarkTool: ['highlight', 'underline', 'text', 'box'].includes(parsed.lastMarkTool) ? parsed.lastMarkTool : 'highlight',
        colorHex: typeof parsed.colorHex === 'string' && parsed.colorHex ? parsed.colorHex : '#08090b',
        drawMode: parsed.drawMode === 'line' ? 'line' : 'text',
        eraserMode: ['stroke', 'spot', 'circle'].includes(parsed.eraserMode) ? parsed.eraserMode : 'stroke',
        eraserFilter: ['all', 'highlighter', 'tape'].includes(parsed.eraserFilter) ? parsed.eraserFilter : 'all',
        dockTool: ['pen', 'pencil', 'highlighter', 'tape', 'eraser', 'lasso', 'precision', 'laser']
          .includes(parsed.dockTool) ? parsed.dockTool : 'pen',
        size: Number.isFinite(Number(parsed.size)) ? Math.max(0.1, Math.min(4, Number(parsed.size))) : 0.2,
        subtype: typeof parsed.subtype === 'string' ? parsed.subtype : 'ballpoint',
        opacity: Number.isFinite(Number(parsed.opacity)) ? Number(parsed.opacity) : 1,
        quickShape: parsed.quickShape !== false,
        textAction: ['free', 'underline', 'box', 'text'].includes(parsed.textAction) ? parsed.textAction : 'free',
        highlightMode: ['text', 'straight', 'free'].includes(parsed.highlightMode) ? parsed.highlightMode : 'text',
        tapeMode: parsed.tapeMode === 'free' ? 'free' : 'straight',
        tapeStyle: ['striped-blue', 'striped-dark', 'solid'].includes(parsed.tapeStyle) ? parsed.tapeStyle : 'striped-blue',
        lassoMode: parsed.lassoMode === 'rect' ? 'rect' : 'free',
        precisionMode: parsed.precisionMode === 'arrow' ? 'arrow' : 'shape',
        shapePreset: typeof parsed.shapePreset === 'string' && parsed.shapePreset ? parsed.shapePreset : 'auto',
        shapeFill: Boolean(parsed.shapeFill),
        laserMode: parsed.laserMode === 'dot' ? 'dot' : 'trail',
        laserDuration: Number.isFinite(Number(parsed.laserDuration)) ? Number(parsed.laserDuration) : 1800,
        laserColor: typeof parsed.laserColor === 'string' && parsed.laserColor ? parsed.laserColor : '#ff2626',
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
    collapsed: false,
    fingerWrite: false,
    tool: 'highlight',
    lastMarkTool: 'highlight',
    colorHex: '#08090b',
    drawMode: 'text',
    eraserMode: 'stroke',
    eraserFilter: 'all',
    dockTool: 'pen',
    size: 0.2,
    subtype: 'ballpoint',
    opacity: 1,
    quickShape: true,
    textAction: 'free',
    highlightMode: 'text',
    tapeMode: 'straight',
    tapeStyle: 'striped-blue',
    lassoMode: 'free',
    precisionMode: 'shape',
    shapePreset: 'auto',
    shapeFill: false,
    laserMode: 'trail',
    laserDuration: 1800,
    laserColor: '#ff2626',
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
  if (typeof partial.collapsed === 'boolean') penState.collapsed = partial.collapsed;
  if (typeof partial.fingerWrite === 'boolean') penState.fingerWrite = partial.fingerWrite;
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
  if (['stroke', 'spot', 'circle'].includes(partial.eraserMode)) {
    penState.eraserMode = partial.eraserMode;
  }
  if (['all', 'highlighter', 'tape'].includes(partial.eraserFilter)) {
    penState.eraserFilter = partial.eraserFilter;
  }
  if (['pen', 'pencil', 'highlighter', 'tape', 'eraser', 'lasso', 'precision', 'laser']
    .includes(partial.dockTool)) {
    penState.dockTool = partial.dockTool;
  }
  if (Number.isFinite(Number(partial.size)) && Number(partial.size) >= 0.1 && Number(partial.size) <= 4) {
    penState.size = Number(partial.size);
  }
  if (typeof partial.subtype === 'string') penState.subtype = partial.subtype;
  if (Number.isFinite(Number(partial.opacity))) penState.opacity = Number(partial.opacity);
  if (typeof partial.quickShape === 'boolean') penState.quickShape = partial.quickShape;
  if (['free', 'underline', 'box', 'text'].includes(partial.textAction)) penState.textAction = partial.textAction;
  if (['text', 'straight', 'free'].includes(partial.highlightMode)) penState.highlightMode = partial.highlightMode;
  if (['straight', 'free'].includes(partial.tapeMode)) penState.tapeMode = partial.tapeMode;
  if (['striped-blue', 'striped-dark', 'solid'].includes(partial.tapeStyle)) penState.tapeStyle = partial.tapeStyle;
  if (['free', 'rect'].includes(partial.lassoMode)) penState.lassoMode = partial.lassoMode;
  if (partial.precisionMode === 'shape' || partial.precisionMode === 'arrow') {
    penState.precisionMode = partial.precisionMode;
  }
  if (typeof partial.shapePreset === 'string' && partial.shapePreset) {
    penState.shapePreset = partial.shapePreset;
  }
  if (typeof partial.shapeFill === 'boolean') penState.shapeFill = partial.shapeFill;
  if (['trail', 'dot'].includes(partial.laserMode)) penState.laserMode = partial.laserMode;
  if (Number.isFinite(Number(partial.laserDuration))) penState.laserDuration = Number(partial.laserDuration);
  if (typeof partial.laserColor === 'string' && partial.laserColor) penState.laserColor = partial.laserColor;
  if (partial.palettesByRow && typeof partial.palettesByRow === 'object') {
    penState.palettesByRow = { ...penState.palettesByRow, ...partial.palettesByRow };
  }
  notifyPenStateChanged();
  return getPenMarkupState();
}

function hexToRgba(hex, alpha = 0.36) {
  const clean = String(hex || '').replace('#', '').trim();
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return `rgba(242, 201, 53, ${alpha})`;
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

function addPenTextMark({ targetKey, startOffset, endOffset, quote = '', layer, hex, opacity }) {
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
    ...(Number.isFinite(Number(opacity)) ? { opacity: Number(opacity) } : {}),
    updatedAt: Date.now()
  };
  list.push(rec);
  map[targetKey] = list;
  savePenTextMarksMap(map);
  return rec;
}

function erasePenTextMarksAt(targetKey, startOff, endOff, mode = 'stroke', filter = 'all') {
  if (!targetKey) return 0;
  if (filter === 'tape') return 0;
  const map = loadPenTextMarksMap();
  const list = Array.isArray(map[targetKey]) ? map[targetKey] : [];
  if (!list.length) return 0;

  let changed = 0;
  const nextList = [];

  for (const m of list) {
    if (filter === 'highlighter' && m.layer !== 'highlight') {
      nextList.push(m);
      continue;
    }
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

function matchesEraserFilter(stroke, filter = 'all') {
  if (!filter || filter === 'all') return true;
  const t = stroke && stroke.tool;
  if (filter === 'highlighter') return t === 'highlighter' || t === 'highlight';
  if (filter === 'tape') return t === 'tape';
  return true;
}

function eraseFreeStrokesAtPoint(canvasKey, px, py, hostW, hostH, mode = 'stroke', filter = 'all', sizeMm = 1.2) {
  if (!canvasKey || hostW <= 0 || hostH <= 0) return 0;
  const map = loadFreeStrokesMap();
  const list = Array.isArray(map[canvasKey]) ? map[canvasKey] : [];
  if (!list.length) return 0;

  const baseRadius = Math.max(14, Math.min(44, 10 + Number(sizeMm || 1.2) * 10));
  const cutHalfPx = Math.max(11, baseRadius * 0.8);
  let changed = 0;
  const nextList = [];

  for (const s of list) {
    if (!matchesEraserFilter(s, filter)) {
      nextList.push(s);
      continue;
    }
    if (Array.isArray(s.points) && s.points.length) {
      const pxPts = s.points.map((pt) => ({ x: pt.x * hostW, y: pt.y * hostH, pressure: pt.pressure }));
      const extraHit = (s.tool === 'tape' || s.tool === 'highlighter') ? 14 : 6;
      if (!strokeHitTest({ ...s, points: pxPts }, { x: px, y: py }, baseRadius + extraHit)) {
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
            ...part,
            id: genId('pfs'),
            points: pts,
            x1: pts[0].x,
            y1: pts[0].y,
            x2: pts[pts.length - 1].x,
            y2: pts[pts.length - 1].y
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
      const nearTop = distPointToSegment(px, py, left, top, right, top).dist <= baseRadius;
      const nearBot = distPointToSegment(px, py, left, bottom, right, bottom).dist <= baseRadius;
      const nearL = distPointToSegment(px, py, left, top, left, bottom).dist <= baseRadius;
      const nearR = distPointToSegment(px, py, right, top, right, bottom).dist <= baseRadius;
      const inside = px >= left && px <= right && py >= top && py <= bottom;
      if (nearTop || nearBot || nearL || nearR || (mode === 'stroke' && inside)) {
        changed++;
        continue;
      }
      nextList.push(s);
      continue;
    }

    const { dist, t } = distPointToSegment(px, py, x1, y1, x2, y2);
    const tol = s.tool === 'highlight' ? baseRadius + 8 : baseRadius;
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
    .exg-pm-ctrl-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      flex-wrap: wrap;
      padding-top: 6px;
      border-top: 1px solid var(--border, rgba(31, 35, 40, 0.12));
    }
    .exg-pm-ctrl-row:first-child {
      border-top: 0;
      padding-top: 0;
    }
    .exg-pm-ctrl-label {
      font-size: 12.5px;
      font-weight: 700;
      color: var(--text-muted, #5a616a);
    }
    .exg-pm-notein-strip {
      display: grid;
      grid-template-columns: repeat(4, minmax(0, 1fr));
      gap: 6px;
    }
    .exg-pm-tool-card {
      border: 1px solid rgba(255, 255, 255, 0.12);
      background: #2b2d31;
      color: #f2f3f5;
      border-radius: 10px;
      min-height: 58px;
      padding: 4px 4px 0;
      cursor: pointer;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: space-between;
      overflow: hidden;
      transition: transform 0.12s ease, box-shadow 0.12s ease;
    }
    .exg-pm-tool-card.is-active {
      border-color: #1a82f7;
      box-shadow: 0 0 0 2px rgba(26, 130, 247, 0.35);
    }
    .exg-pm-tool-card span {
      font-size: 12px;
      font-weight: 600;
      line-height: 1.15;
      padding: 2px 2px 3px;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      max-width: 100%;
    }
    .exg-pm-tool-icon {
      height: 36px;
      overflow: hidden;
      display: flex;
      align-items: flex-end;
      justify-content: center;
    }
    .exg-pm-hint {
      font-size: 12px;
      line-height: 1.42;
      color: var(--text-muted, #5a616a);
      background: var(--bg-app, #f5f1e8);
      border: 1px solid var(--border, rgba(31, 35, 40, 0.12));
      border-radius: 8px;
      padding: 8px 10px;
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
    .exg-pen-back-canvas-layer {
      position: absolute;
      inset: 0;
      pointer-events: none;
      z-index: 4;
      mix-blend-mode: multiply;
    }
    html[data-theme-mode="dark"] .exg-pen-back-canvas-layer,
    body.theme-dark .exg-pen-back-canvas-layer {
      mix-blend-mode: normal;
      opacity: 0.85;
    }
    .exg-pen-canvas-layer {
      position: absolute;
      inset: 0;
      pointer-events: none;
      z-index: 6;
    }
    .exg-pen-live-canvas {
      position: absolute;
      inset: 0;
      pointer-events: none;
      z-index: 9;
    }
    .exg-lasso-overlay {
      position: fixed;
      inset: 0;
      pointer-events: none;
      z-index: 1485;
    }
    .exg-lasso-box {
      position: fixed;
      z-index: 1492;
      border: 1.8px dashed #1a82f7;
      background: rgba(26, 130, 247, 0.08);
      border-radius: 8px;
      cursor: move;
      touch-action: none;
    }
    .exg-lasso-resize {
      position: absolute;
      right: -8px;
      bottom: -8px;
      width: 20px;
      height: 20px;
      border-radius: 50%;
      background: #1a82f7;
      border: 2.5px solid #ffffff;
      box-shadow: 0 2px 6px rgba(0, 0, 0, 0.35);
      cursor: nwse-resize;
      touch-action: none;
    }
  `;
}

export function renderExegesisMarkupMenuSection(hostEl, { onChanged = () => {} } = {}) {
  if (!hostEl) return;
  ensureExegesisPenMarkupStyles();

  const st = getPenMarkupState();
  const canUndo = Boolean(activeControllerBridge && activeControllerBridge.canUndo());
  const canRedo = Boolean(activeControllerBridge && activeControllerBridge.canRedo());

  let savedProfiles = {};
  try {
    savedProfiles = JSON.parse(window.localStorage.getItem('gobible_notein_pencase_v1') || '{}') || {};
  } catch (e) { savedProfiles = {}; }

  const toolColor = (id) => {
    const p = savedProfiles[id];
    if (p && p.color) return p.color;
    if (id === 'highlighter') return '#f2c935';
    if (id === 'precision') return '#d91b23';
    return '#08090b';
  };

  hostEl.innerHTML = `
    <div class="exg-pm-wrap">
      <div class="exg-pm-ctrl-row">
        <span class="exg-pm-ctrl-label">Estojo de canetas Notein</span>
        <div class="ms-ov-seg">
          <button type="button" class="ms-ov-pill${st.active ? ' is-active' : ''}" data-pm-toggle-active="1">
            ${st.active ? 'Ativo na tela' : 'Mostrar estojo'}
          </button>
          ${st.active ? `
            <button type="button" class="ms-ov-pill${st.collapsed ? ' is-active' : ''}" data-pm-toggle-mini="1">
              ${st.collapsed ? 'Miniatura' : 'Encolher'}
            </button>
          ` : ''}
        </div>
      </div>

      <div class="exg-pm-notein-strip">
        ${NOTEIN_TOOL_DEFS.map((t, idx) => {
          const isAct = st.active && st.dockTool === t.id;
          return `
            <button type="button" class="exg-pm-tool-card${isAct ? ' is-active' : ''}"
              data-pm-dock-tool="${t.id}" title="${t.label}" aria-label="${t.label}">
              <span>${SHORT_TOOL_LABELS[t.id] || t.id}</span>
              <div class="exg-pm-tool-icon">
                ${renderNoteinToolSvg(t.id, {
                  color: toolColor(t.id),
                  uid: `ov_${idx}`,
                  width: 24,
                  height: 46
                })}
              </div>
            </button>
          `;
        }).join('')}
      </div>

      <div class="exg-pm-ctrl-row">
        <span class="exg-pm-ctrl-label">Escrita na tela</span>
        <div class="ms-ov-seg">
          <button type="button" class="ms-ov-pill${!st.fingerWrite ? ' is-active' : ''}" data-pm-finger="0">Só caneta</button>
          <button type="button" class="ms-ov-pill${st.fingerWrite ? ' is-active' : ''}" data-pm-finger="1">Caneta e dedo</button>
        </div>
      </div>

      <div class="exg-pm-ctrl-row">
        <span class="exg-pm-ctrl-label">Histórico</span>
        <div class="ms-ov-seg">
          <button type="button" class="ms-ov-pill" data-pm-hist="undo" ${canUndo ? '' : 'disabled'}>↶ Desfazer</button>
          <button type="button" class="ms-ov-pill" data-pm-hist="redo" ${canRedo ? '' : 'disabled'}>↷ Refazer</button>
        </div>
      </div>

      <div class="exg-pm-hint">
        Toque novamente na ferramenta ativa no estojo para abrir seus ajustes (esferográfica ou tinteiro, arco-íris, fita de estudo, 14 formas, borracha e laser). Toque no canto listrado <strong>↗</strong> para encolher em miniatura.
      </div>
    </div>
  `;

  hostEl.querySelector('[data-pm-toggle-active]')?.addEventListener('click', () => {
    const cur = getPenMarkupState();
    setPenMarkupTool({ active: !cur.active });
    renderExegesisMarkupMenuSection(hostEl, { onChanged });
    onChanged();
  });

  hostEl.querySelector('[data-pm-toggle-mini]')?.addEventListener('click', () => {
    const cur = getPenMarkupState();
    setPenMarkupTool({ active: true, collapsed: !cur.collapsed });
    renderExegesisMarkupMenuSection(hostEl, { onChanged });
    onChanged();
  });

  hostEl.querySelectorAll('[data-pm-dock-tool]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const dockTool = btn.getAttribute('data-pm-dock-tool') || 'pen';
      setPenMarkupTool({
        active: true,
        dockTool,
        tool: dockTool === 'eraser' ? 'eraser' : 'highlight'
      });
      renderExegesisMarkupMenuSection(hostEl, { onChanged });
      onChanged();
    });
  });

  hostEl.querySelectorAll('[data-pm-finger]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const enable = btn.getAttribute('data-pm-finger') === '1';
      setPenMarkupTool({ fingerWrite: enable });
      renderExegesisMarkupMenuSection(hostEl, { onChanged });
      onChanged();
    });
  });

  hostEl.querySelectorAll('[data-pm-hist]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const act = btn.getAttribute('data-pm-hist');
      if (activeControllerBridge) {
        if (act === 'undo') activeControllerBridge.undo();
        else if (act === 'redo') activeControllerBridge.redo();
      }
      renderExegesisMarkupMenuSection(hostEl, { onChanged });
      onChanged();
    });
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
  } catch (err) { /* fallback geométrico */ }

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

const WORD_CHAR_RE = /[\p{L}\p{M}\p{N}]/u;
const LETTER_CHAR_RE = /[\p{L}\p{M}]/u;
const DIGIT_CHAR_RE = /\p{N}/u;

function isAllDigitNodeText(text) {
  const t = String(text || '').trim();
  return t.length > 0 && [...t].every((ch) => DIGIT_CHAR_RE.test(ch));
}

/**
 * Apara as pontas de um intervalo de marcação de caneta para ficar rente à
 * palavra: pontuação/aspas/espaço das pontas ficam fora e número de versículo
 * colado (nó de texto só de dígitos, ex.: <b>29</b>Eu) não entra quando a
 * marcação é da palavra seguinte — nem o contrário no fim do trecho.
 * Não mexe no interior: frase arrastada mantém espaços e pontuação entre
 * palavras, e código/nome num nó só (G5485, 1Coríntios) fica inteiro.
 */
function trimMarkRangeToWord(flatText, start, end, nodes = null) {
  let s = Math.max(0, Math.min(flatText.length, Math.trunc(Number(start) || 0)));
  let e = Math.max(s, Math.min(flatText.length, Math.trunc(Number(end) || 0)));
  const trimPunctuation = () => {
    while (s < e && !WORD_CHAR_RE.test(flatText[s])) s++;
    while (e > s && !WORD_CHAR_RE.test(flatText[e - 1])) e--;
  };
  trimPunctuation();
  if (Array.isArray(nodes) && nodes.length) {
    const startNode = nodes.find((n) => n.start === s && n.end > s && n.end < e);
    if (startNode && isAllDigitNodeText(flatText.slice(startNode.start, startNode.end))
      && LETTER_CHAR_RE.test(flatText[startNode.end] || '')) {
      s = startNode.end;
      trimPunctuation();
    }
    const endNode = nodes.find((n) => n.end === e && n.start < e && n.start > s);
    if (endNode && isAllDigitNodeText(flatText.slice(endNode.start, endNode.end))
      && LETTER_CHAR_RE.test(flatText[endNode.start - 1] || '')) {
      e = endNode.start;
      trimPunctuation();
    }
  }
  return e > s ? { start: s, end: e } : null;
}

function expandToWordBounds(flatText, flatOffset, nodes = null) {
  const len = flatText.length;
  if (!len || flatOffset < 0) return null;

  let idx = Math.max(0, Math.min(len - 1, flatOffset));

  // Toque direto no número do versículo (nó só de dígitos): marca só ele.
  if (Array.isArray(nodes) && DIGIT_CHAR_RE.test(flatText[idx])) {
    const hitNode = nodes.find((n) => idx >= n.start && idx < n.end);
    if (hitNode && isAllDigitNodeText(flatText.slice(hitNode.start, hitNode.end))) {
      return { start: hitNode.start, end: hitNode.end };
    }
  }

  // Toque em espaço/pontuação: cai na letra/número mais próximo do mesmo
  // trecho sem espaço (ex.: tocar no ponto de "pecados." marca "pecados").
  if (!WORD_CHAR_RE.test(flatText[idx])) {
    let tokenStart = idx;
    let tokenEnd = idx + 1;
    while (tokenStart > 0 && !/\s/.test(flatText[tokenStart - 1])) tokenStart--;
    while (tokenEnd < len && !/\s/.test(flatText[tokenEnd])) tokenEnd++;
    let nearest = -1;
    let nearestDist = Infinity;
    for (let i = tokenStart; i < tokenEnd; i++) {
      if (!WORD_CHAR_RE.test(flatText[i])) continue;
      const dist = Math.abs(i - idx);
      if (dist < nearestDist) {
        nearestDist = dist;
        nearest = i;
      }
    }
    if (nearest < 0) return null;
    idx = nearest;
    if (Array.isArray(nodes) && DIGIT_CHAR_RE.test(flatText[idx])) {
      const hitNode = nodes.find((n) => idx >= n.start && idx < n.end);
      if (hitNode && isAllDigitNodeText(flatText.slice(hitNode.start, hitNode.end))) {
        return { start: hitNode.start, end: hitNode.end };
      }
    }
  }

  let s = idx;
  let e = idx + 1;
  while (s > 0 && !/\s/.test(flatText[s - 1])) s--;
  while (e < len && !/\s/.test(flatText[e])) e++;
  return trimMarkRangeToWord(flatText, s, e, nodes);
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
  let hlOpacity = 0.36;
  let txtHex = '';
  let boxHex = '';
  let undHex = '';
  const ids = [];

  for (const m of ordered) {
    if (!m) continue;
    if (m.id) ids.push(m.id);

    if (m.hex && m.layer) {
      if (m.layer === 'highlight') {
        hlHex = m.hex;
        hl = '';
        hlOpacity = Number.isFinite(Number(m.opacity)) ? Number(m.opacity) : 0.36;
      } else if (m.layer === 'underline') { undHex = m.hex; und = ''; }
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
    hlHex, hlOpacity, txtHex, boxHex, undHex,
    boxStart: Boolean(boxMark && segStart <= boxMark.startOffset),
    boxEnd: Boolean(boxMark && segEnd >= boxMark.endOffset),
    ids
  };
}

export function applyExegesisMarksToElement(rootEl, legacyMarks = [], previewMark = null) {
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

  const { nodes } = collectValidTextNodes(rootEl);
  if (!nodes.length) return 0;

  // Marcação de caneta já salva com a expansão antiga (pontuação e número
  // de versículo colado dentro do intervalo) é desenhada rente à palavra,
  // sem alterar o dado salvo. Seleção antiga das 4 camadas fica como ele
  // selecionou.
  const flatText = nodes.map((n) => n.node.nodeValue || '').join('');
  const trimmedPen = [];
  for (const m of validPen) {
    const range = trimMarkRangeToWord(flatText, m.startOffset, m.endOffset, nodes);
    if (range) trimmedPen.push({ ...m, startOffset: range.start, endOffset: range.end });
  }
  const allMarks = [...validLegacy, ...trimmedPen];
  if (previewMark && Number(previewMark.endOffset) > Number(previewMark.startOffset)) {
    const range = trimMarkRangeToWord(flatText, previewMark.startOffset, previewMark.endOffset, nodes);
    if (range) {
      allMarks.push({ ...previewMark, startOffset: range.start, endOffset: range.end });
    }
  }
  if (!allMarks.length) return 0;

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
        span.style.backgroundColor = hexToRgba(merged.hlHex, merged.hlOpacity || 0.36);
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
          span.style.paddingLeft = '1px';
        }
        if (merged.boxEnd) {
          span.style.borderRight = `2px solid ${merged.boxHex}`;
          span.style.borderTopRightRadius = '4px';
          span.style.borderBottomRightRadius = '4px';
          span.style.paddingRight = '1px';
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

function computeSafeCanvasDpr(cssW, cssH) {
  const rawDpr = Math.min(2, Math.max(1, (typeof window !== 'undefined' && window.devicePixelRatio) || 1));
  const maxByDim = Math.min(MAX_CANVAS_DIM / Math.max(1, cssW), MAX_CANVAS_DIM / Math.max(1, cssH));
  const maxByArea = Math.sqrt(MAX_CANVAS_AREA / Math.max(1, cssW * cssH));
  return Math.max(0.5, Math.min(rawDpr, maxByDim, maxByArea));
}

function isDarkThemeActive() {
  if (typeof document === 'undefined') return false;
  const rootMode = document.documentElement.getAttribute('data-theme-mode') || '';
  return rootMode === 'dark' || document.body.classList.contains('theme-dark');
}

function prepareOverlayCanvas(hostEl, className, cssW, cssH, dpr) {
  let canvas = hostEl.querySelector(`:scope > canvas.${className}`);
  if (!canvas) {
    canvas = document.createElement('canvas');
    canvas.className = className;
    canvas.setAttribute('aria-hidden', 'true');
    hostEl.appendChild(canvas);
  }
  const pxW = Math.max(1, Math.round(cssW * dpr));
  const pxH = Math.max(1, Math.round(cssH * dpr));
  if (canvas.width !== pxW || canvas.height !== pxH) {
    canvas.width = pxW;
    canvas.height = pxH;
  }
  canvas.style.width = `${cssW}px`;
  canvas.style.height = `${cssH}px`;
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, cssW, cssH);
  return { canvas, ctx };
}

export function renderFreehandStrokesForContainer(hostEl, canvasKey = '') {
  if (!hostEl) return 0;
  const key = canvasKey || hostEl.getAttribute('data-exg-canvas-key') || '';
  if (!key) return 0;

  if (window.getComputedStyle(hostEl).position === 'static') {
    hostEl.style.position = 'relative';
  }

  const strokes = getFreeStrokesForCanvas(key);
  let svg = hostEl.querySelector(':scope > svg.exg-pen-svg-layer');

  if (!strokes.length) {
    svg?.remove();
    hostEl.querySelector(':scope > canvas.exg-pen-canvas-layer')?.remove();
    hostEl.querySelector(':scope > canvas.exg-pen-back-canvas-layer')?.remove();
    return 0;
  }

  const legacySvgStrokes = [];
  const backHighlighterStrokes = [];
  const frontRichStrokes = [];

  for (const s of strokes) {
    if (Array.isArray(s.points) && s.points.length) {
      if (s.tool === 'highlighter') backHighlighterStrokes.push(s);
      else frontRichStrokes.push(s);
    } else {
      legacySvgStrokes.push(s);
    }
  }

  if (legacySvgStrokes.length) {
    if (!svg) {
      svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      svg.setAttribute('class', 'exg-pen-svg-layer');
      svg.setAttribute('aria-hidden', 'true');
      hostEl.appendChild(svg);
    }
    svg.innerHTML = '';
    legacySvgStrokes.forEach((s) => svg.appendChild(buildSvgStrokeElement(s)));
  } else if (svg) {
    svg.remove();
  }

  const w = Math.max(1, hostEl.scrollWidth || hostEl.clientWidth || 300);
  const h = Math.max(1, hostEl.scrollHeight || hostEl.clientHeight || 300);
  const dpr = computeSafeCanvasDpr(w, h);
  const darkBg = isDarkThemeActive();
  const inkCss = darkBg ? '#f3f4f6' : '#111827';

  if (backHighlighterStrokes.length) {
    const { ctx } = prepareOverlayCanvas(hostEl, 'exg-pen-back-canvas-layer', w, h, dpr);
    for (const s of backHighlighterStrokes) {
      drawRichStroke(ctx, {
        ...s,
        points: s.points.map((pt) => ({ x: pt.x * w, y: pt.y * h, pressure: pt.pressure }))
      }, { scale: 3.4, isDarkBg: darkBg, inkCss });
    }
  } else {
    hostEl.querySelector(':scope > canvas.exg-pen-back-canvas-layer')?.remove();
  }

  if (frontRichStrokes.length) {
    const { ctx } = prepareOverlayCanvas(hostEl, 'exg-pen-canvas-layer', w, h, dpr);
    for (const s of frontRichStrokes) {
      drawRichStroke(ctx, {
        ...s,
        points: s.points.map((pt) => ({ x: pt.x * w, y: pt.y * h, pressure: pt.pressure }))
      }, { scale: 3.4, isDarkBg: darkBg, inkCss });
    }
  } else {
    hostEl.querySelector(':scope > canvas.exg-pen-canvas-layer')?.remove();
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
  let liveCanvas = null;
  let lassoOverlayCanvas = null;
  let lassoBoxEl = null;
  let quickShapeTimer = 0;
  let lockedScrollEl = null;
  let barrelEraserActive = false;

  const undoStack = [];
  const redoStack = [];

  function captureSnapshot() {
    return {
      textMap: JSON.stringify(loadPenTextMarksMap()),
      strokesMap: JSON.stringify(loadFreeStrokesMap())
    };
  }

  function pushUndoSnapshot() {
    undoStack.push(captureSnapshot());
    while (undoStack.length > MAX_UNDO_STEPS) undoStack.shift();
    redoStack.length = 0;
  }

  function performUndo() {
    if (!undoStack.length) {
      onToast('Nada para desfazer.');
      return;
    }
    redoStack.push(captureSnapshot());
    const snap = undoStack.pop();
    try {
      savePenTextMarksMap(JSON.parse(snap.textMap || '{}'));
      saveFreeStrokesMap(JSON.parse(snap.strokesMap || '{}'));
    } catch (err) { /* noop */ }
    clearLassoSelection();
    repaintAllInScope();
    renderStatusPill();
    onMarksChanged('');
    onToast('Ação desfeita.');
  }

  function performRedo() {
    if (!redoStack.length) {
      onToast('Nada para refazer.');
      return;
    }
    undoStack.push(captureSnapshot());
    const snap = redoStack.pop();
    try {
      savePenTextMarksMap(JSON.parse(snap.textMap || '{}'));
      saveFreeStrokesMap(JSON.parse(snap.strokesMap || '{}'));
    } catch (err) { /* noop */ }
    clearLassoSelection();
    repaintAllInScope();
    renderStatusPill();
    onMarksChanged('');
    onToast('Ação refeita.');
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
  selBar.setAttribute('data-ai-no-translate', '1');
  selBar.style.cssText = 'position:fixed;left:50%;transform:translateX(-50%);bottom:104px;'
    + 'z-index:1496;display:none;gap:6px;align-items:center;flex-wrap:wrap;justify-content:center;'
    + 'background:#282a2e;color:#f2f3f5;border:1px solid rgba(255,255,255,.15);'
    + 'border-radius:14px;padding:7px 11px;font-size:12px;font-weight:700;'
    + 'box-shadow:0 10px 28px rgba(0,0,0,.42);max-width:calc(100vw - 20px);';
  document.body.appendChild(selBar);

  function clearLassoSelection() {
    lassoSelection = null;
    if (lassoBoxEl) {
      lassoBoxEl.remove();
      lassoBoxEl = null;
    }
    selBar.style.display = 'none';
    selBar.innerHTML = '';
  }

  function computeLassoClientBounds(sel) {
    if (!sel) return null;
    let minX = Infinity; let minY = Infinity; let maxX = -Infinity; let maxY = -Infinity;
    const sMap = loadFreeStrokesMap();
    scopeEl.querySelectorAll('[data-exg-canvas-key]').forEach((host) => {
      const key = host.getAttribute('data-exg-canvas-key');
      const strokes = sMap[key] || [];
      if (!strokes.length) return;
      const r = host.getBoundingClientRect();
      const w = Math.max(1, host.scrollWidth || r.width);
      const h = Math.max(1, host.scrollHeight || r.height);
      strokes.forEach((st) => {
        if (!sel.strokeIds.has(st.id)) return;
        const pts = Array.isArray(st.points) && st.points.length
          ? st.points
          : [{ x: st.x1 || 0, y: st.y1 || 0 }, { x: st.x2 || 0, y: st.y2 || 0 }];
        pts.forEach((p) => {
          const cx = r.left + p.x * w - (host.scrollLeft || 0);
          const cy = r.top + p.y * h - (host.scrollTop || 0);
          minX = Math.min(minX, cx); maxX = Math.max(maxX, cx);
          minY = Math.min(minY, cy); maxY = Math.max(maxY, cy);
        });
      });
    });
    scopeEl.querySelectorAll('.exg-mk[data-mk-ids]').forEach((span) => {
      const ids = (span.getAttribute('data-mk-ids') || '').split(',');
      if (!ids.some((id) => sel.markIds.has(id))) return;
      const r = span.getBoundingClientRect();
      minX = Math.min(minX, r.left); maxX = Math.max(maxX, r.right);
      minY = Math.min(minY, r.top); maxY = Math.max(maxY, r.bottom);
    });
    if (!Number.isFinite(minX)) return null;
    return {
      left: minX - 8,
      top: minY - 8,
      width: Math.max(28, (maxX - minX) + 16),
      height: Math.max(24, (maxY - minY) + 16)
    };
  }

  function renderLassoBox() {
    if (lassoBoxEl) {
      lassoBoxEl.remove();
      lassoBoxEl = null;
    }
    if (!lassoSelection || !lassoSelection.strokeIds.size) return;
    const b = computeLassoClientBounds(lassoSelection);
    if (!b) return;

    const box = document.createElement('div');
    box.className = 'exg-lasso-box';
    box.setAttribute('data-bref-skip', '1');
    box.style.left = `${Math.round(b.left)}px`;
    box.style.top = `${Math.round(b.top)}px`;
    box.style.width = `${Math.round(b.width)}px`;
    box.style.height = `${Math.round(b.height)}px`;

    const handle = document.createElement('div');
    handle.className = 'exg-lasso-resize';
    handle.title = 'Arraste para redimensionar os traços selecionados';
    box.appendChild(handle);
    document.body.appendChild(box);
    lassoBoxEl = box;

    // Mover traços arrastando a caixa
    box.addEventListener('pointerdown', (ev) => {
      if (ev.target === handle) return;
      ev.preventDefault();
      ev.stopPropagation();
      pushUndoSnapshot();
      const startX = ev.clientX;
      const startY = ev.clientY;
      let prevDx = 0;
      let prevDy = 0;

      const onMove = (e2) => {
        const dx = e2.clientX - startX;
        const dy = e2.clientY - startY;
        const stepX = dx - prevDx;
        const stepY = dy - prevDy;
        prevDx = dx;
        prevDy = dy;
        box.style.left = `${Math.round(b.left + dx)}px`;
        box.style.top = `${Math.round(b.top + dy)}px`;

        const sMap = loadFreeStrokesMap();
        scopeEl.querySelectorAll('[data-exg-canvas-key]').forEach((host) => {
          const key = host.getAttribute('data-exg-canvas-key');
          const list = sMap[key];
          if (!Array.isArray(list) || !list.length) return;
          const r = host.getBoundingClientRect();
          const w = Math.max(1, host.scrollWidth || r.width);
          const h = Math.max(1, host.scrollHeight || r.height);
          const dnx = stepX / w;
          const dny = stepY / h;
          let dirty = false;
          list.forEach((st) => {
            if (!lassoSelection.strokeIds.has(st.id)) return;
            dirty = true;
            if (Array.isArray(st.points)) {
              st.points = st.points.map((p) => ({
                ...p,
                x: Math.max(0, Math.min(1, p.x + dnx)),
                y: Math.max(0, Math.min(1, p.y + dny))
              }));
            }
            if (Number.isFinite(st.x1)) st.x1 = Math.max(0, Math.min(1, st.x1 + dnx));
            if (Number.isFinite(st.y1)) st.y1 = Math.max(0, Math.min(1, st.y1 + dny));
            if (Number.isFinite(st.x2)) st.x2 = Math.max(0, Math.min(1, st.x2 + dnx));
            if (Number.isFinite(st.y2)) st.y2 = Math.max(0, Math.min(1, st.y2 + dny));
          });
          if (dirty) {
            saveFreeStrokesMap(sMap);
            renderFreehandStrokesForContainer(host, key);
          }
        });
      };
      const onUp = () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        renderLassoBox();
      };
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
    });

    // Redimensionar traços pelo canto inferior direito
    handle.addEventListener('pointerdown', (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      pushUndoSnapshot();
      const startX = ev.clientX;
      const startY = ev.clientY;
      const origStrokesMap = JSON.parse(JSON.stringify(loadFreeStrokesMap()));

      const onMove = (e2) => {
        const newW = Math.max(24, b.width + (e2.clientX - startX));
        const newH = Math.max(24, b.height + (e2.clientY - startY));
        const sx = newW / Math.max(1, b.width);
        const sy = newH / Math.max(1, b.height);
        box.style.width = `${Math.round(newW)}px`;
        box.style.height = `${Math.round(newH)}px`;

        const sMap = JSON.parse(JSON.stringify(origStrokesMap));
        scopeEl.querySelectorAll('[data-exg-canvas-key]').forEach((host) => {
          const key = host.getAttribute('data-exg-canvas-key');
          const list = sMap[key];
          if (!Array.isArray(list) || !list.length) return;
          const r = host.getBoundingClientRect();
          const w = Math.max(1, host.scrollWidth || r.width);
          const h = Math.max(1, host.scrollHeight || r.height);
          const originNx = ((b.left + 8) - r.left + (host.scrollLeft || 0)) / w;
          const originNy = ((b.top + 8) - r.top + (host.scrollTop || 0)) / h;
          let dirty = false;
          list.forEach((st) => {
            if (!lassoSelection.strokeIds.has(st.id)) return;
            dirty = true;
            if (Array.isArray(st.points)) {
              st.points = st.points.map((p) => ({
                ...p,
                x: Math.max(0, Math.min(1, originNx + (p.x - originNx) * sx)),
                y: Math.max(0, Math.min(1, originNy + (p.y - originNy) * sy))
              }));
            }
          });
          if (dirty) {
            saveFreeStrokesMap(sMap);
            renderFreehandStrokesForContainer(host, key);
          }
        });
      };
      const onUp = () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        renderLassoBox();
      };
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
    });
  }

  function renderSelBar() {
    if (!lassoSelection || (!lassoSelection.strokeIds.size && !lassoSelection.markIds.size && !lassoSelection.extractedText)) {
      clearLassoSelection();
      return;
    }
    const total = lassoSelection.strokeIds.size + lassoSelection.markIds.size;
    const btnCss = 'border:1px solid rgba(255,255,255,.16);background:rgba(255,255,255,.09);color:#fff;border-radius:9px;padding:0 11px;min-height:36px;font-size:12px;font-weight:700;cursor:pointer;';
    const label = total > 0
      ? `${total} ${total === 1 ? 'item selecionado' : 'itens selecionados'}`
      : 'Texto capturado pelo laço';

    selBar.innerHTML = `
      <span style="padding:0 4px;color:#cbd5e1;">${label}</span>
      ${total > 0 ? `
        <button type="button" data-sel="recolor" style="${btnCss}">Mudar cor</button>
        ${lassoSelection.strokeIds.size > 0 ? `<button type="button" data-sel="duplicate" style="${btnCss}">Duplicar</button>` : ''}
      ` : ''}
      ${lassoSelection.extractedText ? `<button type="button" data-sel="copy-text" style="${btnCss}">Copiar texto</button>` : ''}
      ${total > 0 ? `<button type="button" data-sel="delete" style="${btnCss};color:#fca5a5;">Apagar</button>` : ''}
      <button type="button" data-sel="clear" style="${btnCss}">Concluir</button>
    `;
    selBar.style.display = 'flex';
    renderLassoBox();

    const pos = computeLassoClientBounds(lassoSelection);
    if (pos) {
      const topTarget = pos.top > 72 ? Math.max(12, pos.top - 54) : Math.min(window.innerHeight - 130, pos.top + pos.height + 10);
      selBar.style.top = `${Math.round(topTarget)}px`;
      selBar.style.bottom = 'auto';
    } else {
      selBar.style.top = 'auto';
      selBar.style.bottom = '104px';
    }

    selBar.querySelectorAll('[data-sel]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const act = btn.getAttribute('data-sel');
        if (act === 'clear') {
          clearLassoSelection();
          return;
        }
        if (act === 'copy-text') {
          const txt = lassoSelection.extractedText || '';
          try {
            await navigator.clipboard.writeText(txt);
            onToast('Texto copiado para a área de transferência.');
          } catch (e) {
            onToast('Não foi possível copiar automaticamente neste aparelho.');
          }
          clearLassoSelection();
          return;
        }
        pushUndoSnapshot();
        const hex = getPenMarkupState().colorHex || '#1a82f7';

        if (act === 'duplicate') {
          const sMap = loadFreeStrokesMap();
          const newIds = new Set();
          Object.keys(sMap).forEach((key) => {
            const list = sMap[key] || [];
            const copies = [];
            list.forEach((st) => {
              if (!lassoSelection.strokeIds.has(st.id)) return;
              const copyId = genId('pfs');
              newIds.add(copyId);
              copies.push({
                ...JSON.parse(JSON.stringify(st)),
                id: copyId,
                points: Array.isArray(st.points)
                  ? st.points.map((p) => ({ ...p, x: Math.min(0.99, p.x + 0.018), y: Math.min(0.99, p.y + 0.018) }))
                  : undefined,
                x1: Number.isFinite(st.x1) ? Math.min(0.99, st.x1 + 0.018) : st.x1,
                y1: Number.isFinite(st.y1) ? Math.min(0.99, st.y1 + 0.018) : st.y1,
                x2: Number.isFinite(st.x2) ? Math.min(0.99, st.x2 + 0.018) : st.x2,
                y2: Number.isFinite(st.y2) ? Math.min(0.99, st.y2 + 0.018) : st.y2,
                updatedAt: Date.now()
              });
            });
            if (copies.length) sMap[key] = [...list, ...copies];
          });
          saveFreeStrokesMap(sMap);
          lassoSelection = { strokeIds: newIds, markIds: new Set(), extractedText: '' };
          repaintAllInScope();
          renderSelBar();
          onToast('Seleção duplicada.');
          return;
        }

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

        clearLassoSelection();
        repaintAllInScope();
        onMarksChanged('');
        renderStatusPill();
      });
    });
  }

  function dockStateFromPen(st) {
    return {
      tool: barrelEraserActive ? 'eraser' : (st.dockTool || 'pen'),
      color: st.colorHex || '#08090b',
      size: st.size || 0.2,
      eraserMode: st.eraserMode === 'spot' ? 'area' : (st.eraserMode === 'circle' ? 'circle' : 'stroke'),
      fingerWrite: Boolean(st.fingerWrite),
      collapsed: Boolean(st.collapsed)
    };
  }

  function handleBulkTapeToggle(revealAll) {
    const sMap = loadFreeStrokesMap();
    let changed = 0;
    scopeEl.querySelectorAll('[data-exg-canvas-key]').forEach((host) => {
      const key = host.getAttribute('data-exg-canvas-key');
      const list = sMap[key];
      if (!Array.isArray(list)) return;
      list.forEach((st) => {
        if (st.tool === 'tape' && Boolean(st.revealed) !== revealAll) {
          if (changed === 0) pushUndoSnapshot();
          st.revealed = revealAll;
          changed++;
        }
      });
    });
    if (changed > 0) {
      saveFreeStrokesMap(sMap);
      refreshAllFreehandCanvases();
      onToast(revealAll ? 'Fitas reveladas.' : 'Fitas cobertas novamente.');
    } else {
      onToast('Nenhuma fita de estudo para alterar nesta tela.');
    }
  }

  function handleClearVisibleStrokes() {
    const sMap = loadFreeStrokesMap();
    let removed = 0;
    scopeEl.querySelectorAll('[data-exg-canvas-key]').forEach((host) => {
      const r = host.getBoundingClientRect();
      if (r.bottom < 0 || r.top > window.innerHeight) return;
      const key = host.getAttribute('data-exg-canvas-key');
      if (Array.isArray(sMap[key]) && sMap[key].length) {
        if (removed === 0) pushUndoSnapshot();
        removed += sMap[key].length;
        delete sMap[key];
      }
    });
    if (removed > 0) {
      saveFreeStrokesMap(sMap);
      refreshAllFreehandCanvases();
      onToast('Traços da página limpos (use Desfazer se precisar restaurar).');
    } else {
      onToast('Nenhum traço livre visível nesta página.');
    }
  }

  function renderStatusPill() {
    if (destroyed) return;
    const st = getPenMarkupState();
    if (!st.active && !barrelEraserActive) {
      if (dock) { dock.destroy(); dock = null; }
      dockHost.style.display = 'none';
      clearLassoSelection();
      return;
    }
    dockHost.style.display = 'block';
    if (!dock) {
      dock = mountStylusDock({
        hostEl: dockHost,
        context: 'marcacoes',
        initialState: dockStateFromPen(st),
        onStateChange: (next) => {
          const cur = getPenMarkupState();
          setPenMarkupTool({
            active: true,
            collapsed: Boolean(next.collapsed),
            fingerWrite: Boolean(next.fingerWrite),
            dockTool: next.tool,
            colorHex: next.color,
            size: next.size,
            subtype: next.subtype,
            opacity: next.opacity,
            quickShape: next.quickShape,
            textAction: next.textAction,
            highlightMode: next.highlightMode,
            tapeMode: next.tapeMode,
            tapeStyle: next.tapeStyle,
            eraserMode: next.eraserMode === 'area' ? 'spot' : (next.eraserMode === 'circle' ? 'circle' : 'stroke'),
            eraserFilter: next.eraserFilter || 'all',
            lassoMode: next.lassoMode || 'free',
            precisionMode: next.precisionMode,
            shapePreset: next.shapePreset || 'auto',
            shapeFill: Boolean(next.shapeFill),
            laserMode: next.laserMode || 'trail',
            laserDuration: next.laserDuration,
            laserColor: next.laserColor || '#ff2626',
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
          } else if (action === 'redo') {
            performRedo();
          } else if (action === 'tape-reveal-all') {
            handleBulkTapeToggle(true);
          } else if (action === 'tape-cover-all') {
            handleBulkTapeToggle(false);
          } else if (action === 'clear-page') {
            handleClearVisibleStrokes();
          }
        }
      });
      // Sincroniza estado inicial completo do perfil da ferramenta ativa
      const initialDockState = dock.getState();
      if (initialDockState && initialDockState.tool) {
        penState.colorHex = initialDockState.color || penState.colorHex;
        penState.size = initialDockState.size || penState.size;
        penState.subtype = initialDockState.subtype || penState.subtype;
        penState.opacity = initialDockState.opacity ?? penState.opacity;
        penState.highlightMode = initialDockState.highlightMode || penState.highlightMode;
        penState.textAction = initialDockState.textAction || penState.textAction;
        penState.tapeMode = initialDockState.tapeMode || penState.tapeMode;
        penState.tapeStyle = initialDockState.tapeStyle || penState.tapeStyle;
        penState.shapePreset = initialDockState.shapePreset || penState.shapePreset;
        penState.shapeFill = Boolean(initialDockState.shapeFill);
      }
    } else {
      dock.setState(dockStateFromPen(st));
    }
    dock.setHwEraserHeld(barrelEraserActive);
  }

  function clearLivePreview() {
    clearTimeout(quickShapeTimer);
    if (liveCanvas) {
      liveCanvas.remove();
      liveCanvas = null;
    }
    if (lassoOverlayCanvas) {
      lassoOverlayCanvas.remove();
      lassoOverlayCanvas = null;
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
      if (dockHost.contains(el) || selBar.contains(el) || (lassoBoxEl && lassoBoxEl.contains(el))) continue;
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

    // Se encontrou um .exg-markup-root sem data-exg-canvas-key ancestral, promove a superfície na hora
    if (!canvasHost && rootEl) {
      const verseList = rootEl.closest('.verse-list');
      const card = rootEl.closest('.cmt-entry-card, .dict-entry-card, .lib-epub-article');
      if (verseList) {
        if (!verseList.getAttribute('data-exg-canvas-key')) {
          const fv = verseList.querySelector('.verse-item[data-book][data-chapter]');
          if (fv) verseList.setAttribute('data-exg-canvas-key', `bible-chapter:${fv.getAttribute('data-book')}:${fv.getAttribute('data-chapter')}`);
        }
        canvasHost = verseList;
      } else if (card) {
        if (!card.getAttribute('data-exg-canvas-key')) {
          const tk = rootEl.getAttribute('data-exg-target-key') || 'surface';
          card.setAttribute('data-exg-canvas-key', `canvas:${tk}`);
        }
        canvasHost = card;
      } else {
        const tk = rootEl.getAttribute('data-exg-target-key');
        const block = (rootEl.tagName === 'SPAN' || rootEl.tagName === 'A') ? rootEl.parentElement : rootEl;
        if (block && tk) {
          if (!block.getAttribute('data-exg-canvas-key')) block.setAttribute('data-exg-canvas-key', `canvas:${tk}`);
          canvasHost = block;
        }
      }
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

  function tryToggleTapeAtClientPoint(clientX, clientY) {
    const { canvasHost } = findTargetsUnderPoint(clientX, clientY);
    const canvasKey = canvasHost ? canvasHost.getAttribute('data-exg-canvas-key') : '';
    if (!canvasHost || !canvasKey) return false;
    const pt = getHostPoint(canvasHost, clientX, clientY);
    const tapes = getFreeStrokesForCanvas(canvasKey).filter((x) => x.tool === 'tape');
    if (!tapes.length) return false;
    const hit = [...tapes].reverse().find((x) => strokeHitTest(
      { ...x, points: (x.points || []).map((q) => ({ x: q.x * pt.w, y: q.y * pt.h })) },
      { x: pt.px, y: pt.py },
      Math.max(22, Number(x.widthMm || 1) * 18)
    ));
    if (!hit) return false;
    pushUndoSnapshot();
    const map = loadFreeStrokesMap();
    const rec = (map[canvasKey] || []).find((x) => x.id === hit.id);
    if (!rec) return false;
    rec.revealed = !rec.revealed;
    saveFreeStrokesMap(map);
    renderFreehandStrokesForContainer(canvasHost, canvasKey);
    return true;
  }

  function applyPenEraseAtPoint(ev, sessionObj = null) {
    const st = getPenMarkupState();
    const eMode = st.eraserMode === 'spot' ? 'spot' : 'stroke';
    const eFilter = st.eraserFilter || 'all';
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
        const snapshotBefore = captureSnapshot();
        const removedStrokes = eraseFreeStrokesAtPoint(canvasKey, pt.px, pt.py, pt.w, pt.h, eMode, eFilter, st.size);
        if (removedStrokes > 0) {
          if (sessionObj && !sessionObj.undoRecorded) {
            undoStack.push(snapshotBefore);
            while (undoStack.length > MAX_UNDO_STEPS) undoStack.shift();
            redoStack.length = 0;
            sessionObj.undoRecorded = true;
          }
          renderFreehandStrokesForContainer(canvasHost, canvasKey);
          erasedSomething = true;
        }
      }
    }

    if (rootEl && eFilter !== 'tape') {
      const targetKey = rootEl.getAttribute('data-exg-target-key') || '';
      const existingMarks = targetKey ? getPenTextMarksForTarget(targetKey) : [];
      if (targetKey && existingMarks.length > 0) {
        const { nodes } = collectValidTextNodes(rootEl);
        if (nodes.length) {
          const flatText = nodes.map((n) => n.node.nodeValue || '').join('');
          const off = findFlatOffsetAtPoint(rootEl, nodes, ev.clientX, ev.clientY);
          const wb = expandToWordBounds(flatText, off, nodes);
          if (wb) {
            const snapshotBefore = captureSnapshot();
            const removedTxt = erasePenTextMarksAt(targetKey, wb.start, wb.end, eMode, eFilter);
            if (removedTxt > 0) {
              if (sessionObj && !sessionObj.undoRecorded) {
                undoStack.push(snapshotBefore);
                while (undoStack.length > MAX_UNDO_STEPS) undoStack.shift();
                redoStack.length = 0;
                sessionObj.undoRecorded = true;
              }
              applyExegesisMarksToElement(rootEl);
              erasedSomething = true;
            }
          }
        }
      }

      if (mkSpan && eMode === 'stroke' && eFilter === 'all') {
        const ids = (mkSpan.getAttribute('data-mk-ids') || '').split(',').filter((id) => id && !id.startsWith('ptm_'));
        if (ids.length) {
          ensureUndoRecorded();
          Promise.all(ids.map((id) => deleteExegesisMark(id).catch(() => {}))).then(() => {
            onMarksChanged(targetKey);
          });
          erasedSomething = true;
        }
      }
    }

    return erasedSomething;
  }

  function drawLiveStrokeSession(sess) {
    if (!liveCanvas || !sess || !sess.host) return;
    const w = sess.hostW;
    const h = sess.hostH;
    const dpr = sess.dpr || 1;
    const ctx = liveCanvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    const pxPoints = sess.points.map((p) => ({
      x: p.x * w,
      y: p.y * h,
      pressure: p.pressure
    }));
    drawRichStroke(ctx, {
      tool: sess.tool,
      hex: sess.hex,
      widthMm: sess.size,
      subtype: sess.subtype,
      opacity: sess.opacity,
      shape: sess.snappedShape || (sess.tool === 'precision' && sess.shapePreset !== 'auto' ? sess.shapePreset : ''),
      shapeFill: sess.shapeFill,
      tapeMode: sess.tapeMode,
      tapeStyle: sess.tapeStyle,
      points: pxPoints
    }, { scale: 3.4, isDarkBg: isDarkThemeActive(), inkCss: isDarkThemeActive() ? '#f3f4f6' : '#111827' });
  }

  function drawLassoLiveOverlay(points, mode, isEraserCircle = false) {
    if (!lassoOverlayCanvas || !points.length) return;
    const ctx = lassoOverlayCanvas.getContext('2d');
    ctx.clearRect(0, 0, lassoOverlayCanvas.width, lassoOverlayCanvas.height);
    ctx.save();
    ctx.strokeStyle = isEraserCircle ? '#ef4444' : '#1a82f7';
    ctx.fillStyle = isEraserCircle ? 'rgba(239, 68, 68, 0.10)' : 'rgba(26, 130, 247, 0.09)';
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 5]);
    ctx.beginPath();
    if (mode === 'rect' && points.length >= 2) {
      const a = points[0];
      const b = points[points.length - 1];
      ctx.rect(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.abs(b.x - a.x), Math.abs(b.y - a.y));
    } else {
      points.forEach((p, idx) => {
        if (idx === 0) ctx.moveTo(p.x, p.y);
        else ctx.lineTo(p.x, p.y);
      });
      if (points.length > 2) ctx.closePath();
    }
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  function isPointerAllowed(ev, st, isHardwareEraser) {
    if (ev.pointerType === 'pen') return true;
    if (isHardwareEraser) return true;
    if (!st.active) return false;
    if (ev.pointerType === 'mouse') return true;
    if (ev.pointerType === 'touch' && st.fingerWrite) return true;
    return false;
  }

  // Toque simples (mesmo com dedo ou outra ferramenta) em uma fita de estudo revela ou cobre
  const onScopeClick = (ev) => {
    if (destroyed) return;
    if (ev.target && ev.target.closest && ev.target.closest('button, a, input, select, textarea, .gb-dock')) return;
    const sel = window.getSelection ? window.getSelection() : null;
    if (sel && !sel.isCollapsed && String(sel.toString() || '').trim().length > 0) return;
    if (tryToggleTapeAtClientPoint(ev.clientX, ev.clientY)) {
      ev.preventDefault();
      ev.stopPropagation();
    }
  };

  const onPointerDown = (ev) => {
    if (destroyed) return;
    if (ev.button && ev.button !== 0 && ev.button !== 5 && ev.button !== 2) return;

    const st = getPenMarkupState();
    const isHardwareEraser = ev.pointerType === 'pen' && isStylusEraserHeld(ev);
    barrelEraserActive = isHardwareEraser;

    if (!st.active && !isHardwareEraser) return;
    if (!isPointerAllowed(ev, st, isHardwareEraser)) return;

    if (ev.target && ev.target.closest && (
      ev.target.closest('button, a, input, select, textarea, .gb-dock, .exg-lasso-box')
      || dockHost.contains(ev.target)
      || selBar.contains(ev.target)
    )) {
      return;
    }

    if (lassoSelection) {
      clearLassoSelection();
    }

    ev.preventDefault();
    activePenPointerId = ev.pointerId;

    const scrollHost = (ev.target && ev.target.closest && ev.target.closest('#reader-scroll, .exg-rep-scroll, .lib-reader-scroll')) || scopeEl;
    lockedScrollEl = scrollHost;
    lockedScrollEl.style.touchAction = 'none';

    try { scopeEl.setPointerCapture(ev.pointerId); } catch (err) { /* noop */ }

    const dockTool = isHardwareEraser ? 'eraser' : (st.dockTool || 'pen');

    if (dockTool === 'eraser') {
      if (!isHardwareEraser && st.eraserMode === 'circle') {
        lassoOverlayCanvas = document.createElement('canvas');
        lassoOverlayCanvas.className = 'exg-lasso-overlay';
        lassoOverlayCanvas.width = window.innerWidth;
        lassoOverlayCanvas.height = window.innerHeight;
        document.body.appendChild(lassoOverlayCanvas);
        penSession = { mode: 'eraser-circle', points: [{ x: ev.clientX, y: ev.clientY }] };
        return;
      }
      penSession = { mode: 'eraser', fromHold: isHardwareEraser, undoRecorded: false };
      renderStatusPill();
      applyPenEraseAtPoint(ev, penSession);
      return;
    }

    if (dockTool === 'laser') {
      if (!laserCanvas) {
        laserCanvas = document.createElement('canvas');
        laserCanvas.setAttribute('aria-hidden', 'true');
        laserCanvas.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:1480;';
        document.body.appendChild(laserCanvas);
      }
      if (laserCanvas.width !== window.innerWidth || laserCanvas.height !== window.innerHeight) {
        laserCanvas.width = window.innerWidth;
        laserCanvas.height = window.innerHeight;
      }
      if (!laser) laser = createLaserOverlay(laserCanvas);
      laser.setOptions({
        mode: st.laserMode || 'trail',
        durationMs: Number.isFinite(Number(st.laserDuration)) ? Number(st.laserDuration) : 1800,
        color: st.laserColor || '#ff2626'
      });
      laser.startStroke();
      laser.addPoint(ev.clientX, ev.clientY);
      penSession = { mode: 'laser' };
      return;
    }

    if (dockTool === 'lasso') {
      lassoOverlayCanvas = document.createElement('canvas');
      lassoOverlayCanvas.className = 'exg-lasso-overlay';
      lassoOverlayCanvas.width = window.innerWidth;
      lassoOverlayCanvas.height = window.innerHeight;
      document.body.appendChild(lassoOverlayCanvas);
      penSession = {
        mode: 'lasso',
        lassoMode: st.lassoMode || 'free',
        points: [{ x: ev.clientX, y: ev.clientY }]
      };
      return;
    }

    const { rootEl, canvasHost } = findTargetsUnderPoint(ev.clientX, ev.clientY);

    // Verifica se a ação deve seguir palavras do texto (Marca-texto em "Seguir texto" ou Caneta em Sublinhar/Contornar/Cor da letra)
    const wantsTextLayer = (dockTool === 'highlighter' && (st.highlightMode || 'text') === 'text')
      || (dockTool === 'pen' && ['underline', 'box', 'text'].includes(st.textAction));

    if (wantsTextLayer && rootEl) {
      const { nodes } = collectValidTextNodes(rootEl);
      if (nodes.length) {
        const flatText = nodes.map((n) => n.node.nodeValue || '').join('');
        const hitOff = findFlatOffsetAtPoint(rootEl, nodes, ev.clientX, ev.clientY);
        const wb = expandToWordBounds(flatText, hitOff, nodes);
        if (wb) {
          const textLayer = dockTool === 'highlighter' ? 'highlight' : st.textAction;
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
            layer: textLayer,
            hex: st.colorHex,
            opacity: dockTool === 'highlighter' ? (st.opacity ?? 0.36) : 1
          };
          applyExegesisMarksToElement(rootEl, [], {
            id: 'preview',
            startOffset: wb.start,
            endOffset: wb.end,
            layer: textLayer,
            hex: st.colorHex,
            opacity: penSession.opacity,
            updatedAt: Date.now()
          });
          return;
        }
      }
    }

    // Superfície de canvas (Caneta livre, Lápis, Fita, Formas e Marca-texto reto/livre ou sobre PDF)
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

    // Fita: se tocou em uma fita existente, alterna revelar/cobrir sem criar outra por cima
    if (dockTool === 'tape') {
      const tapes = getFreeStrokesForCanvas(canvasKey).filter((x) => x.tool === 'tape');
      const hit = [...tapes].reverse().find((x) => strokeHitTest(
        { ...x, points: (x.points || []).map((pt) => ({ x: pt.x * startPt.w, y: pt.y * startPt.h })) },
        { x: startPt.px, y: startPt.py },
        Math.max(22, Number(x.widthMm || 1) * 18)
      ));
      if (hit) {
        penSession = {
          mode: 'tape-maybe-toggle',
          host: canvasHost,
          canvasKey,
          hitId: hit.id,
          startClientX: ev.clientX,
          startClientY: ev.clientY,
          startPt
        };
        return;
      }
    }

    const dpr = computeSafeCanvasDpr(startPt.w, startPt.h);
    clearLivePreview();
    liveCanvas = document.createElement('canvas');
    liveCanvas.className = 'exg-pen-live-canvas';
    liveCanvas.setAttribute('aria-hidden', 'true');
    liveCanvas.width = Math.max(1, Math.round(startPt.w * dpr));
    liveCanvas.height = Math.max(1, Math.round(startPt.h * dpr));
    liveCanvas.style.width = `${startPt.w}px`;
    liveCanvas.style.height = `${startPt.h}px`;
    if (dockTool === 'highlighter') {
      liveCanvas.style.zIndex = '4';
      if (!isDarkThemeActive()) liveCanvas.style.mixBlendMode = 'multiply';
    }
    canvasHost.appendChild(liveCanvas);

    const isStraightLine = (dockTool === 'highlighter' && st.highlightMode === 'straight')
      || (dockTool === 'tape' && (st.tapeMode || 'straight') === 'straight')
      || (dockTool === 'precision' && st.shapePreset && st.shapePreset !== 'auto');

    penSession = {
      mode: 'free',
      host: canvasHost,
      hostW: startPt.w,
      hostH: startPt.h,
      dpr,
      canvasKey,
      tool: dockTool,
      hex: st.colorHex,
      size: st.size || 0.6,
      subtype: st.subtype || '',
      opacity: st.opacity ?? (dockTool === 'highlighter' ? 0.36 : 1),
      quickShape: Boolean(st.quickShape),
      shapePreset: st.shapePreset || 'auto',
      shapeFill: Boolean(st.shapeFill),
      tapeMode: st.tapeMode || 'straight',
      tapeStyle: st.tapeStyle || 'striped-blue',
      straightTwoPoint: isStraightLine,
      snappedShape: '',
      points: [{ x: startPt.nx, y: startPt.ny, pressure: ev.pressure > 0 ? ev.pressure : 0.5 }]
    };
    drawLiveStrokeSession(penSession);
  };

  const onPointerMove = (ev) => {
    if (destroyed) return;

    if (activePenPointerId === null) {
      if (ev.pointerType === 'pen') {
        const hoverBarrel = isStylusEraserHeld(ev);
        if (hoverBarrel !== barrelEraserActive) {
          barrelEraserActive = hoverBarrel;
          renderStatusPill();
        }
      }
      return;
    }

    if (ev.pointerId !== activePenPointerId || !penSession) return;
    ev.preventDefault();

    if (ev.pointerType === 'pen') {
      const barrelNow = isStylusEraserHeld(ev);
      if (barrelNow && penSession.mode !== 'eraser') {
        barrelEraserActive = true;
        clearLivePreview();
        penSession = { mode: 'eraser', fromHold: true, undoRecorded: false };
        renderStatusPill();
      } else if (!barrelNow && penSession.mode === 'eraser' && penSession.fromHold) {
        barrelEraserActive = false;
        penSession = { mode: 'hold-released', undoRecorded: false };
        renderStatusPill();
        return;
      }
    }

    if (penSession.mode === 'eraser') {
      applyPenEraseAtPoint(ev, penSession);
      return;
    }

    if (penSession.mode === 'eraser-circle') {
      penSession.points.push({ x: ev.clientX, y: ev.clientY });
      drawLassoLiveOverlay(penSession.points, 'free', true);
      return;
    }

    if (penSession.mode === 'laser') {
      laser?.addPoint(ev.clientX, ev.clientY);
      return;
    }

    if (penSession.mode === 'lasso') {
      penSession.points.push({ x: ev.clientX, y: ev.clientY });
      drawLassoLiveOverlay(penSession.points, penSession.lassoMode, false);
      return;
    }

    if (penSession.mode === 'tape-maybe-toggle') {
      if (Math.hypot(ev.clientX - penSession.startClientX, ev.clientY - penSession.startClientY) > 10) {
        // Virou desenho de nova fita em vez de toque simples
        const st = getPenMarkupState();
        const sPt = penSession.startPt;
        const dpr = computeSafeCanvasDpr(sPt.w, sPt.h);
        liveCanvas = document.createElement('canvas');
        liveCanvas.className = 'exg-pen-live-canvas';
        liveCanvas.width = Math.max(1, Math.round(sPt.w * dpr));
        liveCanvas.height = Math.max(1, Math.round(sPt.h * dpr));
        liveCanvas.style.width = `${sPt.w}px`;
        liveCanvas.style.height = `${sPt.h}px`;
        penSession.host.appendChild(liveCanvas);
        penSession = {
          mode: 'free',
          host: penSession.host,
          hostW: sPt.w,
          hostH: sPt.h,
          dpr,
          canvasKey: penSession.canvasKey,
          tool: 'tape',
          hex: st.colorHex,
          size: st.size || 1.0,
          tapeMode: st.tapeMode || 'straight',
          tapeStyle: st.tapeStyle || 'striped-blue',
          straightTwoPoint: (st.tapeMode || 'straight') === 'straight',
          points: [{ x: sPt.nx, y: sPt.ny, pressure: 0.5 }]
        };
      }
      return;
    }

    if (penSession.mode === 'free') {
      const pt = getHostPoint(penSession.host, ev.clientX, ev.clientY);
      const pr = ev.pressure > 0 ? ev.pressure : 0.5;
      if (penSession.straightTwoPoint) {
        penSession.points = [penSession.points[0], { x: pt.nx, y: pt.ny, pressure: pr }];
        drawLiveStrokeSession(penSession);
        return;
      }

      const last = penSession.points[penSession.points.length - 1];
      if (Math.hypot((pt.nx - last.x) * pt.w, (pt.ny - last.y) * pt.h) < 2.2) return;
      if (penSession.snappedShape) {
        // Se continuar movendo após encaixar forma, atualiza extremidade final da forma
        penSession.points = [penSession.points[0], { x: pt.nx, y: pt.ny, pressure: pr }];
        drawLiveStrokeSession(penSession);
        return;
      }

      penSession.points.push({ x: pt.nx, y: pt.ny, pressure: pr });
      drawLiveStrokeSession(penSession);

      // Forma rápida Notein ao manter a ponta parada por 380 ms
      const allowAutoShape = (penSession.tool === 'precision' && penSession.shapePreset === 'auto')
        || (penSession.tool === 'pen' && penSession.quickShape);
      if (allowAutoShape && penSession.points.length >= 5) {
        clearTimeout(quickShapeTimer);
        const sessRef = penSession;
        quickShapeTimer = setTimeout(() => {
          if (penSession !== sessRef || sessRef.snappedShape) return;
          const found = detectAutoShape(
            sessRef.points.map((q) => ({ x: q.x * sessRef.hostW, y: q.y * sessRef.hostH })),
            'shape'
          );
          if (found && found.shape && Array.isArray(found.points) && found.points.length >= 2) {
            sessRef.snappedShape = found.shape;
            sessRef.points = found.points.map((q) => ({
              x: q.x / sessRef.hostW,
              y: q.y / sessRef.hostH,
              pressure: 0.5
            }));
            drawLiveStrokeSession(sessRef);
          }
        }, 380);
      }
      return;
    }

    if (penSession.mode === 'text') {
      const off = findFlatOffsetAtPoint(penSession.rootEl, penSession.nodes, ev.clientX, ev.clientY);
      const wb = expandToWordBounds(penSession.flatText, off, penSession.nodes);
      if (wb) {
        const nextStart = Math.min(penSession.anchorStart, wb.start);
        const nextEnd = Math.max(penSession.anchorEnd, wb.end);
        if (nextStart !== penSession.curStart || nextEnd !== penSession.curEnd) {
          penSession.curStart = nextStart;
          penSession.curEnd = nextEnd;
          applyExegesisMarksToElement(penSession.rootEl, [], {
            id: 'preview',
            startOffset: nextStart,
            endOffset: nextEnd,
            layer: penSession.layer,
            hex: penSession.hex,
            opacity: penSession.opacity,
            updatedAt: Date.now()
          });
        }
      }
    }
  };

  function buildPolygonFromLasso(points, mode) {
    if (mode === 'rect' && points.length >= 2) {
      const a = points[0];
      const b = points[points.length - 1];
      const l = Math.min(a.x, b.x);
      const r = Math.max(a.x, b.x);
      const t = Math.min(a.y, b.y);
      const bt = Math.max(a.y, b.y);
      return [{ x: l, y: t }, { x: r, y: t }, { x: r, y: bt }, { x: l, y: bt }];
    }
    return points;
  }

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

    if (sess.mode === 'laser') {
      laser?.endStroke();
      return;
    }

    if (sess.mode === 'tape-maybe-toggle') {
      pushUndoSnapshot();
      const map = loadFreeStrokesMap();
      const rec = (map[sess.canvasKey] || []).find((x) => x.id === sess.hitId);
      if (rec) {
        rec.revealed = !rec.revealed;
        saveFreeStrokesMap(map);
        renderFreehandStrokesForContainer(sess.host, sess.canvasKey);
      }
      renderStatusPill();
      return;
    }

    if (sess.mode === 'eraser-circle') {
      const poly = buildPolygonFromLasso(sess.points, 'free');
      if (poly.length >= 3) {
        const st = getPenMarkupState();
        const eFilter = st.eraserFilter || 'all';
        let changed = 0;
        const beforeSnap = captureSnapshot();
        const sMap = loadFreeStrokesMap();

        scopeEl.querySelectorAll('[data-exg-canvas-key]').forEach((host) => {
          const key = host.getAttribute('data-exg-canvas-key');
          const list = sMap[key];
          if (!Array.isArray(list) || !list.length) return;
          const r = host.getBoundingClientRect();
          const w = Math.max(1, host.scrollWidth || r.width);
          const h = Math.max(1, host.scrollHeight || r.height);
          const kept = list.filter((stroke) => {
            if (!matchesEraserFilter(stroke, eFilter)) return true;
            const pts = Array.isArray(stroke.points) && stroke.points.length
              ? stroke.points
              : [{ x: (stroke.x1 + stroke.x2) / 2, y: (stroke.y1 + stroke.y2) / 2 }];
            const hit = pts.some((p) => pointInPolygon({
              x: r.left + p.x * w - (host.scrollLeft || 0),
              y: r.top + p.y * h - (host.scrollTop || 0)
            }, poly));
            if (hit) changed++;
            return !hit;
          });
          if (kept.length) sMap[key] = kept;
          else delete sMap[key];
        });

        const tMap = loadPenTextMarksMap();
        if (eFilter !== 'tape') {
          const delMarkIds = new Set();
          scopeEl.querySelectorAll('.exg-mk[data-mk-ids]').forEach((span) => {
            const r = span.getBoundingClientRect();
            if (!pointInPolygon({ x: r.left + r.width / 2, y: r.top + r.height / 2 }, poly)) return;
            (span.getAttribute('data-mk-ids') || '').split(',')
              .filter((id) => id.startsWith('ptm_'))
              .forEach((id) => delMarkIds.add(id));
          });
          if (delMarkIds.size) {
            Object.keys(tMap).forEach((k) => {
              tMap[k] = (tMap[k] || []).filter((m) => {
                if (!delMarkIds.has(m.id)) return true;
                if (eFilter === 'highlighter' && m.layer !== 'highlight') return true;
                changed++;
                return false;
              });
              if (!tMap[k].length) delete tMap[k];
            });
          }
        }

        if (changed > 0) {
          undoStack.push(beforeSnap);
          while (undoStack.length > MAX_UNDO_STEPS) undoStack.shift();
          redoStack.length = 0;
          saveFreeStrokesMap(sMap);
          savePenTextMarksMap(tMap);
          repaintAllInScope();
          onMarksChanged('');
        }
      }
      renderStatusPill();
      return;
    }

    if (sess.mode === 'free') {
      const w = sess.hostW;
      const h = sess.hostH;
      let points = sess.points;
      let shape = sess.snappedShape || '';

      if (sess.tool === 'precision') {
        if (sess.shapePreset && sess.shapePreset !== 'auto') {
          shape = sess.shapePreset;
          points = [points[0], points[points.length - 1]];
        } else if (!shape) {
          const found = detectAutoShape(points.map((q) => ({ x: q.x * w, y: q.y * h })), 'shape');
          if (found && found.shape && Array.isArray(found.points)) {
            shape = found.shape;
            points = found.points.map((q) => ({ x: q.x / w, y: q.y / h, pressure: 0.5 }));
          }
        }
      }

      const first = points[0];
      const last = points[points.length - 1];
      const spanPx = Math.hypot((last.x - first.x) * w, (last.y - first.y) * h);
      const minCommit = (sess.tool === 'tape' || shape) ? (spanPx >= 6) : (points.length > 1 || spanPx >= 2);

      if (minCommit) {
        pushUndoSnapshot();
        addFreeStroke(sess.canvasKey, {
          tool: sess.tool,
          hex: sess.hex,
          widthMm: sess.size,
          subtype: sess.subtype,
          opacity: sess.opacity,
          ...(shape ? { shape, shapeFill: Boolean(sess.shapeFill) } : {}),
          ...(sess.tool === 'tape' ? { tapeMode: sess.tapeMode, tapeStyle: sess.tapeStyle, revealed: false } : {}),
          points,
          x1: first.x,
          y1: first.y,
          x2: last.x,
          y2: last.y
        });
        renderFreehandStrokesForContainer(sess.host, sess.canvasKey);
      }
    } else if (sess.mode === 'lasso') {
      const poly = buildPolygonFromLasso(sess.points, sess.lassoMode);
      if (poly.length >= 3) {
        const strokeIds = new Set();
        const markIds = new Set();
        const textPieces = [];

        scopeEl.querySelectorAll('[data-exg-canvas-key]').forEach((host) => {
          const key = host.getAttribute('data-exg-canvas-key');
          const r = host.getBoundingClientRect();
          const w = Math.max(1, host.scrollWidth || r.width);
          const h = Math.max(1, host.scrollHeight || r.height);
          getFreeStrokesForCanvas(key).forEach((st) => {
            const pts = Array.isArray(st.points) && st.points.length
              ? st.points
              : [{ x: (st.x1 + st.x2) / 2, y: (st.y1 + st.y2) / 2 }];
            const inside = pts.some((p) => pointInPolygon({
              x: r.left + p.x * w - (host.scrollLeft || 0),
              y: r.top + p.y * h - (host.scrollTop || 0)
            }, poly));
            if (inside) strokeIds.add(st.id);
          });
        });

        scopeEl.querySelectorAll('.exg-mk[data-mk-ids]').forEach((span) => {
          const r = span.getBoundingClientRect();
          if (!pointInPolygon({ x: r.left + r.width / 2, y: r.top + r.height / 2 }, poly)) return;
          const t = (span.textContent || '').trim();
          if (t) textPieces.push(t);
          (span.getAttribute('data-mk-ids') || '').split(',')
            .filter((id) => id.startsWith('ptm_'))
            .forEach((id) => markIds.add(id));
        });

        // Se não havia span marcado, coleta versículos/parágrafos cujo centro caiu dentro do laço para permitir copiar texto
        if (!textPieces.length) {
          scopeEl.querySelectorAll('.verse-text, .cmt-body p, .dict-body p, .lib-epub-article p').forEach((pEl) => {
            const r = pEl.getBoundingClientRect();
            if (r.width < 4 || r.height < 4) return;
            if (pointInPolygon({ x: r.left + r.width / 2, y: r.top + r.height / 2 }, poly)) {
              const tx = (pEl.textContent || '').trim();
              if (tx) textPieces.push(tx);
            }
          });
        }

        const extractedText = textPieces.join(' ').replace(/\s+/g, ' ').trim();
        lassoSelection = (strokeIds.size || markIds.size || extractedText)
          ? { strokeIds, markIds, extractedText }
          : null;
        renderSelBar();
      }
    } else if (sess.mode === 'text') {
      if (sess.targetKey && sess.curEnd > sess.curStart) {
        const quote = sess.flatText.slice(sess.curStart, sess.curEnd).trim();
        pushUndoSnapshot();
        addPenTextMark({
          targetKey: sess.targetKey,
          startOffset: sess.curStart,
          endOffset: sess.curEnd,
          quote,
          layer: sess.layer,
          hex: sess.hex,
          opacity: sess.opacity
        });
        applyExegesisMarksToElement(sess.rootEl);
        onMarksChanged(sess.targetKey);
      } else if (sess.rootEl) {
        applyExegesisMarksToElement(sess.rootEl);
      }
    }

    renderStatusPill();
  };

  const onTouchMoveGuard = (ev) => {
    if (activePenPointerId !== null && ev.cancelable) {
      ev.preventDefault();
    }
  };

  const onKeyDown = (ev) => {
    if (destroyed || !getPenMarkupState().active) return;
    const tag = (ev.target && ev.target.tagName) ? ev.target.tagName.toUpperCase() : '';
    if (tag === 'INPUT' || tag === 'TEXTAREA' || (ev.target && ev.target.isContentEditable)) return;
    if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'z') {
      ev.preventDefault();
      if (ev.shiftKey) performRedo();
      else performUndo();
    } else if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'y') {
      ev.preventDefault();
      performRedo();
    }
  };

  scopeEl.addEventListener('click', onScopeClick);
  scopeEl.addEventListener('pointerdown', onPointerDown);
  scopeEl.addEventListener('pointermove', onPointerMove);
  scopeEl.addEventListener('pointerup', finishPenGesture);
  scopeEl.addEventListener('pointercancel', finishPenGesture);
  scopeEl.addEventListener('touchmove', onTouchMoveGuard, { passive: false });
  window.addEventListener('keydown', onKeyDown);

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

  activeControllerBridge = {
    undo: performUndo,
    redo: performRedo,
    canUndo: () => undoStack.length > 0,
    canRedo: () => redoStack.length > 0
  };

  return {
    hide: () => {
      clearLivePreview();
      clearLassoSelection();
      renderStatusPill();
    },
    openForSelection: () => {},
    refreshFreehand: refreshAllFreehandCanvases,
    undo: performUndo,
    redo: performRedo,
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
      if (activeControllerBridge && activeControllerBridge.undo === performUndo) {
        activeControllerBridge = null;
      }
      clearLivePreview();
      clearLassoSelection();
      unlockScrollEl();
      unsubState();
      unsubStylusHold();
      unpreventContextMenu();
      scopeEl.removeEventListener('click', onScopeClick);
      scopeEl.removeEventListener('pointerdown', onPointerDown);
      scopeEl.removeEventListener('pointermove', onPointerMove);
      scopeEl.removeEventListener('pointerup', finishPenGesture);
      scopeEl.removeEventListener('pointercancel', finishPenGesture);
      scopeEl.removeEventListener('touchmove', onTouchMoveGuard);
      window.removeEventListener('keydown', onKeyDown);
      if (dock) { dock.destroy(); dock = null; }
      if (laser) { laser.destroy(); laser = null; }
      laserCanvas?.remove();
      dockHost.remove();
      selBar.remove();
    }
  };
}

// FIM exegesis-markup-engine.js

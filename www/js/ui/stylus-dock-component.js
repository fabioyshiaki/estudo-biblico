/**
 * Estojo flutuante de ferramentas estilo Notein, compartilhado pelas Marcações
 * (Bíblia, Comentários, Dicionário, Biblioteca PDF/EPUB e Estudo), pelo Mural
 * Visual e pela Lousa Caneta.
 *
 * Fiel às duas imagens de referência enviadas pelo Fabio em 21/12/2026:
 * - Expandido: alça cinza translúcida no topo, cápsula #2b2d30 de 68 px com os
 *   7 instrumentos 3D emergindo da base (ativo elevado, sem sublinhado azul),
 *   divisória tracejada, grade 2×5 de cores com chevron ⌄, estrela dourada 3D
 *   de favoritos, 3 círculos de espessura (0,20 / 0,60 / 1,00) e canto superior
 *   direito triangular listrado com seta azul ↗.
 * - Encolhido (miniatura): quadrado arredondado escuro 64×64 px (#2b2d30)
 *   exibindo somente a ferramenta ativa centralizada emergindo da base;
 *   arrastar move para qualquer canto e tocar expande novamente.
 */
import {
  getStylusEraserButtonPref,
  setStylusEraserButtonPref,
  startStylusButtonDetect
} from './stylus-hardware-buttons.js';
import { isPhoneMode } from '../core/phone-mode.js';
import {
  renderNoteinToolSvg,
  renderNoteinGoldStarSvg,
  NOTEIN_SHAPE_PRESETS
} from './notein-pen-icons.js';

export const STYLUS_DOCK_COLORS = Object.freeze([
  '#08090b', '#0d1b78', '#d91b23', '#7d4e52', '#653bb8',
  '#4356b8', '#43b8cf', '#f2c935', '#eb641b', '#f2f3f5'
]);
export const STYLUS_DOCK_SIZES = Object.freeze([0.20, 0.60, 1.00]);

// Conjuntos de cores da caixa 2×5 (Fabio, 21/12/2026): trocar de conjunto
// só muda as cores oferecidas na barra — marcações já feitas e a cor atual
// da ferramenta não mudam. "Minhas cores" tem as 10 casas editáveis.
export const STYLUS_DOCK_COLOR_SETS = Object.freeze([
  { id: 'classico', label: 'Clássico', colors: STYLUS_DOCK_COLORS },
  {
    id: 'pasteis', label: 'Pastéis',
    colors: Object.freeze(['#fde68a', '#a7f3d0', '#bae6fd', '#ddd6fe', '#fed7aa',
      '#fbcfe8', '#86efac', '#93c5fd', '#fca5a5', '#cbd5e1'])
  },
  {
    id: 'fluorescentes', label: 'Fluorescentes',
    colors: Object.freeze(['#f4ff00', '#39ff14', '#00f5ff', '#ff2bd6', '#ff6b00',
      '#b84dff', '#ff3864', '#00ff87', '#ffe600', '#2979ff'])
  },
  {
    id: 'terrosos', label: 'Terrosos',
    colors: Object.freeze(['#3f2d20', '#7c4a2d', '#b45309', '#ca8a04', '#65a30d',
      '#4d7c0f', '#0f766e', '#9a3412', '#9f1239', '#57534e'])
  },
  {
    id: 'oceano', label: 'Oceano',
    colors: Object.freeze(['#082f49', '#0c4a6e', '#0369a1', '#0284c7', '#06b6d4',
      '#14b8a6', '#10b981', '#2563eb', '#4f46e5', '#67e8f9'])
  },
  {
    id: 'alto-contraste', label: 'Alto contraste',
    colors: Object.freeze(['#000000', '#1d4ed8', '#dc2626', '#15803d', '#7e22ce',
      '#ea580c', '#0891b2', '#be185d', '#eab308', '#ffffff'])
  },
  { id: 'minhas-cores', label: 'Minhas cores', colors: STYLUS_DOCK_COLORS }
]);
const COLOR_SETS_KEY = 'gobible_stylus_color_sets_v1';
const COLOR_SETS_EVENT = 'gobible-stylus-color-sets-changed';

function normalizeHexColor(hex, fallback) {
  const clean = String(hex || '').trim().toLowerCase();
  return /^#[0-9a-f]{6}$/.test(clean) ? clean : fallback;
}

function loadColorSetState() {
  const saved = loadJson(COLOR_SETS_KEY, {});
  const activeSetId = STYLUS_DOCK_COLOR_SETS.some((set) => set.id === saved.activeSetId)
    ? saved.activeSetId
    : 'classico';
  const savedCustom = Array.isArray(saved.customColors) ? saved.customColors : [];
  const customColors = STYLUS_DOCK_COLORS.map(
    (fallback, idx) => normalizeHexColor(savedCustom[idx], fallback)
  );
  return { activeSetId, customColors };
}

const POS_KEY = 'gobible_stylus_dock_pos_v2';
const FAV_KEY = 'gobible_stylus_favorites_v2';
const PROFILES_KEY = 'gobible_notein_pencase_v1';

export const NOTEIN_TOOL_DEFS = Object.freeze([
  { id: 'pen', label: 'Caneta (Esferográfica e Tinteiro)' },
  { id: 'pencil', label: 'Lápis (Grafite e Arco-íris)' },
  { id: 'highlighter', label: 'Marca-texto' },
  { id: 'tape', label: 'Fita de estudo (tocar revela ou cobre)' },
  { id: 'eraser', label: 'Borracha' },
  { id: 'precision', label: 'Caneta de formas' },
  { id: 'laser', label: 'Ponteiro laser' }
]);

const DEFAULT_PROFILES = Object.freeze({
  pen: {
    color: '#08090b',
    sizes: [0.20, 0.60, 1.00],
    sizeIdx: 0,
    subtype: 'ballpoint',
    opacity: 1,
    quickShape: true,
    textAction: 'free'
  },
  pencil: {
    color: '#08090b',
    sizes: [0.40, 0.80, 1.40],
    sizeIdx: 1,
    subtype: 'graphite',
    opacity: 0.92
  },
  highlighter: {
    color: '#f2c935',
    sizes: [0.60, 1.00, 1.60],
    sizeIdx: 1,
    subtype: 'chisel',
    highlightMode: 'text',
    opacity: 0.36
  },
  tape: {
    color: '#43b8cf',
    sizes: [0.60, 1.00, 1.60],
    sizeIdx: 1,
    tapeMode: 'straight',
    tapeStyle: 'striped-blue'
  },
  eraser: {
    color: '#eb641b',
    sizes: [0.60, 1.20, 2.00],
    sizeIdx: 1,
    eraserMode: 'stroke',
    eraserFilter: 'all'
  },
  precision: {
    color: '#d91b23',
    sizes: [0.20, 0.60, 1.00],
    sizeIdx: 1,
    shapePreset: 'auto',
    shapeFill: false
  },
  laser: {
    color: '#d91b23',
    sizes: [0.20, 0.60, 1.00],
    sizeIdx: 1,
    laserMode: 'trail',
    laserDuration: 1800,
    laserColor: '#ff2626'
  }
});

let dockInstanceSeq = 0;
let stylesInjected = false;

function fmtSize(n) {
  const num = Number.isFinite(Number(n)) ? Number(n) : 0.6;
  return num.toFixed(2).replace('.', ',');
}

function isLightSwatch(hex) {
  const c = String(hex || '').replace('#', '').trim();
  if (!/^[0-9a-fA-F]{6}$/.test(c)) return false;
  const r = parseInt(c.slice(0, 2), 16);
  const g = parseInt(c.slice(2, 4), 16);
  const b = parseInt(c.slice(4, 6), 16);
  return (r * 0.299 + g * 0.587 + b * 0.114) > 175;
}

function loadJson(key, fallback) {
  try {
    const raw = window.localStorage.getItem(key);
    const parsed = raw ? JSON.parse(raw) : null;
    return parsed && typeof parsed === 'object' ? parsed : fallback;
  } catch (e) {
    return fallback;
  }
}

function saveJson(key, value) {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch (e) { /* noop */ }
}

function loadToolProfiles() {
  const saved = loadJson(PROFILES_KEY, {});
  const out = {};
  Object.keys(DEFAULT_PROFILES).forEach((id) => {
    const base = DEFAULT_PROFILES[id];
    const cur = (saved && typeof saved[id] === 'object' && saved[id]) ? saved[id] : {};
    const sizes = Array.isArray(cur.sizes) && cur.sizes.length === 3
      ? cur.sizes.map((v, idx) => {
        const num = Number(v);
        return Number.isFinite(num) && num >= 0.1 && num <= 5 ? Number(num.toFixed(2)) : base.sizes[idx];
      })
      : base.sizes.slice();
    const sizeIdx = [0, 1, 2].includes(Number(cur.sizeIdx)) ? Number(cur.sizeIdx) : base.sizeIdx;
    out[id] = {
      ...base,
      ...cur,
      sizes,
      sizeIdx
    };
  });
  return out;
}

function ensureStyles() {
  if (stylesInjected) return;
  stylesInjected = true;
  const st = document.createElement('style');
  st.id = 'gobible-stylus-dock-css';
  st.textContent = `
.gb-dock {
  position: absolute;
  z-index: 40;
  color: #f2f3f5;
  font: 600 12px/1.25 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
  touch-action: none;
  user-select: none;
  -webkit-user-select: none;
  max-width: calc(100vw - 12px);
}
.gb-dock *, .gb-dock *::before, .gb-dock *::after {
  box-sizing: border-box;
}
.gb-dock-handle {
  position: absolute;
  top: -13px;
  left: 50%;
  transform: translateX(-50%);
  width: 96px;
  height: 14px;
  border-radius: 9px 9px 0 0;
  background: rgba(196, 199, 205, 0.72);
  border: 1px solid rgba(255, 255, 255, 0.25);
  border-bottom: 0;
  cursor: grab;
  touch-action: none;
  display: flex;
  align-items: center;
  justify-content: center;
}
.gb-dock-handle::after {
  content: "";
  width: 28px;
  height: 3px;
  border-radius: 99px;
  background: rgba(60, 64, 72, 0.36);
}
.gb-dock-handle:active {
  cursor: grabbing;
}
.gb-dock-bar {
  position: relative;
  height: 68px;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 0 38px 0 14px;
  background: linear-gradient(180deg, #2e3034 0%, #27292d 100%);
  border-radius: 14px;
  border: 1px solid rgba(255, 255, 255, 0.09);
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.36), 0 2px 6px rgba(0, 0, 0, 0.22);
  overflow: hidden;
}
.gb-dock-tools {
  display: flex;
  align-items: flex-end;
  height: 100%;
  gap: 5px;
  padding-right: 2px;
}
.gb-dock-tool {
  border: 0;
  background: transparent;
  cursor: pointer;
  padding: 0 2px;
  width: 35px;
  height: 68px;
  display: flex;
  align-items: flex-end;
  justify-content: center;
  transform: translateY(11px);
  transition: transform 0.18s cubic-bezier(0.22, 1, 0.36, 1), filter 0.15s ease;
  position: relative;
  flex-shrink: 0;
}
.gb-dock-tool svg {
  display: block;
  pointer-events: none;
  filter: drop-shadow(0 2px 3px rgba(0, 0, 0, 0.38));
}
.gb-dock-tool.is-active {
  transform: translateY(0);
}
.gb-dock-tool.is-hw {
  transform: translateY(0);
  filter: drop-shadow(0 0 6px rgba(255, 120, 120, 0.85));
}
.gb-dock-sep {
  width: 0;
  height: 38px;
  border-left: 1.6px dashed rgba(14, 15, 18, 0.72);
  box-shadow: 1px 0 0 rgba(255, 255, 255, 0.08);
  margin: 0 2px;
  flex-shrink: 0;
}
.gb-dock-colors {
  display: grid;
  grid-template-columns: repeat(5, 22px);
  grid-template-rows: repeat(2, 22px);
  gap: 6px 8px;
  align-items: center;
  flex-shrink: 0;
}
.gb-dock-color {
  width: 22px;
  height: 22px;
  border-radius: 6px;
  border: 1px solid rgba(255, 255, 255, 0.22);
  cursor: pointer;
  padding: 0;
  display: grid;
  place-items: center;
  transition: transform 0.12s ease, box-shadow 0.12s ease;
}
.gb-dock-color:active {
  transform: scale(0.92);
}
.gb-dock-color.is-active {
  box-shadow: 0 0 0 1.4px rgba(255, 255, 255, 0.52);
}
.gb-dock-color-sets-btn {
  border: 1px solid rgba(255, 255, 255, 0.16);
  background: rgba(255, 255, 255, 0.07);
  color: #f2f3f5;
  border-radius: 8px;
  width: 22px;
  height: 50px;
  padding: 0;
  cursor: pointer;
  display: grid;
  place-items: center;
  flex-shrink: 0;
}
.gb-dock-color-sets-btn.is-active {
  background: #1a82f7;
  border-color: #1a82f7;
  color: #ffffff;
}
.gb-dock-fav {
  border: 0;
  background: transparent;
  cursor: pointer;
  padding: 4px 2px;
  min-width: 30px;
  min-height: 36px;
  display: grid;
  place-items: center;
  flex-shrink: 0;
  transition: transform 0.12s ease;
}
.gb-dock-fav:active {
  transform: scale(0.9);
}
.gb-dock-sizes {
  display: flex;
  align-items: center;
  gap: 11px;
  flex-shrink: 0;
}
.gb-dock-size {
  border: 0;
  background: transparent;
  cursor: pointer;
  color: #e9ecf1;
  font-size: 12px;
  font-weight: 600;
  letter-spacing: -0.01em;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 3px;
  padding: 2px 1px;
  min-width: 32px;
}
.gb-dock-size i {
  display: grid;
  place-items: center;
  width: 28px;
  height: 28px;
  border-radius: 50%;
  border: 1.8px solid #5c6068;
  background: rgba(20, 22, 25, 0.32);
  transition: border-color 0.14s ease, box-shadow 0.14s ease;
}
.gb-dock-size.is-active i {
  border-color: #1a82f7;
  box-shadow: 0 0 0 1px rgba(26, 130, 247, 0.28);
}
.gb-dock-size b {
  border-radius: 50%;
  display: block;
}
.gb-dock-collapse {
  position: absolute;
  top: 0;
  right: 0;
  width: 36px;
  height: 36px;
  border: 0;
  padding: 0;
  cursor: pointer;
  clip-path: polygon(0 0, 100% 0, 100% 100%);
  background: repeating-linear-gradient(
    180deg,
    rgba(226, 230, 238, 0.88) 0px,
    rgba(226, 230, 238, 0.88) 1.7px,
    rgba(43, 45, 48, 0.92) 1.7px,
    rgba(43, 45, 48, 0.92) 4.1px
  );
}
.gb-dock-collapse svg {
  position: absolute;
  top: 4px;
  right: 4px;
  pointer-events: none;
}

/* Estado encolhido (miniatura 64×64 Notein) */
.gb-dock.is-collapsed {
  width: 64px;
  height: 64px;
}
.gb-dock-mini {
  width: 64px;
  height: 64px;
  border-radius: 15px;
  background: linear-gradient(180deg, #2e3034 0%, #26282c 100%);
  border: 1px solid rgba(255, 255, 255, 0.10);
  box-shadow: 0 7px 20px rgba(0, 0, 0, 0.35), 0 2px 5px rgba(0, 0, 0, 0.22);
  overflow: hidden;
  padding: 0;
  margin: 0;
  cursor: pointer;
  display: flex;
  align-items: flex-end;
  justify-content: center;
  touch-action: none;
}
.gb-dock-mini svg {
  display: block;
  transform: translateY(3px);
  pointer-events: none;
  filter: drop-shadow(0 2px 4px rgba(0, 0, 0, 0.42));
}
.gb-dock-mini.is-hw {
  outline: 2px solid #ff7b7b;
  outline-offset: -2px;
}

/* Barra rápida superior (ao tocar na alça) */
.gb-dock-quick {
  position: absolute;
  bottom: calc(100% + 17px);
  left: 50%;
  transform: translateX(-50%);
  background: #282a2e;
  border: 1px solid rgba(255, 255, 255, 0.14);
  border-radius: 999px;
  padding: 4px 7px;
  display: flex;
  align-items: center;
  gap: 5px;
  box-shadow: 0 8px 22px rgba(0, 0, 0, 0.38);
  white-space: nowrap;
  z-index: 43;
}
.gb-dock-quick[hidden] {
  display: none !important;
}
.gb-dock-qbtn {
  border: 1px solid rgba(255, 255, 255, 0.14);
  background: rgba(255, 255, 255, 0.07);
  color: #f2f3f5;
  border-radius: 999px;
  min-height: 36px;
  padding: 0 11px;
  font-size: 12px;
  font-weight: 700;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  gap: 5px;
}
.gb-dock-qbtn.is-active {
  background: #1a82f7;
  border-color: #1a82f7;
  color: #ffffff;
}

/* Popovers de configuração de cada ferramenta Notein */
.gb-dock-pop {
  position: absolute;
  bottom: calc(100% + 18px);
  left: 10px;
  background: #2b2d32;
  color: #f2f3f5;
  border: 1px solid rgba(255, 255, 255, 0.15);
  border-radius: 14px;
  padding: 11px 12px;
  box-shadow: 0 12px 32px rgba(0, 0, 0, 0.46);
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-width: 252px;
  max-width: min(340px, calc(100vw - 20px));
  max-height: calc(100dvh - 130px);
  overflow-y: auto;
  z-index: 44;
}
.gb-dock-pop[hidden] {
  display: none !important;
}
.gb-dock-pop-title {
  font-size: 12px;
  font-weight: 700;
  color: #aeb4bf;
  letter-spacing: 0.01em;
}
.gb-dock-pop-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 6px;
}
.gb-dock-pop-grid--3 {
  grid-template-columns: repeat(3, minmax(0, 1fr));
}
.gb-dock-pop-shapes {
  display: grid;
  grid-template-columns: repeat(5, minmax(0, 1fr));
  gap: 6px;
}
.gb-dock-pop button {
  background: rgba(255, 255, 255, 0.07);
  color: #f2f3f5;
  border: 1px solid rgba(255, 255, 255, 0.15);
  border-radius: 9px;
  min-height: 36px;
  padding: 6px 9px;
  cursor: pointer;
  text-align: center;
  font-size: 12px;
  font-weight: 600;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
}
.gb-dock-pop button.is-active {
  background: #1a82f7;
  border-color: #1a82f7;
  color: #ffffff;
}
.gb-dock-pop-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.gb-dock-pop input[type="range"] {
  width: 100%;
  accent-color: #1a82f7;
  height: 24px;
}
.gb-dock-fav-item {
  display: flex;
  align-items: center;
  gap: 6px;
}
.gb-dock-fav-item > button:first-child {
  flex: 1 1 auto;
  justify-content: flex-start;
  text-align: left;
}
.gb-dock-swatches-pop {
  display: grid;
  grid-template-columns: repeat(7, minmax(0, 1fr));
  gap: 6px;
}
.gb-dock-color-set-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.gb-dock-color-set {
  min-height: 34px !important;
  justify-content: flex-start !important;
  text-align: left !important;
  gap: 9px !important;
}
.gb-dock-color-set-name {
  min-width: 96px;
  font-weight: 700;
}
.gb-dock-color-set-preview {
  display: inline-flex;
  gap: 3px;
  flex-wrap: wrap;
}
.gb-dock-color-set-preview i {
  width: 11px;
  height: 11px;
  border-radius: 4px;
  border: 1px solid rgba(255, 255, 255, 0.28);
  display: block;
}
.gb-dock-custom-colors {
  display: grid;
  grid-template-columns: repeat(5, minmax(0, 1fr));
  gap: 6px;
}
.gb-dock-custom-color {
  min-height: 34px !important;
  padding: 0 !important;
  border-radius: 8px !important;
}
.gb-dock-custom-color.is-editing {
  box-shadow: 0 0 0 2px #ffffff, 0 0 0 4px #1a82f7;
}
.gb-dock-sw-mini {
  min-height: 32px !important;
  padding: 0 !important;
  border-radius: 7px !important;
}

@media (max-width: 720px) {
  .gb-dock-bar {
    gap: 6px;
    padding: 0 30px 0 8px;
    height: 62px;
    overflow-x: auto;
    overflow-y: hidden;
  }
  .gb-dock-tool {
    width: 28px;
    height: 62px;
  }
  .gb-dock-tool svg {
    width: 26px;
    height: 55px;
  }
  .gb-dock-colors {
    grid-template-columns: repeat(5, 20px);
    grid-template-rows: repeat(2, 20px);
    gap: 5px 6px;
  }
  .gb-dock-color {
    width: 20px;
    height: 20px;
  }
  .gb-dock-sizes {
    gap: 7px;
  }
  .gb-dock-size i {
    width: 25px;
    height: 25px;
  }
}`;
  document.head.appendChild(st);
}

const EXTRA_NOTEIN_SWATCHES = Object.freeze([
  '#111827', '#1d4ed8', '#0284c7', '#0d9488', '#16a34a', '#65a30d', '#eab308',
  '#f97316', '#dc2626', '#db2777', '#9333ea', '#fde047', '#a7f3d0', '#bae6fd'
]);

export function mountStylusDock({
  hostEl,
  context = 'lousa',
  initialState = {},
  extraControlsHtml = '',
  onStateChange = () => {},
  onAction = () => {}
} = {}) {
  if (!hostEl) {
    return {
      setState() {},
      getState() { return {}; },
      setHwEraserHeld() {},
      setCollapsed() {},
      isCollapsed() { return false; },
      destroy() {}
    };
  }
  ensureStyles();
  const uid = `${context}_${++dockInstanceSeq}`;

  // Decisão D4 do Fabio: Lousa sem marca-texto; Marcações e Mural exibem as 7 ferramentas.
  // Celular (Fabio, 21/12/2026 às 22:05): sem caneta, as Marcações usam o
  // toque — só caneta (sublinhar/contornar/cor da letra), marca-texto
  // (seguir texto) e borracha. Lápis, fita, formas e laser são desenho
  // fino de caneta e ficam fora do celular; Mural/Lousa não mudam.
  const phoneTouch = context === 'marcacoes' && isPhoneMode();
  const tools = NOTEIN_TOOL_DEFS.filter((t) => !(context === 'lousa' && t.id === 'highlighter')
    && (!phoneTouch || ['pen', 'highlighter', 'eraser'].includes(t.id)));

  const profiles = loadToolProfiles();
  if (context !== 'marcacoes' && profiles.highlighter.highlightMode === 'text') {
    profiles.highlighter.highlightMode = 'free';
  }

  let activeTool = tools.some((t) => t.id === initialState.tool) ? initialState.tool : 'pen';
  let lastInkTool = ['pen', 'pencil', 'highlighter', 'tape', 'precision'].includes(activeTool)
    ? activeTool
    : 'pen';
  let fingerWrite = phoneTouch ? true : Boolean(initialState.fingerWrite);
  let hwHeld = false;

  const savedAllPos = loadJson(POS_KEY, {});
  const savedCtxPos = (savedAllPos && typeof savedAllPos[context] === 'object') ? savedAllPos[context] : {};
  let collapsed = typeof initialState.collapsed === 'boolean'
    ? initialState.collapsed
    : Boolean(savedCtxPos.collapsed);

  let popKind = '';
  let quickOpen = false;
  let colorSetState = loadColorSetState();
  let editingCustomSlot = null;
  let cancelDetect = null;
  let destroyed = false;

  function saveProfiles() {
    saveJson(PROFILES_KEY, profiles);
  }

  function activeColorSet() {
    return STYLUS_DOCK_COLOR_SETS.find((set) => set.id === colorSetState.activeSetId)
      || STYLUS_DOCK_COLOR_SETS[0];
  }

  function activeColorSetColors() {
    return colorSetState.activeSetId === 'minhas-cores'
      ? colorSetState.customColors
      : activeColorSet().colors;
  }

  function saveColorSetState() {
    saveJson(COLOR_SETS_KEY, colorSetState);
    window.dispatchEvent(new CustomEvent(COLOR_SETS_EVENT, {
      detail: { source: uid, state: JSON.parse(JSON.stringify(colorSetState)) }
    }));
  }

  function applyToolColor(hex) {
    const clean = normalizeHexColor(hex, '');
    if (!clean) return;
    if (activeTool === 'eraser') {
      activeTool = tools.some((t) => t.id === lastInkTool) ? lastInkTool : 'pen';
    }
    if (activeTool === 'laser') profiles.laser.laserColor = clean;
    else currentProfile(activeTool).color = clean;
    saveProfiles();
  }

  function savePosState(extra = {}) {
    const all = loadJson(POS_KEY, {});
    const prev = (all && typeof all[context] === 'object') ? all[context] : {};
    all[context] = { ...prev, collapsed, ...extra };
    saveJson(POS_KEY, all);
  }

  function currentProfile(toolId = activeTool) {
    return profiles[toolId] || profiles.pen;
  }

  function buildPublicState() {
    const prof = currentProfile(activeTool);
    const activeSize = prof.sizes[prof.sizeIdx] ?? prof.sizes[0] ?? 0.6;
    const shapePreset = profiles.precision.shapePreset || 'auto';
    return {
      tool: activeTool,
      color: activeTool === 'laser' ? (profiles.laser.laserColor || '#ff2626') : (prof.color || '#08090b'),
      size: activeSize,
      sizes: prof.sizes.slice(),
      sizeIdx: prof.sizeIdx,
      subtype: prof.subtype || '',
      opacity: Number.isFinite(Number(prof.opacity)) ? Number(prof.opacity) : 1,
      quickShape: Boolean(profiles.pen.quickShape),
      // Valores crus do perfil: a coerção do celular (caneta sem escrita
      // livre, marca-texto seguindo o texto) é só de uso, no motor de
      // marcações — não reescreve a preferência que sincroniza p/ o tablet.
      textAction: profiles.pen.textAction || 'free',
      highlightMode: profiles.highlighter.highlightMode || (context === 'marcacoes' ? 'text' : 'free'),
      tapeMode: profiles.tape.tapeMode || 'straight',
      tapeStyle: profiles.tape.tapeStyle || 'striped-blue',
      eraserMode: profiles.eraser.eraserMode || 'stroke',
      eraserFilter: profiles.eraser.eraserFilter || 'all',
      precisionMode: shapePreset === 'arrow' ? 'arrow' : 'shape',
      shapePreset,
      shapeFill: Boolean(profiles.precision.shapeFill),
      laserMode: profiles.laser.laserMode || 'trail',
      laserDuration: Number.isFinite(Number(profiles.laser.laserDuration)) ? Number(profiles.laser.laserDuration) : 1800,
      laserColor: profiles.laser.laserColor || '#ff2626',
      fingerWrite: phoneTouch ? Boolean(initialState.fingerWrite) : fingerWrite,
      collapsed,
      colorSetId: colorSetState.activeSetId
    };
  }

  const el = document.createElement('div');
  el.className = 'gb-dock';
  el.style.pointerEvents = 'auto';
  el.setAttribute('data-bref-skip', '1');
  el.setAttribute('data-ai-no-translate', '1');
  el.setAttribute('role', 'toolbar');
  el.setAttribute('aria-label', phoneTouch ? 'Estojo de marcações por toque' : 'Estojo de canetas Notein');
  hostEl.appendChild(el);

  function emit() {
    onStateChange(buildPublicState());
  }

  function favorites() {
    const favs = loadJson(FAV_KEY, []);
    return Array.isArray(favs) ? favs.filter((f) => f && tools.some((t) => t.id === f.tool)).slice(0, 8) : [];
  }

  function render() {
    if (destroyed) return;
    el.classList.toggle('is-collapsed', collapsed);

    const displayTool = hwHeld ? 'eraser' : activeTool;
    const prof = currentProfile(displayTool);
    const activeColor = displayTool === 'laser'
      ? (profiles.laser.laserColor || '#ff2626')
      : (prof.color || '#08090b');
    const activeSize = prof.sizes[prof.sizeIdx] ?? prof.sizes[0] ?? 0.6;

    if (collapsed) {
      const tp = currentProfile(displayTool);
      const tName = (NOTEIN_TOOL_DEFS.find((t) => t.id === displayTool) || NOTEIN_TOOL_DEFS[0]).label;
      el.innerHTML = `
        <button type="button" class="gb-dock-mini${hwHeld ? ' is-hw' : ''}" data-dock="mini"
          title="${tName} — toque para expandir ou arraste para mover"
          aria-label="${tName} — expandir estojo de canetas">
          ${renderNoteinToolSvg(displayTool, {
            color: tp.color,
            subtype: tp.subtype,
            tapeStyle: tp.tapeStyle,
            laserColor: profiles.laser.laserColor,
            uid: `${uid}_mini`,
            width: 34,
            height: 62
          })}
        </button>`;
      bindMini();
      return;
    }

    const favs = favorites();
    const isFav = favs.some((f) => f.tool === activeTool
      && String(f.color).toLowerCase() === String(activeColor).toLowerCase()
      && Number(f.size) === Number(activeSize));

    el.innerHTML = `
      <div class="gb-dock-handle" data-dock="handle" title="Arraste para mover • Toque para ações rápidas"></div>
      <div class="gb-dock-quick" ${quickOpen ? '' : 'hidden'}>
        <button type="button" class="gb-dock-qbtn" data-dock-action="undo" title="Desfazer última ação">↶ Desfazer</button>
        <button type="button" class="gb-dock-qbtn" data-dock-action="redo" title="Refazer ação">↷ Refazer</button>
        ${context === 'marcacoes' ? `
          ${phoneTouch ? '' : `<button type="button" class="gb-dock-qbtn${fingerWrite ? ' is-active' : ''}" data-dock="finger"
            title="Alternar escrita com o dedo">
            ${fingerWrite ? 'Dedo: Escrever' : 'Dedo: Rolar'}
          </button>`}
          <button type="button" class="gb-dock-qbtn" data-dock-action="close" title="Ocultar estojo de marcações">Ocultar</button>
        ` : ''}
        ${extraControlsHtml || ''}
      </div>
      <div class="gb-dock-bar">
        <div class="gb-dock-tools">
          ${tools.map((t) => {
            const tp = currentProfile(t.id);
            const isAct = displayTool === t.id;
            return `<button type="button"
              class="gb-dock-tool${isAct ? ' is-active' : ''}${hwHeld && t.id === 'eraser' ? ' is-hw' : ''}"
              data-dock-tool="${t.id}" title="${t.label}${isAct ? ' (toque novamente para ajustes)' : ''}"
              aria-label="${t.label}" aria-pressed="${isAct}">
              ${renderNoteinToolSvg(t.id, {
                color: tp.color,
                subtype: tp.subtype,
                tapeStyle: tp.tapeStyle,
                laserColor: profiles.laser.laserColor,
                uid: `${uid}_${t.id}`,
                width: 32,
                height: 64
              })}
            </button>`;
          }).join('')}
        </div>
        <div class="gb-dock-sep" aria-hidden="true"></div>
        <div class="gb-dock-colors">
          ${activeColorSetColors().map((hex) => {
            const sel = String(activeColor).toLowerCase() === hex.toLowerCase();
            const chevronCol = isLightSwatch(hex) ? '#1f2328' : '#ffffff';
            return `<button type="button" class="gb-dock-color${sel ? ' is-active' : ''}"
              data-dock-color="${hex}" style="background:${hex};"
              title="Cor ${hex}${sel ? ' (toque para conjuntos de cores)' : ''}" aria-label="Cor ${hex}">
              ${sel ? `<svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true">
                <path d="M3.5 5.8 L8 10.4 L12.5 5.8" fill="none" stroke="${chevronCol}" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>
              </svg>` : ''}
            </button>`;
          }).join('')}
        </div>
        <button type="button" class="gb-dock-color-sets-btn${popKind === 'color' ? ' is-active' : ''}"
          data-dock="color-sets" title="Conjuntos de cores: ${activeColorSet().label}"
          aria-label="Conjuntos de cores" aria-expanded="${popKind === 'color'}">
          <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
            <path d="M3.5 5.8 L8 10.4 L12.5 5.8" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>
          </svg>
        </button>
        <button type="button" class="gb-dock-fav" data-dock="fav"
          title="Favoritos de caneta" aria-label="Favoritos de caneta">
          ${renderNoteinGoldStarSvg(`${uid}_star`, isFav)}
        </button>
        <div class="gb-dock-sizes">
          ${prof.sizes.map((s, idx) => {
            const isSel = idx === prof.sizeIdx;
            const dotPx = Math.max(2.4, Math.min(16, 2.2 + s * 6.2));
            const dotRim = ['#08090b', '#0b0c0e', '#111827'].includes(String(activeColor).toLowerCase())
              ? 'box-shadow:0 0 0 1px rgba(255,255,255,0.22);'
              : '';
            return `<button type="button" class="gb-dock-size${isSel ? ' is-active' : ''}"
              data-dock-size-idx="${idx}"
              title="Espessura ${fmtSize(s)}${isSel ? ' (toque para ajustar)' : ''}"
              aria-label="Espessura ${fmtSize(s)}">
              <i><b style="width:${dotPx.toFixed(1)}px;height:${dotPx.toFixed(1)}px;background:${activeColor};${dotRim}"></b></i>
              <span>${fmtSize(s)}</span>
            </button>`;
          }).join('')}
        </div>
        <button type="button" class="gb-dock-collapse" data-dock="collapse"
          title="Encolher estojo em miniatura" aria-label="Encolher estojo">
          <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
            <path d="M4.5 11.5 L12 4 M7 4 h5 v5" fill="none" stroke="#1864d9" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
          </svg>
        </button>
      </div>
      <div class="gb-dock-pop" ${popKind ? '' : 'hidden'}>${buildPopoverHtml()}</div>
      <input type="color" data-dock-custom hidden value="${editingCustomSlot !== null
        ? colorSetState.customColors[editingCustomSlot]
        : (/^#[0-9a-f]{6}$/i.test(activeColor) ? activeColor : '#d91b23')}">
    `;
    bindExpanded();
    positionPopoverSafely();
  }

  function buildPopoverHtml() {
    if (!popKind) return '';
    const prof = currentProfile(activeTool);

    if (popKind === 'pen') {
      return `
        <div class="gb-dock-pop-title">Caneta</div>
        <div class="gb-dock-pop-grid">
          <button type="button" data-pop-set="subtype:ballpoint" class="${prof.subtype !== 'fountain' ? 'is-active' : ''}">Esferográfica</button>
          <button type="button" data-pop-set="subtype:fountain" class="${prof.subtype === 'fountain' ? 'is-active' : ''}">Caneta-tinteiro</button>
        </div>
        ${phoneTouch ? '' : `<div class="gb-dock-pop-row">
          <span class="gb-dock-pop-title">Forma rápida ao segurar</span>
          <button type="button" data-pop-toggle="quickShape" class="${prof.quickShape ? 'is-active' : ''}">${prof.quickShape ? 'Ativada' : 'Desativada'}</button>
        </div>`}
        ${context === 'marcacoes' ? `
          <div class="gb-dock-pop-title">${phoneTouch ? 'Marcar por toque: toque numa palavra e arraste para o trecho' : 'Uso sobre o texto'}</div>
          <div class="gb-dock-pop-grid">
            ${phoneTouch ? '' : `<button type="button" data-pop-set="textAction:free" class="${(prof.textAction || 'free') === 'free' ? 'is-active' : ''}">Escrita livre</button>`}
            <button type="button" data-pop-set="textAction:underline" class="${(phoneTouch && !['box', 'text'].includes(prof.textAction) ? 'underline' : prof.textAction) === 'underline' ? 'is-active' : ''}">Sublinhar palavras</button>
            <button type="button" data-pop-set="textAction:box" class="${prof.textAction === 'box' ? 'is-active' : ''}">Contornar palavras</button>
            <button type="button" data-pop-set="textAction:text" class="${prof.textAction === 'text' ? 'is-active' : ''}">Cor da letra</button>
          </div>
        ` : ''}
        <div class="gb-dock-pop-title">Opacidade: <b data-pop-op-lbl>${Math.round((prof.opacity ?? 1) * 100)}%</b></div>
        <input type="range" min="0.2" max="1" step="0.05" value="${prof.opacity ?? 1}" data-pop-opacity aria-label="Opacidade da caneta">
      `;
    }

    if (popKind === 'pencil') {
      return `
        <div class="gb-dock-pop-title">Lápis</div>
        <div class="gb-dock-pop-grid">
          <button type="button" data-pop-set="subtype:graphite" class="${prof.subtype !== 'rainbow' ? 'is-active' : ''}">Grafite texturizado</button>
          <button type="button" data-pop-set="subtype:rainbow" class="${prof.subtype === 'rainbow' ? 'is-active' : ''}">Arco-íris</button>
        </div>
        <div class="gb-dock-pop-title">Opacidade: <b data-pop-op-lbl>${Math.round((prof.opacity ?? 0.92) * 100)}%</b></div>
        <input type="range" min="0.25" max="1" step="0.05" value="${prof.opacity ?? 0.92}" data-pop-opacity aria-label="Opacidade do lápis">
      `;
    }

    if (popKind === 'highlighter') {
      const hm = prof.highlightMode || (context === 'marcacoes' ? 'text' : 'free');
      return `
        <div class="gb-dock-pop-title">Marca-texto</div>
        <div class="gb-dock-pop-grid">
          <button type="button" data-pop-set="subtype:chisel" class="${prof.subtype !== 'round' ? 'is-active' : ''}">Ponta chanfrada</button>
          <button type="button" data-pop-set="subtype:round" class="${prof.subtype === 'round' ? 'is-active' : ''}">Ponta redonda</button>
        </div>
        <div class="gb-dock-pop-title">${phoneTouch ? 'Realce por toque: toque numa palavra e arraste para o trecho' : 'Modo do traço'}</div>
        <div class="gb-dock-pop-grid${context === 'marcacoes' && !phoneTouch ? ' gb-dock-pop-grid--3' : ''}">
          ${context === 'marcacoes' ? `<button type="button" data-pop-set="highlightMode:text" class="${(phoneTouch ? 'text' : hm) === 'text' ? 'is-active' : ''}">Seguir texto</button>` : ''}
          ${phoneTouch ? '' : `<button type="button" data-pop-set="highlightMode:straight" class="${hm === 'straight' ? 'is-active' : ''}">Linha reta</button>
          <button type="button" data-pop-set="highlightMode:free" class="${hm === 'free' ? 'is-active' : ''}">Livre</button>`}
        </div>
        <div class="gb-dock-pop-title">Intensidade: <b data-pop-op-lbl>${Math.round((prof.opacity ?? 0.36) * 100)}%</b></div>
        <input type="range" min="0.18" max="0.75" step="0.03" value="${prof.opacity ?? 0.36}" data-pop-opacity aria-label="Intensidade do marca-texto">
      `;
    }

    if (popKind === 'tape') {
      return `
        <div class="gb-dock-pop-title">Fita de estudo (toque na fita para revelar ou cobrir)</div>
        <div class="gb-dock-pop-grid">
          <button type="button" data-pop-set="tapeMode:straight" class="${prof.tapeMode !== 'free' ? 'is-active' : ''}">Fita reta</button>
          <button type="button" data-pop-set="tapeMode:free" class="${prof.tapeMode === 'free' ? 'is-active' : ''}">Fita curva livre</button>
        </div>
        <div class="gb-dock-pop-title">Estilo da fita</div>
        <div class="gb-dock-pop-grid gb-dock-pop-grid--3">
          <button type="button" data-pop-set="tapeStyle:striped-blue" class="${(prof.tapeStyle || 'striped-blue') === 'striped-blue' ? 'is-active' : ''}">Listrada azul</button>
          <button type="button" data-pop-set="tapeStyle:striped-dark" class="${prof.tapeStyle === 'striped-dark' ? 'is-active' : ''}">Listrada escura</button>
          <button type="button" data-pop-set="tapeStyle:solid" class="${prof.tapeStyle === 'solid' ? 'is-active' : ''}">Cor sólida</button>
        </div>
        <div class="gb-dock-pop-grid">
          <button type="button" data-dock-action="tape-reveal-all">Revelar todas</button>
          <button type="button" data-dock-action="tape-cover-all">Cobrir todas</button>
        </div>
      `;
    }

    if (popKind === 'eraser') {
      const pref = getStylusEraserButtonPref();
      const em = prof.eraserMode || 'stroke';
      const ef = phoneTouch && prof.eraserFilter === 'tape' ? 'all' : (prof.eraserFilter || 'all');
      return `
        <div class="gb-dock-pop-title">Modo da borracha</div>
        <div class="gb-dock-pop-grid gb-dock-pop-grid--3">
          <button type="button" data-pop-set="eraserMode:stroke" class="${em === 'stroke' ? 'is-active' : ''}">Traço inteiro</button>
          <button type="button" data-pop-set="eraserMode:area" class="${em === 'area' ? 'is-active' : ''}">Por área</button>
          <button type="button" data-pop-set="eraserMode:circle" class="${em === 'circle' ? 'is-active' : ''}">Circular</button>
        </div>
        <div class="gb-dock-pop-title">Alvo ao apagar</div>
        <div class="gb-dock-pop-grid gb-dock-pop-grid--3">
          <button type="button" data-pop-set="eraserFilter:all" class="${ef === 'all' ? 'is-active' : ''}">Tudo</button>
          <button type="button" data-pop-set="eraserFilter:highlighter" class="${ef === 'highlighter' ? 'is-active' : ''}">Marca-texto</button>
          ${phoneTouch ? '' : `<button type="button" data-pop-set="eraserFilter:tape" class="${ef === 'tape' ? 'is-active' : ''}">Só fitas</button>`}
        </div>
        ${phoneTouch ? '' : `<div class="gb-dock-pop-title">Botão da caneta (apaga enquanto segura)</div>
        <div class="gb-dock-pop-grid gb-dock-pop-grid--3">
          <button type="button" data-dock-btn-pref="secondary" class="${pref === 'secondary' ? 'is-active' : ''}">Botão 2</button>
          <button type="button" data-dock-btn-pref="primary" class="${pref === 'primary' ? 'is-active' : ''}">Botão 1</button>
          <button type="button" data-dock="detect">Detectar…</button>
        </div>`}
        <button type="button" data-dock-action="clear-page">Limpar traços visíveis da página</button>
      `;
    }

    if (popKind === 'precision') {
      const curShape = prof.shapePreset || 'auto';
      return `
        <div class="gb-dock-pop-title">Caneta de formas</div>
        <div class="gb-dock-pop-shapes">
          ${NOTEIN_SHAPE_PRESETS.map((sh) => `
            <button type="button" data-pop-shape="${sh.id}" class="${curShape === sh.id ? 'is-active' : ''}"
              title="${sh.label}" aria-label="${sh.label}">
              <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">${sh.icon}</svg>
            </button>
          `).join('')}
        </div>
        <div class="gb-dock-pop-row">
          <span class="gb-dock-pop-title">${(NOTEIN_SHAPE_PRESETS.find((s) => s.id === curShape) || NOTEIN_SHAPE_PRESETS[0]).label}</span>
          <button type="button" data-pop-toggle="shapeFill" class="${prof.shapeFill ? 'is-active' : ''}">
            ${prof.shapeFill ? 'Com preenchimento' : 'Só contorno'}
          </button>
        </div>
      `;
    }

    if (popKind === 'laser') {
      const dur = Number.isFinite(Number(prof.laserDuration)) ? Number(prof.laserDuration) : 1800;
      return `
        <div class="gb-dock-pop-title">Ponteiro laser</div>
        <div class="gb-dock-pop-grid">
          <button type="button" data-pop-set="laserMode:trail" class="${prof.laserMode !== 'dot' ? 'is-active' : ''}">Rastro luminoso</button>
          <button type="button" data-pop-set="laserMode:dot" class="${prof.laserMode === 'dot' ? 'is-active' : ''}">Ponto laser</button>
        </div>
        <div class="gb-dock-pop-title">Permanência do rastro</div>
        <div class="gb-dock-pop-grid gb-dock-pop-grid--3">
          <button type="button" data-pop-num="laserDuration:1800" class="${dur === 1800 ? 'is-active' : ''}">1,8 s</button>
          <button type="button" data-pop-num="laserDuration:3200" class="${dur === 3200 ? 'is-active' : ''}">3,2 s</button>
          <button type="button" data-pop-num="laserDuration:0" class="${dur === 0 ? 'is-active' : ''}">Manter</button>
        </div>
      `;
    }

    if (popKind === 'color') {
      const curCol = activeTool === 'laser' ? (profiles.laser.laserColor || '#ff2626') : (prof.color || '#08090b');
      const editing = colorSetState.activeSetId === 'minhas-cores' && editingCustomSlot !== null;
      return `
        <div class="gb-dock-pop-title">Conjuntos de cores da caixa</div>
        <div class="gb-dock-color-set-list">
          ${STYLUS_DOCK_COLOR_SETS.map((set) => {
            const preview = set.id === 'minhas-cores' ? colorSetState.customColors : set.colors;
            return `<button type="button" class="gb-dock-color-set${colorSetState.activeSetId === set.id ? ' is-active' : ''}"
              data-pop-color-set="${set.id}" aria-pressed="${colorSetState.activeSetId === set.id}">
              <span class="gb-dock-color-set-name">${set.label}</span>
              <span class="gb-dock-color-set-preview" aria-hidden="true">
                ${preview.map((hex) => `<i style="background:${hex};"></i>`).join('')}
              </span>
            </button>`;
          }).join('')}
        </div>
        ${colorSetState.activeSetId === 'minhas-cores' ? `
          <div class="gb-dock-pop-title">Minhas cores — toque numa casa para editar</div>
          <div class="gb-dock-custom-colors">
            ${colorSetState.customColors.map((hex, idx) => `
              <button type="button" class="gb-dock-custom-color${editingCustomSlot === idx ? ' is-editing' : ''}"
                data-pop-custom-slot="${idx}" style="background:${hex};"
                title="Editar casa ${idx + 1} (${hex})" aria-label="Editar casa ${idx + 1} de Minhas cores"></button>
            `).join('')}
          </div>
          <div class="gb-dock-pop-title" style="font-weight:500;line-height:1.35;">
            ${editing
              ? `Editando a casa ${editingCustomSlot + 1}: escolha uma cor adicional ou a personalizada.`
              : 'A casa editada fica salva e passa a valer na caixa.'}
          </div>
        ` : ''}
        <div class="gb-dock-pop-title">Cores adicionais</div>
        <div class="gb-dock-swatches-pop">
          ${EXTRA_NOTEIN_SWATCHES.map((hex) => `
            <button type="button" class="gb-dock-sw-mini${String(curCol).toLowerCase() === hex.toLowerCase() ? ' is-active' : ''}"
              data-pop-color="${hex}" style="background:${hex};" title="Cor ${hex}" aria-label="Cor ${hex}"></button>
          `).join('')}
        </div>
        <button type="button" data-pop-custom-color>${editing ? 'Cor personalizada para esta casa…' : 'Escolher cor personalizada…'}</button>
      `;
    }

    if (popKind === 'size') {
      const curSize = prof.sizes[prof.sizeIdx] ?? 0.6;
      return `
        <div class="gb-dock-pop-title">Ajustar espessura ${prof.sizeIdx + 1}: <b data-pop-sz-lbl>${fmtSize(curSize)}</b></div>
        <input type="range" min="0.10" max="4.00" step="0.05" value="${curSize}" data-dock-size-range aria-label="Ajustar espessura">
      `;
    }

    if (popKind === 'fav') {
      const favs = favorites();
      const activeColor = activeTool === 'laser'
        ? (profiles.laser.laserColor || '#ff2626')
        : (prof.color || '#08090b');
      const activeSize = prof.sizes[prof.sizeIdx] ?? 0.6;
      return `
        <div class="gb-dock-pop-title">Favoritos de caneta</div>
        <button type="button" data-dock-fav-save class="is-active">
          + Guardar configuração atual (${(NOTEIN_TOOL_DEFS.find((t) => t.id === activeTool) || {}).label || activeTool} • ${fmtSize(activeSize)})
        </button>
        ${favs.length ? favs.map((f, i) => `
          <div class="gb-dock-fav-item">
            <button type="button" data-dock-fav-apply="${i}">
              <span style="display:inline-block;width:12px;height:12px;border-radius:4px;background:${f.color};border:1px solid rgba(255,255,255,0.35);"></span>
              <span>${(NOTEIN_TOOL_DEFS.find((t) => t.id === f.tool) || {}).label || f.tool} • ${fmtSize(f.size)}</span>
            </button>
            <button type="button" data-dock-fav-del="${i}" title="Remover favorito" aria-label="Remover favorito" style="min-width:36px;padding:0;">✕</button>
          </div>
        `).join('') : '<div class="gb-dock-pop-title" style="font-weight:500;">Nenhuma predefinição salva ainda.</div>'}
      `;
    }

    return '';
  }

  function positionPopoverSafely() {
    const pop = el.querySelector('.gb-dock-pop');
    if (!pop || pop.hidden) return;
    pop.style.left = '10px';
    pop.style.right = 'auto';
    requestAnimationFrame(() => {
      if (destroyed || !pop || pop.hidden) return;
      const hostRect = hostEl.getBoundingClientRect();
      const pr = pop.getBoundingClientRect();
      if (pr.right > hostRect.right - 8) {
        pop.style.left = 'auto';
        pop.style.right = '10px';
      }
    });
  }

  function setCollapsedState(nextCollapsed) {
    const target = Boolean(nextCollapsed);
    if (target === collapsed) return;
    const prevRect = el.getBoundingClientRect();
    const hostRect = hostEl.getBoundingClientRect();
    const saved = (loadJson(POS_KEY, {})[context]) || {};

    if (target) {
      // Salva posição expandida atual antes de encolher
      savePosState({
        collapsed: true,
        expLeft: el.offsetLeft,
        expTop: el.offsetTop
      });
      collapsed = true;
      popKind = '';
      quickOpen = false;
      render();
      if (Number.isFinite(saved.miniLeft) && Number.isFinite(saved.miniTop)) {
        el.style.left = `${saved.miniLeft}px`;
        el.style.top = `${saved.miniTop}px`;
      } else {
        // Ancora próximo ao canto onde estava a barra
        const centerLeft = (prevRect.left - hostRect.left) + (prevRect.width - 64) / 2;
        el.style.left = `${Math.round(centerLeft)}px`;
        el.style.top = `${Math.round((prevRect.top - hostRect.top) + Math.max(0, prevRect.height - 64))}px`;
      }
      clampPosition();
    } else {
      savePosState({
        collapsed: false,
        miniLeft: el.offsetLeft,
        miniTop: el.offsetTop
      });
      collapsed = false;
      popKind = '';
      quickOpen = false;
      render();
      if (Number.isFinite(saved.expLeft) && Number.isFinite(saved.expTop)) {
        el.style.left = `${saved.expLeft}px`;
        el.style.top = `${saved.expTop}px`;
      } else {
        el.style.left = `${Math.max(6, (hostEl.clientWidth - el.offsetWidth) / 2)}px`;
        el.style.top = `${Math.max(18, hostEl.clientHeight - el.offsetHeight - 14)}px`;
      }
      clampPosition();
    }
    emit();
  }

  function bindMini() {
    const miniBtn = el.querySelector('[data-dock="mini"]');
    if (!miniBtn) return;
    bindDragOrTap(miniBtn, {
      onTap: () => setCollapsedState(false),
      onMoved: () => savePosState({ miniLeft: el.offsetLeft, miniTop: el.offsetTop })
    });
  }

  function bindExpanded() {
    el.querySelectorAll('[data-dock-tool]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const nextTool = btn.getAttribute('data-dock-tool');
        if (!nextTool) return;
        if (activeTool === nextTool) {
          popKind = popKind === nextTool ? '' : nextTool;
          quickOpen = false;
          render();
          return;
        }
        activeTool = nextTool;
        if (['pen', 'pencil', 'highlighter', 'tape', 'precision'].includes(nextTool)) {
          lastInkTool = nextTool;
        }
        popKind = '';
        render();
        emit();
      });
    });

    el.querySelectorAll('[data-dock-color]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const hex = btn.getAttribute('data-dock-color');
        if (!hex) return;
        if (activeTool === 'eraser') {
          activeTool = tools.some((t) => t.id === lastInkTool) ? lastInkTool : 'pen';
        }
        const prof = currentProfile(activeTool);
        const curHex = activeTool === 'laser' ? (profiles.laser.laserColor || '#ff2626') : prof.color;
        if (String(curHex).toLowerCase() === hex.toLowerCase()) {
          popKind = popKind === 'color' ? '' : 'color';
          render();
          return;
        }
        applyToolColor(hex);
        popKind = '';
        editingCustomSlot = null;
        render();
        emit();
      });
    });

    el.querySelector('[data-dock="color-sets"]')?.addEventListener('click', () => {
      popKind = popKind === 'color' ? '' : 'color';
      if (popKind !== 'color') editingCustomSlot = null;
      quickOpen = false;
      render();
    });

    el.querySelectorAll('[data-pop-color-set]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const setId = btn.getAttribute('data-pop-color-set');
        if (!STYLUS_DOCK_COLOR_SETS.some((set) => set.id === setId)) return;
        // Trocar de conjunto só muda a caixa: cor atual e marcações ficam.
        colorSetState = { ...colorSetState, activeSetId: setId };
        if (setId !== 'minhas-cores') editingCustomSlot = null;
        saveColorSetState();
        render();
        emit();
      });
    });

    el.querySelectorAll('[data-pop-custom-slot]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.getAttribute('data-pop-custom-slot'));
        if (!Number.isInteger(idx) || idx < 0 || idx > 9) return;
        editingCustomSlot = editingCustomSlot === idx ? null : idx;
        render();
      });
    });

    el.querySelectorAll('[data-pop-color]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const hex = normalizeHexColor(btn.getAttribute('data-pop-color'), '');
        if (!hex) return;
        if (colorSetState.activeSetId === 'minhas-cores' && editingCustomSlot !== null) {
          const customColors = colorSetState.customColors.slice();
          customColors[editingCustomSlot] = hex;
          colorSetState = { ...colorSetState, customColors };
          editingCustomSlot = null;
          saveColorSetState();
        }
        applyToolColor(hex);
        popKind = '';
        render();
        emit();
      });
    });

    el.querySelector('[data-pop-custom-color]')?.addEventListener('click', () => {
      el.querySelector('[data-dock-custom]')?.click();
    });

    el.querySelector('[data-dock-custom]')?.addEventListener('change', (ev) => {
      const hex = normalizeHexColor(ev.target.value, '');
      if (!hex) return;
      if (colorSetState.activeSetId === 'minhas-cores' && editingCustomSlot !== null) {
        const customColors = colorSetState.customColors.slice();
        customColors[editingCustomSlot] = hex;
        colorSetState = { ...colorSetState, customColors };
        editingCustomSlot = null;
        saveColorSetState();
      }
      applyToolColor(hex);
      popKind = '';
      render();
      emit();
    });

    el.querySelectorAll('[data-dock-size-idx]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.getAttribute('data-dock-size-idx'));
        if (![0, 1, 2].includes(idx)) return;
        const prof = currentProfile(activeTool);
        if (prof.sizeIdx === idx) {
          popKind = popKind === 'size' ? '' : 'size';
          render();
          return;
        }
        prof.sizeIdx = idx;
        popKind = '';
        saveProfiles();
        render();
        emit();
      });
    });

    el.querySelector('[data-dock-size-range]')?.addEventListener('input', (ev) => {
      const val = Math.max(0.10, Math.min(4.00, Number(ev.target.value) || 0.6));
      const prof = currentProfile(activeTool);
      prof.sizes[prof.sizeIdx] = Number(val.toFixed(2));
      saveProfiles();
      const lbl = el.querySelector('[data-pop-sz-lbl]');
      if (lbl) lbl.textContent = fmtSize(val);
      const activeSizeBtn = el.querySelector(`.gb-dock-size[data-dock-size-idx="${prof.sizeIdx}"] span`);
      if (activeSizeBtn) activeSizeBtn.textContent = fmtSize(val);
      const dot = el.querySelector(`.gb-dock-size[data-dock-size-idx="${prof.sizeIdx}"] b`);
      if (dot) {
        const dotPx = Math.max(2.4, Math.min(16, 2.2 + val * 6.2));
        dot.style.width = `${dotPx.toFixed(1)}px`;
        dot.style.height = `${dotPx.toFixed(1)}px`;
      }
      emit();
    });

    el.querySelector('[data-pop-opacity]')?.addEventListener('input', (ev) => {
      const val = Math.max(0.15, Math.min(1, Number(ev.target.value) || 1));
      const prof = currentProfile(activeTool);
      prof.opacity = Number(val.toFixed(2));
      saveProfiles();
      const lbl = el.querySelector('[data-pop-op-lbl]');
      if (lbl) lbl.textContent = `${Math.round(val * 100)}%`;
      emit();
    });

    el.querySelectorAll('[data-pop-set]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const raw = btn.getAttribute('data-pop-set') || '';
        const sep = raw.indexOf(':');
        if (sep <= 0) return;
        const field = raw.slice(0, sep);
        const val = raw.slice(sep + 1);
        const prof = currentProfile(activeTool);
        prof[field] = val;
        saveProfiles();
        render();
        emit();
      });
    });

    el.querySelectorAll('[data-pop-num]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const raw = btn.getAttribute('data-pop-num') || '';
        const sep = raw.indexOf(':');
        if (sep <= 0) return;
        const field = raw.slice(0, sep);
        const val = Number(raw.slice(sep + 1));
        const prof = currentProfile(activeTool);
        prof[field] = Number.isFinite(val) ? val : 0;
        saveProfiles();
        render();
        emit();
      });
    });

    el.querySelectorAll('[data-pop-toggle]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const field = btn.getAttribute('data-pop-toggle');
        if (!field) return;
        const prof = currentProfile(activeTool);
        prof[field] = !prof[field];
        saveProfiles();
        render();
        emit();
      });
    });

    el.querySelectorAll('[data-pop-shape]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const shapeId = btn.getAttribute('data-pop-shape') || 'auto';
        profiles.precision.shapePreset = shapeId;
        saveProfiles();
        popKind = '';
        render();
        emit();
      });
    });

    el.querySelector('[data-dock="collapse"]')?.addEventListener('click', () => {
      setCollapsedState(true);
    });

    el.querySelector('[data-dock="fav"]')?.addEventListener('click', () => {
      popKind = popKind === 'fav' ? '' : 'fav';
      render();
    });

    el.querySelector('[data-dock-fav-save]')?.addEventListener('click', () => {
      const st = buildPublicState();
      const favs = favorites().filter((f) => !(
        f.tool === st.tool
        && String(f.color).toLowerCase() === String(st.color).toLowerCase()
        && Number(f.size) === Number(st.size)
      ));
      favs.unshift({
        tool: st.tool,
        color: st.color,
        size: st.size,
        subtype: st.subtype,
        shapePreset: st.shapePreset
      });
      saveJson(FAV_KEY, favs.slice(0, 8));
      render();
    });

    el.querySelectorAll('[data-dock-fav-apply]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const f = favorites()[Number(btn.getAttribute('data-dock-fav-apply'))];
        if (!f) return;
        const nextTool = tools.some((t) => t.id === f.tool) ? f.tool : 'pen';
        activeTool = nextTool;
        const prof = currentProfile(nextTool);
        if (nextTool === 'laser') profiles.laser.laserColor = f.color || '#ff2626';
        else if (f.color) prof.color = f.color;
        if (Number.isFinite(Number(f.size))) {
          const matchIdx = prof.sizes.findIndex((s) => Math.abs(s - Number(f.size)) < 0.02);
          if (matchIdx >= 0) prof.sizeIdx = matchIdx;
          else prof.sizes[prof.sizeIdx] = Number(Number(f.size).toFixed(2));
        }
        if (f.subtype) prof.subtype = f.subtype;
        if (f.shapePreset && nextTool === 'precision') profiles.precision.shapePreset = f.shapePreset;
        saveProfiles();
        popKind = '';
        render();
        emit();
      });
    });

    el.querySelectorAll('[data-dock-fav-del]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.getAttribute('data-dock-fav-del'));
        const favs = favorites();
        if (idx >= 0 && idx < favs.length) {
          favs.splice(idx, 1);
          saveJson(FAV_KEY, favs);
          render();
        }
      });
    });

    el.querySelectorAll('[data-dock-btn-pref]').forEach((btn) => {
      btn.addEventListener('click', () => {
        setStylusEraserButtonPref(btn.getAttribute('data-dock-btn-pref'));
        render();
      });
    });

    el.querySelector('[data-dock="detect"]')?.addEventListener('click', (ev) => {
      ev.currentTarget.textContent = 'Pressione…';
      if (cancelDetect) cancelDetect();
      cancelDetect = startStylusButtonDetect(() => { popKind = 'eraser'; render(); });
    });

    el.querySelector('[data-dock="finger"]')?.addEventListener('click', () => {
      fingerWrite = !fingerWrite;
      render();
      emit();
    });

    el.querySelectorAll('[data-dock-action]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const act = btn.getAttribute('data-dock-action');
        if (act === 'tape-reveal-all' || act === 'tape-cover-all' || act === 'clear-page') {
          popKind = '';
          render();
        }
        onAction(act, buildPublicState());
      });
    });

    const handle = el.querySelector('[data-dock="handle"]');
    if (handle) {
      bindDragOrTap(handle, {
        onTap: () => {
          quickOpen = !quickOpen;
          if (quickOpen) popKind = '';
          render();
        },
        onMoved: () => savePosState({ expLeft: el.offsetLeft, expTop: el.offsetTop })
      });
    }
  }

  function clampPosition() {
    if (destroyed) return;
    const hostW = Math.max(80, hostEl.clientWidth || window.innerWidth);
    const hostH = Math.max(80, hostEl.clientHeight || window.innerHeight);
    const w = el.offsetWidth || (collapsed ? 64 : 620);
    const h = el.offsetHeight || (collapsed ? 64 : 68);
    const minTop = collapsed ? 8 : 18;
    let left = Number.isFinite(el.offsetLeft) ? el.offsetLeft : 8;
    let top = Number.isFinite(el.offsetTop) ? el.offsetTop : (hostH - h - 14);
    left = Math.max(6, Math.min(left, Math.max(6, hostW - w - 6)));
    top = Math.max(minTop, Math.min(top, Math.max(minTop, hostH - h - 8)));
    el.style.left = `${Math.round(left)}px`;
    el.style.top = `${Math.round(top)}px`;
    el.style.right = 'auto';
    el.style.bottom = 'auto';
    el.style.transform = 'none';
  }

  function bindDragOrTap(targetEl, { onTap, onMoved }) {
    targetEl.addEventListener('pointerdown', (ev) => {
      if (ev.button && ev.button !== 0) return;
      ev.preventDefault();
      ev.stopPropagation();
      const originX = ev.clientX;
      const originY = ev.clientY;
      const startLeft = el.offsetLeft;
      const startTop = el.offsetTop;
      let moved = false;

      const move = (e2) => {
        const dx = e2.clientX - originX;
        const dy = e2.clientY - originY;
        if (!moved && Math.hypot(dx, dy) > 5) moved = true;
        if (!moved) return;
        el.style.left = `${startLeft + dx}px`;
        el.style.top = `${startTop + dy}px`;
        el.style.right = 'auto';
        el.style.bottom = 'auto';
        el.style.transform = 'none';
        clampPosition();
      };
      const up = () => {
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', up);
        window.removeEventListener('pointercancel', up);
        if (moved) {
          if (onMoved) onMoved();
        } else if (onTap) {
          onTap();
        }
      };
      window.addEventListener('pointermove', move);
      window.addEventListener('pointerup', up);
      window.addEventListener('pointercancel', up);
    });
  }

  const onOutsidePointerDown = (ev) => {
    if (destroyed || (!popKind && !quickOpen)) return;
    if (ev.target && el.contains(ev.target)) return;
    popKind = '';
    quickOpen = false;
    render();
  };
  const onWindowResize = () => clampPosition();
  const onColorSetsChanged = (ev) => {
    if (destroyed || !ev.detail || ev.detail.source === uid) return;
    colorSetState = loadColorSetState();
    if (colorSetState.activeSetId !== 'minhas-cores') editingCustomSlot = null;
    render();
  };
  window.addEventListener('pointerdown', onOutsidePointerDown, true);
  window.addEventListener('resize', onWindowResize);
  window.addEventListener(COLOR_SETS_EVENT, onColorSetsChanged);

  // Sincroniza estado inicial passado pelo controlador se houver cor/tamanho explícitos
  if (initialState && typeof initialState === 'object') {
    const prof = currentProfile(activeTool);
    if (typeof initialState.color === 'string' && /^#[0-9a-f]{6}$/i.test(initialState.color)
      && initialState.syncInitialColor) {
      prof.color = initialState.color;
    }
    if (initialState.eraserMode && ['stroke', 'area', 'circle'].includes(initialState.eraserMode)) {
      profiles.eraser.eraserMode = initialState.eraserMode;
    }
  }

  render();
  requestAnimationFrame(() => {
    if (destroyed) return;
    const saved = (loadJson(POS_KEY, {})[context]) || {};
    if (collapsed) {
      if (Number.isFinite(saved.miniLeft) && Number.isFinite(saved.miniTop)) {
        el.style.left = `${saved.miniLeft}px`;
        el.style.top = `${saved.miniTop}px`;
      } else {
        el.style.left = '16px';
        el.style.top = `${Math.max(16, (hostEl.clientHeight || window.innerHeight) - 84)}px`;
      }
    } else if (Number.isFinite(saved.expLeft) && Number.isFinite(saved.expTop)) {
      el.style.left = `${saved.expLeft}px`;
      el.style.top = `${saved.expTop}px`;
    } else {
      const hostW = hostEl.clientWidth || window.innerWidth;
      const hostH = hostEl.clientHeight || window.innerHeight;
      el.style.left = `${Math.max(6, (hostW - el.offsetWidth) / 2)}px`;
      el.style.top = `${Math.max(18, hostH - el.offsetHeight - 14)}px`;
    }
    clampPosition();
  });

  return {
    setState(partial = {}) {
      if (!partial || typeof partial !== 'object') return;
      let changed = false;
      if (partial.tool && tools.some((t) => t.id === partial.tool) && partial.tool !== activeTool) {
        activeTool = partial.tool;
        if (['pen', 'pencil', 'highlighter', 'tape', 'precision'].includes(activeTool)) {
          lastInkTool = activeTool;
        }
        changed = true;
      }
      const prof = currentProfile(activeTool);
      if (typeof partial.color === 'string' && /^#[0-9a-f]{6}$/i.test(partial.color)
        && partial.syncColorToProfile) {
        if (activeTool === 'laser') profiles.laser.laserColor = partial.color;
        else prof.color = partial.color;
        saveProfiles();
        changed = true;
      }
      if (!phoneTouch && typeof partial.fingerWrite === 'boolean' && partial.fingerWrite !== fingerWrite) {
        fingerWrite = partial.fingerWrite;
        changed = true;
      }
      if (typeof partial.collapsed === 'boolean' && partial.collapsed !== collapsed) {
        setCollapsedState(partial.collapsed);
        return;
      }
      if (changed) render();
    },
    getState() {
      return buildPublicState();
    },
    setHwEraserHeld(held) {
      const next = Boolean(held);
      if (next === hwHeld) return;
      hwHeld = next;
      render();
    },
    setCollapsed(next) {
      setCollapsedState(Boolean(next));
    },
    isCollapsed() {
      return collapsed;
    },
    destroy() {
      destroyed = true;
      if (cancelDetect) cancelDetect();
      window.removeEventListener('pointerdown', onOutsidePointerDown, true);
      window.removeEventListener('resize', onWindowResize);
      window.removeEventListener(COLOR_SETS_EVENT, onColorSetsChanged);
      el.remove();
    }
  };
}

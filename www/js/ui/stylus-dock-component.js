/**
 * Barra flutuante escura de canetas, compartilhada pelo Mural Visual, pela
 * Lousa Caneta e pelas Marcações da Bíblia (fiel à captura de referência do
 * Fabio): 8 instrumentos desenhados, 10 cores 2×5, favoritos, espessuras
 * 0,80/1,20/1,60, alça de arrastar e canto listrado para recolher.
 * Na Lousa o marca-texto NÃO entra (decisão D4 do Fabio, 19/12/2026).
 */
import {
  getStylusEraserButtonPref,
  setStylusEraserButtonPref,
  startStylusButtonDetect
} from './stylus-hardware-buttons.js';

export const STYLUS_DOCK_COLORS = Object.freeze([
  '#111827', '#2b3688', '#e02424', '#7f4f4f', '#7c3aed',
  '#0088ff', '#34d399', '#f5b800', '#f96b07', '#ffffff'
]);
export const STYLUS_DOCK_SIZES = Object.freeze([0.8, 1.2, 1.6]);

const POS_KEY = 'gobible_stylus_dock_pos_v1';
const FAV_KEY = 'gobible_stylus_favorites_v1';

const TOOL_DEFS = [
  { id: 'pen', label: 'Caneta ponta fina' },
  { id: 'pencil', label: 'Lápis grafite' },
  { id: 'highlighter', label: 'Marca-texto chanfrado' },
  { id: 'tape', label: 'Fita de estudo' },
  { id: 'eraser', label: 'Borracha' },
  { id: 'lasso', label: 'Laço de seleção' },
  { id: 'precision', label: 'Caneta técnica, seta e formas' },
  { id: 'laser', label: 'Ponteiro laser' }
];

function toolSvg(id, color) {
  const c = color || '#e02424';
  const body = {
    pen: `<path d="M14 4 L18 26 L15.5 44 L14 48 L12.5 44 L10 26 Z" fill="#15161a"/><path d="M10 26 h8 l-.7 6 h-6.6 Z" fill="${c}"/><path d="M13.2 44 h1.6 L14 50 Z" fill="#d8dbe2"/>`,
    pencil: `<path d="M11 50 L11 18 L14 6 L17 18 L17 50 Z" fill="#e8c39a"/><path d="M11 18 L14 6 L17 18 Z" fill="#f4e2c8"/><path d="M13 10.5 L14 6 L15 10.5 Z" fill="#222"/><path d="M11 50 h6 v-6 h-6 Z" fill="#3a3d44"/>`,
    highlighter: `<path d="M10 50 L10 20 L13 8 h4 L18 20 L18 50 Z" fill="#15161a"/><path d="M12 12 h4 l.8 6 h-5.6 Z" fill="${c}"/><rect x="10" y="34" width="8" height="3.4" fill="${c}"/>`,
    tape: `<rect x="8" y="10" width="12" height="40" rx="5" fill="#eef4fb"/><path d="M8 18 l12-7 v7 l-12 7 Z M8 32 l12-7 v7 l-12 7 Z M8 46 l12-7 v7 l-12 4 Z" fill="#bcd9f7"/>`,
    eraser: `<path d="M9 50 L9 22 a5 5 0 0 1 10 0 L19 50 Z" fill="#e8a2a8"/><path d="M9 34 h10 v16 H9 Z" fill="#15161a"/>`,
    lasso: `<path d="M11 50 L11 24 L14 8 L17 24 L17 50 Z" fill="#15161a"/><path d="M11.5 16 l5-3 M11.5 21 l5-3" stroke="#d8dbe2" stroke-width="1.6"/><circle cx="14" cy="38" r="4.4" fill="none" stroke="#d8dbe2" stroke-width="1.6" stroke-dasharray="2.4 2"/>`,
    precision: `<path d="M12 50 L12.8 22 L14 6 L15.2 22 L16 50 Z" fill="#15161a"/><rect x="11.6" y="34" width="4.8" height="3.4" fill="${c}"/><path d="M13.4 12 h1.2 L14 5 Z" fill="${c}"/>`,
    laser: `<rect x="10.5" y="18" width="7" height="32" rx="2" fill="#c9ccd4"/><rect x="10.5" y="18" width="2.4" height="32" fill="#8f939e"/><path d="M13.2 18 L14 4 L14.8 18 Z" fill="#ff2222"/><circle cx="14" cy="4" r="1.8" fill="#ff5555"/>`
  };
  return `<svg viewBox="0 0 28 52" width="26" height="48" aria-hidden="true">${body[id] || body.pen}</svg>`;
}

let stylesInjected = false;
function ensureStyles() {
  if (stylesInjected) return;
  stylesInjected = true;
  const st = document.createElement('style');
  st.id = 'gobible-stylus-dock-css';
  st.textContent = `
.gb-dock{position:absolute;z-index:40;display:flex;align-items:flex-end;gap:10px;
 background:#26282c;border:1px solid rgba(255,255,255,.10);border-radius:16px;
 box-shadow:0 10px 30px rgba(0,0,0,.35);padding:8px 14px 10px;color:#f2f3f5;
 font:13px system-ui,sans-serif;touch-action:none;user-select:none;-webkit-user-select:none;max-width:96%}
.gb-dock-handle{position:absolute;top:-9px;left:50%;transform:translateX(-50%);width:74px;height:14px;
 border-radius:8px;background:rgba(120,124,134,.55);cursor:grab;touch-action:none}
.gb-dock-collapse{position:absolute;top:0;right:0;width:30px;height:22px;border:0;cursor:pointer;
 border-radius:0 16px 0 10px;color:#7db8ff;font-size:11px;line-height:1;
 background:repeating-linear-gradient(45deg,rgba(125,184,255,.0) 0 4px,rgba(125,184,255,.55) 4px 6px)}
.gb-dock-tools{display:flex;align-items:flex-end;gap:2px}
.gb-dock-tool{border:0;background:transparent;cursor:pointer;padding:2px 3px 0;border-radius:10px;
 transform:translateY(7px);transition:transform .15s ease;position:relative}
.gb-dock-tool.is-active{transform:translateY(0)}
.gb-dock-tool.is-active::after{content:"";position:absolute;left:20%;right:20%;bottom:-3px;height:3px;
 border-radius:2px;background:#1d8cf8;box-shadow:0 0 8px #1d8cf8}
.gb-dock-tool.is-hw{outline:2px solid #ff8a8a;outline-offset:-2px}
.gb-dock-sep{width:0;align-self:stretch;border-left:2px dashed rgba(255,255,255,.25);margin:4px 2px}
.gb-dock-colors{display:grid;grid-template-columns:repeat(5,26px);gap:6px;padding-bottom:2px}
.gb-dock-color{width:26px;height:26px;border-radius:7px;border:1px solid rgba(255,255,255,.25);
 cursor:pointer;color:#fff;font-size:14px;line-height:1;padding:0;display:grid;place-items:center}
.gb-dock-fav{border:0;background:transparent;color:#f5b800;font-size:21px;cursor:pointer;padding:2px}
.gb-dock-sizes{display:flex;gap:10px;align-items:flex-end;padding-bottom:1px}
.gb-dock-size{border:0;background:transparent;cursor:pointer;color:#d8dbe2;font-size:11px;
 display:flex;flex-direction:column;align-items:center;gap:3px;padding:0}
.gb-dock-size i{display:grid;place-items:center;width:30px;height:30px;border-radius:50%;
 border:2px solid rgba(255,255,255,.35)}
.gb-dock-size.is-active i{border-color:#1d8cf8}
.gb-dock-size b{border-radius:50%;display:block}
.gb-dock-extra{display:flex;gap:6px;align-items:center;padding-bottom:4px}
.gb-dock-extra button{background:rgba(255,255,255,.10);color:#f2f3f5;border:1px solid rgba(255,255,255,.18);
 border-radius:999px;padding:7px 11px;cursor:pointer;font-size:12px}
.gb-dock-extra button.is-active{background:#1d8cf8;border-color:#1d8cf8;color:#fff}
.gb-dock-pop{position:absolute;bottom:calc(100% + 10px);left:8px;background:#2e3036;color:#f2f3f5;
 border:1px solid rgba(255,255,255,.14);border-radius:12px;padding:10px;box-shadow:0 10px 28px rgba(0,0,0,.4);
 display:flex;flex-direction:column;gap:7px;min-width:230px;z-index:41}
.gb-dock-pop[hidden]{display:none}
.gb-dock-pop button{background:rgba(255,255,255,.08);color:#f2f3f5;border:1px solid rgba(255,255,255,.16);
 border-radius:9px;padding:8px 10px;cursor:pointer;text-align:left;font-size:13px}
.gb-dock-pop button.is-active{background:#1d8cf8;border-color:#1d8cf8}
.gb-dock-pop label{font-size:12px;color:#c9ccd4}
.gb-dock.is-collapsed .gb-dock-colors,.gb-dock.is-collapsed .gb-dock-sizes,
.gb-dock.is-collapsed .gb-dock-fav,.gb-dock.is-collapsed .gb-dock-sep{display:none}
@media (max-width:760px){.gb-dock{gap:6px;padding:8px 8px 9px}.gb-dock-colors{grid-template-columns:repeat(5,22px)}
.gb-dock-color{width:22px;height:22px}.gb-dock-tool svg{width:21px;height:39px}}`;
  document.head.appendChild(st);
}

function loadJson(key, fallback) {
  try {
    const v = JSON.parse(window.localStorage.getItem(key) || 'null');
    return v && typeof v === 'object' ? v : fallback;
  } catch (e) { return fallback; }
}
function saveJson(key, value) {
  try { window.localStorage.setItem(key, JSON.stringify(value)); } catch (e) { /* noop */ }
}

export function mountStylusDock({
  hostEl,
  context = 'lousa',
  initialState = {},
  extraControlsHtml = '',
  onStateChange = () => {},
  onAction = () => {}
} = {}) {
  if (!hostEl) return { setState() {}, setHwEraserHeld() {}, destroy() {} };
  ensureStyles();

  const state = {
    tool: 'pen',
    color: '#e02424',
    size: 1.2,
    eraserMode: 'stroke',
    precisionMode: 'shape',
    ...initialState
  };
  // Decisão D4 do Fabio: Lousa sem marca-texto.
  const tools = TOOL_DEFS.filter((t) => !(context === 'lousa' && t.id === 'highlighter'));
  if (!tools.some((t) => t.id === state.tool)) state.tool = 'pen';

  const el = document.createElement('div');
  el.className = 'gb-dock';
  el.setAttribute('data-bref-skip', '1');
  el.setAttribute('data-ai-no-translate', '1');
  el.setAttribute('role', 'toolbar');
  el.setAttribute('aria-label', 'Ferramentas de caneta');
  hostEl.appendChild(el);

  let collapsed = false;
  let popKind = '';
  let cancelDetect = null;
  let destroyed = false;

  function emit() { onStateChange({ ...state }); }

  function favorites() {
    const favs = loadJson(FAV_KEY, []);
    return Array.isArray(favs) ? favs.slice(0, 5) : [];
  }

  function render() {
    if (destroyed) return;
    el.classList.toggle('is-collapsed', collapsed);
    const favs = favorites();
    const isFav = favs.some((f) => f.tool === state.tool && f.color === state.color
      && Number(f.size) === Number(state.size));
    el.innerHTML = `
      <div class="gb-dock-handle" title="Arrastar a barra" aria-hidden="true"></div>
      <button type="button" class="gb-dock-collapse" data-dock="collapse"
        title="${collapsed ? 'Expandir cores e espessuras' : 'Recolher cores e espessuras'}"
        aria-label="${collapsed ? 'Expandir' : 'Recolher'}">${collapsed ? '◢' : '◣'}</button>
      <div class="gb-dock-tools">
        ${tools.map((t) => `
          <button type="button" class="gb-dock-tool${state.tool === t.id ? ' is-active' : ''}"
            data-dock-tool="${t.id}" title="${t.label}" aria-label="${t.label}"
            aria-pressed="${state.tool === t.id}">${toolSvg(t.id, state.color)}</button>`).join('')}
      </div>
      <div class="gb-dock-sep"></div>
      <div class="gb-dock-colors">
        ${STYLUS_DOCK_COLORS.map((hex) => `
          <button type="button" class="gb-dock-color" data-dock-color="${hex}"
            style="background:${hex};${hex === '#ffffff' ? 'color:#333;' : ''}"
            title="Cor ${hex}" aria-label="Cor ${hex}">${state.color.toLowerCase() === hex ? '⌄' : ''}</button>`).join('')}
      </div>
      <button type="button" class="gb-dock-fav" data-dock="fav"
        title="${isFav ? 'Remover dos favoritos' : 'Guardar ferramenta, cor e espessura nos favoritos'}"
        aria-label="Favoritos">${isFav ? '★' : '☆'}</button>
      <div class="gb-dock-sizes">
        ${STYLUS_DOCK_SIZES.map((s) => `
          <button type="button" class="gb-dock-size${Number(state.size) === s ? ' is-active' : ''}"
            data-dock-size="${s}" title="Espessura ${String(s.toFixed(2)).replace('.', ',')}"
            aria-label="Espessura ${String(s.toFixed(2)).replace('.', ',')}">
            <i><b style="width:${4 + s * 5}px;height:${4 + s * 5}px;background:${state.color}"></b></i>
            <span>${String(s.toFixed(2)).replace('.', ',')}</span>
          </button>`).join('')}
      </div>
      ${extraControlsHtml ? `<div class="gb-dock-extra">${extraControlsHtml}</div>` : ''}
      <div class="gb-dock-pop" ${popKind ? '' : 'hidden'}>${popHtml()}</div>
      <input type="color" data-dock-custom hidden value="${/^#[0-9a-f]{6}$/i.test(state.color) ? state.color : '#e02424'}">
    `;
    bind();
  }

  function popHtml() {
    if (popKind === 'eraser') {
      const pref = getStylusEraserButtonPref();
      return `
        <label>Borracha</label>
        <button type="button" data-dock-eraser-mode="stroke" class="${state.eraserMode === 'stroke' ? 'is-active' : ''}">Traço inteiro</button>
        <button type="button" data-dock-eraser-mode="area" class="${state.eraserMode === 'area' ? 'is-active' : ''}">Por área</button>
        <label>Botão da caneta que apaga ao segurar</label>
        <button type="button" data-dock-btn-pref="secondary" class="${pref === 'secondary' ? 'is-active' : ''}">Botão 2</button>
        <button type="button" data-dock-btn-pref="primary" class="${pref === 'primary' ? 'is-active' : ''}">Botão 1</button>
        <button type="button" data-dock="detect">Detectar pressionando o botão…</button>`;
    }
    if (popKind === 'precision') {
      return `
        <label>Caneta técnica</label>
        <button type="button" data-dock-precision="shape" class="${state.precisionMode === 'shape' ? 'is-active' : ''}">Traço técnico + forma ao segurar</button>
        <button type="button" data-dock-precision="arrow" class="${state.precisionMode === 'arrow' ? 'is-active' : ''}">Seta direta</button>`;
    }
    if (popKind === 'size') {
      return `
        <label>Espessura fina: <b>${String(Number(state.size).toFixed(2)).replace('.', ',')}</b></label>
        <input type="range" min="0.4" max="4" step="0.1" value="${state.size}" data-dock-size-range
          aria-label="Espessura fina">`;
    }
    if (popKind === 'fav') {
      const favs = favorites();
      if (!favs.length) return '<label>Nenhum favorito ainda. Toque na estrela para guardar.</label>';
      return `<label>Favoritos</label>` + favs.map((f, i) => `
        <button type="button" data-dock-fav-apply="${i}">
          ${(TOOL_DEFS.find((t) => t.id === f.tool) || {}).label || f.tool} ·
          <span style="color:${f.color}">●</span> ${String(Number(f.size).toFixed(2)).replace('.', ',')}
        </button>`).join('');
    }
    return '';
  }

  function setTool(tool) {
    if (state.tool === tool && (tool === 'eraser' || tool === 'precision')) {
      popKind = popKind === tool ? '' : tool;
      render();
      return;
    }
    state.tool = tool;
    popKind = '';
    render();
    emit();
  }

  function bind() {
    el.querySelectorAll('[data-dock-tool]').forEach((btn) => {
      btn.addEventListener('click', () => setTool(btn.getAttribute('data-dock-tool')));
    });
    el.querySelectorAll('[data-dock-color]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const hex = btn.getAttribute('data-dock-color');
        if (state.color.toLowerCase() === hex.toLowerCase()) {
          el.querySelector('[data-dock-custom]')?.click();
          return;
        }
        state.color = hex;
        if (state.tool === 'eraser' || state.tool === 'lasso' || state.tool === 'laser') {
          state.tool = 'pen';
        }
        render();
        emit();
      });
    });
    el.querySelector('[data-dock-custom]')?.addEventListener('input', (ev) => {
      state.color = ev.target.value;
      render();
      emit();
    });
    el.querySelectorAll('[data-dock-size]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const s = Number(btn.getAttribute('data-dock-size'));
        if (Number(state.size) === s) {
          popKind = popKind === 'size' ? '' : 'size';
          render();
          return;
        }
        state.size = s;
        popKind = '';
        render();
        emit();
      });
    });
    el.querySelector('[data-dock-size-range]')?.addEventListener('input', (ev) => {
      state.size = Number(ev.target.value) || 1.2;
      emit();
    });
    el.querySelector('[data-dock="collapse"]')?.addEventListener('click', () => {
      collapsed = !collapsed;
      popKind = '';
      render();
      clampPosition();
    });
    el.querySelector('[data-dock="fav"]')?.addEventListener('click', (ev) => {
      if (ev.detail > 1) return;
      const favs = favorites();
      const idx = favs.findIndex((f) => f.tool === state.tool && f.color === state.color
        && Number(f.size) === Number(state.size));
      if (idx >= 0) {
        favs.splice(idx, 1);
        saveJson(FAV_KEY, favs);
        render();
      } else if (favs.length && popKind !== 'fav') {
        popKind = 'fav';
        render();
      } else {
        favs.unshift({ tool: state.tool, color: state.color, size: state.size });
        saveJson(FAV_KEY, favs.slice(0, 5));
        popKind = '';
        render();
      }
    });
    el.querySelectorAll('[data-dock-fav-apply]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const f = favorites()[Number(btn.getAttribute('data-dock-fav-apply'))];
        if (!f) return;
        Object.assign(state, { tool: f.tool, color: f.color, size: Number(f.size) || 1.2 });
        if (!tools.some((t) => t.id === state.tool)) state.tool = 'pen';
        popKind = '';
        render();
        emit();
      });
    });
    el.querySelectorAll('[data-dock-eraser-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.eraserMode = btn.getAttribute('data-dock-eraser-mode');
        render();
        emit();
      });
    });
    el.querySelectorAll('[data-dock-btn-pref]').forEach((btn) => {
      btn.addEventListener('click', () => {
        setStylusEraserButtonPref(btn.getAttribute('data-dock-btn-pref'));
        render();
      });
    });
    el.querySelector('[data-dock="detect"]')?.addEventListener('click', (ev) => {
      ev.target.textContent = 'Pressione o botão da caneta…';
      if (cancelDetect) cancelDetect();
      cancelDetect = startStylusButtonDetect(() => { popKind = ''; render(); });
    });
    el.querySelectorAll('[data-dock-precision]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.precisionMode = btn.getAttribute('data-dock-precision');
        popKind = '';
        render();
        emit();
      });
    });
    el.querySelectorAll('[data-dock-action]').forEach((btn) => {
      btn.addEventListener('click', () => onAction(btn.getAttribute('data-dock-action'), { ...state }));
    });
    bindDrag(el.querySelector('.gb-dock-handle'));
  }

  function clampPosition() {
    const host = hostEl.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    let left = el.offsetLeft;
    let top = el.offsetTop;
    left = Math.max(4, Math.min(left, Math.max(4, host.width - r.width - 4)));
    top = Math.max(12, Math.min(top, Math.max(12, host.height - r.height - 4)));
    el.style.left = `${left}px`;
    el.style.top = `${top}px`;
    el.style.right = 'auto';
    el.style.bottom = 'auto';
    el.style.transform = 'none';
  }

  function bindDrag(handle) {
    if (!handle) return;
    handle.addEventListener('pointerdown', (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      const startX = ev.clientX - el.offsetLeft;
      const startY = ev.clientY - el.offsetTop;
      const move = (e2) => {
        el.style.left = `${e2.clientX - startX}px`;
        el.style.top = `${e2.clientY - startY}px`;
        el.style.right = 'auto';
        el.style.bottom = 'auto';
        el.style.transform = 'none';
        clampPosition();
      };
      const up = () => {
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', up);
        const all = loadJson(POS_KEY, {});
        all[context] = { left: el.offsetLeft, top: el.offsetTop };
        saveJson(POS_KEY, all);
      };
      window.addEventListener('pointermove', move);
      window.addEventListener('pointerup', up);
    });
  }

  // Posição inicial: salva por contexto, senão centrada embaixo.
  render();
  const saved = loadJson(POS_KEY, {})[context];
  requestAnimationFrame(() => {
    if (destroyed) return;
    if (saved && Number.isFinite(saved.left) && Number.isFinite(saved.top)) {
      el.style.left = `${saved.left}px`;
      el.style.top = `${saved.top}px`;
    } else {
      el.style.left = `${Math.max(4, (hostEl.clientWidth - el.offsetWidth) / 2)}px`;
      el.style.top = `${Math.max(12, hostEl.clientHeight - el.offsetHeight - 14)}px`;
    }
    clampPosition();
  });

  return {
    setState(partial = {}) {
      Object.assign(state, partial);
      if (!tools.some((t) => t.id === state.tool)) state.tool = 'pen';
      render();
    },
    getState() { return { ...state }; },
    setHwEraserHeld(held) {
      const btn = el.querySelector('[data-dock-tool="eraser"]');
      if (btn) btn.classList.toggle('is-hw', Boolean(held));
    },
    destroy() {
      destroyed = true;
      if (cancelDetect) cancelDetect();
      el.remove();
    }
  };
}

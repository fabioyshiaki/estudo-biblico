/**
 * Motor compartilhado de traços das 8 ferramentas da barra de canetas
 * (Mural Visual, Lousa Caneta e Marcações). Puro: desenha, detecta forma,
 * seleciona por laço e apaga por área sem conhecer a tela que o usa.
 * Pontos aceitos: {x,y,pressure?} ou [x,y]. Coordenadas na unidade do
 * chamador; `scale` converte widthMm (0,80/1,20/1,60) para essa unidade.
 */

export const STYLUS_TOOLS = Object.freeze([
  'pen', 'pencil', 'highlighter', 'tape', 'eraser', 'lasso', 'precision', 'laser'
]);

export function strokePoints(stroke) {
  const raw = (stroke && (stroke.points || stroke.pts)) || [];
  return raw.map((p) => Array.isArray(p)
    ? { x: Number(p[0]) || 0, y: Number(p[1]) || 0, pressure: Number(p[2]) || 0 }
    : { x: Number(p.x) || 0, y: Number(p.y) || 0, pressure: Number(p.pressure) || 0 });
}

export function strokeColor(stroke, inkCss) {
  const c = stroke && (stroke.hex || stroke.color);
  if (!c || c === 'ink') return inkCss || '#111827';
  return c;
}

function widthPx(stroke, scale) {
  const mm = Number(stroke && (stroke.widthMm ?? stroke.size)) || 1.2;
  return Math.max(0.6, mm * (Number(scale) || 3));
}

function tracePath(ctx, pts) {
  if (!pts.length) return;
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  if (pts.length === 1) {
    ctx.lineTo(pts[0].x + 0.01, pts[0].y + 0.01);
    return;
  }
  for (let i = 1; i < pts.length - 1; i += 1) {
    const mx = (pts[i].x + pts[i + 1].x) / 2;
    const my = (pts[i].y + pts[i + 1].y) / 2;
    ctx.quadraticCurveTo(pts[i].x, pts[i].y, mx, my);
  }
  const last = pts[pts.length - 1];
  ctx.lineTo(last.x, last.y);
}

// Grafite determinístico: semente derivada das coordenadas, sem tremer
// ao redesenhar (nada de Math.random no render).
function seeded(n) {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}

function drawPencil(ctx, pts, w, color) {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (let pass = 0; pass < 3; pass += 1) {
    ctx.globalAlpha = pass === 0 ? 0.55 : 0.22;
    ctx.lineWidth = Math.max(0.5, w * (pass === 0 ? 0.8 : 0.55));
    ctx.beginPath();
    pts.forEach((p, i) => {
      const jx = (seeded(p.x + pass * 17) - 0.5) * w * 0.7;
      const jy = (seeded(p.y + pass * 29) - 0.5) * w * 0.7;
      if (i === 0) ctx.moveTo(p.x + jx, p.y + jy);
      else ctx.lineTo(p.x + jx, p.y + jy);
    });
    ctx.stroke();
  }
  ctx.restore();
}

function drawTape(ctx, pts, w, stroke) {
  if (pts.length < 2) return;
  const a = pts[0];
  const b = pts[pts.length - 1];
  const len = Math.hypot(b.x - a.x, b.y - a.y);
  if (len < 2) return;
  const h = Math.max(14, w * 9);
  const ang = Math.atan2(b.y - a.y, b.x - a.x);
  ctx.save();
  ctx.translate(a.x, a.y);
  ctx.rotate(ang);
  const revealed = Boolean(stroke && stroke.revealed);
  ctx.globalAlpha = revealed ? 0.18 : 0.92;
  const r = Math.min(6, h / 3);
  ctx.beginPath();
  ctx.roundRect(0, -h / 2, len, h, r);
  ctx.clip();
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, -h / 2, len, h);
  ctx.fillStyle = '#bcd9f7';
  const stripe = Math.max(8, h * 0.55);
  for (let x = -h; x < len + h; x += stripe * 2) {
    ctx.beginPath();
    ctx.moveTo(x, h / 2);
    ctx.lineTo(x + h, -h / 2);
    ctx.lineTo(x + h + stripe, -h / 2);
    ctx.lineTo(x + stripe, h / 2);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
  if (revealed) {
    ctx.save();
    ctx.translate(a.x, a.y);
    ctx.rotate(ang);
    ctx.globalAlpha = 0.75;
    ctx.strokeStyle = '#5b8cc0';
    ctx.setLineDash([5, 4]);
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.roundRect(0, -h / 2, len, h, Math.min(6, h / 3));
    ctx.stroke();
    ctx.restore();
  }
}

function drawShape(ctx, pts, w, color, shape) {
  if (pts.length < 2) return;
  const a = pts[0];
  const b = pts[pts.length - 1];
  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = w;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  if (shape === 'rect') {
    ctx.rect(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.abs(b.x - a.x), Math.abs(b.y - a.y));
    ctx.stroke();
  } else if (shape === 'ellipse') {
    ctx.ellipse((a.x + b.x) / 2, (a.y + b.y) / 2,
      Math.max(1, Math.abs(b.x - a.x) / 2), Math.max(1, Math.abs(b.y - a.y) / 2), 0, 0, Math.PI * 2);
    ctx.stroke();
  } else {
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
    if (shape === 'arrow') {
      const ang = Math.atan2(b.y - a.y, b.x - a.x);
      const head = Math.max(10, w * 5);
      ctx.beginPath();
      ctx.moveTo(b.x, b.y);
      ctx.lineTo(b.x - head * Math.cos(ang - 0.42), b.y - head * Math.sin(ang - 0.42));
      ctx.lineTo(b.x - head * Math.cos(ang + 0.42), b.y - head * Math.sin(ang + 0.42));
      ctx.closePath();
      ctx.fill();
    }
  }
  ctx.restore();
}

export function drawRichStroke(ctx, stroke, { inkCss = '#111827', isDarkBg = false, scale = 3 } = {}) {
  if (!ctx || !stroke) return;
  const pts = strokePoints(stroke);
  if (!pts.length) return;
  let color = strokeColor(stroke, inkCss);
  // Preto sobre fundo escuro vira tinta legível; sobre papel continua preto.
  if (isDarkBg && String(color).toLowerCase() === '#111827') color = inkCss;
  const w = widthPx(stroke, scale);
  const tool = stroke.tool || 'pen';

  if (tool === 'tape') { drawTape(ctx, pts, w, stroke); return; }
  if (tool === 'pencil') { drawPencil(ctx, pts, w, color); return; }
  if (tool === 'precision' && stroke.shape) { drawShape(ctx, pts, w, color, stroke.shape); return; }

  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineJoin = 'round';
  if (tool === 'highlighter') {
    ctx.globalAlpha = 0.34;
    ctx.lineCap = 'butt';
    ctx.lineWidth = w * 12;
    tracePath(ctx, pts);
    ctx.stroke();
  } else if (tool === 'pen') {
    // Pressão modula a espessura trecho a trecho (0,65× a 1,35×).
    ctx.lineCap = 'round';
    if (pts.length === 1) {
      ctx.lineWidth = w;
      tracePath(ctx, pts);
      ctx.stroke();
    } else {
      for (let i = 1; i < pts.length; i += 1) {
        const pr = pts[i].pressure > 0 ? pts[i].pressure : 0.5;
        ctx.lineWidth = w * (0.65 + Math.min(1, pr) * 0.7);
        ctx.beginPath();
        ctx.moveTo(pts[i - 1].x, pts[i - 1].y);
        ctx.lineTo(pts[i].x, pts[i].y);
        ctx.stroke();
      }
    }
  } else {
    ctx.lineCap = 'round';
    ctx.lineWidth = w;
    tracePath(ctx, pts);
    ctx.stroke();
  }
  ctx.restore();
}

/** Forma automática ao segurar a ponta parada no fim do traço técnico. */
export function detectAutoShape(points, precisionMode = 'shape') {
  const pts = (points || []).map((p) => Array.isArray(p)
    ? { x: Number(p[0]) || 0, y: Number(p[1]) || 0 }
    : { x: Number(p.x) || 0, y: Number(p.y) || 0 });
  if (pts.length < 3) return null;
  const a = pts[0];
  const b = pts[pts.length - 1];
  const diag = Math.hypot(b.x - a.x, b.y - a.y);
  let pathLen = 0;
  let minX = Infinity; let minY = Infinity; let maxX = -Infinity; let maxY = -Infinity;
  pts.forEach((p, i) => {
    if (i) pathLen += Math.hypot(p.x - pts[i - 1].x, p.y - pts[i - 1].y);
    minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x);
    minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y);
  });
  const bw = maxX - minX;
  const bh = maxY - minY;
  const closed = diag < Math.max(24, pathLen * 0.18) && bw > 24 && bh > 24;
  if (closed) {
    // Cantos: mudanças bruscas de direção indicam retângulo; sem cantos, elipse.
    let corners = 0;
    for (let i = 2; i < pts.length - 2; i += 1) {
      const v1x = pts[i].x - pts[i - 2].x; const v1y = pts[i].y - pts[i - 2].y;
      const v2x = pts[i + 2].x - pts[i].x; const v2y = pts[i + 2].y - pts[i].y;
      const m1 = Math.hypot(v1x, v1y); const m2 = Math.hypot(v2x, v2y);
      if (m1 < 4 || m2 < 4) continue;
      const cos = (v1x * v2x + v1y * v2y) / (m1 * m2);
      if (cos < 0.35) corners += 1;
    }
    return corners >= 3 ? 'rect' : 'ellipse';
  }
  // Quase reto: desvio máximo pequeno em relação à corda.
  if (diag > 24) {
    let maxDev = 0;
    pts.forEach((p) => {
      const dev = Math.abs((b.y - a.y) * p.x - (b.x - a.x) * p.y + b.x * a.y - b.y * a.x) / diag;
      maxDev = Math.max(maxDev, dev);
    });
    if (maxDev < Math.max(6, diag * 0.06)) {
      return precisionMode === 'arrow' ? 'arrow' : 'line';
    }
  }
  return null;
}

/** Rastro do ponteiro laser: efêmero, some em 1,8s, rAF só com rastro vivo. */
export function createLaserOverlay(canvasEl) {
  if (!canvasEl) return { addPoint() {}, clear() {}, destroy() {} };
  const ctx = canvasEl.getContext('2d');
  let trail = [];
  let raf = 0;
  let destroyed = false;

  function frame(now) {
    raf = 0;
    if (destroyed) return;
    trail = trail.filter((p) => now - p.t < 1800);
    ctx.clearRect(0, 0, canvasEl.width, canvasEl.height);
    if (trail.length) {
      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.shadowColor = 'rgba(255,40,40,0.9)';
      ctx.shadowBlur = 12;
      for (let i = 1; i < trail.length; i += 1) {
        const age = (now - trail[i].t) / 1800;
        ctx.globalAlpha = Math.max(0, 1 - age);
        ctx.strokeStyle = '#ff2222';
        ctx.lineWidth = 3.5 * (1 - age * 0.6);
        ctx.beginPath();
        ctx.moveTo(trail[i - 1].x, trail[i - 1].y);
        ctx.lineTo(trail[i].x, trail[i].y);
        ctx.stroke();
      }
      const head = trail[trail.length - 1];
      ctx.globalAlpha = 1;
      ctx.fillStyle = '#ff3333';
      ctx.beginPath();
      ctx.arc(head.x, head.y, 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      raf = requestAnimationFrame(frame);
    }
  }

  return {
    addPoint(x, y) {
      if (destroyed) return;
      trail.push({ x, y, t: performance.now() });
      if (trail.length > 240) trail = trail.slice(-240);
      if (!raf) raf = requestAnimationFrame(frame);
    },
    clear() {
      trail = [];
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
      ctx.clearRect(0, 0, canvasEl.width, canvasEl.height);
    },
    destroy() {
      destroyed = true;
      this.clear();
    }
  };
}

export function pointInPolygon(pt, polygon) {
  const poly = (polygon || []).map((p) => Array.isArray(p)
    ? { x: Number(p[0]) || 0, y: Number(p[1]) || 0 }
    : { x: Number(p.x) || 0, y: Number(p.y) || 0 });
  if (poly.length < 3) return false;
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i, i += 1) {
    const xi = poly[i].x; const yi = poly[i].y;
    const xj = poly[j].x; const yj = poly[j].y;
    if (((yi > pt.y) !== (yj > pt.y))
      && (pt.x < ((xj - xi) * (pt.y - yi)) / (yj - yi) + xi)) inside = !inside;
  }
  return inside;
}

/** Itens cujo centro (getBounds -> {x,y,w,h}) cai dentro do laço. */
export function selectItemsInLasso(lassoPoints, items, getBounds) {
  return (items || []).filter((item) => {
    const b = getBounds(item);
    if (!b) return false;
    return pointInPolygon({ x: b.x + (b.w || 0) / 2, y: b.y + (b.h || 0) / 2 }, lassoPoints);
  });
}

export function strokeBounds(stroke) {
  const pts = strokePoints(stroke);
  if (!pts.length) return null;
  let minX = Infinity; let minY = Infinity; let maxX = -Infinity; let maxY = -Infinity;
  pts.forEach((p) => {
    minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x);
    minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y);
  });
  return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
}

function distToSegment(p, a, b) {
  const dx = b.x - a.x; const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  if (!len2) return Math.hypot(p.x - a.x, p.y - a.y);
  let t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

export function strokeHitTest(stroke, pt, radius = 12) {
  const pts = strokePoints(stroke);
  if (!pts.length) return false;
  if (pts.length === 1) return Math.hypot(pt.x - pts[0].x, pt.y - pts[0].y) <= radius;
  for (let i = 1; i < pts.length; i += 1) {
    if (distToSegment(pt, pts[i - 1], pts[i]) <= radius) return true;
  }
  return false;
}

/**
 * Borracha por área: remove os pontos dentro do raio e devolve a lista nova,
 * com traços partidos em segmentos que sobraram (ids novos nos pedaços).
 */
export function eraseStrokeByArea(strokes, pt, radius = 16) {
  const out = [];
  (strokes || []).forEach((stroke) => {
    const pts = strokePoints(stroke);
    if (!pts.some((p) => Math.hypot(p.x - pt.x, p.y - pt.y) <= radius)) {
      out.push(stroke);
      return;
    }
    let seg = [];
    let part = 0;
    const flush = () => {
      if (seg.length >= 2) {
        out.push({
          ...stroke,
          id: part ? `${stroke.id || 'st'}_p${part}` : stroke.id,
          points: seg
        });
        part += 1;
      }
      seg = [];
    };
    pts.forEach((p) => {
      if (Math.hypot(p.x - pt.x, p.y - pt.y) <= radius) flush();
      else seg.push(p);
    });
    flush();
  });
  return out;
}

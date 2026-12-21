/**
 * Motor compartilhado de traços das 8 ferramentas do estojo Notein
 * (Marcações, Mural Visual e Lousa Caneta). Puro: desenha esferográfica,
 * caneta-tinteiro, lápis grafite e arco-íris, marca-texto chanfrado/redondo,
 * fita de estudo reta/curva revelável, 14 formas geométricas, laço, borracha
 * e ponteiro laser sem depender de DOM externo ou banco.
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
  const mm = Number(stroke && (stroke.widthMm ?? stroke.size ?? stroke.width)) || 0.6;
  return Math.max(0.7, mm * (Number(scale) || 3.4));
}

function resolveShapeId(shapeField) {
  if (!shapeField) return '';
  if (typeof shapeField === 'string') return shapeField;
  if (typeof shapeField === 'object' && typeof shapeField.shape === 'string') return shapeField.shape;
  return '';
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

// Semente determinística derivada das coordenadas (sem tremer ao redesenhar).
function seeded(n) {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}

function drawPencil(ctx, pts, w, color, subtype = 'graphite', opacity = 0.92) {
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  if (subtype === 'rainbow' && pts.length > 1) {
    let acc = 0;
    for (let i = 1; i < pts.length; i += 1) {
      const seg = Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
      acc += seg;
      const hue = Math.round((acc * 1.4) % 360);
      const col = `hsl(${hue}, 86%, 50%)`;
      for (let pass = 0; pass < 2; pass += 1) {
        ctx.globalAlpha = (pass === 0 ? 0.72 : 0.32) * opacity;
        ctx.strokeStyle = col;
        ctx.lineWidth = Math.max(0.6, w * (pass === 0 ? 1.05 : 0.7));
        const j = pass === 0 ? 0 : (seeded(pts[i].x + pts[i].y) - 0.5) * w * 0.65;
        ctx.beginPath();
        ctx.moveTo(pts[i - 1].x + j, pts[i - 1].y - j);
        ctx.lineTo(pts[i].x + j, pts[i].y - j);
        ctx.stroke();
      }
    }
    ctx.restore();
    return;
  }

  ctx.strokeStyle = color;
  for (let pass = 0; pass < 3; pass += 1) {
    ctx.globalAlpha = (pass === 0 ? 0.58 : 0.24) * opacity;
    ctx.lineWidth = Math.max(0.55, w * (pass === 0 ? 0.92 : 0.62));
    ctx.beginPath();
    pts.forEach((p, i) => {
      const jx = (seeded(p.x + pass * 17) - 0.5) * w * 0.72;
      const jy = (seeded(p.y + pass * 29) - 0.5) * w * 0.72;
      if (i === 0) ctx.moveTo(p.x + jx, p.y + jy);
      else ctx.lineTo(p.x + jx, p.y + jy);
    });
    ctx.stroke();
  }
  ctx.restore();
}

function drawTape(ctx, pts, w, stroke) {
  if (pts.length < 2) return;
  const h = Math.max(16, w * 7.5);
  const revealed = Boolean(stroke && stroke.revealed);
  const tapeStyle = (stroke && stroke.tapeStyle) || 'striped-blue';
  const tapeMode = (stroke && stroke.tapeMode) || 'straight';
  const customCol = (stroke && (stroke.hex || stroke.color)) || '#93c5fd';

  if (tapeMode === 'free' && pts.length > 2) {
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.globalAlpha = revealed ? 0.18 : 0.95;
    ctx.strokeStyle = tapeStyle === 'solid'
      ? customCol
      : tapeStyle === 'striped-dark' ? '#64748b' : '#bfd7f6';
    ctx.lineWidth = h;
    tracePath(ctx, pts);
    ctx.stroke();
    if (tapeStyle !== 'solid') {
      ctx.strokeStyle = '#f8fafc';
      ctx.lineWidth = Math.max(3, h * 0.62);
      ctx.setLineDash([Math.max(6, h * 0.45), Math.max(6, h * 0.45)]);
      tracePath(ctx, pts);
      ctx.stroke();
    }
    if (revealed) {
      ctx.setLineDash([5, 4]);
      ctx.globalAlpha = 0.72;
      ctx.strokeStyle = '#4776b0';
      ctx.lineWidth = 1.4;
      tracePath(ctx, pts);
      ctx.stroke();
    }
    ctx.restore();
    return;
  }

  const a = pts[0];
  const b = pts[pts.length - 1];
  const len = Math.hypot(b.x - a.x, b.y - a.y);
  if (len < 2) return;
  const ang = Math.atan2(b.y - a.y, b.x - a.x);
  const r = Math.min(7, h / 2.6);

  ctx.save();
  ctx.translate(a.x, a.y);
  ctx.rotate(ang);
  ctx.globalAlpha = revealed ? 0.17 : 0.96;
  ctx.beginPath();
  if (typeof ctx.roundRect === 'function') ctx.roundRect(0, -h / 2, len, h, r);
  else ctx.rect(0, -h / 2, len, h);
  ctx.clip();

  if (tapeStyle === 'solid') {
    ctx.fillStyle = customCol;
    ctx.fillRect(0, -h / 2, len, h);
  } else {
    ctx.fillStyle = '#f6f8fc';
    ctx.fillRect(0, -h / 2, len, h);
    ctx.fillStyle = tapeStyle === 'striped-dark' ? '#7b8798' : '#bdd5f4';
    const stripe = Math.max(7, h * 0.48);
    for (let x = -h; x < len + h; x += stripe * 2) {
      ctx.beginPath();
      ctx.moveTo(x, h / 2);
      ctx.lineTo(x + h, -h / 2);
      ctx.lineTo(x + h + stripe, -h / 2);
      ctx.lineTo(x + stripe, h / 2);
      ctx.closePath();
      ctx.fill();
    }
  }
  ctx.restore();

  if (revealed) {
    ctx.save();
    ctx.translate(a.x, a.y);
    ctx.rotate(ang);
    ctx.globalAlpha = 0.78;
    ctx.strokeStyle = '#5383ba';
    ctx.setLineDash([5, 4]);
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    if (typeof ctx.roundRect === 'function') ctx.roundRect(0, -h / 2, len, h, r);
    else ctx.rect(0, -h / 2, len, h);
    ctx.stroke();
    ctx.restore();
  }
}

function drawArrowHead(ctx, tipX, tipY, angle, headLen) {
  ctx.beginPath();
  ctx.moveTo(tipX, tipY);
  ctx.lineTo(tipX - headLen * Math.cos(angle - 0.44), tipY - headLen * Math.sin(angle - 0.44));
  ctx.lineTo(tipX - headLen * Math.cos(angle + 0.44), tipY - headLen * Math.sin(angle + 0.44));
  ctx.closePath();
  ctx.fill();
}

function maybeFillClosedShape(ctx, shapeFill, opacity = 1) {
  if (!shapeFill) return;
  const prevAlpha = ctx.globalAlpha;
  ctx.globalAlpha = prevAlpha * 0.18 * opacity;
  ctx.fill();
  ctx.globalAlpha = prevAlpha;
}

function drawShape(ctx, pts, w, color, shape, { shapeFill = false, opacity = 1 } = {}) {
  if (pts.length < 2) return;
  const a = pts[0];
  const b = pts[pts.length - 1];
  const minX = Math.min(a.x, b.x);
  const minY = Math.min(a.y, b.y);
  const bw = Math.max(2, Math.abs(b.x - a.x));
  const bh = Math.max(2, Math.abs(b.y - a.y));
  const cx = minX + bw / 2;
  const cy = minY + bh / 2;

  ctx.save();
  ctx.globalAlpha = opacity;
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = w;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  if (shape === 'rect') {
    ctx.beginPath();
    ctx.rect(minX, minY, bw, bh);
    maybeFillClosedShape(ctx, shapeFill, opacity);
    ctx.stroke();
  } else if (shape === 'ellipse') {
    ctx.beginPath();
    ctx.ellipse(cx, cy, Math.max(1, bw / 2), Math.max(1, bh / 2), 0, 0, Math.PI * 2);
    maybeFillClosedShape(ctx, shapeFill, opacity);
    ctx.stroke();
  } else if (shape === 'triangle') {
    ctx.beginPath();
    ctx.moveTo(cx, minY);
    ctx.lineTo(minX + bw, minY + bh);
    ctx.lineTo(minX, minY + bh);
    ctx.closePath();
    maybeFillClosedShape(ctx, shapeFill, opacity);
    ctx.stroke();
  } else if (shape === 'diamond') {
    ctx.beginPath();
    ctx.moveTo(cx, minY);
    ctx.lineTo(minX + bw, cy);
    ctx.lineTo(cx, minY + bh);
    ctx.lineTo(minX, cy);
    ctx.closePath();
    maybeFillClosedShape(ctx, shapeFill, opacity);
    ctx.stroke();
  } else if (shape === 'pentagon') {
    ctx.beginPath();
    for (let k = 0; k < 5; k += 1) {
      const ang = -Math.PI / 2 + (k * 2 * Math.PI) / 5;
      const px = cx + (bw / 2) * Math.cos(ang);
      const py = cy + (bh / 2) * Math.sin(ang);
      if (k === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    maybeFillClosedShape(ctx, shapeFill, opacity);
    ctx.stroke();
  } else if (shape === 'star') {
    ctx.beginPath();
    for (let k = 0; k < 10; k += 1) {
      const rFactor = k % 2 === 0 ? 1 : 0.42;
      const ang = -Math.PI / 2 + (k * Math.PI) / 5;
      const px = cx + (bw / 2) * rFactor * Math.cos(ang);
      const py = cy + (bh / 2) * rFactor * Math.sin(ang);
      if (k === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    maybeFillClosedShape(ctx, shapeFill, opacity);
    ctx.stroke();
  } else if (shape === 'speech-bubble') {
    const r = Math.min(10, bw * 0.16, bh * 0.18);
    const bodyH = Math.max(8, bh * 0.78);
    ctx.beginPath();
    ctx.moveTo(minX + r, minY);
    ctx.lineTo(minX + bw - r, minY);
    ctx.quadraticCurveTo(minX + bw, minY, minX + bw, minY + r);
    ctx.lineTo(minX + bw, minY + bodyH - r);
    ctx.quadraticCurveTo(minX + bw, minY + bodyH, minX + bw - r, minY + bodyH);
    ctx.lineTo(minX + bw * 0.42, minY + bodyH);
    ctx.lineTo(minX + bw * 0.24, minY + bh);
    ctx.lineTo(minX + bw * 0.26, minY + bodyH);
    ctx.lineTo(minX + r, minY + bodyH);
    ctx.quadraticCurveTo(minX, minY + bodyH, minX, minY + bodyH - r);
    ctx.lineTo(minX, minY + r);
    ctx.quadraticCurveTo(minX, minY, minX + r, minY);
    ctx.closePath();
    maybeFillClosedShape(ctx, shapeFill, opacity);
    ctx.stroke();
  } else if (shape === 'bracket') {
    const dir = b.x >= a.x ? 1 : -1;
    const arm = Math.max(8, Math.min(24, bw * 0.35)) * dir;
    const xBase = a.x;
    const midY = (a.y + b.y) / 2;
    ctx.beginPath();
    ctx.moveTo(xBase + arm, a.y);
    ctx.quadraticCurveTo(xBase, a.y, xBase, a.y + (midY - a.y) * 0.45);
    ctx.lineTo(xBase, midY - (midY - a.y) * 0.15);
    ctx.quadraticCurveTo(xBase, midY, xBase - arm * 0.45, midY);
    ctx.quadraticCurveTo(xBase, midY, xBase, midY + (b.y - midY) * 0.15);
    ctx.lineTo(xBase, b.y - (b.y - midY) * 0.45);
    ctx.quadraticCurveTo(xBase, b.y, xBase + arm, b.y);
    ctx.stroke();
  } else if (shape === 'arc') {
    const mx = (a.x + b.x) / 2;
    const my = (a.y + b.y) / 2;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.max(1, Math.hypot(dx, dy));
    const bulge = Math.min(80, len * 0.32);
    const ctrlX = mx + (-dy / len) * bulge;
    const ctrlY = my + (dx / len) * bulge;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.quadraticCurveTo(ctrlX, ctrlY, b.x, b.y);
    ctx.stroke();
  } else if (shape === 'dashed-line') {
    ctx.setLineDash([Math.max(6, w * 3.2), Math.max(5, w * 2.4)]);
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
  } else if (shape === 'wavy-line') {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.max(1, Math.hypot(dx, dy));
    const ang = Math.atan2(dy, dx);
    const wave = Math.max(7, w * 3.5);
    const amp = Math.max(2.5, w * 1.45);
    ctx.translate(a.x, a.y);
    ctx.rotate(ang);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    for (let x = 0; x < len; x += wave) {
      const xMid = Math.min(len, x + wave / 2);
      const xEnd = Math.min(len, x + wave);
      const sign = Math.round(x / wave) % 2 === 0 ? -1 : 1;
      ctx.quadraticCurveTo((x + xMid) / 2, sign * amp, xMid, 0);
      if (xEnd > xMid) {
        ctx.quadraticCurveTo((xMid + xEnd) / 2, -sign * amp, xEnd, 0);
      }
    }
    ctx.stroke();
  } else {
    // line, arrow, double-arrow
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
    const ang = Math.atan2(b.y - a.y, b.x - a.x);
    const head = Math.max(10, w * 4.8);
    if (shape === 'arrow' || shape === 'double-arrow') {
      drawArrowHead(ctx, b.x, b.y, ang, head);
    }
    if (shape === 'double-arrow') {
      drawArrowHead(ctx, a.x, a.y, ang + Math.PI, head);
    }
  }
  ctx.restore();
}

export function drawRichStroke(ctx, stroke, { inkCss = '#111827', isDarkBg = false, scale = 3.4 } = {}) {
  if (!ctx || !stroke) return;
  const pts = strokePoints(stroke);
  if (!pts.length) return;
  let color = strokeColor(stroke, inkCss);
  if (isDarkBg && ['#111827', '#08090b', '#0b0c0e'].includes(String(color).toLowerCase())) {
    color = inkCss;
  }
  const w = widthPx(stroke, scale);
  const tool = stroke.tool || 'pen';
  const opacity = Number.isFinite(Number(stroke.opacity)) ? Math.max(0.1, Math.min(1, Number(stroke.opacity))) : 1;
  const shapeId = resolveShapeId(stroke.shape);

  if (tool === 'tape') {
    drawTape(ctx, pts, w, stroke);
    return;
  }
  if ((tool === 'precision' && shapeId && shapeId !== 'auto') || (shapeId && shapeId !== 'auto')) {
    drawShape(ctx, pts, w, color, shapeId, { shapeFill: Boolean(stroke.shapeFill), opacity });
    return;
  }
  if (tool === 'pencil') {
    drawPencil(ctx, pts, w, color, stroke.subtype || 'graphite', opacity);
    return;
  }

  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineJoin = 'round';

  if (tool === 'highlighter') {
    ctx.globalAlpha = Number.isFinite(Number(stroke.opacity)) ? Number(stroke.opacity) : 0.35;
    ctx.lineCap = stroke.subtype === 'round' ? 'round' : 'butt';
    ctx.lineWidth = Math.max(10, w * 7.2);
    tracePath(ctx, pts);
    ctx.stroke();
  } else if (tool === 'pen') {
    ctx.globalAlpha = opacity;
    ctx.lineCap = 'round';
    if (pts.length === 1) {
      ctx.lineWidth = w;
      tracePath(ctx, pts);
      ctx.stroke();
    } else if (stroke.subtype === 'fountain') {
      // Caneta-tinteiro: variação caligráfica por velocidade/direção + pressão
      for (let i = 1; i < pts.length; i += 1) {
        const dx = pts[i].x - pts[i - 1].x;
        const dy = pts[i].y - pts[i - 1].y;
        const dist = Math.hypot(dx, dy);
        const speedFactor = Math.max(0.45, Math.min(1.35, 1.28 - dist * 0.032));
        const nibAngleFactor = 0.72 + 0.52 * Math.abs(Math.sin(Math.atan2(dy, dx) - 0.65));
        const pr = pts[i].pressure > 0 ? pts[i].pressure : 0.55;
        ctx.lineWidth = Math.max(0.6, w * speedFactor * nibAngleFactor * (0.7 + Math.min(1, pr) * 0.6));
        ctx.beginPath();
        ctx.moveTo(pts[i - 1].x, pts[i - 1].y);
        ctx.lineTo(pts[i].x, pts[i].y);
        ctx.stroke();
      }
    } else {
      // Esferográfica suave com resposta à pressão
      for (let i = 1; i < pts.length; i += 1) {
        const pr = pts[i].pressure > 0 ? pts[i].pressure : 0.5;
        ctx.lineWidth = w * (0.68 + Math.min(1, pr) * 0.64);
        ctx.beginPath();
        ctx.moveTo(pts[i - 1].x, pts[i - 1].y);
        ctx.lineTo(pts[i].x, pts[i].y);
        ctx.stroke();
      }
    }
  } else {
    ctx.globalAlpha = opacity;
    ctx.lineCap = 'round';
    ctx.lineWidth = w;
    tracePath(ctx, pts);
    ctx.stroke();
  }
  ctx.restore();
}

function makeShapeResult(shapeName, cleanPoints) {
  return {
    shape: shapeName,
    points: cleanPoints,
    toString() { return shapeName; },
    valueOf() { return shapeName; }
  };
}

/**
 * Forma automática ao segurar a ponta parada no fim do traço.
 * Compatível com chamadores que leem string (`shape`) ou `{ shape, points }`.
 */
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
  const closed = diag < Math.max(26, pathLen * 0.20) && bw > 22 && bh > 22;
  if (closed) {
    let corners = 0;
    let lastCornerIdx = -4;
    for (let i = 2; i < pts.length - 2; i += 1) {
      if (i - lastCornerIdx < 3) continue;
      const v1x = pts[i].x - pts[i - 2].x; const v1y = pts[i].y - pts[i - 2].y;
      const v2x = pts[i + 2].x - pts[i].x; const v2y = pts[i + 2].y - pts[i].y;
      const m1 = Math.hypot(v1x, v1y); const m2 = Math.hypot(v2x, v2y);
      if (m1 < 4 || m2 < 4) continue;
      const cos = (v1x * v2x + v1y * v2y) / (m1 * m2);
      if (cos < 0.38) {
        corners += 1;
        lastCornerIdx = i;
      }
    }
    const boxPts = [{ x: minX, y: minY }, { x: maxX, y: maxY }];
    if (corners === 2 || corners === 3) return makeShapeResult('triangle', boxPts);
    if (corners >= 4) return makeShapeResult('rect', boxPts);
    return makeShapeResult('ellipse', boxPts);
  }
  if (diag > 22) {
    let maxDev = 0;
    pts.forEach((p) => {
      const dev = Math.abs((b.y - a.y) * p.x - (b.x - a.x) * p.y + b.x * a.y - b.y * a.x) / diag;
      maxDev = Math.max(maxDev, dev);
    });
    if (maxDev < Math.max(7, diag * 0.075)) {
      const kind = precisionMode === 'arrow' ? 'arrow' : 'line';
      return makeShapeResult(kind, [{ x: a.x, y: a.y }, { x: b.x, y: b.y }]);
    }
  }
  return null;
}

/**
 * Ponteiro laser estilo Notein: modo rastro ('trail') ou ponto ('dot'),
 * duração configurável (1800ms, 3200ms ou 0 = manter até o próximo traço).
 */
export function createLaserOverlay(canvasEl, initialOptions = {}) {
  if (!canvasEl) {
    return { addPoint() {}, startStroke() {}, setOptions() {}, clear() {}, destroy() {} };
  }
  const ctx = canvasEl.getContext('2d');
  let opts = {
    mode: initialOptions.mode === 'dot' ? 'dot' : 'trail',
    durationMs: Number.isFinite(Number(initialOptions.durationMs)) ? Number(initialOptions.durationMs) : 1800,
    color: initialOptions.color || '#ff2626'
  };
  let strokes = [];
  let activeStroke = null;
  let dotPoint = null;
  let raf = 0;
  let destroyed = false;

  function renderFrame(now) {
    raf = 0;
    if (destroyed) return;
    ctx.clearRect(0, 0, canvasEl.width, canvasEl.height);
    const col = opts.color || '#ff2626';

    if (opts.mode === 'dot') {
      const life = opts.durationMs > 0 ? Math.min(opts.durationMs, 900) : 900;
      if (dotPoint && (now - dotPoint.t < life)) {
        const alpha = Math.max(0, 1 - (now - dotPoint.t) / life);
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.shadowColor = col;
        ctx.shadowBlur = 16;
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.arc(dotPoint.x, dotPoint.y, 7.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(dotPoint.x, dotPoint.y, 3, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
        raf = requestAnimationFrame(renderFrame);
      } else {
        dotPoint = null;
      }
      return;
    }

    const dur = opts.durationMs;
    if (dur > 0) {
      strokes = strokes
        .map((st) => st.filter((p) => now - p.t < dur))
        .filter((st) => st.length > 0);
    }

    if (strokes.length) {
      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.shadowColor = col;
      ctx.shadowBlur = 13;

      let needsNextRaf = false;
      strokes.forEach((trail) => {
        for (let i = 1; i < trail.length; i += 1) {
          const age = dur > 0 ? (now - trail[i].t) / dur : 0;
          if (dur > 0) needsNextRaf = true;
          ctx.globalAlpha = Math.max(0, 1 - age * 0.92);
          ctx.strokeStyle = col;
          ctx.lineWidth = 4.2 * (1 - age * 0.45);
          ctx.beginPath();
          ctx.moveTo(trail[i - 1].x, trail[i - 1].y);
          ctx.lineTo(trail[i].x, trail[i].y);
          ctx.stroke();

          ctx.globalAlpha = Math.max(0, (1 - age) * 0.7);
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = 1.4;
          ctx.beginPath();
          ctx.moveTo(trail[i - 1].x, trail[i - 1].y);
          ctx.lineTo(trail[i].x, trail[i].y);
          ctx.stroke();
        }
        const head = trail[trail.length - 1];
        const headAge = dur > 0 ? (now - head.t) / dur : 0;
        if (headAge < 0.35) {
          ctx.globalAlpha = Math.max(0, 1 - headAge * 2.5);
          ctx.fillStyle = '#ffffff';
          ctx.beginPath();
          ctx.arc(head.x, head.y, 3.6, 0, Math.PI * 2);
          ctx.fill();
        }
      });
      ctx.restore();
      if (needsNextRaf) raf = requestAnimationFrame(renderFrame);
    }
  }

  return {
    setOptions(next = {}) {
      opts = {
        ...opts,
        ...(next.mode ? { mode: next.mode === 'dot' ? 'dot' : 'trail' } : {}),
        ...(next.durationMs !== undefined ? { durationMs: Number(next.durationMs) || 0 } : {}),
        ...(next.color ? { color: next.color } : {})
      };
    },
    startStroke() {
      if (destroyed) return;
      if (opts.durationMs === 0) {
        // Modo Notein "Manter": limpa o anterior quando começa um novo traço
        strokes = [];
      }
      activeStroke = [];
      strokes.push(activeStroke);
    },
    addPoint(x, y) {
      if (destroyed) return;
      const now = performance.now();
      if (opts.mode === 'dot') {
        dotPoint = { x, y, t: now };
      } else {
        if (!activeStroke || !strokes.includes(activeStroke)) {
          activeStroke = [];
          strokes.push(activeStroke);
        }
        activeStroke.push({ x, y, t: now });
        if (activeStroke.length > 360) activeStroke.splice(0, activeStroke.length - 360);
      }
      if (!raf) raf = requestAnimationFrame(renderFrame);
    },
    endStroke() {
      activeStroke = null;
    },
    clear() {
      strokes = [];
      activeStroke = null;
      dotPoint = null;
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

/** Itens cujo centro (getBounds -> {x,y,w,h}) cai dentro do laço. */
export function selectItemsInLasso(lassoPoints, items, getBounds) {
  const boundsFn = typeof getBounds === 'function' ? getBounds : (item) => strokeBounds(item);
  return (items || []).filter((item) => {
    const b = boundsFn(item);
    if (!b) return false;
    return pointInPolygon({ x: b.x + (b.w || 0) / 2, y: b.y + (b.h || 0) / 2 }, lassoPoints);
  });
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

  const shapeId = resolveShapeId(stroke && stroke.shape);
  if (shapeId && ['rect', 'ellipse', 'triangle', 'diamond', 'pentagon', 'star', 'speech-bubble'].includes(shapeId)) {
    const a = pts[0];
    const b = pts[pts.length - 1];
    const left = Math.min(a.x, b.x) - radius;
    const right = Math.max(a.x, b.x) + radius;
    const top = Math.min(a.y, b.y) - radius;
    const bottom = Math.max(a.y, b.y) + radius;
    return pt.x >= left && pt.x <= right && pt.y >= top && pt.y <= bottom;
  }

  for (let i = 1; i < pts.length; i += 1) {
    if (distToSegment(pt, pts[i - 1], pts[i]) <= radius) return true;
  }
  return false;
}

/**
 * Borracha por área: remove pontos dentro do raio e parte os segmentos restantes.
 */
export function eraseStrokeByArea(strokes, pt, radius = 16) {
  const out = [];
  (strokes || []).forEach((stroke) => {
    const pts = strokePoints(stroke);
    if (!pts.some((p) => Math.hypot(p.x - pt.x, p.y - pt.y) <= radius)) {
      out.push(stroke);
      return;
    }
    if (resolveShapeId(stroke && stroke.shape) || stroke.tool === 'tape') {
      // Formas geométricas fechadas ou fitas retas são removidas ao serem atingidas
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

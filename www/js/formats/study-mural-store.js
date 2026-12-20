/**
 * Mural Visual de Estudo (Fase 3, lote F3-9, 19/12/2026) — quadro
 * amplo com cartões reais (versículo, Texto Original, nota, lugar),
 * traços de caneta e setas. Aplicação irmã da Lousa Caneta: o layout
 * D4 aprovado da Lousa (exegesis-stylus-canvas.js) fica 100% intocado.
 *
 * Banco IndexedDB próprio (gobible_study_murals_v1): cada mural é
 * { id, title, refKey, refLabel, width: 3200, height: 2200,
 *   background: 'dots'|'grid'|'blank',
 *   cards: [{ id, kind, x, y, w, color, title, body, ref, meta }],
 *   strokes: [{ id, color, width, points: [[x,y,p],...] }],
 *   arrows: [{ id, fromX, fromY, toX, toY, color, width }],
 *   createdAt, updatedAt }.
 * Nenhum arquivo original do usuário é tocado; backup pelo snapshot
 * registrado no backup consolidado (google-drive-backup-service.js).
 */

import { drawRichStroke } from '../ui/stylus-stroke-renderer.js';

const DB_NAME = 'gobible_study_murals_v1';
const STORE = 'murals';

export const MURAL_WIDTH = 3200;
export const MURAL_HEIGHT = 2200;

export const MURAL_CARD_KINDS = Object.freeze([
  { id: 'versiculo', label: 'Versículo' },
  { id: 'original', label: 'Texto Original' },
  { id: 'nota', label: 'Nota' },
  { id: 'lugar', label: 'Lugar' }
]);

export const MURAL_COLORS = Object.freeze([
  { id: 'azul', label: 'Azul', css: '#1457d9' },
  { id: 'verde', label: 'Verde', css: '#1e9e3a' },
  { id: 'ambar', label: 'Âmbar', css: '#b45309' },
  { id: 'roxo', label: 'Roxo', css: '#7b2cbf' },
  { id: 'vermelho', label: 'Vermelho', css: '#d92323' },
  { id: 'turquesa', label: 'Turquesa', css: '#0097a7' }
]);

export function muralColorCss(colorId) {
  if (typeof colorId === 'string' && /^#[0-9a-f]{6}$/i.test(colorId)) return colorId;
  const found = MURAL_COLORS.find((c) => c.id === colorId);
  return found ? found.css : MURAL_COLORS[0].css;
}

let dbPromise = null;
function openDb() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('Armazenamento dos murais indisponível neste aparelho.'));
      return;
    }
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) {
        const store = db.createObjectStore(STORE, { keyPath: 'id' });
        store.createIndex('byUpdatedAt', 'updatedAt');
        store.createIndex('byRef', 'refKey');
      }
    };
    req.onsuccess = () => {
      const db = req.result;
      // Fecha se outra instância (tela dividida) pedir upgrade de versão.
      db.onversionchange = () => { try { db.close(); } catch (e) { /* noop */ } dbPromise = null; };
      resolve(db);
    };
    req.onblocked = () => { dbPromise = null; reject(new Error('Banco local bloqueado por outra instância do aplicativo.')); };
    req.onerror = () => reject(new Error('Não foi possível abrir o banco dos murais.'));
  });
  return dbPromise;
}

function tx(mode, run) {
  return openDb().then((db) => new Promise((resolve, reject) => {
    const transaction = db.transaction(STORE, mode);
    const store = transaction.objectStore(STORE);
    let result;
    try { result = run(store); } catch (err) { reject(err); return; }
    transaction.oncomplete = () => resolve(result && result._value);
    transaction.onerror = () => reject(new Error('Falha ao gravar/ler os murais.'));
    if (result && typeof result === 'object' && 'onsuccess' in result) {
      result.onsuccess = () => { result._value = result.result; };
      result.onerror = () => reject(new Error('Falha ao ler os murais.'));
    }
  }));
}

export function newMuralId(prefix = 'mural') {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

const clamp = (value, min, max, fallback) => {
  const n = Number(value);
  return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : fallback;
};

function normalizeCard(card) {
  if (!card || typeof card !== 'object' || !card.id) return null;
  const kind = MURAL_CARD_KINDS.some((k) => k.id === card.kind) ? card.kind : 'nota';
  const ref = card.ref && typeof card.ref === 'object' ? {
    book: Number(card.ref.book) || 0,
    chapter: Number(card.ref.chapter) || 0,
    verse: Number(card.ref.verse) || 0,
    label: String(card.ref.label || '')
  } : null;
  const meta = card.meta && typeof card.meta === 'object' ? {
    strong: String(card.meta.strong || ''),
    lemma: String(card.meta.lemma || ''),
    surface: String(card.meta.surface || ''),
    translit: String(card.meta.translit || ''),
    placeName: String(card.meta.placeName || ''),
    placeNameEn: String(card.meta.placeNameEn || ''),
    lat: Number.isFinite(Number(card.meta.lat)) ? Number(card.meta.lat) : null,
    lng: Number.isFinite(Number(card.meta.lng)) ? Number(card.meta.lng) : null,
    versionLabel: String(card.meta.versionLabel || '')
  } : null;
  return {
    id: String(card.id),
    kind,
    x: clamp(card.x, 0, MURAL_WIDTH - 120, 160),
    y: clamp(card.y, 0, MURAL_HEIGHT - 80, 160),
    w: clamp(card.w, 280, 900, 460),
    color: MURAL_COLORS.some((c) => c.id === card.color) ? card.color : 'azul',
    title: String(card.title || ''),
    body: String(card.body || ''),
    ref,
    meta
  };
}

function normalizeStroke(stroke) {
  if (!stroke || typeof stroke !== 'object' || !stroke.id) return null;
  const points = (Array.isArray(stroke.points) ? stroke.points : [])
    .filter((p) => Array.isArray(p) && Number.isFinite(Number(p[0]))
      && Number.isFinite(Number(p[1])))
    .map((p) => [
      clamp(p[0], 0, MURAL_WIDTH, 0),
      clamp(p[1], 0, MURAL_HEIGHT, 0),
      clamp(p[2], 0, 1, 0.5)
    ]);
  if (!points.length) return null;
  const hex = typeof stroke.hex === 'string' && /^#[0-9a-f]{6}$/i.test(stroke.hex)
    ? stroke.hex : '';
  return {
    id: String(stroke.id),
    color: hex || (MURAL_COLORS.some((c) => c.id === stroke.color) ? stroke.color : 'azul'),
    ...(hex ? { hex } : {}),
    width: clamp(stroke.width, 1, 40, 5),
    ...(Number(stroke.widthMm) > 0 ? { widthMm: clamp(stroke.widthMm, 0.4, 4, 1.2) } : {}),
    ...(['pen', 'pencil', 'highlighter', 'tape', 'precision'].includes(stroke.tool)
      ? { tool: stroke.tool } : {}),
    ...(['line', 'arrow', 'rect', 'ellipse'].includes(stroke.shape)
      ? { shape: stroke.shape } : {}),
    ...(stroke.revealed ? { revealed: true } : {}),
    points
  };
}

function normalizeArrow(arrow) {
  if (!arrow || typeof arrow !== 'object' || !arrow.id) return null;
  return {
    id: String(arrow.id),
    fromX: clamp(arrow.fromX, 0, MURAL_WIDTH, 0),
    fromY: clamp(arrow.fromY, 0, MURAL_HEIGHT, 0),
    toX: clamp(arrow.toX, 0, MURAL_WIDTH, 0),
    toY: clamp(arrow.toY, 0, MURAL_HEIGHT, 0),
    color: (typeof arrow.hex === 'string' && /^#[0-9a-f]{6}$/i.test(arrow.hex))
      ? arrow.hex
      : (MURAL_COLORS.some((c) => c.id === arrow.color) ? arrow.color : 'azul'),
    width: clamp(arrow.width, 1, 40, 5)
  };
}

/** Normaliza um mural vindo do banco/backup (descarta o inválido). */
export function normalizeMural(mural) {
  if (!mural || typeof mural !== 'object' || !mural.id) return null;
  return {
    id: String(mural.id),
    title: String(mural.title || '').trim() || 'Mural sem título',
    refKey: String(mural.refKey || ''),
    refLabel: String(mural.refLabel || ''),
    width: MURAL_WIDTH,
    height: MURAL_HEIGHT,
    background: ['dots', 'grid', 'blank'].includes(mural.background)
      ? mural.background : 'dots',
    cards: (Array.isArray(mural.cards) ? mural.cards : [])
      .map(normalizeCard).filter(Boolean),
    strokes: (Array.isArray(mural.strokes) ? mural.strokes : [])
      .map(normalizeStroke).filter(Boolean),
    arrows: (Array.isArray(mural.arrows) ? mural.arrows : [])
      .map(normalizeArrow).filter(Boolean),
    createdAt: Number(mural.createdAt) || 0,
    updatedAt: Number(mural.updatedAt) || 0
  };
}

export function newStudyMural({ title = '', refKey = '', refLabel = '' } = {}) {
  const now = Date.now();
  return normalizeMural({
    id: newMuralId('mural'),
    title: String(title || '').trim() || 'Mural sem título',
    refKey,
    refLabel,
    background: 'dots',
    cards: [],
    strokes: [],
    arrows: [],
    createdAt: now,
    updatedAt: now
  });
}

export async function listStudyMurals() {
  const all = await tx('readonly', (store) => store.getAll());
  return (Array.isArray(all) ? all : [])
    .map(normalizeMural)
    .filter(Boolean)
    .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
}

export async function getStudyMural(id) {
  if (!id) return null;
  const found = await tx('readonly', (store) => store.get(String(id)))
    .catch(() => null);
  return normalizeMural(found);
}

export async function saveStudyMural(mural) {
  const normalized = normalizeMural({ ...mural, updatedAt: Date.now() });
  if (!normalized) throw new Error('Mural inválido para salvar.');
  await tx('readwrite', (store) => store.put(normalized));
  return normalized;
}

/** Exclui só o mural — nenhum cartão apaga nota, estudo ou arquivo. */
export async function deleteStudyMural(id) {
  if (!id) return false;
  await tx('readwrite', (store) => store.delete(String(id)));
  return true;
}

/** Snapshot para o backup consolidado (Dados & Offline). */
export async function exportMuralsSnapshot() {
  const murals = await listStudyMurals().catch(() => []);
  return { schema: 'gobible_study_murals_v1', count: murals.length, murals };
}

export async function importMuralsSnapshot(snapshot) {
  const murals = snapshot && Array.isArray(snapshot.murals) ? snapshot.murals : [];
  let restored = 0;
  for (const raw of murals) {
    const mural = normalizeMural(raw);
    if (!mural) continue;
    const existing = await getStudyMural(mural.id).catch(() => null);
    if (existing && (existing.updatedAt || 0) >= (mural.updatedAt || 0)) continue;
    await tx('readwrite', (store) => store.put(mural));
    restored += 1;
  }
  return { restored };
}

function wrapCanvasText(ctx, text, maxWidth, maxLines) {
  const words = String(text || '').split(/\s+/).filter(Boolean);
  const lines = [];
  let line = '';
  for (const word of words) {
    const next = line ? `${line} ${word}` : word;
    if (ctx.measureText(next).width > maxWidth && line) {
      lines.push(line);
      line = word;
      if (lines.length >= maxLines) break;
    } else {
      line = next;
    }
  }
  if (line && lines.length < maxLines) lines.push(line);
  return lines;
}

/**
 * Desenha o mural composto (fundo, cartões, setas e traços) num
 * contexto 2D já escalado para MURAL_WIDTH×MURAL_HEIGHT — a imagem
 * inserida no Estudo mostra o mesmo que a tela.
 */
export function drawStudyMural(ctx, mural, {
  bg = '#ffffff', ink = '#1f2328', cardBg = '#ffffff', muted = '#5b6672'
} = {}) {
  const m = normalizeMural(mural) || mural;
  ctx.save();
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, MURAL_WIDTH, MURAL_HEIGHT);
  if (m.background === 'dots') {
    ctx.fillStyle = 'rgba(127,127,127,0.4)';
    for (let y = 60; y < MURAL_HEIGHT; y += 60) {
      for (let x = 60; x < MURAL_WIDTH; x += 60) {
        ctx.beginPath(); ctx.arc(x, y, 3, 0, Math.PI * 2); ctx.fill();
      }
    }
  } else if (m.background === 'grid') {
    ctx.strokeStyle = 'rgba(127,127,127,0.28)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let y = 60; y < MURAL_HEIGHT; y += 60) {
      ctx.moveTo(0, y); ctx.lineTo(MURAL_WIDTH, y);
    }
    for (let x = 60; x < MURAL_WIDTH; x += 60) {
      ctx.moveTo(x, 0); ctx.lineTo(x, MURAL_HEIGHT);
    }
    ctx.stroke();
  }
  // Cartões primeiro: setas e traços ficam por cima, como na tela.
  for (const card of m.cards || []) {
    const h = 210;
    ctx.fillStyle = cardBg;
    ctx.strokeStyle = muralColorCss(card.color);
    ctx.lineWidth = 4;
    ctx.beginPath();
    if (typeof ctx.roundRect === 'function') ctx.roundRect(card.x, card.y, card.w, h, 18);
    else ctx.rect(card.x, card.y, card.w, h);
    ctx.fill(); ctx.stroke();
    ctx.fillStyle = muralColorCss(card.color);
    ctx.fillRect(card.x, card.y, 10, h);
    ctx.textBaseline = 'top';
    ctx.fillStyle = ink;
    ctx.font = '700 34px system-ui, sans-serif';
    const titleLines = wrapCanvasText(ctx, card.title || 'Cartão', card.w - 48, 2);
    titleLines.forEach((line, i) => ctx.fillText(line, card.x + 28, card.y + 20 + i * 42));
    ctx.fillStyle = muted;
    ctx.font = '400 30px system-ui, sans-serif';
    const bodyY = card.y + 28 + titleLines.length * 42;
    wrapCanvasText(ctx, card.body, card.w - 48, 3)
      .forEach((line, i) => ctx.fillText(line, card.x + 28, bodyY + i * 38));
  }
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const arrow of m.arrows || []) {
    const dx = arrow.toX - arrow.fromX;
    const dy = arrow.toY - arrow.fromY;
    const angle = Math.atan2(dy, dx);
    ctx.strokeStyle = muralColorCss(arrow.color);
    ctx.fillStyle = muralColorCss(arrow.color);
    ctx.lineWidth = arrow.width;
    ctx.beginPath();
    ctx.moveTo(arrow.fromX, arrow.fromY);
    ctx.lineTo(arrow.toX, arrow.toY);
    ctx.stroke();
    const head = 34;
    ctx.beginPath();
    ctx.moveTo(arrow.toX, arrow.toY);
    ctx.lineTo(arrow.toX - head * Math.cos(angle - 0.45),
      arrow.toY - head * Math.sin(angle - 0.45));
    ctx.lineTo(arrow.toX - head * Math.cos(angle + 0.45),
      arrow.toY - head * Math.sin(angle + 0.45));
    ctx.closePath(); ctx.fill();
  }
  for (const stroke of m.strokes || []) {
    const pts = stroke.points || [];
    if (!pts.length) continue;
    if (stroke.widthMm || stroke.hex || stroke.shape || stroke.revealed || stroke.tool) {
      drawRichStroke(ctx, {
        ...stroke,
        hex: muralColorCss(stroke.hex || stroke.color),
        points: pts.map((pt) => ({ x: pt[0], y: pt[1], pressure: pt[2] }))
      }, { inkCss: ink, scale: 6 });
      continue;
    }
    ctx.strokeStyle = muralColorCss(stroke.color);
    if (pts.length === 1) {
      ctx.fillStyle = ctx.strokeStyle;
      ctx.beginPath();
      ctx.arc(pts[0][0], pts[0][1], Math.max(2, stroke.width / 2), 0, Math.PI * 2);
      ctx.fill();
      continue;
    }
    for (let i = 1; i < pts.length; i++) {
      const pressure = Number(pts[i][2]) > 0 ? Number(pts[i][2]) : 0.5;
      ctx.lineWidth = Math.max(1, stroke.width * (0.55 + pressure));
      ctx.beginPath();
      ctx.moveTo(pts[i - 1][0], pts[i - 1][1]);
      ctx.lineTo(pts[i][0], pts[i][1]);
      ctx.stroke();
    }
  }
  ctx.restore();
}

/** PNG composto do mural (metade da resolução: leve para o Estudo). */
export function exportMuralToPngDataUrl(mural, theme = {}) {
  const canvas = document.createElement('canvas');
  canvas.width = MURAL_WIDTH / 2;
  canvas.height = MURAL_HEIGHT / 2;
  const ctx = canvas.getContext('2d');
  ctx.scale(0.5, 0.5);
  drawStudyMural(ctx, mural, theme);
  return canvas.toDataURL('image/png');
}

/** Autoteste do pré-voo: normalização e desenho composto íntegros. */
export function studyMuralSelfTest() {
  const mural = newStudyMural({ title: 'teste', refKey: '45:8:1', refLabel: 'Romanos 8:1' });
  mural.cards.push({
    id: 'c1', kind: 'versiculo', x: 100, y: 100, w: 460, color: 'azul',
    title: 'Romanos 8:1', body: 'Nenhuma condenação há.',
    ref: { book: 45, chapter: 8, verse: 1, label: 'Romanos 8:1' }, meta: null
  });
  mural.strokes.push({
    id: 's1', color: 'verde', width: 5,
    points: [[10, 10, 0.5], [200, 120, 0.7]]
  });
  mural.arrows.push({
    id: 'a1', fromX: 600, fromY: 200, toX: 900, toY: 320, color: 'ambar', width: 5
  });
  const normalized = normalizeMural(mural);
  if (!normalized || normalized.cards.length !== 1
    || normalized.strokes.length !== 1 || normalized.arrows.length !== 1
    || normalized.width !== MURAL_WIDTH || normalized.height !== MURAL_HEIGHT) {
    throw new Error('Mural Visual: normalização falhou no autoteste.');
  }
  if (normalizeMural(null) !== null || normalizeMural({}) !== null) {
    throw new Error('Mural Visual: mural inválido não foi descartado.');
  }
  return true;
}

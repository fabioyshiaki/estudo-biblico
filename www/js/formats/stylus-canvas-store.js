/**
 * Lousa Livre para Caneta Stylus (N28, Fase 2) — pranchas vetoriais.
 *
 * Banco IndexedDB próprio (gobible_stylus_boards_v1): cada prancha é
 * { id, title, refKey, refLabel, background, width, height,
 *   strokes: [{ id, color, width, tool, points: [[x,y,p],...] }],
 *   texts: [{ id, x, y, text, color, size }],
 *   createdAt, updatedAt }.
 * Textos digitados posicionados na prancha (exemplo D4 aprovado por
 * Fabio em 19/12/2026, no lugar do marca-texto). Traços antigos de
 * marca-texto continuam desenhando; ferramenta nova não os cria.
 * Traço vetorial (não imagem): reabre exatamente igual, exporta PNG
 * limpo para o Estudo e SVG. Cor 'ink' segue o tema na hora de
 * desenhar/exportar. Backup: export/import de snapshot, registrado
 * no backup consolidado (google-drive-backup-service.js).
 */

import { drawRichStroke } from '../ui/stylus-stroke-renderer.js';

const DB_NAME = 'gobible_stylus_boards_v1';
const STORE = 'boards';

export const STYLUS_COLORS = Object.freeze([
  { id: 'ink', label: 'Tinta do tema', css: null },
  { id: 'blue', label: 'Azul', css: '#2563eb' },
  { id: 'green', label: 'Verde', css: '#1e9e3a' },
  { id: 'amber', label: 'Âmbar', css: '#b45309' },
  { id: 'red', label: 'Vermelho', css: '#d92323' }
]);

export function stylusColorCss(colorId, inkCss = '#1f2328') {
  if (typeof colorId === 'string' && /^#[0-9a-f]{6}$/i.test(colorId)) return colorId;
  const found = STYLUS_COLORS.find((c) => c.id === colorId);
  return (found && found.css) || inkCss;
}

let dbPromise = null;
function openDb() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('Armazenamento de pranchas indisponível neste aparelho.'));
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
    req.onerror = () => reject(new Error('Não foi possível abrir o banco das pranchas da Lousa.'));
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
    transaction.onerror = () => reject(new Error('Falha ao gravar/ler as pranchas da Lousa.'));
    if (result && typeof result === 'object' && 'onsuccess' in result) {
      result.onsuccess = () => { result._value = result.result; };
      result.onerror = () => reject(new Error('Falha ao ler as pranchas da Lousa.'));
    }
  }));
}

export function newStylusBoard({ title = '', refKey = '', refLabel = '' } = {}) {
  const now = Date.now();
  return {
    id: `board_${now.toString(36)}_${Math.random().toString(36).slice(2, 8)}`,
    title: String(title || '').trim() || 'Prancha sem título',
    refKey: String(refKey || ''),
    refLabel: String(refLabel || ''),
    background: 'grid',
    width: 1200,
    height: 800,
    strokes: [],
    texts: [],
    createdAt: now,
    updatedAt: now
  };
}

export async function listStylusBoards() {
  const all = await tx('readonly', (store) => store.getAll());
  return (Array.isArray(all) ? all : [])
    .sort((a, b) => (Number(b.updatedAt) || 0) - (Number(a.updatedAt) || 0));
}

export async function getStylusBoard(id) {
  if (!id) return null;
  const found = await tx('readonly', (store) => store.get(String(id)));
  return found || null;
}

export async function saveStylusBoard(board) {
  if (!board || !board.id) throw new Error('Prancha inválida para salvar.');
  const toSave = { ...board, updatedAt: Date.now() };
  await tx('readwrite', (store) => store.put(toSave));
  return toSave;
}

export async function deleteStylusBoard(id) {
  if (!id) return false;
  await tx('readwrite', (store) => store.delete(String(id)));
  return true;
}

/** Snapshot para o backup consolidado (Dados & Offline). */
export async function exportStylusBoardsSnapshot() {
  const boards = await listStylusBoards().catch(() => []);
  return { schema: 'gobible_stylus_boards_v1', count: boards.length, boards };
}

export async function importStylusBoardsSnapshot(snapshot) {
  const boards = snapshot && Array.isArray(snapshot.boards) ? snapshot.boards : [];
  let restored = 0;
  for (const board of boards) {
    if (!board || !board.id || !Array.isArray(board.strokes)) continue;
    const existing = await getStylusBoard(board.id).catch(() => null);
    if (existing && (Number(existing.updatedAt) || 0) >= (Number(board.updatedAt) || 0)) continue;
    await tx('readwrite', (store) => store.put(board));
    restored++;
  }
  return { restored };
}

/** Desenha fundo + traços num contexto 2D (tela e PNG usam o mesmo). */
export function drawStylusBoard(ctx, board, { bg = '#ffffff', ink = '#1f2328' } = {}) {
  const w = Number(board.width) || 1200;
  const h = Number(board.height) || 800;
  ctx.save();
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = 'rgba(127,127,127,0.28)';
  ctx.lineWidth = 1;
  const step = 40;
  if (board.background === 'grid' || board.background === 'lines') {
    ctx.beginPath();
    for (let y = step; y < h; y += step) { ctx.moveTo(0, y); ctx.lineTo(w, y); }
    if (board.background === 'grid') {
      for (let x = step; x < w; x += step) { ctx.moveTo(x, 0); ctx.lineTo(x, h); }
    }
    ctx.stroke();
  } else if (board.background === 'dots') {
    ctx.fillStyle = 'rgba(127,127,127,0.45)';
    for (let y = step; y < h; y += step) {
      for (let x = step; x < w; x += step) {
        ctx.beginPath(); ctx.arc(x, y, 1.8, 0, Math.PI * 2); ctx.fill();
      }
    }
  }
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const stroke of board.strokes || []) {
    const pts = stroke.points || [];
    if (!pts.length) continue;
    if (stroke.widthMm || stroke.hex || stroke.shape || stroke.revealed
        || ['pencil', 'tape', 'precision'].includes(stroke.tool)) {
      drawRichStroke(ctx, {
        ...stroke,
        hex: stylusColorCss(stroke.hex || stroke.color, ink),
        points: pts.map((pt) => ({ x: pt[0], y: pt[1], pressure: pt[2] }))
      }, { inkCss: ink, scale: 3.3 });
      continue;
    }
    ctx.strokeStyle = stylusColorCss(stroke.color, ink);
    ctx.globalAlpha = stroke.tool === 'highlighter' ? 0.35 : 1;
    if (pts.length === 1) {
      ctx.fillStyle = ctx.strokeStyle;
      ctx.beginPath();
      ctx.arc(pts[0][0], pts[0][1], Math.max(1, (stroke.width || 3) / 2), 0, Math.PI * 2);
      ctx.fill();
      continue;
    }
    for (let i = 1; i < pts.length; i++) {
      const pressure = Number(pts[i][2]) > 0 ? Number(pts[i][2]) : 0.5;
      ctx.lineWidth = Math.max(0.6, (stroke.width || 3) * (0.55 + pressure));
      ctx.beginPath();
      ctx.moveTo(pts[i - 1][0], pts[i - 1][1]);
      ctx.lineTo(pts[i][0], pts[i][1]);
      ctx.stroke();
    }
  }
  ctx.globalAlpha = 1;
  for (const item of board.texts || []) {
    const text = String(item.text || '');
    if (!text.trim()) continue;
    const size = Number(item.size) || 30;
    ctx.fillStyle = stylusColorCss(item.color, ink);
    ctx.font = `600 ${size}px system-ui, sans-serif`;
    ctx.textBaseline = 'top';
    text.split('\n').forEach((line, i) => {
      ctx.fillText(line, Number(item.x) || 0, (Number(item.y) || 0) + i * size * 1.25);
    });
  }
  ctx.restore();
}

export function exportBoardToPngDataUrl(board, themeBg = '#ffffff', ink = '#1f2328') {
  const canvas = document.createElement('canvas');
  canvas.width = Number(board.width) || 1200;
  canvas.height = Number(board.height) || 800;
  drawStylusBoard(canvas.getContext('2d'), board, { bg: themeBg, ink });
  return canvas.toDataURL('image/png');
}

export function exportBoardToSvgString(board, ink = '#1f2328') {
  const w = Number(board.width) || 1200;
  const h = Number(board.height) || 800;
  const lines = (board.strokes || []).map((stroke) => {
    const pts = (stroke.points || []).map((p) => `${Math.round(p[0])},${Math.round(p[1])}`).join(' ');
    if (!pts) return '';
    const opacity = stroke.tool === 'highlighter' ? ' stroke-opacity="0.35"'
      : stroke.tool === 'tape' ? ` stroke-opacity="${stroke.revealed ? '0.18' : '0.55'}"` : '';
    return `<polyline points="${pts}" fill="none" stroke="${stylusColorCss(stroke.hex || stroke.color, ink)}" stroke-width="${stroke.tool === 'tape' ? Math.max(18, (stroke.width || 3) * 7) : (stroke.width || 3)}" stroke-linecap="round" stroke-linejoin="round"${opacity}/>`;
  }).join('');
  const escapeXml = (value) => String(value || '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const textLines = (board.texts || []).map((item) => {
    const size = Number(item.size) || 30;
    return String(item.text || '').split('\n').map((line, i) =>
      `<text x="${Math.round(Number(item.x) || 0)}" y="${Math.round((Number(item.y) || 0) + size + i * size * 1.25)}" font-family="system-ui, sans-serif" font-size="${size}" font-weight="600" fill="${stylusColorCss(item.color, ink)}">${escapeXml(line)}</text>`
    ).join('');
  }).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}">${lines}${textLines}</svg>`;
}

/** Autoteste do pré-voo: exportação vetorial íntegra. */
export function stylusCanvasSelfTest() {
  const board = newStylusBoard({ title: 'teste' });
  board.strokes.push({
    id: 's1', color: 'ink', width: 3, tool: 'pen',
    points: [[10, 10, 0.5], [60, 40, 0.7], [110, 20, 0.5]]
  });
  const svg = exportBoardToSvgString(board);
  if (!svg.includes('<polyline') || !svg.includes('60,40')) {
    throw new Error('Lousa Caneta: exportação vetorial falhou no autoteste.');
  }
  return true;
}

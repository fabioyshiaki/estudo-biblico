/**
 * Exegese → Lousa Caneta (N28, Fase 2): caderno vetorial para a
 * caneta stylus do Legion Y700 — esboçar quiasmos, diagramas e
 * anotações à mão vinculadas à passagem e inseríveis no Estudo.
 *
 * Caneta desenha sem rolar a página (touch-action:none); rejeição de
 * palma (toque de dedo logo após a caneta é ignorado; modo "Só
 * caneta" opcional); dois dedos movem/ampliam. Desfazer/refazer (40),
 * borracha por traço, marca-texto, 5 cores sóbrias (tinta segue o
 * tema), fundos liso/grade/pontilhado/pautado. Pranchas salvas em
 * gaveta recolhível (nasce fechada); excluir pede confirmação com o
 * título e oferece Desfazer por 5 s.
 */
import {
  STYLUS_COLORS, newStylusBoard, listStylusBoards, saveStylusBoard,
  deleteStylusBoard, drawStylusBoard, exportBoardToPngDataUrl
} from '../formats/stylus-canvas-store.js';
import { formatReference } from '../core/canon.js';
import {
  ensureEvidenceUiStyles, escapeEvidenceHtml as esc, renderStatusBox
} from './evidence-ui.js';
import {
  loadAndMergeRichStudies, saveRichStudies, createStudyDoc
} from './word-editor/word-io.js';

const WIDTHS = [
  { id: 'fina', label: 'Fina', value: 2 },
  { id: 'media', label: 'Média', value: 4 },
  { id: 'grossa', label: 'Grossa', value: 8 }
];
const BACKGROUNDS = [
  { id: 'blank', label: 'Liso' },
  { id: 'grid', label: 'Grade' },
  { id: 'dots', label: 'Pontilhado' },
  { id: 'lines', label: 'Pautado' }
];

export function mountExegesisStylusCanvas({
  containerEl, book = 1, chapter = 1, verse = 1,
  activeStudyId = '', onOpenResource = null, onToast = () => {}
} = {}) {
  if (!containerEl) return { destroy() {} };
  ensureEvidenceUiStyles();
  let destroyed = false;
  let passage = { book, chapter, verse };
  let board = newStylusBoard({
    refKey: `${book}:${chapter}:${verse}`,
    refLabel: formatReference(book, chapter, verse)
  });
  let boards = [];
  let loadError = '';
  let tool = 'pen'; // pen | highlighter | eraser
  let color = 'ink';
  let widthId = 'media';
  let onlyPen = false;
  let undoStack = [];
  let redoStack = [];
  let view = { scale: 1, tx: 0, ty: 0 };
  let saveTimer = 0;
  let deletedBoard = null;
  let deletedTimer = 0;

  const inkCss = () => getComputedStyle(document.documentElement)
    .getPropertyValue('--text-main').trim() || '#1f2328';
  const bgCss = () => getComputedStyle(document.documentElement)
    .getPropertyValue('--bg-surface').trim()
    || getComputedStyle(document.documentElement).getPropertyValue('--bg-app').trim()
    || '#ffffff';

  function pushUndo() {
    undoStack.push(JSON.stringify(board.strokes));
    if (undoStack.length > 40) undoStack.shift();
    redoStack = [];
  }

  function scheduleSave() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(async () => {
      try {
        board = await saveStylusBoard(board);
        await refreshBoards(false);
      } catch (err) {
        onToast('Não foi possível salvar a prancha. Toque em Salvar para tentar de novo.');
      }
    }, 500);
  }

  async function refreshBoards(rerender = true) {
    try {
      boards = await listStylusBoards();
      loadError = '';
    } catch (err) {
      loadError = err && err.message ? err.message : 'Erro ao ler as pranchas salvas.';
      boards = [];
    }
    if (rerender && !destroyed) render();
  }

  function drawCanvas() {
    const canvas = containerEl.querySelector('#lousa-canvas');
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.max(300, Math.round(rect.width));
    const h = Math.round(w * (board.height / board.width));
    if (canvas.width !== w * dpr || canvas.height !== h * dpr) {
      canvas.width = w * dpr;
      canvas.height = h * dpr;
      canvas.style.height = `${h}px`;
    }
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    ctx.translate(view.tx, view.ty);
    ctx.scale(view.scale * (w / board.width), view.scale * (w / board.width));
    drawStylusBoard(ctx, board, { bg: bgCss(), ink: inkCss() });
  }

  function toBoardPoint(ev) {
    const canvas = containerEl.querySelector('#lousa-canvas');
    const rect = canvas.getBoundingClientRect();
    const base = rect.width / board.width;
    return [
      Math.round(((ev.clientX - rect.left - view.tx) / (view.scale * base)) * 10) / 10,
      Math.round(((ev.clientY - rect.top - view.ty) / (view.scale * base)) * 10) / 10,
      ev.pressure > 0 ? Math.round(ev.pressure * 100) / 100 : 0.5
    ];
  }

  function distToSegment(p, a, b) {
    const dx = b[0] - a[0]; const dy = b[1] - a[1];
    const len2 = dx * dx + dy * dy || 1;
    let t = ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2;
    t = Math.max(0, Math.min(1, t));
    const x = a[0] + t * dx; const y = a[1] + t * dy;
    return Math.hypot(p[0] - x, p[1] - y);
  }

  function eraseAt(point) {
    const idx = board.strokes.findIndex((stroke) => {
      const pts = stroke.points || [];
      if (pts.length === 1) return Math.hypot(point[0] - pts[0][0], point[1] - pts[0][1]) < 22;
      for (let i = 1; i < pts.length; i++) {
        if (distToSegment(point, pts[i - 1], pts[i]) < 22) return true;
      }
      return false;
    });
    if (idx >= 0) {
      board.strokes.splice(idx, 1);
      drawCanvas();
      scheduleSave();
      return true;
    }
    return false;
  }

  function insertIntoStudy() {
    if (!board.strokes.length) {
      onToast('Desenhe algo na prancha antes de inserir no Estudo.');
      return;
    }
    const png = exportBoardToPngDataUrl(board, bgCss(), inkCss());
    const studies = loadAndMergeRichStudies();
    let doc = studies.find((s) => s.id === activeStudyId) || null;
    let created = false;
    if (!doc) {
      doc = createStudyDoc(board.title || 'Diagrama da Lousa');
      studies.unshift(doc);
      created = true;
    }
    const caption = board.refLabel ? `Lousa — ${board.refLabel}` : 'Lousa Caneta';
    doc.html = `${doc.html || ''}<figure style="margin:10px 0;"><img src="${png}" alt="${esc(board.title)}" style="width:90%;max-width:100%;" /><figcaption>${esc(caption)}</figcaption></figure><p><br></p>`;
    doc.updatedAt = Date.now();
    saveRichStudies(studies);
    onToast(created
      ? `Prancha inserida no novo Estudo "${doc.title}".`
      : `Prancha inserida no Estudo "${doc.title}".`);
    if (typeof onOpenResource === 'function') onOpenResource('study', doc.id);
  }

  function render() {
    if (destroyed) return;
    const width = WIDTHS.find((w) => w.id === widthId) || WIDTHS[1];
    containerEl.innerHTML = `
    <div class="ev-wrap" style="padding:12px;overflow-y:auto;max-height:100%;box-sizing:border-box;">
      <section class="vs-card">
        <div class="vs-card-head"><span class="vs-card-title">Lousa Caneta</span></div>
        <p class="ev-muted" style="margin:4px 0 8px;">Diagramação à mão com a caneta stylus:
          quiasmos, fluxos e anotações vinculadas à passagem. Traços vetoriais salvos no aparelho.</p>
        <div class="ev-row" style="align-items:center;">
          <input class="ev-input" id="lousa-title" type="text" value="${esc(board.title)}"
            aria-label="Título da prancha" style="flex:1;min-width:180px;">
          <span class="ev-muted">${board.refLabel ? `Vinculada a ${esc(board.refLabel)}` : 'Sem vínculo'}</span>
          <button type="button" class="ev-chip" id="lousa-link">Vincular ${esc(formatReference(passage.book, passage.chapter, passage.verse))}</button>
        </div>
        <div class="ev-row" style="margin-top:8px;">
          ${[['pen', 'Caneta'], ['highlighter', 'Marca-texto'], ['eraser', 'Borracha por traço']]
            .map(([id, label]) => `<button type="button" class="ev-chip${tool === id ? ' is-active' : ''}" data-lousa-tool="${id}">${label}</button>`).join('')}
          <button type="button" class="ev-chip" id="lousa-undo" ${undoStack.length ? '' : 'disabled'}>Desfazer</button>
          <button type="button" class="ev-chip" id="lousa-redo" ${redoStack.length ? '' : 'disabled'}>Refazer</button>
          <button type="button" class="ev-chip${onlyPen ? ' is-active' : ''}" id="lousa-only-pen"
            aria-pressed="${onlyPen}">Só caneta</button>
        </div>
        <div class="ev-row" style="margin-top:6px;align-items:center;">
          ${STYLUS_COLORS.map((c) => `<button type="button" class="ev-chip${color === c.id ? ' is-active' : ''}"
            data-lousa-color="${c.id}" title="${esc(c.label)}" aria-label="Cor ${esc(c.label)}">
            <span style="display:inline-block;width:12px;height:12px;border-radius:50%;background:${c.css || 'var(--text-main)'};vertical-align:-2px;"></span></button>`).join('')}
          ${WIDTHS.map((w) => `<button type="button" class="ev-chip${widthId === w.id ? ' is-active' : ''}" data-lousa-width="${w.id}">${w.label}</button>`).join('')}
          ${BACKGROUNDS.map((b) => `<button type="button" class="ev-chip${board.background === b.id ? ' is-active' : ''}" data-lousa-bg="${b.id}">${b.label}</button>`).join('')}
        </div>
        <canvas id="lousa-canvas" aria-label="Prancha de desenho da Lousa Caneta"
          style="width:100%;display:block;margin-top:10px;border:1px solid var(--border);border-radius:12px;touch-action:none;background:var(--bg-surface);"></canvas>
        <div class="ev-row" style="margin-top:10px;">
          <button type="button" class="ev-btn" id="lousa-new">Nova prancha</button>
          <button type="button" class="ev-btn" id="lousa-save">Salvar</button>
          <button type="button" class="ev-btn" id="lousa-insert">Inserir no Estudo</button>
          <span class="ev-muted">${board.strokes.length} traço(s) · espessura ${esc(width.label.toLowerCase())}</span>
        </div>
        ${deletedBoard ? `<div class="ev-note" style="margin-top:8px;">Prancha "${esc(deletedBoard.title)}" excluída.
          <button type="button" class="ev-chip" id="lousa-undelete">Desfazer</button></div>` : ''}
      </section>
      <details class="ev-group" style="margin-top:10px;">
        <summary>Pranchas salvas (${boards.length})</summary>
        <div style="padding:8px 2px;">
        ${loadError ? renderStatusBox({ kind: 'error', title: 'Não foi possível ler as pranchas', message: loadError, copyableDetail: loadError })
          : boards.length ? boards.map((b) => `
          <div class="ev-row" style="align-items:center;justify-content:space-between;padding:6px 0;border-bottom:1px solid var(--border);">
            <span><strong>${esc(b.title)}</strong>
              <span class="ev-muted">${b.refLabel ? ` · ${esc(b.refLabel)}` : ''} · ${(b.strokes || []).length} traço(s) ·
              ${new Date(b.updatedAt).toLocaleString('pt-BR')}</span></span>
            <span class="ev-row">
              <button type="button" class="ev-chip" data-lousa-open="${esc(b.id)}">Abrir</button>
              <button type="button" class="ev-chip" data-lousa-delete="${esc(b.id)}">Excluir</button>
            </span>
          </div>`).join('')
          : '<p class="ev-muted">Nenhuma prancha salva ainda. Desenhe acima: o salvamento é automático.</p>'}
        </div>
      </details>
    </div>`;
    bind();
    drawCanvas();
  }

  function bind() {
    const titleEl = containerEl.querySelector('#lousa-title');
    titleEl?.addEventListener('change', () => {
      board.title = titleEl.value.trim() || 'Prancha sem título';
      scheduleSave();
    });
    containerEl.querySelector('#lousa-link')?.addEventListener('click', () => {
      board.refKey = `${passage.book}:${passage.chapter}:${passage.verse}`;
      board.refLabel = formatReference(passage.book, passage.chapter, passage.verse);
      scheduleSave(); render();
      onToast(`Prancha vinculada a ${board.refLabel}.`);
    });
    containerEl.querySelectorAll('[data-lousa-tool]').forEach((btn) =>
      btn.addEventListener('click', () => { tool = btn.getAttribute('data-lousa-tool'); render(); }));
    containerEl.querySelectorAll('[data-lousa-color]').forEach((btn) =>
      btn.addEventListener('click', () => { color = btn.getAttribute('data-lousa-color'); tool = tool === 'eraser' ? 'pen' : tool; render(); }));
    containerEl.querySelectorAll('[data-lousa-width]').forEach((btn) =>
      btn.addEventListener('click', () => { widthId = btn.getAttribute('data-lousa-width'); render(); }));
    containerEl.querySelectorAll('[data-lousa-bg]').forEach((btn) =>
      btn.addEventListener('click', () => { board.background = btn.getAttribute('data-lousa-bg'); scheduleSave(); render(); }));
    containerEl.querySelector('#lousa-only-pen')?.addEventListener('click', () => { onlyPen = !onlyPen; render(); });
    containerEl.querySelector('#lousa-undo')?.addEventListener('click', () => {
      if (!undoStack.length) return;
      redoStack.push(JSON.stringify(board.strokes));
      board.strokes = JSON.parse(undoStack.pop());
      scheduleSave(); render();
    });
    containerEl.querySelector('#lousa-redo')?.addEventListener('click', () => {
      if (!redoStack.length) return;
      undoStack.push(JSON.stringify(board.strokes));
      board.strokes = JSON.parse(redoStack.pop());
      scheduleSave(); render();
    });
    containerEl.querySelector('#lousa-new')?.addEventListener('click', () => {
      board = newStylusBoard({
        refKey: `${passage.book}:${passage.chapter}:${passage.verse}`,
        refLabel: formatReference(passage.book, passage.chapter, passage.verse)
      });
      undoStack = []; redoStack = []; view = { scale: 1, tx: 0, ty: 0 };
      render();
    });
    containerEl.querySelector('#lousa-save')?.addEventListener('click', async () => {
      try {
        board = await saveStylusBoard(board);
        await refreshBoards(false);
        render();
        onToast(`Prancha "${board.title}" salva.`);
      } catch (err) {
        onToast('Não foi possível salvar a prancha neste aparelho.');
      }
    });
    containerEl.querySelector('#lousa-insert')?.addEventListener('click', insertIntoStudy);
    containerEl.querySelector('#lousa-undelete')?.addEventListener('click', async () => {
      if (!deletedBoard) return;
      const restore = deletedBoard;
      deletedBoard = null;
      clearTimeout(deletedTimer);
      await saveStylusBoard(restore).catch(() => {});
      await refreshBoards(false);
      render();
      onToast(`Prancha "${restore.title}" restaurada.`);
    });
    containerEl.querySelectorAll('[data-lousa-open]').forEach((btn) =>
      btn.addEventListener('click', () => {
        const found = boards.find((b) => b.id === btn.getAttribute('data-lousa-open'));
        if (!found) return;
        board = JSON.parse(JSON.stringify(found));
        undoStack = []; redoStack = []; view = { scale: 1, tx: 0, ty: 0 };
        render();
      }));
    containerEl.querySelectorAll('[data-lousa-delete]').forEach((btn) =>
      btn.addEventListener('click', async () => {
        const found = boards.find((b) => b.id === btn.getAttribute('data-lousa-delete'));
        if (!found) return;
        if (!window.confirm(`Excluir a prancha "${found.title}"?`)) return;
        deletedBoard = JSON.parse(JSON.stringify(found));
        await deleteStylusBoard(found.id).catch(() => {});
        await refreshBoards(false);
        render();
        clearTimeout(deletedTimer);
        deletedTimer = setTimeout(() => { deletedBoard = null; if (!destroyed) render(); }, 5000);
      }));

    const canvas = containerEl.querySelector('#lousa-canvas');
    if (!canvas) return;
    let drawing = null;
    let lastPenAt = 0;
    const pointers = new Map();
    let pinch = null;

    canvas.addEventListener('pointerdown', (ev) => {
      pointers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
      if (pointers.size === 2) {
        drawing = null;
        const [a, b] = Array.from(pointers.values());
        pinch = {
          dist: Math.hypot(a.x - b.x, a.y - b.y),
          cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2,
          view: { ...view }
        };
        return;
      }
      const isPen = ev.pointerType === 'pen';
      if (isPen) lastPenAt = Date.now();
      // Rejeição de palma: dedo logo depois da caneta, ou modo Só caneta.
      if (!isPen && ev.pointerType === 'touch'
          && (onlyPen || Date.now() - lastPenAt < 600)) return;
      ev.preventDefault();
      try { canvas.setPointerCapture(ev.pointerId); } catch (err) { /* sem captura */ }
      const point = toBoardPoint(ev);
      if (tool === 'eraser') {
        pushUndo();
        if (!eraseAt(point)) undoStack.pop();
        drawing = { erasing: true };
        return;
      }
      pushUndo();
      const width = (WIDTHS.find((w) => w.id === widthId) || WIDTHS[1]).value
        * (tool === 'highlighter' ? 3 : 1);
      drawing = {
        id: `stroke_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
        color, width, tool, points: [point]
      };
      board.strokes.push(drawing);
      drawCanvas();
    });
    canvas.addEventListener('pointermove', (ev) => {
      if (pointers.has(ev.pointerId)) {
        pointers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
      }
      if (pinch && pointers.size === 2) {
        const [a, b] = Array.from(pointers.values());
        const dist = Math.hypot(a.x - b.x, a.y - b.y);
        view.scale = Math.max(0.6, Math.min(4, pinch.view.scale * (dist / Math.max(1, pinch.dist))));
        view.tx = pinch.view.tx + ((a.x + b.x) / 2 - pinch.cx);
        view.ty = pinch.view.ty + ((a.y + b.y) / 2 - pinch.cy);
        drawCanvas();
        return;
      }
      if (!drawing) return;
      ev.preventDefault();
      const point = toBoardPoint(ev);
      if (drawing.erasing) { eraseAt(point); return; }
      const last = drawing.points[drawing.points.length - 1];
      if (Math.hypot(point[0] - last[0], point[1] - last[1]) < 2) return;
      drawing.points.push(point);
      drawCanvas();
    });
    const endPointer = (ev) => {
      pointers.delete(ev.pointerId);
      if (pointers.size < 2) pinch = null;
      if (!drawing) return;
      drawing = null;
      scheduleSave();
      render();
    };
    canvas.addEventListener('pointerup', endPointer);
    canvas.addEventListener('pointercancel', endPointer);
  }

  render();
  refreshBoards(true);

  return {
    getTopbarInfo: () => ({ boardTitle: board.title }),
    navigateTo(nextBook, nextChapter, nextVerse) {
      passage = {
        book: Number(nextBook) || passage.book,
        chapter: Number(nextChapter) || passage.chapter,
        verse: Number(nextVerse) || passage.verse
      };
      render();
    },
    destroy() {
      destroyed = true;
      clearTimeout(saveTimer);
      clearTimeout(deletedTimer);
    }
  };
}

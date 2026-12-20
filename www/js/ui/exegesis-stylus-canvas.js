/**
 * Exegese → Lousa Caneta: caderno vetorial para a caneta stylus do
 * Legion Y700 — esboçar quiasmos, diagramas e anotações à mão
 * vinculadas à passagem e inseríveis no Estudo.
 *
 * Layout D4 aprovado por Fabio em 19/12/2026 ("Esse está bom",
 * captura 120-lousa-d4-borracha-por-traco.png; fonte em
 * ~/workspace/layouts-lousa/lousa-d4-borracha-por-traco.html):
 * prancha em tela cheia com barra de ferramentas flutuante em
 * pílula escura embaixo, nomes embaixo das ferramentas, SEM
 * marca-texto (não reintroduzir) — no lugar, Texto digitado
 * posicionado na prancha (toca onde quer escrever, caixa tracejada
 * com alças). Borracha por traço com o ícone D4 (traço que some).
 *
 * Caneta desenha sem rolar a página (touch-action:none); rejeição de
 * palma (toque de dedo logo após a caneta é ignorado; modo "Só
 * caneta" opcional, no menu ⋮); dois dedos movem/ampliam.
 * Desfazer/refazer (40, traços e textos), 5 cores sóbrias (tinta
 * segue o tema), fundos liso/grade/pontilhado/pautado. Pranchas
 * salvas no menu ⋮; excluir pede confirmação com o título e oferece
 * Desfazer por 5 s.
 */
import {
  newStylusBoard, listStylusBoards, saveStylusBoard,
  deleteStylusBoard, drawStylusBoard, exportBoardToPngDataUrl
} from '../formats/stylus-canvas-store.js';
import { formatReference } from '../core/canon.js';
import {
  ensureEvidenceUiStyles, escapeEvidenceHtml as esc, renderStatusBox
} from './evidence-ui.js';
import {
  loadRichStudiesMerged, saveRichStudies, createStudyDoc
} from './word-editor/word-io.js';
import { mountStylusDock } from './stylus-dock-component.js';
import {
  isStylusEraserHeld, subscribeStylusEraserHold, preventStylusContextMenu
} from './stylus-hardware-buttons.js';
import {
  createLaserOverlay, detectAutoShape, selectItemsInLasso,
  eraseStrokeByArea, strokeHitTest, strokeBounds
} from './stylus-stroke-renderer.js';

const BACKGROUNDS = [
  { id: 'blank', label: 'Liso' },
  { id: 'grid', label: 'Grade' },
  { id: 'dots', label: 'Pontilhado' },
  { id: 'lines', label: 'Pautado' }
];
const TEXT_SIZE = 30;

function undoIcon(redo) {
  return `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="${redo ? 'transform:scaleX(-1);' : ''}"><path d="M8 5 4 9l4 4"/><path d="M4 9h9a7 7 0 0 1 0 14h-3"/></svg>`;
}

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
  // Barra unificada CAN-3 (sem marca-texto na Lousa: decisão D4).
  let dockState = { tool: 'pen', color: '#111827', size: 1.2, eraserMode: 'stroke', precisionMode: 'shape' };
  let textMode = false;
  let dock = null;
  let laser = null;
  let selection = null;
  let hwEraserHeld = false;
  let lassoPoints = null;
  const toolOf = () => (textMode ? 'text' : dockState.tool);
  const colorOf = () => dockState.color;
  let onlyPen = false;
  let menuOpen = false;
  let editingText = null; // { id|null, x, y, value }
  let undoStack = [];
  let redoStack = [];
  let view = { scale: 1, tx: 0, ty: 0 };
  let saveTimer = 0;
  let pendingSaveBoardId = '';
  // A5: escopo do componente (não de bind()) — render() completo a cada
  // traço recriava bind() e zerava a rejeição de palma de 600 ms.
  let lastPenAt = 0;
  let deletedBoard = null;
  let deletedTimer = 0;

  const inkCss = () => getComputedStyle(document.documentElement)
    .getPropertyValue('--text-main').trim() || '#1f2328';
  const bgCss = () => getComputedStyle(document.documentElement)
    .getPropertyValue('--bg-surface').trim()
    || getComputedStyle(document.documentElement).getPropertyValue('--bg-app').trim()
    || '#ffffff';

  function snapshot() {
    return JSON.stringify({ strokes: board.strokes, texts: board.texts || [] });
  }

  function pushUndo() {
    undoStack.push(snapshot());
    if (undoStack.length > 40) undoStack.shift();
    redoStack = [];
  }

  function restoreSnapshot(raw) {
    const parsed = JSON.parse(raw);
    board.strokes = parsed.strokes || [];
    board.texts = parsed.texts || [];
  }

  function scheduleSave() {
    clearTimeout(saveTimer);
    const target = board;
    pendingSaveBoardId = target.id;
    saveTimer = setTimeout(async () => {
      try {
        const saved = await saveStylusBoard(target);
        if (board.id === target.id) board = saved;
        if (pendingSaveBoardId === target.id) pendingSaveBoardId = '';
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

  // Prancha em tela cheia: a área útil inteira é o canvas; a prancha
  // vetorial (1200×800) encaixa centralizada e dois dedos ampliam.
  function fitTransform(canvas) {
    const rect = canvas.getBoundingClientRect();
    const base = Math.min(rect.width / board.width, rect.height / board.height);
    return {
      rect,
      base,
      ox: (rect.width - board.width * base) / 2,
      oy: (rect.height - board.height * base) / 2
    };
  }

  function drawCanvas() {
    const canvas = containerEl.querySelector('#lousa-canvas');
    if (!canvas) return;
    // Prancha nova/vazia nasce na proporção da tela (tela cheia D4):
    // sem isso, 1200×800 vira faixa no meio do tablet em retrato.
    // Prancha com conteúdo mantém a altura salva.
    if (!board.strokes.length && !(board.texts || []).length) {
      const rect0 = canvas.getBoundingClientRect();
      if (rect0.width > 0 && rect0.height > 0) {
        board.height = Math.max(800, Math.min(2200,
          Math.round(board.width * rect0.height / rect0.width)));
      }
    }
    const { rect, base, ox, oy } = fitTransform(canvas);
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.max(300, Math.round(rect.width));
    const h = Math.max(300, Math.round(rect.height));
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = bgCss();
    ctx.fillRect(0, 0, w, h);
    ctx.translate(ox + view.tx, oy + view.ty);
    ctx.scale(view.scale * base, view.scale * base);
    drawStylusBoard(ctx, board, { bg: bgCss(), ink: inkCss() });
    if (selection) {
      ctx.save();
      ctx.strokeStyle = '#1d8cf8';
      ctx.setLineDash([8, 6]);
      ctx.lineWidth = 2 / Math.max(0.2, view.scale * base);
      board.strokes.filter((st) => selection.strokeIds.has(st.id)).forEach((st) => {
        const b = strokeBounds({ points: (st.points || []).map((pt) => ({ x: pt[0], y: pt[1] })) });
        if (b) ctx.strokeRect(b.x - 8, b.y - 8, b.w + 16, b.h + 16);
      });
      (board.texts || []).filter((t) => selection.textIds.has(t.id)).forEach((t) => {
        ctx.strokeRect(t.x - 8, t.y - 8, 220, (Number(t.size) || TEXT_SIZE) * 1.6);
      });
      ctx.restore();
    }
    if (lassoPoints && lassoPoints.length > 1) {
      ctx.save();
      ctx.strokeStyle = '#1d8cf8';
      ctx.setLineDash([6, 5]);
      ctx.lineWidth = 2 / Math.max(0.2, view.scale * base);
      ctx.beginPath();
      lassoPoints.forEach((pt, i) => { if (i) ctx.lineTo(pt[0], pt[1]); else ctx.moveTo(pt[0], pt[1]); });
      ctx.stroke();
      ctx.restore();
    }
  }

  function toBoardPoint(ev) {
    const canvas = containerEl.querySelector('#lousa-canvas');
    const { rect, base, ox, oy } = fitTransform(canvas);
    return [
      Math.round(((ev.clientX - rect.left - ox - view.tx) / (view.scale * base)) * 10) / 10,
      Math.round(((ev.clientY - rect.top - oy - view.ty) / (view.scale * base)) * 10) / 10,
      ev.pressure > 0 ? Math.round(ev.pressure * 100) / 100 : 0.5
    ];
  }

  function boardToScreen(x, y) {
    const canvas = containerEl.querySelector('#lousa-canvas');
    if (!canvas) return { left: 0, top: 0, scale: 1 };
    const { base, ox, oy } = fitTransform(canvas);
    return {
      left: ox + view.tx + x * view.scale * base,
      top: oy + view.ty + y * view.scale * base,
      scale: view.scale * base
    };
  }

  function distToSegment(p, a, b) {
    const dx = b[0] - a[0]; const dy = b[1] - a[1];
    const len2 = dx * dx + dy * dy || 1;
    let t = ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2;
    t = Math.max(0, Math.min(1, t));
    const x = a[0] + t * dx; const y = a[1] + t * dy;
    return Math.hypot(p[0] - x, p[1] - y);
  }

  function textAt(point) {
    return (board.texts || []).find((item) => {
      const lines = String(item.text || '').split('\n');
      const size = Number(item.size) || TEXT_SIZE;
      const width = Math.max(...lines.map((line) => line.length), 1) * size * 0.58;
      return point[0] >= item.x - 10 && point[0] <= item.x + width + 10
        && point[1] >= item.y - 10
        && point[1] <= item.y + lines.length * size * 1.25 + 10;
    }) || null;
  }

  function eraseAt(point) {
    const text = textAt(point);
    if (text) {
      board.texts = board.texts.filter((item) => item.id !== text.id);
      drawCanvas();
      scheduleSave();
      return true;
    }
    if (dockState.eraserMode === 'area') {
      const next = eraseStrokeByArea(board.strokes, { x: point[0], y: point[1] }, 22);
      const changed = next.length !== board.strokes.length
        || next.some((st, i) => st !== board.strokes[i]);
      if (changed) {
        board.strokes = next;
        drawCanvas();
        scheduleSave();
        return true;
      }
      return false;
    }
    const idx = board.strokes.findIndex((stroke) => strokeHitTest(
      { points: (stroke.points || []).map((pt) => ({ x: pt[0], y: pt[1] })) },
      { x: point[0], y: point[1] }, 22));
    if (idx >= 0) {
      board.strokes.splice(idx, 1);
      drawCanvas();
      scheduleSave();
      return true;
    }
    return false;
  }

  function commitEditingText() {
    if (!editingText) return;
    const value = String(editingText.value || '').trim();
    const current = editingText;
    editingText = null;
    if (current.id) {
      const item = (board.texts || []).find((entry) => entry.id === current.id);
      if (item && value && value !== item.text) {
        pushUndo();
        item.text = value;
        scheduleSave();
      } else if (item && !value) {
        pushUndo();
        board.texts = board.texts.filter((entry) => entry.id !== current.id);
        scheduleSave();
      }
    } else if (value) {
      pushUndo();
      board.texts = board.texts || [];
      board.texts.push({
        id: `text_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
        x: Math.round(current.x), y: Math.round(current.y),
        text: value, color: colorOf(), size: TEXT_SIZE
      });
      scheduleSave();
    }
  }

  async function insertIntoStudy() {
    commitEditingText();
    if (!board.strokes.length && !(board.texts || []).length) {
      onToast('Desenhe ou escreva algo na prancha antes de inserir no Editor de Texto.');
      return;
    }
    const png = exportBoardToPngDataUrl(board, bgCss(), inkCss());
    // Lista principal (IndexedDB), nunca o espelho leve: gravar a
    // partir dele apagaria imagens/versões dos outros estudos.
    const studies = await loadRichStudiesMerged();
    let doc = studies.find((s) => s.id === activeStudyId) || null;
    let created = false;
    if (!doc) {
      doc = createStudyDoc(board.title || 'Diagrama da Lousa');
      studies.unshift(doc);
      created = true;
    }
    const caption = board.refLabel ? `Lousa — ${board.refLabel}` : 'Lousa Caneta';
    doc.html = `${doc.html || ''}<figure style="margin:10px 0;"><img src="${png}" alt="${esc(board.title)}" loading="lazy" decoding="async" style="width:90%;max-width:100%;" /><figcaption>${esc(caption)}</figcaption></figure><p><br></p>`;
    doc.updatedAt = Date.now();
    saveRichStudies(studies);
    onToast(created
      ? `Prancha inserida no novo Estudo "${doc.title}".`
      : `Prancha inserida no Editor de Texto "${doc.title}".`);
    if (typeof onOpenResource === 'function') onOpenResource('study', doc.id);
  }

  function menuHtml() {
    if (!menuOpen) return '';
    return `
    <div id="lousa-menu" style="position:absolute;top:64px;right:14px;z-index:6;width:min(430px,calc(100% - 28px));
      max-height:calc(100% - 170px);overflow-y:auto;background:var(--bg-surface,#fff);color:var(--text-main,#17202b);
      border:1px solid var(--border,#d3dde8);border-radius:16px;padding:14px;box-shadow:0 12px 32px rgba(0,0,0,.22);">
      <div class="ev-row" style="align-items:center;">
        <input class="ev-input" id="lousa-title" type="text" value="${esc(board.title)}"
          aria-label="Título da prancha" style="flex:1;min-width:160px;">
      </div>
      <p class="ev-muted" style="margin:8px 0;">${board.refLabel ? `Vinculada a ${esc(board.refLabel)}` : 'Sem vínculo'}
        · ${(board.strokes || []).length} ${(board.strokes || []).length === 1 ? 'traço' : 'traços'} · ${(board.texts || []).length} ${(board.texts || []).length === 1 ? 'texto' : 'textos'}</p>
      <div class="ev-row">
        <button type="button" class="ev-chip" id="lousa-link">Vincular ${esc(formatReference(passage.book, passage.chapter, passage.verse))}</button>
        <button type="button" class="ev-chip${onlyPen ? ' is-active' : ''}" id="lousa-only-pen"
          aria-pressed="${onlyPen}">Só caneta</button>
      </div>
      <div class="ev-row" style="margin-top:8px;" role="group" aria-label="Fundo da prancha">
        ${BACKGROUNDS.map((b) => `<button type="button" class="ev-chip${board.background === b.id ? ' is-active' : ''}" data-lousa-bg="${b.id}">${b.label}</button>`).join('')}
      </div>
      <div class="ev-row" style="margin-top:10px;">
        <button type="button" class="ev-btn" id="lousa-new">Nova prancha</button>
        <button type="button" class="ev-btn" id="lousa-insert">Inserir no Editor de Texto</button>
      </div>
      ${deletedBoard ? `<div class="ev-note" style="margin-top:8px;">Prancha "${esc(deletedBoard.title)}" excluída.
        <button type="button" class="ev-chip" id="lousa-undelete">Desfazer</button></div>` : ''}
      <h3 style="margin:14px 0 6px;font-size:15px;">Pranchas salvas (${boards.length})</h3>
      ${loadError ? renderStatusBox({ kind: 'error', title: 'Não foi possível ler as pranchas', message: loadError, copyableDetail: loadError })
        : boards.length ? boards.map((b) => `
        <div class="ev-row" style="align-items:center;justify-content:space-between;padding:6px 0;border-bottom:1px solid var(--border);">
          <span><strong>${esc(b.title)}</strong>
            <span class="ev-muted">${b.refLabel ? ` · ${esc(b.refLabel)}` : ''} · ${(b.strokes || []).length} ${(b.strokes || []).length === 1 ? 'traço' : 'traços'} ·
            ${new Date(b.updatedAt).toLocaleString('pt-BR')}</span></span>
          <span class="ev-row">
            <button type="button" class="ev-chip" data-lousa-open="${esc(b.id)}">Abrir</button>
            <button type="button" class="ev-chip" data-lousa-delete="${esc(b.id)}">Excluir</button>
          </span>
        </div>`).join('')
        : '<p class="ev-muted">Nenhuma prancha salva ainda. Desenhe: o salvamento é automático.</p>'}
    </div>`;
  }

  function editingTextHtml() {
    if (!editingText) return '';
    const pos = boardToScreen(editingText.x, editingText.y);
    const fontPx = Math.max(15, TEXT_SIZE * pos.scale);
    return `
    <div style="position:absolute;left:${Math.max(8, pos.left - 12)}px;top:${Math.max(56, pos.top - 12)}px;z-index:7;
      background:rgba(255,255,255,.94);border:2px dashed #174a7c;border-radius:10px;padding:8px 10px;
      box-shadow:0 4px 14px rgba(23,32,43,.14);max-width:calc(100% - 24px);">
      <span aria-hidden="true" style="position:absolute;left:-8px;top:-8px;width:14px;height:14px;border-radius:50%;background:#fff;border:2.5px solid #174a7c;"></span>
      <span aria-hidden="true" style="position:absolute;right:-8px;top:-8px;width:14px;height:14px;border-radius:50%;background:#fff;border:2.5px solid #174a7c;"></span>
      <span aria-hidden="true" style="position:absolute;left:-8px;bottom:-8px;width:14px;height:14px;border-radius:50%;background:#fff;border:2.5px solid #174a7c;"></span>
      <span aria-hidden="true" style="position:absolute;right:-8px;bottom:-8px;width:14px;height:14px;border-radius:50%;background:#fff;border:2.5px solid #174a7c;"></span>
      <textarea id="lousa-text-input" rows="2" aria-label="Texto digitado na prancha"
        placeholder="Escreva aqui…"
        style="border:0;outline:0;background:transparent;resize:both;min-width:min(320px,70vw);
          font:600 ${fontPx.toFixed(1)}px system-ui,sans-serif;color:#17202b;">${esc(editingText.value)}</textarea>
      <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:4px;">
        ${editingText.id ? '<button type="button" class="ev-chip" id="lousa-text-delete">Excluir texto</button>' : ''}
        <button type="button" class="ev-chip is-active" id="lousa-text-ok">Pronto</button>
      </div>
    </div>`;
  }

  function render() {
    if (destroyed) return;
    if (dock) { dock.destroy(); dock = null; }
    if (laser) { laser.destroy(); laser = null; }
    const tool = toolOf();
    containerEl.innerHTML = `
    <div style="position:relative;width:100%;height:100%;min-height:560px;overflow:hidden;
      background:var(--bg-surface,#fff);">
      <canvas id="lousa-canvas" aria-label="Prancha de desenho da Lousa Caneta"
        style="position:absolute;inset:0;width:100%;height:100%;display:block;touch-action:none;"></canvas>
      <div style="position:absolute;top:14px;left:16px;right:16px;z-index:5;display:flex;
        align-items:center;justify-content:space-between;gap:10px;pointer-events:none;">
        <span style="pointer-events:auto;background:var(--bg-surface,#fff);color:var(--text-main,#17202b);
          border:1.5px solid var(--border,#c3d0de);border-radius:999px;padding:11px 14px;font-size:14px;font-weight:700;
          max-width:62%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">
          ${esc(board.title)}${board.refLabel ? ` · ${esc(board.refLabel)}` : ''}</span>
        <span style="display:flex;gap:8px;pointer-events:auto;align-items:center;">
          <button type="button" id="lousa-text-mode" aria-pressed="${textMode}"
            title="Texto digitado: tocar na prancha e escrever onde tocou"
            style="height:44px;border-radius:999px;padding:0 14px;border:1.5px solid var(--border,#c3d0de);
            background:${textMode ? '#174a7c' : 'var(--bg-surface,#fff)'};color:${textMode ? '#fff' : 'var(--text-main,#17202b)'};
            font-weight:800;cursor:pointer;">T Texto</button>
          <button type="button" id="lousa-save" title="Salvar a prancha"
            style="height:44px;border-radius:999px;padding:0 14px;border:1.5px solid var(--border,#c3d0de);
            background:var(--bg-surface,#fff);color:var(--text-main,#17202b);font-weight:700;cursor:pointer;">Salvar</button>
          <button type="button" id="lousa-undo" aria-label="Desfazer" ${undoStack.length ? '' : 'disabled'}
            style="width:44px;height:44px;border-radius:50%;border:1.5px solid var(--border,#c3d0de);
            background:var(--bg-surface,#fff);color:var(--text-main,#17202b);display:grid;place-items:center;">${undoIcon(false)}</button>
          <button type="button" id="lousa-redo" aria-label="Refazer" ${redoStack.length ? '' : 'disabled'}
            style="width:44px;height:44px;border-radius:50%;border:1.5px solid var(--border,#c3d0de);
            background:var(--bg-surface,#fff);color:var(--text-main,#17202b);display:grid;place-items:center;">${undoIcon(true)}</button>
          <button type="button" id="lousa-menu-btn" aria-label="Menu da lousa" aria-expanded="${menuOpen}"
            style="width:44px;height:44px;border-radius:50%;border:1.5px solid var(--border,#c3d0de);
            background:var(--bg-surface,#fff);color:var(--text-main,#17202b);font-size:20px;font-weight:700;">⋮</button>
        </span>
      </div>
      ${tool === 'text' && !editingText ? `<span style="position:absolute;left:16px;bottom:118px;z-index:5;
        font-size:13px;font-weight:700;color:#174a7c;background:#e8f0f8;border-radius:999px;padding:5px 11px;">
        Texto digitado: toque na prancha e escreva onde tocou</span>` : ''}
      ${editingTextHtml()}
      ${menuHtml()}
      ${selection && (selection.strokeIds.size || selection.textIds.size) ? `
      <div style="position:absolute;top:64px;left:16px;z-index:6;display:flex;gap:8px;align-items:center;
        background:var(--bg-surface,#fff);border:1.5px solid var(--border,#c3d0de);border-radius:999px;padding:6px 10px;">
        <span style="font-size:13px;font-weight:700;">${selection.strokeIds.size + selection.textIds.size} ${selection.strokeIds.size + selection.textIds.size === 1 ? 'selecionado' : 'selecionados'}</span>
        <button type="button" class="ev-chip" id="lousa-sel-recolor">Recolorir</button>
        <button type="button" class="ev-chip" id="lousa-sel-delete">Apagar</button>
        <button type="button" class="ev-chip" id="lousa-sel-clear">Limpar seleção</button>
      </div>` : ''}
      <canvas id="lousa-laser" aria-hidden="true"
        style="position:absolute;inset:0;width:100%;height:100%;display:block;pointer-events:none;z-index:4;"></canvas>
      <div id="lousa-dock-host" style="position:absolute;inset:0;z-index:6;pointer-events:none;"></div>
    </div>`;
    bind();
    const dockHost = containerEl.querySelector('#lousa-dock-host');
    if (dockHost) {
      dock = mountStylusDock({
        hostEl: dockHost,
        context: 'lousa',
        initialState: { ...dockState },
        onStateChange: (next) => {
          dockState = { ...dockState, ...next };
          if (textMode) { textMode = false; render(); }
        }
      });
      dock.setHwEraserHeld(hwEraserHeld);
      const dockEl = dockHost.querySelector('.gb-dock');
      if (dockEl) dockEl.style.pointerEvents = 'auto';
    }
    const laserCanvas = containerEl.querySelector('#lousa-laser');
    if (laserCanvas) {
      const r = laserCanvas.getBoundingClientRect();
      laserCanvas.width = Math.max(300, Math.round(r.width));
      laserCanvas.height = Math.max(300, Math.round(r.height));
      laser = createLaserOverlay(laserCanvas);
    }
    drawCanvas();
    const input = containerEl.querySelector('#lousa-text-input');
    if (input) {
      input.focus();
      input.setSelectionRange(input.value.length, input.value.length);
    }
  }

  function bind() {
    containerEl.querySelector('#lousa-menu-btn')?.addEventListener('click', () => {
      commitEditingText();
      menuOpen = !menuOpen;
      render();
    });
    const titleEl = containerEl.querySelector('#lousa-title');
    titleEl?.addEventListener('change', () => {
      board.title = titleEl.value.trim() || 'Prancha sem título';
      scheduleSave(); render();
    });
    containerEl.querySelector('#lousa-link')?.addEventListener('click', () => {
      board.refKey = `${passage.book}:${passage.chapter}:${passage.verse}`;
      board.refLabel = formatReference(passage.book, passage.chapter, passage.verse);
      scheduleSave(); render();
      onToast(`Prancha vinculada a ${board.refLabel}.`);
    });
    containerEl.querySelector('#lousa-text-mode')?.addEventListener('click', () => {
      commitEditingText();
      textMode = !textMode;
      menuOpen = false;
      render();
    });
    containerEl.querySelector('#lousa-sel-clear')?.addEventListener('click', () => { selection = null; render(); });
    containerEl.querySelector('#lousa-sel-delete')?.addEventListener('click', () => {
      if (!selection) return;
      pushUndo();
      board.strokes = board.strokes.filter((st) => !selection.strokeIds.has(st.id));
      board.texts = (board.texts || []).filter((t) => !selection.textIds.has(t.id));
      selection = null;
      scheduleSave(); render();
    });
    containerEl.querySelector('#lousa-sel-recolor')?.addEventListener('click', () => {
      if (!selection) return;
      pushUndo();
      board.strokes.forEach((st) => {
        if (selection.strokeIds.has(st.id)) { st.hex = dockState.color; st.color = dockState.color; }
      });
      (board.texts || []).forEach((t) => {
        if (selection.textIds.has(t.id)) t.color = dockState.color;
      });
      scheduleSave(); render();
    });
    containerEl.querySelectorAll('[data-lousa-bg]').forEach((btn) =>
      btn.addEventListener('click', () => { board.background = btn.getAttribute('data-lousa-bg'); scheduleSave(); render(); }));
    containerEl.querySelector('#lousa-only-pen')?.addEventListener('click', () => { onlyPen = !onlyPen; render(); });
    containerEl.querySelector('#lousa-undo')?.addEventListener('click', () => {
      if (!undoStack.length) return;
      commitEditingText();
      redoStack.push(snapshot());
      restoreSnapshot(undoStack.pop());
      scheduleSave(); render();
    });
    containerEl.querySelector('#lousa-redo')?.addEventListener('click', () => {
      if (!redoStack.length) return;
      commitEditingText();
      undoStack.push(snapshot());
      restoreSnapshot(redoStack.pop());
      scheduleSave(); render();
    });
    containerEl.querySelector('#lousa-new')?.addEventListener('click', () => {
      commitEditingText();
      board = newStylusBoard({
        refKey: `${passage.book}:${passage.chapter}:${passage.verse}`,
        refLabel: formatReference(passage.book, passage.chapter, passage.verse)
      });
      undoStack = []; redoStack = []; view = { scale: 1, tx: 0, ty: 0 };
      menuOpen = false;
      render();
    });
    containerEl.querySelector('#lousa-save')?.addEventListener('click', async () => {
      commitEditingText();
      try {
        board = await saveStylusBoard(board);
        pendingSaveBoardId = '';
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
        commitEditingText();
        board = JSON.parse(JSON.stringify(found));
        board.texts = board.texts || [];
        undoStack = []; redoStack = []; view = { scale: 1, tx: 0, ty: 0 };
        menuOpen = false;
        render();
      }));
    containerEl.querySelectorAll('[data-lousa-delete]').forEach((btn) =>
      btn.addEventListener('click', async () => {
        const found = boards.find((b) => b.id === btn.getAttribute('data-lousa-delete'));
        if (!found) return;
        if (!window.confirm(`Excluir a prancha "${found.title}"?`)) return;
        deletedBoard = JSON.parse(JSON.stringify(found));
        const wasOpen = board.id === found.id;
        if (wasOpen) {
          // Cancela a gravação agendada da prancha excluída: sem isso o
          // próximo traço (ou o timer) a ressuscitava.
          clearTimeout(saveTimer);
          pendingSaveBoardId = '';
          editingText = null;
        }
        await deleteStylusBoard(found.id).catch(() => {});
        await refreshBoards(false);
        if (wasOpen) {
          board = boards.length
            ? { ...JSON.parse(JSON.stringify(boards[0])), texts: boards[0].texts || [] }
            : newStylusBoard({
              refKey: `${passage.book}:${passage.chapter}:${passage.verse}`,
              refLabel: formatReference(passage.book, passage.chapter, passage.verse)
            });
          undoStack = []; redoStack = []; view = { scale: 1, tx: 0, ty: 0 };
        }
        render();
        clearTimeout(deletedTimer);
        deletedTimer = setTimeout(() => { deletedBoard = null; if (!destroyed) render(); }, 5000);
      }));
    const textInput = containerEl.querySelector('#lousa-text-input');
    textInput?.addEventListener('input', () => {
      if (editingText) editingText.value = textInput.value;
    });
    containerEl.querySelector('#lousa-text-ok')?.addEventListener('click', () => {
      commitEditingText();
      render();
    });
    containerEl.querySelector('#lousa-text-delete')?.addEventListener('click', () => {
      if (editingText) editingText.value = '';
      commitEditingText();
      render();
    });

    const canvas = containerEl.querySelector('#lousa-canvas');
    if (!canvas) return;
    let drawing = null;
    const pointers = new Map();
    let pinch = null;
    let shapeTimer = 0;
    const effectiveTool = (ev) => {
      if (ev && ev.pointerType === 'pen' && isStylusEraserHeld(ev)) return 'eraser';
      if (hwEraserHeld) return 'eraser';
      return toolOf();
    };
    const eraseGesture = (point, sess) => {
      const before = snapshot();
      if (eraseAt(point) && !sess.undoPushed) {
        undoStack.push(before);
        if (undoStack.length > 40) undoStack.shift();
        redoStack = [];
        sess.undoPushed = true;
      }
    };
    const ptsOf = (st) => (st.points || []).map((pt) => ({ x: pt[0], y: pt[1] }));

    canvas.addEventListener('pointerdown', (ev) => {
      pointers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
      if (pointers.size === 2) {
        drawing = null;
        lassoPoints = null;
        const [a, b] = Array.from(pointers.values());
        pinch = { dist: Math.hypot(a.x - b.x, a.y - b.y),
          cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2, view: { ...view } };
        return;
      }
      const isPen = ev.pointerType === 'pen';
      if (isPen) lastPenAt = Date.now();
      const tool = effectiveTool(ev);
      if (!isPen && ev.pointerType === 'touch' && tool !== 'text'
          && (onlyPen || Date.now() - lastPenAt < 600)) return;
      ev.preventDefault();
      menuOpen = false;
      const point = toBoardPoint(ev);
      if (tool === 'text') {
        commitEditingText();
        const existing = textAt(point);
        editingText = existing
          ? { id: existing.id, x: existing.x, y: existing.y, value: existing.text }
          : { id: null, x: point[0], y: point[1], value: '' };
        render();
        return;
      }
      try { canvas.setPointerCapture(ev.pointerId); } catch (err) { /* sem captura */ }
      if (tool === 'laser') {
        drawing = { laser: true };
        const r = canvas.getBoundingClientRect();
        if (laser) laser.addPoint(ev.clientX - r.left, ev.clientY - r.top);
        return;
      }
      if (tool === 'eraser') {
        drawing = { erasing: true, undoPushed: false };
        eraseGesture(point, drawing);
        return;
      }
      if (tool === 'tape') {
        const hit = board.strokes.find((st) => st.tool === 'tape'
          && strokeHitTest({ points: ptsOf(st) }, { x: point[0], y: point[1] }, 26));
        if (hit) {
          pushUndo();
          hit.revealed = !hit.revealed;
          scheduleSave();
          drawCanvas();
          drawing = { noop: true };
          return;
        }
      }
      if (tool === 'lasso') {
        if (selection && (selection.strokeIds.size || selection.textIds.size)) {
          const inside = board.strokes.some((st) => selection.strokeIds.has(st.id)
            && strokeHitTest({ points: ptsOf(st) }, { x: point[0], y: point[1] }, 30));
          if (inside) {
            pushUndo();
            drawing = { movingSelection: true, last: point };
            return;
          }
        }
        lassoPoints = [point];
        drawing = { lasso: true };
        return;
      }
      pushUndo();
      drawing = {
        id: `stroke_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
        color: dockState.color, hex: dockState.color,
        width: Math.round(dockState.size * 3.3 * 10) / 10,
        widthMm: dockState.size, tool, points: [point]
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
      if (!drawing) {
        if (ev.pointerType === 'pen') {
          const held = isStylusEraserHeld(ev);
          if (held !== hwEraserHeld) {
            hwEraserHeld = held;
            if (dock) dock.setHwEraserHeld(held);
          }
        }
        return;
      }
      ev.preventDefault();
      const point = toBoardPoint(ev);
      if (drawing.laser) {
        const r = canvas.getBoundingClientRect();
        if (laser) laser.addPoint(ev.clientX - r.left, ev.clientY - r.top);
        return;
      }
      if (drawing.noop) return;
      const heldNow = ev.pointerType === 'pen' && isStylusEraserHeld(ev);
      if (heldNow && !drawing.erasing) {
        clearTimeout(shapeTimer);
        drawing = { erasing: true, fromHold: true, undoPushed: false };
      } else if (!heldNow && drawing.erasing && drawing.fromHold) {
        drawing = { noop: true };
        return;
      }
      if (drawing.erasing) { eraseGesture(point, drawing); return; }
      if (drawing.lasso) { lassoPoints.push(point); drawCanvas(); return; }
      if (drawing.movingSelection) {
        const dx = point[0] - drawing.last[0];
        const dy = point[1] - drawing.last[1];
        drawing.last = point;
        board.strokes.forEach((st) => {
          if (selection.strokeIds.has(st.id)) {
            st.points = (st.points || []).map((pt) => [pt[0] + dx, pt[1] + dy, pt[2]]);
          }
        });
        (board.texts || []).forEach((t) => {
          if (selection.textIds.has(t.id)) { t.x += dx; t.y += dy; }
        });
        drawCanvas();
        return;
      }
      const last = drawing.points[drawing.points.length - 1];
      if (Math.hypot(point[0] - last[0], point[1] - last[1]) < 2) return;
      drawing.points.push(point);
      drawCanvas();
      if (drawing.tool === 'precision') {
        clearTimeout(shapeTimer);
        const sess = drawing;
        shapeTimer = setTimeout(() => {
          if (drawing !== sess) return;
          const shape = detectAutoShape(ptsOf(sess), dockState.precisionMode);
          if (shape) { sess.shape = shape; drawCanvas(); }
        }, 380);
      }
    });
    const endPointer = (ev) => {
      pointers.delete(ev.pointerId);
      if (pointers.size < 2) pinch = null;
      clearTimeout(shapeTimer);
      if (!drawing) return;
      const sess = drawing;
      drawing = null;
      if (sess.lasso && lassoPoints && lassoPoints.length > 2) {
        const poly = lassoPoints.map((pt) => ({ x: pt[0], y: pt[1] }));
        const strokes = selectItemsInLasso(poly, board.strokes,
          (st) => strokeBounds({ points: ptsOf(st) }));
        const texts = selectItemsInLasso(poly, board.texts || [],
          (t) => ({ x: t.x, y: t.y, w: 200, h: (Number(t.size) || TEXT_SIZE) * 1.4 }));
        selection = {
          strokeIds: new Set(strokes.map((st) => st.id)),
          textIds: new Set(texts.map((t) => t.id))
        };
        lassoPoints = null;
        render();
        return;
      }
      lassoPoints = null;
      if (sess.tool === 'precision' && !sess.shape) {
        const shape = detectAutoShape(ptsOf(sess), dockState.precisionMode);
        if (shape) sess.shape = shape;
      }
      if (!sess.laser && !sess.noop) scheduleSave();
      drawCanvas();
      const undoBtn = containerEl.querySelector('#lousa-undo');
      const redoBtn = containerEl.querySelector('#lousa-redo');
      if (undoBtn) undoBtn.disabled = !undoStack.length;
      if (redoBtn) redoBtn.disabled = !redoStack.length;
    };
    canvas.addEventListener('pointerup', endPointer);
    canvas.addEventListener('pointercancel', endPointer);
  }

  const unsubHold = subscribeStylusEraserHold((held) => {
    hwEraserHeld = held;
    if (dock) dock.setHwEraserHeld(held);
  });
  const unpreventMenu = preventStylusContextMenu(containerEl);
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
      unsubHold();
      unpreventMenu();
      if (dock) { dock.destroy(); dock = null; }
      if (laser) { laser.destroy(); laser = null; }
      commitEditingText();
      clearTimeout(deletedTimer);
      clearTimeout(saveTimer);
      // Flush da alteração pendente: trocar de aba logo após desenhar
      // não pode perder o último traço/texto.
      if (pendingSaveBoardId && pendingSaveBoardId === board.id) {
        pendingSaveBoardId = '';
        saveStylusBoard(board).catch(() => {});
      }
    }
  };
}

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
  STYLUS_COLORS, newStylusBoard, listStylusBoards, saveStylusBoard,
  deleteStylusBoard, drawStylusBoard, exportBoardToPngDataUrl
} from '../formats/stylus-canvas-store.js';
import { formatReference } from '../core/canon.js';
import {
  ensureEvidenceUiStyles, escapeEvidenceHtml as esc, renderStatusBox
} from './evidence-ui.js';
import {
  loadRichStudiesMerged, saveRichStudies, createStudyDoc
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
const TEXT_SIZE = 30;

function toolIcon(id, active) {
  const stroke = active ? '#ffffff' : '#cbd5e1';
  if (id === 'pen') {
    return `<svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="${stroke}" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M17 3.5 20.5 7 9 18.5H5.5V15Z"/><path d="m14.5 6 3.5 3.5"/></svg>`;
  }
  if (id === 'text') {
    return `<svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="${stroke}" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 5.5h16M12 5.5V19M9 19h6"/></svg>`;
  }
  // Borracha D4: borracha sobre o traço que some (tracejado).
  return `<svg width="42" height="36" viewBox="0 0 28 24" fill="none" stroke="${stroke}" stroke-width="1.9" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><path d="M2.5 19c4-3 7 2 10.5-.5"/><path d="M15.5 17.5c2.5-1.5 4 .5 6-.5" stroke-dasharray="2.5 2.5"/><path d="M14.5 2.5 22.5 9 16 15.5h-6L6.5 12Z"/></svg>`;
}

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
  let tool = 'pen'; // pen | text | eraser (sem marca-texto: D4)
  let color = 'ink';
  let widthId = 'media';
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
    if (canvas.width !== w * dpr || canvas.height !== h * dpr) {
      canvas.width = w * dpr;
      canvas.height = h * dpr;
    }
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = bgCss();
    ctx.fillRect(0, 0, w, h);
    ctx.translate(ox + view.tx, oy + view.ty);
    ctx.scale(view.scale * base, view.scale * base);
    drawStylusBoard(ctx, board, { bg: bgCss(), ink: inkCss() });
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
        text: value, color, size: TEXT_SIZE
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
    doc.html = `${doc.html || ''}<figure style="margin:10px 0;"><img src="${png}" alt="${esc(board.title)}" style="width:90%;max-width:100%;" /><figcaption>${esc(caption)}</figcaption></figure><p><br></p>`;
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
        · ${(board.strokes || []).length} traço(s) · ${(board.texts || []).length} texto(s)</p>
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
            <span class="ev-muted">${b.refLabel ? ` · ${esc(b.refLabel)}` : ''} · ${(b.strokes || []).length} traço(s) ·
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
    const width = WIDTHS.find((w) => w.id === widthId) || WIDTHS[1];
    const tools = [['pen', 'Caneta'], ['text', 'Texto'], ['eraser', 'Borracha']];
    containerEl.innerHTML = `
    <div style="position:relative;width:100%;height:100%;min-height:560px;overflow:hidden;
      background:var(--bg-surface,#fff);">
      <canvas id="lousa-canvas" aria-label="Prancha de desenho da Lousa Caneta"
        style="position:absolute;inset:0;width:100%;height:100%;display:block;touch-action:none;"></canvas>
      <div style="position:absolute;top:14px;left:16px;right:16px;z-index:5;display:flex;
        align-items:center;justify-content:space-between;gap:10px;pointer-events:none;">
        <span style="pointer-events:auto;background:var(--bg-surface,#fff);color:var(--text-main,#17202b);
          border:1.5px solid var(--border,#c3d0de);border-radius:999px;padding:7px 14px;font-size:14px;font-weight:700;
          max-width:62%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">
          ${esc(board.title)}${board.refLabel ? ` · ${esc(board.refLabel)}` : ''}</span>
        <span style="display:flex;gap:8px;pointer-events:auto;">
          <button type="button" id="lousa-undo" aria-label="Desfazer" ${undoStack.length ? '' : 'disabled'}
            style="width:40px;height:40px;border-radius:50%;border:1.5px solid var(--border,#c3d0de);
            background:var(--bg-surface,#fff);color:var(--text-main,#17202b);display:grid;place-items:center;">${undoIcon(false)}</button>
          <button type="button" id="lousa-redo" aria-label="Refazer" ${redoStack.length ? '' : 'disabled'}
            style="width:40px;height:40px;border-radius:50%;border:1.5px solid var(--border,#c3d0de);
            background:var(--bg-surface,#fff);color:var(--text-main,#17202b);display:grid;place-items:center;">${undoIcon(true)}</button>
          <button type="button" id="lousa-menu-btn" aria-label="Menu da lousa" aria-expanded="${menuOpen}"
            style="width:40px;height:40px;border-radius:50%;border:1.5px solid var(--border,#c3d0de);
            background:var(--bg-surface,#fff);color:var(--text-main,#17202b);font-size:20px;font-weight:700;">⋮</button>
        </span>
      </div>
      ${tool === 'text' && !editingText ? `<span style="position:absolute;left:16px;bottom:118px;z-index:5;
        font-size:13px;font-weight:700;color:#174a7c;background:#e8f0f8;border-radius:999px;padding:5px 11px;">
        Texto digitado: toque na prancha e escreva onde tocou</span>` : ''}
      ${editingTextHtml()}
      ${menuHtml()}
      <div role="toolbar" aria-label="Ferramentas da lousa"
        style="position:absolute;bottom:16px;left:50%;transform:translateX(-50%);z-index:6;
        display:flex;align-items:center;gap:13px;background:#17202b;border-radius:999px;
        padding:9px 16px;box-shadow:0 8px 24px rgba(0,0,0,.25);max-width:calc(100% - 20px);
        overflow-x:auto;">
        ${tools.map(([id, label]) => `
          <button type="button" data-lousa-tool="${id}" aria-pressed="${tool === id}"
            style="display:flex;flex-direction:column;align-items:center;gap:2px;border:0;
            background:${tool === id ? 'rgba(255,255,255,.16)' : 'transparent'};border-radius:14px;padding:4px 2px;
            color:${tool === id ? '#ffffff' : '#cbd5e1'};font-size:11px;font-weight:700;min-width:60px;cursor:pointer;">
            ${toolIcon(id, tool === id)}<span>${label}</span></button>`).join('')}
        <span aria-hidden="true" style="width:1px;height:34px;background:#475569;flex:0 0 auto;"></span>
        ${STYLUS_COLORS.map((c) => `
          <button type="button" data-lousa-color="${c.id}" title="${esc(c.label)}" aria-label="Cor ${esc(c.label)}"
            style="width:28px;height:28px;flex:0 0 auto;border-radius:50%;cursor:pointer;
            border:3px solid #fff;background:${c.css || '#17202b'};
            box-shadow:0 0 0 ${color === c.id ? '3px #7fb2e0' : '1.5px #c3d0de'};"></button>`).join('')}
        <span aria-hidden="true" style="width:1px;height:34px;background:#475569;flex:0 0 auto;"></span>
        <button type="button" id="lousa-width" aria-label="Espessura da caneta: ${esc(width.label)}"
          style="background:none;border:0;color:#fff;font-weight:700;font-size:15px;cursor:pointer;">${esc(width.label)}</button>
        <button type="button" id="lousa-save"
          style="background:none;border:0;color:#fff;font-weight:700;font-size:15px;cursor:pointer;">Salvar</button>
      </div>
    </div>`;
    bind();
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
    containerEl.querySelectorAll('[data-lousa-tool]').forEach((btn) =>
      btn.addEventListener('click', () => {
        commitEditingText();
        tool = btn.getAttribute('data-lousa-tool');
        menuOpen = false;
        render();
      }));
    containerEl.querySelectorAll('[data-lousa-color]').forEach((btn) =>
      btn.addEventListener('click', () => {
        color = btn.getAttribute('data-lousa-color');
        if (tool === 'eraser') tool = 'pen';
        render();
      }));
    containerEl.querySelector('#lousa-width')?.addEventListener('click', () => {
      const idx = WIDTHS.findIndex((w) => w.id === widthId);
      widthId = WIDTHS[(idx + 1) % WIDTHS.length].id;
      render();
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
      // Rejeição de palma: dedo logo depois da caneta, ou modo Só caneta
      // (o Texto digitado aceita dedo: é toque para posicionar).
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
      if (tool === 'eraser') {
        pushUndo();
        if (!eraseAt(point)) undoStack.pop();
        drawing = { erasing: true };
        return;
      }
      pushUndo();
      const width = (WIDTHS.find((w) => w.id === widthId) || WIDTHS[1]).value;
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
      // Sem render() completo ao fim do traço (flicker + palma zerada):
      // só redesenha o canvas e atualiza Desfazer/Refazer.
      drawCanvas();
      const undoBtn = containerEl.querySelector('#lousa-undo');
      const redoBtn = containerEl.querySelector('#lousa-redo');
      if (undoBtn) undoBtn.disabled = !undoStack.length;
      if (redoBtn) redoBtn.disabled = !redoStack.length;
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

/**
 * Estudo → Mural Visual (Fase 3, lote F3-9, 19/12/2026): quadro
 * amplo 3200×2200 com cartões reais arrastáveis (versículo na versão
 * de comparação escolhida, palavra do Texto Original, nota, lugar do
 * Mapa), caneta stylus com rejeição de palma, seta, borracha por
 * traço, zoom 40%–200% e pan. Aplicação irmã da Lousa Caneta — o
 * layout D4 aprovado dela não é tocado. Murais em IndexedDB próprio
 * (study-mural-store.js) + backup consolidado; abrir versículo/lugar
 * segue a regra do painel, sem popup.
 */
import {
  MURAL_WIDTH, MURAL_HEIGHT, MURAL_COLORS, muralColorCss, newMuralId,
  newStudyMural, listStudyMurals, saveStudyMural, deleteStudyMural,
  exportMuralToPngDataUrl
} from '../formats/study-mural-store.js';
import { formatReference } from '../core/canon.js';
import {
  ensureEvidenceUiStyles, escapeEvidenceHtml as esc, renderStatusBox
} from './evidence-ui.js';
import {
  renderComparisonBibleSelectHtml, bindComparisonBibleSelect,
  getSelectedComparisonBiblePath, getComparisonBibleLabel, readVersePlainText
} from './comparison-version-picker.js';
import {
  ensureBiblePlacesLoaded, searchKnownPlaces, getBiblePlacesLoadError
} from '../formats/map-gazetteer.js';
import {
  loadRichStudiesMerged, saveRichStudies, createStudyDoc
} from './word-editor/word-io.js';
import { mountStylusDock } from './stylus-dock-component.js';
import {
  isStylusEraserHeld, subscribeStylusEraserHold, preventStylusContextMenu
} from './stylus-hardware-buttons.js';
import {
  createLaserOverlay, detectAutoShape, selectItemsInLasso,
  eraseStrokeByArea, strokeHitTest, strokeBounds, drawRichStroke
} from './stylus-stroke-renderer.js';

const BACKGROUNDS = [
  { id: 'dots', label: 'Pontilhado' },
  { id: 'grid', label: 'Grade' },
  { id: 'blank', label: 'Liso' }
];
const KIND_LABEL = {
  versiculo: 'Versículo', original: 'Texto Original', nota: 'Nota', lugar: 'Lugar'
};

export function mountExegesisMuralView({
  containerEl, book = 1, chapter = 1, verse = 1,
  activeStudyId = '', sharedToken = null,
  onNavigateVerse = null, onOpenResource = null, onToast = () => {}
} = {}) {
  if (!containerEl) return { destroy() {} };
  ensureEvidenceUiStyles();
  let destroyed = false;
  let passage = { book, chapter, verse };
  let mural = newStudyMural({
    refKey: `${book}:${chapter}:${verse}`,
    refLabel: formatReference(book, chapter, verse)
  });
  let murals = [];
  let loadError = '';
  // Barra unificada CAN-4; Mover/+ Cartão/Zoom ficam no topo.
  let moveMode = true;
  let dockState = { tool: 'pen', color: '#1457d9', size: 1.2, eraserMode: 'stroke', precisionMode: 'shape' };
  let dock = null;
  let laser = null;
  let selection = null;
  let lassoPoints = null;
  let hwEraserHeld = false;
  const toolOf = () => (moveMode ? 'mover' : dockState.tool);
  let onlyPen = false;
  let panel = ''; // '' | 'menu' | 'cartao'
  let cardKind = 'versiculo';
  let noteColor = 'verde';
  let placeQuery = '';
  let placeResults = [];
  let placeMessage = '';
  let verseMessage = '';
  let confirmDeleteId = '';
  let undoStack = [];
  let redoStack = [];
  let view = { scale: 0.5, tx: 24, ty: 24 };
  let viewInitialized = false;
  let saveTimer = 0;
  let dirty = false;
  let lastPenAt = 0;
  let gesture = null;
  const pointers = new Map();

  const themeVar = (name, fallback) => getComputedStyle(document.documentElement)
    .getPropertyValue(name).trim() || fallback;
  const inkCss = () => themeVar('--text-main', '#1f2328');
  const bgCss = () => themeVar('--bg-surface', themeVar('--bg-app', '#ffffff'));

  function snapshot() {
    return JSON.stringify({
      cards: mural.cards, strokes: mural.strokes, arrows: mural.arrows
    });
  }
  function pushUndo() {
    undoStack.push(snapshot());
    if (undoStack.length > 40) undoStack.shift();
    redoStack = [];
  }
  function restoreSnapshot(raw) {
    const parsed = JSON.parse(raw);
    mural.cards = parsed.cards || [];
    mural.strokes = parsed.strokes || [];
    mural.arrows = parsed.arrows || [];
  }

  function scheduleSave() {
    dirty = true;
    clearTimeout(saveTimer);
    const target = mural;
    saveTimer = setTimeout(async () => {
      try {
        const saved = await saveStudyMural(target);
        if (mural.id === target.id) mural = { ...saved, cards: mural.cards, strokes: mural.strokes, arrows: mural.arrows, title: mural.title, background: mural.background, refKey: mural.refKey, refLabel: mural.refLabel };
        dirty = false;
        await refreshMurals(false);
      } catch (err) {
        onToast('Não foi possível salvar o mural. Toque em Salvar no menu para tentar de novo.');
      }
    }, 500);
  }

  async function refreshMurals(rerender = true) {
    try {
      murals = await listStudyMurals();
      loadError = '';
    } catch (err) {
      loadError = err && err.message ? err.message : 'Erro ao ler os murais salvos.';
      murals = [];
    }
    if (rerender && !destroyed) render();
  }

  function wrapEl() { return containerEl.querySelector('#mural-wrap'); }
  function stageEl() { return containerEl.querySelector('#mural-stage'); }

  function applyView() {
    const stage = stageEl();
    if (stage) {
      stage.style.transform = `translate(${view.tx}px, ${view.ty}px) scale(${view.scale})`;
    }
    const zoomEl = containerEl.querySelector('#mural-zoom-label');
    if (zoomEl) zoomEl.textContent = `${Math.round(view.scale * 100)}%`;
  }

  function initView() {
    const wrap = wrapEl();
    if (!wrap || viewInitialized) return;
    const rect = wrap.getBoundingClientRect();
    if (rect.width < 50) return;
    view.scale = Math.max(0.4, Math.min(1, rect.width / 2000));
    view.tx = 24;
    view.ty = 24;
    viewInitialized = true;
    applyView();
  }

  function fitContent() {
    const wrap = wrapEl();
    if (!wrap) return;
    const rect = wrap.getBoundingClientRect();
    let minX = MURAL_WIDTH; let minY = MURAL_HEIGHT; let maxX = 0; let maxY = 0;
    const grow = (x, y) => {
      minX = Math.min(minX, x); minY = Math.min(minY, y);
      maxX = Math.max(maxX, x); maxY = Math.max(maxY, y);
    };
    mural.cards.forEach((c) => { grow(c.x, c.y); grow(c.x + c.w, c.y + 260); });
    mural.strokes.forEach((s) => s.points.forEach((p) => grow(p[0], p[1])));
    mural.arrows.forEach((a) => { grow(a.fromX, a.fromY); grow(a.toX, a.toY); });
    if (maxX <= 0) { minX = 0; minY = 0; maxX = 1600; maxY = 1100; }
    const pad = 80;
    const scale = Math.max(0.4, Math.min(2, Math.min(
      rect.width / Math.max(200, maxX - minX + pad * 2),
      rect.height / Math.max(200, maxY - minY + pad * 2)
    )));
    view.scale = scale;
    view.tx = (rect.width - (maxX - minX) * scale) / 2 - minX * scale;
    view.ty = (rect.height - (maxY - minY) * scale) / 2 - minY * scale;
    applyView();
  }

  function zoomBy(factor) {
    const wrap = wrapEl();
    const rect = wrap ? wrap.getBoundingClientRect() : { width: 800, height: 600 };
    const cx = rect.width / 2;
    const cy = rect.height / 2;
    const next = Math.max(0.4, Math.min(2, view.scale * factor));
    const ratio = next / view.scale;
    view.tx = cx - (cx - view.tx) * ratio;
    view.ty = cy - (cy - view.ty) * ratio;
    view.scale = next;
    applyView();
  }

  function toMuralPoint(ev) {
    const wrap = wrapEl();
    const rect = wrap.getBoundingClientRect();
    return [
      Math.max(0, Math.min(MURAL_WIDTH, (ev.clientX - rect.left - view.tx) / view.scale)),
      Math.max(0, Math.min(MURAL_HEIGHT, (ev.clientY - rect.top - view.ty) / view.scale)),
      ev.pressure > 0 ? ev.pressure : 0.5
    ];
  }

  function drawCanvas() {
    const canvas = containerEl.querySelector('#mural-canvas');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, MURAL_WIDTH, MURAL_HEIGHT);
    if (mural.background === 'dots') {
      ctx.fillStyle = 'rgba(127,127,127,0.4)';
      for (let y = 60; y < MURAL_HEIGHT; y += 60) {
        for (let x = 60; x < MURAL_WIDTH; x += 60) {
          ctx.beginPath(); ctx.arc(x, y, 3, 0, Math.PI * 2); ctx.fill();
        }
      }
    } else if (mural.background === 'grid') {
      ctx.strokeStyle = 'rgba(127,127,127,0.28)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let y = 60; y < MURAL_HEIGHT; y += 60) { ctx.moveTo(0, y); ctx.lineTo(MURAL_WIDTH, y); }
      for (let x = 60; x < MURAL_WIDTH; x += 60) { ctx.moveTo(x, 0); ctx.lineTo(x, MURAL_HEIGHT); }
      ctx.stroke();
    }
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    const drawArrow = (a) => {
      const angle = Math.atan2(a.toY - a.fromY, a.toX - a.fromX);
      ctx.strokeStyle = muralColorCss(a.color);
      ctx.fillStyle = muralColorCss(a.color);
      ctx.lineWidth = a.width;
      ctx.beginPath(); ctx.moveTo(a.fromX, a.fromY); ctx.lineTo(a.toX, a.toY); ctx.stroke();
      const head = 34;
      ctx.beginPath();
      ctx.moveTo(a.toX, a.toY);
      ctx.lineTo(a.toX - head * Math.cos(angle - 0.45), a.toY - head * Math.sin(angle - 0.45));
      ctx.lineTo(a.toX - head * Math.cos(angle + 0.45), a.toY - head * Math.sin(angle + 0.45));
      ctx.closePath(); ctx.fill();
    };
    mural.arrows.forEach((a) => drawArrow({ ...a, color: a.hex || a.color }));
    if (gesture && gesture.kind === 'seta' && gesture.arrow) drawArrow(gesture.arrow);
    for (const stroke of mural.strokes) {
      const pts = stroke.points || [];
      if (!pts.length) continue;
      if (stroke.widthMm || stroke.hex || stroke.shape || stroke.revealed || stroke.tool) {
        drawRichStroke(ctx, {
          ...stroke,
          hex: muralColorCss(stroke.hex || stroke.color),
          points: pts.map((pt) => ({ x: pt[0], y: pt[1], pressure: pt[2] }))
        }, { inkCss: inkCss(), scale: 6 });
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
    drawSelectionOverlay();
  }

  function drawSelectionOverlay() {
    const canvas = containerEl.querySelector('#mural-canvas');
    if (!canvas || (!selection && !lassoPoints)) return;
    const ctx = canvas.getContext('2d');
    ctx.save();
    ctx.strokeStyle = '#1d8cf8';
    ctx.setLineDash([14, 10]);
    ctx.lineWidth = 3 / Math.max(0.2, view.scale);
    if (selection) {
      mural.strokes.filter((st) => selection.strokeIds.has(st.id)).forEach((st) => {
        const b = strokeBounds({ points: (st.points || []).map((pt) => ({ x: pt[0], y: pt[1] })) });
        if (b) ctx.strokeRect(b.x - 14, b.y - 14, b.w + 28, b.h + 28);
      });
      mural.cards.filter((c) => selection.cardIds.has(c.id)).forEach((c) => {
        ctx.strokeRect(c.x - 14, c.y - 14, c.w + 28, 238);
      });
    }
    if (lassoPoints && lassoPoints.length > 1) {
      ctx.beginPath();
      lassoPoints.forEach((pt, i) => { if (i) ctx.lineTo(pt[0], pt[1]); else ctx.moveTo(pt[0], pt[1]); });
      ctx.stroke();
    }
    ctx.restore();
  }

  function distToSegment(px, py, x1, y1, x2, y2) {
    const dx = x2 - x1; const dy = y2 - y1;
    const len2 = dx * dx + dy * dy;
    const t = len2 ? Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / len2)) : 0;
    return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
  }

  function eraseAt(point) {
    const tol = 36 / view.scale;
    for (let i = mural.arrows.length - 1; i >= 0; i--) {
      const a = mural.arrows[i];
      if (distToSegment(point[0], point[1], a.fromX, a.fromY, a.toX, a.toY) <= tol) {
        mural.arrows.splice(i, 1);
        return true;
      }
    }
    if (dockState.eraserMode === 'area') {
      const next = eraseStrokeByArea(mural.strokes, { x: point[0], y: point[1] }, tol);
      const changed = next.length !== mural.strokes.length
        || next.some((st, i) => st !== mural.strokes[i]);
      if (changed) { mural.strokes = next; return true; }
      return false;
    }
    for (let i = mural.strokes.length - 1; i >= 0; i--) {
      const hit = strokeHitTest(
        { points: (mural.strokes[i].points || []).map((pt) => ({ x: pt[0], y: pt[1] })) },
        { x: point[0], y: point[1] }, tol);
      if (hit) { mural.strokes.splice(i, 1); return true; }
    }
    return false;
  }

  function visibleCenter() {
    const wrap = wrapEl();
    const rect = wrap ? wrap.getBoundingClientRect() : { width: 800, height: 600 };
    const col = mural.cards.length % 2;
    const row = Math.floor(mural.cards.length / 2) % 3;
    return {
      x: Math.max(40, Math.min(MURAL_WIDTH - 560,
        (40 - view.tx) / view.scale + col * 540)),
      y: Math.max(40, Math.min(MURAL_HEIGHT - 320,
        (90 - view.ty) / view.scale + row * 360))
    };
  }

  function addCard(card) {
    pushUndo();
    mural.cards.push({ id: newMuralId('card'), w: 460, ...visibleCenter(), ...card });
    panel = '';
    scheduleSave();
    render();
    onToast(`Cartão de ${KIND_LABEL[card.kind] || 'nota'} adicionado ao mural.`);
  }

  async function addVerseCard() {
    verseMessage = '';
    const path = getSelectedComparisonBiblePath('mural-visual');
    if (!path) {
      verseMessage = 'Nenhuma Bíblia instalada para ler o versículo.';
      render();
      return;
    }
    const text = await readVersePlainText(path, passage.book, passage.chapter, passage.verse)
      .catch(() => '');
    if (destroyed) return;
    if (!text) {
      verseMessage = 'Sem texto deste versículo na versão escolhida. Troque a versão ou a passagem (2.ª caixa) e tente de novo.';
      render();
      return;
    }
    addCard({
      kind: 'versiculo',
      color: 'azul',
      title: formatReference(passage.book, passage.chapter, passage.verse),
      body: text,
      ref: {
        book: passage.book, chapter: passage.chapter, verse: passage.verse,
        label: formatReference(passage.book, passage.chapter, passage.verse)
      },
      meta: { versionLabel: getComparisonBibleLabel('mural-visual') }
    });
  }

  function addOriginalCard() {
    const tok = sharedToken || {};
    if (!tok.strong && !tok.lemma && !tok.surface) {
      onToast('Selecione uma palavra no Texto Original primeiro; depois volte e adicione o cartão.');
      return;
    }
    const title = [tok.surface || tok.lemma || '', tok.strong ? `(${tok.strong})` : '']
      .filter(Boolean).join(' ');
    addCard({
      kind: 'original',
      color: 'roxo',
      title: title || 'Texto Original',
      body: [tok.lemma ? `Lema: ${tok.lemma}` : '',
        tok.translit ? `Transliteração: ${tok.translit}` : '',
        tok.gloss ? `Glosa: ${tok.gloss}` : '',
        `Em ${formatReference(passage.book, passage.chapter, passage.verse)}`]
        .filter(Boolean).join('\n'),
      ref: {
        book: passage.book, chapter: passage.chapter, verse: passage.verse,
        label: formatReference(passage.book, passage.chapter, passage.verse)
      },
      meta: {
        strong: tok.strong || '', lemma: tok.lemma || '',
        surface: tok.surface || '', translit: tok.translit || ''
      }
    });
  }

  async function searchPlaces() {
    placeMessage = 'Buscando lugares…';
    render();
    const loaded = await ensureBiblePlacesLoaded().catch(() => false);
    if (destroyed) return;
    if (!loaded) {
      placeResults = [];
      placeMessage = getBiblePlacesLoadError()
        || 'A base de lugares não está disponível neste aparelho.';
      render();
      return;
    }
    placeResults = searchKnownPlaces(placeQuery, { limit: 12 });
    placeMessage = placeResults.length ? '' : 'Nenhum lugar com esse nome na base.';
    render();
  }

  function addPlaceCard(place) {
    const name = place.name || place.originalName || 'Lugar';
    const coords = Number.isFinite(Number(place.lat)) && Number.isFinite(Number(place.lng))
      ? `${Number(place.lat).toFixed(4)}, ${Number(place.lng).toFixed(4)}` : '';
    addCard({
      kind: 'lugar',
      color: 'turquesa',
      title: name,
      body: [place.modernName ? `Hoje: ${place.modernName}` : '',
        place.info || '', coords ? `Coordenadas: ${coords}` : '']
        .filter(Boolean).join('\n'),
      ref: null,
      meta: {
        placeName: name,
        placeNameEn: place.nameEn || place.originalName || name,
        lat: Number.isFinite(Number(place.lat)) ? Number(place.lat) : null,
        lng: Number.isFinite(Number(place.lng)) ? Number(place.lng) : null
      }
    });
  }

  async function insertIntoStudy() {
    if (!mural.cards.length && !mural.strokes.length && !mural.arrows.length) {
      onToast('Adicione um cartão ou desenhe algo no mural antes de inserir no Editor de Texto.');
      return;
    }
    const png = exportMuralToPngDataUrl(mural, {
      bg: bgCss(), ink: inkCss(), cardBg: bgCss(),
      muted: themeVar('--text-muted', '#5b6672')
    });
    const studies = await loadRichStudiesMerged();
    let doc = studies.find((s) => s.id === activeStudyId) || null;
    let created = false;
    if (!doc) {
      doc = createStudyDoc(mural.title || 'Mural Visual');
      studies.unshift(doc);
      created = true;
    }
    const caption = mural.refLabel ? `Mural Visual — ${mural.refLabel}` : 'Mural Visual';
    doc.html = `${doc.html || ''}<figure style="margin:10px 0;"><img src="${png}" alt="${esc(mural.title)}" loading="lazy" decoding="async" style="width:90%;max-width:100%;" /><figcaption>${esc(caption)}</figcaption></figure><p><br></p>`;
    doc.updatedAt = Date.now();
    saveRichStudies(studies);
    onToast(created
      ? `Mural inserido no novo Estudo "${doc.title}".`
      : `Mural inserido no Editor de Texto "${doc.title}".`);
    if (typeof onOpenResource === 'function') onOpenResource('study', doc.id);
  }

  function cardHtml(card) {
    const colorCss = muralColorCss(card.color);
    const openBtn = card.kind === 'versiculo' && card.ref && card.ref.book
      ? `<button type="button" class="mural-card-btn" data-mural-open-verse="${esc(card.id)}">Abrir na Bíblia</button>`
      : card.kind === 'lugar'
        ? `<button type="button" class="mural-card-btn" data-mural-open-place="${esc(card.id)}">Abrir no Mapa</button>`
        : card.kind === 'original' && card.ref && card.ref.book
          ? `<button type="button" class="mural-card-btn" data-mural-open-verse="${esc(card.id)}">Abrir na Bíblia</button>`
          : '';
    const bodyHtml = card.kind === 'nota'
      ? `<textarea class="mural-card-note" data-mural-note="${esc(card.id)}"
          aria-label="Texto da nota" rows="4"
          placeholder="Escreva a nota…">${esc(card.body)}</textarea>`
      : `<p class="mural-card-body">${esc(card.body).replace(/\n/g, '<br>')}</p>`;
    const footer = card.meta && card.meta.versionLabel
      ? `<p class="mural-card-foot">${esc(card.meta.versionLabel)}</p>` : '';
    return `
    <article class="mural-card" data-mural-card="${esc(card.id)}"
      style="left:${card.x}px;top:${card.y}px;width:${card.w}px;border-left-color:${colorCss};">
      <header class="mural-card-head" data-mural-drag="${esc(card.id)}"
        title="Arraste para mover o cartão">
        <span class="mural-card-kind" style="color:${colorCss};">${esc(KIND_LABEL[card.kind] || 'Nota')}</span>
        <span class="mural-card-actions">
          <button type="button" class="mural-card-icon" data-mural-color="${esc(card.id)}"
            aria-label="Trocar a cor do cartão" title="Trocar a cor">●</button>
          <button type="button" class="mural-card-icon" data-mural-delete-card="${esc(card.id)}"
            aria-label="Excluir o cartão" title="Excluir o cartão">×</button>
        </span>
      </header>
      ${card.kind === 'nota'
        ? `<input class="mural-card-title-input" data-mural-note-title="${esc(card.id)}"
            type="text" value="${esc(card.title)}" aria-label="Título da nota"
            placeholder="Título da nota">`
        : `<h3 class="mural-card-title">${esc(card.title)}</h3>`}
      ${bodyHtml}
      ${footer}
      ${openBtn ? `<div class="mural-card-open">${openBtn}</div>` : ''}
    </article>`;
  }

  function menuHtml() {
    if (panel !== 'menu') return '';
    return `
    <div class="mural-panel" role="dialog" aria-label="Menu do mural">
      <div class="ev-row" style="align-items:center;">
        <input class="ev-input" id="mural-title" type="text" value="${esc(mural.title)}"
          aria-label="Título do mural" style="flex:1;min-width:160px;">
      </div>
      <p class="ev-muted" style="margin:8px 0;">${mural.refLabel ? `Vinculado a ${esc(mural.refLabel)}` : 'Sem vínculo'}
        · ${mural.cards.length} ${mural.cards.length === 1 ? 'cartão' : 'cartões'} · ${mural.strokes.length} ${mural.strokes.length === 1 ? 'traço' : 'traços'} · ${mural.arrows.length} ${mural.arrows.length === 1 ? 'seta' : 'setas'}
        · ${murals.length} ${murals.length === 1 ? 'mural salvo' : 'murais salvos'}</p>
      <div class="ev-row">
        <button type="button" class="ev-chip" id="mural-link">Vincular ${esc(formatReference(passage.book, passage.chapter, passage.verse))}</button>
        <button type="button" class="ev-chip${onlyPen ? ' is-active' : ''}" id="mural-only-pen"
          aria-pressed="${onlyPen}">Só caneta</button>
      </div>
      <div class="ev-row" style="margin-top:8px;" role="group" aria-label="Fundo do mural">
        ${BACKGROUNDS.map((b) => `<button type="button" class="ev-chip${mural.background === b.id ? ' is-active' : ''}" data-mural-bg="${b.id}">${b.label}</button>`).join('')}
      </div>
      <div class="ev-row" style="margin-top:10px;">
        <button type="button" class="ev-btn" id="mural-new">Novo mural</button>
        <button type="button" class="ev-btn" id="mural-save">Salvar</button>
        <button type="button" class="ev-btn" id="mural-insert">Inserir no Editor de Texto</button>
      </div>
      <h3 style="margin:14px 0 6px;font-size:15px;">Murais salvos (${murals.length})</h3>
      ${loadError ? renderStatusBox({ kind: 'error', title: 'Não foi possível ler os murais', message: loadError, copyableDetail: loadError })
        : murals.length ? murals.map((m) => `
        <div class="ev-row" style="align-items:center;justify-content:space-between;padding:6px 0;border-bottom:1px solid var(--border);">
          <span><strong>${esc(m.title)}</strong>
            <span class="ev-muted">${m.refLabel ? ` · ${esc(m.refLabel)}` : ''} · ${m.cards.length} ${m.cards.length === 1 ? 'cartão' : 'cartões'} ·
            ${new Date(m.updatedAt).toLocaleString('pt-BR')}</span></span>
          <span class="ev-row">
            <button type="button" class="ev-chip" data-mural-open="${esc(m.id)}">Abrir</button>
            ${confirmDeleteId === m.id
              ? `<button type="button" class="ev-chip is-active" data-mural-delete-confirm="${esc(m.id)}">Excluir "${esc(m.title)}"?</button>`
              : `<button type="button" class="ev-chip" data-mural-delete="${esc(m.id)}">Excluir</button>`}
          </span>
        </div>`).join('')
        : '<p class="ev-muted">Nenhum mural salvo ainda. Adicione um cartão: o salvamento é automático.</p>'}
    </div>`;
  }

  function cardPanelHtml() {
    if (panel !== 'cartao') return '';
    const tok = sharedToken || {};
    let body = '';
    if (cardKind === 'versiculo') {
      body = `
        <p class="ev-muted" style="margin:8px 0;">Versículo atual:
          <strong>${esc(formatReference(passage.book, passage.chapter, passage.verse))}</strong>
          (troque na 2.ª caixa). O texto vem da versão escolhida:</p>
        ${renderComparisonBibleSelectHtml('mural-visual', { id: 'mural-cmp-bible' })}
        ${verseMessage ? `<p class="ev-muted" role="status" style="margin:8px 0;">${esc(verseMessage)}</p>` : ''}
        <div class="ev-row" style="margin-top:10px;">
          <button type="button" class="ev-btn" id="mural-add-verse">Adicionar versículo</button>
        </div>`;
    } else if (cardKind === 'original') {
      body = (tok.strong || tok.lemma || tok.surface) ? `
        <p class="ev-muted" style="margin:8px 0;">Palavra selecionada no Texto Original:
          <strong>${esc(tok.surface || tok.lemma || '')}${tok.strong ? ` (${esc(tok.strong)})` : ''}</strong>
          ${tok.gloss ? `· ${esc(tok.gloss)}` : ''}</p>
        <div class="ev-row" style="margin-top:10px;">
          <button type="button" class="ev-btn" id="mural-add-original">Adicionar palavra</button>
        </div>` : `
        <p class="ev-muted" style="margin:8px 0;">Nenhuma palavra selecionada ainda.
          Abra o Texto Original, toque numa palavra e volte aqui para colá-la no mural.</p>`;
    } else if (cardKind === 'nota') {
      body = `
        <div class="ev-row" style="margin-top:8px;">
          <input class="ev-input" id="mural-note-title" type="text" placeholder="Título da nota"
            aria-label="Título da nota" style="flex:1;min-width:160px;">
        </div>
        <div class="ev-row" style="margin-top:8px;">
          <textarea class="ev-input" id="mural-note-body" rows="3" placeholder="Texto da nota…"
            aria-label="Texto da nota" style="flex:1;min-width:200px;"></textarea>
        </div>
        <div class="ev-row" style="margin-top:8px;" role="group" aria-label="Cor da nota">
          ${MURAL_COLORS.map((c) => `<button type="button" class="ev-chip${noteColor === c.id ? ' is-active' : ''}" data-mural-note-color="${c.id}">${c.label}</button>`).join('')}
        </div>
        <div class="ev-row" style="margin-top:10px;">
          <button type="button" class="ev-btn" id="mural-add-note">Adicionar nota</button>
        </div>`;
    } else {
      body = `
        <div class="ev-row" style="margin-top:8px;">
          <input class="ev-input" id="mural-place-query" type="search" value="${esc(placeQuery)}"
            placeholder="Buscar lugar (ex.: Filipos)" aria-label="Buscar lugar bíblico"
            style="flex:1;min-width:160px;">
          <button type="button" class="ev-btn" id="mural-place-search">Buscar</button>
        </div>
        ${placeMessage ? `<p class="ev-muted" role="status" style="margin:8px 0;">${esc(placeMessage)}</p>` : ''}
        ${placeResults.length >= 12 ? '<p class="ev-muted" style="margin:8px 0;">Mostrando os 12 primeiros lugares — refine a busca para ver outros.</p>' : ''}
        ${placeResults.map((p, i) => `
          <div class="ev-row" style="align-items:center;justify-content:space-between;padding:6px 0;border-bottom:1px solid var(--border);">
            <span><strong>${esc(p.name || '')}</strong>
              <span class="ev-muted">${p.modernName ? ` · hoje ${esc(p.modernName)}` : ''}</span></span>
            <button type="button" class="ev-chip" data-mural-add-place="${i}">Adicionar</button>
          </div>`).join('')}`;
    }
    return `
    <div class="mural-panel" role="dialog" aria-label="Adicionar cartão ao mural">
      <h3 style="margin:0 0 8px;font-size:16px;">Adicionar cartão</h3>
      <div class="ev-row" role="group" aria-label="Tipo de cartão">
        ${Object.entries(KIND_LABEL).map(([id, label]) => `
          <button type="button" class="ev-chip${cardKind === id ? ' is-active' : ''}"
            data-mural-card-kind="${id}" aria-pressed="${cardKind === id}">${label}</button>`).join('')}
      </div>
      ${body}
    </div>`;
  }

  function render() {
    if (destroyed) return;
    if (dock) { dock.destroy(); dock = null; }
    if (laser) { laser.destroy(); laser = null; }
    const tool = toolOf();
    containerEl.innerHTML = `
    <style>
      .mural-root{position:relative;width:100%;height:100%;min-height:520px;display:flex;flex-direction:column;overflow:hidden;background:var(--bg-surface,#fff);color:var(--text-main,#17202b);}
      .mural-wrap{position:relative;flex:1;overflow:hidden;touch-action:none;cursor:grab;}
      .mural-wrap:not([data-tool="mover"]){cursor:crosshair;}
      .mural-stage{position:absolute;left:0;top:0;width:${MURAL_WIDTH}px;height:${MURAL_HEIGHT}px;transform-origin:0 0;}
      .mural-stage canvas{position:absolute;inset:0;display:block;}
      .mural-card{position:absolute;background:var(--bg-surface,#fff);color:var(--text-main,#17202b);
        border:1.5px solid var(--border,#c3d0de);border-left:8px solid #1457d9;border-radius:16px;
        padding:16px 20px 18px;box-shadow:0 8px 24px rgba(0,0,0,.14);box-sizing:border-box;}
      .mural-wrap:not([data-tool="mover"]) .mural-card{pointer-events:none;}
      .mural-card-head{display:flex;align-items:center;justify-content:space-between;gap:12px;cursor:grab;touch-action:none;}
      .mural-card-kind{font-size:24px;font-weight:700;text-transform:uppercase;letter-spacing:.04em;}
      .mural-card-actions{display:flex;gap:8px;}
      .mural-card-icon{width:44px;height:44px;border-radius:50%;border:1.5px solid var(--border,#c3d0de);
        background:var(--bg-surface,#fff);color:var(--text-main,#17202b);font-size:28px;line-height:1;cursor:pointer;}
      .mural-card-title{margin:8px 0 6px;font-size:34px;line-height:1.2;}
      .mural-card-title-input{width:100%;box-sizing:border-box;margin:8px 0 6px;font-size:32px;font-weight:700;
        border:0;border-bottom:1.5px solid var(--border,#c3d0de);background:transparent;color:inherit;padding:4px 0;}
      .mural-card-body{margin:0;font-size:29px;line-height:1.45;white-space:normal;}
      .mural-card-note{width:100%;box-sizing:border-box;font-size:29px;line-height:1.45;border:0;background:transparent;
        color:inherit;resize:vertical;padding:0;font-family:inherit;}
      .mural-card-foot{margin:10px 0 0;font-size:24px;color:var(--text-muted,#5b6672);}
      .mural-card-open{margin-top:14px;}
      .mural-card-btn{font-size:26px;font-weight:700;border:1.5px solid var(--border,#c3d0de);border-radius:999px;
        background:var(--bg-surface,#fff);color:var(--accent,#1457d9);padding:10px 22px;cursor:pointer;}
      .mural-panel{position:absolute;top:64px;right:14px;z-index:8;width:min(480px,calc(100% - 28px));
        max-height:calc(100% - 170px);overflow-y:auto;background:var(--bg-surface,#fff);color:var(--text-main,#17202b);
        border:1px solid var(--border,#d3dde8);border-radius:16px;padding:14px;box-shadow:0 12px 32px rgba(0,0,0,.22);font-size:14px;}
      .mural-head{position:absolute;top:14px;left:16px;right:16px;z-index:6;display:flex;align-items:center;
        justify-content:space-between;gap:10px;pointer-events:none;}
      .mural-head-title{pointer-events:auto;background:var(--bg-surface,#fff);color:var(--text-main,#17202b);
        border:1.5px solid var(--border,#c3d0de);border-radius:999px;padding:11px 14px;font-size:14px;font-weight:700;
        max-width:62%;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
      .mural-head-btns{display:flex;gap:6px;flex-shrink:0;pointer-events:auto;}
      .mural-round{width:44px;height:44px;border-radius:50%;border:1.5px solid var(--border,#c3d0de);
        background:var(--bg-surface,#fff);color:var(--text-main,#17202b);font-size:18px;font-weight:700;cursor:pointer;
        display:grid;place-items:center;}
      .mural-round:disabled{opacity:.45;cursor:default;}
      .mural-toolbar{position:absolute;bottom:16px;left:50%;transform:translateX(-50%);z-index:7;display:flex;
        align-items:center;gap:5px;background:var(--bg-surface,#fff);color:var(--text-main,#17202b);
        border:1.5px solid var(--border,#c3d0de);border-radius:999px;padding:8px 12px;
        box-shadow:0 8px 24px rgba(0,0,0,.18);max-width:calc(100% - 20px);overflow-x:auto;}
      .mural-tool{border:0;background:transparent;color:inherit;font-size:13px;font-weight:700;border-radius:999px;
        padding:8px 12px;cursor:pointer;white-space:nowrap;min-height:44px;}
      .mural-tool.is-active{background:var(--accent-soft,rgba(20,87,217,.14));color:var(--accent,#1457d9);box-shadow:inset 0 0 0 1.5px var(--accent,#1457d9);}
      .mural-color{width:24px;height:24px;flex:0 0 auto;border-radius:50%;cursor:pointer;border:3px solid var(--bg-surface,#fff);}
      .mural-sep{width:1px;height:30px;background:var(--border,#c3d0de);flex:0 0 auto;}
      .mural-zoom{font-size:13px;font-weight:700;min-width:40px;text-align:center;}
      .mural-empty{position:absolute;left:50%;top:42%;transform:translate(-50%,-50%);z-index:4;text-align:center;
        max-width:min(520px,calc(100% - 40px));pointer-events:none;font-size:15px;color:var(--text-muted,#5b6672);}
      [data-theme-mode="dark"] .mural-card-kind{filter:brightness(1.7);}
      .mural-root :focus-visible{outline:2.5px solid var(--focus-ring,var(--accent,#1457d9));outline-offset:2px;}
    </style>
    <div class="mural-root">
      <div class="mural-wrap" id="mural-wrap" data-tool="${tool}"
        aria-label="Quadro amplo do Mural Visual: arraste para mover, pinça para ampliar">
        <div class="mural-stage" id="mural-stage">
          <canvas id="mural-canvas" width="${MURAL_WIDTH}" height="${MURAL_HEIGHT}"></canvas>
          ${mural.cards.map(cardHtml).join('')}
        </div>
        ${!mural.cards.length && !mural.strokes.length && !mural.arrows.length ? `
          <p class="mural-empty">Mural vazio. Toque em <strong>+ Cartão</strong> para colar um versículo,
            uma palavra do Texto Original, uma nota ou um lugar — e desenhe setas com a caneta.</p>` : ''}
      </div>
      <div class="mural-head">
        <span class="mural-head-title">${esc(mural.title)}${mural.refLabel ? ` · ${esc(mural.refLabel)}` : ''}</span>
        <span class="mural-head-btns" style="align-items:center;">
          <button type="button" class="mural-tool${moveMode ? ' is-active' : ''}" id="mural-move-mode"
            aria-pressed="${moveMode}" title="Mover cartões e o quadro"
            style="background:var(--bg-surface,#fff);border:1.5px solid var(--border,#c3d0de);">Mover</button>
          <button type="button" class="mural-tool${panel === 'cartao' ? ' is-active' : ''}" id="mural-add-card-btn"
            aria-expanded="${panel === 'cartao'}"
            style="background:var(--bg-surface,#fff);border:1.5px solid var(--border,#c3d0de);">+ Cartão</button>
          <button type="button" class="mural-round" id="mural-zoom-out" aria-label="Diminuir o zoom">−</button>
          <span class="mural-zoom" id="mural-zoom-label">${Math.round(view.scale * 100)}%</span>
          <button type="button" class="mural-round" id="mural-zoom-in" aria-label="Aumentar o zoom">+</button>
          <button type="button" class="mural-tool" id="mural-fit"
            style="background:var(--bg-surface,#fff);border:1.5px solid var(--border,#c3d0de);">Ajustar</button>
          <button type="button" class="mural-round" id="mural-undo" aria-label="Desfazer" ${undoStack.length ? '' : 'disabled'}>↩</button>
          <button type="button" class="mural-round" id="mural-redo" aria-label="Refazer" ${redoStack.length ? '' : 'disabled'}>↪</button>
          <button type="button" class="mural-round" id="mural-menu-btn" aria-label="Menu do mural"
            aria-expanded="${panel === 'menu'}">⋮</button>
        </span>
      </div>
      ${menuHtml()}
      ${cardPanelHtml()}
      ${selection && (selection.strokeIds.size || selection.cardIds.size || selection.arrowIds.size) ? `
      <div style="position:absolute;top:64px;left:16px;z-index:8;display:flex;gap:8px;align-items:center;
        background:var(--bg-surface,#fff);border:1.5px solid var(--border,#c3d0de);border-radius:999px;padding:6px 10px;">
        <span style="font-size:13px;font-weight:700;">${selection.strokeIds.size + selection.cardIds.size + selection.arrowIds.size} ${selection.strokeIds.size + selection.cardIds.size + selection.arrowIds.size === 1 ? 'selecionado' : 'selecionados'}</span>
        <button type="button" class="ev-chip" id="mural-sel-recolor">Recolorir</button>
        <button type="button" class="ev-chip" id="mural-sel-delete">Apagar</button>
        <button type="button" class="ev-chip" id="mural-sel-clear">Limpar seleção</button>
      </div>` : ''}
      <canvas id="mural-laser" aria-hidden="true"
        style="position:absolute;inset:0;width:100%;height:100%;display:block;pointer-events:none;z-index:5;"></canvas>
      <div id="mural-dock-host" style="position:absolute;inset:0;z-index:7;pointer-events:none;"></div>
    </div>`;
    bind();
    const dockHost = containerEl.querySelector('#mural-dock-host');
    if (dockHost) {
      dock = mountStylusDock({
        hostEl: dockHost,
        context: 'mural',
        initialState: { ...dockState },
        onStateChange: (next) => {
          dockState = { ...dockState, ...next };
          if (moveMode) { moveMode = false; render(); }
        }
      });
      dock.setHwEraserHeld(hwEraserHeld);
      const dockEl = dockHost.querySelector('.gb-dock');
      if (dockEl) dockEl.style.pointerEvents = 'auto';
    }
    const laserCanvas = containerEl.querySelector('#mural-laser');
    if (laserCanvas) {
      const r = laserCanvas.getBoundingClientRect();
      laserCanvas.width = Math.max(300, Math.round(r.width));
      laserCanvas.height = Math.max(300, Math.round(r.height));
      laser = createLaserOverlay(laserCanvas);
    }
    applyView();
    drawCanvas();
    initView();
  }

  function bind() {
    const q = (sel) => containerEl.querySelector(sel);
    const qa = (sel) => containerEl.querySelectorAll(sel);

    q('#mural-menu-btn')?.addEventListener('click', () => {
      panel = panel === 'menu' ? '' : 'menu';
      confirmDeleteId = '';
      render();
    });
    q('#mural-add-card-btn')?.addEventListener('click', () => {
      panel = panel === 'cartao' ? '' : 'cartao';
      verseMessage = '';
      render();
    });
    q('#mural-move-mode')?.addEventListener('click', () => {
      moveMode = !moveMode;
      panel = '';
      render();
    });
    q('#mural-sel-clear')?.addEventListener('click', () => { selection = null; render(); });
    q('#mural-sel-delete')?.addEventListener('click', () => {
      if (!selection) return;
      pushUndo();
      mural.strokes = mural.strokes.filter((st) => !selection.strokeIds.has(st.id));
      mural.cards = mural.cards.filter((c) => !selection.cardIds.has(c.id));
      mural.arrows = mural.arrows.filter((a) => !selection.arrowIds.has(a.id));
      selection = null;
      scheduleSave(); render();
    });
    q('#mural-sel-recolor')?.addEventListener('click', () => {
      if (!selection) return;
      pushUndo();
      mural.strokes.forEach((st) => {
        if (selection.strokeIds.has(st.id)) { st.hex = dockState.color; st.color = dockState.color; }
      });
      mural.arrows.forEach((a) => {
        if (selection.arrowIds.has(a.id)) { a.hex = dockState.color; a.color = dockState.color; }
      });
      scheduleSave(); render();
    });
    q('#mural-zoom-out')?.addEventListener('click', () => zoomBy(1 / 1.25));
    q('#mural-zoom-in')?.addEventListener('click', () => zoomBy(1.25));
    q('#mural-fit')?.addEventListener('click', fitContent);
    q('#mural-undo')?.addEventListener('click', () => {
      if (!undoStack.length) return;
      redoStack.push(snapshot());
      restoreSnapshot(undoStack.pop());
      scheduleSave(); render();
    });
    q('#mural-redo')?.addEventListener('click', () => {
      if (!redoStack.length) return;
      undoStack.push(snapshot());
      restoreSnapshot(redoStack.pop());
      scheduleSave(); render();
    });

    // Menu do mural
    q('#mural-title')?.addEventListener('change', (ev) => {
      mural.title = ev.target.value.trim() || 'Mural sem título';
      scheduleSave(); render();
    });
    q('#mural-link')?.addEventListener('click', () => {
      mural.refKey = `${passage.book}:${passage.chapter}:${passage.verse}`;
      mural.refLabel = formatReference(passage.book, passage.chapter, passage.verse);
      scheduleSave(); render();
      onToast(`Mural vinculado a ${mural.refLabel}.`);
    });
    q('#mural-only-pen')?.addEventListener('click', () => { onlyPen = !onlyPen; render(); });
    qa('[data-mural-bg]').forEach((btn) => btn.addEventListener('click', () => {
      mural.background = btn.getAttribute('data-mural-bg');
      scheduleSave(); render();
    }));
    q('#mural-new')?.addEventListener('click', () => {
      mural = newStudyMural({
        refKey: `${passage.book}:${passage.chapter}:${passage.verse}`,
        refLabel: formatReference(passage.book, passage.chapter, passage.verse)
      });
      undoStack = []; redoStack = []; panel = '';
      viewInitialized = false;
      render();
    });
    q('#mural-save')?.addEventListener('click', async () => {
      try {
        mural = await saveStudyMural(mural);
        dirty = false;
        await refreshMurals(false);
        render();
        onToast(`Mural "${mural.title}" salvo.`);
      } catch (err) {
        onToast('Não foi possível salvar o mural neste aparelho.');
      }
    });
    q('#mural-insert')?.addEventListener('click', insertIntoStudy);
    qa('[data-mural-open]').forEach((btn) => btn.addEventListener('click', () => {
      const found = murals.find((m) => m.id === btn.getAttribute('data-mural-open'));
      if (!found) return;
      mural = JSON.parse(JSON.stringify(found));
      undoStack = []; redoStack = []; panel = '';
      render();
      fitContent();
    }));
    qa('[data-mural-delete]').forEach((btn) => btn.addEventListener('click', () => {
      confirmDeleteId = btn.getAttribute('data-mural-delete');
      render();
    }));
    qa('[data-mural-delete-confirm]').forEach((btn) => btn.addEventListener('click', async () => {
      const id = btn.getAttribute('data-mural-delete-confirm');
      const found = murals.find((m) => m.id === id);
      confirmDeleteId = '';
      try {
        await deleteStudyMural(id);
        if (mural.id === id) {
          mural = newStudyMural({
            refKey: `${passage.book}:${passage.chapter}:${passage.verse}`,
            refLabel: formatReference(passage.book, passage.chapter, passage.verse)
          });
          undoStack = []; redoStack = [];
        }
        await refreshMurals(false);
        render();
        onToast(found ? `Mural "${found.title}" excluído.` : 'Mural excluído.');
      } catch (err) {
        onToast('Não foi possível excluir o mural.');
      }
    }));

    // Painel + Cartão
    qa('[data-mural-card-kind]').forEach((btn) => btn.addEventListener('click', () => {
      cardKind = btn.getAttribute('data-mural-card-kind');
      verseMessage = ''; placeMessage = '';
      render();
    }));
    if (panel === 'cartao' && cardKind === 'versiculo') {
      bindComparisonBibleSelect(containerEl, 'mural-visual', () => { verseMessage = ''; });
    }
    q('#mural-add-verse')?.addEventListener('click', addVerseCard);
    q('#mural-add-original')?.addEventListener('click', addOriginalCard);
    qa('[data-mural-note-color]').forEach((btn) => btn.addEventListener('click', () => {
      noteColor = btn.getAttribute('data-mural-note-color');
      render();
    }));
    q('#mural-add-note')?.addEventListener('click', () => {
      const title = (q('#mural-note-title')?.value || '').trim() || 'Nota';
      const body = (q('#mural-note-body')?.value || '').trim();
      addCard({ kind: 'nota', color: noteColor, title, body, ref: null, meta: null });
    });
    q('#mural-place-query')?.addEventListener('input', (ev) => { placeQuery = ev.target.value; });
    q('#mural-place-query')?.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter') { ev.preventDefault(); searchPlaces(); }
    });
    q('#mural-place-search')?.addEventListener('click', searchPlaces);
    qa('[data-mural-add-place]').forEach((btn) => btn.addEventListener('click', () => {
      const place = placeResults[Number(btn.getAttribute('data-mural-add-place'))];
      if (place) addPlaceCard(place);
    }));

    // Cartões no quadro
    qa('[data-mural-open-verse]').forEach((btn) => btn.addEventListener('click', () => {
      const card = mural.cards.find((c) => c.id === btn.getAttribute('data-mural-open-verse'));
      if (card && card.ref && card.ref.book && typeof onNavigateVerse === 'function') {
        onNavigateVerse({
          book: card.ref.book, chapter: card.ref.chapter, verse: card.ref.verse || 1
        });
      }
    }));
    qa('[data-mural-open-place]').forEach((btn) => btn.addEventListener('click', () => {
      const card = mural.cards.find((c) => c.id === btn.getAttribute('data-mural-open-place'));
      if (!card || !card.meta) return;
      window.dispatchEvent(new CustomEvent('app:open-maps', {
        detail: {
          initialPlace: {
            name: card.meta.placeName,
            originalName: card.meta.placeNameEn || card.meta.placeName,
            nameEn: card.meta.placeNameEn || card.meta.placeName,
            lat: card.meta.lat, lng: card.meta.lng
          }
        }
      }));
    }));
    qa('[data-mural-color]').forEach((btn) => btn.addEventListener('click', () => {
      const card = mural.cards.find((c) => c.id === btn.getAttribute('data-mural-color'));
      if (!card) return;
      pushUndo();
      const idx = MURAL_COLORS.findIndex((c) => c.id === card.color);
      card.color = MURAL_COLORS[(idx + 1) % MURAL_COLORS.length].id;
      scheduleSave(); render();
    }));
    qa('[data-mural-delete-card]').forEach((btn) => btn.addEventListener('click', () => {
      pushUndo();
      mural.cards = mural.cards.filter(
        (c) => c.id !== btn.getAttribute('data-mural-delete-card'));
      scheduleSave(); render();
    }));
    qa('[data-mural-note]').forEach((el) => el.addEventListener('change', () => {
      const card = mural.cards.find((c) => c.id === el.getAttribute('data-mural-note'));
      if (card) { card.body = el.value; scheduleSave(); }
    }));
    qa('[data-mural-note-title]').forEach((el) => el.addEventListener('change', () => {
      const card = mural.cards.find(
        (c) => c.id === el.getAttribute('data-mural-note-title'));
      if (card) { card.title = el.value.trim() || 'Nota'; scheduleSave(); }
    }));

    bindStageGestures();
  }

  function bindStageGestures() {
    const wrap = wrapEl();
    if (!wrap) return;
    wrap.addEventListener('pointerdown', (ev) => {
      const isPen = ev.pointerType === 'pen';
      if (isPen) lastPenAt = Date.now();
      if (!isPen && ev.pointerType === 'touch'
        && (onlyPen || Date.now() - lastPenAt < 600)) return;
      if (ev.target.closest('button, input, textarea, select, a')) return;
      pointers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
      try { wrap.setPointerCapture(ev.pointerId); } catch (err) { /* sem captura */ }
      if (pointers.size === 2) {
        const [a, b] = Array.from(pointers.values());
        gesture = {
          kind: 'pinch',
          dist: Math.hypot(a.x - b.x, a.y - b.y),
          cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2,
          view: { ...view }
        };
        return;
      }
      if (pointers.size > 2) return;
      const dragHead = ev.target.closest('[data-mural-drag]');
      if (dragHead && moveMode) {
        const card = mural.cards.find(
          (c) => c.id === dragHead.getAttribute('data-mural-drag'));
        if (card) {
          pushUndo();
          gesture = {
            kind: 'card', card,
            startX: ev.clientX, startY: ev.clientY,
            cardX: card.x, cardY: card.y, moved: false
          };
          return;
        }
      }
      if (ev.target.closest('.mural-card') && moveMode) return;
      ev.preventDefault();
      const point = toMuralPoint(ev);
      const eff = (isStylusEraserHeld(ev) || hwEraserHeld) ? 'eraser' : toolOf();
      if (eff === 'laser') {
        gesture = { kind: 'laser' };
        laser?.addPoint(ev.clientX - wrap.getBoundingClientRect().left,
          ev.clientY - wrap.getBoundingClientRect().top);
      } else if (eff === 'lasso') {
        // arrastar dentro da seleção move o grupo
        if (selection && (selection.strokeIds.size || selection.cardIds.size)) {
          const inside = mural.strokes.some((st) => selection.strokeIds.has(st.id)
            && strokeHitTest({ points: (st.points || []).map((pt) => ({ x: pt[0], y: pt[1] })) },
              { x: point[0], y: point[1] }, 60 / view.scale))
            || mural.cards.some((c) => selection.cardIds.has(c.id)
              && point[0] >= c.x && point[0] <= c.x + c.w
              && point[1] >= c.y && point[1] <= c.y + 240);
          if (inside) {
            pushUndo();
            gesture = {
              kind: 'sel-move', start: point, moved: false,
              strokes: mural.strokes.filter((st) => selection.strokeIds.has(st.id))
                .map((st) => ({ st, points: st.points.map((pt) => [...pt]) })),
              cards: mural.cards.filter((c) => selection.cardIds.has(c.id))
                .map((c) => ({ c, x: c.x, y: c.y })),
              arrows: mural.arrows.filter((a) => selection.arrowIds.has(a.id))
                .map((a) => ({ a, fromX: a.fromX, fromY: a.fromY, toX: a.toX, toY: a.toY }))
            };
            return;
          }
        }
        lassoPoints = [point];
        gesture = { kind: 'lasso' };
        drawCanvas();
      } else if (eff === 'eraser') {
        gesture = { kind: 'borracha', erased: false, undoPushed: false };
        pushUndo(); gesture.undoPushed = true;
        if (eraseAt(point)) { gesture.erased = true; drawCanvas(); }
      } else if (eff === 'mover') {
        gesture = {
          kind: 'pan', startX: ev.clientX, startY: ev.clientY,
          tx: view.tx, ty: view.ty
        };
      } else {
        // fita: tocar numa existente revela/esconde
        if (eff === 'tape') {
          const tape = [...mural.strokes].reverse().find((st) => st.tool === 'tape'
            && strokeHitTest({ points: (st.points || []).map((pt) => ({ x: pt[0], y: pt[1] })) },
              { x: point[0], y: point[1] }, 70 / view.scale));
          if (tape) {
            pushUndo();
            tape.revealed = !tape.revealed;
            scheduleSave(); drawCanvas();
            gesture = { kind: 'tape-toggle' };
            return;
          }
        }
        pushUndo();
        const stroke = {
          id: newMuralId('stroke'),
          tool: eff, color: dockState.color, hex: dockState.color,
          width: Math.max(2, dockState.size * 6), widthMm: dockState.size,
          points: [point]
        };
        mural.strokes.push(stroke);
        gesture = { kind: 'caneta', stroke, holdTimer: 0, lastMoveAt: Date.now() };
        drawCanvas();
      }
    });

    wrap.addEventListener('pointermove', (ev) => {
      if (pointers.has(ev.pointerId)) {
        pointers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
      }
      if (!gesture) return;
      if (gesture.kind === 'pinch' && pointers.size === 2) {
        const [a, b] = Array.from(pointers.values());
        const dist = Math.hypot(a.x - b.x, a.y - b.y);
        const rect = wrap.getBoundingClientRect();
        const cx = (a.x + b.x) / 2 - rect.left;
        const cy = (a.y + b.y) / 2 - rect.top;
        const startCx = gesture.cx - rect.left;
        const startCy = gesture.cy - rect.top;
        const next = Math.max(0.4, Math.min(2,
          gesture.view.scale * (dist / Math.max(1, gesture.dist))));
        const ratio = next / gesture.view.scale;
        view.scale = next;
        view.tx = cx - (startCx - gesture.view.tx) * ratio;
        view.ty = cy - (startCy - gesture.view.ty) * ratio;
        applyView();
        return;
      }
      if (gesture.kind === 'pan') {
        view.tx = gesture.tx + (ev.clientX - gesture.startX);
        view.ty = gesture.ty + (ev.clientY - gesture.startY);
        applyView();
      } else if (gesture.kind === 'card') {
        const dx = (ev.clientX - gesture.startX) / view.scale;
        const dy = (ev.clientY - gesture.startY) / view.scale;
        if (Math.abs(dx) + Math.abs(dy) > 2) gesture.moved = true;
        gesture.card.x = Math.max(0, Math.min(MURAL_WIDTH - 120, gesture.cardX + dx));
        gesture.card.y = Math.max(0, Math.min(MURAL_HEIGHT - 80, gesture.cardY + dy));
        const el = containerEl.querySelector(
          `[data-mural-card="${gesture.card.id}"]`);
        if (el) {
          el.style.left = `${gesture.card.x}px`;
          el.style.top = `${gesture.card.y}px`;
        }
      } else if (gesture.kind === 'laser') {
        const r = wrap.getBoundingClientRect();
        laser?.addPoint(ev.clientX - r.left, ev.clientY - r.top);
      } else if (gesture.kind === 'lasso') {
        lassoPoints.push(toMuralPoint(ev));
        drawCanvas();
      } else if (gesture.kind === 'sel-move') {
        const point = toMuralPoint(ev);
        const dx = point[0] - gesture.start[0];
        const dy = point[1] - gesture.start[1];
        if (Math.abs(dx) + Math.abs(dy) > 2) gesture.moved = true;
        gesture.strokes.forEach(({ st, points }) => {
          st.points = points.map((pt) => [pt[0] + dx, pt[1] + dy, pt[2]]);
        });
        gesture.cards.forEach(({ c, x, y }) => { c.x = x + dx; c.y = y + dy; });
        gesture.arrows.forEach((rec) => {
          rec.a.fromX = rec.fromX + dx; rec.a.fromY = rec.fromY + dy;
          rec.a.toX = rec.toX + dx; rec.a.toY = rec.toY + dy;
        });
        drawCanvas();
        gesture.cards.forEach(({ c }) => {
          const el = containerEl.querySelector(`[data-mural-card="${c.id}"]`);
          if (el) { el.style.left = `${c.x}px`; el.style.top = `${c.y}px`; }
        });
      } else if (gesture.kind === 'caneta') {
        if (isStylusEraserHeld(ev) || hwEraserHeld) {
          // botão físico no meio: vira borracha; soltar para de apagar
          gesture.kind = 'borracha';
          gesture.erased = false;
          gesture.fromHold = true;
          if (eraseAt(toMuralPoint(ev))) { gesture.erased = true; drawCanvas(); }
          return;
        }
        const point = toMuralPoint(ev);
        const last = gesture.stroke.points[gesture.stroke.points.length - 1];
        if (Math.hypot(point[0] - last[0], point[1] - last[1]) < 3) return;
        gesture.stroke.points.push(point);
        gesture.lastMoveAt = Date.now();
        clearTimeout(gesture.holdTimer);
        if (gesture.stroke.tool === 'precision' && dockState.precisionMode === 'shape') {
          const g = gesture;
          g.holdTimer = setTimeout(() => {
            if (gesture !== g) return;
            const shape = detectAutoShape(g.stroke.points.map((pt) => ({ x: pt[0], y: pt[1] })));
            if (shape) {
              g.stroke.shape = shape.shape;
              g.stroke.points = shape.points.map((pt) => [pt.x, pt.y, 0.5]);
              drawCanvas();
            }
          }, 380);
        }
        drawCanvas();
      } else if (gesture.kind === 'borracha') {
        if (gesture.fromHold && !isStylusEraserHeld(ev) && !hwEraserHeld) {
          gesture.kind = 'hold-released';
          return;
        }
        if (eraseAt(toMuralPoint(ev))) {
          gesture.erased = true;
          drawCanvas();
        }
      }
    });

    const endPointer = (ev) => {
      pointers.delete(ev.pointerId);
      if (!gesture) return;
      if (gesture.kind === 'pinch') {
        if (pointers.size < 2) gesture = null;
        return;
      }
      const done = gesture;
      gesture = null;
      if (done.kind === 'card') {
        if (!done.moved) undoStack.pop();
        else scheduleSave();
        render();
      } else if (done.kind === 'lasso') {
        const poly = (lassoPoints || []).map((pt) => ({ x: pt[0], y: pt[1] }));
        lassoPoints = null;
        const items = [
          ...mural.strokes.map((st) => ({
            id: `s:${st.id}`,
            points: (st.points || []).map((pt) => ({ x: pt[0], y: pt[1] }))
          })),
          ...mural.cards.map((c) => ({
            id: `c:${c.id}`,
            points: [{ x: c.x + c.w / 2, y: c.y + 120 }]
          })),
          ...mural.arrows.map((a) => ({
            id: `a:${a.id}`,
            points: [{ x: (a.fromX + a.toX) / 2, y: (a.fromY + a.toY) / 2 }]
          }))
        ];
        const found = selectItemsInLasso(poly, items);
        selection = {
          strokeIds: new Set(found.filter((i) => i.id.startsWith('s:')).map((i) => i.id.slice(2))),
          cardIds: new Set(found.filter((i) => i.id.startsWith('c:')).map((i) => i.id.slice(2))),
          arrowIds: new Set(found.filter((i) => i.id.startsWith('a:')).map((i) => i.id.slice(2)))
        };
        if (!selection.strokeIds.size && !selection.cardIds.size && !selection.arrowIds.size) {
          selection = null;
        }
        render();
      } else if (done.kind === 'sel-move') {
        if (!done.moved) undoStack.pop();
        else scheduleSave();
        render();
      } else if (done.kind === 'caneta') {
        clearTimeout(done.holdTimer);
        if (done.stroke.tool === 'precision') {
          if (dockState.precisionMode === 'arrow') {
            done.stroke.shape = 'arrow';
          } else if (!done.stroke.shape) {
            const shape = detectAutoShape(
              done.stroke.points.map((pt) => ({ x: pt[0], y: pt[1] })));
            if (shape) {
              done.stroke.shape = shape.shape;
              done.stroke.points = shape.points.map((pt) => [pt.x, pt.y, 0.5]);
            }
          }
          drawCanvas();
        }
        scheduleSave();
        const undoBtn = containerEl.querySelector('#mural-undo');
        if (undoBtn) undoBtn.disabled = !undoStack.length;
      } else if (done.kind === 'seta') {
        const len = Math.hypot(done.arrow.toX - done.arrow.fromX,
          done.arrow.toY - done.arrow.fromY);
        if (len > 30) {
          pushUndo();
          mural.arrows.push(done.arrow);
          scheduleSave();
        }
        render();
      } else if (done.kind === 'borracha' || done.kind === 'hold-released') {
        if (!done.erased && done.undoPushed) undoStack.pop();
        else scheduleSave();
        render();
      }
    };
    wrap.addEventListener('pointerup', endPointer);
    wrap.addEventListener('pointercancel', endPointer);
    wrap.addEventListener('wheel', (ev) => {
      if (ev.ctrlKey) {
        ev.preventDefault();
        zoomBy(ev.deltaY < 0 ? 1.1 : 1 / 1.1);
      }
    }, { passive: false });
  }

  const unsubHw = subscribeStylusEraserHold((held) => {
    hwEraserHeld = held;
    if (dock) dock.setHwEraserHeld(held);
  });
  const unbindCtx = preventStylusContextMenu(containerEl);

  render();
  refreshMurals(true);

  return {
    getTopbarInfo: () => ({ muralTitle: mural.title, totalMurals: murals.length }),
    navigateTo(nextBook, nextChapter, nextVerse) {
      passage = {
        book: Number(nextBook) || passage.book,
        chapter: Number(nextChapter) || passage.chapter,
        verse: Number(nextVerse) || passage.verse
      };
      if (panel === 'cartao') render();
    },
    destroy() {
      destroyed = true;
      unsubHw();
      unbindCtx();
      if (dock) { dock.destroy(); dock = null; }
      if (laser) { laser.destroy(); laser = null; }
      clearTimeout(saveTimer);
      if (dirty) {
        dirty = false;
        saveStudyMural(mural).catch(() => {});
      }
    }
  };
}

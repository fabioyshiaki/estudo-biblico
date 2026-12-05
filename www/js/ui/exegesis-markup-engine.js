/**
 * Motor de Marcações Simultâneas em 4 Camadas + Barra Flutuante da Exegese (v1).
 * - Opera EXCLUSIVAMENTE dentro de contêineres da réplica de Exegese (`.exg-markup-root`
 *   e `.exg-pdf-marks-layer`), nunca interferindo nas telas padrão nem nos arquivos originais.
 * - Combina simultaneamente até 4 estilos independentes no mesmo trecho (inclusive em
 *   intervalos sobrepostos):
 *   1. Realce (Marca-texto)
 *   2. Cor da letra (em HTML direto e em PDF via composição `mix-blend-mode`)
 *   3. Caixa em torno do texto (Contínua / Tracejada / Dupla)
 *   4. Linha abaixo do texto (Simples / Dupla / Pontilhada / Ondulada)
 */

import {
  MARK_HIGHLIGHT_COLORS,
  MARK_ACCENT_COLORS,
  MARK_BOX_STYLES,
  MARK_UNDERLINE_STYLES,
  normalizeMarkStyles,
  hasAnyMarkStyle,
  saveExegesisMark,
  deleteExegesisMark,
  clearMarksInRange,
  listStylePresets,
  saveStylePreset,
  deleteStylePreset
} from '../formats/exegesis-annotations-store.js';

const SKIP_SELECTOR = [
  '[data-exg-skip-markup="1"]',
  '.verse-num',
  '.v-fn-btn',
  '.v-companion-bar',
  '.verse-xref-btn',
  '.v-map-pin-btn',
  '.verse-people-btn',
  '.verse-event-btn',
  '.verse-note-btn',
  '.verse-study-tray',
  '.exg-replica-edit-badge'
].join(', ');

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function isSkippedElement(el) {
  if (!el || el.nodeType !== 1) return false;
  try {
    return el.matches(SKIP_SELECTOR);
  } catch (err) {
    return false;
  }
}

function collectValidTextNodes(rootEl) {
  const nodes = [];
  let offset = 0;

  function walk(node) {
    if (!node) return;
    if (node.nodeType === 1 && node !== rootEl && isSkippedElement(node)) {
      return;
    }
    if (node.nodeType === 3) {
      const val = node.nodeValue || '';
      const len = val.length;
      if (len > 0) {
        nodes.push({ node, start: offset, end: offset + len });
        offset += len;
      }
      return;
    }
    const children = node.childNodes;
    for (let i = 0; i < children.length; i++) {
      walk(children[i]);
    }
  }

  walk(rootEl);
  return { nodes, totalLength: offset };
}

function computeFlatOffset(rootEl, targetContainer, targetOffset) {
  let acc = 0;
  let found = -1;

  function walk(node) {
    if (found >= 0 || !node) return;
    if (node.nodeType === 1 && node !== rootEl && isSkippedElement(node)) {
      return;
    }
    if (node === targetContainer) {
      if (node.nodeType === 3) {
        const len = (node.nodeValue || '').length;
        found = acc + Math.max(0, Math.min(len, Number(targetOffset) || 0));
        return;
      }
      const children = node.childNodes;
      const limit = Math.max(0, Math.min(children.length, Number(targetOffset) || 0));
      for (let i = 0; i < limit; i++) {
        walk(children[i]);
        if (found >= 0) return;
      }
      found = acc;
      return;
    }
    if (node.nodeType === 3) {
      acc += (node.nodeValue || '').length;
      return;
    }
    const children = node.childNodes;
    for (let i = 0; i < children.length; i++) {
      walk(children[i]);
      if (found >= 0) return;
    }
  }

  walk(rootEl);
  return found >= 0 ? found : acc;
}

/**
 * Remove todos os spans `.exg-mk` preservando intacto o texto e os elementos internos do módulo.
 */
export function unwrapExegesisMarks(rootEl) {
  if (!rootEl) return;
  const spans = Array.from(rootEl.querySelectorAll('span.exg-mk'));
  if (!spans.length) return;

  for (let i = spans.length - 1; i >= 0; i--) {
    const sp = spans[i];
    const parent = sp.parentNode;
    if (!parent) continue;
    while (sp.firstChild) {
      parent.insertBefore(sp.firstChild, sp);
    }
    parent.removeChild(sp);
  }
  try {
    rootEl.normalize();
  } catch (err) {
    // ignora
  }
}

function mergeCoveringMarks(coveringMarks, segStart, segEnd) {
  const ordered = coveringMarks.slice().sort((a, b) => (a.updatedAt || 0) - (b.updatedAt || 0));
  let hl = '';
  let txt = '';
  let box = '';
  let boxSt = 'solid';
  let boxMark = null;
  let und = '';
  let undSt = 'solid';
  const ids = [];

  for (const m of ordered) {
    if (!m) continue;
    if (m.id) ids.push(m.id);
    const st = normalizeMarkStyles(m.styles);
    if (st.highlightColor) hl = st.highlightColor;
    if (st.textColor) txt = st.textColor;
    if (st.boxColor) {
      box = st.boxColor;
      boxSt = st.boxStyle || 'solid';
      boxMark = m;
    }
    if (st.underlineColor) {
      und = st.underlineColor;
      undSt = st.underlineStyle || 'solid';
    }
  }

  return {
    hl,
    txt,
    box,
    boxSt,
    boxStart: Boolean(boxMark && segStart <= boxMark.startOffset),
    boxEnd: Boolean(boxMark && segEnd >= boxMark.endOffset),
    und,
    undSt,
    ids
  };
}

/**
 * Aplica todas as marcações simultâneas (até 4 camadas combinadas + sobreposição livre)
 * sobre um contêiner HTML da réplica da Exegese.
 */
export function applyExegesisMarksToElement(rootEl, marks = []) {
  if (!rootEl) return 0;
  unwrapExegesisMarks(rootEl);

  const validMarks = (Array.isArray(marks) ? marks : []).filter((m) => (
    m &&
    Number(m.endOffset) > Number(m.startOffset) &&
    hasAnyMarkStyle(m.styles)
  ));

  if (!validMarks.length) return 0;

  const { nodes } = collectValidTextNodes(rootEl);
  if (!nodes.length) return 0;

  let wrappedCount = 0;

  for (let i = 0; i < nodes.length; i++) {
    const entry = nodes[i];
    const overlapping = validMarks.filter((m) => m.endOffset > entry.start && m.startOffset < entry.end);
    if (!overlapping.length) continue;

    const cutSet = new Set([entry.start, entry.end]);
    for (const m of overlapping) {
      if (m.startOffset > entry.start && m.startOffset < entry.end) cutSet.add(m.startOffset);
      if (m.endOffset > entry.start && m.endOffset < entry.end) cutSet.add(m.endOffset);
    }
    const cuts = Array.from(cutSet).sort((a, b) => a - b);

    const frag = document.createDocumentFragment();
    const rawStr = entry.node.nodeValue || '';

    for (let c = 0; c < cuts.length - 1; c++) {
      const a = cuts[c];
      const b = cuts[c + 1];
      if (b <= a) continue;

      const sliceText = rawStr.slice(a - entry.start, b - entry.start);
      if (!sliceText) continue;

      const covering = overlapping.filter((m) => m.startOffset <= a && m.endOffset >= b);
      if (!covering.length) {
        frag.appendChild(document.createTextNode(sliceText));
        continue;
      }

      const merged = mergeCoveringMarks(covering, a, b);
      const span = document.createElement('span');
      span.className = 'exg-mk';
      if (merged.hl) span.setAttribute('data-mk-hl', merged.hl);
      if (merged.txt) span.setAttribute('data-mk-txt', merged.txt);
      if (merged.box) {
        span.setAttribute('data-mk-box', merged.box);
        span.setAttribute('data-mk-box-st', merged.boxSt);
        if (merged.boxStart) span.setAttribute('data-mk-box-s', '1');
        if (merged.boxEnd) span.setAttribute('data-mk-box-e', '1');
      }
      if (merged.und) {
        span.setAttribute('data-mk-und', merged.und);
        span.setAttribute('data-mk-und-st', merged.undSt);
      }
      if (merged.ids.length) {
        span.setAttribute('data-mk-ids', merged.ids.join(','));
      }
      span.textContent = sliceText;
      frag.appendChild(span);
      wrappedCount++;
    }

    if (entry.node.parentNode) {
      entry.node.parentNode.replaceChild(frag, entry.node);
    }
  }

  return wrappedCount;
}

/**
 * Extrai retângulos normalizados (0..1) de uma seleção feita sobre `.lib-pdf-text-layer`
 * dentro da réplica da Biblioteca na Exegese.
 */
export function extractPdfSelectionRects(range, textLayerEl) {
  if (!range || !textLayerEl) return [];
  const layerRect = textLayerEl.getBoundingClientRect();
  if (!layerRect || layerRect.width < 20 || layerRect.height < 20) return [];

  const rawRects = Array.from(range.getClientRects ? range.getClientRects() : []);
  if (!rawRects.length) return [];

  const norm = [];
  for (const r of rawRects) {
    if (!r || r.width < 2 || r.height < 2) continue;
    const left = Math.max(layerRect.left, r.left);
    const right = Math.min(layerRect.right, r.right);
    const top = Math.max(layerRect.top, r.top);
    const bottom = Math.min(layerRect.bottom, r.bottom);
    if (right <= left + 1 || bottom <= top + 1) continue;

    norm.push({
      x: Math.max(0, Math.min(1, (left - layerRect.left) / layerRect.width)),
      y: Math.max(0, Math.min(1, (top - layerRect.top) / layerRect.height)),
      w: Math.max(0.004, Math.min(1, (right - left) / layerRect.width)),
      h: Math.max(0.006, Math.min(1, (bottom - top) / layerRect.height))
    });
  }

  // Mescla fragmentos horizontais contíguos na mesma linha para deixar caixas e sublinhados limpos
  norm.sort((a, b) => (Math.abs(a.y - b.y) <= 0.008 ? a.x - b.x : a.y - b.y));
  const merged = [];
  for (const r of norm) {
    const prev = merged[merged.length - 1];
    if (
      prev &&
      Math.abs(prev.y - r.y) <= Math.max(0.008, Math.min(prev.h, r.h) * 0.5) &&
      r.x <= (prev.x + prev.w + 0.015)
    ) {
      const nextRight = Math.max(prev.x + prev.w, r.x + r.w);
      const nextTop = Math.min(prev.y, r.y);
      const nextBottom = Math.max(prev.y + prev.h, r.y + r.h);
      prev.y = nextTop;
      prev.w = nextRight - prev.x;
      prev.h = nextBottom - nextTop;
    } else {
      merged.push({ ...r });
    }
  }
  return merged;
}

/**
 * Renderiza marcações simultâneas (Realce, Cor da letra com mix-blend-mode, Caixa e Linha abaixo)
 * sobre uma página de PDF dentro da réplica da Exegese.
 */
export function renderPdfExegesisMarks(layerEl, marks = []) {
  if (!layerEl) return 0;
  layerEl.innerHTML = '';

  const valid = (Array.isArray(marks) ? marks : []).filter(
    (m) => m && Array.isArray(m.pdfRects) && m.pdfRects.length > 0 && hasAnyMarkStyle(m.styles)
  );
  if (!valid.length) return 0;

  const frag = document.createDocumentFragment();
  let count = 0;

  for (const m of valid) {
    const st = normalizeMarkStyles(m.styles);
    for (const r of m.pdfRects) {
      const leftPct = `${(Math.max(0, Math.min(1, Number(r.x) || 0)) * 100).toFixed(3)}%`;
      const topPct = `${(Math.max(0, Math.min(1, Number(r.y) || 0)) * 100).toFixed(3)}%`;
      const widthPct = `${(Math.max(0.005, Math.min(1, Number(r.w) || 0.02)) * 100).toFixed(3)}%`;
      const heightPct = `${(Math.max(0.006, Math.min(1, Number(r.h) || 0.02)) * 100).toFixed(3)}%`;

      if (st.highlightColor) {
        const hl = document.createElement('div');
        hl.className = 'exg-pdf-mk-hl';
        hl.setAttribute('data-mk-hl', st.highlightColor);
        hl.setAttribute('data-mk-id', m.id);
        hl.style.left = leftPct;
        hl.style.top = topPct;
        hl.style.width = widthPct;
        hl.style.height = heightPct;
        frag.appendChild(hl);
      }

      if (st.textColor) {
        const tc = document.createElement('div');
        tc.className = 'exg-pdf-mk-txt';
        tc.setAttribute('data-mk-txt', st.textColor);
        tc.setAttribute('data-mk-id', m.id);
        tc.style.left = leftPct;
        tc.style.top = topPct;
        tc.style.width = widthPct;
        tc.style.height = heightPct;
        frag.appendChild(tc);
      }

      if (st.boxColor || st.underlineColor) {
        const deco = document.createElement('div');
        deco.className = 'exg-pdf-mk-deco';
        if (st.boxColor) {
          deco.setAttribute('data-mk-box', st.boxColor);
          deco.setAttribute('data-mk-box-st', st.boxStyle || 'solid');
        }
        if (st.underlineColor) {
          deco.setAttribute('data-mk-und', st.underlineColor);
          deco.setAttribute('data-mk-und-st', st.underlineStyle || 'solid');
        }
        deco.setAttribute('data-mk-id', m.id);
        deco.style.left = leftPct;
        deco.style.top = topPct;
        deco.style.width = widthPct;
        deco.style.height = heightPct;
        frag.appendChild(deco);
      }
      count++;
    }
  }

  layerEl.appendChild(frag);
  return count;
}

/**
 * Lê a seleção atual do usuário se ela pertencer a um `.exg-markup-root` dentro de `scopeEl`.
 */
export function readSelectionInsideExegesis(scopeEl) {
  if (!scopeEl || typeof window === 'undefined' || !window.getSelection) return null;
  const sel = window.getSelection();
  if (!sel || sel.isCollapsed || sel.rangeCount <= 0) return null;

  const quote = String(sel.toString() || '').replace(/\s+/g, ' ').trim();
  if (!quote || quote.length < 1) return null;

  const range = sel.getRangeAt(0);
  const common = range.commonAncestorContainer;
  const commonEl = common && common.nodeType === 1 ? common : (common && common.parentElement);
  if (!commonEl || !scopeEl.contains(commonEl)) return null;

  const rootEl = commonEl.closest('.exg-markup-root');
  if (!rootEl || !scopeEl.contains(rootEl)) return null;

  const targetKey = rootEl.getAttribute('data-exg-target-key') || '';
  if (!targetKey) return null;

  const resourceKind = rootEl.getAttribute('data-exg-kind') || 'bible';
  const modulePath = rootEl.getAttribute('data-exg-mod-path') || '';
  const moduleLabel = rootEl.getAttribute('data-exg-mod-label') || '';
  const book = Number(rootEl.getAttribute('data-exg-book')) || 0;
  const chapter = Number(rootEl.getAttribute('data-exg-chapter')) || 0;
  const verse = Number(rootEl.getAttribute('data-exg-verse')) || 0;
  const entryWord = rootEl.getAttribute('data-exg-word') || '';
  const pageNumber = Number(rootEl.getAttribute('data-exg-page')) || 0;
  const chapterIndexRaw = rootEl.getAttribute('data-exg-ch-idx');
  const chapterIndex = chapterIndexRaw !== null && chapterIndexRaw !== '' ? Number(chapterIndexRaw) : -1;

  const isPdfLayer = resourceKind === 'library_pdf' || rootEl.classList.contains('lib-pdf-text-layer');
  let startOffset = 0;
  let endOffset = quote.length;
  let pdfRects = [];

  if (isPdfLayer) {
    pdfRects = extractPdfSelectionRects(range, rootEl);
    if (!pdfRects.length) return null;
  } else {
    const s = computeFlatOffset(rootEl, range.startContainer, range.startOffset);
    const e = computeFlatOffset(rootEl, range.endContainer, range.endOffset);
    startOffset = Math.min(s, e);
    endOffset = Math.max(s, e);
    if (endOffset <= startOffset) return null;
  }

  const rect = range.getBoundingClientRect();

  return {
    rootEl,
    targetKey,
    resourceKind,
    modulePath,
    moduleLabel,
    book,
    chapter,
    verse,
    entryWord,
    pageNumber,
    chapterIndex,
    startOffset,
    endOffset,
    quote,
    pdfRects,
    rect
  };
}

// ============================================================================
// BARRA FLUTUANTE DE MARCAÇÃO SIMULTÂNEA (4 CAMADAS + PRESETS + +NOTA)
// ============================================================================

export function createExegesisMarkupController({
  scopeEl,
  onMarksChanged = () => {},
  onCreateNoteFromSelection = () => {},
  onToast = () => {}
} = {}) {
  if (!scopeEl) return { destroy() {}, hide() {}, openForSelection() {} };

  let destroyed = false;
  let activeSel = null;
  let selectionDebounce = null;
  let presets = [];
  let expanded = false;

  const draft = {
    highlightColor: 'yellow',
    textColor: '',
    boxColor: '',
    boxStyle: 'solid',
    underlineColor: '',
    underlineStyle: 'solid'
  };

  const dock = document.createElement('div');
  dock.className = 'exg-mk-dock hidden';
  dock.setAttribute('data-bref-skip', '1');
  dock.setAttribute('data-ai-no-translate', '1');
  document.body.appendChild(dock);

  function hide() {
    activeSel = null;
    expanded = false;
    dock.classList.add('hidden');
  }

  function clearBrowserSelection() {
    try {
      const s = window.getSelection && window.getSelection();
      if (s && typeof s.removeAllRanges === 'function') s.removeAllRanges();
    } catch (err) {
      // ignora
    }
  }

  async function refreshPresets() {
    presets = await listStylePresets().catch(() => []);
  }

  function buildSwatchRow(layerKey, palette, selectedId) {
    return `
      <div class="exg-mk-swatches">
        <button type="button" class="exg-mk-swatch exg-mk-swatch--none${!selectedId ? ' is-active' : ''}" data-mk-pick="${layerKey}" data-mk-val="" title="Nenhum">&times;</button>
        ${palette.map((c) => `
          <button
            type="button"
            class="exg-mk-swatch${selectedId === c.id ? ' is-active' : ''}"
            data-mk-pick="${layerKey}"
            data-mk-val="${c.id}"
            style="--sw:${c.swatch};"
            title="${escapeHtml(c.label)}"
            aria-label="${escapeHtml(c.label)}"
          ></button>
        `).join('')}
      </div>
    `;
  }

  function buildPreviewStyleAttrs() {
    const attrs = [];
    if (draft.highlightColor) attrs.push(`data-mk-hl="${draft.highlightColor}"`);
    if (draft.textColor) attrs.push(`data-mk-txt="${draft.textColor}"`);
    if (draft.boxColor) {
      attrs.push(`data-mk-box="${draft.boxColor}"`);
      attrs.push(`data-mk-box-st="${draft.boxStyle || 'solid'}"`);
      attrs.push('data-mk-box-s="1"');
      attrs.push('data-mk-box-e="1"');
    }
    if (draft.underlineColor) {
      attrs.push(`data-mk-und="${draft.underlineColor}"`);
      attrs.push(`data-mk-und-st="${draft.underlineStyle || 'solid'}"`);
    }
    return attrs.join(' ');
  }

  function renderDock() {
    if (destroyed || !activeSel) {
      dock.classList.add('hidden');
      return;
    }

    const previewTxt = activeSel.quote.length > 42
      ? `${activeSel.quote.slice(0, 40).trim()}…`
      : activeSel.quote;
    const canApply = hasAnyMarkStyle(draft);

    dock.innerHTML = `
      <div class="exg-mk-dock-head">
        <span class="exg-mk-preview-wrap">
          <span class="exg-mk" ${buildPreviewStyleAttrs()}>${escapeHtml(previewTxt)}</span>
        </span>
        <div class="exg-mk-dock-quick">
          <button type="button" class="exg-mk-btn exg-mk-btn--primary" id="exg-mk-apply" ${canApply ? '' : 'disabled'}>Aplicar</button>
          <button type="button" class="exg-mk-btn exg-mk-btn--note" id="exg-mk-note" title="Criar nota ancorada neste trecho">+ Nota</button>
          <button type="button" class="exg-mk-btn" id="exg-mk-toggle">${expanded ? 'Recolher' : '4 Estilos'}</button>
          <button type="button" class="exg-mk-btn" id="exg-mk-clear" title="Remover marcações deste trecho">Limpar</button>
          <button type="button" class="exg-mk-btn exg-mk-btn--icon" id="exg-mk-close" aria-label="Fechar">&times;</button>
        </div>
      </div>

      <div class="exg-mk-presets-row">
        ${presets.map((p) => `
          <button type="button" class="exg-mk-preset-chip" data-mk-preset="${escapeHtml(p.id)}" title="Aplicar combinação ${escapeHtml(p.name)}">
            ${escapeHtml(p.name)}
          </button>
        `).join('')}
        ${expanded ? '<button type="button" class="exg-mk-preset-chip exg-mk-preset-chip--save" id="exg-mk-save-preset">+ Salvar estilo</button>' : ''}
      </div>

      ${expanded ? `
        <div class="exg-mk-layers">
          <div class="exg-mk-layer-row">
            <span class="exg-mk-layer-lbl">1. Realce</span>
            ${buildSwatchRow('highlightColor', MARK_HIGHLIGHT_COLORS, draft.highlightColor)}
          </div>

          <div class="exg-mk-layer-row">
            <span class="exg-mk-layer-lbl">2. Cor da letra</span>
            ${buildSwatchRow('textColor', MARK_ACCENT_COLORS, draft.textColor)}
          </div>

          <div class="exg-mk-layer-row">
            <span class="exg-mk-layer-lbl">3. Caixa</span>
            <div class="exg-mk-layer-body">
              ${buildSwatchRow('boxColor', MARK_ACCENT_COLORS, draft.boxColor)}
              <div class="exg-mk-styles-row">
                ${MARK_BOX_STYLES.map((st) => `
                  <button type="button" class="exg-mk-style-btn${draft.boxStyle === st.id ? ' is-active' : ''}" data-mk-box-st="${st.id}">${escapeHtml(st.label)}</button>
                `).join('')}
              </div>
            </div>
          </div>

          <div class="exg-mk-layer-row">
            <span class="exg-mk-layer-lbl">4. Linha abaixo</span>
            <div class="exg-mk-layer-body">
              ${buildSwatchRow('underlineColor', MARK_ACCENT_COLORS, draft.underlineColor)}
              <div class="exg-mk-styles-row">
                ${MARK_UNDERLINE_STYLES.map((st) => `
                  <button type="button" class="exg-mk-style-btn${draft.underlineStyle === st.id ? ' is-active' : ''}" data-mk-und-st="${st.id}">${escapeHtml(st.label)}</button>
                `).join('')}
              </div>
            </div>
          </div>
        </div>
      ` : ''}
    `;

    dock.classList.remove('hidden');
  }

  async function applyDraftToSelection(customStyles = null, { mergeStyles = true } = {}) {
    if (!activeSel) return;
    const styles = normalizeMarkStyles(customStyles || draft);
    if (!hasAnyMarkStyle(styles)) {
      onToast('Escolha ao menos um estilo (realce, cor da letra, caixa ou linha abaixo).');
      return;
    }

    const selSnap = activeSel;
    try {
      await saveExegesisMark({
        targetKey: selSnap.targetKey,
        resourceKind: selSnap.resourceKind,
        modulePath: selSnap.modulePath,
        moduleLabel: selSnap.moduleLabel,
        book: selSnap.book,
        chapter: selSnap.chapter,
        verse: selSnap.verse,
        entryWord: selSnap.entryWord,
        pageNumber: selSnap.pageNumber,
        chapterIndex: selSnap.chapterIndex,
        startOffset: selSnap.startOffset,
        endOffset: selSnap.endOffset,
        quote: selSnap.quote,
        pdfRects: selSnap.pdfRects,
        styles,
        mergeStyles
      });
      clearBrowserSelection();
      hide();
      onMarksChanged(selSnap.targetKey);
      onToast('Marcação salva na Exegese.');
    } catch (err) {
      onToast((err && err.message) || 'Não foi possível salvar a marcação.');
    }
  }

  dock.addEventListener('mousedown', (ev) => {
    // Impede que o toque na barra limpe a seleção de texto antes da ação
    ev.preventDefault();
  });

  dock.addEventListener('click', async (ev) => {
    const pickBtn = ev.target.closest('[data-mk-pick]');
    if (pickBtn) {
      const k = pickBtn.getAttribute('data-mk-pick');
      const v = pickBtn.getAttribute('data-mk-val') || '';
      if (k && Object.prototype.hasOwnProperty.call(draft, k)) {
        draft[k] = v;
        renderDock();
      }
      return;
    }

    const boxStBtn = ev.target.closest('[data-mk-box-st]');
    if (boxStBtn) {
      draft.boxStyle = boxStBtn.getAttribute('data-mk-box-st') || 'solid';
      if (!draft.boxColor) draft.boxColor = 'blue';
      renderDock();
      return;
    }

    const undStBtn = ev.target.closest('[data-mk-und-st]');
    if (undStBtn) {
      draft.underlineStyle = undStBtn.getAttribute('data-mk-und-st') || 'solid';
      if (!draft.underlineColor) draft.underlineColor = 'red';
      renderDock();
      return;
    }

    const presetBtn = ev.target.closest('[data-mk-preset]');
    if (presetBtn) {
      const pid = presetBtn.getAttribute('data-mk-preset');
      const found = presets.find((p) => p.id === pid);
      if (found && found.styles) {
        Object.assign(draft, normalizeMarkStyles(found.styles));
        await applyDraftToSelection(found.styles, { mergeStyles: false });
      }
      return;
    }

    if (ev.target.closest('#exg-mk-apply')) {
      await applyDraftToSelection(draft, { mergeStyles: true });
      return;
    }

    if (ev.target.closest('#exg-mk-toggle')) {
      expanded = !expanded;
      renderDock();
      return;
    }

    if (ev.target.closest('#exg-mk-note')) {
      const selSnap = activeSel;
      clearBrowserSelection();
      hide();
      if (selSnap) onCreateNoteFromSelection(selSnap);
      return;
    }

    if (ev.target.closest('#exg-mk-clear')) {
      const selSnap = activeSel;
      if (!selSnap) return;
      const removed = await clearMarksInRange(selSnap.targetKey, selSnap.startOffset, selSnap.endOffset);
      clearBrowserSelection();
      hide();
      onMarksChanged(selSnap.targetKey);
      onToast(removed > 0 ? `${removed} marcação(ões) removida(s).` : 'Nenhuma marcação encontrada neste trecho.');
      return;
    }

    if (ev.target.closest('#exg-mk-save-preset')) {
      if (!hasAnyMarkStyle(draft)) {
        onToast('Configure ao menos um estilo antes de salvar.');
        return;
      }
      const name = window.prompt('Nome para este estilo rápido combinado (ex.: Promessa, Verbo, Citação):', '');
      if (!name || !name.trim()) return;
      try {
        await saveStylePreset(name.trim(), draft);
        await refreshPresets();
        renderDock();
        onToast(`Estilo "${name.trim()}" salvo.`);
      } catch (err) {
        onToast((err && err.message) || 'Não foi possível salvar o estilo.');
      }
      return;
    }

    if (ev.target.closest('#exg-mk-close')) {
      clearBrowserSelection();
      hide();
    }
  });

  async function syncFromCurrentSelection() {
    if (destroyed) return;
    const found = readSelectionInsideExegesis(scopeEl);
    if (!found) {
      if (!expanded && activeSel) hide();
      return;
    }
    if (!presets.length) await refreshPresets();
    activeSel = found;
    renderDock();
  }

  const onSelectionChange = () => {
    if (destroyed) return;
    if (selectionDebounce) window.clearTimeout(selectionDebounce);
    selectionDebounce = window.setTimeout(() => {
      syncFromCurrentSelection();
    }, 180);
  };

  // Permite clicar em uma marcação já aplicada para removê-la rapidamente se não houver nova seleção
  const onScopeClick = async (ev) => {
    if (destroyed) return;
    const mkSpan = ev.target.closest('.exg-mk[data-mk-ids]');
    if (!mkSpan) return;
    const sel = window.getSelection && window.getSelection();
    if (sel && !sel.isCollapsed && String(sel.toString() || '').trim()) return;

    // Se o usuário clicou em um link interno (Strong/Morf/Ref), deixa o link funcionar normalmente
    if (ev.target.closest('a, button, [data-strong], [data-morph], [data-lemma-lookup], [data-bible-ref], [data-dct-lookup]')) {
      return;
    }

    const rootEl = mkSpan.closest('.exg-markup-root');
    if (!rootEl) return;
    const ids = String(mkSpan.getAttribute('data-mk-ids') || '').split(',').filter(Boolean);
    if (!ids.length) return;

    // Carrega os estilos da marcação clicada na barra para facilitar edição ou remoção
    const targetKey = rootEl.getAttribute('data-exg-target-key') || '';
    if (!presets.length) await refreshPresets();
    const { nodes } = collectValidTextNodes(rootEl);
    const firstText = mkSpan.firstChild && mkSpan.firstChild.nodeType === 3 ? mkSpan.firstChild : null;
    const hitNode = firstText ? nodes.find((n) => n.node === firstText) : null;
    const sOff = hitNode ? hitNode.start : 0;
    const eOff = hitNode ? hitNode.end : (mkSpan.textContent || '').length;

    activeSel = {
      rootEl,
      targetKey,
      resourceKind: rootEl.getAttribute('data-exg-kind') || 'bible',
      modulePath: rootEl.getAttribute('data-exg-mod-path') || '',
      moduleLabel: rootEl.getAttribute('data-exg-mod-label') || '',
      book: Number(rootEl.getAttribute('data-exg-book')) || 0,
      chapter: Number(rootEl.getAttribute('data-exg-chapter')) || 0,
      verse: Number(rootEl.getAttribute('data-exg-verse')) || 0,
      entryWord: rootEl.getAttribute('data-exg-word') || '',
      pageNumber: Number(rootEl.getAttribute('data-exg-page')) || 0,
      chapterIndex: Number(rootEl.getAttribute('data-exg-ch-idx')) || -1,
      startOffset: sOff,
      endOffset: eOff,
      quote: String(mkSpan.textContent || '').trim(),
      pdfRects: [],
      rect: mkSpan.getBoundingClientRect()
    };

    draft.highlightColor = mkSpan.getAttribute('data-mk-hl') || '';
    draft.textColor = mkSpan.getAttribute('data-mk-txt') || '';
    draft.boxColor = mkSpan.getAttribute('data-mk-box') || '';
    draft.boxStyle = mkSpan.getAttribute('data-mk-box-st') || 'solid';
    draft.underlineColor = mkSpan.getAttribute('data-mk-und') || '';
    draft.underlineStyle = mkSpan.getAttribute('data-mk-und-st') || 'solid';
    expanded = true;
    renderDock();
  };

  document.addEventListener('selectionchange', onSelectionChange);
  scopeEl.addEventListener('click', onScopeClick);
  refreshPresets();

  return {
    hide,
    openForSelection: syncFromCurrentSelection,
    async removeMarkById(markId, targetKey = '') {
      await deleteExegesisMark(markId);
      onMarksChanged(targetKey);
    },
    async removePresetById(presetId) {
      await deleteStylePreset(presetId);
      await refreshPresets();
      renderDock();
    },
    destroy() {
      destroyed = true;
      if (selectionDebounce) window.clearTimeout(selectionDebounce);
      document.removeEventListener('selectionchange', onSelectionChange);
      scopeEl.removeEventListener('click', onScopeClick);
      dock.remove();
    }
  };
}

// FIM exegesis-markup-engine.js

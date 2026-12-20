/**
 * Editor manual de correção de PDF (100% local, sem IA).
 *
 * Recurso MANUAL, oferecido somente DEPOIS que o algoritmo automático
 * (etapas 1-3 do Organizador) tentou e o resultado ficou com erro/dúvida,
 * ou para refazer um livro que já gerou versão corrigida. Nunca é o caminho
 * principal antes da tentativa automática.
 *
 * Ferramentas:
 * - "rotated": folha dupla girada — caixa sobre as duas páginas viradas,
 *   divisória arrastável entre a parte de cima e a de baixo, escolha do
 *   sentido de giro (horário/anti-horário) com prévia da orientação final.
 * - "spread": páginas duplas — caixa de recorte página a página (cortando o
 *   que não faz parte da folha) e calha central visível e arrastável, com
 *   prévia das duas metades.
 * - "ocr": caixas somente sobre regiões de texto (várias por página) para
 *   OCR local; o resultado mantém a imagem original com camada de texto.
 *
 * Contrato consumido (implementado por outra frente em
 * www/js/formats/library-pdf-ocr-service.js):
 * - applyManualSpreadFix(book, specs, options)
 *     -> { ok, outputPath, message }
 *     specs = [{ pageIndex, mode: 'rotated'|'spread',
 *                crop: { x, y, w, h } (0-1), gutterX (0-1 dentro do crop),
 *                rotateDirection: 'cw'|'ccw'|null,
 *                topHalf: 'left'|'right'|null }]
 * - applyManualOcrRegions(book, regionsByPage, options)
 *     -> { ok, outputPath, message, pagesOcred }
 *     regionsByPage = [{ pageIndex, regions: [{ x, y, w, h } (0-1)] }]
 *
 * Convenção do gutterX no modo 'rotated': posição da calha dentro do recorte
 * JÁ GIRADO, da esquerda para a direita (0-1). Na tela a divisória é
 * horizontal (parte de cima / parte de baixo); a conversão é:
 *   girar no sentido horário ('cw'): parte de cima vai para a direita
 *     (topHalf: 'right') e gutterX = 1 - fração da divisória a partir do topo;
 *   girar no sentido anti-horário ('ccw'): parte de cima vai para a esquerda
 *     (topHalf: 'left') e gutterX = fração da divisória a partir do topo.
 *
 * Import por namespace de propósito: se as funções do contrato ainda não
 * existirem nesta versão, o editor abre normalmente e, ao aplicar, mostra
 * erro visível em pt-BR preservando as marcações (nada é enviado para IA).
 *
 * Camada visual: backdrop fixo com z-index 1590 — acima do Organizador
 * (.lib-ai-backdrop, 1530) e do seletor de pasta (1580), abaixo dos toasts
 * (1600). Escape/voltar e clique exato no fundo fecham somente esta camada
 * (contrato 4.5 do AGENTS.md), sem fechar o Organizador nem a Biblioteca.
 */

import * as pdfOcrService from '../formats/library-pdf-ocr-service.js';
import { getEffectivePdfOutputDir } from '../formats/library-pdf-ocr-service.js';
import { openPdfBook, renderPdfBookPage } from '../formats/library-service.js';
import { sanitizeUserMessage } from '../core/user-facing-error.js';

// Ordenação de páginas à prova de NaN: índice inválido nunca vira chave
// de marcação nem quebra a ordem (comparador com NaN é indefinido).
function safePageIndex(value) {
  const n = Math.trunc(Number(value));
  return Number.isFinite(n) && n >= 0 ? n : null;
}
function comparePageIndexes(a, b) {
  const na = safePageIndex(a);
  const nb = safePageIndex(b);
  if (na === null && nb === null) return 0;
  if (na === null) return 1;
  if (nb === null) return -1;
  return na - nb;
}
function sortedPageEntries(map) {
  return [...map.entries()]
    .filter(([pageIndex]) => safePageIndex(pageIndex) !== null)
    .sort((a, b) => comparePageIndexes(a[0], b[0]));
}

const MODES = [
  { id: 'rotated', label: 'Folha virada' },
  { id: 'spread', label: 'Páginas duplas' },
  { id: 'ocr', label: 'OCR por regiões' }
];

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function clamp01(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(1, n));
}

function round4(v) {
  return Number(clamp01(v).toFixed(4));
}

function normalizeBox(box) {
  const x = clamp01(box.x);
  const y = clamp01(box.y);
  const w = Math.max(0.005, Math.min(1 - x, Number(box.w) || 0));
  const h = Math.max(0.005, Math.min(1 - y, Number(box.h) || 0));
  return { x: round4(x), y: round4(y), w: round4(w), h: round4(h) };
}

function ensureEditorStyles() {
  if (typeof document === 'undefined') return;
  if (document.getElementById('lib-manual-fix-styles')) return;
  const style = document.createElement('style');
  style.id = 'lib-manual-fix-styles';
  style.textContent = `
    .lmfe-backdrop {
      position: fixed; inset: 0; z-index: 1590;
      background: rgba(12, 16, 22, 0.62);
      display: flex; align-items: center; justify-content: center;
      padding: 10px;
    }
    .lmfe-card {
      width: min(980px, 100%); max-height: 96dvh; height: 100%;
      border-radius: 14px;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.2));
      background: var(--bg-surface, #fbf9f4);
      color: var(--text-main, #1f2328);
      display: flex; flex-direction: column; overflow: hidden;
      box-shadow: 0 18px 44px rgba(0, 0, 0, 0.4);
    }
    .lmfe-head { padding: 10px 14px 6px; display: flex; flex-direction: column; gap: 7px;
      border-bottom: 1px solid var(--border, rgba(31, 35, 40, 0.14)); }
    .lmfe-title { font-size: 15px; font-weight: 800; }
    .lmfe-sub { font-size: 12px; color: var(--text-muted, #5b6470); line-height: 1.4; }
    .lmfe-row { display: flex; gap: 6px; flex-wrap: wrap; align-items: center; }
    .lmfe-toolbar { padding: 7px 14px; display: flex; gap: 6px; flex-wrap: wrap;
      align-items: center; border-bottom: 1px solid var(--border, rgba(31, 35, 40, 0.1)); }
    .lmfe-stage-wrap {
      flex: 1 1 auto; min-height: 180px; overflow: hidden; position: relative;
      display: flex; align-items: center; justify-content: center;
      container-type: size;
      background: repeating-conic-gradient(rgba(0,0,0,0.05) 0% 25%, transparent 0% 50%) 0 0/22px 22px;
      touch-action: none;
    }
    .lmfe-stage { position: relative; display: inline-block; line-height: 0;
      transform-origin: center center; }
    .lmfe-stage img { display: block; max-width: 94vw; max-height: 52dvh;
      max-width: min(94vw, 100cqw); max-height: min(58dvh, 100cqh);
      user-select: none; -webkit-user-drag: none; background: #fff; }
    .lmfe-overlay { position: absolute; inset: 0; }
    .lmfe-box {
      position: absolute; box-sizing: border-box;
      border: 2px solid var(--accent, #2563eb);
      background: rgba(37, 99, 235, 0.10);
      cursor: move; touch-action: none;
    }
    .lmfe-box--ocr { border-color: #15803d; background: rgba(21, 128, 61, 0.10); }
    .lmfe-box-tag {
      position: absolute; top: -1px; left: -1px; padding: 2px 7px;
      font-size: 11px; font-weight: 700; line-height: 1.3;
      background: var(--accent, #2563eb); color: #fff; border-radius: 0 0 7px 0;
      pointer-events: none; white-space: nowrap;
    }
    .lmfe-box--ocr .lmfe-box-tag { background: #15803d; }
    .lmfe-handle {
      position: absolute; width: 26px; height: 26px; margin: -13px 0 0 -13px;
      border-radius: 50%; background: #fff;
      border: 2px solid var(--accent, #2563eb);
      touch-action: none; z-index: 3;
    }
    .lmfe-box--ocr .lmfe-handle { border-color: #15803d; }
    .lmfe-gutter {
      position: absolute; z-index: 2; touch-action: none;
      background: rgba(217, 119, 6, 0.9);
    }
    .lmfe-gutter--v { top: 0; bottom: 0; width: 4px; margin-left: -2px; cursor: ew-resize; }
    .lmfe-gutter--h { left: 0; right: 0; height: 4px; margin-top: -2px; cursor: ns-resize; }
    .lmfe-gutter-tag {
      position: absolute; padding: 2px 7px; font-size: 11px; font-weight: 700;
      background: #d97706; color: #fff; border-radius: 6px; white-space: nowrap;
      pointer-events: none; line-height: 1.3;
    }
    .lmfe-panel {
      flex: 0 1 auto; max-height: 36dvh; overflow-y: auto;
      padding: 9px 14px; display: flex; flex-direction: column; gap: 8px;
      border-top: 1px solid var(--border, rgba(31, 35, 40, 0.12));
      font-size: 12.6px; line-height: 1.45;
    }
    .lmfe-previews { display: flex; gap: 10px; flex-wrap: wrap; }
    .lmfe-preview { display: flex; flex-direction: column; gap: 3px; align-items: center;
      font-size: 11.6px; font-weight: 700; color: var(--text-muted, #5b6470); }
    .lmfe-preview canvas { border: 1px solid var(--border, rgba(31,35,40,0.25));
      background: #fff; max-width: 200px; max-height: 200px; }
    .lmfe-error {
      padding: 8px 10px; border-radius: 8px; font-size: 12.6px; line-height: 1.45;
      border: 1px solid #b91c1c; color: #b91c1c; background: rgba(185, 28, 28, 0.07);
    }
    .lmfe-status { font-size: 12.6px; color: var(--text-muted, #5b6470); line-height: 1.45; }
    .lmfe-foot {
      padding: 10px 14px; display: flex; gap: 8px; flex-wrap: wrap;
      align-items: center; justify-content: space-between;
      border-top: 1px solid var(--border, rgba(31, 35, 40, 0.14));
    }
    .lmfe-page-inp { width: 74px; min-height: 32px; text-align: center; }
  `;
  document.head.appendChild(style);
}

/**
 * Abre o editor manual acima da tela atual.
 * Resolve com { applied: true, outputPath, message, pagesOcred? } ao aplicar
 * com sucesso, ou null ao cancelar (sem salvar nada).
 */
export function openLibraryManualFixEditor({
  book,
  initialMode = 'spread',
  initialPageIndex = 0,
  pageCount: knownPageCount = 0,
  rightToLeft = false,
  onToast = () => {}
} = {}) {
  ensureEditorStyles();

  return new Promise((resolve) => {
    const state = {
      mode: MODES.some((m) => m.id === initialMode) ? initialMode : 'spread',
      pageIndex: Math.max(0, Math.trunc(Number(initialPageIndex) || 0)),
      pageCount: Math.max(0,
        Math.trunc(Number(knownPageCount) || Number(book && book.auditPageCount) ||
          Number(book && book.totalPages) || 0)),
      imageUrl: '',
      loading: true,
      loadError: '',
      applying: false,
      applyError: '',
      statusMsg: '',
      zoom: 1,
      pan: { x: 0, y: 0 },
      tool: 'draw', // 'draw' | 'pan'
      // Marcações por ferramenta (Map pageIndex -> marcação)
      spread: new Map(), // { crop, gutterX }
      rotated: new Map(), // { crop, dividerFrac, direction: 'cw'|'ccw' }
      ocr: new Map(), // [{ x, y, w, h }]
      history: []
    };
    const imageCache = new Map();
    let closed = false;
    let loadSeq = 0;
    let openedBook = false;

    const backdrop = document.createElement('div');
    backdrop.className = 'lmfe-backdrop';
    backdrop.id = 'lib-manual-fix-backdrop';
    // Inline para vencer folha antiga: acima do Organizador (1530) e do
    // seletor de pasta (1580); toasts (1600) continuam visíveis por cima.
    backdrop.style.zIndex = '1590';
    document.body.appendChild(backdrop);

    const title = (book && (book.title || book.fileName)) || 'PDF';

    function totalMarks() {
      let n = state.spread.size + state.rotated.size;
      for (const regions of state.ocr.values()) n += regions.length;
      return n;
    }

    function close(result) {
      if (closed) return;
      closed = true;
      window.removeEventListener('keydown', onKeyDown, true);
      backdrop.remove();
      resolve(result);
    }

    function requestCancel() {
      if (state.applying) {
        onToast('Aguarde: a correção manual está sendo aplicada localmente.');
        return;
      }
      if (totalMarks() > 0 &&
          !window.confirm('Cancelar a edição manual? As marcações desta sessão serão descartadas e nenhum arquivo será alterado.')) {
        return;
      }
      close(null);
    }

    function onKeyDown(ev) {
      if (ev.key !== 'Escape') return;
      // Fecha somente esta camada (a de cima), sem fechar o Organizador.
      ev.preventDefault();
      ev.stopPropagation();
      requestCancel();
    }
    window.addEventListener('keydown', onKeyDown, true);

    // ------------------------------------------------------------------
    // Histórico (desfazer marcação)
    // ------------------------------------------------------------------
    function snapshot() {
      return JSON.stringify({
        spread: [...state.spread.entries()],
        rotated: [...state.rotated.entries()],
        ocr: [...state.ocr.entries()]
      });
    }

    function pushHistory() {
      state.history.push(snapshot());
      if (state.history.length > 60) state.history.shift();
    }

    function undo() {
      const prev = state.history.pop();
      if (!prev) {
        onToast('Nada para desfazer.');
        return;
      }
      try {
        const data = JSON.parse(prev);
        state.spread = new Map(data.spread || []);
        state.rotated = new Map(data.rotated || []);
        state.ocr = new Map(data.ocr || []);
      } catch (err) { /* mantém marcações atuais */ }
      render();
    }

    // ------------------------------------------------------------------
    // Carregamento da imagem da página (mecanismo existente do leitor)
    // ------------------------------------------------------------------
    async function loadPage(pageIndex) {
      const seq = ++loadSeq;
      state.pageIndex = safePageIndex(pageIndex) ?? state.pageIndex;
      state.loadError = '';
      if (imageCache.has(state.pageIndex)) {
        state.imageUrl = imageCache.get(state.pageIndex);
        state.loading = false;
        render();
        return;
      }
      state.loading = true;
      state.imageUrl = '';
      render();
      try {
        if (!openedBook) {
          const info = await openPdfBook(book.path);
          openedBook = true;
          const count = Number(info && info.pageCount) || 0;
          if (count > 0) state.pageCount = count;
        }
        if (state.pageCount > 0 && state.pageIndex >= state.pageCount) {
          state.pageIndex = state.pageCount - 1;
        }
        const res = await renderPdfBookPage(book.path, state.pageIndex, {
          maxWidth: 1600,
          quality: 88,
          preferFile: false
        });
        if (closed || seq !== loadSeq) return;
        const url = (res && (res.imageUrl || res.dataUrl)) || '';
        if (!res || res.ok === false || !url) {
          throw new Error(sanitizeUserMessage(res && res.message, {
            fallback: 'Não foi possível renderizar esta página. Verifique se o PDF abre no leitor e tente de novo.'
          }));
        }
        imageCache.set(state.pageIndex, url);
        state.imageUrl = url;
      } catch (err) {
        if (closed || seq !== loadSeq) return;
        state.loadError = sanitizeUserMessage(err, {
          fallback: 'Não foi possível renderizar esta página neste aparelho. Toque em Tentar de novo; se repetir, verifique se o PDF abre no leitor.'
        });
        state.imageUrl = '';
      } finally {
        if (!closed && seq === loadSeq) {
          state.loading = false;
          render();
        }
      }
    }

    // ------------------------------------------------------------------
    // Marcações da página atual
    // ------------------------------------------------------------------
    function currentSpread() { return state.spread.get(state.pageIndex) || null; }
    function currentRotated() { return state.rotated.get(state.pageIndex) || null; }
    function currentRegions() { return state.ocr.get(state.pageIndex) || []; }

    function markedPagesForMode() {
      if (state.mode === 'spread') return [...state.spread.keys()].filter((p) => safePageIndex(p) !== null);
      if (state.mode === 'rotated') return [...state.rotated.keys()].filter((p) => safePageIndex(p) !== null);
      return [...state.ocr.entries()]
        .filter(([p, r]) => safePageIndex(p) !== null && r.length)
        .map(([p]) => p);
    }

    function setWholeSheet() {
      pushHistory();
      if (state.mode === 'spread') {
        const cur = currentSpread();
        state.spread.set(state.pageIndex, {
          crop: { x: 0, y: 0, w: 1, h: 1 },
          gutterX: cur ? cur.gutterX : 0.5
        });
      } else if (state.mode === 'rotated') {
        const cur = currentRotated();
        state.rotated.set(state.pageIndex, {
          crop: { x: 0, y: 0, w: 1, h: 1 },
          dividerFrac: cur ? cur.dividerFrac : 0.5,
          direction: cur ? cur.direction : 'cw'
        });
      }
      render();
    }

    function clearCurrentPage() {
      pushHistory();
      if (state.mode === 'spread') state.spread.delete(state.pageIndex);
      else if (state.mode === 'rotated') state.rotated.delete(state.pageIndex);
      else state.ocr.delete(state.pageIndex);
      render();
    }

    // ------------------------------------------------------------------
    // Renderização
    // ------------------------------------------------------------------
    function boxHtml(box, { tag = '', ocr = false, boxId = '' } = {}) {
      const handles = ['nw', 'ne', 'sw', 'se'].map((corner) => {
        const left = corner.includes('w') ? 0 : 100;
        const top = corner.includes('n') ? 0 : 100;
        return `<div class="lmfe-handle" data-lmfe-handle="${corner}" data-lmfe-box="${boxId}"
          style="left:${left}%;top:${top}%;" aria-hidden="true"></div>`;
      }).join('');
      return `
        <div class="lmfe-box${ocr ? ' lmfe-box--ocr' : ''}" data-lmfe-boxbody="${boxId}"
          style="left:${box.x * 100}%;top:${box.y * 100}%;width:${box.w * 100}%;height:${box.h * 100}%;">
          ${tag ? `<span class="lmfe-box-tag">${escapeHtml(tag)}</span>` : ''}
          ${handles}
        </div>`;
    }

    function overlayHtml() {
      if (state.mode === 'spread') {
        const spec = currentSpread();
        if (!spec) return '';
        const gx = (spec.crop.x + spec.crop.w * spec.gutterX) * 100;
        return `
          ${boxHtml(spec.crop, { tag: 'Recorte da folha dupla', boxId: 'crop' })}
          <div class="lmfe-gutter lmfe-gutter--v" data-lmfe-gutter="1"
            style="left:${gx}%;top:${spec.crop.y * 100}%;height:${spec.crop.h * 100}%;bottom:auto;"
            title="Arraste para ajustar onde separa as duas páginas">
            <span class="lmfe-gutter-tag" style="left:8px;top:6px;">calha — arraste</span>
          </div>`;
      }
      if (state.mode === 'rotated') {
        const spec = currentRotated();
        if (!spec) return '';
        const dy = (spec.crop.y + spec.crop.h * spec.dividerFrac) * 100;
        return `
          ${boxHtml(spec.crop, { tag: 'Duas páginas viradas', boxId: 'crop' })}
          <div class="lmfe-gutter lmfe-gutter--h" data-lmfe-gutter="1"
            style="top:${dy}%;left:${spec.crop.x * 100}%;width:${spec.crop.w * 100}%;right:auto;"
            title="Arraste para ajustar a divisão entre a parte de cima e a de baixo">
            <span class="lmfe-gutter-tag" style="left:6px;top:8px;">divisão cima/baixo — arraste</span>
          </div>
          <span class="lmfe-box-tag" style="position:absolute;pointer-events:none;left:${spec.crop.x * 100}%;top:${spec.crop.y * 100}%;border-radius:0 0 7px 0;">parte de cima</span>
          <span class="lmfe-box-tag" style="position:absolute;pointer-events:none;left:${spec.crop.x * 100}%;top:calc(${dy}% + 6px);border-radius:7px;">parte de baixo</span>`;
      }
      return currentRegions().map((region, i) =>
        boxHtml(region, { tag: `Texto ${i + 1}`, ocr: true, boxId: `ocr-${i}` })).join('');
    }

    function panelHtml() {
      const marked = markedPagesForMode().sort(comparePageIndexes);
      const markedHtml = marked.length
        ? `<div class="lmfe-row"><span><strong>Páginas marcadas nesta ferramenta:</strong></span>
            ${marked.map((p) => `<button type="button" class="lib-chip${p === state.pageIndex ? ' is-active' : ''}" data-lmfe-goto="${p}">${p + 1}</button>`).join('')}
          </div>`
        : '<div class="lmfe-status">Nenhuma página marcada nesta ferramenta ainda.</div>';

      if (state.mode === 'spread') {
        const spec = currentSpread();
        return `
          <div><strong>Páginas duplas:</strong> arraste sobre a folha para desenhar a caixa de recorte
          (cortando margens e o que não faz parte das duas páginas), depois arraste a
          <strong>calha</strong> laranja até o meio, onde as páginas se separam.
          Repita página a página nas folhas que precisam. A formatação original é preservada:
          o recorte é vetorial, sem recomprimir a imagem.</div>
          ${spec ? `<div class="lmfe-previews">
              <div class="lmfe-preview"><canvas id="lmfe-prev-left" width="220" height="280"></canvas><span>${rightToLeft ? 'Primeira página (direita)' : 'Página da esquerda'}</span></div>
              <div class="lmfe-preview"><canvas id="lmfe-prev-right" width="220" height="280"></canvas><span>${rightToLeft ? 'Segunda página (esquerda)' : 'Página da direita'}</span></div>
            </div>` : '<div class="lmfe-status">Esta página ainda não tem recorte. Arraste sobre a folha ou toque em "Usar folha inteira".</div>'}
          ${markedHtml}`;
      }

      if (state.mode === 'rotated') {
        const spec = currentRotated();
        const dir = spec ? spec.direction : 'cw';
        return `
          <div><strong>Folha dupla virada:</strong> arraste a caixa sobre as duas páginas viradas e ajuste a
          divisória entre a <strong>parte de cima</strong> e a <strong>parte de baixo</strong>.
          Depois escolha o sentido de girar até o texto ficar em pé — confira na prévia qual parte
          fica à esquerda e qual fica à direita.</div>
          <div class="lmfe-row" role="group" aria-label="Sentido de girar a folha">
            <button type="button" class="lib-chip${dir === 'cw' ? ' is-active' : ''}" data-lmfe-dir="cw" aria-pressed="${dir === 'cw'}">
              Girar p/ direita (horário)
            </button>
            <button type="button" class="lib-chip${dir === 'ccw' ? ' is-active' : ''}" data-lmfe-dir="ccw" aria-pressed="${dir === 'ccw'}">
              Girar p/ esquerda (anti-horário)
            </button>
          </div>
          <div class="lmfe-status">${dir === 'cw'
            ? 'Girando no sentido horário: a parte de baixo fica à esquerda e a parte de cima fica à direita.'
            : 'Girando no sentido anti-horário: a parte de cima fica à esquerda e a parte de baixo fica à direita.'}</div>
          ${spec ? `<div class="lmfe-previews">
              <div class="lmfe-preview"><canvas id="lmfe-prev-left" width="220" height="280"></canvas><span>Página da esquerda (após girar)</span></div>
              <div class="lmfe-preview"><canvas id="lmfe-prev-right" width="220" height="280"></canvas><span>Página da direita (após girar)</span></div>
            </div>` : '<div class="lmfe-status">Esta página ainda não tem caixa. Arraste sobre as duas páginas viradas ou toque em "Usar folha inteira".</div>'}
          ${markedHtml}`;
      }

      const regions = currentRegions();
      return `
        <div><strong>OCR por regiões (local):</strong> desenhe caixas <strong>somente sobre as regiões de texto</strong>
        (várias por página, se precisar). O OCR roda no próprio aparelho, só dentro das caixas, e o
        resultado mantém a imagem original da página com a camada de texto por cima — a formatação
        original é preservada. Pode demorar em livros grandes.</div>
        ${regions.length ? `<div class="lmfe-row">
            ${regions.map((_, i) => `<span class="lib-chip is-active">Texto ${i + 1}
              <button type="button" data-lmfe-del-region="${i}" aria-label="Apagar caixa Texto ${i + 1}"
                style="border:0;background:transparent;color:inherit;font-weight:800;cursor:pointer;padding:0 2px;">×</button></span>`).join('')}
          </div>` : '<div class="lmfe-status">Nenhuma caixa de texto nesta página. Arraste sobre uma região de texto para marcar.</div>'}
        ${markedHtml}`;
    }

    function render() {
      if (closed) return;
      const pageLabel = state.pageCount > 0
        ? `Página ${state.pageIndex + 1} de ${state.pageCount}`
        : `Página ${state.pageIndex + 1}`;
      const markedCount = markedPagesForMode().length;

      backdrop.innerHTML = `
        <div class="lmfe-card" role="dialog" aria-modal="true" aria-label="Editar manualmente">
          <div class="lmfe-head">
            <div class="lmfe-row" style="justify-content:space-between;">
              <span class="lmfe-title">Editar manualmente — ${escapeHtml(title)}</span>
              <button type="button" class="lib-btn lib-btn--sm" id="lmfe-cancel-top">Cancelar</button>
            </div>
            <div class="lmfe-sub">
              Recurso manual, para depois da tentativa automática do aplicativo: use quando a correção
              automática não ficou boa. Tudo é feito localmente, sem IA e sem internet; o arquivo
              original nunca é alterado — um novo PDF corrigido é salvo na pasta de destino.
            </div>
            <div class="lmfe-row" role="tablist" aria-label="Ferramenta manual">
              ${MODES.map((m) => `
                <button type="button" class="lib-chip${state.mode === m.id ? ' is-active' : ''}"
                  data-lmfe-mode="${m.id}" role="tab" aria-selected="${state.mode === m.id}">${m.label}</button>
              `).join('')}
            </div>
          </div>

          <div class="lmfe-toolbar">
            <button type="button" class="lib-btn lib-btn--sm" id="lmfe-prev" ${state.pageIndex <= 0 || state.loading ? 'disabled' : ''}>Anterior</button>
            <span style="font-size:12.6px;font-weight:700;">${pageLabel}</span>
            <input type="number" class="lib-search-input lmfe-page-inp" id="lmfe-page-inp"
              min="1" ${state.pageCount ? `max="${state.pageCount}"` : ''} value="${state.pageIndex + 1}"
              aria-label="Ir para a página" />
            <button type="button" class="lib-btn lib-btn--sm" id="lmfe-go">Ir</button>
            <button type="button" class="lib-btn lib-btn--sm" id="lmfe-next"
              ${(state.pageCount > 0 && state.pageIndex >= state.pageCount - 1) || state.loading ? 'disabled' : ''}>Próxima</button>
            <span style="flex:1;"></span>
            <button type="button" class="lib-btn lib-btn--sm" id="lmfe-zoom-out" aria-label="Diminuir zoom">−</button>
            <span style="font-size:12.6px;">${Math.round(state.zoom * 100)}%</span>
            <button type="button" class="lib-btn lib-btn--sm" id="lmfe-zoom-in" aria-label="Aumentar zoom">+</button>
            <button type="button" class="lib-btn lib-btn--sm${state.tool === 'pan' ? ' lib-btn--soft' : ''}" id="lmfe-pan"
              aria-pressed="${state.tool === 'pan'}" title="Arrastar a tela ampliada sem desenhar">Mover tela</button>
            <button type="button" class="lib-btn lib-btn--sm" id="lmfe-undo" ${state.history.length ? '' : 'disabled'}>Desfazer</button>
            ${state.mode !== 'ocr' ? '<button type="button" class="lib-btn lib-btn--sm" id="lmfe-whole">Usar folha inteira</button>' : ''}
            <button type="button" class="lib-btn lib-btn--sm" id="lmfe-clear-page">Limpar página</button>
          </div>

          <div class="lmfe-stage-wrap" id="lmfe-stage-wrap">
            ${state.loading ? '<div class="lmfe-status" style="padding:24px;">Renderizando a página...</div>'
              : state.loadError ? `<div style="padding:24px;max-width:520px;">
                  <div class="lmfe-error">${escapeHtml(state.loadError)}</div>
                  <div class="lmfe-row" style="margin-top:10px;">
                    <button type="button" class="lib-btn lib-btn--primary lib-btn--sm" id="lmfe-retry">Tentar de novo</button>
                  </div>
                </div>`
              : `<div class="lmfe-stage" id="lmfe-stage"
                   style="transform: translate(${state.pan.x}px, ${state.pan.y}px) scale(${state.zoom});">
                  <img id="lmfe-img" decoding="async" src="${escapeHtml(state.imageUrl)}" alt="Página ${state.pageIndex + 1} do PDF" draggable="false" />
                  <div class="lmfe-overlay" id="lmfe-overlay">${overlayHtml()}</div>
                </div>`}
          </div>

          <div class="lmfe-panel" id="lmfe-panel">
            ${state.applyError ? `<div class="lmfe-error">${escapeHtml(state.applyError)}</div>` : ''}
            ${state.statusMsg ? `<div class="lmfe-status">${escapeHtml(state.statusMsg)}</div>` : ''}
            ${panelHtml()}
          </div>

          <div class="lmfe-foot">
            <span class="lmfe-status">${markedCount
              ? `${markedCount} ${Number(markedCount)===1?'página':'páginas'} marcada(s) em "${MODES.find((m) => m.id === state.mode).label}".`
              : 'Marque pelo menos uma página para aplicar.'}</span>
            <span class="lmfe-row">
              <button type="button" class="lib-btn" id="lmfe-cancel" ${state.applying ? 'disabled' : ''}>Cancelar sem salvar</button>
              <button type="button" class="lib-btn lib-btn--primary" id="lmfe-apply" ${state.applying || !markedCount ? 'disabled' : ''}>
                ${state.applying ? 'Aplicando localmente...' : 'Aplicar correção manual'}
              </button>
            </span>
          </div>
        </div>`;

      bindControls();
      drawPreviews();
    }

    function renderOverlayOnly() {
      const overlay = backdrop.querySelector('#lmfe-overlay');
      if (overlay) overlay.innerHTML = overlayHtml();
    }

    // ------------------------------------------------------------------
    // Prévias (canvas a partir da imagem renderizada da página)
    // ------------------------------------------------------------------
    function drawPreviews() {
      const img = backdrop.querySelector('#lmfe-img');
      const left = backdrop.querySelector('#lmfe-prev-left');
      const right = backdrop.querySelector('#lmfe-prev-right');
      if (!img || !left || !right) return;
      const draw = () => {
        const W = img.naturalWidth;
        const H = img.naturalHeight;
        if (!W || !H) return;
        const paint = (canvas, region, rotateDeg) => {
          const ctx = canvas.getContext('2d');
          if (!ctx) return;
          const sx = region.x * W;
          const sy = region.y * H;
          const sw = Math.max(1, region.w * W);
          const sh = Math.max(1, region.h * H);
          const rotated = rotateDeg !== 0;
          const outW = rotated ? sh : sw;
          const outH = rotated ? sw : sh;
          const scale = Math.min(220 / outW, 280 / outH, 1);
          canvas.width = Math.max(2, Math.round(outW * scale));
          canvas.height = Math.max(2, Math.round(outH * scale));
          ctx.fillStyle = '#fff';
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          ctx.save();
          ctx.translate(canvas.width / 2, canvas.height / 2);
          ctx.rotate((rotateDeg * Math.PI) / 180);
          ctx.drawImage(img, sx, sy, sw, sh,
            (-sw * scale) / 2, (-sh * scale) / 2, sw * scale, sh * scale);
          ctx.restore();
        };

        if (state.mode === 'spread') {
          const spec = currentSpread();
          if (!spec) return;
          const { crop, gutterX } = spec;
          const leftRegion = { x: crop.x, y: crop.y, w: crop.w * gutterX, h: crop.h };
          const rightRegion = {
            x: crop.x + crop.w * gutterX, y: crop.y,
            w: crop.w * (1 - gutterX), h: crop.h
          };
          paint(left, rightToLeft ? rightRegion : leftRegion, 0);
          paint(right, rightToLeft ? leftRegion : rightRegion, 0);
        } else if (state.mode === 'rotated') {
          const spec = currentRotated();
          if (!spec) return;
          const { crop, dividerFrac, direction } = spec;
          const topRegion = { x: crop.x, y: crop.y, w: crop.w, h: crop.h * dividerFrac };
          const bottomRegion = {
            x: crop.x, y: crop.y + crop.h * dividerFrac,
            w: crop.w, h: crop.h * (1 - dividerFrac)
          };
          const deg = direction === 'cw' ? 90 : -90;
          // Horário: baixo -> esquerda, cima -> direita.
          // Anti-horário: cima -> esquerda, baixo -> direita.
          paint(left, direction === 'cw' ? bottomRegion : topRegion, deg);
          paint(right, direction === 'cw' ? topRegion : bottomRegion, deg);
        }
      };
      if (img.complete && img.naturalWidth) draw();
      else img.addEventListener('load', draw, { once: true });
    }

    // ------------------------------------------------------------------
    // Controles
    // ------------------------------------------------------------------
    function bindControls() {
      backdrop.querySelector('#lmfe-cancel')?.addEventListener('click', requestCancel);
      backdrop.querySelector('#lmfe-cancel-top')?.addEventListener('click', requestCancel);
      backdrop.querySelector('#lmfe-apply')?.addEventListener('click', applyManual);
      backdrop.querySelector('#lmfe-retry')?.addEventListener('click', () => loadPage(state.pageIndex));
      backdrop.querySelector('#lmfe-prev')?.addEventListener('click', () => loadPage(state.pageIndex - 1));
      backdrop.querySelector('#lmfe-next')?.addEventListener('click', () => loadPage(state.pageIndex + 1));
      backdrop.querySelector('#lmfe-go')?.addEventListener('click', () => {
        const inp = backdrop.querySelector('#lmfe-page-inp');
        const num = Number(inp && inp.value);
        if (Number.isFinite(num) && num >= 1) loadPage(Math.trunc(num) - 1);
        else onToast('Digite um número de página válido.');
      });
      backdrop.querySelector('#lmfe-zoom-in')?.addEventListener('click', () => {
        state.zoom = Math.min(4, Number((state.zoom * 1.3).toFixed(2)));
        render();
      });
      backdrop.querySelector('#lmfe-zoom-out')?.addEventListener('click', () => {
        state.zoom = Math.max(0.5, Number((state.zoom / 1.3).toFixed(2)));
        if (state.zoom <= 1) state.pan = { x: 0, y: 0 };
        render();
      });
      backdrop.querySelector('#lmfe-pan')?.addEventListener('click', () => {
        state.tool = state.tool === 'pan' ? 'draw' : 'pan';
        render();
      });
      backdrop.querySelector('#lmfe-undo')?.addEventListener('click', undo);
      backdrop.querySelector('#lmfe-whole')?.addEventListener('click', setWholeSheet);
      backdrop.querySelector('#lmfe-clear-page')?.addEventListener('click', clearCurrentPage);

      backdrop.querySelectorAll('[data-lmfe-mode]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const next = btn.getAttribute('data-lmfe-mode');
          if (!next || next === state.mode) return;
          state.mode = next;
          state.applyError = '';
          render();
        });
      });
      backdrop.querySelectorAll('[data-lmfe-dir]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const dir = btn.getAttribute('data-lmfe-dir') === 'ccw' ? 'ccw' : 'cw';
          const spec = currentRotated();
          if (!spec) {
            onToast('Primeiro desenhe a caixa sobre as duas páginas viradas (ou toque em "Usar folha inteira").');
            return;
          }
          if (spec.direction === dir) return;
          pushHistory();
          spec.direction = dir;
          render();
        });
      });
      backdrop.querySelectorAll('[data-lmfe-goto]').forEach((btn) => {
        btn.addEventListener('click', () => loadPage(Number(btn.getAttribute('data-lmfe-goto')) || 0));
      });
      backdrop.querySelectorAll('[data-lmfe-del-region]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const idx = Number(btn.getAttribute('data-lmfe-del-region'));
          const regions = currentRegions().slice();
          if (idx < 0 || idx >= regions.length) return;
          pushHistory();
          regions.splice(idx, 1);
          if (regions.length) state.ocr.set(state.pageIndex, regions);
          else state.ocr.delete(state.pageIndex);
          render();
        });
      });

      bindStagePointer();
    }

    // ------------------------------------------------------------------
    // Toque/mouse: desenhar, mover, redimensionar, arrastar calha, zoom/pan
    // ------------------------------------------------------------------
    function pointerFraction(ev) {
      const img = backdrop.querySelector('#lmfe-img');
      if (!img) return null;
      const rect = img.getBoundingClientRect();
      if (!rect.width || !rect.height) return null;
      return {
        x: clamp01((ev.clientX - rect.left) / rect.width),
        y: clamp01((ev.clientY - rect.top) / rect.height)
      };
    }

    function bindStagePointer() {
      const wrap = backdrop.querySelector('#lmfe-stage-wrap');
      if (!wrap) return;
      const pointers = new Map();
      let drag = null;
      let pinch = null;

      wrap.addEventListener('wheel', (ev) => {
        ev.preventDefault();
        const factor = ev.deltaY < 0 ? 1.12 : 1 / 1.12;
        state.zoom = Math.max(0.5, Math.min(4, Number((state.zoom * factor).toFixed(2))));
        if (state.zoom <= 1) state.pan = { x: 0, y: 0 };
        const stage = backdrop.querySelector('#lmfe-stage');
        if (stage) {
          stage.style.transform =
            `translate(${state.pan.x}px, ${state.pan.y}px) scale(${state.zoom})`;
        }
      }, { passive: false });

      wrap.addEventListener('pointerdown', (ev) => {
        if (state.loading || state.applying || !state.imageUrl) return;
        pointers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
        try { wrap.setPointerCapture(ev.pointerId); } catch (err) { /* noop */ }

        if (pointers.size === 2) {
          // Pinça: cancela desenho em curso e passa a controlar o zoom.
          drag = null;
          const pts = [...pointers.values()];
          pinch = {
            dist: Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y),
            zoom: state.zoom
          };
          return;
        }
        if (pointers.size > 2) return;

        const frac = pointerFraction(ev);
        if (!frac) return;
        ev.preventDefault();

        if (state.tool === 'pan') {
          drag = { kind: 'pan', startX: ev.clientX, startY: ev.clientY, pan: { ...state.pan } };
          return;
        }

        const handleEl = ev.target.closest('[data-lmfe-handle]');
        const gutterEl = ev.target.closest('[data-lmfe-gutter]');
        const bodyEl = ev.target.closest('[data-lmfe-boxbody]');

        if (gutterEl) {
          pushHistory();
          drag = { kind: 'gutter' };
          moveGutter(frac);
          return;
        }
        if (handleEl || bodyEl) {
          const boxId = (handleEl || bodyEl).getAttribute(handleEl ? 'data-lmfe-box' : 'data-lmfe-boxbody');
          const box = getBoxById(boxId);
          if (!box) return;
          pushHistory();
          drag = {
            kind: handleEl ? 'resize' : 'move',
            corner: handleEl ? handleEl.getAttribute('data-lmfe-handle') : '',
            boxId,
            start: frac,
            orig: { ...box }
          };
          return;
        }
        // Desenhar nova caixa (recorte ou região de texto).
        drag = { kind: 'draw', start: frac, current: frac };
      });

      wrap.addEventListener('pointermove', (ev) => {
        if (pointers.has(ev.pointerId)) {
          pointers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
        }
        if (pinch && pointers.size === 2) {
          const pts = [...pointers.values()];
          const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
          if (pinch.dist > 0) {
            state.zoom = Math.max(0.5, Math.min(4,
              Number((pinch.zoom * (dist / pinch.dist)).toFixed(2))));
            const stage = backdrop.querySelector('#lmfe-stage');
            if (stage) {
              stage.style.transform =
                `translate(${state.pan.x}px, ${state.pan.y}px) scale(${state.zoom})`;
            }
          }
          return;
        }
        if (!drag) return;
        ev.preventDefault();

        if (drag.kind === 'pan') {
          state.pan = {
            x: drag.pan.x + (ev.clientX - drag.startX),
            y: drag.pan.y + (ev.clientY - drag.startY)
          };
          const stage = backdrop.querySelector('#lmfe-stage');
          if (stage) {
            stage.style.transform =
              `translate(${state.pan.x}px, ${state.pan.y}px) scale(${state.zoom})`;
          }
          return;
        }

        const frac = pointerFraction(ev);
        if (!frac) return;

        if (drag.kind === 'gutter') {
          moveGutter(frac);
          renderOverlayOnly();
          return;
        }
        if (drag.kind === 'draw') {
          drag.current = frac;
          renderOverlayOnly();
          const overlay = backdrop.querySelector('#lmfe-overlay');
          if (overlay) {
            const box = boxFromPoints(drag.start, drag.current);
            const temp = document.createElement('div');
            temp.innerHTML = boxHtml(box, {
              tag: state.mode === 'ocr' ? 'Nova região de texto' : 'Novo recorte',
              ocr: state.mode === 'ocr',
              boxId: 'temp'
            });
            overlay.appendChild(temp.firstElementChild);
          }
          return;
        }
        if (drag.kind === 'move' || drag.kind === 'resize') {
          const dx = frac.x - drag.start.x;
          const dy = frac.y - drag.start.y;
          let box = { ...drag.orig };
          if (drag.kind === 'move') {
            box.x = clamp01(Math.min(drag.orig.x + dx, 1 - drag.orig.w));
            box.y = clamp01(Math.min(drag.orig.y + dy, 1 - drag.orig.h));
          } else {
            if (drag.corner.includes('e')) box.w = drag.orig.w + dx;
            if (drag.corner.includes('s')) box.h = drag.orig.h + dy;
            if (drag.corner.includes('w')) { box.x = drag.orig.x + dx; box.w = drag.orig.w - dx; }
            if (drag.corner.includes('n')) { box.y = drag.orig.y + dy; box.h = drag.orig.h - dy; }
            if (box.w < 0.01) { if (drag.corner.includes('w')) box.x -= (0.01 - box.w); box.w = 0.01; }
            if (box.h < 0.01) { if (drag.corner.includes('n')) box.y -= (0.01 - box.h); box.h = 0.01; }
          }
          setBoxById(drag.boxId, normalizeBox(box));
          renderOverlayOnly();
        }
      });

      const endPointer = (ev) => {
        pointers.delete(ev.pointerId);
        if (pointers.size < 2) pinch = null;
        if (!drag) return;
        const finished = drag;
        drag = null;

        if (finished.kind === 'draw') {
          const box = boxFromPoints(finished.start, finished.current);
          if (box.w < 0.015 || box.h < 0.015) {
            onToast(state.mode === 'ocr'
              ? 'Caixa muito pequena: arraste sobre uma região de texto maior.'
              : 'Caixa muito pequena: arraste sobre a folha inteira ou toque em "Usar folha inteira".');
            render();
            return;
          }
          pushHistory();
          if (state.mode === 'spread') {
            const cur = currentSpread();
            state.spread.set(state.pageIndex, {
              crop: normalizeBox(box),
              gutterX: cur ? cur.gutterX : 0.5
            });
          } else if (state.mode === 'rotated') {
            const cur = currentRotated();
            state.rotated.set(state.pageIndex, {
              crop: normalizeBox(box),
              dividerFrac: cur ? cur.dividerFrac : 0.5,
              direction: cur ? cur.direction : 'cw'
            });
          } else {
            const regions = currentRegions().slice();
            regions.push(normalizeBox(box));
            state.ocr.set(state.pageIndex, regions);
          }
          render();
          return;
        }
        if (finished.kind === 'gutter' || finished.kind === 'move' || finished.kind === 'resize') {
          render(); // atualiza prévia e contadores
        }
      };
      wrap.addEventListener('pointerup', endPointer);
      wrap.addEventListener('pointercancel', endPointer);
    }

    function boxFromPoints(a, b) {
      return {
        x: Math.min(a.x, b.x),
        y: Math.min(a.y, b.y),
        w: Math.abs(b.x - a.x),
        h: Math.abs(b.y - a.y)
      };
    }

    function getBoxById(boxId) {
      if (boxId === 'crop') {
        const spec = state.mode === 'spread' ? currentSpread() : currentRotated();
        return spec ? spec.crop : null;
      }
      const m = /^ocr-(\d+)$/.exec(String(boxId || ''));
      if (m) return currentRegions()[Number(m[1])] || null;
      return null;
    }

    function setBoxById(boxId, box) {
      if (boxId === 'crop') {
        const spec = state.mode === 'spread' ? currentSpread() : currentRotated();
        if (spec) spec.crop = box;
        return;
      }
      const m = /^ocr-(\d+)$/.exec(String(boxId || ''));
      if (m) {
        const regions = currentRegions().slice();
        regions[Number(m[1])] = box;
        state.ocr.set(state.pageIndex, regions);
      }
    }

    function moveGutter(frac) {
      if (state.mode === 'spread') {
        const spec = currentSpread();
        if (!spec || spec.crop.w <= 0) return;
        spec.gutterX = round4(Math.max(0.05, Math.min(0.95,
          (frac.x - spec.crop.x) / spec.crop.w)));
      } else if (state.mode === 'rotated') {
        const spec = currentRotated();
        if (!spec || spec.crop.h <= 0) return;
        spec.dividerFrac = round4(Math.max(0.05, Math.min(0.95,
          (frac.y - spec.crop.y) / spec.crop.h)));
      }
    }

    // ------------------------------------------------------------------
    // Aplicar (contrato com o serviço; 100% local)
    // ------------------------------------------------------------------
    function buildSpreadSpecs() {
      if (state.mode === 'spread') {
        return sortedPageEntries(state.spread)
          .map(([pageIndex, spec]) => ({
            pageIndex,
            mode: 'spread',
            crop: normalizeBox(spec.crop),
            gutterX: round4(spec.gutterX),
            rotateDirection: null,
            topHalf: null
          }));
      }
      return sortedPageEntries(state.rotated)
        .map(([pageIndex, spec]) => ({
          pageIndex,
          mode: 'rotated',
          crop: normalizeBox(spec.crop),
          // Calha dentro do recorte já girado (ver convenção no topo do arquivo).
          gutterX: round4(spec.direction === 'cw'
            ? 1 - spec.dividerFrac
            : spec.dividerFrac),
          rotateDirection: spec.direction,
          topHalf: spec.direction === 'cw' ? 'right' : 'left'
        }));
    }

    async function applyManual() {
      if (state.applying) return;
      const modeLabel = MODES.find((m) => m.id === state.mode).label;
      const otherMarks = totalMarks() -
        (state.mode === 'ocr'
          ? [...state.ocr.values()].reduce((n, r) => n + r.length, 0)
          : markedPagesForMode().length);
      const pages = markedPagesForMode().sort(comparePageIndexes);
      if (!pages.length) {
        onToast('Marque pelo menos uma página antes de aplicar.');
        return;
      }
      const confirmMsg = [
        `Aplicar a correção manual "${modeLabel}" nas páginas ${pages.map((p) => p + 1).join(', ')}?`,
        'Tudo é feito localmente, sem IA. Um novo PDF corrigido será salvo na pasta de destino e o original não será alterado. Pode demorar em livros grandes.',
        otherMarks > 0
          ? 'Atenção: há marcações em outra ferramenta deste editor; somente a ferramenta atual será aplicada e as demais marcações serão descartadas ao fechar.'
          : ''
      ].filter(Boolean).join('\n\n');
      if (!window.confirm(confirmMsg)) return;

      state.applying = true;
      state.applyError = '';
      state.statusMsg = 'Aplicando a correção manual localmente... pode demorar. Não feche o aplicativo.';
      render();

      const options = {
        outputDir: getEffectivePdfOutputDir(),
        rightToLeft: Boolean(rightToLeft),
        categoryPath: (book && book.categoryPath) || '',
        // Progresso do ciclo sem redesenhar o editor (marcações e
        // página ficam como estão; só o texto de status muda).
        onProgress: (data) => {
          const stage = sanitizeUserMessage(
            data && (data.stage || data.message || data.detail),
            { fallback: 'processando uma folha deste livro', emptyFallback: '' });
          const attempt = Math.trunc(Number(data && (data.attempt ??
            data.attemptNumber ?? data.currentAttempt ??
            data.attemptsUsed)) || 0);
          const maxAttempts = Math.trunc(Number(data && (data.maxAttempts ??
            data.attemptsTotal ?? data.totalAttempts)) || 0);
          const text = /tentativa\s+\d+/i.test(stage) || attempt <= 0
            ? stage
            : `Tentativa ${attempt}${maxAttempts > 0 ? ` de ${maxAttempts}` : ''}: ${stage}`;
          if (!text) return;
          state.statusMsg = text.length > 220
            ? `${text.slice(0, 217).trimEnd()}…` : text;
          const statusEl = backdrop.querySelector('.lmfe-status');
          if (statusEl) statusEl.textContent = state.statusMsg;
        }
      };

      try {
        let res;
        if (state.mode === 'ocr') {
          const fn = pdfOcrService.applyManualOcrRegions;
          if (typeof fn !== 'function') {
            throw new Error('O OCR manual por regiões ainda não está disponível nesta versão do aplicativo. Suas marcações foram preservadas; nada foi enviado para IA.');
          }
          const regionsByPage = sortedPageEntries(state.ocr)
            .filter(([, regions]) => regions.length)
            .map(([pageIndex, regions]) => ({
              pageIndex,
              regions: regions.map((r) => normalizeBox(r))
            }));
          res = await fn(book, regionsByPage, options);
        } else {
          const fn = pdfOcrService.applyManualSpreadFix;
          if (typeof fn !== 'function') {
            throw new Error('A correção manual de folhas ainda não está disponível nesta versão do aplicativo. Suas marcações foram preservadas; nada foi enviado para IA.');
          }
          res = await fn(book, buildSpreadSpecs(), options);
        }

        if (!res || res.ok === false) {
          throw new Error(sanitizeUserMessage(res && res.message, {
            fallback: 'A correção manual não pôde ser concluída. Suas marcações foram preservadas para tentar de novo.'
          }));
        }

        const dest = res.keptPreviousBetter
          ? ''
          : (res.outputPath ? ` Salvo em: ${res.outputPath}` : '');
        // Toast curto; relato agrupado fica na nota do cartão/log.
        const doneMsg = sanitizeUserMessage(
          res.shortMessage || res.message, {
            fallback: res.keptPreviousBetter
              ? 'Versão anterior melhor mantida; a nova, pior, foi descartada. Nada foi substituído.'
              : 'Correção manual concluída localmente. O original foi preservado.'
          });
        // Contagem de OCR já vai no relato; não repetir no toast.
        const ocrInfo = state.mode === 'ocr' && Number(res.pagesOcred) > 0 &&
            !doneMsg.includes(String(res.pagesOcred))
          ? ` ${res.pagesOcred} ${Number(res.pagesOcred)===1?'página':'páginas'} com OCR local.`
          : '';
        onToast(`${doneMsg}${ocrInfo}${dest}`);
        close({
          applied: true,
          outputPath: res.outputPath || '',
          message: doneMsg,
          shortMessage: sanitizeUserMessage(res.shortMessage, {
            fallback: doneMsg, emptyFallback: ''
          }),
          noteMessage: sanitizeUserMessage(res.noteMessage, {
            fallback: doneMsg, emptyFallback: ''
          }),
          complete: Boolean(res.complete),
          partial: Boolean(res.partial),
          keptPreviousBetter: Boolean(res.keptPreviousBetter),
          attemptsUsed: Number(res.attemptsUsed) || 0,
          attemptsReport: Array.isArray(res.attemptsReport)
            ? res.attemptsReport : [],
          replacedPreviousCount: Number(res.replacedPreviousCount) || 0,
          previousDeletionFailures: Array.isArray(
            res.previousDeletionFailures)
            ? res.previousDeletionFailures : [],
          pagesOcred: Number(res.pagesOcred) || 0
        });
      } catch (err) {
        // Erro visível, marcações preservadas para tentar de novo.
        state.applying = false;
        state.statusMsg = '';
        state.applyError = sanitizeUserMessage(err, {
          fallback: 'Falha ao aplicar a correção manual. Suas marcações foram preservadas para tentar de novo.'
        });
        render();
      }
    }

    backdrop.addEventListener('click', (ev) => {
      // Contrato 4.5: fecha pelo fundo somente com clique exato no backdrop.
      if (ev.target && ev.target.id === 'lib-manual-fix-backdrop') {
        requestCancel();
      }
    });

    render();
    loadPage(state.pageIndex);
  });
}

// FIM library-manual-fix-editor.js

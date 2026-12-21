/**
 * Leitor interno da Biblioteca (v6.6 — PDF ultraveloz sem Base64 + 2 Estágios +
 * Prefetch Direcional Prioritário + Decodificação Assíncrona + EPUB com Prefetch +
 * Botão Dedicado de Leitura em Voz Alta TTS Offline PT-BR).
 * - Botões adjacentes e separados na barra superior para Capítulos/Sumário, Marcações, Busca e Ouvir (TTS).
 * - Gestos táteis: arrasto horizontal (1 dedo) para mudar página/capítulo no modo paginado e
 *   pinça com 2 dedos para zoom no PDF ou ajuste de fonte no EPUB.
 * - Modo Contínuo vertical (rolar para baixo) e Modo Paginado tanto para PDF quanto para EPUB.
 * - Camada transparente de texto selecionável, destaque de busca e links clicáveis de passagens
 *   bíblicas (PT/EN/ES) desacoplada da renderização visual (debounce) para nunca atrasar a virada de página.
 * - Delega painéis de Sumário/Marcações para `library-reader-panels.js` e Busca/Ajustes/Separador
 *   de Páginas Duplas para `library-reader-tools-drawer.js`.
 */

import { enhanceBibleReferences } from '../core/bible-refs.js';
import { applyMarkupRoots } from './markup-areas.js';
import { sanitizeHtmlAllowlist } from './word-editor/word-engine.js';
import { store } from '../core/store.js';
import {
  getTtsState,
  pauseTts,
  resumeTts,
  startTtsReading,
  subscribeTtsState
} from '../core/tts-service.js';
import {
  getLibraryPrefs,
  updateLibraryPrefs,
  saveLibraryReadingProgress,
  openPdfBook,
  renderPdfBookPage,
  getCachedPdfBookPage,
  prefetchPdfBookPage,
  bumpPdfRenderGeneration,
  closePdfBook,
  openEpubBook,
  loadEpubChapter,
  prefetchEpubChapter
} from '../formats/library-service.js';
import {
  getBookToc,
  ensurePdfNativeTocSynced,
  getBookBookmarks
} from '../formats/library-study-service.js';
import {
  findActiveTocIndex,
  renderReaderTocDrawer,
  renderReaderBookmarksDrawer
} from './library-reader-panels.js';
import {
  renderPdfSearchDrawer,
  renderEpubSearchDrawer,
  renderReaderDisplayDrawer
} from './library-reader-tools-drawer.js';
import { attachLibraryReaderGestures } from './library-reader-gestures.js';
import { renderVerseIndexDrawer } from './library-reader-verse-index-drawer.js';
import {
  attachPdfTextSelection,
  clearPdfTextLayerSessionCache,
  fetchPdfPageLayoutCached,
  syncPdfTextLayerMetrics,
  renderPdfTextLayer,
  renderPdfSearchHighlights,
  renderPdfBibleRefLinks,
  setPdfBibleRefMarksVisible
} from './library-reader-pdf-layer.js';
import { renderUiIcon } from './ui-icons.js';

const ICON_BOOKMARK_SVG =
  '<svg class="ui-ic" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
  '<path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"></path></svg>';

const ICON_TTS_SVG =
  '<svg class="ui-ic" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
  '<polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"></polygon>' +
  '<path d="M15.54 8.46a5 5 0 0 1 0 7.07"></path>' +
  '<path d="M19.07 4.93a10 10 0 0 1 0 14.14"></path></svg>';

const MAX_CONT_PDF_RADIUS = 6;
// Curtos de propósito: a camada de caixas é o que permite selecionar, e
// cada ms de espera é toque longo sem resposta em página recém-virada. O
// controlador de seleção ainda enfileira o toque até as caixas chegarem.
const TEXT_LAYER_DEBOUNCE_MS = 70;
const CONT_TEXT_LAYER_DEBOUNCE_MS = 90;

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function resolveEffectivePdfMode(prefMode) {
  if (prefMode === 'original' || prefMode === 'sepia' || prefMode === 'night') {
    return prefMode;
  }
  const appTheme = document.documentElement.getAttribute('data-theme') || 'paper';
  if (appTheme === 'dark') return 'night';
  if (appTheme === 'sepia') return 'sepia';
  return 'original';
}

function resolvePageImageUrl(res) {
  if (!res || typeof res !== 'object') return '';
  return String(res.imageUrl || res.dataUrl || '');
}

function decodeImageUrlOffscreen(url) {
  return new Promise((resolve) => {
    if (!url) {
      resolve(false);
      return;
    }
    const img = new Image();
    img.decoding = 'async';
    img.src = url;
    if (typeof img.decode === 'function') {
      img.decode().then(() => resolve(true), () => resolve(true));
      return;
    }
    if (img.complete) {
      resolve(true);
      return;
    }
    img.onload = () => resolve(true);
    img.onerror = () => resolve(false);
  });
}

function extractReadableTextFromElement(el) {
  if (!el) return '';
  const clone = el.cloneNode(true);
  clone.querySelectorAll('script, style, svg, button').forEach((n) => n.remove());
  return String(clone.innerText || clone.textContent || '')
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function mountLibraryReader({
  containerEl,
  book,
  onClose = () => {},
  onNavigateBible = null,
  onProgressSaved = () => {},
  onToggleFavorite = null,
  onTogglePin = null,
  onEditBook = null,
  onToast = () => {}
} = {}) {
  if (!containerEl || !book || !book.path) {
    return { destroy: () => {} };
  }

  let isPdf = String(book.format || '').toLowerCase() === 'pdf';
  let destroyed = false;
  let loadSeq = 0;
  let prefs = getLibraryPrefs();

  // Estado comum do leitor
  let activeDrawer = ''; // '' | 'toc' | 'bookmarks' | 'search' | 'display' | 'verses'
  let bookState = { ...book };

  // Estado de leitura em voz alta (TTS)
  let ttsBusy = false;
  let lastTtsContextKey = '';
  let unsubTts = null;

  // Estado de Sumário e Marcações
  let dbTocItems = [];
  let bookBookmarks = [];
  const studyPanelState = {
    tocFilter: '',
    tocShowAddForm: false,
    bmFilterKind: 'all',
    bmFilterColor: 'all',
    bmEditing: null,
    bmSelectedColor: 'study'
  };

  // Estado PDF
  let pdfPageCount = Math.max(0, Number(book.totalPages) || 0);
  let pdfPageIndex = Math.max(0, Number(book.currentPage) || 0);
  let pdfDirection = 1; // +1 avançando, -1 voltando
  let pdfPageAspectRatio = 0.707;
  // A proporção global dos espaços contínuos (--lib-pdf-slot-ratio) só pode
  // ser aplicada UMA vez por abertura/renderização. Reescrevê-la a cada
  // página com proporção um pouco diferente redimensionava os 1.285 espaços
  // em loop e travava o aplicativo (21/12/2026). Depois da primeira
  // aplicação, cada página ajusta só o próprio espaço (aspect-ratio inline
  // no slot, nos pontos de carga). Resetada em renderPdfContinuousView e na
  // troca de livro (switchToNewPdfBook).
  let pdfContRatioApplied = false;
  let pdfContObserver = null;
  let pdfContSlotEls = [];
  const pdfContLoadedPages = new Set();
  const pdfContLoadingPages = new Set();
  const contTextTimers = new Map();
  // Páginas contínuas cuja camada de texto já foi montada no quadro atual;
  // evita remontar a mesma camada a cada troca de página. Limpo ao podar o
  // espaço e ao desconectar os observadores (nova renderização/troca).
  const pdfContTextHydratedPages = new Set();
  // Páginas já relidas à força por texto sem caixas (uma vez por abertura do
  // leitor, para não repetir OCR a cada hidratação se a página não tiver
  // geometria recuperável).
  const textBoxRepairAttempted = new Set();

  const pdfSearchState = {
    query: '',
    activeHighlightQuery: '',
    busy: false,
    hits: [],
    activeHitIdx: -1,
    cachedPages: 0,
    failedPages: 0,
    statsLoaded: false,
    indexing: false,
    indexStatus: ''
  };

  const pdfSpreadState = {
    audit: null,
    checking: false,
    splitting: false,
    rightToLeft: false,
    lastSplitResult: null
  };

  // Estado EPUB
  let epubMeta = null;
  let epubChapterCount = 0;
  let epubChapterIndex = Math.max(0, Number(book.currentChapter) || 0);
  let epubChapterTitle = '';
  let epubContObserver = null;
  let epubContStartIdx = 0;
  let epubContEndIdx = 0;
  let epubContBusyAppend = false;

  const epubSearchState = {
    query: '',
    busy: false,
    hits: []
  };

  // Controle de scroll, pinça, camada de texto e persistência com debounce
  let scrollRafId = 0;
  let progressDebounceTimer = null;
  let textLayerDebounceTimer = null;
  let zoomBadgeTimer = null;
  let pinchStartPdfZoom = prefs.pdfZoom;
  let pinchStartEpubSize = prefs.epubFontSize;
  let pinchLivePdfZoom = prefs.pdfZoom;
  let pinchLiveEpubSize = prefs.epubFontSize;

  containerEl.innerHTML = `
    <div class="lib-reader-shell${prefs.bibleRefMarksVisible === true ? ' lib-reader-shell--bref-marks-visible' : ''}" id="lib-reader-shell">
      <header class="lib-reader-topbar" data-bref-skip="1" data-ai-no-translate="1">
        <button type="button" class="lib-btn lib-btn--icon" id="lib-rd-back" title="Voltar para a estante" aria-label="Voltar para a estante">
          ${renderUiIcon('chevronLeft', { size: 18 })}
        </button>

        <div class="lib-reader-title-wrap">
          <span class="lib-reader-title" id="lib-rd-title">${escapeHtml(bookState.title || bookState.fileName)}</span>
          <span class="lib-reader-sub" id="lib-rd-sub">Abrindo ${isPdf ? 'PDF' : 'EPUB'}...</span>
        </div>

        <div class="lib-reader-actions">
          <button type="button" class="lib-btn lib-btn--icon" id="lib-rd-tts" title="Ouvir livro em voz alta (Cloud TTS / Android Local)" aria-label="Ouvir livro em voz alta">
            ${ICON_TTS_SVG}
          </button>
          <button type="button" class="lib-btn lib-btn--icon" id="lib-rd-toc" title="Capítulos / Sumário" aria-label="Capítulos / Sumário">
            ${renderUiIcon('menu', { size: 17 })}
          </button>
          <button type="button" class="lib-btn lib-btn--icon" id="lib-rd-bookmarks" title="Marcações e Anotações" aria-label="Marcações e Anotações">
            ${ICON_BOOKMARK_SVG}
          </button>
          <button type="button" class="lib-btn lib-btn--icon" id="lib-rd-verses" title="Versículos citados no livro" aria-label="Versículos citados no livro">
            ${renderUiIcon('bible', { size: 17 })}
          </button>
          <button type="button" class="lib-btn lib-btn--icon" id="lib-rd-search" title="Buscar no livro" aria-label="Buscar no livro">
            ${renderUiIcon('search', { size: 17 })}
          </button>
          <button type="button" class="lib-btn lib-btn--icon" id="lib-rd-display" title="Ajustes de leitura" aria-label="Ajustes de leitura">
            ${renderUiIcon('settings', { size: 17 })}
          </button>
          <button type="button" class="lib-btn lib-btn--icon" id="lib-rd-fav" title="Favorito" aria-label="Favorito">
            <span id="lib-rd-fav-star">${bookState.isFavorite ? '&#9733;' : '&#9734;'}</span>
          </button>
          ${typeof onEditBook === 'function' ? `
            <button type="button" class="lib-btn lib-btn--icon" id="lib-rd-edit" title="Organizar livro (grupo/título)" aria-label="Organizar livro">
              ${renderUiIcon('more', { size: 17 })}
            </button>
          ` : ''}
        </div>
      </header>

      <div class="lib-reader-stage" id="lib-rd-stage">
        <div class="lib-empty-card"><p>Carregando conteúdo...</p></div>
      </div>

      <div class="lib-reader-zoom-pill" id="lib-rd-zoom-pill" hidden>100%</div>
      <div id="lib-rd-drawer-host" data-bref-skip="1" data-ai-no-translate="1"></div>

      <footer class="lib-reader-footer" data-bref-skip="1" data-ai-no-translate="1">
        <button type="button" class="lib-btn lib-btn--icon" id="lib-rd-prev" title="${isPdf ? 'Página anterior' : 'Capítulo anterior'}" aria-label="Anterior">
          ${renderUiIcon('chevronLeft', { size: 18 })}
        </button>

        <input
          type="range"
          class="lib-reader-slider"
          id="lib-rd-slider"
          min="1"
          max="1"
          value="1"
          aria-label="Posição de leitura"
        />

        <button type="button" class="lib-reader-pos-btn" id="lib-rd-pos-btn" title="Ir para página/capítulo">1 / 1</button>

        <button type="button" class="lib-btn lib-btn--icon" id="lib-rd-next" title="${isPdf ? 'Próxima página' : 'Próximo capítulo'}" aria-label="Próximo">
          ${renderUiIcon('chevronRight', { size: 18 })}
        </button>
      </footer>
    </div>
  `;

  const titleEl = containerEl.querySelector('#lib-rd-title');
  const subEl = containerEl.querySelector('#lib-rd-sub');
  const stageEl = containerEl.querySelector('#lib-rd-stage');
  const zoomPillEl = containerEl.querySelector('#lib-rd-zoom-pill');
  const drawerHostEl = containerEl.querySelector('#lib-rd-drawer-host');
  const sliderEl = containerEl.querySelector('#lib-rd-slider');
  const posBtnEl = containerEl.querySelector('#lib-rd-pos-btn');
  const prevBtnEl = containerEl.querySelector('#lib-rd-prev');
  const nextBtnEl = containerEl.querySelector('#lib-rd-next');
  const favStarEl = containerEl.querySelector('#lib-rd-fav-star');
  const ttsBtnEl = containerEl.querySelector('#lib-rd-tts');
  const readerShellEl = containerEl.querySelector('#lib-reader-shell');

  // Marcação das passagens clicáveis: invisível por padrão (clique continua),
  // opção nos Ajustes de leitura mostra o risco verde (Fabio, 21/12/2026).
  function applyBibleRefMarksVisibility() {
    const visible = getLibraryPrefs().bibleRefMarksVisible === true;
    if (readerShellEl) {
      readerShellEl.classList.toggle('lib-reader-shell--bref-marks-visible', visible);
    }
    if (stageEl) setPdfBibleRefMarksVisible(stageEl, visible);
  }

  function getCurrentTtsContextKey() {
    return isPdf
      ? `pdf:${bookState.path}:${pdfPageIndex}`
      : `epub:${bookState.path}:${epubChapterIndex}`;
  }

  function syncTtsButtonVisual(ttsSnap = getTtsState()) {
    if (!ttsBtnEl) return;
    const playingHere = Boolean(
      ttsSnap &&
      ttsSnap.status === 'playing' &&
      lastTtsContextKey &&
      lastTtsContextKey === getCurrentTtsContextKey()
    );
    ttsBtnEl.classList.toggle('lib-btn--primary', playingHere);
    ttsBtnEl.setAttribute('aria-pressed', playingHere ? 'true' : 'false');
    ttsBtnEl.title = playingHere
      ? 'Pausar leitura em voz alta'
      : 'Ouvir livro em voz alta (Cloud TTS / Android Local)';
  }

  async function handleReaderTtsToggle() {
    if (destroyed || ttsBusy) return;
    const ctxKey = getCurrentTtsContextKey();
    const curTts = getTtsState();

    // 1. Se há seleção ativa feita pelo usuário, lê imediatamente a seleção
    const selText = window.getSelection ? String(window.getSelection().toString() || '').trim() : '';
    if (selText.length >= 6) {
      lastTtsContextKey = `sel:${ctxKey}`;
      await startTtsReading({
        text: selText,
        title: `${bookState.title || bookState.fileName} (Seleção)`
      });
      syncTtsButtonVisual();
      return;
    }

    // 2. Pausar ou retomar se já estivermos na mesma página/capítulo
    if (curTts.status === 'playing' && lastTtsContextKey === ctxKey) {
      pauseTts();
      syncTtsButtonVisual();
      return;
    }
    if (curTts.status === 'paused' && lastTtsContextKey === ctxKey && curTts.totalChunks > 0) {
      resumeTts();
      syncTtsButtonVisual();
      return;
    }

    await startReadingCurrentUnit(false);
  }

  // N29 — audiolivro contínuo na Biblioteca: ao fim da página/capítulo,
  // avança e continua (página sem texto é pulada, até 10 seguidas).
  async function advanceLibraryUnitAndRead(skipsLeft = 10) {
    if (destroyed) return;
    if (isPdf) {
      if (pdfPageIndex + 1 >= Math.max(1, pdfPageCount)) {
        onToast('Fim do livro (última página).');
        return;
      }
      goToPdfPage(pdfPageIndex + 1);
    } else {
      if (epubChapterIndex + 1 >= Math.max(1, epubChapterCount)) {
        onToast('Fim do livro (último capítulo).');
        return;
      }
      goToEpubChapter(epubChapterIndex + 1);
    }
    await new Promise((resolve) => setTimeout(resolve, 700));
    if (destroyed) return;
    const started = await startReadingCurrentUnit(true);
    if (!started && skipsLeft > 0) {
      await advanceLibraryUnitAndRead(skipsLeft - 1);
    }
  }

  async function startReadingCurrentUnit(isAutoAdvance) {
    const ctxKey = getCurrentTtsContextKey();
    // 3. Extrair texto da página (PDF) ou do capítulo (EPUB) atual
    ttsBusy = true;
    try {
      const bookTitle = bookState.title || bookState.fileName || 'Biblioteca';
      let textToRead = '';
      let readTitle = bookTitle;

      if (isPdf) {
        readTitle = `${bookTitle} — Pág. ${pdfPageIndex + 1}`;
        const layout = await fetchPdfPageLayoutCached(bookState.path, pdfPageIndex + 1, {
          useOcrFallback: true,
          forceRefresh: false
        }).catch(() => null);

        if (destroyed) return false;

        if (layout) {
          if (typeof layout.text === 'string' && layout.text.trim()) {
            textToRead = layout.text.trim();
          } else if (Array.isArray(layout.boxes) && layout.boxes.length) {
            textToRead = layout.boxes
              .map((b) => (b && b.text ? String(b.text).trim() : ''))
              .filter(Boolean)
              .join(' ')
              .trim();
          }
        }

        if (!textToRead && stageEl) {
          const domLayer = stageEl.querySelector(`.lib-pdf-page-frame[data-page-idx="${pdfPageIndex}"] .lib-pdf-text-layer`);
          textToRead = extractReadableTextFromElement(domLayer);
        }

        if (!textToRead) {
          if (!isAutoAdvance) {
            onToast('Nenhum texto extraível nesta página do PDF. Use a busca/OCR para indexar páginas escaneadas.');
          }
          return false;
        }
      } else {
        readTitle = `${bookTitle} — ${epubChapterTitle || `Cap. ${epubChapterIndex + 1}`}`;
        let artEl = null;
        if (stageEl) {
          if (prefs.epubScrollMode === 'continuous') {
            artEl = stageEl.querySelector(`.lib-epub-cont-ch[data-ch-idx="${epubChapterIndex}"] .lib-epub-article`);
          }
          if (!artEl) {
            artEl = stageEl.querySelector('#lib-epub-article') || stageEl.querySelector('.lib-epub-article');
          }
        }
        textToRead = extractReadableTextFromElement(artEl);

        if (!textToRead) {
          if (!isAutoAdvance) {
            onToast('Nenhum texto legível encontrado neste capítulo.');
          }
          return false;
        }
      }

      lastTtsContextKey = ctxKey;
      const started = await startTtsReading({
        text: textToRead,
        title: readTitle,
        onQueueFinished: () => advanceLibraryUnitAndRead(),
        currentContext: { kind: 'library' }
      });
      if (!started && !isAutoAdvance) {
        onToast('Não foi possível iniciar a leitura em voz alta.');
      }
      syncTtsButtonVisual();
      return started;
    } finally {
      ttsBusy = false;
    }
  }

  function showZoomPill(label) {
    if (!zoomPillEl) return;
    zoomPillEl.textContent = String(label || '');
    zoomPillEl.hidden = false;
    if (zoomBadgeTimer) window.clearTimeout(zoomBadgeTimer);
    zoomBadgeTimer = window.setTimeout(() => {
      if (zoomPillEl) zoomPillEl.hidden = true;
    }, 900);
  }

  function clearPendingTextTimers() {
    if (textLayerDebounceTimer) {
      window.clearTimeout(textLayerDebounceTimer);
      textLayerDebounceTimer = null;
    }
    for (const t of contTextTimers.values()) {
      window.clearTimeout(t);
    }
    contTextTimers.clear();
  }

  function disconnectObservers() {
    clearPendingTextTimers();
    if (pdfContObserver) {
      try { pdfContObserver.disconnect(); } catch (err) { /* noop */ }
      pdfContObserver = null;
    }
    if (epubContObserver) {
      try { epubContObserver.disconnect(); } catch (err) { /* noop */ }
      epubContObserver = null;
    }
    pdfContLoadedPages.clear();
    pdfContLoadingPages.clear();
    pdfContTextHydratedPages.clear();
  }

  function getEffectiveTocItems() {
    if (dbTocItems.length > 0) return dbTocItems;
    if (!isPdf && epubMeta && Array.isArray(epubMeta.toc)) {
      return epubMeta.toc.map((t) => ({
        id: 0,
        title: t.label || '',
        level: Number(t.level) || 0,
        pageNumber: 0,
        chapterIndex: Number(t.chapterIndex) || 0,
        fragment: t.fragment || '',
        source: 'native'
      }));
    }
    return [];
  }

  function getActivePdfChapterTitle() {
    if (!isPdf) return '';
    const items = getEffectiveTocItems();
    const idx = findActiveTocIndex(items, { isPdf: true, currentPage: pdfPageIndex + 1 });
    return idx >= 0 && items[idx] ? String(items[idx].title || '') : '';
  }

  async function refreshStudyData({ syncPdfOutline = false } = {}) {
    if (!bookState.id || destroyed) return;
    try {
      const [tocRes, bmRes] = await Promise.all([
        syncPdfOutline && isPdf
          ? ensurePdfNativeTocSynced(bookState.id, bookState.path).then((items) => ({ items }))
          : getBookToc(bookState.id),
        getBookBookmarks(bookState.id)
      ]);
      if (destroyed) return;
      dbTocItems = Array.isArray(tocRes && tocRes.items) ? tocRes.items : [];
      bookBookmarks = Array.isArray(bmRes && bmRes.items) ? bmRes.items : [];
      syncNavControls();
      if (activeDrawer === 'toc' || activeDrawer === 'bookmarks') {
        renderDrawer();
      }
    } catch (err) {
      // ignora em ambiente sem plugin v6
    }
  }

  function syncNavControls() {
    if (isPdf) {
      const total = Math.max(1, pdfPageCount);
      const cur = Math.min(total, pdfPageIndex + 1);
      const pct = total > 1 ? Math.round((pdfPageIndex / (total - 1)) * 100) : 100;
      const chTitle = getActivePdfChapterTitle();
      const modeLbl = prefs.pdfScrollMode === 'continuous' ? 'Contínuo' : 'Paginado';
      if (sliderEl) {
        sliderEl.min = '1';
        sliderEl.max = String(total);
        sliderEl.value = String(cur);
      }
      if (posBtnEl) posBtnEl.textContent = `Pág. ${cur} / ${total}`;
      if (subEl) {
        const chPrefix = chTitle ? `${chTitle} • ` : '';
        subEl.textContent = `${chPrefix}Pág. ${cur}/${total} (${pct}%) • ${modeLbl} • ${Math.round(prefs.pdfZoom * 100)}%`;
      }
      if (prevBtnEl) prevBtnEl.disabled = pdfPageIndex <= 0;
      if (nextBtnEl) nextBtnEl.disabled = pdfPageIndex >= total - 1;
    } else {
      const total = Math.max(1, epubChapterCount);
      const cur = Math.min(total, epubChapterIndex + 1);
      const pct = total > 1 ? Math.round((epubChapterIndex / (total - 1)) * 100) : 100;
      const modeLbl = prefs.epubScrollMode === 'continuous' ? 'Contínuo' : 'Capítulo';
      if (sliderEl) {
        sliderEl.min = '1';
        sliderEl.max = String(total);
        sliderEl.value = String(cur);
      }
      if (posBtnEl) posBtnEl.textContent = `Cap. ${cur} / ${total}`;
      if (subEl) {
        const chLabel = epubChapterTitle ? `${epubChapterTitle} • ` : '';
        subEl.textContent = `${chLabel}Cap. ${cur}/${total} (${pct}%) • ${modeLbl} • ${prefs.epubFontSize}px`;
      }
      if (prevBtnEl) prevBtnEl.disabled = epubChapterIndex <= 0;
      if (nextBtnEl) nextBtnEl.disabled = epubChapterIndex >= total - 1;
    }
    syncTtsButtonVisual();
  }

  function persistProgressNow() {
    if (!bookState.id || destroyed) return;
    if (isPdf) {
      const total = Math.max(1, pdfPageCount);
      const pct = total > 1 ? Number(((pdfPageIndex / (total - 1)) * 100).toFixed(1)) : 100;
      saveLibraryReadingProgress(bookState.id, {
        currentPage: pdfPageIndex,
        totalPages: pdfPageCount,
        currentChapter: -1,
        progressPct: pct
      }).then(() => {
        if (!destroyed) {
          onProgressSaved({
            id: bookState.id,
            currentPage: pdfPageIndex,
            totalPages: pdfPageCount,
            progressPct: pct
          });
        }
      });
    } else {
      const total = Math.max(1, epubChapterCount);
      const pct = total > 1 ? Number(((epubChapterIndex / (total - 1)) * 100).toFixed(1)) : 100;
      saveLibraryReadingProgress(bookState.id, {
        currentPage: -1,
        totalPages: 0,
        currentChapter: epubChapterIndex,
        progressPct: pct
      }).then(() => {
        if (!destroyed) {
          onProgressSaved({
            id: bookState.id,
            currentChapter: epubChapterIndex,
            progressPct: pct
          });
        }
      });
    }
  }

  function schedulePersistProgress() {
    if (progressDebounceTimer) window.clearTimeout(progressDebounceTimer);
    progressDebounceTimer = window.setTimeout(() => {
      progressDebounceTimer = null;
      persistProgressNow();
    }, 650);
  }

  function computePdfRenderWidth(zoomVal = prefs.pdfZoom) {
    const baseW = Math.max(360, (stageEl && stageEl.clientWidth) || window.innerWidth || 860);
    const dprFactor = Math.min(1.6, Math.max(1.25, Number(window.devicePixelRatio) || 1.35));
    return Math.min(2200, Math.max(720, Math.round(baseW * zoomVal * dprFactor)));
  }

  function computePdfPreviewWidth(fullWidth) {
    return Math.min(520, Math.max(340, Math.round(fullWidth * 0.42)));
  }

  function schedulePdfDirectionalPrefetch(centerIdx, renderW, quality, generation) {
    if (destroyed || !isPdf || pdfPageCount <= 1) return;
    const dir = pdfDirection >= 0 ? 1 : -1;
    const plan = [
      { idx: centerIdx + dir, priority: 6, warmDecode: true },
      { idx: centerIdx + (dir * 2), priority: 8, warmDecode: false },
      { idx: centerIdx - dir, priority: 9, warmDecode: true },
      { idx: centerIdx + (dir * 3), priority: 11, warmDecode: false }
    ];

    for (const step of plan) {
      if (step.idx < 0 || step.idx >= pdfPageCount) continue;
      if (step.warmDecode) {
        const cached = getCachedPdfBookPage(bookState.path, step.idx, {
          maxWidth: renderW,
          quality,
          preferFile: true
        });
        if (cached) {
          const cachedUrl = resolvePageImageUrl(cached);
          if (cachedUrl) decodeImageUrlOffscreen(cachedUrl);
          continue;
        }
        renderPdfBookPage(bookState.path, step.idx, {
          maxWidth: renderW,
          quality,
          preferFile: true,
          priority: step.priority,
          generation
        })
          .then((res) => {
            if (destroyed || !res || !res.ok || res.cancelled) return;
            const u = resolvePageImageUrl(res);
            if (u) decodeImageUrlOffscreen(u);
          })
          .catch(() => {});
      } else {
        prefetchPdfBookPage(bookState.path, step.idx, {
          maxWidth: renderW,
          quality,
          preferFile: true,
          priority: step.priority,
          generation
        });
      }
    }
  }

  // ==========================================================================
  // CAMADA DE TEXTO SELECIONÁVEL + DESTAQUES + PASSAGENS BÍBLICAS (DESACOPLADA)
  // ==========================================================================

  async function hydratePdfFrameTextLayer(frameEl, pageIdx, { scrollToHighlight = false } = {}) {
    if (!frameEl || destroyed || !isPdf || !frameEl.isConnected) return;
    const textLayerEl = frameEl.querySelector('.lib-pdf-text-layer');
    const hlLayerEl = frameEl.querySelector('.lib-pdf-hl-layer');
    const brefLayerEl = frameEl.querySelector('.lib-pdf-bref-layer');
    const wantText = prefs.pdfTextLayerEnabled !== false;
    const activeQ = pdfSearchState.activeHighlightQuery || '';

    let layout = await fetchPdfPageLayoutCached(bookState.path, pageIdx + 1, {
      useOcrFallback: true,
      forceRefresh: false
    });
    if (destroyed || !frameEl.isConnected) return;

    // Página com texto extraível mas sem nenhuma caixa (cache antigo só com
    // texto, ou boxes fora da página visível) ficava pesquisável/ouvir, mas
    // impossível de selecionar. Uma releitura forçada (ignora os caches da
    // sessão e do nativo) recompõe as caixas antes de desistir da camada.
    const layoutHasText = Boolean(layout && typeof layout.text === 'string' && layout.text.trim());
    const layoutHasBoxes = Boolean(layout && Array.isArray(layout.boxes) && layout.boxes.length);
    const repairKey = `${bookState.path}::${pageIdx + 1}`;
    if (wantText && layoutHasText && !layoutHasBoxes && !textBoxRepairAttempted.has(repairKey)) {
      textBoxRepairAttempted.add(repairKey);
      const refreshed = await fetchPdfPageLayoutCached(bookState.path, pageIdx + 1, {
        useOcrFallback: true,
        forceRefresh: true
      }).catch(() => null);
      if (destroyed || !frameEl.isConnected) return;
      if (refreshed && Array.isArray(refreshed.boxes) && refreshed.boxes.length) {
        layout = refreshed;
      }
    }

    const boxes = (layout && Array.isArray(layout.boxes)) ? layout.boxes : [];
    if (wantText && textLayerEl) {
      renderPdfTextLayer(textLayerEl, boxes);
      frameEl.setAttribute('data-text-method', (layout && layout.method) || 'empty');
    } else if (textLayerEl) {
      textLayerEl.innerHTML = '';
    }

    if (brefLayerEl) {
      renderPdfBibleRefLinks(brefLayerEl, boxes, {
        marksVisible: getLibraryPrefs().bibleRefMarksVisible === true
      });
    }

    if (hlLayerEl) {
      const hl = renderPdfSearchHighlights(hlLayerEl, boxes, activeQ);
      if (scrollToHighlight && hl.firstEl && typeof hl.firstEl.scrollIntoView === 'function') {
        hl.firstEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    }

    if (prefs.pdfScrollMode === 'continuous') {
      pdfContTextHydratedPages.add(pageIdx);
    }
  }

  function schedulePdfTextLayerHydration(frameEl, pageIdx, seq, { scrollToHighlight = false } = {}) {
    if (!frameEl || destroyed || !isPdf) return;
    if (textLayerDebounceTimer) {
      window.clearTimeout(textLayerDebounceTimer);
      textLayerDebounceTimer = null;
    }
    const delay = scrollToHighlight ? 0 : TEXT_LAYER_DEBOUNCE_MS;
    textLayerDebounceTimer = window.setTimeout(() => {
      textLayerDebounceTimer = null;
      if (destroyed || seq !== loadSeq || !frameEl.isConnected) return;
      hydratePdfFrameTextLayer(frameEl, pageIdx, { scrollToHighlight });
    }, delay);
  }

  function scheduleContinuousTextLayerHydration(frameEl, pageIdx, seq, { scrollToHighlight = false } = {}) {
    if (!frameEl || destroyed || !isPdf) return;
    // Só a página atual e as vizinhas imediatas ganham camada de texto
    // durante a rolagem: montar caixas de seleção/destaques nas até 13
    // páginas do raio de carga competia com o gesto. Página fora do ±1 é
    // agendada quando virar atual/vizinha (handleContinuousScrollPosition
    // e goToPdfPage chamam scheduleContinuousTextLayerAround), e página já
    // montada ou já agendada não é refeita.
    if (!scrollToHighlight && Math.abs(pageIdx - pdfPageIndex) > 1) return;
    if (!scrollToHighlight && pdfContTextHydratedPages.has(pageIdx)) return;
    if (contTextTimers.has(pageIdx)) {
      if (!scrollToHighlight) return;
      window.clearTimeout(contTextTimers.get(pageIdx));
      contTextTimers.delete(pageIdx);
    }
    const delay = scrollToHighlight ? 0 : CONT_TEXT_LAYER_DEBOUNCE_MS;
    const tid = window.setTimeout(() => {
      contTextTimers.delete(pageIdx);
      if (destroyed || seq !== loadSeq || !frameEl.isConnected) return;
      // Rolou para longe antes do prazo: não monta agora; monta quando a
      // página voltar a ser atual/vizinha.
      if (!scrollToHighlight && Math.abs(pageIdx - pdfPageIndex) > 1) return;
      hydratePdfFrameTextLayer(frameEl, pageIdx, { scrollToHighlight });
    }, delay);
    contTextTimers.set(pageIdx, tid);
  }

  function scheduleContinuousTextLayerAround(centerIdx, seq) {
    if (!stageEl || destroyed || !isPdf) return;
    for (let idx = centerIdx - 1; idx <= centerIdx + 1; idx++) {
      if (idx < 0 || idx >= pdfPageCount) continue;
      const frameEl = stageEl.querySelector(`.lib-pdf-page-frame[data-page-idx="${idx}"]`);
      if (frameEl) scheduleContinuousTextLayerHydration(frameEl, idx, seq);
    }
  }

  function refreshAllVisiblePdfHighlights({ scrollToFirst = false } = {}) {
    if (!stageEl || !isPdf) return;
    const frames = stageEl.querySelectorAll('.lib-pdf-page-frame[data-page-idx]');
    frames.forEach((frame) => {
      const idx = Number(frame.getAttribute('data-page-idx'));
      if (Number.isFinite(idx) && idx >= 0) {
        hydratePdfFrameTextLayer(frame, idx, {
          scrollToHighlight: scrollToFirst && idx === pdfPageIndex
        });
      }
    });
  }

  function syncAllVisiblePdfTextMetrics() {
    if (!stageEl || !isPdf) return;
    stageEl.querySelectorAll('.lib-pdf-text-layer').forEach((layer) => {
      syncPdfTextLayerMetrics(layer);
    });
  }

  // ==========================================================================
  // RENDERIZAÇÃO PDF — MODO PAGINADO (2 ESTÁGIOS + ZERO BASE64 + SEM PISCAR)
  // ==========================================================================

  function mountPagedPdfFrame(pageIdx, imgUrl, effMode) {
    if (!stageEl) return null;
    stageEl.innerHTML = `
      <div class="lib-pdf-stage">
        <div
          class="lib-pdf-page-frame"
          data-page-idx="${pageIdx}"
          data-pdf-mode="${effMode}"
          data-exg-canvas-key="library-pdf:${escapeHtml(bookState.path)}:${pageIdx}"
          style="width:${Math.round(prefs.pdfZoom * 100)}%;"
        >
          <img
            class="lib-pdf-page-img"
            decoding="async"
            src="${imgUrl}"
            alt="Página ${pageIdx + 1} de ${pdfPageCount}"
          />
          <div class="lib-pdf-hl-layer" aria-hidden="true"></div>
          <div class="lib-pdf-text-layer"></div>
          <div class="lib-pdf-bref-layer"></div>
        </div>
      </div>
    `;
    stageEl.scrollTop = 0;
    stageEl.scrollLeft = 0;
    const frameEl = stageEl.querySelector('.lib-pdf-page-frame');
    applyMarkupRoots(stageEl);
    // Controlador de seleção ligado já na montagem, antes de as caixas
    // chegarem: toque longo imediato fica enfileirado, não perdido.
    const layerEl = frameEl && frameEl.querySelector('.lib-pdf-text-layer');
    if (layerEl) attachPdfTextSelection(layerEl);
    return frameEl;
  }

  async function renderPdfPagedAt(targetIdx, { scrollToHighlight = false } = {}) {
    if (destroyed || !stageEl) return;
    disconnectObservers();

    const total = Math.max(1, pdfPageCount);
    const nextIdx = Math.max(0, Math.min(total - 1, Math.trunc(Number(targetIdx) || 0)));
    if (nextIdx !== pdfPageIndex) {
      pdfDirection = nextIdx > pdfPageIndex ? 1 : -1;
    }
    pdfPageIndex = nextIdx;
    syncNavControls();

    const seq = ++loadSeq;
    const gen = bumpPdfRenderGeneration();
    const renderW = computePdfRenderWidth(prefs.pdfZoom);
    const fullQual = prefs.pdfQuality || 85;
    const effMode = resolveEffectivePdfMode(prefs.pdfVisualMode);

    // 1. Caminho instantâneo: já está em alta definição no cache em memória
    const cachedFull = getCachedPdfBookPage(bookState.path, pdfPageIndex, {
      maxWidth: renderW,
      quality: fullQual,
      preferFile: true
    });

    if (cachedFull && resolvePageImageUrl(cachedFull)) {
      if (Number(cachedFull.pageCount) > 0) pdfPageCount = Number(cachedFull.pageCount);
      if (Number(cachedFull.width) > 0 && Number(cachedFull.height) > 0) {
        pdfPageAspectRatio = Math.max(0.42, Math.min(2.2, Number(cachedFull.width) / Number(cachedFull.height)));
      }
      const fullUrl = resolvePageImageUrl(cachedFull);
      await decodeImageUrlOffscreen(fullUrl);
      if (destroyed || seq !== loadSeq) return;

      const frameEl = mountPagedPdfFrame(pdfPageIndex, fullUrl, effMode);
      syncNavControls();
      persistProgressNow();
      if (activeDrawer === 'toc' || activeDrawer === 'bookmarks') renderDrawer();

      schedulePdfTextLayerHydration(frameEl, pdfPageIndex, seq, { scrollToHighlight });
      schedulePdfDirectionalPrefetch(pdfPageIndex, renderW, fullQual, gen);
      return;
    }

    // 2. Caminho progressivo em 2 estágios (Preview rápido priority:0 -> Alta definição priority:1)
    const previewW = computePdfPreviewWidth(renderW);
    const useTwoStage = renderW > previewW + 140;

    if (!stageEl.querySelector('.lib-pdf-page-frame')) {
      stageEl.innerHTML = '<div class="lib-empty-card"><p>Renderizando página...</p></div>';
    }

    const previewPromise = useTwoStage
      ? renderPdfBookPage(bookState.path, pdfPageIndex, {
          maxWidth: previewW,
          quality: 66,
          preferFile: true,
          priority: 0,
          generation: gen
        }).catch(() => null)
      : Promise.resolve(null);

    const fullPromise = renderPdfBookPage(bookState.path, pdfPageIndex, {
      maxWidth: renderW,
      quality: fullQual,
      preferFile: true,
      priority: 1,
      generation: gen
    });

    let activeFrameEl = null;

    try {
      // Estágio 1: exibe o preview rápido imediatamente (~15–25 ms)
      if (useTwoStage) {
        const previewRes = await previewPromise;
        if (destroyed || seq !== loadSeq) return;
        const previewUrl = resolvePageImageUrl(previewRes);
        if (previewRes && previewRes.ok && !previewRes.cancelled && previewUrl) {
          if (Number(previewRes.pageCount) > 0) pdfPageCount = Number(previewRes.pageCount);
          if (Number(previewRes.width) > 0 && Number(previewRes.height) > 0) {
            pdfPageAspectRatio = Math.max(0.42, Math.min(2.2, Number(previewRes.width) / Number(previewRes.height)));
          }
          await decodeImageUrlOffscreen(previewUrl);
          if (destroyed || seq !== loadSeq) return;
          activeFrameEl = mountPagedPdfFrame(pdfPageIndex, previewUrl, effMode);
          syncNavControls();
          persistProgressNow();
          if (activeDrawer === 'toc' || activeDrawer === 'bookmarks') renderDrawer();
        }
      }

      // Estágio 2: troca suave para alta definição após decode fora da tela (zero flicker)
      const fullRes = await fullPromise;
      if (destroyed || seq !== loadSeq) return;
      if (!fullRes || !fullRes.ok || fullRes.cancelled) return;

      const fullUrl = resolvePageImageUrl(fullRes);
      if (!fullUrl) throw new Error('Imagem da página indisponível.');

      if (Number(fullRes.pageCount) > 0) pdfPageCount = Number(fullRes.pageCount);
      if (Number(fullRes.width) > 0 && Number(fullRes.height) > 0) {
        pdfPageAspectRatio = Math.max(0.42, Math.min(2.2, Number(fullRes.width) / Number(fullRes.height)));
      }

      await decodeImageUrlOffscreen(fullUrl);
      if (destroyed || seq !== loadSeq) return;

      if (activeFrameEl && activeFrameEl.isConnected) {
        const imgEl = activeFrameEl.querySelector('.lib-pdf-page-img');
        if (imgEl) {
          imgEl.src = fullUrl;
        }
      } else {
        activeFrameEl = mountPagedPdfFrame(pdfPageIndex, fullUrl, effMode);
        syncNavControls();
        persistProgressNow();
        if (activeDrawer === 'toc' || activeDrawer === 'bookmarks') renderDrawer();
      }

      schedulePdfTextLayerHydration(activeFrameEl, pdfPageIndex, seq, { scrollToHighlight });
      schedulePdfDirectionalPrefetch(pdfPageIndex, renderW, fullQual, gen);
    } catch (err) {
      if (destroyed || seq !== loadSeq) return;
      if (!activeFrameEl || !activeFrameEl.isConnected) {
        stageEl.innerHTML = `
          <div class="lib-empty-card">
            <h3>Não foi possível abrir esta página</h3>
            <p>${escapeHtml((err && err.message) || 'Verifique se o arquivo continua no cartão SD ou memória interna.')}</p>
          </div>
        `;
      }
    }
  }
// ==========================================================================
  // RENDERIZAÇÃO PDF — MODO CONTÍNUO VERTICAL (ROLAR PARA BAIXO)
  // ==========================================================================

  function notePdfPageAspectRatio(width, height) {
    // UMA única aplicação global por abertura/renderização (ver
    // pdfContRatioApplied). A primeira página carregada define a altura de
    // todos os espaços ainda não carregados; daí em diante nenhuma página
    // reescreve a variável — página com proporção diferente (capa, folha
    // deitada, inserto) ajusta só o próprio espaço pelo aspect-ratio
    // inline que os pontos de carga já aplicam no slot. Reescrever a
    // variável a cada página redimensionava os 1.285 espaços em loop,
    // realimentando a rolagem até travar tudo (21/12/2026).
    if (pdfContRatioApplied) return;
    const w = Number(width) || 0;
    const h = Number(height) || 0;
    if (w <= 0 || h <= 0) return;
    pdfContRatioApplied = true;
    const next = Math.max(0.42, Math.min(2.2, w / h));
    if (Math.abs(next - pdfPageAspectRatio) < 0.002) return;
    pdfPageAspectRatio = next;
    const wrap = stageEl && stageEl.querySelector('#lib-pdf-cont-wrap');
    if (!wrap) return;
    // Compensa a rolagem pelo deslocamento da página atual: sem isso, ao
    // abrir na pág. 431 a correção única de altura dos espaços acima
    // empurraria a vista para outra página.
    const anchorSlot = pdfContSlotEls[pdfPageIndex] || null;
    const anchorTopBefore = anchorSlot ? anchorSlot.getBoundingClientRect().top : 0;
    wrap.style.setProperty('--lib-pdf-slot-ratio', `${(next * 1000).toFixed(0)} / 1000`);
    if (anchorSlot && stageEl) {
      const delta = anchorSlot.getBoundingClientRect().top - anchorTopBefore;
      if (delta) stageEl.scrollTop += delta;
    }
  }

  function pruneFarPdfContinuousSlots(centerIdx) {
    if (!stageEl) return;
    for (const loadedIdx of Array.from(pdfContLoadedPages)) {
      if (Math.abs(loadedIdx - centerIdx) <= MAX_CONT_PDF_RADIUS) continue;
      if (contTextTimers.has(loadedIdx)) {
        window.clearTimeout(contTextTimers.get(loadedIdx));
        contTextTimers.delete(loadedIdx);
      }
      const slot = stageEl.querySelector(`.lib-pdf-cont-slot[data-page-idx="${loadedIdx}"]`);
      if (slot) {
        slot.innerHTML = `<span class="lib-pdf-slot-ph">Página ${loadedIdx + 1}</span>`;
      }
      pdfContLoadedPages.delete(loadedIdx);
      pdfContTextHydratedPages.delete(loadedIdx);
    }
  }

  function mountContinuousSlotFrame(slot, pageIdx, imgUrl, effMode) {
    slot.innerHTML = `
      <div class="lib-pdf-page-frame lib-pdf-page-frame--cont" data-page-idx="${pageIdx}" data-pdf-mode="${effMode}" data-exg-canvas-key="library-pdf:${escapeHtml(bookState.path)}:${pageIdx}">
        <img
          class="lib-pdf-page-img"
          decoding="async"
          src="${imgUrl}"
          alt="Página ${pageIdx + 1} de ${pdfPageCount}"
        />
        <div class="lib-pdf-hl-layer" aria-hidden="true"></div>
        <div class="lib-pdf-text-layer"></div>
        <div class="lib-pdf-bref-layer"></div>
        <span class="lib-pdf-page-num-badge">${pageIdx + 1}</span>
      </div>
    `;
    const frameEl = slot.querySelector('.lib-pdf-page-frame');
    applyMarkupRoots(slot);
    const layerEl = frameEl && frameEl.querySelector('.lib-pdf-text-layer');
    if (layerEl) attachPdfTextSelection(layerEl);
    return frameEl;
  }

  async function loadPdfContinuousSlot(pageIdx, seq, { scrollToHighlight = false, isPriority = false } = {}) {
    if (destroyed || seq !== loadSeq || !stageEl) return;
    if (pageIdx < 0 || pageIdx >= pdfPageCount) return;
    if (pdfContLoadedPages.has(pageIdx) || pdfContLoadingPages.has(pageIdx)) {
      if (scrollToHighlight) {
        const existingFrame = stageEl.querySelector(`.lib-pdf-page-frame[data-page-idx="${pageIdx}"]`);
        if (existingFrame) hydratePdfFrameTextLayer(existingFrame, pageIdx, { scrollToHighlight: true });
      }
      return;
    }

    const slot = stageEl.querySelector(`.lib-pdf-cont-slot[data-page-idx="${pageIdx}"]`);
    if (!slot) return;

    pdfContLoadingPages.add(pageIdx);
    const renderW = computePdfRenderWidth(prefs.pdfZoom);
    const fullQual = prefs.pdfQuality || 85;
    const effMode = resolveEffectivePdfMode(prefs.pdfVisualMode);

    try {
      const cached = getCachedPdfBookPage(bookState.path, pageIdx, {
        maxWidth: renderW,
        quality: fullQual,
        preferFile: true
      });

      if (cached && resolvePageImageUrl(cached)) {
        const cachedUrl = resolvePageImageUrl(cached);
        if (Number(cached.width) > 0 && Number(cached.height) > 0) {
          notePdfPageAspectRatio(cached.width, cached.height);
          slot.style.aspectRatio = `${Number(cached.width)} / ${Number(cached.height)}`;
        }
        if (destroyed || seq !== loadSeq || !slot.isConnected) return;
        const frameEl = mountContinuousSlotFrame(slot, pageIdx, cachedUrl, effMode);
        pdfContLoadedPages.add(pageIdx);
        scheduleContinuousTextLayerHydration(frameEl, pageIdx, seq, { scrollToHighlight });
        return;
      }

      // 2 estágios para o slot visível / prioritário no modo contínuo
      const previewW = computePdfPreviewWidth(renderW);
      const useTwoStage = isPriority && Math.abs(pageIdx - pdfPageIndex) === 0 && renderW > previewW + 140;
      const dist = Math.abs(pageIdx - pdfPageIndex);
      const fullPriority = isPriority ? 1 : Math.min(9, 2 + dist);

      const previewPromise = useTwoStage
        ? renderPdfBookPage(bookState.path, pageIdx, {
            maxWidth: previewW,
            quality: 66,
            preferFile: true,
            priority: 0
          }).catch(() => null)
        : Promise.resolve(null);

      const fullPromise = renderPdfBookPage(bookState.path, pageIdx, {
        maxWidth: renderW,
        quality: fullQual,
        preferFile: true,
        priority: fullPriority
      });

      let frameEl = null;

      if (useTwoStage) {
        const pRes = await previewPromise;
        if (destroyed || seq !== loadSeq || !slot.isConnected) return;
        const pUrl = resolvePageImageUrl(pRes);
        if (pRes && pRes.ok && !pRes.cancelled && pUrl) {
          if (Number(pRes.width) > 0 && Number(pRes.height) > 0) {
            notePdfPageAspectRatio(pRes.width, pRes.height);
            slot.style.aspectRatio = `${Number(pRes.width)} / ${Number(pRes.height)}`;
          }
          if (destroyed || seq !== loadSeq || !slot.isConnected) return;
          frameEl = mountContinuousSlotFrame(slot, pageIdx, pUrl, effMode);
        }
      }

      const res = await fullPromise;
      if (destroyed || seq !== loadSeq || !slot.isConnected) return;
      if (!res || !res.ok || res.cancelled) return;

      const fullUrl = resolvePageImageUrl(res);
      if (!fullUrl) return;

      if (Number(res.width) > 0 && Number(res.height) > 0) {
        notePdfPageAspectRatio(res.width, res.height);
        slot.style.aspectRatio = `${Number(res.width)} / ${Number(res.height)}`;
      }

      if (destroyed || seq !== loadSeq || !slot.isConnected) return;

      if (frameEl && frameEl.isConnected) {
        const imgEl = frameEl.querySelector('.lib-pdf-page-img');
        if (imgEl) imgEl.src = fullUrl;
      } else {
        frameEl = mountContinuousSlotFrame(slot, pageIdx, fullUrl, effMode);
      }

      pdfContLoadedPages.add(pageIdx);
      scheduleContinuousTextLayerHydration(frameEl, pageIdx, seq, { scrollToHighlight });
    } catch (err) {
      if (slot.isConnected && !pdfContLoadedPages.has(pageIdx)) {
        slot.innerHTML = `<span class="lib-pdf-slot-ph">Erro ao carregar pág. ${pageIdx + 1}</span>`;
      }
    } finally {
      pdfContLoadingPages.delete(pageIdx);
    }
  }

  function renderPdfContinuousView(startAtIdx = pdfPageIndex, { scrollToHighlight = false } = {}) {
    if (destroyed || !stageEl) return;
    disconnectObservers();
    // Nova renderização (abertura, zoom, troca de modo): a primeira página
    // carregada pode aplicar a proporção global uma vez; depois, nunca mais
    // até a próxima renderização/troca de livro.
    pdfContRatioApplied = false;

    const total = Math.max(1, pdfPageCount);
    pdfPageIndex = Math.max(0, Math.min(total - 1, Math.trunc(Number(startAtIdx) || 0)));
    const seq = ++loadSeq;
    bumpPdfRenderGeneration();
    const widthPct = Math.round(prefs.pdfZoom * 100);
    const ratioCss = `${(pdfPageAspectRatio * 1000).toFixed(0)} / 1000`;

    const slotsHtml = [];
    for (let i = 0; i < total; i++) {
      slotsHtml.push(
        `<div class="lib-pdf-cont-slot" data-page-idx="${i}" style="width:${widthPct}%;">` +
        `<span class="lib-pdf-slot-ph">Página ${i + 1}</span></div>`
      );
    }

    stageEl.innerHTML = `<div class="lib-pdf-stage lib-pdf-stage--continuous" id="lib-pdf-cont-wrap" style="--lib-pdf-slot-ratio:${ratioCss};">${slotsHtml.join('')}</div>`;
    pdfContSlotEls = Array.from(stageEl.querySelectorAll('.lib-pdf-cont-slot'));
    syncNavControls();

    pdfContObserver = new IntersectionObserver((entries) => {
      if (destroyed || seq !== loadSeq) return;
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        const idx = Number(entry.target.getAttribute('data-page-idx'));
        if (Number.isFinite(idx) && idx >= 0) {
          loadPdfContinuousSlot(idx, seq, { isPriority: Math.abs(idx - pdfPageIndex) <= 1 });
        }
      }
    }, {
      root: stageEl,
      rootMargin: '1900px 0px'
    });

    pdfContSlotEls.forEach((el) => {
      pdfContObserver.observe(el);
    });

    window.requestAnimationFrame(() => {
      if (destroyed || seq !== loadSeq) return;
      const targetSlot = stageEl.querySelector(`.lib-pdf-cont-slot[data-page-idx="${pdfPageIndex}"]`);
      if (targetSlot) {
        targetSlot.scrollIntoView({ behavior: 'auto', block: 'start' });
      }
      loadPdfContinuousSlot(pdfPageIndex, seq, { scrollToHighlight, isPriority: true });
      if (pdfPageIndex + 1 < total) loadPdfContinuousSlot(pdfPageIndex + 1, seq, { isPriority: false });
      if (pdfPageIndex - 1 >= 0) loadPdfContinuousSlot(pdfPageIndex - 1, seq, { isPriority: false });
      persistProgressNow();
    });
  }

  function goToPdfPage(targetIdx, { scrollToHighlight = false } = {}) {
    const total = Math.max(1, pdfPageCount);
    const safeIdx = Math.max(0, Math.min(total - 1, Math.trunc(Number(targetIdx) || 0)));

    if (prefs.pdfScrollMode === 'continuous') {
      const slot = stageEl && stageEl.querySelector(`.lib-pdf-cont-slot[data-page-idx="${safeIdx}"]`);
      if (slot) {
        if (safeIdx !== pdfPageIndex) {
          pdfDirection = safeIdx > pdfPageIndex ? 1 : -1;
        }
        pdfPageIndex = safeIdx;
        syncNavControls();
        slot.scrollIntoView({ behavior: 'auto', block: 'start' });
        // Página já carregada mas sem camada de texto (estava fora do ±1):
        // monta agora a dela e das vizinhas.
        scheduleContinuousTextLayerAround(safeIdx, loadSeq);
        loadPdfContinuousSlot(safeIdx, loadSeq, { scrollToHighlight, isPriority: true });
        if (safeIdx + 1 < total) loadPdfContinuousSlot(safeIdx + 1, loadSeq, { isPriority: false });
        pruneFarPdfContinuousSlots(safeIdx);
        schedulePersistProgress();
        return;
      }
      renderPdfContinuousView(safeIdx, { scrollToHighlight });
      return;
    }

    renderPdfPagedAt(safeIdx, { scrollToHighlight });
  }

  async function initPdfReader() {
    try {
      const info = await openPdfBook(bookState.path);
      if (destroyed) return;
      pdfPageCount = Number(info && info.pageCount) || 0;
      if (pdfPageCount <= 0) {
        stageEl.innerHTML = '<div class="lib-empty-card"><h3>PDF vazio ou protegido</h3><p>Este arquivo não possui páginas legíveis.</p></div>';
        return;
      }
      pdfPageIndex = Math.max(0, Math.min(pdfPageCount - 1, pdfPageIndex));
      if (prefs.pdfScrollMode === 'continuous') {
        renderPdfContinuousView(pdfPageIndex);
      } else {
        await renderPdfPagedAt(pdfPageIndex);
      }
      refreshStudyData({ syncPdfOutline: true });
    } catch (err) {
      if (destroyed) return;
      stageEl.innerHTML = `
        <div class="lib-empty-card">
          <h3>Arquivo PDF indisponível</h3>
          <p>${escapeHtml((err && err.message) || 'Não foi possível ler o PDF neste caminho.')}</p>
          <p style="font-size:12px;word-break:break-all;">${escapeHtml(bookState.path)}</p>
        </div>
      `;
    }
  }

  // ==========================================================================
  // RENDERIZAÇÃO EPUB — MODO PAGINADO (CAPÍTULO) E MODO CONTÍNUO VERTICAL
  // ==========================================================================

  function applyEpubVisualPrefs(overrideSize = null) {
    if (!stageEl) return;
    const fontSize = Number.isFinite(overrideSize) ? overrideSize : prefs.epubFontSize;
    const fontStack = prefs.epubFontFamily === 'sans'
      ? 'var(--font-sans, system-ui, sans-serif)'
      : 'var(--font-serif, Georgia, serif)';
    const align = prefs.epubJustify ? 'justify' : 'left';

    stageEl.querySelectorAll('.lib-epub-article').forEach((art) => {
      art.style.setProperty('--lib-epub-size', `${fontSize}px`);
      art.style.setProperty('--lib-epub-lh', String(prefs.epubLineHeight));
      art.style.setProperty('--lib-epub-font', fontStack);
      art.style.setProperty('--lib-epub-align', align);
    });
  }

  function bindEpubInternalLinks(rootEl) {
    if (!rootEl) return;
    rootEl.addEventListener('click', (ev) => {
      const link = ev.target.closest('a[data-epub-chapter]');
      if (!link) return;
      ev.preventDefault();
      const chIdx = Number(link.getAttribute('data-epub-chapter'));
      const frag = link.getAttribute('data-epub-frag') || '';
      if (Number.isFinite(chIdx) && chIdx >= 0) {
        goToEpubChapter(chIdx, frag);
      }
    });
  }

  function scrollToEpubFragment(scopeEl, fragmentId) {
    if (!scopeEl || !fragmentId) return false;
    try {
      const target = scopeEl.querySelector(`[id="${CSS.escape(fragmentId)}"], [name="${CSS.escape(fragmentId)}"]`);
      if (target && typeof target.scrollIntoView === 'function') {
        target.scrollIntoView({ behavior: 'auto', block: 'start' });
        return true;
      }
    } catch (err) {
      // ignora seletor inválido
    }
    return false;
  }

  function prefetchAdjacentEpubChapters(centerIdx) {
    if (destroyed || isPdf || epubChapterCount <= 1) return;
    if (centerIdx + 1 < epubChapterCount) {
      prefetchEpubChapter(bookState.path, centerIdx + 1);
    }
    if (centerIdx - 1 >= 0) {
      prefetchEpubChapter(bookState.path, centerIdx - 1);
    }
  }

  async function renderEpubPagedAt(targetIdx, fragmentId = '') {
    if (destroyed || !stageEl) return;
    disconnectObservers();

    const total = Math.max(1, epubChapterCount);
    epubChapterIndex = Math.max(0, Math.min(total - 1, Math.trunc(Number(targetIdx) || 0)));
    syncNavControls();

    const seq = ++loadSeq;
    stageEl.innerHTML = '<div class="lib-empty-card"><p>Carregando capítulo...</p></div>';

    try {
      const ch = await loadEpubChapter(bookState.path, epubChapterIndex);
      if (destroyed || seq !== loadSeq) return;

      epubChapterTitle = (ch && ch.title) || `Capítulo ${epubChapterIndex + 1}`;
      epubChapterCount = Number(ch && ch.chapterCount) || epubChapterCount;

      stageEl.innerHTML = `
        <div class="lib-epub-stage">
          <article class="lib-epub-article exg-markup-root" id="lib-epub-article" data-exg-target-key="library-epub:${escapeHtml(bookState.path)}:${epubChapterIndex}">
            ${sanitizeHtmlAllowlist((ch && ch.html) || '<p>(Capítulo sem texto visível)</p>')}
          </article>
        </div>
      `;

      applyEpubVisualPrefs();
      syncNavControls();
      persistProgressNow();

      const artEl = stageEl.querySelector('#lib-epub-article');
      applyMarkupRoots(stageEl);
      bindEpubInternalLinks(artEl);
      enhanceBibleReferences(artEl, { includeChapterOnly: true });

      window.requestAnimationFrame(() => {
        if (!scrollToEpubFragment(stageEl, fragmentId)) {
          stageEl.scrollTop = 0;
        }
      });

      prefetchAdjacentEpubChapters(epubChapterIndex);
      if (activeDrawer === 'toc' || activeDrawer === 'bookmarks') renderDrawer();
    } catch (err) {
      if (destroyed || seq !== loadSeq) return;
      stageEl.innerHTML = `
        <div class="lib-empty-card">
          <h3>Não foi possível carregar o capítulo</h3>
          <p>${escapeHtml((err && err.message) || 'Erro ao ler conteúdo interno do EPUB.')}</p>
        </div>
      `;
    }
  }

  function buildEpubContinuousChapterEl(chIdx, chData) {
    const sec = document.createElement('section');
    sec.className = 'lib-epub-cont-ch';
    sec.setAttribute('data-ch-idx', String(chIdx));
    sec.setAttribute('data-ch-title', (chData && chData.title) || `Capítulo ${chIdx + 1}`);
    sec.innerHTML = `
      <div class="lib-epub-cont-divider" data-bref-skip="1">
        <span>${escapeHtml((chData && chData.title) || `Capítulo ${chIdx + 1}`)} (${chIdx + 1}/${Math.max(1, epubChapterCount)})</span>
      </div>
      <article class="lib-epub-article exg-markup-root" data-exg-target-key="library-epub:${escapeHtml(bookState.path)}:${chIdx}">
        ${sanitizeHtmlAllowlist((chData && chData.html) || '<p>(Capítulo sem texto visível)</p>')}
      </article>
    `;
    bindEpubInternalLinks(sec);
    const artEl = sec.querySelector('.lib-epub-article');
    applyMarkupRoots(sec);
    if (artEl) enhanceBibleReferences(artEl, { includeChapterOnly: true });
    return sec;
  }

  async function appendNextEpubContinuousChapter(seq) {
    if (destroyed || seq !== loadSeq || epubContBusyAppend) return;
    if (epubContEndIdx + 1 >= epubChapterCount) return;

    const listEl = stageEl && stageEl.querySelector('#lib-epub-cont-list');
    const sentinelEl = stageEl && stageEl.querySelector('#lib-epub-cont-sentinel');
    if (!listEl) return;

    epubContBusyAppend = true;
    const nextIdx = epubContEndIdx + 1;
    if (sentinelEl) sentinelEl.textContent = `Carregando capítulo ${nextIdx + 1}...`;

    try {
      const ch = await loadEpubChapter(bookState.path, nextIdx);
      if (destroyed || seq !== loadSeq || !listEl.isConnected) return;
      const sec = buildEpubContinuousChapterEl(nextIdx, ch);
      listEl.appendChild(sec);
      epubContEndIdx = nextIdx;
      applyEpubVisualPrefs();
      prefetchAdjacentEpubChapters(epubContEndIdx);
      if (sentinelEl) {
        sentinelEl.textContent = epubContEndIdx + 1 < epubChapterCount
          ? 'Role para continuar para o próximo capítulo...'
          : 'Fim do livro.';
      }
    } catch (err) {
      if (sentinelEl) sentinelEl.textContent = 'Toque para tentar carregar o próximo capítulo.';
    } finally {
      epubContBusyAppend = false;
    }
  }

  async function prependPrevEpubContinuousChapter(seq) {
    if (destroyed || seq !== loadSeq || epubContBusyAppend) return;
    if (epubContStartIdx <= 0) return;

    const listEl = stageEl && stageEl.querySelector('#lib-epub-cont-list');
    const prevWrap = stageEl && stageEl.querySelector('#lib-epub-cont-prev-wrap');
    if (!listEl) return;

    epubContBusyAppend = true;
    const prevIdx = epubContStartIdx - 1;
    const prevScrollH = stageEl.scrollHeight;
    const prevScrollTop = stageEl.scrollTop;

    try {
      const ch = await loadEpubChapter(bookState.path, prevIdx);
      if (destroyed || seq !== loadSeq || !listEl.isConnected) return;
      const sec = buildEpubContinuousChapterEl(prevIdx, ch);
      listEl.insertBefore(sec, listEl.firstChild);
      epubContStartIdx = prevIdx;
      applyEpubVisualPrefs();
      const deltaH = stageEl.scrollHeight - prevScrollH;
      stageEl.scrollTop = prevScrollTop + Math.max(0, deltaH);
      if (prevWrap) {
        prevWrap.hidden = epubContStartIdx <= 0;
      }
    } catch (err) {
      onToast('Não foi possível carregar o capítulo anterior.');
    } finally {
      epubContBusyAppend = false;
    }
  }

  async function renderEpubContinuousAt(targetIdx, fragmentId = '') {
    if (destroyed || !stageEl) return;
    disconnectObservers();

    const total = Math.max(1, epubChapterCount);
    epubChapterIndex = Math.max(0, Math.min(total - 1, Math.trunc(Number(targetIdx) || 0)));
    epubContStartIdx = epubChapterIndex;
    epubContEndIdx = epubChapterIndex;
    syncNavControls();

    const seq = ++loadSeq;
    stageEl.innerHTML = '<div class="lib-empty-card"><p>Carregando leitura contínua...</p></div>';

    try {
      const ch = await loadEpubChapter(bookState.path, epubChapterIndex);
      if (destroyed || seq !== loadSeq) return;

      epubChapterTitle = (ch && ch.title) || `Capítulo ${epubChapterIndex + 1}`;
      epubChapterCount = Number(ch && ch.chapterCount) || epubChapterCount;

      stageEl.innerHTML = `
        <div class="lib-epub-stage lib-epub-stage--continuous">
          <div id="lib-epub-cont-prev-wrap" style="text-align:center;margin-bottom:12px;" ${epubContStartIdx <= 0 ? 'hidden' : ''}>
            <button type="button" class="lib-btn lib-btn--soft lib-btn--sm" id="lib-epub-load-prev">
              Carregar capítulo anterior
            </button>
          </div>
          <div id="lib-epub-cont-list"></div>
          <div class="lib-epub-cont-sentinel" id="lib-epub-cont-sentinel">
            ${epubContEndIdx + 1 < epubChapterCount ? 'Role para carregar o próximo capítulo...' : 'Fim do livro.'}
          </div>
        </div>
      `;

      const listEl = stageEl.querySelector('#lib-epub-cont-list');
      const firstSec = buildEpubContinuousChapterEl(epubChapterIndex, ch);
      listEl.appendChild(firstSec);
      applyEpubVisualPrefs();
      syncNavControls();
      persistProgressNow();
      prefetchAdjacentEpubChapters(epubChapterIndex);

      stageEl.querySelector('#lib-epub-load-prev')?.addEventListener('click', () => {
        prependPrevEpubContinuousChapter(seq);
      });

      const sentinelEl = stageEl.querySelector('#lib-epub-cont-sentinel');
      if (sentinelEl) {
        sentinelEl.addEventListener('click', () => appendNextEpubContinuousChapter(seq));
        epubContObserver = new IntersectionObserver((entries) => {
          if (destroyed || seq !== loadSeq) return;
          for (const entry of entries) {
            if (entry.isIntersecting) {
              appendNextEpubContinuousChapter(seq);
            }
          }
        }, {
          root: stageEl,
          rootMargin: '520px 0px'
        });
        epubContObserver.observe(sentinelEl);
      }

      window.requestAnimationFrame(() => {
        if (!scrollToEpubFragment(firstSec, fragmentId)) {
          stageEl.scrollTop = 0;
        }
      });

      if (activeDrawer === 'toc' || activeDrawer === 'bookmarks') renderDrawer();
    } catch (err) {
      if (destroyed || seq !== loadSeq) return;
      stageEl.innerHTML = `
        <div class="lib-empty-card">
          <h3>Não foi possível carregar o capítulo</h3>
          <p>${escapeHtml((err && err.message) || 'Erro ao ler conteúdo interno do EPUB.')}</p>
        </div>
      `;
    }
  }

  function goToEpubChapter(targetIdx, fragmentId = '') {
    const total = Math.max(1, epubChapterCount);
    const safeIdx = Math.max(0, Math.min(total - 1, Math.trunc(Number(targetIdx) || 0)));

    if (prefs.epubScrollMode === 'continuous') {
      const existingSec = stageEl && stageEl.querySelector(`.lib-epub-cont-ch[data-ch-idx="${safeIdx}"]`);
      if (existingSec) {
        epubChapterIndex = safeIdx;
        epubChapterTitle = existingSec.getAttribute('data-ch-title') || `Capítulo ${safeIdx + 1}`;
        syncNavControls();
        if (!scrollToEpubFragment(existingSec, fragmentId)) {
          existingSec.scrollIntoView({ behavior: 'auto', block: 'start' });
        }
        schedulePersistProgress();
        return;
      }
      renderEpubContinuousAt(safeIdx, fragmentId);
      return;
    }

    renderEpubPagedAt(safeIdx, fragmentId);
  }

  async function initEpubReader() {
    try {
      const meta = await openEpubBook(bookState.path);
      if (destroyed) return;
      epubMeta = meta;
      epubChapterCount = Number(meta && meta.chapterCount) || 0;
      if (meta && meta.title && titleEl && (!bookState.title || bookState.title === bookState.fileName)) {
        titleEl.textContent = meta.title;
      }
      if (epubChapterCount <= 0) {
        stageEl.innerHTML = '<div class="lib-empty-card"><h3>EPUB sem capítulos</h3><p>Não foi possível localizar capítulos legíveis neste arquivo.</p></div>';
        return;
      }
      epubChapterIndex = Math.max(0, Math.min(epubChapterCount - 1, epubChapterIndex));
      if (prefs.epubScrollMode === 'continuous') {
        await renderEpubContinuousAt(epubChapterIndex);
      } else {
        await renderEpubPagedAt(epubChapterIndex);
      }
      refreshStudyData({ syncPdfOutline: false });
    } catch (err) {
      if (destroyed) return;
      stageEl.innerHTML = `
        <div class="lib-empty-card">
          <h3>Arquivo EPUB indisponível</h3>
          <p>${escapeHtml((err && err.message) || 'Não foi possível abrir o arquivo EPUB.')}</p>
          <p style="font-size:12px;word-break:break-all;">${escapeHtml(bookState.path)}</p>
        </div>
      `;
    }
  }

  // ==========================================================================
  // RASTREAMENTO DE POSIÇÃO NO MODO CONTÍNUO (PDF & EPUB)
  // ==========================================================================

  function handleContinuousScrollPosition() {
    if (destroyed || !stageEl) return;
    const stageRect = stageEl.getBoundingClientRect();
    const anchorY = stageRect.top + (stageRect.height * 0.3);

    if (isPdf && prefs.pdfScrollMode === 'continuous') {
      // Busca binária nos espaços já guardados: antes cada quadro da
      // rolagem fazia querySelectorAll dos 1.285 espaços e media a posição
      // de todas as páginas anteriores, forçando layout no meio do gesto.
      const slots = pdfContSlotEls.length
        ? pdfContSlotEls
        : Array.from(stageEl.querySelectorAll('.lib-pdf-cont-slot'));
      let bestIdx = pdfPageIndex;
      let lo = 0;
      let hi = slots.length - 1;
      while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        const r = slots[mid].getBoundingClientRect();
        if (r.bottom < anchorY) {
          bestIdx = Number(slots[mid].getAttribute('data-page-idx'));
          lo = mid + 1;
        } else if (r.top > anchorY) {
          if (mid === 0) bestIdx = 0;
          hi = mid - 1;
        } else {
          bestIdx = Number(slots[mid].getAttribute('data-page-idx'));
          break;
        }
      }
      if (Number.isFinite(bestIdx) && bestIdx !== pdfPageIndex) {
        pdfDirection = bestIdx > pdfPageIndex ? 1 : -1;
        pdfPageIndex = bestIdx;
        syncNavControls();
        pruneFarPdfContinuousSlots(bestIdx);
        // Camada de texto só da atual ±1: ao virar a página, agenda a nova
        // atual e as vizinhas que já tiverem imagem montada.
        scheduleContinuousTextLayerAround(bestIdx, loadSeq);
        // Começa já a próxima página no sentido da rolagem, para ela estar
        // pronta quando entrar na tela em vez de só começar no observador.
        loadPdfContinuousSlot(bestIdx + pdfDirection, loadSeq, { isPriority: false });
        schedulePersistProgress();
      }
      return;
    }

    if (!isPdf && prefs.epubScrollMode === 'continuous') {
      const sections = stageEl.querySelectorAll('.lib-epub-cont-ch');
      let activeSec = null;
      for (let i = 0; i < sections.length; i++) {
        const r = sections[i].getBoundingClientRect();
        if (r.top <= anchorY) activeSec = sections[i];
        else break;
      }
      if (activeSec) {
        const idx = Number(activeSec.getAttribute('data-ch-idx'));
        if (Number.isFinite(idx) && idx !== epubChapterIndex) {
          epubChapterIndex = idx;
          epubChapterTitle = activeSec.getAttribute('data-ch-title') || `Capítulo ${idx + 1}`;
          syncNavControls();
          schedulePersistProgress();
        }
      }
    }
  }

  const onStageScroll = () => {
    if (scrollRafId) return;
    scrollRafId = window.requestAnimationFrame(() => {
      scrollRafId = 0;
      handleContinuousScrollPosition();
    });
  };
  stageEl?.addEventListener('scroll', onStageScroll, { passive: true });

  // ==========================================================================
  // APLICAÇÃO DE ZOOM / TROCA DE LIVRO (EX.: NOVO PDF SEPARADO)
  // ==========================================================================

  function applyPdfZoomCommit(nextZoom) {
    prefs = updateLibraryPrefs({ pdfZoom: nextZoom });
    showZoomPill(`Zoom ${Math.round(prefs.pdfZoom * 100)}%`);
    syncNavControls();
    if (activeDrawer === 'display') renderDrawer();
    if (prefs.pdfScrollMode === 'continuous') {
      renderPdfContinuousView(pdfPageIndex);
    } else {
      renderPdfPagedAt(pdfPageIndex);
    }
  }

  async function switchToNewPdfBook(newBook) {
    if (!newBook || !newBook.path || destroyed) return;
    disconnectObservers();
    clearPdfTextLayerSessionCache(bookState.path);
    await closePdfBook().catch(() => {});

    isPdf = true;
    bookState = { ...newBook };
    pdfPageCount = Math.max(0, Number(newBook.totalPages) || 0);
    pdfPageIndex = Math.max(0, Number(newBook.currentPage) || 0);
    pdfDirection = 1;
    // Livro novo: proporção volta ao padrão e a aplicação global única é
    // rearmada (a renderização seguinte também reseta a trava).
    pdfPageAspectRatio = 0.707;
    pdfContRatioApplied = false;
    lastTtsContextKey = '';
    dbTocItems = [];
    bookBookmarks = [];
    pdfSearchState.query = '';
    pdfSearchState.activeHighlightQuery = '';
    pdfSearchState.hits = [];
    pdfSearchState.statsLoaded = false;
    pdfSearchState.cachedPages = 0;
    pdfSpreadState.audit = null;
    pdfSpreadState.lastSplitResult = null;

    if (titleEl) titleEl.textContent = bookState.title || bookState.fileName || 'PDF';
    if (favStarEl) favStarEl.innerHTML = bookState.isFavorite ? '&#9733;' : '&#9734;';
    syncTtsButtonVisual();

    await initPdfReader();
  }

  // ==========================================================================
  // GESTOS TÁTEIS: ARRASTO HORIZONTAL (1 DEDO) + PINÇA ZOOM (2 DEDOS)
  // ==========================================================================

  const gestures = attachLibraryReaderGestures(stageEl, {
    isSwipeEnabled: () => {
      if (activeDrawer) return false;
      return isPdf ? prefs.pdfScrollMode !== 'continuous' : prefs.epubScrollMode !== 'continuous';
    },
    onSwipePrev: () => {
      if (isPdf) {
        if (pdfPageIndex > 0) goToPdfPage(pdfPageIndex - 1);
      } else if (epubChapterIndex > 0) {
        goToEpubChapter(epubChapterIndex - 1);
      }
    },
    onSwipeNext: () => {
      if (isPdf) {
        if (pdfPageIndex < pdfPageCount - 1) goToPdfPage(pdfPageIndex + 1);
      } else if (epubChapterIndex < epubChapterCount - 1) {
        goToEpubChapter(epubChapterIndex + 1);
      }
    },
    onPinchStart: () => {
      pinchStartPdfZoom = prefs.pdfZoom;
      pinchLivePdfZoom = prefs.pdfZoom;
      pinchStartEpubSize = prefs.epubFontSize;
      pinchLiveEpubSize = prefs.epubFontSize;
    },
    onPinchMove: ({ scale }) => {
      if (isPdf) {
        const nextZ = Math.max(0.7, Math.min(2.5, Number((pinchStartPdfZoom * scale).toFixed(2))));
        pinchLivePdfZoom = nextZ;
        const widthPct = `${Math.round(nextZ * 100)}%`;
        if (prefs.pdfScrollMode === 'continuous') {
          stageEl.querySelectorAll('.lib-pdf-cont-slot').forEach((s) => { s.style.width = widthPct; });
        } else {
          const frame = stageEl.querySelector('.lib-pdf-page-frame');
          if (frame) frame.style.width = widthPct;
        }
        showZoomPill(`Zoom ${Math.round(nextZ * 100)}%`);
      } else {
        const nextSz = Math.max(14, Math.min(32, Math.round(pinchStartEpubSize * scale)));
        if (nextSz !== pinchLiveEpubSize) {
          pinchLiveEpubSize = nextSz;
          applyEpubVisualPrefs(nextSz);
        }
        showZoomPill(`Fonte ${nextSz}px`);
      }
    },
    onPinchEnd: ({ changed }) => {
      if (!changed) return;
      if (isPdf) {
        if (Math.abs(pinchLivePdfZoom - prefs.pdfZoom) >= 0.04) {
          applyPdfZoomCommit(pinchLivePdfZoom);
        } else {
          syncAllVisiblePdfTextMetrics();
        }
      } else if (pinchLiveEpubSize !== prefs.epubFontSize) {
        prefs = updateLibraryPrefs({ epubFontSize: pinchLiveEpubSize });
        store.updatePrefs({ fontSize: prefs.epubFontSize });
        applyEpubVisualPrefs();
        syncNavControls();
        if (activeDrawer === 'display') renderDrawer();
      }
    }
  });

  // ==========================================================================
  // PAINÉIS FLUTUANTES (CAPÍTULOS, MARCAÇÕES, BUSCA E AJUSTES)
  // ==========================================================================

  function closeDrawer() {
    activeDrawer = '';
    renderDrawer();
  }

  function renderDrawer() {
    if (!drawerHostEl || destroyed) return;
    if (!activeDrawer) {
      drawerHostEl.innerHTML = '';
      return;
    }

    if (activeDrawer === 'toc') {
      renderReaderTocDrawer({
        hostEl: drawerHostEl,
        book: bookState,
        isPdf,
        tocItems: getEffectiveTocItems(),
        currentPage: pdfPageIndex + 1,
        currentChapter: epubChapterIndex,
        panelState: studyPanelState,
        onJumpPdfPage: (pageIdx) => goToPdfPage(pageIdx),
        onJumpEpubChapter: (chIdx, frag) => goToEpubChapter(chIdx, frag),
        onSyncPdfOutline: isPdf && bookState.id ? async () => {
          const items = await ensurePdfNativeTocSynced(bookState.id, bookState.path, { forceExtract: true });
          dbTocItems = Array.isArray(items) ? items : [];
          onToast(dbTocItems.length
            ? `Sumário nativo carregado (${dbTocItems.length} itens).`
            : 'Este PDF não possui sumário embutido. Use "+ Cap.".');
          syncNavControls();
          renderDrawer();
        } : null,
        onTocChanged: async () => {
          await refreshStudyData({ syncPdfOutline: false });
        },
        onClose: closeDrawer,
        onToast
      });
      return;
    }

    if (activeDrawer === 'bookmarks') {
      renderReaderBookmarksDrawer({
        hostEl: drawerHostEl,
        book: bookState,
        isPdf,
        bookmarks: bookBookmarks,
        currentPage: pdfPageIndex + 1,
        currentChapter: epubChapterIndex,
        currentChapterLabel: epubChapterTitle,
        panelState: studyPanelState,
        onJumpPdfPage: (pageIdx) => goToPdfPage(pageIdx),
        onJumpEpubChapter: (chIdx, frag) => goToEpubChapter(chIdx, frag),
        onBookmarksChanged: async () => {
          await refreshStudyData({ syncPdfOutline: false });
        },
        onClose: closeDrawer,
        onToast
      });
      return;
    }

    if (activeDrawer === 'search') {
      if (isPdf) {
        renderPdfSearchDrawer({
          hostEl: drawerHostEl,
          book: bookState,
          pdfPageCount,
          searchState: pdfSearchState,
          onJumpToHit: (hit) => {
            closeDrawer();
            goToPdfPage(Math.max(0, Number(hit.pageNumber) - 1), { scrollToHighlight: true });
          },
          onClearHighlights: () => refreshAllVisiblePdfHighlights({ scrollToFirst: false }),
          onIndexCompleted: () => {
            clearPdfTextLayerSessionCache(bookState.path);
            refreshAllVisiblePdfHighlights({ scrollToFirst: false });
          },
          onRerenderDrawer: () => {
            if (!destroyed && activeDrawer === 'search') renderDrawer();
          },
          onClose: closeDrawer,
          onToast
        });
      } else {
        renderEpubSearchDrawer({
          hostEl: drawerHostEl,
          book: bookState,
          searchState: epubSearchState,
          onJumpChapter: (idx) => goToEpubChapter(idx),
          onRerenderDrawer: () => {
            if (!destroyed && activeDrawer === 'search') renderDrawer();
          },
          onClose: closeDrawer,
          onToast
        });
      }
      return;
    }

    if (activeDrawer === 'verses') {
      renderVerseIndexDrawer({
        hostEl: drawerHostEl,
        book: bookState,
        isPdf,
        totalUnits: isPdf ? pdfPageCount : epubChapterCount,
        onJumpPdfPage: (pageIdx) => goToPdfPage(pageIdx),
        onJumpEpubChapter: (chIdx) => goToEpubChapter(chIdx),
        onNavigateBible: (parsed) => {
          if (typeof onNavigateBible === 'function') onNavigateBible(parsed);
        },
        onClose: closeDrawer,
        onToast
      });
      return;
    }

    renderReaderDisplayDrawer({
      hostEl: drawerHostEl,
      isPdf,
      book: bookState,
      prefs,
      pdfPageCount,
      pdfPageIndex,
      spreadState: pdfSpreadState,
      onPrefsChanged: (nextPrefs) => {
        prefs = nextPrefs;
        syncNavControls();
      },
      onApplyPdfZoom: (nextZoom) => applyPdfZoomCommit(nextZoom),
      onApplyPdfVisualMode: (vmode) => {
        const eff = resolveEffectivePdfMode(vmode);
        stageEl.querySelectorAll('.lib-pdf-page-frame').forEach((fr) => {
          fr.setAttribute('data-pdf-mode', eff);
        });
      },
      onChangeScrollMode: (mode) => {
        if (isPdf) {
          if (mode === 'continuous') renderPdfContinuousView(pdfPageIndex);
          else renderPdfPagedAt(pdfPageIndex);
        } else {
          if (mode === 'continuous') renderEpubContinuousAt(epubChapterIndex);
          else renderEpubPagedAt(epubChapterIndex);
        }
      },
      onTogglePdfTextLayer: () => {
        refreshAllVisiblePdfHighlights({ scrollToFirst: false });
      },
      onToggleBibleRefMarks: () => {
        applyBibleRefMarksVisibility();
      },
      onJumpPdfPage: (pageIdx) => goToPdfPage(pageIdx),
      onApplyEpubVisuals: () => applyEpubVisualPrefs(),
      onTogglePin: async () => {
        if (typeof onTogglePin !== 'function') return;
        const nextPin = !bookState.isPinned;
        await onTogglePin(bookState, nextPin);
        bookState.isPinned = nextPin;
        if (!destroyed && activeDrawer === 'display') renderDrawer();
      },
      onOpenNewSplitBook: (newBook) => switchToNewPdfBook(newBook),
      onRerenderDrawer: () => {
        if (!destroyed && activeDrawer === 'display') renderDrawer();
      },
      onClose: closeDrawer,
      onToast
    });
  }

  // ==========================================================================
  // EVENTOS DE CONTROLE, TTS, REDIMENSIONAMENTO E TECLADO
  // ==========================================================================

  containerEl.querySelector('#lib-rd-back')?.addEventListener('click', () => {
    destroy();
    onClose();
  });

  ttsBtnEl?.addEventListener('click', handleReaderTtsToggle);

  unsubTts = subscribeTtsState((snap) => {
    if (!destroyed) syncTtsButtonVisual(snap);
  });

  containerEl.querySelector('#lib-rd-toc')?.addEventListener('click', () => {
    activeDrawer = activeDrawer === 'toc' ? '' : 'toc';
    renderDrawer();
  });

  containerEl.querySelector('#lib-rd-bookmarks')?.addEventListener('click', () => {
    activeDrawer = activeDrawer === 'bookmarks' ? '' : 'bookmarks';
    renderDrawer();
  });

  containerEl.querySelector('#lib-rd-verses')?.addEventListener('click', () => {
    activeDrawer = activeDrawer === 'verses' ? '' : 'verses';
    renderDrawer();
  });

  containerEl.querySelector('#lib-rd-search')?.addEventListener('click', () => {
    activeDrawer = activeDrawer === 'search' ? '' : 'search';
    renderDrawer();
  });

  containerEl.querySelector('#lib-rd-display')?.addEventListener('click', () => {
    activeDrawer = activeDrawer === 'display' ? '' : 'display';
    renderDrawer();
  });

  containerEl.querySelector('#lib-rd-fav')?.addEventListener('click', async () => {
    if (typeof onToggleFavorite !== 'function') return;
    const nextFav = !bookState.isFavorite;
    await onToggleFavorite(bookState, nextFav);
    bookState.isFavorite = nextFav;
    if (favStarEl) favStarEl.innerHTML = nextFav ? '&#9733;' : '&#9734;';
  });

  containerEl.querySelector('#lib-rd-edit')?.addEventListener('click', () => {
    if (typeof onEditBook === 'function') {
      onEditBook(bookState, (updated) => {
        if (destroyed || !updated) return;
        bookState = { ...bookState, ...updated };
        if (titleEl && bookState.title) titleEl.textContent = bookState.title;
      });
    }
  });

  prevBtnEl?.addEventListener('click', () => {
    if (isPdf) goToPdfPage(pdfPageIndex - 1);
    else goToEpubChapter(epubChapterIndex - 1);
  });

  nextBtnEl?.addEventListener('click', () => {
    if (isPdf) goToPdfPage(pdfPageIndex + 1);
    else goToEpubChapter(epubChapterIndex + 1);
  });

  sliderEl?.addEventListener('change', () => {
    const val = Math.max(1, Number(sliderEl.value) || 1);
    if (isPdf) goToPdfPage(val - 1);
    else goToEpubChapter(val - 1);
  });

  posBtnEl?.addEventListener('click', () => {
    activeDrawer = isPdf ? 'display' : 'toc';
    renderDrawer();
  });

  const onWindowResize = () => {
    if (destroyed) return;
    if (isPdf) syncAllVisiblePdfTextMetrics();
  };
  window.addEventListener('resize', onWindowResize);

  const onKeyDown = (ev) => {
    if (destroyed) return;
    const tag = (ev.target && ev.target.tagName) ? ev.target.tagName.toLowerCase() : '';
    if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
    if (ev.key === 'Escape') {
      if (activeDrawer) {
        closeDrawer();
      } else {
        destroy();
        onClose();
      }
      return;
    }
    if (ev.key === 'ArrowLeft') {
      if (isPdf) goToPdfPage(pdfPageIndex - 1);
      else goToEpubChapter(epubChapterIndex - 1);
    } else if (ev.key === 'ArrowRight') {
      if (isPdf) goToPdfPage(pdfPageIndex + 1);
      else goToEpubChapter(epubChapterIndex + 1);
    }
  };
  window.addEventListener('keydown', onKeyDown);

  function destroy() {
    if (destroyed) return;
    destroyed = true;
    if (unsubTts) {
      try { unsubTts(); } catch (err) { /* noop */ }
      unsubTts = null;
    }
    disconnectObservers();
    gestures.destroy();
    if (scrollRafId) window.cancelAnimationFrame(scrollRafId);
    if (progressDebounceTimer) window.clearTimeout(progressDebounceTimer);
    if (zoomBadgeTimer) window.clearTimeout(zoomBadgeTimer);
    stageEl?.removeEventListener('scroll', onStageScroll);
    window.removeEventListener('resize', onWindowResize);
    window.removeEventListener('keydown', onKeyDown);
    if (isPdf) {
      bumpPdfRenderGeneration();
      closePdfBook().catch(() => {});
    }
    if (containerEl) containerEl.innerHTML = '';
  }

  if (isPdf) initPdfReader();
  else initEpubReader();

  return { destroy };
}

// FIM library-reader-view.js

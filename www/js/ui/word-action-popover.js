import { formatReference } from '../core/canon.js';
import { claimMenu, registerMenuCloser } from './menu-coordinator.js';

const WORD_CORE_RE = /[\p{L}\p{N}\p{M}]/u;
const WORD_JOINER_RE = /[-'’‘ʼ·\u00B7]/;
const HEBREW_RE = /[\u0590-\u05FF]/;
const GREEK_RE = /[\u0370-\u03FF\u1F00-\u1FFF]/;
const RTL_SCRIPT_RE = /[\u0590-\u08FF]/;

const IGNORED_LINK_SELECTOR = [
  'a',
  'button',
  '[data-strong]',
  '[data-morph]',
  '[data-ln]',
  '[data-bdb]',
  '[data-twot]',
  '[data-gk]',
  '[data-hgk]',
  '[data-fs]',
  '[data-fl]',
  '[data-figure]',
  '[data-bref]',
  '.bref-link',
  '.v-fn-btn',
  '.v-companion-btn',
  '.v-map-pin-btn',
  '.verse-people-btn',
  '.verse-event-btn',
  '.verse-xref-btn',
  '.verse-num'
].join(', ');

let activePopoverEl = null;
let activeHighlightEl = null;
let activeCleanup = null;
let activeSeq = 0;

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function ensureWordActionStyles() {
  if (typeof document === 'undefined') return;
  if (document.getElementById('word-action-popover-stylesheet')) return;
  const link = document.createElement('link');
  link.id = 'word-action-popover-stylesheet';
  link.rel = 'stylesheet';
  link.href = 'css/word-action-popover.css';
  document.head.appendChild(link);
}

export function isWordActionPopoverOpen() {
  return Boolean(activePopoverEl);
}

export function closeWordActionPopover() {
  activeSeq++;
  if (typeof activeCleanup === 'function') {
    try {
      activeCleanup();
    } catch (err) {
      // Ignora erro na limpeza
    }
    activeCleanup = null;
  }
  if (activeHighlightEl) {
    activeHighlightEl.remove();
    activeHighlightEl = null;
  }
  if (activePopoverEl) {
    activePopoverEl.remove();
    activePopoverEl = null;
  }
}

registerMenuCloser('word-action', closeWordActionPopover, () => activePopoverEl);

/**
 * Remove sinais vocálicos/cantilação em hebraico, acentos politônicos em grego
 * ou pontos de separação silábica em transliterações (ex.: "bə·rê·šîṯ").
 */
export function stripWordDiacritics(rawWord) {
  const clean = String(rawWord || '').trim();
  if (!clean) return '';

  if (HEBREW_RE.test(clean)) {
    return clean
      .replace(/[\u0591-\u05BD\u05BF\u05C1-\u05C2\u05C4-\u05C5\u05C7]/g, '')
      .trim();
  }

  if (GREEK_RE.test(clean)) {
    return clean
      .normalize('NFD')
      .replace(/[\u0300-\u036F]/g, '')
      .normalize('NFC')
      .trim();
  }

  if (clean.includes('·') || clean.includes('\u00B7')) {
    return clean.replace(/[·\u00B7]/g, '').trim();
  }

  return clean;
}

function getCaretAtPoint(clientX, clientY) {
  if (typeof document === 'undefined') return null;

  if (typeof document.caretPositionFromPoint === 'function') {
    const pos = document.caretPositionFromPoint(clientX, clientY);
    if (pos && pos.offsetNode) {
      return { node: pos.offsetNode, offset: pos.offset };
    }
  }

  if (typeof document.caretRangeFromPoint === 'function') {
    const range = document.caretRangeFromPoint(clientX, clientY);
    if (range && range.startContainer) {
      return { node: range.startContainer, offset: range.startOffset };
    }
  }

  return null;
}

function isWordCharAt(text, idx) {
  if (idx < 0 || idx >= text.length) return false;
  const ch = text[idx];
  if (WORD_CORE_RE.test(ch)) return true;
  if (WORD_JOINER_RE.test(ch)) {
    const prevOk = idx > 0 && WORD_CORE_RE.test(text[idx - 1]);
    const nextOk = idx + 1 < text.length && WORD_CORE_RE.test(text[idx + 1]);
    return prevOk && nextOk;
  }
  return false;
}

/**
 * Extrai a palavra exata sob as coordenadas (clientX, clientY) dentro de um versículo
 * já selecionado, funcionando em qualquer idioma (Unicode) e respeitando links existentes.
 * Retorna null se o toque foi em espaço vazio, em um botão/link ou fora do texto.
 */
export function extractUnlinkedWordAtEvent(ev, verseEl) {
  if (!ev || !verseEl) return null;

  const targetEl = ev.target && ev.target.nodeType === 1
    ? ev.target
    : (ev.target && ev.target.parentElement);

  if (!targetEl || !verseEl.contains(targetEl)) return null;
  if (targetEl.closest(IGNORED_LINK_SELECTOR)) return null;

  const verseTextEl = targetEl.closest('.verse-text');
  if (!verseTextEl || !verseEl.contains(verseTextEl)) return null;

  const x = Number(ev.clientX);
  const y = Number(ev.clientY);
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;

  const caret = getCaretAtPoint(x, y);
  if (!caret || !caret.node || caret.node.nodeType !== 3) return null;

  const textNode = caret.node;
  const parentEl = textNode.parentElement;
  if (!parentEl || !verseTextEl.contains(parentEl)) return null;
  if (parentEl.closest(IGNORED_LINK_SELECTOR)) return null;

  const text = textNode.nodeValue || '';
  if (!text) return null;

  let idx = Math.max(0, Math.min(caret.offset, text.length));

  // Se o cursor caiu logo após a última letra da palavra, recua 1 posição
  if (!isWordCharAt(text, idx)) {
    if (idx > 0 && isWordCharAt(text, idx - 1)) {
      idx = idx - 1;
    } else if (idx + 1 < text.length && isWordCharAt(text, idx + 1)) {
      idx = idx + 1;
    } else {
      return null;
    }
  }

  let start = idx;
  let end = idx + 1;
  while (start > 0 && isWordCharAt(text, start - 1)) {
    start--;
  }
  while (end < text.length && isWordCharAt(text, end)) {
    end++;
  }

  const rawWord = text.slice(start, end).trim();
  if (!rawWord || !/[\p{L}]/u.test(rawWord)) {
    return null;
  }

  // Confirma se o toque ocorreu realmente sobre a palavra (evita falso positivo na margem vazia)
  const range = document.createRange();
  range.setStart(textNode, start);
  range.setEnd(textNode, end);
  const rect = range.getBoundingClientRect();

  if (!rect || (rect.width === 0 && rect.height === 0)) {
    return null;
  }

  const padX = 14;
  const padY = 12;
  if (
    x < rect.left - padX ||
    x > rect.right + padX ||
    y < rect.top - padY ||
    y > rect.bottom + padY
  ) {
    return null;
  }

  // Detecta Strong/Morfologia vizinhos quando o toque ocorreu dentro de um bloco interlinear
  let strongCode = '';
  let morphCode = '';
  const ilBlock = parentEl.closest('.il-block');
  if (ilBlock) {
    const sEl = ilBlock.querySelector('[data-strong]');
    if (sEl && sEl.dataset && sEl.dataset.strong) {
      strongCode = String(sEl.dataset.strong).trim();
    }
    const mEl = ilBlock.querySelector('[data-morph]');
    if (mEl && mEl.dataset && mEl.dataset.morph) {
      morphCode = String(mEl.dataset.morph).trim();
    }
  }

  const cleanWord = stripWordDiacritics(rawWord);

  return {
    word: rawWord,
    cleanWord,
    hasDistinctClean: Boolean(cleanWord && cleanWord !== rawWord),
    isRtl: RTL_SCRIPT_RE.test(rawWord),
    rect: {
      left: rect.left,
      right: rect.right,
      top: rect.top,
      bottom: rect.bottom,
      width: rect.width,
      height: rect.height
    },
    strongCode,
    morphCode
  };
}

export async function copyTextToClipboard(text) {
  const value = String(text || '').trim();
  if (!value) return false;

  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(value);
      return true;
    }
  } catch (err) {
    // Segue para fallback compatível com WebView Android
  }

  try {
    const ta = document.createElement('textarea');
    ta.value = value;
    ta.setAttribute('readonly', 'readonly');
    ta.style.position = 'fixed';
    ta.style.top = '-9999px';
    ta.style.left = '-9999px';
    document.body.appendChild(ta);
    ta.select();
    ta.setSelectionRange(0, value.length);
    const ok = document.execCommand('copy');
    ta.remove();
    return Boolean(ok);
  } catch (err) {
    return false;
  }
}

function positionPopover(popoverEl, anchorRect) {
  if (!popoverEl || !anchorRect) return;

  const vw = window.innerWidth || 360;
  const vh = window.innerHeight || 640;
  const margin = 10;
  const gap = 8;

  const popRect = popoverEl.getBoundingClientRect();
  const popW = popRect.width || 310;
  const popH = popRect.height || 210;

  let left = anchorRect.left + (anchorRect.width / 2) - (popW / 2);
  left = Math.max(margin, Math.min(vw - popW - margin, left));

  let top = anchorRect.bottom + gap;
  if (top + popH > vh - margin) {
    const aboveTop = anchorRect.top - popH - gap;
    if (aboveTop >= margin) {
      top = aboveTop;
    } else {
      top = Math.max(margin, vh - popH - margin);
    }
  }

  popoverEl.style.left = `${Math.round(left)}px`;
  popoverEl.style.top = `${Math.round(top)}px`;
}

/**
 * Abre o menu flutuante de ações para a palavra tocada em um versículo selecionado.
 */
export function openWordActionPopover({
  wordInfo,
  book = 0,
  chapter = 0,
  verse = 0,
  verseText = '',
  bibleLabel = '',
  onLookupDictionary = () => {},
  onSearchAllDictionaries = () => {},
  onSearchBible = () => {},
  onSearchCommentaries = () => {},
  onLookupStrong = () => {},
  onLookupMorph = () => {},
  onCopySuccess = () => {},
  resolveContextLinks = null,
  onOpenPerson = () => {},
  onOpenPlace = () => {}
} = {}) {
  ensureWordActionStyles();
  closeWordActionPopover();
  if (wordInfo && wordInfo.word) claimMenu('word-action');

  if (!wordInfo || !wordInfo.word) return;

  const seq = ++activeSeq;
  const refLabel = book > 0 && chapter > 0
    ? formatReference(book, chapter, verse > 0 ? verse : 0)
    : '';
  const searchTerm = wordInfo.word;
  const cleanTerm = wordInfo.cleanWord || wordInfo.word;
  const hasVerseText = Boolean(String(verseText || '').trim());

  // Destaque visual posicionado sobre a palavra tocada
  if (wordInfo.rect) {
    const hl = document.createElement('div');
    hl.className = 'wap-word-highlight';
    hl.style.left = `${Math.round(wordInfo.rect.left - 2)}px`;
    hl.style.top = `${Math.round(wordInfo.rect.top - 1)}px`;
    hl.style.width = `${Math.round(wordInfo.rect.width + 4)}px`;
    hl.style.height = `${Math.round(wordInfo.rect.height + 2)}px`;
    document.body.appendChild(hl);
    activeHighlightEl = hl;
  }

  const initialCtxChips = [];
  if (wordInfo.strongCode) {
    initialCtxChips.push(
      `<button type="button" class="wap-ctx-chip wap-ctx-chip--strong" data-wap-action="strong">` +
        `Strong ${escapeHtml(wordInfo.strongCode)}` +
      '</button>'
    );
  }
  if (wordInfo.morphCode) {
    initialCtxChips.push(
      `<button type="button" class="wap-ctx-chip wap-ctx-chip--strong" data-wap-action="morph">` +
        `Morf. ${escapeHtml(wordInfo.morphCode)}` +
      '</button>'
    );
  }

  const popover = document.createElement('div');
  popover.className = 'wap-popover';
  popover.setAttribute('role', 'dialog');
  popover.setAttribute('aria-label', `Ações para ${searchTerm}`);
  popover.setAttribute('data-bref-skip', '1');

  popover.innerHTML = `
    <div class="wap-head">
      <div class="wap-word-meta">
        <div class="wap-word-row">
          <span class="wap-word-title${wordInfo.isRtl ? ' is-rtl' : ''}">${escapeHtml(searchTerm)}</span>
          ${wordInfo.hasDistinctClean ? `<span class="wap-word-clean">(${escapeHtml(cleanTerm)})</span>` : ''}
        </div>
        ${refLabel ? `<span class="wap-ref-line">${escapeHtml(refLabel)}${bibleLabel ? ` • ${escapeHtml(bibleLabel)}` : ''}</span>` : ''}
      </div>
      <button type="button" class="wap-close-btn" id="wap-btn-close" aria-label="Fechar" title="Fechar">
        <svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden="true">
          <path d="M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z"/>
        </svg>
      </button>
    </div>

    <div class="wap-context-row" id="wap-context-row">${initialCtxChips.join('')}</div>

    <div class="wap-actions-grid">
      <button type="button" class="wap-action-btn wap-action-btn--primary" data-wap-action="dict">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18 2H6c-1.1 0-2 .9-2 2v16c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2V4c0-1.1-.9-2-2-2zM6 4h5v8l-2.5-1.5L6 12V4z"/></svg>
        <span>Dicionário</span>
      </button>

      <button type="button" class="wap-action-btn" data-wap-action="all-dicts">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6H2v14c0 1.1.9 2 2 2h14v-2H4V6zm16-4H8c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2V4c0-1.1-.9-2-2-2zm-1 9h-4v4h-2v-4H9V9h4V5h2v4h4v2z"/></svg>
        <span>Todos os Dics</span>
      </button>

      <button type="button" class="wap-action-btn" data-wap-action="search-bible">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15.5 14h-.79l-.28-.27A6.47 6.47 0 0 0 16 9.5 6.5 6.5 0 1 0 9.5 16c1.61 0 3.09-.59 4.23-1.57l.27.28v.79l5 4.99L20.49 19l-4.99-5zm-6 0C7.01 14 5 11.99 5 9.5S7.01 5 9.5 5 14 7.01 14 9.5 11.99 14 9.5 14z"/></svg>
        <span>Na Bíblia</span>
      </button>

      <button type="button" class="wap-action-btn" data-wap-action="search-cmt">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 2H4c-1.1 0-2 .9-2 2v18l4-4h14c1.1 0 2-.9 2-2V4c0-1.1-.9-2-2-2zm0 14H6l-2 2V4h16v12z"/></svg>
        <span>Comentários</span>
      </button>

      <button type="button" class="wap-action-btn" data-wap-action="copy-term">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M16 1H4c-1.1 0-2 .9-2 2v14h2V3h12V1zm3 4H8c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h11c1.1 0 2-.9 2-2V7c0-1.1-.9-2-2-2zm0 16H8V7h11v14z"/></svg>
        <span>Copiar termo</span>
      </button>

      ${wordInfo.hasDistinctClean ? `
        <button type="button" class="wap-action-btn" data-wap-action="copy-clean">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M16 1H4c-1.1 0-2 .9-2 2v14h2V3h12V1zm3 4H8c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h11c1.1 0 2-.9 2-2V7c0-1.1-.9-2-2-2zm0 16H8V7h11v14z"/></svg>
          <span>Copiar sem sinais</span>
        </button>
      ` : (hasVerseText ? `
        <button type="button" class="wap-action-btn" data-wap-action="copy-verse">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M19 3H5c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h14c1.1 0 2-.9 2-2V5c0-1.1-.9-2-2-2zm-5 14H7v-2h7v2zm3-4H7v-2h10v2zm0-4H7V7h10v2z"/></svg>
          <span>Copiar versículo</span>
        </button>
      ` : '')}

      ${wordInfo.hasDistinctClean && hasVerseText ? `
        <button type="button" class="wap-action-btn wap-action-btn--wide" data-wap-action="copy-verse">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M19 3H5c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h14c1.1 0 2-.9 2-2V5c0-1.1-.9-2-2-2zm-5 14H7v-2h7v2zm3-4H7v-2h10v2zm0-4H7V7h10v2z"/></svg>
          <span>Copiar versículo (${escapeHtml(refLabel)})</span>
        </button>
      ` : ''}
    </div>
  `;

  document.body.appendChild(popover);
  activePopoverEl = popover;
  positionPopover(popover, wordInfo.rect);

  let resolvedPerson = null;
  let resolvedPlace = null;

  const onOutsidePointerDown = (ev) => {
    if (activePopoverEl && activePopoverEl.contains(ev.target)) return;
    closeWordActionPopover();
  };

  const onKeyDown = (ev) => {
    if (ev.key === 'Escape') {
      closeWordActionPopover();
    }
  };

  const scrollBox = document.getElementById('reader-scroll');
  const onReaderScroll = () => {
    closeWordActionPopover();
  };

  const onResize = () => {
    closeWordActionPopover();
  };

  // Adia o registro de clique externo para o próximo frame para não fechar no próprio clique de abertura
  const rafId = window.requestAnimationFrame(() => {
    if (seq !== activeSeq) return;
    document.addEventListener('pointerdown', onOutsidePointerDown, true);
  });

  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('resize', onResize);
  if (scrollBox) {
    scrollBox.addEventListener('scroll', onReaderScroll, { passive: true });
  }

  activeCleanup = () => {
    window.cancelAnimationFrame(rafId);
    document.removeEventListener('pointerdown', onOutsidePointerDown, true);
    window.removeEventListener('keydown', onKeyDown);
    window.removeEventListener('resize', onResize);
    if (scrollBox) {
      scrollBox.removeEventListener('scroll', onReaderScroll);
    }
  };

  popover.querySelector('#wap-btn-close')?.addEventListener('click', () => {
    closeWordActionPopover();
  });

  popover.addEventListener('click', async (ev) => {
    const btn = ev.target.closest('[data-wap-action]');
    if (!btn) return;
    const action = btn.getAttribute('data-wap-action');

    if (action === 'dict') {
      closeWordActionPopover();
      onLookupDictionary(searchTerm, {
        cleanTerm: wordInfo.hasDistinctClean ? cleanTerm : '',
        originVerse: verse
      });
      return;
    }

    if (action === 'all-dicts') {
      closeWordActionPopover();
      onSearchAllDictionaries(wordInfo.hasDistinctClean ? cleanTerm : searchTerm);
      return;
    }

    if (action === 'search-bible') {
      closeWordActionPopover();
      onSearchBible(wordInfo.hasDistinctClean ? cleanTerm : searchTerm);
      return;
    }

    if (action === 'search-cmt') {
      closeWordActionPopover();
      onSearchCommentaries(wordInfo.hasDistinctClean ? cleanTerm : searchTerm);
      return;
    }

    if (action === 'strong' && wordInfo.strongCode) {
      closeWordActionPopover();
      onLookupStrong(wordInfo.strongCode);
      return;
    }

    if (action === 'morph' && wordInfo.morphCode) {
      closeWordActionPopover();
      onLookupMorph(wordInfo.morphCode);
      return;
    }

    if (action === 'person' && resolvedPerson) {
      closeWordActionPopover();
      onOpenPerson(resolvedPerson);
      return;
    }

    if (action === 'place' && resolvedPlace) {
      closeWordActionPopover();
      onOpenPlace(resolvedPlace);
      return;
    }

    if (action === 'copy-term') {
      const ok = await copyTextToClipboard(searchTerm);
      closeWordActionPopover();
      if (ok) onCopySuccess(`Termo copiado: ${searchTerm}`);
      return;
    }

    if (action === 'copy-clean') {
      const ok = await copyTextToClipboard(cleanTerm);
      closeWordActionPopover();
      if (ok) onCopySuccess(`Termo copiado: ${cleanTerm}`);
      return;
    }

    if (action === 'copy-verse' && hasVerseText) {
      const formatted = refLabel
        ? `${refLabel} — ${String(verseText).trim()}`
        : String(verseText).trim();
      const ok = await copyTextToClipboard(formatted);
      closeWordActionPopover();
      if (ok) onCopySuccess(`Versículo copiado (${refLabel || 'texto'})`);
    }
  });

  // Atalhos contextuais assíncronos (Genealogia e Mapa), sem atrasar a abertura do menu
  if (typeof resolveContextLinks === 'function') {
    Promise.resolve(resolveContextLinks(wordInfo))
      .then((ctx) => {
        if (seq !== activeSeq || activePopoverEl !== popover || !ctx) return;
        const ctxRow = popover.querySelector('#wap-context-row');
        if (!ctxRow) return;

        let changed = false;
        if (ctx.person && ctx.person.id > 0) {
          resolvedPerson = ctx.person;
          const pBtn = document.createElement('button');
          pBtn.type = 'button';
          pBtn.className = 'wap-ctx-chip wap-ctx-chip--person';
          pBtn.setAttribute('data-wap-action', 'person');
          pBtn.textContent = `Pessoa: ${ctx.person.name}`;
          ctxRow.appendChild(pBtn);
          changed = true;
        }
        if (ctx.place && ctx.place.name) {
          resolvedPlace = ctx.place;
          const lBtn = document.createElement('button');
          lBtn.type = 'button';
          lBtn.className = 'wap-ctx-chip wap-ctx-chip--place';
          lBtn.setAttribute('data-wap-action', 'place');
          lBtn.textContent = `Mapa: ${ctx.place.name}`;
          ctxRow.appendChild(lBtn);
          changed = true;
        }

        if (changed) {
          positionPopover(popover, wordInfo.rect);
        }
      })
      .catch(() => {});
  }
}

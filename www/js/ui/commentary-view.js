import { store } from '../core/store.js';
import { getBookName, formatReference } from '../core/canon.js';
import { parseBibleReference } from '../core/bible-refs.js';
import { appLogger } from '../core/logger.js';
import { myswordCommentaryAdapter } from '../formats/mysword-commentary.js';
import { resolveDictionaryImageUrl } from '../formats/media-cache.js';
import { ensureCompanionStyles } from '../formats/companion-dicts.js';
import { getCatenaPage, getCatenaAuthors, getCatenaManifesto, translateCatenaCitation, getCachedCatenaTranslation } from '../formats/catena-service.js';
import { ebappMissingMessage } from '../formats/ebapp.js';
import { buildAutoLoadSentinelHtml, bindAutoLoadSentinel } from '../core/auto-load-more.js';
import { mountUnfoldingWordSection } from './unfoldingword-section.js';
import { applyMarkupRoots } from './markup-areas.js';

const SHORT_BOOK_ABBR = [
  '',
  'Gn', 'Êx', 'Lv', 'Nm', 'Dt', 'Js', 'Jz', 'Rt', '1Sm', '2Sm',
  '1Rs', '2Rs', '1Cr', '2Cr', 'Ed', 'Ne', 'Et', 'Jó', 'Sl', 'Pv',
  'Ec', 'Ct', 'Is', 'Jr', 'Lm', 'Ez', 'Dn', 'Os', 'Jl', 'Am',
  'Ob', 'Jn', 'Mq', 'Na', 'Hc', 'Sf', 'Ag', 'Zc', 'Ml',
  'Mt', 'Mc', 'Lc', 'Jo', 'At', 'Rm', '1Co', '2Co', 'Gl', 'Ef',
  'Fp', 'Cl', '1Ts', '2Ts', '1Tm', '2Tm', 'Tt', 'Fm', 'Hb', 'Tg',
  '1Pe', '2Pe', '1Jo', '2Jo', '3Jo', 'Jd', 'Ap'
];

const LOADING_DEBOUNCE_MS = 160;

const cmtState = {
  entries: [],
  chapterSections: [],
  hasIntro: false,
  showingIntro: false,
  explicitSection: null, // { book, chapter, fromVerse, toVerse } | null
  currentCursor: null,   // { book, chapter, fromVerse }
  renderedKey: ''
};

let renderSeq = 0;
let imageRenderSeq = 0;
let loadingTimer = null;
let inFlightKey = '';

let callbacks = {
  onOpenSources: () => {},
  onOpenLogs: () => {},
  onOpenFootnote: () => {},
  onNavigateBible: () => {},
  onLookupDictionary: () => {},
  onOpenCommentaryPicker: () => {},
  onStateMetaChange: () => {},
  onToast: () => {}
};

function clearPendingLoadingTimer() {
  if (loadingTimer !== null) {
    window.clearTimeout(loadingTimer);
    loadingTimer = null;
  }
}

function buildRenderKey(modulePath, book, chapter, verse, showIntro, explicitSection) {
  const expPart = explicitSection
    ? `${explicitSection.book || 0}:${explicitSection.chapter || 0}:${explicitSection.fromVerse || 0}-${explicitSection.toVerse || 0}`
    : '';
  return `${modulePath || ''}|${book || 0}|${chapter || 0}|${verse || 0}|${showIntro ? '1' : '0'}|${expPart}`;
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatCompactRef(bookId, chapter, verse = 1) {
  const b = Number(bookId) || 1;
  const abbr = SHORT_BOOK_ABBR[b] || getBookName(b).slice(0, 4);
  const c = Number(chapter) || 1;
  const v = Number(verse) || 1;
  return `${abbr} ${c}:${v}`;
}

function getPreferredLabel(mod, fallback = 'Comentário') {
  if (!mod) return fallback;
  const sortBy = store.getAreaModuleDisplay('commentary');
  return sortBy === 'title'
    ? (mod.title || mod.abbr || mod.fileName || fallback)
    : (mod.abbr || mod.title || mod.fileName || fallback);
}

function centerActiveChipHorizontally(rootEl) {
  const stripEl = rootEl ? rootEl.querySelector('#cmt-sections-strip') : null;
  const activeChip = stripEl ? stripEl.querySelector('.cmt-section-chip.is-active') : null;
  if (!stripEl || !activeChip) return;
  const targetLeft = activeChip.offsetLeft - (stripEl.clientWidth / 2) + (activeChip.offsetWidth / 2);
  stripEl.scrollLeft = Math.max(0, Math.round(targetLeft));
}

function openImageLightbox(src, altText) {
  if (typeof document === 'undefined' || !src) return;

  const existing = document.getElementById('dct-lightbox');
  if (existing) {
    // Fecha pelo caminho que remove o listener de teclado do
    // lightbox anterior (antes ele vazava a cada troca de imagem).
    if (typeof existing.__closeLightbox === 'function') existing.__closeLightbox();
    else existing.remove();
  }

  const overlay = document.createElement('div');
  overlay.id = 'dct-lightbox';
  overlay.className = 'dct-lightbox';
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');
  overlay.setAttribute('aria-label', altText || 'Imagem ampliada');

  const img = document.createElement('img');
  img.src = src;
  img.alt = altText || '';
  overlay.appendChild(img);

  const close = () => {
    overlay.remove();
    window.removeEventListener('keydown', onKey);
  };

  const onKey = (ev) => {
    if (ev.key === 'Escape') close();
  };

  overlay.__closeLightbox = close;
  overlay.addEventListener('click', close);
  window.addEventListener('keydown', onKey);
  document.body.appendChild(overlay);
}

function showImageErrorHint(picEl, rawSrc, reason) {
  if (!picEl) return;
  picEl.innerHTML =
    '<figcaption class="dct-info" style="margin:4px 6px;text-align:left;">' +
      `Imagem não carregada (${escapeHtml(rawSrc)}): ${escapeHtml(reason || 'erro desconhecido')}` +
    '</figcaption>';
}

async function hydrateCommentaryImages(rootEl, modulePath, entries, seq) {
  if (!rootEl || !modulePath) return;
  const cards = Array.from(rootEl.querySelectorAll('.cmt-entry-card[data-cmt-entry-idx]'));
  if (!cards.length) return;

  const modName = modulePath.split(/[\\/]/).pop() || modulePath;

  for (const card of cards) {
    const entryIdx = Number(card.getAttribute('data-cmt-entry-idx'));
    const entry = entries[entryIdx];
    if (!entry || !entry.hasImages) continue;

    const imgs = Array.from(card.querySelectorAll('img[data-dct-img-src]'));
    for (const img of imgs) {
      if (seq !== imageRenderSeq) return;
      const rawSrc = img.getAttribute('data-dct-img-src') || '';
      const fallbackUrl = img.getAttribute('data-dct-img-fallback') || '';
      const picEl = img.closest('.dct-pic');

      try {
        const res = await resolveDictionaryImageUrl(modulePath, rawSrc, {
          contextRaw: entry.raw || '',
          fallbackUrl
        });
        if (seq !== imageRenderSeq) return;

        const resolvedUrl = typeof res === 'string'
          ? res
          : (res && res.url ? res.url : '');
        const errReason = res && typeof res === 'object' && res.error
          ? res.error
          : 'não encontrada';

        if (!resolvedUrl) {
          img.classList.remove('is-loading');
          appLogger.warn('CMT_IMG', `Imagem não carregada (${rawSrc}) em ${modName}: ${errReason}`, {
            module: modName,
            src: rawSrc,
            fallbackUrl
          });
          showImageErrorHint(picEl, rawSrc, errReason);
          continue;
        }

        img.onload = () => img.classList.remove('is-loading');
        img.onerror = () => {
          img.classList.remove('is-loading');
          showImageErrorHint(picEl, rawSrc, 'falha ao decodificar no WebView');
        };
        img.src = resolvedUrl;
        if (img.complete && img.naturalWidth > 0) {
          img.classList.remove('is-loading');
        }
      } catch (err) {
        if (seq !== imageRenderSeq) return;
        const reason = err && err.message ? err.message : 'erro inesperado';
        img.classList.remove('is-loading');
        appLogger.error('CMT_IMG', `Exceção ao carregar imagem (${rawSrc}) em ${modName}: ${reason}`, err);
        showImageErrorHint(picEl, rawSrc, reason);
      }
    }
  }
}

function sectionMatchesVerse(sec, chapter, verse) {
  if (!sec) return false;
  if (sec.chapterEnd > sec.chapter) {
    if (chapter < sec.chapter || chapter > sec.chapterEnd) return false;
    if (chapter > sec.chapter && chapter < sec.chapterEnd) return true;
    if (chapter === sec.chapter) return sec.fromVerse <= 0 || verse >= sec.fromVerse;
    if (chapter === sec.chapterEnd) return sec.toVerse <= 0 || verse <= sec.toVerse;
    return false;
  }
  if (sec.chapter !== chapter) return false;
  if (sec.fromVerse <= 0) return true;
  return sec.fromVerse <= verse && sec.toVerse >= verse;
}

function notifyMeta(mod, book, chapter, verse) {
  const refShort = formatCompactRef(book, chapter, verse);
  callbacks.onStateMetaChange({
    activeModule: mod,
    book,
    chapter,
    verse,
    refShort,
    entryCount: cmtState.entries.length,
    showingIntro: cmtState.showingIntro
  });
}

/**
 * Faixa única de versículos e porções comentadas no capítulo.
 * Quando o livro possui introdução neste módulo, ela aparece logo no começo desta faixa.
 */
function buildSectionsStripHtml(book, chapter, verse) {
  const sections = cmtState.chapterSections;
  if (!cmtState.hasIntro && !sections.length) return '';

  const chips = [];

  if (cmtState.hasIntro) {
    chips.push(
      `<button type="button" class="cmt-section-chip${cmtState.showingIntro ? ' is-active' : ''}" data-cmt-intro="1" title="Introdução — ${escapeHtml(getBookName(book))}">` +
        'Introdução' +
      '</button>'
    );
  }

  sections.forEach((sec, idx) => {
    let isActive = false;
    if (!cmtState.showingIntro) {
      if (cmtState.explicitSection) {
        isActive =
          cmtState.explicitSection.chapter === sec.chapter &&
          cmtState.explicitSection.fromVerse === sec.fromVerse &&
          cmtState.explicitSection.toVerse === sec.toVerse;
      } else {
        isActive = sectionMatchesVerse(sec, chapter, verse);
      }
    }
    chips.push(
      `<button type="button" class="cmt-section-chip${isActive ? ' is-active' : ''}" data-cmt-sec-idx="${idx}" title="${escapeHtml(sec.label)}">` +
        escapeHtml(sec.shortLabel) +
      '</button>'
    );
  });

  return `<div class="cmt-sections-strip" id="cmt-sections-strip">${chips.join('')}</div>`;
}

function buildEntriesCardsHtml(entries, modulePath = '') {
  return entries.map((entry, idx) => {
    const dirAttr = entry.isRtl ? ' dir="rtl"' : '';
    const badgeCls = `cmt-scope-badge cmt-scope-badge--${entry.scopeKind || 'verse'}`;
    return (
      `<section class="cmt-entry-card" data-cmt-entry-idx="${idx}">` +
        '<div class="cmt-entry-head">' +
          `<h2 class="cmt-entry-ref">${escapeHtml(entry.label)}</h2>` +
          `<span class="${badgeCls}">${escapeHtml(entry.badge)}</span>` +
        '</div>' +
        `<div class="cmt-entry-body exg-markup-root"${dirAttr} data-exg-target-key="commentary:${escapeHtml(modulePath)}:${escapeHtml(entry.label || idx)}">${entry.html}</div>` +
      '</section>'
    );
  }).join('');
}

function buildEmptyPassageMessageHtml(book, chapter, verse) {
  const refLabel = formatReference(book, chapter, verse);
  return (
    '<div class="cmt-fallback-box">' +
      `<p style="margin:0;text-align:center;color:var(--text-muted);">Este módulo não possui comentário para ${escapeHtml(refLabel)}.</p>` +
    '</div>'
  );
}

function bindCommentaryEvents(rootEl, mod, book, chapter, verse) {
  rootEl.querySelector('#cmt-btn-open-sources')?.addEventListener('click', () => {
    callbacks.onOpenSources();
  });

  rootEl.querySelector('#cmt-btn-open-logs')?.addEventListener('click', () => {
    callbacks.onOpenLogs();
  });

  rootEl.addEventListener('click', (ev) => {
    const introBtn = ev.target.closest('[data-cmt-intro]');
    if (introBtn) {
      renderCommentaryView({
        resetScroll: true,
        showIntro: true,
        explicitSection: null
      });
      return;
    }

    const secBtn = ev.target.closest('[data-cmt-sec-idx]');
    if (secBtn) {
      const idx = Number(secBtn.getAttribute('data-cmt-sec-idx'));
      const sec = cmtState.chapterSections[idx];
      if (sec) {
        const nextVerse = sec.fromVerse > 0 ? sec.fromVerse : 1;
        store.setActiveVerse(nextVerse, { silent: true });
        renderCommentaryView({
          resetScroll: true,
          showIntro: false,
          explicitSection: {
            book: sec.book,
            chapter: sec.chapter,
            fromVerse: sec.fromVerse,
            toVerse: sec.toVerse
          }
        });
      }
      return;
    }

    const imgEl = ev.target.closest('img.dct-img');
    if (imgEl && !imgEl.classList.contains('is-loading') && (imgEl.currentSrc || imgEl.src)) {
      ev.stopPropagation();
      openImageLightbox(imgEl.currentSrc || imgEl.src, imgEl.alt || formatReference(book, chapter, verse));
      return;
    }

    const fnBtn = ev.target.closest('.v-fn-btn');
    if (fnBtn) {
      const card = fnBtn.closest('.cmt-entry-card[data-cmt-entry-idx]');
      const entryIdx = card ? Number(card.getAttribute('data-cmt-entry-idx')) : 0;
      const fnIdx = Number(fnBtn.getAttribute('data-fn-idx'));
      const entry = cmtState.entries[entryIdx];
      const noteText = entry && Array.isArray(entry.footnotes) ? entry.footnotes[fnIdx] : '';
      if (noteText) {
        callbacks.onOpenFootnote(entry.label || formatReference(book, chapter, verse), noteText);
      }
      return;
    }

    const bibleLink = ev.target.closest('[data-bible-ref]');
    if (bibleLink) {
      const attrRaw = bibleLink.getAttribute('data-bible-ref') || '';
      const textRaw = (bibleLink.textContent || '').trim();
      const parsed =
        parseBibleReference(attrRaw, { allowChapterOnly: true }) ||
        parseBibleReference(textRaw, { allowChapterOnly: false, allowNumeric: false });
      if (parsed) {
        callbacks.onNavigateBible(parsed);
      } else {
        callbacks.onToast(`Referência não reconhecida: ${attrRaw || textRaw}`);
      }
      return;
    }

    const dctLink = ev.target.closest('[data-dct-lookup]');
    if (dctLink) {
      const term = (dctLink.getAttribute('data-dct-lookup') || '').trim();
      const modHint = (dctLink.getAttribute('data-dct-module') || '').trim();
      const labelTxt = (dctLink.textContent || '').trim();

      const isExplicitBible = /^#?(?:rx|b|v)[\s.:_-]*(?:\d|[A-Za-zÀ-ÿ])|^tw:\/\/bible|^bible:/i.test(term);
      const bibleTarget = isExplicitBible
        ? parseBibleReference(term, { allowChapterOnly: true })
        : (!modHint
          ? (parseBibleReference(term, { allowChapterOnly: false, allowNumeric: false })
            || parseBibleReference(labelTxt, { allowChapterOnly: false, allowNumeric: false }))
          : null);

      if (bibleTarget) {
        ev.preventDefault();
        ev.stopPropagation();
        callbacks.onNavigateBible(bibleTarget);
        return;
      }

      if (term) {
        callbacks.onLookupDictionary(term, {
          moduleHint: modHint,
          sourceModulePath: mod && mod.path ? mod.path : ''
        });
      }
    }
  });
}

export function initCommentaryView(userCallbacks = {}) {
  callbacks = { ...callbacks, ...userCallbacks };
  ensureCompanionStyles();
}


/**
 * Catena Patrística: fonte especial de Comentários, paginada.
 * Só monta quando é o comentário selecionado no seletor — nunca
 * anexada abaixo de outro comentário (Fabio, 20/12/2026 22:17).
 */
let catenaMountSeq = 0;
async function mountCatenaSection(rootEl, book, chapter, verse) {
  if (!rootEl) return;
  // Só a montagem mais nova pinta: versículo lento anterior não
  // sobrescreve a Catena do versículo atual (lote A17b).
  const mySeq = ++catenaMountSeq;
  const host = document.createElement('section');
  host.className = 'cmt-entry-card catena-section';
  host.innerHTML = '<div class="cmt-entry-head"><h2 class="cmt-entry-ref">Catena Patrística</h2></div>'
    + '<div class="cmt-entry-body"><p style="color:var(--text-muted);">Carregando citações históricas deste versículo…</p></div>';
  rootEl.appendChild(host);
  const refPt = formatReference(book, chapter, verse);
  let offset = 0; let total = 0; const shown = [];
  // Fabio, 19/12/2026: "+ N autores" expande a lista completa ali mesmo,
  // sem rolar a página; o estado sobrevive às páginas seguintes da catena.
  let autoresExpandidos = false;
  let paginaEmAndamento = null;
  function renderPage() {
    if (paginaEmAndamento) return paginaEmAndamento;
    paginaEmAndamento = renderPageInner().finally(() => { paginaEmAndamento = null; });
    return paginaEmAndamento;
  }
  async function renderPageInner() {
    try {
      const page = await getCatenaPage(book, chapter, verse, offset);
      if (mySeq !== catenaMountSeq || !host.isConnected) return;
      total = page.total; shown.push(...page.items); offset += page.items.length;
      const manifesto = await getCatenaManifesto().catch(() => null);
      const cards = [];
      for (const c of shown) {
        const cached = await getCachedCatenaTranslation(c).catch(() => '');
        cards.push(
           '<article class="catena-card" data-catena-id="' + escapeHtml(c.id) + '" data-catena-author="' + escapeHtml(c.autor) + '" style="border-top:1px solid var(--border);padding:10px 0;">'
          + '<div style="font-weight:700;">' + escapeHtml(c.autor)
          + (c.ano ? ' <span style="color:var(--text-muted);font-weight:400;">(' + c.ano + ')</span>' : ' <span style="color:var(--text-muted);font-weight:400;">(ano não informado na fonte)</span>')
          + '</div>'
          // Rodada 4: procedência curta por citação; a completa fica
          // em "Procedência" no topo da seção, sem repetir em cada uma.
          + '<div style="color:var(--text-muted);font-size:0.92em;">' + escapeHtml(c.obra || 'Obra não informada na fonte')
          + ' · ' + escapeHtml(refPt) + ' · fonte em inglês · domínio público</div>'
          + '<p class="catena-text" style="white-space:pre-wrap;">' + escapeHtml(cached || c.textoEn) + '</p>'
          + '<button type="button" class="secondary-btn" data-catena-translate="' + escapeHtml(c.id) + '"'
          + (cached ? ' data-showing-pt="1"' : '') + '>'
          + (cached ? 'Ver original (inglês)' : 'Traduzir para português') + '</button>'
          + '</article>');
      }
      // Rodada 3, proposta 2: comentário primeiro; catena resumida com
      // autores tocáveis e procedência atrás de toque, plural certo.
      const autores = total ? await getCatenaAuthors(book, chapter, verse).catch(() => []) : [];
      if (mySeq !== catenaMountSeq || !host.isConnected) return;
      const chipAutor = (a) =>
        '<button type="button" class="catena-author-chip" data-catena-author-jump="' + escapeHtml(a.autor) + '">' + escapeHtml(a.autor) + '</button>';
      const chipsHtml = () => {
        if (!autores.length) return '';
        if (autores.length <= 3) return autores.map(chipAutor).join('');
        if (!autoresExpandidos) {
          return autores.slice(0, 3).map(chipAutor).join('')
            + '<button type="button" class="catena-author-chip" data-catena-more-authors="1" aria-expanded="false">+ ' + (autores.length - 3) + ' autores</button>';
        }
        return autores.map(chipAutor).join('')
          + '<button type="button" class="catena-author-chip" data-catena-more-authors="1" aria-expanded="true">Mostrar menos</button>';
      };
      const chips = chipsHtml();
      const fmtNum = (n) => Number(n || 0).toLocaleString('pt-BR');
      host.innerHTML = '<div class="cmt-entry-head"><h2 class="cmt-entry-ref">Catena Patrística</h2>'
        + '<span class="cmt-scope-badge cmt-scope-badge--verse">' + fmtNum(total) + (total === 1 ? ' citação' : ' citações') + '</span></div>'
        + '<div class="cmt-entry-body">'
        + '<p class="catena-short-note">Texto-fonte em inglês; tradução sob demanda, citação a citação.</p>'
        + (chips ? '<div class="catena-author-chips">' + chips + '</div>' : '')
        + '<details class="catena-provenance"><summary>Procedência ▾</summary>'
        + '<p>Citações históricas ligadas a ' + escapeHtml(refPt) + ', texto-fonte em inglês (traduções em domínio público; não é o original grego/latim). Tradução para português sob demanda, citação a citação, com a citação bíblica pelo texto exato da ARC.'
        + (manifesto ? ' Módulo com ' + fmtNum(manifesto.citacoes_no_modulo) + ' citações; ' + fmtNum(manifesto.citacoes_fora) + ' ficaram fora por licença/procedência e estão listadas no manifesto do módulo.' : '')
        + '</p></details>'
        + (total ? cards.join('') : '<p>Sem citações da catena para este versículo.</p>')
        + (offset < total ? buildAutoLoadSentinelHtml({ attrs: 'data-catena-more="1"', text: 'Carregando mais citações (' + offset + ' de ' + total + ')…' }) : '')
        + '</div>';
      // "+ N autores" expande/recolhe no lugar, sem rolar; tocar num autor
      // leva até a citação dele, carregando as páginas que faltarem.
      const chipsBox = host.querySelector('.catena-author-chips');
      chipsBox?.addEventListener('click', async (ev) => {
        if (ev.target.closest('[data-catena-more-authors]')) {
          autoresExpandidos = !autoresExpandidos;
          chipsBox.innerHTML = chipsHtml();
          return;
        }
        const btn = ev.target.closest('[data-catena-author-jump]');
        if (!btn) return;
        const nome = btn.getAttribute('data-catena-author-jump');
        const buscar = () => host.querySelector('[data-catena-author="' + CSS.escape(nome) + '"]');
        let alvo = buscar();
        while (!alvo && offset < total) {
          const antes = offset;
          await renderPage();
          if (offset === antes) break;
          alvo = buscar();
        }
        if (alvo) alvo.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
      // Rolagem infinita (Fabio, 18/12/2026): sem botão; o sentinela
      // carrega a próxima página ao rolar até perto do fim da lista.
      bindAutoLoadSentinel(host, '[data-catena-more]', renderPage);
      host.querySelectorAll('[data-catena-translate]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const c = shown.find((x) => x.id === btn.getAttribute('data-catena-translate'));
          const textEl = btn.closest('.catena-card')?.querySelector('.catena-text');
          if (!c || !textEl) return;
          if (btn.dataset.showingPt === '1') {
            textEl.textContent = c.textoEn; btn.dataset.showingPt = ''; btn.textContent = 'Ver tradução salva'; return;
          }
          btn.disabled = true; btn.textContent = 'Traduzindo…';
          try {
            const res = await translateCatenaCitation(c, refPt);
            textEl.textContent = res.textPt; btn.dataset.showingPt = '1'; btn.textContent = 'Ver original (inglês)';
          } catch (err) {
            callbacks.onToast(err && err.message ? err.message : 'Não foi possível traduzir esta citação.');
            btn.textContent = 'Traduzir para português';
          } finally { btn.disabled = false; }
        });
      });
    } catch (err) {
      if (mySeq !== catenaMountSeq || !host.isConnected) return;
      host.innerHTML = '<div class="cmt-entry-head"><h2 class="cmt-entry-ref">Catena Patrística</h2></div>'
        + '<div class="cmt-entry-body"><p>' + escapeHtml(ebappMissingMessage('catena-patristica')) + '</p></div>';
    }
  }
  renderPage();
}

export function getCommentaryViewState() {
  const st = store.getState();
  return {
    activeModule: store.getActiveCommentary(),
    book: st.book,
    chapter: st.chapter,
    verse: st.verse || 1,
    entries: cmtState.entries,
    showingIntro: cmtState.showingIntro
  };
}

export async function renderCommentaryView({
  resetScroll = true,
  explicitSection = null,
  showIntro = false,
  force = false
} = {}) {
  if (store.getActiveMode() !== 'commentary') {
    clearPendingLoadingTimer();
    inFlightKey = '';
    return;
  }

  const container = document.getElementById('reader-content');
  const scrollBox = document.getElementById('reader-scroll');
  if (!container) return;

  const st = store.getState();
  const book = st.book || 1;
  const chapter = st.chapter || 1;
  const verse = st.verse || 1;
  const mod = store.getActiveCommentary();
  const existingRoot = container.querySelector('.cmt-reader');
  const hasExistingDom = Boolean(existingRoot);

  if (!mod) {
    clearPendingLoadingTimer();
    inFlightKey = '';
    cmtState.entries = [];
    cmtState.chapterSections = [];
    cmtState.hasIntro = false;
    cmtState.showingIntro = false;
    cmtState.explicitSection = null;
    cmtState.currentCursor = null;
    cmtState.renderedKey = '';

    container.classList.remove('has-interlinear');
    container.innerHTML =
      '<div class="empty-state">' +
        '<h2>Nenhum comentário carregado</h2>' +
        '<p>Adicione um arquivo ou pasta de comentários MySword (.cmt.mybible) em Configurações → Fontes para ler os comentários sincronizados com a passagem bíblica ativa.</p>' +
        '<div class="empty-state-actions">' +
          '<button type="button" class="primary-btn" id="cmt-btn-open-sources">Adicionar Comentários (.cmt)</button>' +
        '</div>' +
      '</div>';
    container.querySelector('#cmt-btn-open-sources')?.addEventListener('click', () => {
      callbacks.onOpenSources();
    });
    // Sem comentário MySword, nada de cartão anexado: Catena e
    // unfoldingWord se escolhem no seletor de comentários.
    notifyMeta(null, book, chapter, verse);
    return;
  }

  // Fonte especial selecionada (Catena Patrística ou
  // unfoldingWord): a tela é só dela, seguindo o versículo.
  // Comentário comum nunca recebe esses cartões anexados.
  if (mod.isSpecialCommentary) {
    const specialKey = buildRenderKey(mod.path, book, chapter, verse, false, null);
    if (!force && hasExistingDom && cmtState.renderedKey === specialKey) {
      notifyMeta(mod, book, chapter, verse);
      return;
    }
    renderSeq += 1;
    imageRenderSeq += 1;
    clearPendingLoadingTimer();
    inFlightKey = '';
    cmtState.entries = [];
    cmtState.chapterSections = [];
    cmtState.hasIntro = false;
    cmtState.showingIntro = false;
    cmtState.explicitSection = null;
    cmtState.currentCursor = { book, chapter, fromVerse: verse };
    cmtState.renderedKey = specialKey;
    container.classList.remove('has-interlinear');
    container.innerHTML = '<div class="cmt-reader"></div>';
    const specialRoot = container.querySelector('.cmt-reader');
    if (specialRoot) {
      bindCommentaryEvents(specialRoot, mod, book, chapter, verse);
      if (mod.specialKind === 'catena') {
        mountCatenaSection(specialRoot, book, chapter, verse);
      } else {
        mountUnfoldingWordSection(specialRoot, book, chapter, verse);
      }
    }
    notifyMeta(mod, book, chapter, verse);
    if (scrollBox) {
      scrollBox.scrollTop = resetScroll ? 0 : scrollBox.scrollTop;
    }
    return;
  }

  const effectiveShowIntro = Boolean(showIntro);
  const effectiveExplicit = explicitSection ? { ...explicitSection } : null;
  const targetKey = buildRenderKey(mod.path, book, chapter, verse, effectiveShowIntro, effectiveExplicit);

  if (!force && hasExistingDom && cmtState.renderedKey === targetKey) {
    notifyMeta(mod, book, chapter, verse);
    return;
  }

  if (!force && inFlightKey === targetKey) {
    return;
  }

  const seq = ++renderSeq;
  const imgSeq = ++imageRenderSeq;
  const preservedScrollTop = !resetScroll && scrollBox ? scrollBox.scrollTop : 0;
  inFlightKey = targetKey;

  clearPendingLoadingTimer();
  ensureCompanionStyles();
  container.classList.remove('has-interlinear');

  cmtState.showingIntro = effectiveShowIntro;
  cmtState.explicitSection = effectiveExplicit;

  const hasCachedEntries = !effectiveShowIntro && !effectiveExplicit &&
    Boolean(myswordCommentaryAdapter.peekCachedEntriesForPassage?.(mod.path, book, chapter, verse));

  if ((resetScroll || !hasExistingDom) && !hasCachedEntries) {
    loadingTimer = window.setTimeout(() => {
      loadingTimer = null;
      if (seq !== renderSeq || store.getActiveMode() !== 'commentary') return;
      container.innerHTML =
        '<div class="empty-state">' +
          `<p>Carregando comentário de ${escapeHtml(formatReference(book, chapter, verse))}...</p>` +
        '</div>';
    }, LOADING_DEBOUNCE_MS);
  }

  try {
    const entriesPromise = effectiveShowIntro
      ? myswordCommentaryAdapter.getBookIntro(mod.path, book).then((r) => (r ? [r] : []))
      : effectiveExplicit
        ? myswordCommentaryAdapter.getSectionByRange(
            mod.path,
            effectiveExplicit.book,
            effectiveExplicit.chapter,
            effectiveExplicit.fromVerse,
            effectiveExplicit.toVerse
          )
        : myswordCommentaryAdapter.getEntriesForPassage(mod.path, book, chapter, verse);

    const metaPromise = Promise.all([
      myswordCommentaryAdapter.getChapterSections(mod.path, book, chapter).catch(() => []),
      myswordCommentaryAdapter.hasBookIntro(mod.path, book).catch(() => false)
    ]);

    const entriesRaw = await entriesPromise;
    if (seq !== renderSeq || store.getActiveMode() !== 'commentary') return;

    // Aguarda uma janela mínima (35ms) para renderizar junto com os chips sem pulo visual;
    // se os metadados ainda estiverem pendentes, exibe o comentário imediatamente e insere os chips depois.
    let metaReady = null;
    const quickMeta = await Promise.race([
      metaPromise.then((res) => {
        metaReady = res;
        return res;
      }),
      new Promise((resolve) => window.setTimeout(() => resolve(null), 35))
    ]);
    if (seq !== renderSeq || store.getActiveMode() !== 'commentary') return;

    clearPendingLoadingTimer();
    inFlightKey = '';

    const entries = Array.isArray(entriesRaw) ? entriesRaw : [];
    const sections = quickMeta && Array.isArray(quickMeta[0]) ? quickMeta[0] : [];
    const hasIntro = quickMeta ? Boolean(quickMeta[1]) : false;

    cmtState.entries = entries;
    cmtState.chapterSections = sections;
    cmtState.hasIntro = hasIntro;
    cmtState.renderedKey = targetKey;

    if (entries.length) {
      const last = entries[entries.length - 1];
      cmtState.currentCursor = {
        book: last.book || book,
        chapter: last.chapter || chapter,
        fromVerse: last.fromVerse || 0
      };
    } else {
      cmtState.currentCursor = { book, chapter, fromVerse: verse };
    }

    const bodyHtml = entries.length
      ? buildEntriesCardsHtml(entries, mod.path)
      : buildEmptyPassageMessageHtml(book, chapter, verse);

    container.innerHTML =
      '<div class="cmt-reader">' +
        buildSectionsStripHtml(book, chapter, verse) +
        bodyHtml +
      '</div>';

    applyMarkupRoots(container);
    const rootEl = container.querySelector('.cmt-reader');
    if (rootEl) {
      bindCommentaryEvents(rootEl, mod, book, chapter, verse);
      // Nenhum cartão de outra fonte anexado aqui: Catena e
      // unfoldingWord só quando selecionados no seletor.
      centerActiveChipHorizontally(rootEl);

      if (entries.some((e) => e.hasImages)) {
        hydrateCommentaryImages(rootEl, mod.path, entries, imgSeq);
      }
    }

    notifyMeta(mod, book, chapter, verse);
    if (scrollBox) {
      scrollBox.scrollTop = resetScroll ? 0 : preservedScrollTop;
    }

    if (!metaReady && rootEl) {
      metaPromise.then(([lateSections, lateHasIntro]) => {
        if (seq !== renderSeq || store.getActiveMode() !== 'commentary') return;
        if (!rootEl.isConnected) return;
        cmtState.chapterSections = Array.isArray(lateSections) ? lateSections : [];
        cmtState.hasIntro = Boolean(lateHasIntro);
        const stripHtml = buildSectionsStripHtml(book, chapter, verse);
        if (!stripHtml) return;
        const oldStrip = rootEl.querySelector('#cmt-sections-strip');
        if (oldStrip) {
          oldStrip.outerHTML = stripHtml;
        } else {
          rootEl.insertAdjacentHTML('afterbegin', stripHtml);
        }
        centerActiveChipHorizontally(rootEl);
      }).catch(() => {});
    }
  } catch (err) {
    if (seq !== renderSeq || store.getActiveMode() !== 'commentary') return;
    clearPendingLoadingTimer();
    inFlightKey = '';
    cmtState.renderedKey = '';

    const msg = err && err.message ? err.message : 'Erro ao consultar comentário.';
    appLogger.error('CMT_LOAD', `Falha ao abrir comentário (${getPreferredLabel(mod)}) em ${formatReference(book, chapter, verse)}: ${msg}`, err);

    container.innerHTML =
      '<div class="empty-state">' +
        '<h2>Erro ao ler comentário</h2>' +
        `<p>${escapeHtml(msg)}</p>` +
        '<div class="empty-state-actions">' +
          '<button type="button" class="secondary-btn" id="cmt-btn-open-logs">Abrir Logs</button>' +
          '<button type="button" class="secondary-btn" id="cmt-btn-open-sources">Verificar Fontes</button>' +
        '</div>' +
      '</div>';
    container.querySelector('#cmt-btn-open-logs')?.addEventListener('click', () => callbacks.onOpenLogs());
    container.querySelector('#cmt-btn-open-sources')?.addEventListener('click', () => callbacks.onOpenSources());
    notifyMeta(mod, book, chapter, verse);
  }
}

export async function stepCommentarySection(direction = 1) {
  const mod = store.getActiveCommentary();
  if (!mod) return;
  if (mod.isSpecialCommentary) {
    // Fonte especial não tem seções próprias: segue o versículo
    // escolhido na primeira caixa da barra superior.
    callbacks.onToast('Esta fonte segue o versículo: troque a passagem na primeira caixa da barra superior.');
    return;
  }

  const st = store.getState();
  const cursor = cmtState.currentCursor || {
    book: st.book || 1,
    chapter: st.chapter || 1,
    fromVerse: st.verse || 1
  };

  try {
    const next = await myswordCommentaryAdapter.getAdjacentSection(
      mod.path,
      cursor.book,
      cursor.chapter,
      cursor.fromVerse,
      direction
    );

    if (!next) {
      callbacks.onToast(direction < 0 ? 'Já está na primeira seção deste comentário.' : 'Já está na última seção deste comentário.');
      return;
    }

    const nextVerse = next.fromVerse > 0 ? next.fromVerse : 1;
    const sameChapter = next.book === st.book && next.chapter === st.chapter;

    if (sameChapter) {
      store.setActiveVerse(nextVerse, { silent: true });
      await renderCommentaryView({
        resetScroll: true,
        showIntro: false,
        explicitSection: {
          book: next.book,
          chapter: next.chapter,
          fromVerse: next.fromVerse,
          toVerse: next.toVerse
        }
      });
    } else {
      store.setLocation(next.book, next.chapter, nextVerse);
    }
  } catch (err) {
    appLogger.error('CMT_STEP', `Erro ao avançar seção em ${getPreferredLabel(mod)}`, err);
    callbacks.onToast('Não foi possível avançar a seção do comentário.');
  }
}

// FIM commentary-view.js

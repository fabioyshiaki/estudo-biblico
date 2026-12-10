/**
 * Janelas Popup Idênticas de Bíblia, Comentários e Dicionários (v1.0).
 * - Todas usam `floating-popup-shell.js`: mover segurando no topo, redimensionar segurando nos
 *   cantos inferiores e integração automática com o Gerenciador de Abas (sem duplicatas).
 * - Todas abrem automaticamente no módulo/recurso atualmente ativo na aplicação mãe.
 * - Links de passagens bíblicas dentro dos popups abrem ou navegam no Popup da Bíblia;
 *   links léxicos/Strong/dicionário abrem ou navegam no Popup de Dicionários.
 */

import { store } from '../core/store.js';
import { getBookName, formatReference } from '../core/canon.js';
import { parseBibleReference } from '../core/bible-refs.js';
import { nativeBridge } from '../bridge/native-bridge.js';
import { getAdapterForModule } from '../formats/format-registry.js';
import { myswordCommentaryAdapter } from '../formats/mysword-commentary.js';
import {
  myswordDictionaryAdapter,
  normalizeLookupTerm
} from '../formats/mysword-dictionary.js';
import { lookupExactAcrossDictionaries } from '../formats/dictionary-lookup.js';
import { resolveDictionaryImageUrl } from '../formats/media-cache.js';
import { loadBooksForBible, loadChaptersForBible } from './reader-view.js';
import {
  openFloatingPopupWindow,
  closeFloatingPopupWindow
} from './floating-popup-shell.js';

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function getPreferredModLabel(mod, area, fallback = '') {
  if (!mod) return fallback;
  const sortBy = store.getAreaModuleDisplay(area);
  return sortBy === 'title'
    ? (mod.title || mod.abbr || mod.fileName || fallback)
    : (mod.abbr || mod.title || mod.fileName || fallback);
}

function isInternalDictModule(mod) {
  return Boolean(mod && (mod.isInternalDictionary || mod.resourceKind !== 'dictionary'));
}

function extractRows(res) {
  if (Array.isArray(res)) return res;
  if (res && Array.isArray(res.rows)) return res.rows;
  if (res && Array.isArray(res.results)) return res.results;
  return [];
}

export function ensureResourcePopupsStyles() {
  if (typeof document === 'undefined') return;
  if (document.getElementById('resource-popups-styles')) return;

  const st = document.createElement('style');
  st.id = 'resource-popups-styles';
  st.textContent = `
    .rpop-bar-row {
      display: flex;
      align-items: center;
      gap: 5px;
      width: 100%;
      flex-wrap: wrap;
    }
    .rpop-select {
      min-height: 30px;
      max-width: 100%;
      padding: 3px 8px;
      border-radius: 8px;
      border: 1px solid var(--border);
      background: var(--bg-app);
      color: var(--text-main);
      font-family: inherit;
      font-size: 12.2px;
      font-weight: 600;
      box-sizing: border-box;
    }
    .rpop-select--mod {
      flex: 1 1 130px;
      min-width: 100px;
    }
    .rpop-input {
      flex: 1 1 130px;
      min-width: 100px;
      min-height: 30px;
      padding: 3px 9px;
      border-radius: 8px;
      border: 1px solid var(--border);
      background: var(--bg-app);
      color: var(--text-main);
      font-family: inherit;
      font-size: 12.6px;
      box-sizing: border-box;
    }
    .rpop-btn {
      min-height: 30px;
      padding: 0 9px;
      border-radius: 8px;
      border: 1px solid var(--border);
      background: var(--bg-app);
      color: var(--text-main);
      font-family: inherit;
      font-size: 12.2px;
      font-weight: 600;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 4px;
      white-space: nowrap;
      flex-shrink: 0;
    }
    .rpop-btn.is-active,
    .rpop-btn--primary {
      background: var(--accent);
      border-color: var(--accent);
      color: var(--accent-text, #fff);
    }
    .rpop-btn:disabled {
      opacity: 0.42;
      cursor: default;
    }
    .rpop-reader-text {
      font-family: var(--reader-font-family, Georgia, serif);
      font-size: calc(var(--reader-font-size, 18px) * 0.92);
      line-height: var(--reader-line-height, 1.65);
      text-align: var(--reader-align, left);
      color: var(--text-main);
    }
    .rpop-verse-item {
      padding: 4px 6px;
      margin-bottom: var(--reader-verse-gap, 5px);
      border-radius: 7px;
      transition: background 0.14s ease;
    }
    .rpop-verse-item.is-target {
      background: var(--accent-soft, rgba(39, 76, 119, 0.12));
      box-shadow: inset 3px 0 0 var(--accent, #274c77);
    }
    .rpop-empty {
      padding: 20px 12px;
      text-align: center;
      color: var(--text-muted);
      font-size: 13.4px;
      line-height: 1.5;
    }
    .rpop-sections-strip {
      display: flex;
      align-items: center;
      gap: 5px;
      overflow-x: auto;
      padding: 2px 0 8px;
      margin-bottom: 8px;
      border-bottom: 1px solid var(--border);
      -webkit-overflow-scrolling: touch;
    }
    .rpop-sec-chip {
      min-height: 28px;
      padding: 2px 9px;
      border-radius: 999px;
      border: 1px solid var(--border);
      background: var(--bg-app);
      color: var(--text-main);
      font-size: 11.8px;
      font-weight: 600;
      white-space: nowrap;
      flex-shrink: 0;
      cursor: pointer;
    }
    .rpop-sec-chip.is-active {
      background: var(--accent);
      border-color: var(--accent);
      color: var(--accent-text, #fff);
    }
    .rpop-entry-card {
      margin-bottom: 12px;
      padding-bottom: 12px;
      border-bottom: 1px solid var(--border);
    }
    .rpop-entry-card:last-child {
      margin-bottom: 0;
      padding-bottom: 0;
      border-bottom: 0;
    }
    .rpop-entry-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      margin-bottom: 6px;
      flex-wrap: wrap;
    }
    .rpop-entry-title {
      margin: 0;
      font-size: 14.5px;
      font-weight: 700;
      color: var(--text-main);
    }
    .rpop-entry-badge {
      font-size: 11px;
      font-weight: 700;
      padding: 2px 7px;
      border-radius: 999px;
      background: var(--accent-soft);
      color: var(--accent);
    }
  `;
  document.head.appendChild(st);
}

async function hydratePopupImages(rootEl, modulePath) {
  if (!rootEl || !modulePath) return;
  const imgs = Array.from(rootEl.querySelectorAll('img[data-dct-img-src]'));
  for (const img of imgs) {
    if (!img.isConnected) return;
    const rawSrc = img.getAttribute('data-dct-img-src') || '';
    const fallbackUrl = img.getAttribute('data-dct-img-fallback') || '';
    try {
      const res = await resolveDictionaryImageUrl(modulePath, rawSrc, { fallbackUrl });
      const url = typeof res === 'string' ? res : (res && res.url ? res.url : '');
      if (url && img.isConnected) {
        img.classList.remove('is-loading');
        img.src = url;
      }
    } catch (err) {
      // ignora imagem indisponível
    }
  }
}

// ============================================================================
// 1. POPUP DA BÍBLIA (abre ao tocar qualquer passagem no aplicativo)
// ============================================================================

let biblePopupSeq = 0;

export async function openBiblePopup({
  book = 0,
  chapter = 0,
  verse = 0,
  modulePath = '',
  onOpenFullApp = null,
  onToast = () => {}
} = {}) {
  ensureResourcePopupsStyles();

  const st = store.getState();
  const bibles = store.getBibles();
  const motherBible = store.getActiveBible() || bibles[0] || null;

  const state = {
    book: Number(book) > 0 ? Number(book) : (Number(st.book) || 1),
    chapter: Number(chapter) > 0 ? Number(chapter) : (Number(st.chapter) || 1),
    verse: Number(verse) > 0 ? Number(verse) : (Number(st.verse) || 1),
    modulePath: String(modulePath || (motherBible ? motherBible.path : '')),
    books: [],
    chapters: []
  };

  const resolveMod = () => {
    const all = store.getBibles();
    if (!all.length) return null;
    return all.find((m) => m.path === state.modulePath) || store.getActiveBible() || all[0];
  };

  const initMod = resolveMod();
  const win = openFloatingPopupWindow({
    id: 'bible',
    tabId: 'popup:bible',
    tabTitle: 'Popup: Bíblia',
    title: formatReference(state.book, state.chapter, state.verse),
    subtitle: initMod ? getPreferredModLabel(initMod, 'bible', 'Bíblia') : 'Bíblia',
    icon: 'bible',
    initialWidth: Math.min(520, Math.round((window.innerWidth || 420) * 0.92)),
    initialHeight: Math.min(500, Math.round((window.innerHeight || 680) * 0.62)),
    onOpenFullApp: typeof onOpenFullApp === 'function'
      ? () => onOpenFullApp({
          book: state.book,
          chapter: state.chapter,
          verse: state.verse,
          preferredModulePath: state.modulePath
        })
      : null
  });

  async function renderBibleContent({ scrollToTarget = true } = {}) {
    const seq = ++biblePopupSeq;
    const allBibles = store.getBibles();
    let mod = resolveMod();

    if (!mod) {
      win.toolbarEl.innerHTML = '';
      win.bodyEl.innerHTML = '<div class="rpop-empty">Nenhuma Bíblia instalada em Configurações → Fontes.</div>';
      return;
    }

    win.bodyEl.innerHTML = '<div class="rpop-empty">Carregando passagem...</div>';

    try {
      let availBooks = await loadBooksForBible(mod);
      if (seq !== biblePopupSeq || !win.el.isConnected) return;

      // Se a Bíblia ativa não contém este livro (ex.: módulo só NT), procura outra instalada
      if (availBooks.length && !availBooks.includes(state.book)) {
        for (const alt of allBibles) {
          if (!alt || alt.path === mod.path) continue;
          const altBooks = await loadBooksForBible(alt).catch(() => []);
          if (seq !== biblePopupSeq || !win.el.isConnected) return;
          if (altBooks.includes(state.book)) {
            mod = alt;
            state.modulePath = alt.path;
            availBooks = altBooks;
            break;
          }
        }
      }

      if (!availBooks.length) {
        win.bodyEl.innerHTML = '<div class="rpop-empty">Módulo bíblico sem livros legíveis.</div>';
        return;
      }

      if (!availBooks.includes(state.book)) {
        state.book = availBooks[0];
        state.chapter = 1;
        state.verse = 1;
      }

      const availChapters = await loadChaptersForBible(mod, state.book);
      if (seq !== biblePopupSeq || !win.el.isConnected) return;

      if (!availChapters.includes(state.chapter)) {
        state.chapter = availChapters[0] || 1;
        state.verse = 1;
      }

      state.books = availBooks;
      state.chapters = availChapters;

      const adapter = getAdapterForModule(mod);
      const prefs = store.getPrefs();
      const verses = adapter
        ? await adapter.getChapterVerses(mod.path, state.book, state.chapter, {
            showStrongs: Boolean(prefs.showStrongs),
            showMorph: Boolean(prefs.showMorph),
            showLemma: prefs.showLemma !== false,
            showTranslit: prefs.showTranslit !== false,
            showGloss: prefs.showGloss !== false,
            showLexCodes: prefs.showLexCodes !== false,
            showFootnotes: prefs.showFootnotes !== false
          })
        : [];
      if (seq !== biblePopupSeq || !win.el.isConnected) return;

      const modLabel = getPreferredModLabel(mod, 'bible', 'Bíblia');
      win.setHeader({
        title: formatReference(state.book, state.chapter, state.verse),
        subtitle: modLabel
      });

      const bIdx = availBooks.indexOf(state.book);
      const cIdx = availChapters.indexOf(state.chapter);
      const canPrev = cIdx > 0 || bIdx > 0;
      const canNext = (cIdx >= 0 && cIdx + 1 < availChapters.length) || (bIdx >= 0 && bIdx + 1 < availBooks.length);

      win.toolbarEl.innerHTML = `
        <div class="rpop-bar-row">
          <button type="button" class="rpop-btn" data-bp-step="-1" ${canPrev ? '' : 'disabled'} aria-label="Capítulo anterior">&lsaquo;</button>
          <select class="rpop-select" data-bp-book aria-label="Livro">
            ${availBooks.map((b) => `<option value="${b}"${b === state.book ? ' selected' : ''}>${escapeHtml(getBookName(b))}</option>`).join('')}
          </select>
          <select class="rpop-select" data-bp-chap aria-label="Capítulo">
            ${availChapters.map((c) => `<option value="${c}"${c === state.chapter ? ' selected' : ''}>${c}</option>`).join('')}
          </select>
          <button type="button" class="rpop-btn" data-bp-step="1" ${canNext ? '' : 'disabled'} aria-label="Próximo capítulo">&rsaquo;</button>
          <select class="rpop-select rpop-select--mod" data-bp-mod aria-label="Bíblia">
            ${allBibles.map((m) => `<option value="${escapeHtml(m.path)}"${m.path === mod.path ? ' selected' : ''}>${escapeHtml(getPreferredModLabel(m, 'bible', 'Bíblia'))}</option>`).join('')}
          </select>
          <button type="button" class="rpop-btn" data-bp-open-cmt title="Abrir Popup de Comentário nesta passagem">Com.</button>
        </div>
      `;

      const versesHtml = verses.map((v) => {
        const headingHtml = Array.isArray(v.headings) && v.headings.length
          ? v.headings.map((h) => `<h3 class="section-heading" style="margin:8px 0 4px;">${escapeHtml(h)}</h3>`).join('')
          : '';
        const isTarget = Number(v.verse) === Number(state.verse);
        return (
          headingHtml +
          `<div class="rpop-verse-item${isTarget ? ' is-target' : ''}" data-bp-verse="${v.verse}">` +
            `<span class="verse-num">${v.verse}</span> ` +
            `<span class="verse-text">${v.html}</span>` +
          '</div>'
        );
      }).join('');

      win.bodyEl.innerHTML = `<div class="rpop-reader-text">${versesHtml || '<div class="rpop-empty">Capítulo sem versículos legíveis.</div>'}</div>`;

      // Liga eventos da barra de ferramentas
      win.toolbarEl.querySelectorAll('[data-bp-step]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const delta = Number(btn.getAttribute('data-bp-step')) || 0;
          if (delta < 0) {
            if (cIdx > 0) {
              state.chapter = availChapters[cIdx - 1];
              state.verse = 1;
            } else if (bIdx > 0) {
              state.book = availBooks[bIdx - 1];
              state.chapter = 999;
              state.verse = 1;
            }
          } else if (delta > 0) {
            if (cIdx >= 0 && cIdx + 1 < availChapters.length) {
              state.chapter = availChapters[cIdx + 1];
              state.verse = 1;
            } else if (bIdx >= 0 && bIdx + 1 < availBooks.length) {
              state.book = availBooks[bIdx + 1];
              state.chapter = 1;
              state.verse = 1;
            }
          }
          renderBibleContent({ scrollToTarget: true });
        });
      });

      win.toolbarEl.querySelector('[data-bp-book]')?.addEventListener('change', (ev) => {
        state.book = Number(ev.target.value) || 1;
        state.chapter = 1;
        state.verse = 1;
        renderBibleContent({ scrollToTarget: true });
      });

      win.toolbarEl.querySelector('[data-bp-chap]')?.addEventListener('change', (ev) => {
        state.chapter = Number(ev.target.value) || 1;
        state.verse = 1;
        renderBibleContent({ scrollToTarget: true });
      });

      win.toolbarEl.querySelector('[data-bp-mod]')?.addEventListener('change', (ev) => {
        state.modulePath = ev.target.value || state.modulePath;
        renderBibleContent({ scrollToTarget: true });
      });

      win.toolbarEl.querySelector('[data-bp-open-cmt]')?.addEventListener('click', () => {
        openCommentaryPopup({
          book: state.book,
          chapter: state.chapter,
          verse: state.verse,
          onToast
        });
      });

      // Eventos dentro do texto do popup
      win.bodyEl.onclick = (ev) => {
        const strongEl = ev.target.closest('[data-strong], [data-morph], [data-lemma-lookup], [data-ln]');
        if (strongEl) {
          ev.stopPropagation();
          const rawLn = strongEl.getAttribute('data-ln') || '';
          const term = (
            strongEl.getAttribute('data-strong') ||
            strongEl.getAttribute('data-morph') ||
            strongEl.getAttribute('data-lemma-lookup') ||
            (rawLn ? rawLn.split(',')[0] : '') ||
            ''
          ).trim();
          const hint = strongEl.hasAttribute('data-strong')
            ? 'strong'
            : (strongEl.hasAttribute('data-morph') ? 'morph' : (rawLn ? 'louw' : ''));
          if (term) {
            openDictionaryPopup({ term, moduleHint: hint, onToast });
          }
          return;
        }

        const bibleLink = ev.target.closest('[data-bible-ref]');
        if (bibleLink) {
          ev.preventDefault();
          ev.stopPropagation();
          const raw = bibleLink.getAttribute('data-bible-ref') || bibleLink.textContent || '';
          const parsed = parseBibleReference(raw, { allowChapterOnly: true });
          if (parsed && parsed.book) {
            state.book = parsed.book;
            state.chapter = parsed.chapter || 1;
            state.verse = parsed.verse || 1;
            renderBibleContent({ scrollToTarget: true });
          }
          return;
        }

        const verseRow = ev.target.closest('[data-bp-verse]');
        if (verseRow) {
          const sel = window.getSelection && window.getSelection();
          if (sel && !sel.isCollapsed && String(sel.toString() || '').trim()) return;
          const vNum = Number(verseRow.getAttribute('data-bp-verse')) || 1;
          state.verse = vNum;
          win.bodyEl.querySelectorAll('.rpop-verse-item.is-target').forEach((n) => n.classList.remove('is-target'));
          verseRow.classList.add('is-target');
          win.setHeader({
            title: formatReference(state.book, state.chapter, state.verse),
            subtitle: modLabel
          });
        }
      };

      if (scrollToTarget) {
        window.requestAnimationFrame(() => {
          const targetEl = win.bodyEl.querySelector(`.rpop-verse-item[data-bp-verse="${state.verse}"]`);
          if (targetEl) targetEl.scrollIntoView({ behavior: 'auto', block: 'center' });
          else win.bodyEl.scrollTop = 0;
        });
      }
    } catch (err) {
      if (seq !== biblePopupSeq || !win.el.isConnected) return;
      win.bodyEl.innerHTML = `<div class="rpop-empty">Erro ao carregar passagem: ${escapeHtml((err && err.message) || err)}</div>`;
    }
  }

  await renderBibleContent({ scrollToTarget: true });
  return win;
}

// ============================================================================
// 2. POPUP DE COMENTÁRIOS (exatamente igual, no recurso da aplicação mãe)
// ============================================================================

let cmtPopupSeq = 0;

export async function openCommentaryPopup({
  book = 0,
  chapter = 0,
  verse = 0,
  modulePath = '',
  showIntro = false,
  onOpenFullApp = null,
  onToast = () => {}
} = {}) {
  ensureResourcePopupsStyles();

  const st = store.getState();
  const allCmts = store.getCommentaries();
  const motherCmt = store.getActiveCommentary() || allCmts[0] || null;

  const state = {
    book: Number(book) > 0 ? Number(book) : (Number(st.book) || 1),
    chapter: Number(chapter) > 0 ? Number(chapter) : (Number(st.chapter) || 1),
    verse: Number(verse) > 0 ? Number(verse) : (Number(st.verse) || 1),
    modulePath: String(modulePath || (motherCmt ? motherCmt.path : '')),
    showingIntro: Boolean(showIntro),
    explicitSection: null,
    sections: [],
    hasIntro: false
  };

  const resolveMod = () => {
    const all = store.getCommentaries();
    if (!all.length) return null;
    return all.find((m) => m.path === state.modulePath) || store.getActiveCommentary() || all[0];
  };

  const initMod = resolveMod();
  const win = openFloatingPopupWindow({
    id: 'commentary',
    tabId: 'popup:commentary',
    tabTitle: 'Popup: Comentário',
    title: formatReference(state.book, state.chapter, state.verse),
    subtitle: initMod ? getPreferredModLabel(initMod, 'commentary', 'Comentário') : 'Comentários',
    icon: 'commentary',
    initialWidth: Math.min(540, Math.round((window.innerWidth || 420) * 0.92)),
    initialHeight: Math.min(520, Math.round((window.innerHeight || 680) * 0.64)),
    onOpenFullApp: typeof onOpenFullApp === 'function'
      ? () => onOpenFullApp({
          modulePath: state.modulePath,
          book: state.book,
          chapter: state.chapter,
          verse: state.verse
        })
      : null
  });

  async function renderCmtContent() {
    const seq = ++cmtPopupSeq;
    const listMods = store.getCommentaries();
    const mod = resolveMod();

    if (!mod) {
      win.toolbarEl.innerHTML = '';
      win.bodyEl.innerHTML = '<div class="rpop-empty">Nenhum comentário (.cmt.mybible) instalado em Configurações → Fontes.</div>';
      return;
    }

    win.bodyEl.innerHTML = '<div class="rpop-empty">Carregando comentário...</div>';

    try {
      const [entriesRaw, sections, hasIntro] = await Promise.all([
        state.showingIntro
          ? myswordCommentaryAdapter.getBookIntro(mod.path, state.book).then((r) => (r ? [r] : []))
          : state.explicitSection
            ? myswordCommentaryAdapter.getSectionByRange(
                mod.path,
                state.explicitSection.book,
                state.explicitSection.chapter,
                state.explicitSection.fromVerse,
                state.explicitSection.toVerse
              )
            : myswordCommentaryAdapter.getEntriesForPassage(mod.path, state.book, state.chapter, state.verse),
        myswordCommentaryAdapter.getChapterSections(mod.path, state.book, state.chapter).catch(() => []),
        myswordCommentaryAdapter.hasBookIntro(mod.path, state.book).catch(() => false)
      ]);
      if (seq !== cmtPopupSeq || !win.el.isConnected) return;

      const entries = Array.isArray(entriesRaw) ? entriesRaw : [];
      state.sections = Array.isArray(sections) ? sections : [];
      state.hasIntro = Boolean(hasIntro);

      const modLabel = getPreferredModLabel(mod, 'commentary', 'Comentário');
      const headerTitle = state.showingIntro
        ? `Introdução — ${getBookName(state.book)}`
        : formatReference(state.book, state.chapter, state.verse);

      win.setHeader({ title: headerTitle, subtitle: modLabel });

      win.toolbarEl.innerHTML = `
        <div class="rpop-bar-row">
          <button type="button" class="rpop-btn" data-cp-step="-1" title="Seção anterior">&lsaquo;</button>
          <select class="rpop-select rpop-select--mod" data-cp-mod aria-label="Comentário">
            ${listMods.map((m) => `<option value="${escapeHtml(m.path)}"${m.path === mod.path ? ' selected' : ''}>${escapeHtml(getPreferredModLabel(m, 'commentary', 'Comentário'))}</option>`).join('')}
          </select>
          <button type="button" class="rpop-btn" data-cp-step="1" title="Próxima seção">&rsaquo;</button>
          <button type="button" class="rpop-btn" data-cp-open-bible title="Abrir Popup da Bíblia nesta passagem">Bíblia</button>
        </div>
      `;

      // Introdução posicionada no começo da faixa de versículos e porções
      const chips = [];
      if (state.hasIntro) {
        chips.push(`<button type="button" class="rpop-sec-chip${state.showingIntro ? ' is-active' : ''}" data-cp-intro="1">Introdução</button>`);
      }
      state.sections.forEach((sec, idx) => {
        const isAct = !state.showingIntro && (
          state.explicitSection
            ? (state.explicitSection.chapter === sec.chapter && state.explicitSection.fromVerse === sec.fromVerse && state.explicitSection.toVerse === sec.toVerse)
            : (sec.fromVerse <= 0 || (sec.fromVerse <= state.verse && sec.toVerse >= state.verse))
        );
        chips.push(`<button type="button" class="rpop-sec-chip${isAct ? ' is-active' : ''}" data-cp-sec-idx="${idx}">${escapeHtml(sec.shortLabel)}</button>`);
      });

      const stripHtml = chips.length ? `<div class="rpop-sections-strip">${chips.join('')}</div>` : '';

      const bodyCardsHtml = entries.length
        ? entries.map((e) => `
            <article class="rpop-entry-card">
              <div class="rpop-entry-head">
                <h3 class="rpop-entry-title">${escapeHtml(e.label || headerTitle)}</h3>
                ${e.badge ? `<span class="rpop-entry-badge">${escapeHtml(e.badge)}</span>` : ''}
              </div>
              <div class="rpop-reader-text"${e.isRtl ? ' dir="rtl"' : ''}>${e.html}</div>
            </article>
          `).join('')
        : `<div class="rpop-empty">Este módulo não possui comentário para ${escapeHtml(formatReference(state.book, state.chapter, state.verse))}.</div>`;

      win.bodyEl.innerHTML = `${stripHtml}${bodyCardsHtml}`;
      win.bodyEl.scrollTop = 0;

      if (entries.some((e) => e.hasImages)) {
        hydratePopupImages(win.bodyEl, mod.path);
      }

      win.toolbarEl.querySelector('[data-cp-mod]')?.addEventListener('change', (ev) => {
        state.modulePath = ev.target.value || state.modulePath;
        state.showingIntro = false;
        state.explicitSection = null;
        renderCmtContent();
      });

      win.toolbarEl.querySelectorAll('[data-cp-step]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const dir = Number(btn.getAttribute('data-cp-step')) || 1;
          const next = await myswordCommentaryAdapter.getAdjacentSection(
            mod.path,
            state.book,
            state.chapter,
            state.explicitSection ? state.explicitSection.fromVerse : state.verse,
            dir
          ).catch(() => null);
          if (!next) {
            onToast(dir < 0 ? 'Primeira seção deste comentário.' : 'Última seção deste comentário.');
            return;
          }
          state.book = next.book;
          state.chapter = next.chapter;
          state.verse = next.fromVerse > 0 ? next.fromVerse : 1;
          state.showingIntro = false;
          state.explicitSection = {
            book: next.book,
            chapter: next.chapter,
            fromVerse: next.fromVerse,
            toVerse: next.toVerse
          };
          renderCmtContent();
        });
      });

      win.toolbarEl.querySelector('[data-cp-open-bible]')?.addEventListener('click', () => {
        openBiblePopup({
          book: state.book,
          chapter: state.chapter,
          verse: state.verse,
          onToast
        });
      });

      win.bodyEl.onclick = (ev) => {
        const introBtn = ev.target.closest('[data-cp-intro]');
        if (introBtn) {
          state.showingIntro = true;
          state.explicitSection = null;
          renderCmtContent();
          return;
        }

        const secBtn = ev.target.closest('[data-cp-sec-idx]');
        if (secBtn) {
          const sec = state.sections[Number(secBtn.getAttribute('data-cp-sec-idx'))];
          if (sec) {
            state.showingIntro = false;
            state.verse = sec.fromVerse > 0 ? sec.fromVerse : 1;
            state.explicitSection = {
              book: sec.book,
              chapter: sec.chapter,
              fromVerse: sec.fromVerse,
              toVerse: sec.toVerse
            };
            renderCmtContent();
          }
          return;
        }

        const bibleLink = ev.target.closest('[data-bible-ref]');
        if (bibleLink) {
          ev.preventDefault();
          ev.stopPropagation();
          const raw = bibleLink.getAttribute('data-bible-ref') || bibleLink.textContent || '';
          const parsed = parseBibleReference(raw, { allowChapterOnly: true });
          if (parsed && parsed.book) {
            openBiblePopup({
              book: parsed.book,
              chapter: parsed.chapter || 1,
              verse: parsed.verse || 1,
              onToast
            });
          }
          return;
        }

        const dctLink = ev.target.closest('[data-dct-lookup], [data-strong], [data-morph]');
        if (dctLink) {
          ev.preventDefault();
          ev.stopPropagation();
          const term = (
            dctLink.getAttribute('data-dct-lookup') ||
            dctLink.getAttribute('data-strong') ||
            dctLink.getAttribute('data-morph') ||
            ''
          ).trim();
          const hint = dctLink.getAttribute('data-dct-module') || '';
          if (term) {
            const maybeBible = !hint ? parseBibleReference(term, { allowChapterOnly: false, allowNumeric: false }) : null;
            if (maybeBible && maybeBible.book) {
              openBiblePopup({
                book: maybeBible.book,
                chapter: maybeBible.chapter || 1,
                verse: maybeBible.verse || 1,
                onToast
              });
            } else {
              openDictionaryPopup({ term, moduleHint: hint, onToast });
            }
          }
        }
      };
    } catch (err) {
      if (seq !== cmtPopupSeq || !win.el.isConnected) return;
      win.bodyEl.innerHTML = `<div class="rpop-empty">Erro ao ler comentário: ${escapeHtml((err && err.message) || err)}</div>`;
    }
  }

  await renderCmtContent();
  return win;
}

// ============================================================================
// 3. POPUP DE DICIONÁRIOS (exatamente igual, no recurso da aplicação mãe)
// ============================================================================

let dictPopupSeq = 0;

async function lookupEntryInSingleDict(mod, term) {
  if (!mod || !mod.path || !term) return null;
  if (isInternalDictModule(mod)) {
    try {
      const up = String(term).trim().toUpperCase();
      const rows = extractRows(await nativeBridge.queryModule(
        mod.path,
        'SELECT word, data FROM dictionary WHERE UPPER(TRIM(word)) = ? OR UPPER(TRIM(word)) LIKE ? ORDER BY CASE WHEN UPPER(TRIM(word)) = ? THEN 0 ELSE 1 END, LENGTH(word) ASC LIMIT 1',
        [up, `${up}%`, up]
      ));
      if (!rows.length) return null;
      return {
        word: String(rows[0].word || rows[0].WORD || term).trim(),
        html: String(rows[0].data || rows[0].DATA || '').trim(),
        modulePath: mod.path
      };
    } catch (err) {
      return null;
    }
  }
  try {
    const hit = await myswordDictionaryAdapter.getEntry(mod.path, term);
    return hit ? { ...hit, modulePath: mod.path } : null;
  } catch (err) {
    return null;
  }
}

async function loadFirstOrAdjDictEntry(mod, curWord = '', delta = 0) {
  if (!mod || !mod.path) return null;
  if (isInternalDictModule(mod)) {
    const clean = String(curWord || '').trim();
    let sql = 'SELECT word, data FROM dictionary ORDER BY UPPER(TRIM(word)) ASC, word ASC LIMIT 1';
    let params = [];
    if (delta !== 0 && clean) {
      sql = delta > 0
        ? 'SELECT word, data FROM dictionary WHERE UPPER(TRIM(word)) > ? ORDER BY UPPER(TRIM(word)) ASC, word ASC LIMIT 1'
        : 'SELECT word, data FROM dictionary WHERE UPPER(TRIM(word)) < ? ORDER BY UPPER(TRIM(word)) DESC, word DESC LIMIT 1';
      params = [clean.toUpperCase()];
    }
    const rows = extractRows(await nativeBridge.queryModule(mod.path, sql, params));
    if (!rows.length) return null;
    return {
      word: String(rows[0].word || rows[0].WORD || clean).trim(),
      html: String(rows[0].data || rows[0].DATA || '').trim(),
      modulePath: mod.path
    };
  }
  if (delta !== 0) {
    const adj = await myswordDictionaryAdapter.getAdjacentEntry(mod.path, curWord || '', delta);
    return adj ? { ...adj, modulePath: mod.path } : null;
  }
  const first = await myswordDictionaryAdapter.getFirstEntry(mod.path);
  return first ? { ...first, modulePath: mod.path } : null;
}

export async function openDictionaryPopup({
  term = '',
  modulePath = '',
  moduleHint = '',
  onOpenFullApp = null,
  onToast = () => {}
} = {}) {
  ensureResourcePopupsStyles();

  const allDicts = store.getDictionaries();
  const motherDict = store.getActiveDictionary() || allDicts[0] || null;

  const state = {
    term: String(term || '').trim(),
    modulePath: String(modulePath || (motherDict ? motherDict.path : '')),
    moduleHint: String(moduleHint || '').trim()
  };

  const resolveMod = () => {
    const all = store.getDictionaries();
    if (!all.length) return null;
    return all.find((m) => m.path === state.modulePath) || store.getActiveDictionary() || all[0];
  };

  const initMod = resolveMod();
  const win = openFloatingPopupWindow({
    id: 'dictionary',
    tabId: 'popup:dictionary',
    tabTitle: 'Popup: Dicionário',
    title: state.term || 'Dicionário',
    subtitle: initMod ? getPreferredModLabel(initMod, 'dictionary', 'Dicionário') : 'Dicionários',
    icon: 'dictionary',
    initialWidth: Math.min(520, Math.round((window.innerWidth || 420) * 0.92)),
    initialHeight: Math.min(500, Math.round((window.innerHeight || 680) * 0.62)),
    onOpenFullApp: typeof onOpenFullApp === 'function'
      ? () => onOpenFullApp({
          modulePath: state.modulePath,
          word: state.term
        })
      : null
  });

  async function renderDictContent({ delta = 0, strictMod = false } = {}) {
    const seq = ++dictPopupSeq;
    const listMods = store.getDictionaries();
    let mod = resolveMod();

    if (!mod) {
      win.toolbarEl.innerHTML = '';
      win.bodyEl.innerHTML = '<div class="rpop-empty">Nenhum dicionário (.dct.mybible) instalado em Configurações → Fontes.</div>';
      return;
    }

    win.bodyEl.innerHTML = '<div class="rpop-empty">Consultando dicionário...</div>';

    try {
      let entry = null;

      if (delta !== 0) {
        entry = await loadFirstOrAdjDictEntry(mod, state.term, delta);
        if (seq !== dictPopupSeq || !win.el.isConnected) return;
        if (!entry) {
          onToast(delta < 0 ? 'Primeiro verbete deste dicionário.' : 'Último verbete deste dicionário.');
          return;
        }
      } else if (!state.term) {
        entry = await loadFirstOrAdjDictEntry(mod, '', 0);
        if (seq !== dictPopupSeq || !win.el.isConnected) return;
      } else {
        const cleanTerm = normalizeLookupTerm(state.term) || state.term;
        entry = await lookupEntryInSingleDict(mod, cleanTerm);
        if (seq !== dictPopupSeq || !win.el.isConnected) return;

        if (!entry && !strictMod) {
          const extMods = listMods.filter((m) => !isInternalDictModule(m));
          if (extMods.length) {
            const cross = await lookupExactAcrossDictionaries(extMods, cleanTerm, {
              moduleHint: state.moduleHint,
              activePath: mod.path
            }).catch(() => null);
            if (seq !== dictPopupSeq || !win.el.isConnected) return;
            if (cross && cross.entry) {
              if (cross.module && cross.module.path) {
                state.modulePath = cross.module.path;
                mod = cross.module;
              }
              entry = { ...cross.entry, modulePath: mod.path };
            }
          }
        }
      }

      if (entry && entry.word) {
        state.term = entry.word;
      }

      const modLabel = getPreferredModLabel(mod, 'dictionary', 'Dicionário');
      win.setHeader({
        title: (entry && entry.word) || state.term || 'Dicionário',
        subtitle: modLabel
      });

      win.toolbarEl.innerHTML = `
        <form class="rpop-bar-row" data-dp-form>
          <button type="button" class="rpop-btn" data-dp-step="-1" title="Verbete anterior">&lsaquo;</button>
          <input type="search" class="rpop-input" data-dp-input value="${escapeHtml(state.term)}" placeholder="Buscar verbete..." autocomplete="off" />
          <button type="submit" class="rpop-btn rpop-btn--primary">Ir</button>
          <button type="button" class="rpop-btn" data-dp-step="1" title="Próximo verbete">&rsaquo;</button>
          <select class="rpop-select rpop-select--mod" data-dp-mod aria-label="Dicionário">
            ${listMods.map((m) => `<option value="${escapeHtml(m.path)}"${m.path === mod.path ? ' selected' : ''}>${escapeHtml(getPreferredModLabel(m, 'dictionary', 'Dicionário'))}</option>`).join('')}
          </select>
        </form>
      `;

      if (entry) {
        win.bodyEl.innerHTML = `
          <article class="rpop-entry-card">
            <div class="rpop-entry-head">
              <h3 class="rpop-entry-title">${escapeHtml(entry.word || state.term)}</h3>
              <span class="rpop-entry-badge">${escapeHtml(modLabel)}</span>
            </div>
            <div class="rpop-reader-text"${entry.isRtl ? ' dir="rtl"' : ''}>${entry.html || ''}</div>
          </article>
        `;
        if (entry.hasImages) {
          hydratePopupImages(win.bodyEl, mod.path);
        }
      } else {
        win.bodyEl.innerHTML = `<div class="rpop-empty">Verbete <strong>"${escapeHtml(state.term)}"</strong> não encontrado em ${escapeHtml(modLabel)}.</div>`;
      }
      win.bodyEl.scrollTop = 0;

      win.toolbarEl.querySelector('[data-dp-form]')?.addEventListener('submit', (ev) => {
        ev.preventDefault();
        const inp = win.toolbarEl.querySelector('[data-dp-input]');
        state.term = String(inp ? inp.value : '').trim();
        state.moduleHint = '';
        renderDictContent({ delta: 0, strictMod: false });
      });

      win.toolbarEl.querySelectorAll('[data-dp-step]').forEach((btn) => {
        btn.addEventListener('click', () => {
          renderDictContent({ delta: Number(btn.getAttribute('data-dp-step')) || 1, strictMod: true });
        });
      });

      win.toolbarEl.querySelector('[data-dp-mod]')?.addEventListener('change', (ev) => {
        state.modulePath = ev.target.value || state.modulePath;
        renderDictContent({ delta: 0, strictMod: true });
      });

      win.bodyEl.onclick = (ev) => {
        const bibleLink = ev.target.closest('[data-bible-ref]');
        if (bibleLink) {
          ev.preventDefault();
          ev.stopPropagation();
          const raw = bibleLink.getAttribute('data-bible-ref') || bibleLink.textContent || '';
          const parsed = parseBibleReference(raw, { allowChapterOnly: true });
          if (parsed && parsed.book) {
            openBiblePopup({
              book: parsed.book,
              chapter: parsed.chapter || 1,
              verse: parsed.verse || 1,
              onToast
            });
          }
          return;
        }

        const dctLink = ev.target.closest('[data-dct-lookup], [data-strong], [data-morph]');
        if (dctLink) {
          ev.preventDefault();
          ev.stopPropagation();
          const nextTerm = (
            dctLink.getAttribute('data-dct-lookup') ||
            dctLink.getAttribute('data-strong') ||
            dctLink.getAttribute('data-morph') ||
            ''
          ).trim();
          if (nextTerm) {
            const hint = dctLink.getAttribute('data-dct-module') || '';
            const maybeBible = !hint ? parseBibleReference(nextTerm, { allowChapterOnly: false, allowNumeric: false }) : null;
            if (maybeBible && maybeBible.book) {
              openBiblePopup({
                book: maybeBible.book,
                chapter: maybeBible.chapter || 1,
                verse: maybeBible.verse || 1,
                onToast
              });
            } else {
              state.term = nextTerm;
              state.moduleHint = hint;
              renderDictContent({ delta: 0, strictMod: false });
            }
          }
        }
      };
    } catch (err) {
      if (seq !== dictPopupSeq || !win.el.isConnected) return;
      win.bodyEl.innerHTML = `<div class="rpop-empty">Erro ao consultar dicionário: ${escapeHtml((err && err.message) || err)}</div>`;
    }
  }

  await renderDictContent({ delta: 0, strictMod: false });
  return win;
}

export function closeAllResourcePopups() {
  closeFloatingPopupWindow('bible', { removeFromTabs: true });
  closeFloatingPopupWindow('commentary', { removeFromTabs: true });
  closeFloatingPopupWindow('dictionary', { removeFromTabs: true });
}

// FIM resource-popups.js

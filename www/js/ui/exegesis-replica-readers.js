/**
 * Réplicas Isoladas e Editáveis de Bíblia, Comentário e Dicionário para a Mesa Exegética
 * (v3.5 — Etiquetas Unificadas por Fonte + Roteamento Strong/Léxico).
 * - NUNCA altera o estado global (`store`) de Bíblia, Comentário ou Dicionário padrão.
 * - NUNCA escreve em nenhum arquivo `.bbl.mybible`, `.cmt.mybible` ou `.dct.mybible`.
 * - No Dicionário da Exegese, usa o mesmo motor de roteamento inteligente da tela principal
 *   (`getPreferredDictionaryPathsForLookup` + `lookupExactAcrossDictionaries` + proteção contra
 *   captura de Strongs por dicionários não-Strong como Louw-Nida/TWOT/GK).
 * - Na Bíblia da Exegese, exibe 1 etiqueta unificada por fonte instalada no versículo
 *   (`Clear-Bible`, `Septuaginta`, `STEPBible` e futuros bancos dos Blocos 22–30) abrindo o
 *   menu de recursos disponíveis para entrada direta na aba/sub-aba/seção escolhida.
 * - Aplica em todos os 3 recursos:
 *   • Filtro de módulos pelas etiquetas anotadas (incl. Transliteração e recursos v3).
 *   • Marcações simultâneas nas 4 camadas (`applyExegesisMarksToElement`).
 *   • 8º selo Magenta Editorial no final dos versículos + faixas de notas de Livro/Capítulo/Verbete/Seção.
 *   • Edição isolada do texto na réplica (com opção de restaurar original).
 */

import { store } from '../core/store.js';
import { getBookName, formatReference } from '../core/canon.js';
import { parseBibleReference } from '../core/bible-refs.js';
import {
  getModuleProfile,
  getPreferredDictionaryPathsForLookup
} from '../core/module-capabilities.js';
import { nativeBridge } from '../bridge/native-bridge.js';
import { getAdapterForModule } from '../formats/format-registry.js';
import { myswordCommentaryAdapter } from '../formats/mysword-commentary.js';
import { myswordDictionaryAdapter, normalizeLookupTerm } from '../formats/mysword-dictionary.js';
import {
  lookupExactAcrossDictionaries,
  detectLookupKind
} from '../formats/dictionary-lookup.js';
import {
  isAnyMorphCode,
  isUgntMorphCode,
  expandMorphologyLookupCandidates,
  buildUgntMorphFallbackHtml
} from '../formats/morph-mapper.js';
import { resolveDictionaryImageUrl } from '../formats/media-cache.js';
import { ensureCompanionStyles } from '../formats/companion-dicts.js';
import {
  buildExegesisTargetKey,
  getMarksByTargetKeys,
  getMarksForTarget,
  getNotesForBibleChapter,
  getNotesForContext,
  getReplicaEditsByTargetKeys,
  getReplicaTextEdit
} from '../formats/exegesis-annotations-store.js';
import {
  ensureOriginalSourceBadgesStyles,
  loadOriginalSourcesChapterSummary,
  buildVerseOriginalSourcePillsHtml,
  openOriginalSourceResourcePicker
} from '../formats/original-sources-badges.js';
import { applyExegesisMarksToElement } from './exegesis-markup-engine.js';
import {
  buildVerseExegesisNoteBtnHtml,
  openExegesisNoteEditor
} from './exegesis-notes-panel.js';
import {
  getReplicaModuleLabel,
  openExegesisModulePicker,
  openExegesisReplicaTextEditor
} from './exegesis-replica-filter.js';
import {
  ensureMaculaPanelStyles,
  openMaculaVersePanel
} from './macula-verse-panel.js';

const DICT_TERMS_PAGE_SIZE = 100;

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function extractRows(res) {
  if (Array.isArray(res)) return res;
  if (res && Array.isArray(res.rows)) return res.rows;
  if (res && Array.isArray(res.results)) return res.results;
  return [];
}

function htmlToPlainEditable(rawHtml) {
  if (!rawHtml) return '';
  const tpl = document.createElement('template');
  tpl.innerHTML = String(rawHtml);
  tpl.content.querySelectorAll('.v-fn-btn, .verse-study-tray').forEach((el) => el.remove());
  return String(tpl.content.textContent || '')
    .replace(/\s+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function formatCustomTextHtml(customText) {
  return escapeHtml(customText).replace(/\n/g, '<br>');
}

function isInternalDict(mod) {
  return Boolean(mod && (mod.isInternalDictionary || mod.resourceKind !== 'dictionary'));
}

function normalizeAsciiMeta(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

function isStrongDictionaryModule(mod) {
  if (!mod) return false;
  if (mod.hasStrongs) return true;
  const prof = getModuleProfile(mod);
  if (prof && Array.isArray(prof.keys) && prof.keys.includes('strong')) {
    return true;
  }
  const hay = normalizeAsciiMeta(
    `${mod.abbr || ''} ${mod.title || ''} ${mod.fileName || ''} ${mod.description || ''}`
  );
  return /\bstrongs?\b|\bsec\b/.test(hay);
}

function isNonStrongNumericDictionary(mod) {
  if (!mod || isStrongDictionaryModule(mod)) return false;
  const hay = normalizeAsciiMeta(
    `${mod.abbr || ''} ${mod.title || ''} ${mod.fileName || ''} ${mod.description || ''}`
  );
  return /\btwot\b|theological wordbook|\bgk\b|goodrick|kohlenberger|\bgesenius\b|louw.?nida|\btdnt\b/.test(hay);
}

function isDictCompatibleForQuery(mod, { isStrong = false, effectiveHint = '' } = {}) {
  if (!mod) return false;
  if (isStrong) return isStrongDictionaryModule(mod);
  if (effectiveHint === 'louw') {
    const prof = getModuleProfile(mod);
    if (prof && Array.isArray(prof.keys) && prof.keys.includes('louw_nida')) return true;
    const hay = normalizeAsciiMeta(`${mod.abbr || ''} ${mod.title || ''} ${mod.fileName || ''}`);
    return /louw|nida/.test(hay);
  }
  if (effectiveHint === 'morph') {
    const prof = getModuleProfile(mod);
    if (prof && Array.isArray(prof.keys) && prof.keys.includes('morph')) return true;
    const hay = normalizeAsciiMeta(`${mod.abbr || ''} ${mod.title || ''} ${mod.fileName || ''}`);
    return /morph|morf|robinson|rmac|pars|gram/.test(hay);
  }
  return true;
}

function ensureExegesisMaculaVerseStyles() {
  if (typeof document === 'undefined') return;
  if (document.getElementById('exg-macula-verse-styles')) return;
  const st = document.createElement('style');
  st.id = 'exg-macula-verse-styles';
  st.textContent = `
    .exg-verse-item .verse-num.has-macula {
      cursor: pointer;
      text-decoration: underline dotted rgba(39, 76, 119, 0.45);
      text-underline-offset: 2px;
    }
  `;
  document.head.appendChild(st);
}

async function hydrateReplicaImages(rootEl, modulePath) {
  if (!rootEl || !modulePath) return;
  const imgs = Array.from(rootEl.querySelectorAll('img[data-dct-img-src]'));
  for (const img of imgs) {
    const rawSrc = img.getAttribute('data-dct-img-src') || '';
    const fallbackUrl = img.getAttribute('data-dct-img-fallback') || '';
    try {
      const res = await resolveDictionaryImageUrl(modulePath, rawSrc, { fallbackUrl });
      const url = typeof res === 'string' ? res : (res && res.url ? res.url : '');
      if (url) {
        img.classList.remove('is-loading');
        img.src = url;
      }
    } catch (err) {
      // ignora imagem indisponível
    }
  }
}

// ============================================================================
// 1. RÉPLICA DE BÍBLIA NA EXEGESE
// ============================================================================

export function mountExegesisBibleReplica({
  containerEl,
  state,
  onStateChange = () => {},
  onOpenCatalog = () => {},
  onOpenDictTerm = () => {},
  onSyncPassageToCommentary = () => {},
  onNotesUpdated = () => {},
  onOpenVerseNotesList = () => {},
  onToast = () => {}
} = {}) {
  if (!containerEl) return { refresh() {}, destroy() {} };

  ensureMaculaPanelStyles();
  ensureOriginalSourceBadgesStyles();
  ensureExegesisMaculaVerseStyles();

  let destroyed = false;
  let seq = 0;
  let availBooks = [];
  let availChapters = [];
  let verses = [];
  let selectedVerse = Number(state.verse) || 0;
  let chapterNotesState = { bookNotes: [], chapterNotes: [], byVerse: new Map() };
  let chapterOrigSummary = null;

  function resolveBibleMod() {
    const list = store.getBibles();
    if (!list.length) return null;
    if (state.biblePath) {
      const found = list.find((m) => m.path === state.biblePath);
      if (found) return found;
    }
    const fallback = store.getActiveBible() || list[0];
    if (fallback) state.biblePath = fallback.path;
    return fallback;
  }

  function openMaculaInExegesis(vNum, opts = {}) {
    const cfg = typeof opts === 'string' ? { initialTab: opts } : (opts || {});
    openMaculaVersePanel({
      book: state.book,
      chapter: state.chapter,
      verse: Number(vNum) || 1,
      initialTab: cfg.initialTab || 'interlinear',
      initialSourceId: cfg.initialSourceId || 'clear_bible',
      initialSubTab: cfg.initialSubTab || '',
      initialRecension: cfg.initialRecension || '',
      focusSection: cfg.focusSection || '',
      onLookupDictionary: (term, lookupOpts) => {
        onOpenDictTerm(term, (lookupOpts && lookupOpts.moduleHint) || '');
      },
      onNavigateVerse: (parsed) => {
        if (!parsed || !parsed.book) return;
        state.book = Number(parsed.book) || state.book;
        state.chapter = Number(parsed.chapter) || 1;
        state.verse = Number(parsed.verse) || 1;
        selectedVerse = state.verse;
        render({ scrollToVerse: state.verse });
      },
      onAskAiWithGrounding: (prompt) => {
        window.dispatchEvent(new CustomEvent('app:open-gemini-with-prompt', { detail: { prompt } }));
      },
      onOpenInboxSetup: () => {
        window.dispatchEvent(new CustomEvent('app:open-download-inbox', { detail: {} }));
      }
    });
  }

  async function render({ scrollToVerse = 0, preserveScroll = false } = {}) {
    if (destroyed) return;
    const mySeq = ++seq;
    const prevScroll = preserveScroll
      ? (containerEl.querySelector('.exg-rep-scroll')?.scrollTop || 0)
      : 0;

    const mod = resolveBibleMod();
    if (!mod) {
      containerEl.innerHTML = '<div class="exg-empty-box">Nenhuma Bíblia instalada. Adicione fontes em Configurações → Fontes.</div>';
      return;
    }

    const adapter = getAdapterForModule(mod);
    if (!adapter) {
      containerEl.innerHTML = '<div class="exg-empty-box">Formato de Bíblia não suportado.</div>';
      return;
    }

    try {
      availBooks = store.getCachedBooks(mod.path) || await adapter.getAvailableBooks(mod.path);
      if (availBooks.length) store.setCachedBooks(mod.path, availBooks);
      if (destroyed || mySeq !== seq) return;

      if (!availBooks.length) {
        containerEl.innerHTML = '<div class="exg-empty-box">Esta Bíblia não possui livros legíveis.</div>';
        return;
      }

      if (!availBooks.includes(state.book)) {
        state.book = availBooks[0];
        state.chapter = 1;
        state.verse = 1;
      }

      availChapters = store.getCachedChapters(mod.path, state.book) || await adapter.getChaptersForBook(mod.path, state.book);
      if (availChapters.length) store.setCachedChapters(mod.path, state.book, availChapters);
      if (destroyed || mySeq !== seq) return;

      if (!availChapters.includes(state.chapter)) {
        state.chapter = availChapters[0] || 1;
        state.verse = 1;
      }

      const prefs = store.getPrefs();
      const [loadedVerses, notesInfo, origSummary] = await Promise.all([
        adapter.getChapterVerses(mod.path, state.book, state.chapter, {
          showStrongs: Boolean(prefs.showStrongs),
          showMorph: Boolean(prefs.showMorph),
          showLemma: prefs.showLemma !== false,
          showTranslit: prefs.showTranslit !== false,
          showGloss: prefs.showGloss !== false,
          showLexCodes: prefs.showLexCodes !== false,
          showFootnotes: prefs.showFootnotes !== false
        }),
        getNotesForBibleChapter(state.book, state.chapter).catch(() => ({ bookNotes: [], chapterNotes: [], byVerse: new Map() })),
        loadOriginalSourcesChapterSummary(state.book, state.chapter).catch(() => null)
      ]);

      if (destroyed || mySeq !== seq) return;

      verses = Array.isArray(loadedVerses) ? loadedVerses : [];
      chapterNotesState = notesInfo || { bookNotes: [], chapterNotes: [], byVerse: new Map() };
      chapterOrigSummary = (origSummary && origSummary.hasAnySource) ? origSummary : null;
      const hasOrigSources = Boolean(chapterOrigSummary && chapterOrigSummary.hasAnySource);

      const targetKeys = verses.map((v) => buildExegesisTargetKey({
        resourceKind: 'bible',
        modulePath: mod.path,
        book: v.book,
        chapter: v.chapter,
        verse: v.verse
      }));

      const [marksMap, editsMap] = await Promise.all([
        getMarksByTargetKeys(targetKeys),
        getReplicaEditsByTargetKeys(targetKeys)
      ]);
      if (destroyed || mySeq !== seq) return;

      const modLabel = getReplicaModuleLabel(mod, 'Bíblia');
      const bookIdx = availBooks.indexOf(state.book);
      const chapIdx = availChapters.indexOf(state.chapter);
      const canPrev = chapIdx > 0 || bookIdx > 0;
      const canNext = (chapIdx >= 0 && chapIdx + 1 < availChapters.length) || (bookIdx >= 0 && bookIdx + 1 < availBooks.length);

      const topNotesChips = [
        ...chapterNotesState.bookNotes.map((n) => (
          `<button type="button" class="exg-note-pill" data-exg-open-note="${escapeHtml(n.id)}" title="Nota do livro inteiro">Livro: ${escapeHtml(n.title)}</button>`
        )),
        ...chapterNotesState.chapterNotes.map((n) => (
          `<button type="button" class="exg-note-pill" data-exg-open-note="${escapeHtml(n.id)}" title="Nota do capítulo inteiro">Cap.: ${escapeHtml(n.title)}</button>`
        ))
      ].join('');

      const versesHtml = verses.map((v) => {
        const tk = buildExegesisTargetKey({
          resourceKind: 'bible',
          modulePath: mod.path,
          book: v.book,
          chapter: v.chapter,
          verse: v.verse
        });
        const customEdit = editsMap.get(tk);
        const bodyHtml = customEdit ? formatCustomTextHtml(customEdit.customText) : v.html;
        const vNotes = chapterNotesState.byVerse.get(v.verse) || [];
        const noteBtnHtml = buildVerseExegesisNoteBtnHtml(v.verse, vNotes);
        const isSel = selectedVerse === v.verse;

        let origBadgesHtml = '';
        let verseHasOrig = false;
        if (hasOrigSources) {
          const rawPills = buildVerseOriginalSourcePillsHtml(chapterOrigSummary, v.verse);
          if (rawPills) {
            verseHasOrig = true;
            origBadgesHtml = `<span data-exg-skip-markup="1">${rawPills}</span>`;
          }
        }

        const headingHtml = Array.isArray(v.headings) && v.headings.length
          ? v.headings.map((h) => `<h2 class="section-heading">${escapeHtml(h)}</h2>`).join('')
          : '';

        const verseNumTitle = verseHasOrig
          ? ' title="Toque no número para abrir o Texto Original"'
          : '';

        return (
          headingHtml +
          `<div class="verse-item exg-verse-item${isSel ? ' is-selected' : ''}" data-book="${v.book}" data-chapter="${v.chapter}" data-verse="${v.verse}">` +
            `<span class="verse-num${verseHasOrig ? ' has-macula' : ''}"${verseNumTitle}>${v.verse}</span>` +
            `<span class="verse-text exg-markup-root" ` +
              `data-exg-target-key="${escapeHtml(tk)}" ` +
              `data-exg-kind="bible" ` +
              `data-exg-mod-path="${escapeHtml(mod.path)}" ` +
              `data-exg-mod-label="${escapeHtml(modLabel)}" ` +
              `data-exg-book="${v.book}" ` +
              `data-exg-chapter="${v.chapter}" ` +
              `data-exg-verse="${v.verse}">${bodyHtml}</span>` +
            (customEdit ? '<span class="exg-replica-edit-badge" data-exg-skip-markup="1" data-exg-edit-verse="' + v.verse + '" title="Editado somente na Exegese">Editado</span>' : '') +
            origBadgesHtml +
            noteBtnHtml +
            (isSel ? `
              <div class="exg-verse-quickbar" data-exg-skip-markup="1">
                <button type="button" class="vs-chip-btn is-active" data-exg-macula-verse="${v.verse}">Texto Original</button>
                <button type="button" class="vs-chip-btn" data-exg-add-vnote="${v.verse}">+ Nota neste versículo</button>
                <button type="button" class="vs-chip-btn" data-exg-edit-verse="${v.verse}">${customEdit ? 'Editar / Restaurar' : 'Editar texto'}</button>
                <button type="button" class="vs-chip-btn" data-exg-open-cmt-verse="${v.verse}">Comentário aqui</button>
              </div>
            ` : '') +
          '</div>'
        );
      }).join('');

      containerEl.innerHTML = `
        <div class="exg-rep-toolbar">
          <div class="exg-rep-nav-row">
            <button type="button" class="vs-chip-btn" id="exg-b-prev" ${canPrev ? '' : 'disabled'} aria-label="Capítulo anterior">&lsaquo;</button>
            <select class="exg-rep-sel" id="exg-b-book" aria-label="Livro">
              ${availBooks.map((b) => `<option value="${b}"${b === state.book ? ' selected' : ''}>${escapeHtml(getBookName(b))}</option>`).join('')}
            </select>
            <select class="exg-rep-sel exg-rep-sel--num" id="exg-b-chap" aria-label="Capítulo">
              ${availChapters.map((c) => `<option value="${c}"${c === state.chapter ? ' selected' : ''}>${c}</option>`).join('')}
            </select>
            <button type="button" class="vs-chip-btn" id="exg-b-next" ${canNext ? '' : 'disabled'} aria-label="Próximo capítulo">&rsaquo;</button>
          </div>

          <div class="exg-rep-nav-row">
            <button type="button" class="vs-chip-btn is-active exg-rep-mod-btn" id="exg-b-mod" title="Trocar Bíblia (filtrando por etiquetas como Transliteração)">
              ${escapeHtml(modLabel)} &#9662;
            </button>
            <button type="button" class="vs-chip-btn" id="exg-b-note-chap" title="Criar nota vinculada ao capítulo inteiro">+ Nota Cap.</button>
            <button type="button" class="vs-chip-btn" id="exg-b-note-book" title="Criar nota vinculada ao livro inteiro">+ Nota Livro</button>
          </div>
        </div>

        <div class="exg-rep-scroll exg-reader-surface">
          <header class="chapter-header" style="margin-bottom:10px;">
            <h1 class="chapter-title">${escapeHtml(getBookName(state.book))} ${state.chapter}</h1>
          </header>
          ${topNotesChips ? `<div class="exg-top-notes-bar">${topNotesChips}</div>` : ''}
          <div class="verse-list" id="exg-b-verses">${versesHtml}</div>
        </div>
      `;

      containerEl.querySelectorAll('.verse-text.exg-markup-root').forEach((el) => {
        const tk = el.getAttribute('data-exg-target-key') || '';
        const list = marksMap.get(tk);
        if (list && list.length) {
          applyExegesisMarksToElement(el, list);
        }
      });

      bindEvents(mod, modLabel);

      const scrollEl = containerEl.querySelector('.exg-rep-scroll');
      if (scrollToVerse > 0) {
        const targetEl = containerEl.querySelector(`.verse-item[data-verse="${scrollToVerse}"]`);
        if (targetEl) targetEl.scrollIntoView({ behavior: 'auto', block: 'center' });
      } else if (preserveScroll && scrollEl) {
        scrollEl.scrollTop = prevScroll;
      }

      onStateChange({ book: state.book, chapter: state.chapter, verse: state.verse, biblePath: mod.path });
    } catch (err) {
      if (destroyed || mySeq !== seq) return;
      containerEl.innerHTML = `<div class="exg-empty-box">Erro ao abrir Bíblia na réplica: ${escapeHtml((err && err.message) || err)}</div>`;
    }
  }

  function stepChap(delta) {
    const bIdx = availBooks.indexOf(state.book);
    const cIdx = availChapters.indexOf(state.chapter);
    if (delta > 0) {
      if (cIdx >= 0 && cIdx + 1 < availChapters.length) {
        state.chapter = availChapters[cIdx + 1];
        state.verse = 1;
        selectedVerse = 0;
        render();
      } else if (bIdx >= 0 && bIdx + 1 < availBooks.length) {
        state.book = availBooks[bIdx + 1];
        state.chapter = 1;
        state.verse = 1;
        selectedVerse = 0;
        render();
      }
    } else if (delta < 0) {
      if (cIdx > 0) {
        state.chapter = availChapters[cIdx - 1];
        state.verse = 1;
        selectedVerse = 0;
        render();
      } else if (bIdx > 0) {
        state.book = availBooks[bIdx - 1];
        state.chapter = 999;
        state.verse = 1;
        selectedVerse = 0;
        render();
      }
    }
  }

  function bindEvents(mod, modLabel) {
    containerEl.querySelector('#exg-b-prev')?.addEventListener('click', () => stepChap(-1));
    containerEl.querySelector('#exg-b-next')?.addEventListener('click', () => stepChap(1));

    containerEl.querySelector('#exg-b-book')?.addEventListener('change', (ev) => {
      state.book = Number(ev.target.value) || 1;
      state.chapter = 1;
      state.verse = 1;
      selectedVerse = 0;
      render();
    });

    containerEl.querySelector('#exg-b-chap')?.addEventListener('change', (ev) => {
      state.chapter = Number(ev.target.value) || 1;
      state.verse = 1;
      selectedVerse = 0;
      render();
    });

    containerEl.querySelector('#exg-b-mod')?.addEventListener('click', () => {
      openExegesisModulePicker({
        kind: 'bible',
        currentPath: mod.path,
        onSelect: (nextPath) => {
          state.biblePath = nextPath;
          render({ preserveScroll: true });
        },
        onOpenCatalog
      });
    });

    containerEl.querySelector('#exg-b-note-chap')?.addEventListener('click', () => {
      openExegesisNoteEditor({
        initialAnchor: {
          type: 'chapter',
          resourceKind: 'bible',
          book: state.book,
          chapter: state.chapter,
          label: `${getBookName(state.book)} ${state.chapter} (Capítulo)`
        },
        contextHints: { activeResource: 'bible', book: state.book, chapter: state.chapter, verse: state.verse },
        onSaved: () => { onNotesUpdated(); render({ preserveScroll: true }); },
        onDeleted: () => { onNotesUpdated(); render({ preserveScroll: true }); },
        onToast
      });
    });

    containerEl.querySelector('#exg-b-note-book')?.addEventListener('click', () => {
      openExegesisNoteEditor({
        initialAnchor: {
          type: 'book',
          resourceKind: 'bible',
          book: state.book,
          label: `${getBookName(state.book)} (Livro)`
        },
        contextHints: { activeResource: 'bible', book: state.book, chapter: state.chapter, verse: state.verse },
        onSaved: () => { onNotesUpdated(); render({ preserveScroll: true }); },
        onDeleted: () => { onNotesUpdated(); render({ preserveScroll: true }); },
        onToast
      });
    });

    containerEl.querySelectorAll('[data-exg-open-note]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const nid = btn.getAttribute('data-exg-open-note');
        const note = [...chapterNotesState.bookNotes, ...chapterNotesState.chapterNotes].find((n) => n.id === nid);
        if (note) {
          openExegesisNoteEditor({
            note,
            contextHints: { activeResource: 'bible', book: state.book, chapter: state.chapter, verse: state.verse },
            onSaved: () => { onNotesUpdated(); render({ preserveScroll: true }); },
            onDeleted: () => { onNotesUpdated(); render({ preserveScroll: true }); },
            onToast
          });
        }
      });
    });

    const listEl = containerEl.querySelector('#exg-b-verses');
    listEl?.addEventListener('click', (ev) => {
      // Etiqueta unificada por fonte (Clear-Bible, Septuaginta, STEPBible e futuros bancos)
      const origSrcPill = ev.target.closest('[data-orig-src-pill]');
      if (origSrcPill) {
        ev.stopPropagation();
        const vNum = Number(origSrcPill.getAttribute('data-orig-verse')) || 1;
        const sourceId = origSrcPill.getAttribute('data-orig-source-id') || 'clear_bible';
        const sourceEntry = chapterOrigSummary
          ? chapterOrigSummary.getSourceEntryForVerse(vNum, sourceId)
          : null;
        if (sourceEntry) {
          openOriginalSourceResourcePicker({
            book: state.book,
            chapter: state.chapter,
            verse: vNum,
            sourceEntry,
            onSelectResource: (chosen) => {
              if (!chosen) return;
              openMaculaInExegesis(vNum, {
                initialSourceId: chosen.sourceId || sourceId || 'clear_bible',
                initialTab: chosen.tab || 'interlinear',
                initialSubTab: chosen.subTab || '',
                initialRecension: chosen.recension || '',
                focusSection: chosen.focusSection || ''
              });
            }
          });
        } else {
          openMaculaInExegesis(vNum, { initialSourceId: sourceId });
        }
        return;
      }

      // Botão Texto Original na barra rápida do versículo selecionado
      const maculaQuickBtn = ev.target.closest('[data-exg-macula-verse]');
      if (maculaQuickBtn) {
        ev.stopPropagation();
        const vNum = Number(maculaQuickBtn.getAttribute('data-exg-macula-verse')) || 1;
        openMaculaInExegesis(vNum, { initialTab: 'interlinear' });
        return;
      }

      // Compatibilidade com selos legados se houver
      const maculaPillBtn = ev.target.closest('[data-macula-verse]');
      if (maculaPillBtn) {
        ev.stopPropagation();
        const vNum = Number(maculaPillBtn.getAttribute('data-macula-verse')) || 1;
        const tab = maculaPillBtn.getAttribute('data-macula-tab') || 'interlinear';
        openMaculaInExegesis(vNum, { initialTab: tab });
        return;
      }

      // Toque direto no número do versículo quando há fontes do Texto Original disponíveis
      const verseNumMacula = ev.target.closest('.verse-num.has-macula');
      if (verseNumMacula && chapterOrigSummary && chapterOrigSummary.hasAnySource) {
        const parentVerse = verseNumMacula.closest('.exg-verse-item');
        const vNum = Number(parentVerse && parentVerse.getAttribute('data-verse')) || 0;
        if (vNum > 0) {
          ev.stopPropagation();
          openMaculaInExegesis(vNum, { initialTab: 'interlinear' });
          return;
        }
      }

      const noteBadge = ev.target.closest('.verse-note-btn[data-exg-note-verse]');
      if (noteBadge) {
        ev.stopPropagation();
        const vNum = Number(noteBadge.getAttribute('data-exg-note-verse'));
        const list = chapterNotesState.byVerse.get(vNum) || [];
        if (list.length === 1) {
          openExegesisNoteEditor({
            note: list[0],
            contextHints: { activeResource: 'bible', book: state.book, chapter: state.chapter, verse: vNum },
            onSaved: () => { onNotesUpdated(); render({ preserveScroll: true }); },
            onDeleted: () => { onNotesUpdated(); render({ preserveScroll: true }); },
            onToast
          });
        } else if (list.length > 1) {
          onOpenVerseNotesList(vNum, list);
        }
        return;
      }

      const addVNoteBtn = ev.target.closest('[data-exg-add-vnote]');
      if (addVNoteBtn) {
        ev.stopPropagation();
        const vNum = Number(addVNoteBtn.getAttribute('data-exg-add-vnote'));
        openExegesisNoteEditor({
          initialAnchor: {
            type: 'verse',
            resourceKind: 'bible',
            book: state.book,
            chapter: state.chapter,
            verse: vNum,
            label: formatReference(state.book, state.chapter, vNum)
          },
          contextHints: { activeResource: 'bible', book: state.book, chapter: state.chapter, verse: vNum },
          onSaved: () => { onNotesUpdated(); render({ preserveScroll: true }); },
          onDeleted: () => { onNotesUpdated(); render({ preserveScroll: true }); },
          onToast
        });
        return;
      }

      const editVBtn = ev.target.closest('[data-exg-edit-verse]');
      if (editVBtn) {
        ev.stopPropagation();
        const vNum = Number(editVBtn.getAttribute('data-exg-edit-verse'));
        const vObj = verses.find((x) => x.verse === vNum);
        if (!vObj) return;
        const tk = buildExegesisTargetKey({
          resourceKind: 'bible',
          modulePath: mod.path,
          book: vObj.book,
          chapter: vObj.chapter,
          verse: vObj.verse
        });
        openExegesisReplicaTextEditor({
          targetKey: tk,
          resourceKind: 'bible',
          modulePath: mod.path,
          label: `${formatReference(vObj.book, vObj.chapter, vObj.verse)} (${modLabel})`,
          originalPlainText: htmlToPlainEditable(vObj.html),
          onSaved: () => render({ preserveScroll: true }),
          onToast
        });
        return;
      }

      const openCmtBtn = ev.target.closest('[data-exg-open-cmt-verse]');
      if (openCmtBtn) {
        ev.stopPropagation();
        const vNum = Number(openCmtBtn.getAttribute('data-exg-open-cmt-verse'));
        state.verse = vNum;
        onSyncPassageToCommentary(state.book, state.chapter, vNum);
        return;
      }

      const strongEl = ev.target.closest('[data-strong]');
      if (strongEl && strongEl.dataset.strong) {
        ev.stopPropagation();
        onOpenDictTerm(strongEl.dataset.strong, 'strong');
        return;
      }
      const morphEl = ev.target.closest('[data-morph]');
      if (morphEl && morphEl.dataset.morph) {
        ev.stopPropagation();
        onOpenDictTerm(morphEl.dataset.morph, 'morph');
        return;
      }
      const lemmaEl = ev.target.closest('[data-lemma-lookup]');
      if (lemmaEl && lemmaEl.dataset.lemmaLookup) {
        ev.stopPropagation();
        onOpenDictTerm(lemmaEl.dataset.lemmaLookup, '');
        return;
      }
      const lnEl = ev.target.closest('[data-ln]');
      if (lnEl && lnEl.dataset.ln) {
        ev.stopPropagation();
        onOpenDictTerm(String(lnEl.dataset.ln).split(',')[0].trim(), 'louw');
        return;
      }

      const sel = window.getSelection && window.getSelection();
      if (sel && !sel.isCollapsed && String(sel.toString() || '').trim()) return;
      if (ev.target.closest('.exg-mk[data-mk-ids]')) return;

      const verseEl = ev.target.closest('.exg-verse-item');
      if (!verseEl) return;
      const vNum = Number(verseEl.getAttribute('data-verse'));
      selectedVerse = selectedVerse === vNum ? 0 : vNum;
      if (selectedVerse > 0) state.verse = selectedVerse;
      render({ preserveScroll: true });
    });
  }

  render({ scrollToVerse: state.verse || 0 });

  return {
    refresh: (opts = {}) => render({ preserveScroll: true, ...opts }),
    navigateTo(book, chapter, verse = 1) {
      state.book = Number(book) || state.book;
      state.chapter = Number(chapter) || 1;
      state.verse = Number(verse) || 1;
      selectedVerse = state.verse;
      render({ scrollToVerse: state.verse });
    },
    destroy() {
      destroyed = true;
      containerEl.innerHTML = '';
    }
  };
}

// ============================================================================
// 2. RÉPLICA DE COMENTÁRIO NA EXEGESE
// ============================================================================

export function mountExegesisCommentaryReplica({
  containerEl,
  state,
  onStateChange = () => {},
  onOpenCatalog = () => {},
  onNavigateBibleRef = () => {},
  onOpenDictTerm = () => {},
  onNotesUpdated = () => {},
  onToast = () => {}
} = {}) {
  if (!containerEl) return { refresh() {}, destroy() {} };
  ensureCompanionStyles();
  ensureMaculaPanelStyles();

  let destroyed = false;
  let seq = 0;
  let showingIntro = false;
  let explicitSection = null;
  let sections = [];
  let entries = [];
  let linkedNotes = [];

  function resolveCmtMod() {
    const list = store.getCommentaries();
    if (!list.length) return null;
    if (state.commentaryPath) {
      const found = list.find((m) => m.path === state.commentaryPath);
      if (found) return found;
    }
    const fallback = store.getActiveCommentary() || list[0];
    if (fallback) state.commentaryPath = fallback.path;
    return fallback;
  }

  async function render({ preserveScroll = false } = {}) {
    if (destroyed) return;
    const mySeq = ++seq;
    const prevScroll = preserveScroll
      ? (containerEl.querySelector('.exg-rep-scroll')?.scrollTop || 0)
      : 0;

    const mod = resolveCmtMod();
    if (!mod) {
      containerEl.innerHTML = '<div class="exg-empty-box">Nenhum comentário instalado. Adicione módulos .cmt.mybible em Configurações → Fontes.</div>';
      return;
    }

    const book = Number(state.book) || 1;
    const chapter = Number(state.chapter) || 1;
    const verse = Number(state.verse) || 1;

    try {
      const [entriesRaw, secs, hasIntro, ctxNotes] = await Promise.all([
        showingIntro
          ? myswordCommentaryAdapter.getBookIntro(mod.path, book).then((r) => (r ? [r] : []))
          : explicitSection
            ? myswordCommentaryAdapter.getSectionByRange(
                mod.path,
                explicitSection.book,
                explicitSection.chapter,
                explicitSection.fromVerse,
                explicitSection.toVerse
              )
            : myswordCommentaryAdapter.getEntriesForPassage(mod.path, book, chapter, verse),
        myswordCommentaryAdapter.getChapterSections(mod.path, book, chapter).catch(() => []),
        myswordCommentaryAdapter.hasBookIntro(mod.path, book).catch(() => false),
        getNotesForContext({
          resourceKind: 'commentary',
          modulePath: mod.path,
          book,
          chapter,
          verse
        }).catch(() => [])
      ]);

      if (destroyed || mySeq !== seq) return;

      entries = Array.isArray(entriesRaw) ? entriesRaw : [];
      sections = Array.isArray(secs) ? secs : [];
      linkedNotes = Array.isArray(ctxNotes) ? ctxNotes : [];

      const modLabel = getReplicaModuleLabel(mod, 'Comentário');
      const targetKeys = entries.map((e, idx) => buildExegesisTargetKey({
        resourceKind: 'commentary',
        modulePath: mod.path,
        book: e.book || book,
        chapter: e.chapter || chapter,
        verse: e.fromVerse || verse,
        sectionKey: showingIntro ? `${book}:0:0` : `${e.book || book}:${e.chapter || chapter}:${e.fromVerse || 0}-${e.toVerse || 0}#${idx}`
      }));

      const [marksMap, editsMap] = await Promise.all([
        getMarksByTargetKeys(targetKeys),
        getReplicaEditsByTargetKeys(targetKeys)
      ]);
      if (destroyed || mySeq !== seq) return;

      const sectionsHtml = sections.length
        ? `<div class="cmt-sections-strip" style="margin-bottom:8px;">${sections.map((s, idx) => `
            <button type="button" class="cmt-section-chip" data-exg-cmt-sec="${idx}">${escapeHtml(s.shortLabel)}</button>
          `).join('')}</div>`
        : '';

      const notesChipsHtml = linkedNotes.length
        ? `<div class="exg-top-notes-bar">${linkedNotes.map((n) => `
            <button type="button" class="exg-note-pill" data-exg-cmt-note="${escapeHtml(n.id)}">Nota: ${escapeHtml(n.title)}</button>
          `).join('')}</div>`
        : '';

      const cardsHtml = entries.length
        ? entries.map((e, idx) => {
            const tk = targetKeys[idx];
            const customEdit = editsMap.get(tk);
            const bodyHtml = customEdit ? formatCustomTextHtml(customEdit.customText) : e.html;
            return `
              <section class="cmt-entry-card">
                <div class="cmt-entry-head">
                  <h2 class="cmt-entry-ref">${escapeHtml(e.label || formatReference(book, chapter, verse))}</h2>
                  <div class="vs-seg-row">
                    ${customEdit ? '<span class="exg-replica-edit-badge" data-exg-skip-markup="1">Editado</span>' : ''}
                    <button type="button" class="vs-chip-btn" data-exg-cmt-edit="${idx}">${customEdit ? 'Editar / Restaurar' : 'Editar texto'}</button>
                  </div>
                </div>
                <div class="cmt-entry-body exg-markup-root"
                  data-exg-target-key="${escapeHtml(tk)}"
                  data-exg-kind="commentary"
                  data-exg-mod-path="${escapeHtml(mod.path)}"
                  data-exg-mod-label="${escapeHtml(modLabel)}"
                  data-exg-book="${e.book || book}"
                  data-exg-chapter="${e.chapter || chapter}"
                  data-exg-verse="${e.fromVerse || verse}">${bodyHtml}</div>
              </section>
            `;
          }).join('')
        : `<div class="exg-empty-box"><strong>${escapeHtml(modLabel)}</strong> não tem comentário direto em ${escapeHtml(formatReference(book, chapter, verse))}. Use as seções acima ou troque o comentário pelo botão no topo.</div>`;

      containerEl.innerHTML = `
        <div class="exg-rep-toolbar">
          <div class="exg-rep-nav-row">
            <button type="button" class="vs-chip-btn is-active exg-rep-mod-btn" id="exg-c-mod" title="Trocar comentário (filtrando por etiquetas)">
              ${escapeHtml(modLabel)} &#9662;
            </button>
            <span class="exg-rep-ref-tag">${escapeHtml(formatReference(book, chapter, verse))}</span>
          </div>
          <div class="exg-rep-nav-row">
            <button type="button" class="vs-chip-btn" id="exg-c-macula" title="Abrir análise do Texto Original para esta passagem">Texto Original</button>
            ${hasIntro ? `<button type="button" class="vs-chip-btn${showingIntro ? ' is-active' : ''}" id="exg-c-intro">Intro</button>` : ''}
            <button type="button" class="vs-chip-btn" id="exg-c-note">+ Nota</button>
          </div>
        </div>

        <div class="exg-rep-scroll exg-reader-surface">
          ${notesChipsHtml}
          ${sectionsHtml}
          <div id="exg-c-body">${cardsHtml}</div>
        </div>
      `;

      containerEl.querySelectorAll('.cmt-entry-body.exg-markup-root').forEach((el) => {
        const tk = el.getAttribute('data-exg-target-key') || '';
        const list = marksMap.get(tk);
        if (list && list.length) applyExegesisMarksToElement(el, list);
        hydrateReplicaImages(el, mod.path);
      });

      const scrollEl = containerEl.querySelector('.exg-rep-scroll');
      if (preserveScroll && scrollEl) scrollEl.scrollTop = prevScroll;

      bindCmtEvents(mod, modLabel, targetKeys, book, chapter, verse);
      onStateChange({ commentaryPath: mod.path });
    } catch (err) {
      if (destroyed || mySeq !== seq) return;
      containerEl.innerHTML = `<div class="exg-empty-box">Erro ao ler comentário na réplica: ${escapeHtml((err && err.message) || err)}</div>`;
    }
  }

  function bindCmtEvents(mod, modLabel, targetKeys, book, chapter, verse) {
    containerEl.querySelector('#exg-c-mod')?.addEventListener('click', () => {
      openExegesisModulePicker({
        kind: 'commentary',
        currentPath: mod.path,
        onSelect: (nextPath) => {
          state.commentaryPath = nextPath;
          showingIntro = false;
          explicitSection = null;
          render();
        },
        onOpenCatalog
      });
    });

    containerEl.querySelector('#exg-c-macula')?.addEventListener('click', () => {
      openMaculaVersePanel({
        book,
        chapter,
        verse,
        initialTab: 'interlinear',
        onLookupDictionary: (term, opts) => {
          onOpenDictTerm(term, (opts && opts.moduleHint) || '');
        },
        onNavigateVerse: (parsed) => {
          if (parsed && parsed.book) onNavigateBibleRef(parsed);
        },
        onAskAiWithGrounding: (prompt) => {
          window.dispatchEvent(new CustomEvent('app:open-gemini-with-prompt', { detail: { prompt } }));
        },
        onOpenInboxSetup: () => {
          window.dispatchEvent(new CustomEvent('app:open-download-inbox', { detail: {} }));
        }
      });
    });

    containerEl.querySelector('#exg-c-intro')?.addEventListener('click', () => {
      showingIntro = !showingIntro;
      explicitSection = null;
      render();
    });

    containerEl.querySelector('#exg-c-note')?.addEventListener('click', () => {
      openExegesisNoteEditor({
        initialAnchor: {
          type: 'commentary',
          resourceKind: 'commentary',
          modulePath: mod.path,
          moduleLabel: modLabel,
          book,
          chapter,
          verse,
          label: `Com: ${formatReference(book, chapter, verse)} (${modLabel})`
        },
        contextHints: {
          activeResource: 'commentary',
          commentaryPath: mod.path,
          commentaryLabel: modLabel,
          book,
          chapter,
          verse
        },
        onSaved: () => { onNotesUpdated(); render({ preserveScroll: true }); },
        onDeleted: () => { onNotesUpdated(); render({ preserveScroll: true }); },
        onToast
      });
    });

    containerEl.querySelectorAll('[data-exg-cmt-sec]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const sec = sections[Number(btn.getAttribute('data-exg-cmt-sec'))];
        if (!sec) return;
        showingIntro = false;
        explicitSection = { book: sec.book, chapter: sec.chapter, fromVerse: sec.fromVerse, toVerse: sec.toVerse };
        render();
      });
    });

    containerEl.querySelectorAll('[data-exg-cmt-note]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const note = linkedNotes.find((n) => n.id === btn.getAttribute('data-exg-cmt-note'));
        if (note) {
          openExegesisNoteEditor({
            note,
            contextHints: { activeResource: 'commentary', commentaryPath: mod.path, commentaryLabel: modLabel, book, chapter, verse },
            onSaved: () => { onNotesUpdated(); render({ preserveScroll: true }); },
            onDeleted: () => { onNotesUpdated(); render({ preserveScroll: true }); },
            onToast
          });
        }
      });
    });

    containerEl.querySelector('#exg-c-body')?.addEventListener('click', (ev) => {
      const editBtn = ev.target.closest('[data-exg-cmt-edit]');
      if (editBtn) {
        const idx = Number(editBtn.getAttribute('data-exg-cmt-edit'));
        const eObj = entries[idx];
        const tk = targetKeys[idx];
        if (!eObj || !tk) return;
        openExegesisReplicaTextEditor({
          targetKey: tk,
          resourceKind: 'commentary',
          modulePath: mod.path,
          label: `${eObj.label || formatReference(book, chapter, verse)} — ${modLabel}`,
          originalPlainText: htmlToPlainEditable(eObj.html),
          onSaved: () => render({ preserveScroll: true }),
          onToast
        });
        return;
      }

      const bibleLink = ev.target.closest('[data-bible-ref]');
      if (bibleLink) {
        ev.preventDefault();
        const raw = bibleLink.getAttribute('data-bible-ref') || bibleLink.textContent || '';
        const parsed = parseBibleReference(raw, { allowChapterOnly: true });
        if (parsed) onNavigateBibleRef(parsed);
        return;
      }

      const dctLink = ev.target.closest('[data-dct-lookup]');
      if (dctLink) {
        ev.preventDefault();
        const term = (dctLink.getAttribute('data-dct-lookup') || '').trim();
        if (term) onOpenDictTerm(term, dctLink.getAttribute('data-dct-module') || '');
      }
    });
  }

  render();

  return {
    refresh: (opts = {}) => {
      explicitSection = null;
      showingIntro = false;
      return render({ preserveScroll: true, ...opts });
    },
    destroy() {
      destroyed = true;
      containerEl.innerHTML = '';
    }
  };
}

// ============================================================================
// 3. RÉPLICA DE DICIONÁRIO NA EXEGESE (ROTEAMENTO STRONG/LÉXICO + LISTA DE TERMOS)
// ============================================================================

async function fetchDictionaryTermsList(mod, { query = '', limit = DICT_TERMS_PAGE_SIZE, offset = 0 } = {}) {
  if (!mod || !mod.path) return [];
  const cleanQ = String(query || '').trim();
  const safeLimit = Math.max(20, Math.min(250, Number(limit) || DICT_TERMS_PAGE_SIZE));
  const safeOffset = Math.max(0, Number(offset) || 0);

  try {
    const upperQ = cleanQ.toUpperCase();
    const sql = cleanQ
      ? 'SELECT word FROM dictionary WHERE UPPER(TRIM(word)) LIKE ? ORDER BY CASE WHEN UPPER(TRIM(word)) LIKE ? THEN 0 ELSE 1 END, LENGTH(word) ASC, UPPER(TRIM(word)) ASC, word ASC LIMIT ? OFFSET ?'
      : 'SELECT word FROM dictionary ORDER BY UPPER(TRIM(word)) ASC, word ASC LIMIT ? OFFSET ?';
    const params = cleanQ
      ? [`%${upperQ}%`, `${upperQ}%`, safeLimit, safeOffset]
      : [safeLimit, safeOffset];
    const rows = extractRows(await nativeBridge.queryModule(mod.path, sql, params));
    if (rows.length > 0 || safeOffset > 0) {
      return rows.map((r) => String(r.word || r.WORD || '').trim()).filter(Boolean);
    }
  } catch (err) {
    // Segue para fallback do adaptador caso a tabela tenha estrutura diferente
  }

  if (!isInternalDict(mod) && safeOffset === 0) {
    try {
      const items = await myswordDictionaryAdapter.searchEntries(mod.path, cleanQ || 'a', { limit: safeLimit });
      return (Array.isArray(items) ? items : [])
        .map((it) => (typeof it === 'string' ? it : String((it && it.word) || '')).trim())
        .filter(Boolean);
    } catch (err) {
      return [];
    }
  }

  return [];
}

function openExegesisDictTermsModal({
  mod,
  modLabel = 'Dicionário',
  currentWord = '',
  onSelectWord = () => {}
} = {}) {
  if (!mod || !mod.path) return;

  let query = '';
  let items = [];
  let offset = 0;
  let hasMore = false;
  let loading = false;
  let filterTimer = null;
  let closed = false;

  const backdrop = document.createElement('div');
  backdrop.className = 'exg-note-backdrop';
  backdrop.setAttribute('data-bref-skip', '1');
  backdrop.setAttribute('data-ai-no-translate', '1');
  backdrop.setAttribute('role', 'dialog');
  backdrop.setAttribute('aria-modal', 'true');
  backdrop.setAttribute('aria-label', `Termos — ${modLabel}`);

  backdrop.innerHTML = `
    <div class="exg-note-sheet">
      <div class="exg-note-head">
        <div>
          <h3 class="exg-note-title">Termos — ${escapeHtml(modLabel)}</h3>
          <div class="exg-mod-sub">Toque em um verbete da lista para abrir na Exegese</div>
        </div>
        <button type="button" class="vs-chip-btn" id="exg-dt-close">&times;</button>
      </div>

      <div class="exg-note-body" style="gap:10px;">
        <input type="search" class="exg-inp" id="exg-dt-filter" placeholder="Filtrar lista de termos (opcional)..." autocomplete="off" />
        <div class="exg-pk-list" id="exg-dt-list">
          <div class="exg-empty-box">Carregando lista de termos...</div>
        </div>
      </div>

      <div class="exg-note-foot">
        <span class="exg-mod-sub" id="exg-dt-count"></span>
        <button type="button" class="vs-chip-btn" id="exg-dt-cancel">Fechar</button>
      </div>
    </div>
  `;

  document.body.appendChild(backdrop);

  const listEl = backdrop.querySelector('#exg-dt-list');
  const filterInp = backdrop.querySelector('#exg-dt-filter');
  const countEl = backdrop.querySelector('#exg-dt-count');

  function close() {
    if (closed) return;
    closed = true;
    if (filterTimer) window.clearTimeout(filterTimer);
    window.removeEventListener('keydown', onKeyDown);
    backdrop.remove();
  }

  const onKeyDown = (ev) => {
    if (ev.key === 'Escape') close();
  };
  window.addEventListener('keydown', onKeyDown);

  function renderList() {
    if (closed || !listEl) return;
    if (countEl) {
      countEl.textContent = items.length ? `${items.length} termo(s) listado(s)` : '';
    }
    if (loading && !items.length) {
      listEl.innerHTML = '<div class="exg-empty-box">Carregando lista de termos...</div>';
      return;
    }
    if (!items.length) {
      listEl.innerHTML = '<div class="exg-empty-box">Nenhum termo encontrado neste dicionário.</div>';
      return;
    }

    const curLow = String(currentWord || '').trim().toLowerCase();
    const rowsHtml = items.map((w) => {
      const isCur = curLow && w.toLowerCase() === curLow;
      return `
        <button type="button" class="exg-pk-item${isCur ? ' is-active' : ''}" data-exg-dt-word="${escapeHtml(w)}">
          <div class="exg-pk-item-head">
            <strong>${escapeHtml(w)}</strong>
            ${isCur ? '<span class="exg-cap-tag">Atual</span>' : ''}
          </div>
        </button>
      `;
    }).join('');

    const moreHtml = hasMore
      ? `<div style="display:flex;justify-content:center;padding:6px 0;">
           <button type="button" class="vs-chip-btn is-active" id="exg-dt-more" ${loading ? 'disabled' : ''}>
             ${loading ? 'Carregando...' : 'Carregar mais termos'}
           </button>
         </div>`
      : '';

    listEl.innerHTML = `${rowsHtml}${moreHtml}`;
  }

  async function loadTerms({ append = false } = {}) {
    if (closed || loading) return;
    loading = true;
    if (!append) {
      items = [];
      offset = 0;
    }
    renderList();

    try {
      const batch = await fetchDictionaryTermsList(mod, {
        query,
        limit: DICT_TERMS_PAGE_SIZE,
        offset
      });
      if (closed) return;
      items = append ? [...items, ...batch] : batch;
      offset = items.length;
      hasMore = batch.length >= DICT_TERMS_PAGE_SIZE;
    } finally {
      loading = false;
      renderList();
    }
  }

  backdrop.addEventListener('click', (ev) => {
    if (ev.target === backdrop) close();
  });
  backdrop.querySelector('#exg-dt-close')?.addEventListener('click', close);
  backdrop.querySelector('#exg-dt-cancel')?.addEventListener('click', close);

  filterInp?.addEventListener('input', () => {
    query = filterInp.value || '';
    if (filterTimer) window.clearTimeout(filterTimer);
    filterTimer = window.setTimeout(() => loadTerms({ append: false }), 200);
  });

  listEl?.addEventListener('click', (ev) => {
    if (ev.target.closest('#exg-dt-more')) {
      loadTerms({ append: true });
      return;
    }
    const btn = ev.target.closest('[data-exg-dt-word]');
    if (!btn) return;
    const chosen = btn.getAttribute('data-exg-dt-word') || '';
    if (!chosen) return;
    close();
    onSelectWord(chosen);
  });

  loadTerms({ append: false });
}

export function mountExegesisDictionaryReplica({
  containerEl,
  state,
  onStateChange = () => {},
  onOpenCatalog = () => {},
  onNavigateBibleRef = () => {},
  onNotesUpdated = () => {},
  onToast = () => {}
} = {}) {
  if (!containerEl) return { refresh() {}, openTerm() {}, destroy() {} };
  ensureCompanionStyles();

  let destroyed = false;
  let seq = 0;
  let currentEntry = null;
  let linkedNotes = [];

  function resolveDictMod() {
    const list = store.getDictionaries();
    if (!list.length) return null;
    if (state.dictPath) {
      const found = list.find((m) => m.path === state.dictPath);
      if (found) return found;
    }
    const fallback = store.getActiveDictionary() || list[0];
    if (fallback) state.dictPath = fallback.path;
    return fallback;
  }

  async function loadFirstOrAdjacentInModule(mod, curWord = '', delta = 0) {
    if (!mod || !mod.path) return null;

    if (isInternalDict(mod)) {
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

  async function tryLookupExactInSingleModule(modObj, cleanTerm, { isMorph = false, isStrong = false } = {}) {
    if (!modObj || !modObj.path || !cleanTerm) return null;

    if (isInternalDict(modObj)) {
      try {
        const up = cleanTerm.toUpperCase();
        const sql =
          'SELECT word, data FROM dictionary ' +
          'WHERE UPPER(TRIM(word)) = ? OR UPPER(TRIM(word)) LIKE ? ' +
          'ORDER BY CASE WHEN UPPER(TRIM(word)) = ? THEN 0 ELSE 1 END, LENGTH(word) ASC LIMIT 1';
        const rows = extractRows(await nativeBridge.queryModule(modObj.path, sql, [up, `${up}%`, up]));
        if (!rows.length) return null;
        return {
          word: String(rows[0].word || rows[0].WORD || cleanTerm).trim(),
          html: String(rows[0].data || rows[0].DATA || '').trim(),
          modulePath: modObj.path
        };
      } catch (err) {
        return null;
      }
    }

    if (isStrong && isNonStrongNumericDictionary(modObj)) {
      return null;
    }

    const strongMod = isStrongDictionaryModule(modObj);
    const termsToTry = isMorph ? expandMorphologyLookupCandidates(cleanTerm) : [cleanTerm];

    for (const candidateTerm of termsToTry) {
      try {
        const hit = await myswordDictionaryAdapter.getEntry(modObj.path, candidateTerm);
        if (hit) {
          const entryWord = String(hit.word || candidateTerm).trim();
          if (isStrong && !strongMod && /^\d+[a-z]?$/i.test(entryWord)) {
            continue;
          }
          return {
            ...hit,
            modulePath: modObj.path
          };
        }
      } catch (err) {
        break;
      }
    }
    return null;
  }

  async function render({
    term = '',
    moduleHint = '',
    delta = 0,
    strictCurrentMod = false,
    fallbackFirstIfMissing = false,
    preserveScroll = false
  } = {}) {
    if (destroyed) return;
    const mySeq = ++seq;
    const prevScroll = preserveScroll
      ? (containerEl.querySelector('.exg-rep-scroll')?.scrollTop || 0)
      : 0;

    const allDicts = store.getDictionaries();
    const mod = resolveDictMod();
    if (!mod) {
      containerEl.innerHTML = '<div class="exg-empty-box">Nenhum dicionário instalado. Adicione arquivos .dct.mybible em Configurações → Fontes.</div>';
      return;
    }

    const rawQuery = String(term || state.dictWord || '').trim();
    const rawHint = String(moduleHint || state.dictHint || '').trim().toLowerCase();
    state.dictHint = '';

    try {
      let entry = null;
      let notFoundTerm = '';

      if (delta !== 0) {
        entry = await loadFirstOrAdjacentInModule(mod, rawQuery, delta);
        if (destroyed || mySeq !== seq) return;
        if (!entry) {
          onToast(delta < 0 ? 'Já está no primeiro verbete.' : 'Já está no último verbete.');
          return;
        }
      } else if (!rawQuery) {
        entry = await loadFirstOrAdjacentInModule(mod, '', 0);
        if (destroyed || mySeq !== seq) return;
      } else {
        const detectedKind = detectLookupKind(rawQuery);
        const isStrong = rawHint === 'strong' || detectedKind === 'strong' || /^[GH]\s*0*\d+[a-z]?$/i.test(rawQuery);
        const isMorph = !isStrong && (rawHint === 'morph' || detectedKind === 'morph' || isAnyMorphCode(rawQuery));
        const isUgnt = isMorph && isUgntMorphCode(rawQuery);
        const effectiveHint = rawHint || (isStrong ? 'strong' : (isMorph ? 'morph' : (detectedKind === 'louwnida' ? 'louw' : '')));
        const cleanTerm = isUgnt
          ? rawQuery.replace(/^<WT/i, '').replace(/>$/i, '').replace(/·/g, '.').toUpperCase()
          : (isMorph ? rawQuery : (normalizeLookupTerm(rawQuery) || rawQuery));

        if (strictCurrentMod) {
          entry = await tryLookupExactInSingleModule(mod, cleanTerm, { isMorph, isStrong });
          if (destroyed || mySeq !== seq) return;

          if (!entry && fallbackFirstIfMissing) {
            onToast(`"${cleanTerm}" não existe em ${getReplicaModuleLabel(mod, 'Dicionário')}.`);
            entry = await loadFirstOrAdjacentInModule(mod, '', 0);
            if (destroyed || mySeq !== seq) return;
          } else if (!entry) {
            notFoundTerm = cleanTerm;
          }
        } else {
          const triedPaths = new Set();

          // 1. Dicionários Principais / Secundários configurados por categoria em Configurações Gerais
          const preferredPaths = getPreferredDictionaryPathsForLookup(allDicts, cleanTerm, {
            moduleHint: effectiveHint
          });
          for (const prefPath of preferredPaths) {
            if (destroyed || mySeq !== seq) return;
            if (triedPaths.has(prefPath)) continue;
            const prefMod = allDicts.find((m) => m.path === prefPath);
            if (!prefMod) continue;
            triedPaths.add(prefPath);

            const hit = await tryLookupExactInSingleModule(prefMod, cleanTerm, { isMorph, isStrong });
            if (destroyed || mySeq !== seq) return;
            if (hit) {
              state.dictPath = prefPath;
              entry = hit;
              break;
            }
          }

          // 2. Dicionário ativo na réplica (somente se compatível — impede Louw-Nida de interceptar Strong)
          if (!entry && !triedPaths.has(mod.path) && isDictCompatibleForQuery(mod, { isStrong, effectiveHint })) {
            triedPaths.add(mod.path);
            const hit = await tryLookupExactInSingleModule(mod, cleanTerm, { isMorph, isStrong });
            if (destroyed || mySeq !== seq) return;
            if (hit) {
              entry = hit;
            }
          }

          // 3. Varredura ranqueada nos demais dicionários (Strong primeiro para H/G, ignorando Louw-Nida/TWOT/GK)
          if (!entry) {
            const remainingExternal = allDicts.filter((d) => !isInternalDict(d) && !triedPaths.has(d.path));
            if (remainingExternal.length > 0) {
              const lookupRes = await lookupExactAcrossDictionaries(remainingExternal, cleanTerm, {
                moduleHint: effectiveHint,
                activePath: isDictCompatibleForQuery(mod, { isStrong, effectiveHint }) ? mod.path : ''
              });
              if (destroyed || mySeq !== seq) return;
              if (lookupRes && lookupRes.entry) {
                const foundPath = (lookupRes.module && lookupRes.module.path) || '';
                if (foundPath) state.dictPath = foundPath;
                entry = {
                  ...lookupRes.entry,
                  modulePath: foundPath
                };
              }
            }
          }

          // 4. Fallback sem diacríticos para lemas gregos/hebraicos com acentuação (ex.: LXX)
          if (!entry && !isStrong && !isMorph) {
            const stripped = cleanTerm.normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
            if (stripped && stripped.toLowerCase() !== cleanTerm.toLowerCase()) {
              const externalOnly = allDicts.filter((d) => !isInternalDict(d));
              const strippedRes = await lookupExactAcrossDictionaries(externalOnly, stripped, {
                moduleHint: effectiveHint
              });
              if (destroyed || mySeq !== seq) return;
              if (strippedRes && strippedRes.entry) {
                const foundPath = (strippedRes.module && strippedRes.module.path) || '';
                if (foundPath) state.dictPath = foundPath;
                entry = {
                  ...strippedRes.entry,
                  modulePath: foundPath
                };
              }
            }
          }

          // 5. Decodificador morfológico sintético UGNT se nenhum dicionário morfológico possuir o código
          if (!entry && isUgnt) {
            const morphHtml = buildUgntMorphFallbackHtml(cleanTerm, expandMorphologyLookupCandidates(cleanTerm));
            if (morphHtml) {
              entry = {
                word: cleanTerm,
                html: morphHtml,
                modulePath: '',
                isSyntheticMorph: true
              };
            }
          }

          if (!entry) {
            notFoundTerm = cleanTerm;
          }
        }
      }

      const activeMod = resolveDictMod() || mod;
      const modLabel = entry && entry.isSyntheticMorph
        ? 'Decodificador morfológico (UGNT)'
        : getReplicaModuleLabel(activeMod, 'Dicionário');
      currentEntry = entry;
      if (entry && entry.word) {
        state.dictWord = entry.word;
      } else if (notFoundTerm) {
        state.dictWord = notFoundTerm;
      }

      const tk = buildExegesisTargetKey({
        resourceKind: 'dictionary',
        modulePath: activeMod.path,
        entryWord: (entry && entry.word) || state.dictWord || ''
      });

      const strongCode = /^[HG]0*\d+[a-z]?$/i.test(state.dictWord || '') ? String(state.dictWord).toUpperCase() : '';
      const [marks, customEdit, ctxNotes] = await Promise.all([
        getMarksForTarget(tk),
        getReplicaTextEdit(tk),
        getNotesForContext({
          resourceKind: 'dictionary',
          modulePath: activeMod.path,
          word: (entry && entry.word) || state.dictWord || '',
          strongCode
        }).catch(() => [])
      ]);

      if (destroyed || mySeq !== seq) return;
      linkedNotes = Array.isArray(ctxNotes) ? ctxNotes : [];

      const notesChipsHtml = linkedNotes.length
        ? `<div class="exg-top-notes-bar">${linkedNotes.map((n) => `
            <button type="button" class="exg-note-pill" data-exg-d-note="${escapeHtml(n.id)}">Nota: ${escapeHtml(n.title)}</button>
          `).join('')}</div>`
        : '';

      const bodyHtml = entry
        ? (customEdit ? formatCustomTextHtml(customEdit.customText) : (entry.html || ''))
        : '';

      const curTermLabel = (entry && entry.word) || state.dictWord || 'Termos';

      containerEl.innerHTML = `
        <div class="exg-rep-toolbar">
          <div class="exg-rep-nav-row">
            <button type="button" class="vs-chip-btn" id="exg-d-prev" aria-label="Verbete anterior">&lsaquo;</button>
            <button type="button" class="vs-chip-btn exg-rep-mod-btn" id="exg-d-terms-btn" title="Abrir lista de termos deste dicionário">
              ${escapeHtml(curTermLabel)} &#9662;
            </button>
            <button type="button" class="vs-chip-btn" id="exg-d-next" aria-label="Próximo verbete">&rsaquo;</button>
          </div>
          <div class="exg-rep-nav-row">
            <button type="button" class="vs-chip-btn is-active exg-rep-mod-btn" id="exg-d-mod" title="Trocar dicionário (filtrando por etiquetas)">
              ${escapeHtml(modLabel)} &#9662;
            </button>
            <button type="button" class="vs-chip-btn" id="exg-d-note">+ Nota</button>
          </div>
        </div>

        <div class="exg-rep-scroll exg-reader-surface">
          ${notesChipsHtml}
          ${entry ? `
            <article class="dict-entry-card">
              <header class="dict-entry-header" style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;flex-wrap:wrap;">
                <div>
                  <span class="dict-entry-mod">${escapeHtml(modLabel)}</span>
                  <h1 class="dict-entry-word">${escapeHtml(entry.word || '')}</h1>
                </div>
                <div class="vs-seg-row">
                  ${customEdit ? '<span class="exg-replica-edit-badge" data-exg-skip-markup="1">Editado</span>' : ''}
                  ${!entry.isSyntheticMorph ? `<button type="button" class="vs-chip-btn" id="exg-d-edit">${customEdit ? 'Editar / Restaurar' : 'Editar verbete'}</button>` : ''}
                </div>
              </header>
              <div class="dict-entry-body exg-markup-root"
                id="exg-d-body"
                data-exg-target-key="${escapeHtml(tk)}"
                data-exg-kind="dictionary"
                data-exg-mod-path="${escapeHtml(activeMod.path)}"
                data-exg-mod-label="${escapeHtml(modLabel)}"
                data-exg-word="${escapeHtml(entry.word || '')}">${bodyHtml}</div>
            </article>
          ` : `
            <div class="exg-empty-box">
              ${notFoundTerm
                ? `Não foi encontrado verbete para <strong>${escapeHtml(notFoundTerm)}</strong> nos dicionários carregados. Toque no botão do dicionário acima para trocar ou na lista de termos.`
                : 'Nenhum verbete encontrado neste dicionário. Toque na lista de termos acima para escolher.'}
            </div>
          `}
        </div>
      `;

      const bodyEl = containerEl.querySelector('#exg-d-body');
      if (bodyEl && entry && !entry.isSyntheticMorph) {
        if (marks.length) applyExegesisMarksToElement(bodyEl, marks);
        hydrateReplicaImages(bodyEl, activeMod.path);
      }

      const scrollEl = containerEl.querySelector('.exg-rep-scroll');
      if (preserveScroll && scrollEl) scrollEl.scrollTop = prevScroll;

      bindDictEvents(activeMod, modLabel, tk);
      onStateChange({ dictPath: activeMod.path, dictWord: state.dictWord });
    } catch (err) {
      if (destroyed || mySeq !== seq) return;
      containerEl.innerHTML = `<div class="exg-empty-box">Erro ao abrir dicionário na réplica: ${escapeHtml((err && err.message) || err)}</div>`;
    }
  }

  function bindDictEvents(mod, modLabel, tk) {
    containerEl.querySelector('#exg-d-prev')?.addEventListener('click', () => {
      render({ term: state.dictWord || '', delta: -1 });
    });
    containerEl.querySelector('#exg-d-next')?.addEventListener('click', () => {
      render({ term: state.dictWord || '', delta: 1 });
    });
    containerEl.querySelector('#exg-d-terms-btn')?.addEventListener('click', () => {
      openExegesisDictTermsModal({
        mod,
        modLabel,
        currentWord: state.dictWord || '',
        onSelectWord: (chosen) => {
          state.dictWord = chosen;
          state.dictHint = '';
          render({ term: chosen, strictCurrentMod: true });
        }
      });
    });
    containerEl.querySelector('#exg-d-mod')?.addEventListener('click', () => {
      openExegesisModulePicker({
        kind: 'dictionary',
        currentPath: mod.path,
        onSelect: (nextPath) => {
          state.dictPath = nextPath;
          state.dictHint = '';
          render({
            term: state.dictWord || '',
            strictCurrentMod: true,
            fallbackFirstIfMissing: true
          });
        },
        onOpenCatalog
      });
    });

    containerEl.querySelector('#exg-d-note')?.addEventListener('click', () => {
      const w = (currentEntry && currentEntry.word) || state.dictWord || '';
      const isStr = /^[HG]0*\d+[a-z]?$/i.test(w);
      openExegesisNoteEditor({
        initialAnchor: isStr
          ? { type: 'strong', strongCode: w.toUpperCase(), word: w, label: `Strong: ${w.toUpperCase()}` }
          : {
              type: 'dictionary_term',
              resourceKind: 'dictionary',
              modulePath: mod.path,
              moduleLabel: modLabel,
              word: w,
              label: `Dic: ${w || modLabel}`
            },
        contextHints: { activeResource: 'dictionary', dictPath: mod.path, dictLabel: modLabel, dictWord: w },
        onSaved: () => { onNotesUpdated(); render({ preserveScroll: true }); },
        onDeleted: () => { onNotesUpdated(); render({ preserveScroll: true }); },
        onToast
      });
    });

    containerEl.querySelector('#exg-d-edit')?.addEventListener('click', () => {
      if (!currentEntry) return;
      openExegesisReplicaTextEditor({
        targetKey: tk,
        resourceKind: 'dictionary',
        modulePath: mod.path,
        label: `${currentEntry.word || 'Verbete'} (${modLabel})`,
        originalPlainText: htmlToPlainEditable(currentEntry.html),
        onSaved: () => render({ preserveScroll: true }),
        onToast
      });
    });

    containerEl.querySelectorAll('[data-exg-d-note]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const note = linkedNotes.find((n) => n.id === btn.getAttribute('data-exg-d-note'));
        if (note) {
          openExegesisNoteEditor({
            note,
            contextHints: { activeResource: 'dictionary', dictPath: mod.path, dictLabel: modLabel, dictWord: state.dictWord },
            onSaved: () => { onNotesUpdated(); render({ preserveScroll: true }); },
            onDeleted: () => { onNotesUpdated(); render({ preserveScroll: true }); },
            onToast
          });
        }
      });
    });

    containerEl.querySelector('#exg-d-body')?.addEventListener('click', (ev) => {
      const bibleLink = ev.target.closest('[data-bible-ref]');
      if (bibleLink) {
        ev.preventDefault();
        const raw = bibleLink.getAttribute('data-bible-ref') || bibleLink.textContent || '';
        const parsed = parseBibleReference(raw, { allowChapterOnly: true });
        if (parsed) onNavigateBibleRef(parsed);
        return;
      }

      const dctLink = ev.target.closest('[data-dct-lookup], [data-strong], [data-morph], [data-ln]');
      if (dctLink) {
        ev.preventDefault();
        const rawLn = dctLink.getAttribute('data-ln') || '';
        const term = (
          dctLink.getAttribute('data-dct-lookup') ||
          dctLink.getAttribute('data-strong') ||
          dctLink.getAttribute('data-morph') ||
          (rawLn ? rawLn.split(',')[0] : '') ||
          ''
        ).trim();
        const hint = dctLink.getAttribute('data-dct-module')
          || (dctLink.hasAttribute('data-strong') ? 'strong' : '')
          || (dctLink.hasAttribute('data-morph') ? 'morph' : '')
          || (rawLn ? 'louw' : '');
        if (term) render({ term, moduleHint: hint });
      }
    });
  }

  render({ term: state.dictWord || '', moduleHint: state.dictHint || '' });

  return {
    refresh: (opts = {}) => render({ preserveScroll: true, ...opts }),
    openTerm(term, moduleHint = '') {
      if (!term) return;
      state.dictWord = term;
      state.dictHint = moduleHint || '';
      render({ term, moduleHint });
    },
    destroy() {
      destroyed = true;
      containerEl.innerHTML = '';
    }
  };
}

// FIM exegesis-replica-readers.js

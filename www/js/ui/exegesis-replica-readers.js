/**
 * Réplicas Isoladas da Mesa Exegética (v4.1 — Paridade Nativa + Ações de Nota
 * + Sincronia de Exclusão + Caneta Lenovo + Popups Integrados).
 * - Reexporta `mountExegesisBibleReplica` de `./exegesis-bible-replica.js`.
 * - A 1ª e a 2ª caixa da barra superior controlam navegação, módulos, seções e termos.
 * - Cliques nos ícones/pílulas de nota em Comentário e Dicionário abrem as opções
 *   "Ir para área de Notas", "Editar aqui" e "Apagar nota".
 */

import { store } from '../core/store.js';
import { getBookName, formatReference } from '../core/canon.js';
import { parseBibleReference } from '../core/bible-refs.js';
import {
  buildAutoLoadSentinelHtml,
  bindAutoLoadSentinel
} from '../core/auto-load-more.js';
import {
  getModuleProfile,
  getPreferredDictionaryPathsForLookup
} from '../core/module-capabilities.js';
import { nativeBridge } from '../bridge/native-bridge.js';
import { myswordCommentaryAdapter } from '../formats/mysword-commentary.js';
import {
  myswordDictionaryAdapter,
  normalizeLookupTerm
} from '../formats/mysword-dictionary.js';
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
  getNotesForContext,
  getReplicaEditsByTargetKeys,
  getReplicaTextEdit,
  onExegesisAnnotationsChanged
} from '../formats/exegesis-annotations-store.js';
import {
  applyExegesisMarksToElement,
  renderFreehandStrokesForContainer
} from './exegesis-markup-engine.js';
import { openExegesisNoteEditor } from './exegesis-notes-panel.js';
import {
  getReplicaModuleLabel,
  openExegesisReplicaTextEditor
} from './exegesis-replica-filter.js';
// Sem popup (17/12/2026): abertura roteada pela regra do painel
// (app-tabs-bridge.js + global-split-screen.js).
function openBibleResource(detail = {}) {
  window.dispatchEvent(new CustomEvent('app:open-bible', { detail }));
}
function openCommentaryResource(detail = {}) {
  window.dispatchEvent(new CustomEvent('app:open-commentary', { detail }));
}
function openDictionaryResource(detail = {}) {
  window.dispatchEvent(new CustomEvent('app:open-dictionary', { detail }));
}
import { openFootnoteModal } from './nav-modal.js';

export { mountExegesisBibleReplica } from './exegesis-bible-replica.js';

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

async function hydrateReplicaImages(rootEl, modulePath) {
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
// 2. RÉPLICA DE COMENTÁRIO NA EXEGESE (SEM BARRA EXTRA + INTRODUÇÃO NA FAIXA)
// ============================================================================

export function mountExegesisCommentaryReplica({
  containerEl,
  state,
  onStateChange = () => {},
  onOpenDictTerm = null,
  onNotesUpdated = () => {},
  onOpenNoteActions = null,
  onToast = () => {}
} = {}) {
  if (!containerEl) {
    return {
      refresh() {},
      navigateTo() {},
      openSection() {},
      stepSection() {},
      selectModule() {},
      getTopbarInfo: () => ({}),
      destroy() {}
    };
  }
  ensureCompanionStyles();

  let destroyed = false;
  let seq = 0;
  let showingIntro = false;
  let explicitSection = null;
  let sections = [];
  let hasIntro = false;
  let entries = [];
  let linkedNotes = [];
  let currentCursor = null;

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

  function centerActiveChipHorizontally(rootEl) {
    const stripEl = rootEl ? rootEl.querySelector('#exg-cmt-sections-strip') : null;
    const activeChip = stripEl ? stripEl.querySelector('.cmt-section-chip.is-active') : null;
    if (!stripEl || !activeChip) return;
    const targetLeft = activeChip.offsetLeft - (stripEl.clientWidth / 2) + (activeChip.offsetWidth / 2);
    stripEl.scrollLeft = Math.max(0, Math.round(targetLeft));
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
      onStateChange({ commentaryPath: '' });
      return;
    }

    const book = Number(state.book) || 1;
    const chapter = Number(state.chapter) || 1;
    const verse = Number(state.verse) || 1;

    try {
      const [entriesRaw, secs, introFlag, ctxNotes] = await Promise.all([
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
      hasIntro = Boolean(introFlag);
      linkedNotes = Array.isArray(ctxNotes) ? ctxNotes : [];

      if (entries.length) {
        const last = entries[entries.length - 1];
        currentCursor = {
          book: last.book || book,
          chapter: last.chapter || chapter,
          fromVerse: last.fromVerse || 0
        };
      } else {
        currentCursor = { book, chapter, fromVerse: verse };
      }

      const modLabel = getReplicaModuleLabel(mod, 'Comentário');
      const targetKeys = entries.map((e, idx) => buildExegesisTargetKey({
        resourceKind: 'commentary',
        modulePath: mod.path,
        book: e.book || book,
        chapter: e.chapter || chapter,
        verse: e.fromVerse || verse,
        sectionKey: showingIntro
          ? `${book}:0:0`
          : `${e.book || book}:${e.chapter || chapter}:${e.fromVerse || 0}-${e.toVerse || 0}#${idx}`
      }));

      const [marksMap, editsMap] = await Promise.all([
        getMarksByTargetKeys(targetKeys),
        getReplicaEditsByTargetKeys(targetKeys)
      ]);
      if (destroyed || mySeq !== seq) return;

      const stripChips = [];
      if (hasIntro) {
        stripChips.push(
          `<button type="button" class="cmt-section-chip${showingIntro ? ' is-active' : ''}" data-exg-cmt-intro="1" title="Introdução — ${escapeHtml(getBookName(book))}">Introdução</button>`
        );
      }
      sections.forEach((s, idx) => {
        let isAct = false;
        if (!showingIntro) {
          if (explicitSection) {
            isAct =
              explicitSection.chapter === s.chapter &&
              explicitSection.fromVerse === s.fromVerse &&
              explicitSection.toVerse === s.toVerse;
          } else {
            isAct = sectionMatchesVerse(s, chapter, verse);
          }
        }
        stripChips.push(
          `<button type="button" class="cmt-section-chip${isAct ? ' is-active' : ''}" data-exg-cmt-sec="${idx}" title="${escapeHtml(s.label)}">${escapeHtml(s.shortLabel)}</button>`
        );
      });

      const sectionsHtml = stripChips.length
        ? `<div class="cmt-sections-strip" id="exg-cmt-sections-strip" data-exg-skip-markup="1">${stripChips.join('')}</div>`
        : '';

      const notesChipsHtml = linkedNotes.length
        ? `<div class="exg-top-notes-bar" data-exg-skip-markup="1">${linkedNotes.map((n) => `
            <button type="button" class="exg-note-pill" data-exg-cmt-note="${escapeHtml(n.id)}">Nota: ${escapeHtml(n.title)}</button>
          `).join('')}</div>`
        : '';

      const cardsHtml = entries.length
        ? entries.map((e, idx) => {
            const tk = targetKeys[idx];
            const customEdit = editsMap.get(tk);
            const bodyHtml = customEdit ? formatCustomTextHtml(customEdit.customText) : e.html;
            const badgeCls = `cmt-scope-badge cmt-scope-badge--${e.scopeKind || 'verse'}`;
            const dirAttr = e.isRtl ? ' dir="rtl"' : '';
            return `
              <section class="cmt-entry-card" data-cmt-entry-idx="${idx}">
                <div class="cmt-entry-head">
                  <h2 class="cmt-entry-ref">${escapeHtml(e.label || formatReference(book, chapter, verse))}</h2>
                  <div class="vs-seg-row" data-exg-skip-markup="1">
                    ${customEdit ? '<span class="exg-replica-edit-badge">Editado</span>' : ''}
                    ${e.badge ? `<span class="${badgeCls}">${escapeHtml(e.badge)}</span>` : ''}
                    <button type="button" class="vs-chip-btn" data-exg-cmt-edit="${idx}">${customEdit ? 'Restaurar' : 'Editar'}</button>
                  </div>
                </div>
                <div class="cmt-entry-body exg-markup-root"${dirAttr}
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
        : (
          '<div class="cmt-fallback-box">' +
            `<p style="margin:0;text-align:center;color:var(--text-muted);">Este módulo não possui comentário para ${escapeHtml(formatReference(book, chapter, verse))}.</p>` +
          '</div>'
        );

      const canvasKey = `cmt::${mod.path}::${book}::${chapter}::${showingIntro ? 'intro' : (explicitSection ? `${explicitSection.fromVerse}-${explicitSection.toVerse}` : verse)}`;

      containerEl.innerHTML = `
        <div class="exg-rep-scroll exg-reader-surface">
          <div class="cmt-reader exg-canvas-inner" data-exg-canvas-key="${escapeHtml(canvasKey)}" style="position:relative;">
            ${notesChipsHtml}
            ${sectionsHtml}
            <div id="exg-c-body">${cardsHtml}</div>
          </div>
        </div>
      `;

      containerEl.querySelectorAll('.cmt-entry-body.exg-markup-root').forEach((el) => {
        const tk = el.getAttribute('data-exg-target-key') || '';
        applyExegesisMarksToElement(el, marksMap.get(tk) || []);
        hydrateReplicaImages(el, mod.path);
      });

      const canvasHost = containerEl.querySelector('[data-exg-canvas-key]');
      if (canvasHost) {
        renderFreehandStrokesForContainer(canvasHost, canvasKey);
      }

      const scrollEl = containerEl.querySelector('.exg-rep-scroll');
      if (preserveScroll && scrollEl) scrollEl.scrollTop = prevScroll;

      centerActiveChipHorizontally(containerEl);
      bindCmtEvents(mod, modLabel, targetKeys, book, chapter, verse);
      onStateChange({ commentaryPath: mod.path, book, chapter, verse });
    } catch (err) {
      if (destroyed || mySeq !== seq) return;
      containerEl.innerHTML = `<div class="exg-empty-box">Erro ao ler comentário na Exegese: ${escapeHtml((err && err.message) || err)}</div>`;
    }
  }

  function bindCmtEvents(mod, modLabel, targetKeys, book, chapter, verse) {
    containerEl.querySelector('[data-exg-cmt-intro]')?.addEventListener('click', () => {
      showingIntro = true;
      explicitSection = null;
      render({ preserveScroll: false });
    });

    containerEl.querySelectorAll('[data-exg-cmt-sec]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const sec = sections[Number(btn.getAttribute('data-exg-cmt-sec'))];
        if (!sec) return;
        showingIntro = false;
        state.verse = sec.fromVerse > 0 ? sec.fromVerse : 1;
        explicitSection = {
          book: sec.book,
          chapter: sec.chapter,
          fromVerse: sec.fromVerse,
          toVerse: sec.toVerse
        };
        render({ preserveScroll: false });
      });
    });

    containerEl.querySelectorAll('[data-exg-cmt-note]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const note = linkedNotes.find((n) => n.id === btn.getAttribute('data-exg-cmt-note'));
        if (!note) return;
        if (typeof onOpenNoteActions === 'function') {
          onOpenNoteActions(note);
          return;
        }
        openExegesisNoteEditor({
          note,
          contextHints: { activeResource: 'commentary', commentaryPath: mod.path, commentaryLabel: modLabel, book, chapter, verse },
          onSaved: () => { onNotesUpdated(); render({ preserveScroll: true }); },
          onDeleted: () => { onNotesUpdated(); render({ preserveScroll: true }); },
          onToast
        });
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

      const fnBtn = ev.target.closest('.v-fn-btn');
      if (fnBtn) {
        const card = fnBtn.closest('.cmt-entry-card[data-cmt-entry-idx]');
        const entryIdx = card ? Number(card.getAttribute('data-cmt-entry-idx')) : 0;
        const fnIdx = Number(fnBtn.getAttribute('data-fn-idx'));
        const entry = entries[entryIdx];
        const noteText = entry && Array.isArray(entry.footnotes) ? entry.footnotes[fnIdx] : '';
        if (noteText) {
          openFootnoteModal(entry.label || formatReference(book, chapter, verse), noteText);
        }
        return;
      }

      const bibleLink = ev.target.closest('[data-bible-ref]');
      if (bibleLink) {
        ev.preventDefault();
        const raw = bibleLink.getAttribute('data-bible-ref') || bibleLink.textContent || '';
        const parsed = parseBibleReference(raw, { allowChapterOnly: true });
        if (parsed && parsed.book) {
          openBibleResource({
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
        const term = (
          dctLink.getAttribute('data-dct-lookup') ||
          dctLink.getAttribute('data-strong') ||
          dctLink.getAttribute('data-morph') ||
          ''
        ).trim();
        const hint = dctLink.getAttribute('data-dct-module') || '';
        const maybeBible = !hint
          ? parseBibleReference(term, { allowChapterOnly: false, allowNumeric: false })
          : null;
        if (maybeBible && maybeBible.book) {
          openBibleResource({
            book: maybeBible.book,
            chapter: maybeBible.chapter || 1,
            verse: maybeBible.verse || 1,
            onToast
          });
          return;
        }
        if (term) {
          if (typeof onOpenDictTerm === 'function') onOpenDictTerm(term, hint);
          else openDictionaryResource({ term, moduleHint: hint, onToast });
        }
      }
    });
  }

  async function stepSection(direction = 1) {
    const mod = resolveCmtMod();
    if (!mod) return;
    const cursor = currentCursor || {
      book: Number(state.book) || 1,
      chapter: Number(state.chapter) || 1,
      fromVerse: Number(state.verse) || 1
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
        onToast(direction < 0 ? 'Já está na primeira seção deste comentário.' : 'Já está na última seção deste comentário.');
        return;
      }
      state.book = next.book;
      state.chapter = next.chapter > 0 ? next.chapter : 1;
      state.verse = next.fromVerse > 0 ? next.fromVerse : 1;
      showingIntro = next.chapter <= 0;
      explicitSection = showingIntro
        ? null
        : {
            book: next.book,
            chapter: next.chapter,
            fromVerse: next.fromVerse,
            toVerse: next.toVerse
          };
      await render({ preserveScroll: false });
    } catch (err) {
      onToast('Não foi possível avançar a seção do comentário.');
    }
  }

  const unsubAnnotations = onExegesisAnnotationsChanged((detail) => {
    if (destroyed) return;
    if (detail && detail.kind === 'notes') {
      render({ preserveScroll: true });
    }
  });

  render();

  return {
    refresh: (opts = {}) => render({ preserveScroll: true, ...opts }),
    navigateTo(book, chapter, verse = 1) {
      state.book = Number(book) || state.book;
      state.chapter = Number(chapter) || 1;
      state.verse = Number(verse) || 1;
      showingIntro = false;
      explicitSection = null;
      render({ preserveScroll: false });
    },
    openSection(sec) {
      if (!sec) return;
      const isIntro = sec.scopeKind === 'bookIntro' || Number(sec.chapter) <= 0;
      state.book = Number(sec.book) || state.book;
      state.chapter = isIntro ? 1 : (Number(sec.chapter) || 1);
      state.verse = isIntro ? 1 : (Number(sec.fromVerse) > 0 ? Number(sec.fromVerse) : 1);
      showingIntro = isIntro;
      explicitSection = isIntro
        ? null
        : {
            book: state.book,
            chapter: state.chapter,
            fromVerse: Number(sec.fromVerse) || 0,
            toVerse: Number(sec.toVerse) || 0
          };
      render({ preserveScroll: false });
    },
    stepSection,
    selectModule(path) {
      if (!path) return;
      state.commentaryPath = path;
      showingIntro = false;
      explicitSection = null;
      render({ preserveScroll: false });
    },
    getTopbarInfo() {
      const mod = resolveCmtMod();
      return {
        module: mod,
        moduleLabel: mod ? getReplicaModuleLabel(mod, 'Comentário') : 'Comentário',
        book: Number(state.book) || 1,
        chapter: Number(state.chapter) || 1,
        verse: Number(state.verse) || 1,
        showingIntro,
        canPrev: Boolean(mod),
        canNext: Boolean(mod)
      };
    },
    destroy() {
      destroyed = true;
      if (typeof unsubAnnotations === 'function') unsubAnnotations();
      containerEl.innerHTML = '';
    }
  };
}

// ============================================================================
// 3. RÉPLICA DE DICIONÁRIO NA EXEGESE (SEM BARRA EXTRA + ROTEAMENTO STRONG)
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
    // Segue para fallback do adaptador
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

export function openExegesisDictTermsModal({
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
        <input type="search" class="exg-inp" id="exg-dt-filter" placeholder="Filtrar lista de termos..." autocomplete="off" />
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
      ? buildAutoLoadSentinelHtml({
          id: 'exg-dt-more',
          text: 'Carregando mais termos...'
        })
      : '';

    const prevScroll = listEl.scrollTop;
    listEl.innerHTML = `${rowsHtml}${moreHtml}`;
    listEl.scrollTop = prevScroll;

    if (hasMore && !loading) {
      bindAutoLoadSentinel(listEl, '#exg-dt-more', () => {
        if (!closed && !loading && hasMore) loadTerms({ append: true });
      }, { root: listEl });
    }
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
  onNotesUpdated = () => {},
  onOpenNoteActions = null,
  onToast = () => {}
} = {}) {
  if (!containerEl) {
    return {
      refresh() {},
      openTerm() {},
      stepEntry() {},
      selectModule() {},
      openTermsModal() {},
      getTopbarInfo: () => ({}),
      destroy() {}
    };
  }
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
      onStateChange({ dictPath: '', dictWord: '' });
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

          if (!entry && !triedPaths.has(mod.path) && isDictCompatibleForQuery(mod, { isStrong, effectiveHint })) {
            triedPaths.add(mod.path);
            const hit = await tryLookupExactInSingleModule(mod, cleanTerm, { isMorph, isStrong });
            if (destroyed || mySeq !== seq) return;
            if (hit) entry = hit;
          }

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
                entry = { ...lookupRes.entry, modulePath: foundPath };
              }
            }
          }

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
                entry = { ...strippedRes.entry, modulePath: foundPath };
              }
            }
          }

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

          if (!entry) notFoundTerm = cleanTerm;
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
        ? `<div class="exg-top-notes-bar" data-exg-skip-markup="1">${linkedNotes.map((n) => `
            <button type="button" class="exg-note-pill" data-exg-d-note="${escapeHtml(n.id)}">Nota: ${escapeHtml(n.title)}</button>
          `).join('')}</div>`
        : '';

      const bodyHtml = entry
        ? (customEdit ? formatCustomTextHtml(customEdit.customText) : (entry.html || ''))
        : '';

      const canvasKey = `dict::${activeMod.path}::${(entry && entry.word) || state.dictWord || 'empty'}`;

      containerEl.innerHTML = `
        <div class="exg-rep-scroll exg-reader-surface">
          <div class="exg-canvas-inner" data-exg-canvas-key="${escapeHtml(canvasKey)}" style="position:relative;">
            ${notesChipsHtml}
            ${entry ? `
              <article class="dict-entry-card">
                <header class="dict-entry-header" style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;flex-wrap:wrap;">
                  <div>
                    <span class="dict-entry-mod">${escapeHtml(modLabel)}</span>
                    <h1 class="dict-entry-word">${escapeHtml(entry.word || '')}</h1>
                  </div>
                  <div class="vs-seg-row" data-exg-skip-markup="1">
                    ${customEdit ? '<span class="exg-replica-edit-badge">Editado</span>' : ''}
                    ${!entry.isSyntheticMorph ? `<button type="button" class="vs-chip-btn" id="exg-d-edit">${customEdit ? 'Restaurar' : 'Editar'}</button>` : ''}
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
                  ? `Verbete <strong>${escapeHtml(notFoundTerm)}</strong> não encontrado neste dicionário.`
                  : 'Nenhum verbete encontrado neste dicionário.'}
              </div>
            `}
          </div>
        </div>
      `;

      const bodyEl = containerEl.querySelector('#exg-d-body');
      if (bodyEl && entry && !entry.isSyntheticMorph) {
        applyExegesisMarksToElement(bodyEl, marks);
        hydrateReplicaImages(bodyEl, activeMod.path);
      }

      const canvasHost = containerEl.querySelector('[data-exg-canvas-key]');
      if (canvasHost) {
        renderFreehandStrokesForContainer(canvasHost, canvasKey);
      }

      const scrollEl = containerEl.querySelector('.exg-rep-scroll');
      if (preserveScroll && scrollEl) scrollEl.scrollTop = prevScroll;

      bindDictEvents(activeMod, modLabel, tk);
      onStateChange({ dictPath: activeMod.path, dictWord: state.dictWord });
    } catch (err) {
      if (destroyed || mySeq !== seq) return;
      containerEl.innerHTML = `<div class="exg-empty-box">Erro ao abrir dicionário na Exegese: ${escapeHtml((err && err.message) || err)}</div>`;
    }
  }

  function bindDictEvents(mod, modLabel, tk) {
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
        if (!note) return;
        if (typeof onOpenNoteActions === 'function') {
          onOpenNoteActions(note);
          return;
        }
        openExegesisNoteEditor({
          note,
          contextHints: { activeResource: 'dictionary', dictPath: mod.path, dictLabel: modLabel, dictWord: state.dictWord },
          onSaved: () => { onNotesUpdated(); render({ preserveScroll: true }); },
          onDeleted: () => { onNotesUpdated(); render({ preserveScroll: true }); },
          onToast
        });
      });
    });

    containerEl.querySelector('#exg-d-body')?.addEventListener('click', (ev) => {
      const fnBtn = ev.target.closest('.v-fn-btn');
      if (fnBtn && currentEntry && Array.isArray(currentEntry.footnotes)) {
        const txt = currentEntry.footnotes[Number(fnBtn.getAttribute('data-fn-idx'))];
        if (txt) openFootnoteModal(currentEntry.word || modLabel, txt);
        return;
      }

      const bibleLink = ev.target.closest('[data-bible-ref]');
      if (bibleLink) {
        ev.preventDefault();
        const raw = bibleLink.getAttribute('data-bible-ref') || bibleLink.textContent || '';
        const parsed = parseBibleReference(raw, { allowChapterOnly: true });
        if (parsed && parsed.book) {
          openBibleResource({
            book: parsed.book,
            chapter: parsed.chapter || 1,
            verse: parsed.verse || 1,
            onToast
          });
        }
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
        const maybeBible = !hint
          ? parseBibleReference(term, { allowChapterOnly: false, allowNumeric: false })
          : null;
        if (maybeBible && maybeBible.book) {
          openBibleResource({
            book: maybeBible.book,
            chapter: maybeBible.chapter || 1,
            verse: maybeBible.verse || 1,
            onToast
          });
          return;
        }
        if (term) render({ term, moduleHint: hint });
      }
    });
  }

  const unsubAnnotations = onExegesisAnnotationsChanged((detail) => {
    if (destroyed) return;
    if (detail && detail.kind === 'notes') {
      render({ term: state.dictWord || '', strictCurrentMod: true, preserveScroll: true });
    }
  });

  render({ term: state.dictWord || '', moduleHint: state.dictHint || '' });

  return {
    refresh: (opts = {}) => render({ preserveScroll: true, ...opts }),
    openTerm(term, moduleHint = '') {
      if (!term) return;
      state.dictWord = term;
      state.dictHint = moduleHint || '';
      render({ term, moduleHint });
    },
    stepEntry(delta = 1) {
      render({ term: state.dictWord || '', delta });
    },
    selectModule(path, { matchedWord = '' } = {}) {
      if (!path) return;
      state.dictPath = path;
      state.dictHint = '';
      if (matchedWord) {
        state.dictWord = matchedWord;
        render({ term: matchedWord, strictCurrentMod: true });
      } else {
        render({
          term: state.dictWord || '',
          strictCurrentMod: true,
          fallbackFirstIfMissing: true
        });
      }
    },
    openTermsModal() {
      const mod = resolveDictMod();
      if (!mod) return;
      openExegesisDictTermsModal({
        mod,
        modLabel: getReplicaModuleLabel(mod, 'Dicionário'),
        currentWord: state.dictWord || '',
        onSelectWord: (chosen) => {
          state.dictWord = chosen;
          state.dictHint = '';
          render({ term: chosen, strictCurrentMod: true });
        }
      });
    },
    getTopbarInfo() {
      const mod = resolveDictMod();
      return {
        module: mod,
        moduleLabel: mod ? getReplicaModuleLabel(mod, 'Dicionário') : 'Dicionário',
        word: (currentEntry && currentEntry.word) || state.dictWord || '',
        canPrev: Boolean(mod),
        canNext: Boolean(mod)
      };
    },
    destroy() {
      destroyed = true;
      if (typeof unsubAnnotations === 'function') unsubAnnotations();
      containerEl.innerHTML = '';
    }
  };
}

// FIM exegesis-replica-readers.js

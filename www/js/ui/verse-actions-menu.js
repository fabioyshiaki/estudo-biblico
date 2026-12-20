/**
 * Menu de ações por versículo (botão ⋮ discreto ao final de cada versículo na área da Bíblia).
 * Visual editorial leve (sem botão × — tocar fora fecha imediatamente, sem escurecer o texto).
 * Contém as opções:
 * 1. Ler (inicia leitura em voz alta offline a partir deste versículo, sem ler os números)
 * 2. Copiar
 * 3. Copiar intervalo (versículos antes e/ou depois)
 * 4. Comparar (com outras versões instaladas, em caixa sobre a área)
 * 5. Adicionar a estudo (lista de estudos escritos + escolha da seção/posição)
 * 6. Adicionar a nota (envia direto para a nota aberta ou oferece as opções de notas)
 * 7. Editar texto (edição local reversível sem alterar o arquivo original)
 * 8. Comentário (exibe todos os comentários instalados que cobrem esta passagem)
 * 9. Seção Etiquetas (D3, 18/12/2026): nomes das etiquetas do versículo
 *    na fonte do menu, sem bolinha colorida, contagem à direita; tocar
 *    abre o mesmo destino do ícone no fim do versículo. Sem item solto
 *    Referências (duplicaria a etiqueta) e Ler sem subtítulo.
 */

import { store } from '../core/store.js';
import { eventBus, EVENTS } from '../core/events.js';
import { formatReference, getChapterMaxVerse } from '../core/canon.js';
import { getAdapterForModule } from '../formats/format-registry.js';
import { formatMySwordScripture, fetchMySwordVerseScriptureRaw } from '../formats/mysword-bible.js';
import {
  findCommentariesForPassage,
  getCachedCommentariesForPassage,
  queryNativeCommentariesForPassage
} from '../formats/mysword-commentary.js';
import {
  getVerseTextEdit,
  saveVerseTextEdit,
  clearVerseTextEdit,
  listStudies,
  createStudy,
  addSectionToStudy,
  addVerseToStudy,
  getOpenNoteId,
  setOpenNoteId,
  clearOpenNoteId,
  getActiveOpenNote,
  appendVerseToExistingNote,
  createNoteWithVerse,
  listAllExegesisNotes,
  saveExegesisNote
} from '../formats/verse-user-data.js';
import { openModalShell, closeModal } from './nav-modal.js';
import { deleteExegesisNote } from '../formats/exegesis-annotations-store.js';
import { claimMenu, registerMenuCloser } from './menu-coordinator.js';

let activeMenuCleanup = null;

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function cleanVerseTextForSpeech(text) {
  return String(text || '')
    .replace(/\u00A0/g, ' ')
    .replace(/[\u00B9\u00B2\u00B3\u2070-\u2079]+/g, '')
    .replace(/\s+([,.;:!?])/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

async function copyTextToClipboard(text) {
  const val = String(text || '').trim();
  if (!val) return false;
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(val);
      return true;
    }
  } catch (err) { /* fallback abaixo */ }
  try {
    const ta = document.createElement('textarea');
    ta.value = val;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return Boolean(ok);
  } catch (err) {
    return false;
  }
}

function htmlToCleanPlainText(htmlStr) {
  const raw = String(htmlStr || '').trim();
  if (!raw) return '';
  if (typeof document !== 'undefined') {
    const tpl = document.createElement('template');
    tpl.innerHTML = raw;
    tpl.content.querySelectorAll('.v-fn-btn, sup, [data-strong], [data-morph], [data-lemma-lookup], .v-ref-tag')
      .forEach((el) => el.remove());
    return String(tpl.content.textContent || '')
      .replace(/\s+([,.;:!?])/g, '$1')
      .replace(/\s+/g, ' ')
      .trim();
  }
  return raw.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
}

function getModuleDisplayLabels(mod, area = 'bible') {
  if (!mod) return { primary: 'Bíblia', secondary: '' };
  const sortBy = store.getAreaModuleDisplay(area);
  const primary = sortBy === 'title'
    ? (mod.title || mod.abbr || mod.fileName || '')
    : (mod.abbr || mod.title || mod.fileName || '');
  const other = sortBy === 'title' ? (mod.abbr || '') : (mod.title || '');
  return {
    primary,
    secondary: other && other !== primary ? other : ''
  };
}

export function ensureVerseActionsMenuStyles() {
  if (typeof document === 'undefined') return;
  let st = document.getElementById('verse-actions-menu-styles');
  if (!st) {
    st = document.createElement('style');
    st.id = 'verse-actions-menu-styles';
    document.head.appendChild(st);
  }

  st.textContent = `
    .vam-backdrop {
      position: fixed;
      inset: 0;
      z-index: 1560;
      background: transparent;
    }
    .vam-panel {
      position: fixed;
      z-index: 1565;
      width: min(296px, calc(100vw - 24px));
      max-height: min(86dvh, 680px);
      display: flex;
      flex-direction: column;
      overflow: hidden;
      border-radius: 14px;
      border: 1px solid var(--border);
      background: var(--bg-elevated, var(--bg-surface));
      color: var(--text-main);
      box-shadow: 0 12px 32px rgba(15, 18, 24, 0.14), 0 2px 8px rgba(15, 18, 24, 0.06);
      font-family: var(--font-ui);
      -webkit-font-smoothing: antialiased;
    }
    .vam-head {
      display: flex;
      align-items: center;
      padding: 12px 18px 9px;
      border-bottom: 1px solid var(--border);
      background: transparent;
      flex-shrink: 0;
    }
    .vam-ref-title {
      font-size: 13.5px;
      font-weight: 600;
      letter-spacing: -0.005em;
      color: var(--text-muted);
      line-height: 1.25;
    }
    .vam-list {
      overflow-y: auto;
      padding: 5px 0 7px;
      -webkit-overflow-scrolling: touch;
    }
    .vam-item {
      width: 100%;
      min-height: 39px;
      padding: 8px 18px;
      border: 0;
      background: transparent;
      color: var(--text-main);
      font-family: var(--font-ui);
      font-size: 14.2px;
      font-weight: 400;
      letter-spacing: -0.005em;
      line-height: 1.35;
      text-align: left;
      cursor: pointer;
      display: flex;
      flex-direction: column;
      justify-content: center;
      gap: 2px;
      -webkit-tap-highlight-color: transparent;
      transition: background 0.12s ease;
    }
    .vam-item:active {
      background: var(--ms-dropdown-hover, var(--accent-soft));
    }
    .vam-item-sub {
      font-size: 11.6px;
      font-weight: 400;
      color: var(--text-muted);
    }
    .vam-tags-head {
      padding: 10px 18px 3px;
      margin-top: 5px;
      border-top: 1px solid var(--border);
      font-size: 11px;
      font-weight: 700;
      letter-spacing: 0.08em;
      color: var(--text-muted);
    }
    .vam-item.vam-tag-item {
      flex-direction: row;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
    }
    .vam-tag-count {
      color: var(--text-muted);
      flex-shrink: 0;
    }
    .vam-open-note-bar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 8px 16px;
      border-top: 1px solid var(--border);
      background: var(--bg-app);
      font-size: 11.6px;
      color: var(--text-muted);
    }
    .vam-mini-btn {
      padding: 4px 10px;
      border-radius: 999px;
      border: 1px solid var(--border);
      background: transparent;
      color: var(--text-main);
      font-family: inherit;
      font-size: 11.6px;
      font-weight: 500;
      cursor: pointer;
      white-space: nowrap;
    }
    .vam-mini-btn:active {
      background: var(--bg-subtle);
    }
    /* Estilos dos submodais (Intervalo, Comparar, Estudos, Notas, Editar Texto) */
    .vam-form-stack {
      display: flex;
      flex-direction: column;
      gap: 11px;
    }
    .vam-preview-box {
      padding: 10px 12px;
      border-radius: 10px;
      border: 1px solid var(--border);
      background: var(--bg-app);
      font-family: var(--reader-font-family, var(--font-serif));
      font-size: 15px;
      line-height: 1.58;
      max-height: 220px;
      overflow-y: auto;
      white-space: pre-wrap;
      user-select: text;
    }
    .vam-textarea {
      width: 100%;
      min-height: 130px;
      padding: 10px 12px;
      border-radius: 10px;
      border: 1px solid var(--border);
      background: var(--bg-app);
      color: var(--text-main);
      font-family: var(--reader-font-family, var(--font-serif));
      font-size: 16px;
      line-height: 1.6;
      box-sizing: border-box;
      resize: vertical;
    }
    .vam-textarea:focus {
      outline: none;
      border-color: var(--accent);
      background: var(--bg-surface);
    }
    .vam-input,
    .vam-select {
      width: 100%;
      min-height: 38px;
      padding: 6px 10px;
      border-radius: 10px;
      border: 1px solid var(--border);
      background: var(--bg-app);
      color: var(--text-main);
      font-family: var(--font-ui);
      font-size: 14px;
      font-weight: 500;
      box-sizing: border-box;
    }
    .vam-row-inline {
      display: flex;
      align-items: center;
      gap: 8px;
      flex-wrap: wrap;
    }
    .vam-card {
      padding: 11px 13px;
      border-radius: 10px;
      border: 1px solid var(--border);
      background: var(--bg-surface);
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .vam-card.is-current {
      border-color: var(--accent);
      background: var(--accent-soft);
    }
    .vam-cmp-text {
      font-family: var(--reader-font-family, var(--font-serif));
      font-size: 15.8px;
      line-height: 1.58;
      color: var(--text-main);
      user-select: text;
    }
  `;
}

let openMenuSeq = 0;

export function closeVerseActionsMenu() {
  openMenuSeq += 1;
  if (typeof activeMenuCleanup === 'function') {
    const fn = activeMenuCleanup;
    activeMenuCleanup = null;
    fn();
  }
}

registerMenuCloser('verse-actions', closeVerseActionsMenu,
  () => document.querySelector('.vam-panel'));

// ============================================================================
// SUBMODAL: COPIAR INTERVALO (VERSÍCULOS ANTES E/OU DEPOIS)
// ============================================================================

function openCopyRangeModal({
  book,
  chapter,
  verse,
  bibleLabel,
  chapterVerses = []
}) {
  const validVerses = (Array.isArray(chapterVerses) ? chapterVerses : [])
    .filter((v) => v && Number(v.verse) > 0)
    .sort((a, b) => a.verse - b.verse);

  if (!validVerses.length) {
    eventBus.emit(EVENTS.TOAST, 'Nenhum versículo carregado neste capítulo.');
    return;
  }

  const minV = validVerses[0].verse;
  const maxV = validVerses[validVerses.length - 1].verse;
  let fromV = Math.max(minV, Math.min(maxV, Number(verse) || minV));
  let toV = fromV;
  let includeNumbers = true;
  let includeBible = true;

  const modal = openModalShell({ title: `Copiar intervalo — ${formatReference(book, chapter, verse)}` });
  if (!modal || !modal.body) return;

  function buildRangeText() {
    const picked = validVerses.filter((v) => v.verse >= fromV && v.verse <= toV);
    const refPart = fromV === toV
      ? formatReference(book, chapter, fromV)
      : `${formatReference(book, chapter, fromV)}–${toV}`;
    const header = includeBible && bibleLabel ? `${refPart} (${bibleLabel})` : refPart;
    const body = picked
      .map((v) => (includeNumbers ? `${v.verse} ${v.plainText}` : v.plainText))
      .join('\n');
    return `${header}\n${body}`.trim();
  }

  function render() {
    const preview = buildRangeText();
    modal.body.innerHTML = `
      <div class="vam-form-stack">
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;">
          <div>
            <div style="font-size:12px;font-weight:600;color:var(--text-muted);margin-bottom:4px;">Versículo inicial</div>
            <div class="vam-row-inline" style="flex-wrap:nowrap;">
              <button type="button" class="secondary-btn" id="vam-from-dec" aria-label="Diminuir versículo inicial" style="min-height:38px;padding:0 12px;" ${fromV <= minV ? 'disabled' : ''}>−</button>
              <select class="vam-select" id="vam-from-sel" aria-label="Versículo inicial">
                ${validVerses.map((v) => `<option value="${v.verse}" ${v.verse === fromV ? 'selected' : ''}>v. ${v.verse}</option>`).join('')}
              </select>
              <button type="button" class="secondary-btn" id="vam-from-inc" aria-label="Aumentar versículo inicial" style="min-height:38px;padding:0 12px;" ${fromV >= maxV ? 'disabled' : ''}>+</button>
            </div>
          </div>

          <div>
            <div style="font-size:12px;font-weight:600;color:var(--text-muted);margin-bottom:4px;">Versículo final</div>
            <div class="vam-row-inline" style="flex-wrap:nowrap;">
              <button type="button" class="secondary-btn" id="vam-to-dec" aria-label="Diminuir versículo final" style="min-height:38px;padding:0 12px;" ${toV <= minV ? 'disabled' : ''}>−</button>
              <select class="vam-select" id="vam-to-sel" aria-label="Versículo final">
                ${validVerses.map((v) => `<option value="${v.verse}" ${v.verse === toV ? 'selected' : ''}>v. ${v.verse}</option>`).join('')}
              </select>
              <button type="button" class="secondary-btn" id="vam-to-inc" aria-label="Aumentar versículo final" style="min-height:38px;padding:0 12px;" ${toV >= maxV ? 'disabled' : ''}>+</button>
            </div>
          </div>
        </div>

        <div class="vam-row-inline">
          <button type="button" class="vam-mini-btn" id="vam-preset-prev1">+1 anterior</button>
          <button type="button" class="vam-mini-btn" id="vam-preset-next1">+1 posterior</button>
          <button type="button" class="vam-mini-btn" id="vam-preset-next3">+3 posteriores</button>
          <button type="button" class="vam-mini-btn" id="vam-preset-chap">Capítulo todo (${minV}–${maxV})</button>
        </div>

        <div class="vam-row-inline">
          <label style="display:inline-flex;align-items:center;gap:6px;font-size:13px;font-weight:500;cursor:pointer;">
            <input type="checkbox" id="vam-chk-nums" ${includeNumbers ? 'checked' : ''} />
            Incluir números
          </label>
          <label style="display:inline-flex;align-items:center;gap:6px;font-size:13px;font-weight:500;cursor:pointer;">
            <input type="checkbox" id="vam-chk-bible" ${includeBible ? 'checked' : ''} />
            Incluir versão
          </label>
        </div>

        <div class="vam-preview-box">${escapeHtml(preview)}</div>

        <div class="vam-row-inline" style="justify-content:flex-end;">
          <button type="button" class="secondary-btn" id="vam-range-cancel">Cancelar</button>
          <button type="button" class="primary-btn" id="vam-range-copy">Copiar (${toV - fromV + 1} vers.)</button>
        </div>
      </div>
    `;

    modal.body.querySelector('#vam-from-dec')?.addEventListener('click', () => {
      fromV = Math.max(minV, fromV - 1);
      render();
    });
    modal.body.querySelector('#vam-from-inc')?.addEventListener('click', () => {
      fromV = Math.min(maxV, fromV + 1);
      if (toV < fromV) toV = fromV;
      render();
    });
    modal.body.querySelector('#vam-from-sel')?.addEventListener('change', (ev) => {
      fromV = Number(ev.target.value) || minV;
      if (toV < fromV) toV = fromV;
      render();
    });

    modal.body.querySelector('#vam-to-dec')?.addEventListener('click', () => {
      toV = Math.max(minV, toV - 1);
      if (fromV > toV) fromV = toV;
      render();
    });
    modal.body.querySelector('#vam-to-inc')?.addEventListener('click', () => {
      toV = Math.min(maxV, toV + 1);
      render();
    });
    modal.body.querySelector('#vam-to-sel')?.addEventListener('change', (ev) => {
      toV = Number(ev.target.value) || maxV;
      if (fromV > toV) fromV = toV;
      render();
    });

    modal.body.querySelector('#vam-preset-prev1')?.addEventListener('click', () => {
      fromV = Math.max(minV, fromV - 1);
      render();
    });
    modal.body.querySelector('#vam-preset-next1')?.addEventListener('click', () => {
      toV = Math.min(maxV, toV + 1);
      render();
    });
    modal.body.querySelector('#vam-preset-next3')?.addEventListener('click', () => {
      toV = Math.min(maxV, toV + 3);
      render();
    });
    modal.body.querySelector('#vam-preset-chap')?.addEventListener('click', () => {
      fromV = minV;
      toV = maxV;
      render();
    });

    modal.body.querySelector('#vam-chk-nums')?.addEventListener('change', (ev) => {
      includeNumbers = Boolean(ev.target.checked);
      render();
    });
    modal.body.querySelector('#vam-chk-bible')?.addEventListener('change', (ev) => {
      includeBible = Boolean(ev.target.checked);
      render();
    });

    modal.body.querySelector('#vam-range-cancel')?.addEventListener('click', closeModal);
    modal.body.querySelector('#vam-range-copy')?.addEventListener('click', async () => {
      const ok = await copyTextToClipboard(buildRangeText());
      closeModal();
      eventBus.emit(EVENTS.TOAST, ok ? 'Intervalo copiado.' : 'Não foi possível copiar o intervalo.');
    });
  }

  render();
}

// ============================================================================
// SUBMODAL: COMPARAR VERSÍCULO COM OUTRAS VERSÕES
// ============================================================================

async function fetchSingleVersePlainText(mod, book, chapter, verse) {
  const localEdit = getVerseTextEdit(mod.path, book, chapter, verse);
  if (localEdit && localEdit.text) {
    return { text: localEdit.text, isEdited: true };
  }

  if (mod.formatId === 'mysword_bbl') {
    const raw = await fetchMySwordVerseScriptureRaw(mod.path, book, chapter, verse);
    if (!raw) return { text: '', isEdited: false };
    const parsed = formatMySwordScripture(raw, {
      modulePath: mod.path,
      bookId: Number(book),
      chapter: Number(chapter),
      verseNum: Number(verse),
      showStrongs: false,
      showMorph: false,
      showLemma: false,
      showTranslit: false,
      showGloss: false,
      showLexCodes: false,
      showFootnotes: false
    });
    return { text: htmlToCleanPlainText(parsed.html), isEdited: false };
  }

  const adapter = getAdapterForModule(mod);
  if (!adapter || typeof adapter.getChapterVerses !== 'function') {
    return { text: '', isEdited: false };
  }
  const chVerses = await adapter.getChapterVerses(mod.path, book, chapter, {
    showStrongs: false,
    showMorph: false,
    showLemma: false,
    showTranslit: false,
    showGloss: false,
    showLexCodes: false,
    showFootnotes: false
  });
  const hit = (Array.isArray(chVerses) ? chVerses : []).find((v) => Number(v.verse) === Number(verse));
  return { text: hit ? htmlToCleanPlainText(hit.html) : '', isEdited: false };
}

function openCompareVersionsModal({ book, chapter, verse }) {
  const allBibles = store.getBibles();
  const activeBible = store.getActiveBible();
  const refLabel = formatReference(book, chapter, verse);

  const modal = openModalShell({ title: `Comparar — ${refLabel}` });
  if (!modal || !modal.body) return;

  if (!allBibles.length) {
    modal.body.innerHTML = '<div class="picker-empty">Nenhuma Bíblia instalada para comparar.</div>';
    return;
  }

  const ordered = activeBible
    ? [activeBible, ...allBibles.filter((m) => m.path !== activeBible.path)]
    : allBibles.slice();

  let searchQuery = '';
  let favsOnly = false;
  let results = [];
  let loadedCount = 0;
  let cancelled = false;

  modal.body.innerHTML = `
    <div class="vam-form-stack">
      <div class="vam-row-inline">
        <input type="search" id="vam-cmp-search" class="vam-input" style="flex:1 1 180px;" placeholder="Filtrar versão..." autocomplete="off" />
        <label style="display:inline-flex;align-items:center;gap:5px;font-size:12.5px;font-weight:500;cursor:pointer;">
          <input type="checkbox" id="vam-cmp-favs" />
          Favoritas ★
        </label>
        <button type="button" class="vam-mini-btn" id="vam-cmp-copy-all">Copiar todas</button>
      </div>
      <div id="vam-cmp-meta" style="font-size:12px;color:var(--text-muted);">Carregando versões (0/${ordered.length})...</div>
      <div id="vam-cmp-list" class="vam-form-stack"></div>
    </div>
  `;

  const searchInp = modal.body.querySelector('#vam-cmp-search');
  const favsChk = modal.body.querySelector('#vam-cmp-favs');
  const metaEl = modal.body.querySelector('#vam-cmp-meta');
  const listEl = modal.body.querySelector('#vam-cmp-list');

  function getFiltered() {
    const q = searchQuery.trim().toLowerCase();
    return results.filter((it) => {
      if (favsOnly && !it.mod.isFavorite && (!activeBible || it.mod.path !== activeBible.path)) return false;
      if (q) {
        const hay = `${it.mod.abbr || ''} ${it.mod.title || ''} ${it.text || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }

  function renderList() {
    if (!modal.body.isConnected) {
      cancelled = true;
      return;
    }
    const filtered = getFiltered();
    if (metaEl) {
      metaEl.textContent = loadedCount < ordered.length
        ? `Carregando versões (${loadedCount}/${ordered.length}) • ${filtered.length} ${Number(filtered.length)===1?'exibida':'exibidas'}`
        : `${filtered.length} versão(ões) com ${refLabel}`;
    }
    if (!listEl) return;

    if (!filtered.length) {
      listEl.innerHTML = loadedCount < ordered.length
        ? '<div class="picker-empty">Consultando versões instaladas...</div>'
        : '<div class="picker-empty">Nenhuma versão encontrada para este filtro.</div>';
      return;
    }

    listEl.innerHTML = filtered.map((it, idx) => {
      const isAct = Boolean(activeBible && activeBible.path === it.mod.path);
      const lbls = getModuleDisplayLabels(it.mod, 'bible');
      return `
        <article class="vam-card${isAct ? ' is-current' : ''}">
          <div class="vam-row-inline" style="justify-content:space-between;">
            <div style="min-width:0;">
              <strong style="font-size:13.8px;color:var(--accent);">${escapeHtml(lbls.primary)}${it.mod.isFavorite ? ' ★' : ''}</strong>
              ${lbls.secondary ? `<div style="font-size:11.4px;color:var(--text-muted);">${escapeHtml(lbls.secondary)}</div>` : ''}
            </div>
            <div class="vam-row-inline">
              <button type="button" class="vam-mini-btn" data-cmp-copy="${idx}">Copiar</button>
              ${!isAct ? `<button type="button" class="vam-mini-btn" data-cmp-use="${escapeHtml(it.mod.path)}">Usar</button>` : '<span style="font-size:11px;font-weight:600;color:var(--accent);">Ativa</span>'}
            </div>
          </div>
          <div class="vam-cmp-text">${escapeHtml(it.text)}</div>
        </article>
      `;
    }).join('');
  }

  searchInp?.addEventListener('input', () => {
    searchQuery = searchInp.value || '';
    renderList();
  });

  favsChk?.addEventListener('change', () => {
    favsOnly = Boolean(favsChk.checked);
    renderList();
  });

  modal.body.querySelector('#vam-cmp-copy-all')?.addEventListener('click', async () => {
    const filtered = getFiltered();
    if (!filtered.length) return;
    const out = [
      refLabel,
      ...filtered.map((it) => `${getModuleDisplayLabels(it.mod, 'bible').primary}: ${it.text}`)
    ].join('\n\n');
    const ok = await copyTextToClipboard(out);
    eventBus.emit(EVENTS.TOAST, ok ? `Comparação de ${filtered.length} versão(ões) copiada.` : 'Falha ao copiar.');
  });

  listEl?.addEventListener('click', async (ev) => {
    const copyBtn = ev.target.closest('[data-cmp-copy]');
    if (copyBtn) {
      const it = getFiltered()[Number(copyBtn.getAttribute('data-cmp-copy'))];
      if (!it) return;
      const lbl = getModuleDisplayLabels(it.mod, 'bible').primary;
      const ok = await copyTextToClipboard(`${refLabel} (${lbl})\n${it.text}`);
      eventBus.emit(EVENTS.TOAST, ok ? `Copiado (${lbl}).` : 'Falha ao copiar.');
      return;
    }

    const useBtn = ev.target.closest('[data-cmp-use]');
    if (useBtn) {
      const path = useBtn.getAttribute('data-cmp-use') || '';
      if (path) {
        closeModal();
        store.setActiveModule(path);
      }
    }
  });

  (async () => {
    const concurrency = 5;
    let cursor = 0;

    async function worker() {
      while (!cancelled && cursor < ordered.length) {
        const mod = ordered[cursor++];
        try {
          const hit = await fetchSingleVersePlainText(mod, book, chapter, verse);
          if (hit && hit.text) {
            results.push({ mod, text: hit.text, isEdited: hit.isEdited });
          }
        } catch (err) {
          // ignora módulo sem este versículo
        } finally {
          loadedCount++;
          renderList();
        }
      }
    }

    await Promise.all(Array.from({ length: Math.min(concurrency, ordered.length) }, () => worker()));
  })();
}

// ============================================================================
// SUBMODAL: ADICIONAR A ESTUDO
// ============================================================================

function openAddToStudyModal({ book, chapter, verse, refLabel, bibleLabel, verseText }) {
  const modal = openModalShell({ title: `Adicionar a estudo — ${refLabel}` });
  if (!modal || !modal.body) return;

  let studies = listStudies();
  let selectedStudyId = studies[0] ? studies[0].id : '';
  let selectedSectionId = (studies[0] && studies[0].sections && studies[0].sections[0])
    ? studies[0].sections[0].id
    : '';
  let placement = 'end';
  let commentDraft = '';
  let creatingNew = !studies.length;

  function render() {
    studies = listStudies();
    const activeStudy = studies.find((s) => s.id === selectedStudyId) || studies[0] || null;
    if (activeStudy && activeStudy.id !== selectedStudyId) {
      selectedStudyId = activeStudy.id;
    }
    const sections = activeStudy && Array.isArray(activeStudy.sections) ? activeStudy.sections : [];
    if (sections.length && !sections.some((sc) => sc.id === selectedSectionId)) {
      selectedSectionId = sections[0].id;
    }

    modal.body.innerHTML = `
      <div class="vam-form-stack">
        <div class="vam-preview-box" style="max-height:110px;">
          <strong>${escapeHtml(refLabel)}${bibleLabel ? ` (${escapeHtml(bibleLabel)})` : ''}</strong>\n${escapeHtml(verseText)}
        </div>

        <div class="vam-row-inline" style="justify-content:space-between;">
          <strong style="font-size:13.5px;">Estudos escritos (${studies.length})</strong>
          <button type="button" class="vam-mini-btn" id="vam-std-toggle-new">
            ${creatingNew ? 'Escolher estudo existente' : '+ Novo estudo'}
          </button>
        </div>

        ${creatingNew ? `
          <div class="vam-card">
            <strong style="font-size:13.5px;">Criar novo estudo</strong>
            <input type="text" id="vam-new-std-title" class="vam-input" placeholder="Título do estudo (ex.: Criação em Gênesis)" />
            <input type="text" id="vam-new-std-sec" class="vam-input" value="Introdução, Desenvolvimento, Conclusão" placeholder="Seções separadas por vírgula" />
            <div class="vam-row-inline" style="justify-content:flex-end;">
              <button type="button" class="primary-btn" id="vam-new-std-create">Criar estudo</button>
            </div>
          </div>
        ` : (studies.length ? `
          <div class="vam-form-stack">
            <div>
              <div style="font-size:12px;font-weight:600;color:var(--text-muted);margin-bottom:4px;">Selecione o estudo</div>
              <select class="vam-select" id="vam-std-select">
                ${studies.map((s) => {
                  const totalItems = (s.sections || []).reduce((acc, sc) => acc + ((sc.items && sc.items.length) || 0), 0);
                  return `<option value="${escapeHtml(s.id)}" ${s.id === selectedStudyId ? 'selected' : ''}>${escapeHtml(s.title)} (${totalItems} ${Number(totalItems)===1?'trecho':'trechos'})</option>`;
                }).join('')}
              </select>
            </div>

            <div>
              <div style="font-size:12px;font-weight:600;color:var(--text-muted);margin-bottom:4px;">Onde enviar dentro do estudo</div>
              <div class="vam-row-inline">
                <select class="vam-select" id="vam-sec-select" style="flex:1 1 180px;">
                  ${sections.map((sc) => `<option value="${escapeHtml(sc.id)}" ${sc.id === selectedSectionId ? 'selected' : ''}>${escapeHtml(sc.title)} (${(sc.items || []).length})</option>`).join('')}
                </select>
                <select class="vam-select" id="vam-place-select" style="flex:0 1 150px;">
                  <option value="end" ${placement === 'end' ? 'selected' : ''}>No final</option>
                  <option value="start" ${placement === 'start' ? 'selected' : ''}>No início</option>
                </select>
              </div>
              <div class="vam-row-inline" style="margin-top:6px;">
                <input type="text" id="vam-add-sec-inp" class="vam-input" style="flex:1 1 170px;min-height:34px;" placeholder="Nova seção neste estudo..." />
                <button type="button" class="vam-mini-btn" id="vam-add-sec-btn">+ Seção</button>
              </div>
            </div>

            <div>
              <div style="font-size:12px;font-weight:600;color:var(--text-muted);margin-bottom:4px;">Anotação opcional para este trecho</div>
              <textarea id="vam-std-comment" class="vam-textarea" style="min-height:76px;" placeholder="Escreva um comentário opcional...">${escapeHtml(commentDraft)}</textarea>
            </div>

            <div class="vam-row-inline" style="justify-content:flex-end;">
              <button type="button" class="secondary-btn" id="vam-std-cancel">Cancelar</button>
              <button type="button" class="primary-btn" id="vam-std-save">Enviar ao estudo</button>
            </div>
          </div>
        ` : '')}
      </div>
    `;

    modal.body.querySelector('#vam-std-toggle-new')?.addEventListener('click', () => {
      creatingNew = !creatingNew;
      render();
    });

    modal.body.querySelector('#vam-new-std-create')?.addEventListener('click', () => {
      const titleVal = modal.body.querySelector('#vam-new-std-title')?.value || '';
      const secRaw = modal.body.querySelector('#vam-new-std-sec')?.value || '';
      const secNames = secRaw.split(',').map((s) => s.trim()).filter(Boolean);
      const created = createStudy({ title: titleVal, sectionTitles: secNames });
      selectedStudyId = created.id;
      selectedSectionId = created.sections[0] ? created.sections[0].id : '';
      creatingNew = false;
      render();
    });

    modal.body.querySelector('#vam-std-select')?.addEventListener('change', (ev) => {
      selectedStudyId = ev.target.value || '';
      selectedSectionId = '';
      render();
    });

    modal.body.querySelector('#vam-sec-select')?.addEventListener('change', (ev) => {
      selectedSectionId = ev.target.value || '';
    });

    modal.body.querySelector('#vam-place-select')?.addEventListener('change', (ev) => {
      placement = ev.target.value === 'start' ? 'start' : 'end';
    });

    modal.body.querySelector('#vam-std-comment')?.addEventListener('input', (ev) => {
      commentDraft = ev.target.value || '';
    });

    modal.body.querySelector('#vam-add-sec-btn')?.addEventListener('click', () => {
      const inp = modal.body.querySelector('#vam-add-sec-inp');
      const secName = inp ? inp.value.trim() : '';
      if (!secName || !selectedStudyId) return;
      const newSec = addSectionToStudy(selectedStudyId, secName);
      if (newSec) selectedSectionId = newSec.id;
      render();
    });

    modal.body.querySelector('#vam-std-cancel')?.addEventListener('click', closeModal);
    modal.body.querySelector('#vam-std-save')?.addEventListener('click', () => {
      if (!selectedStudyId) return;
      const res = addVerseToStudy({
        studyId: selectedStudyId,
        sectionId: selectedSectionId,
        placement,
        book,
        chapter,
        verse,
        refLabel,
        bibleLabel,
        text: verseText,
        comment: commentDraft
      });
      closeModal();
      eventBus.emit(EVENTS.TOAST, `Enviado para "${res.study.title}" → ${res.section.title}.`);
    });
  }

  render();
}

// ============================================================================
// SUBMODAL: ADICIONAR A NOTA (ENVIA À NOTA ABERTA OU OFERECE OPÇÕES DE NOTAS)
// ============================================================================

async function handleAddToNoteAction({
  book,
  chapter,
  verse,
  refLabel,
  bibleLabel,
  verseText,
  forcePicker = false,
  onNotesChanged = () => {}
}) {
  if (!forcePicker) {
    const openNote = await getActiveOpenNote();
    if (openNote) {
      await appendVerseToExistingNote(openNote.id, {
        book,
        chapter,
        verse,
        refLabel,
        bibleLabel,
        text: verseText,
        keepOpen: true
      });
      onNotesChanged();
      eventBus.emit(EVENTS.TOAST, `Adicionado à nota aberta: "${openNote.title}".`);
      return;
    }
  }

  const allNotes = await listAllExegesisNotes().catch(() => []);
  const modal = openModalShell({ title: `Adicionar a nota — ${refLabel}` });
  if (!modal || !modal.body) return;

  let searchQuery = '';
  let keepOpen = true;
  let newTitle = `Nota — ${refLabel}`;
  let newComment = '';
  let showNewForm = !allNotes.length;
  // Ideia da captura do Fabio (20/12/2026), no padrao do Go Bible:
  // De/Ate (faixa de versiculos), Titulo, Data e Hora ao criar a nota.
  // Sem campo de etiquetas neste formulario.
  const maxVerse = Math.max(verse, getChapterMaxVerse(book, chapter) || verse);
  let newFromVerse = verse;
  let newToVerse = verse;
  const nowLocal = new Date();
  const pad2 = (n) => String(n).padStart(2, '0');
  let newDate = `${nowLocal.getFullYear()}-${pad2(nowLocal.getMonth() + 1)}-${pad2(nowLocal.getDate())}`;
  let newTime = `${pad2(nowLocal.getHours())}:${pad2(nowLocal.getMinutes())}`;
  const versePreview = (v) => (v === verse && verseText
    ? `${formatReference(book, chapter, v)} — ${verseText}`
    : formatReference(book, chapter, v));

  function render() {
    const q = searchQuery.trim().toLowerCase();
    const filtered = allNotes.filter((n) => {
      if (!q) return true;
      return `${n.title || ''} ${n.body || ''}`.toLowerCase().includes(q);
    });
    const curOpenId = getOpenNoteId();

    modal.body.innerHTML = `
      <div class="vam-form-stack">
        <div class="vam-preview-box" style="max-height:105px;">
          <strong>${escapeHtml(refLabel)}${bibleLabel ? ` (${escapeHtml(bibleLabel)})` : ''}</strong>\n${escapeHtml(verseText)}
        </div>

        <label style="display:inline-flex;align-items:center;gap:6px;font-size:13px;font-weight:500;cursor:pointer;">
          <input type="checkbox" id="vam-note-keep-open" ${keepOpen ? 'checked' : ''} />
          Manter nota aberta para receber os próximos versículos automaticamente
        </label>

        <div class="vam-row-inline" style="justify-content:space-between;">
          <strong style="font-size:13.5px;">Suas notas (${allNotes.length})</strong>
          <button type="button" class="vam-mini-btn" id="vam-note-toggle-new">
            ${showNewForm ? 'Ver notas existentes' : '+ Criar nova nota'}
          </button>
        </div>

        ${showNewForm ? `
          <div class="vam-card">
            <strong style="font-size:13.5px;">Nova nota</strong>
            <label style="font-size:12.5px;font-weight:600;">De
              <span class="vam-row-inline" style="margin-top:4px;">
                <input type="number" id="vam-note-from" class="vam-input" style="flex:0 0 84px;" min="1" max="${maxVerse}" value="${newFromVerse}" aria-label="Versículo inicial" />
                <span id="vam-note-from-preview" style="flex:1 1 180px;font-size:12.5px;color:var(--text-muted);">${escapeHtml(versePreview(newFromVerse))}</span>
              </span>
            </label>
            <label style="font-size:12.5px;font-weight:600;">Até
              <span class="vam-row-inline" style="margin-top:4px;">
                <input type="number" id="vam-note-to" class="vam-input" style="flex:0 0 84px;" min="1" max="${maxVerse}" value="${newToVerse}" aria-label="Versículo final" />
                <span id="vam-note-to-preview" style="flex:1 1 180px;font-size:12.5px;color:var(--text-muted);">${escapeHtml(versePreview(newToVerse))}</span>
              </span>
            </label>
            <label style="font-size:12.5px;font-weight:600;">Título
              <input type="text" id="vam-note-new-title" class="vam-input" style="margin-top:4px;" value="${escapeHtml(newTitle)}" placeholder="Título da nota" />
            </label>
            <div class="vam-row-inline">
              <label style="flex:1 1 150px;font-size:12.5px;font-weight:600;">Data
                <input type="date" id="vam-note-date" class="vam-input" style="margin-top:4px;" value="${newDate}" />
              </label>
              <label style="flex:1 1 110px;font-size:12.5px;font-weight:600;">Hora
                <input type="time" id="vam-note-time" class="vam-input" style="margin-top:4px;" value="${newTime}" />
              </label>
            </div>
            <textarea id="vam-note-new-comment" class="vam-textarea" style="min-height:84px;" placeholder="Comentário opcional...">${escapeHtml(newComment)}</textarea>
            <div class="vam-row-inline" style="justify-content:flex-end;">
              <button type="button" class="secondary-btn" id="vam-note-cancel">Cancelar</button>
              <button type="button" class="primary-btn" id="vam-note-create-btn">Salvar</button>
            </div>
          </div>
        ` : `
          <input type="search" id="vam-note-search" class="vam-input" value="${escapeHtml(searchQuery)}" placeholder="Buscar nota..." autocomplete="off" />
          <div class="vam-form-stack" id="vam-note-list" style="max-height:260px;overflow-y:auto;">
            ${filtered.length
              ? filtered.map((n) => `
                  <button type="button" class="cmp-modal-item" data-pick-note-id="${escapeHtml(n.id)}">
                    <span class="cmp-modal-item-text">
                      <span>${escapeHtml(n.title || 'Nota')}${n.id === curOpenId ? ' (Aberta)' : ''}</span>
                      ${n.body ? `<span class="cmp-modal-item-sub">${escapeHtml(n.body.slice(0, 100))}</span>` : ''}
                    </span>
                    <span class="cmp-modal-arrow">&rsaquo;</span>
                  </button>
                `).join('')
              : '<div class="picker-empty">Nenhuma nota encontrada.</div>'}
          </div>
        `}
      </div>
    `;

    modal.body.querySelector('#vam-note-keep-open')?.addEventListener('change', (ev) => {
      keepOpen = Boolean(ev.target.checked);
    });

    modal.body.querySelector('#vam-note-toggle-new')?.addEventListener('click', () => {
      showNewForm = !showNewForm;
      render();
    });

    modal.body.querySelector('#vam-note-search')?.addEventListener('input', (ev) => {
      // UX-6: atualizar só a lista, sem redesenhar o modal e matar
      // o foco/teclado do campo de busca a cada letra.
      searchQuery = ev.target.value || '';
      const q = searchQuery.trim().toLowerCase();
      const filteredNow = allNotes.filter((n) => !q
        || `${n.title || ''} ${n.body || ''}`.toLowerCase().includes(q));
      const curOpenIdNow = getOpenNoteId();
      const listEl = modal.body.querySelector('#vam-note-list');
      if (!listEl) { render(); return; }
      listEl.innerHTML = filteredNow.length
        ? filteredNow.map((n) => `
            <button type="button" class="cmp-modal-item" data-pick-note-id="${escapeHtml(n.id)}">
              <span class="cmp-modal-item-text">
                <span>${escapeHtml(n.title || 'Nota')}${n.id === curOpenIdNow ? ' (Aberta)' : ''}</span>
                ${n.body ? `<span class="cmp-modal-item-sub">${escapeHtml(n.body.slice(0, 100))}</span>` : ''}
              </span>
              <span class="cmp-modal-arrow">&rsaquo;</span>
            </button>`).join('')
        : '<div class="picker-empty">Nenhuma nota encontrada.</div>';
      bindPickNoteButtons();
    });

    modal.body.querySelector('#vam-note-new-title')?.addEventListener('input', (ev) => {
      newTitle = ev.target.value || '';
    });

    const clampVerse = (v) => Math.min(maxVerse, Math.max(1, Math.trunc(Number(v) || verse)));
    modal.body.querySelector('#vam-note-from')?.addEventListener('input', (ev) => {
      newFromVerse = clampVerse(ev.target.value);
      const prev = modal.body.querySelector('#vam-note-from-preview');
      if (prev) prev.textContent = versePreview(newFromVerse);
    });
    modal.body.querySelector('#vam-note-to')?.addEventListener('input', (ev) => {
      newToVerse = clampVerse(ev.target.value);
      const prev = modal.body.querySelector('#vam-note-to-preview');
      if (prev) prev.textContent = versePreview(newToVerse);
    });
    modal.body.querySelector('#vam-note-date')?.addEventListener('input', (ev) => {
      newDate = ev.target.value || newDate;
    });
    modal.body.querySelector('#vam-note-time')?.addEventListener('input', (ev) => {
      newTime = ev.target.value || newTime;
    });

    modal.body.querySelector('#vam-note-new-comment')?.addEventListener('input', (ev) => {
      newComment = ev.target.value || '';
    });

    modal.body.querySelector('#vam-note-cancel')?.addEventListener('click', closeModal);
    modal.body.querySelector('#vam-note-create-btn')?.addEventListener('click', async () => {
      const fromVerse = Math.min(newFromVerse, newToVerse);
      const toVerse = Math.max(newFromVerse, newToVerse);
      const when = new Date(`${newDate}T${newTime || '00:00'}`);
      const saved = await createNoteWithVerse({
        title: newTitle,
        comment: newComment,
        book,
        chapter,
        verse: fromVerse,
        verseEnd: toVerse,
        refLabel: formatReference(book, chapter, fromVerse),
        bibleLabel,
        text: fromVerse === verse ? verseText : '',
        createdAt: Number.isNaN(when.getTime()) ? 0 : when.getTime(),
        keepOpen
      });
      closeModal();
      onNotesChanged();
      eventBus.emit(EVENTS.TOAST, `Nota "${saved.title}" criada${keepOpen ? ' e mantida aberta' : ''}.`);
    });

    bindPickNoteButtons();
  }

  function bindPickNoteButtons() {
    modal.body.querySelectorAll('[data-pick-note-id]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const nid = btn.getAttribute('data-pick-note-id') || '';
        if (!nid) return;
        const saved = await appendVerseToExistingNote(nid, {
          book,
          chapter,
          verse,
          refLabel,
          bibleLabel,
          text: verseText,
          keepOpen
        });
        closeModal();
        onNotesChanged();
        eventBus.emit(EVENTS.TOAST, `Adicionado à nota "${saved.title}"${keepOpen ? ' (aberta)' : ''}.`);
      });
    });
  }

  render();
}

/**
 * Abre o visualizador/editor rápido de uma nota do usuário no Leitor Bíblico.
 */
export function openUserNoteQuickEditor(note, { onSaved = () => {}, onDeleted = () => {} } = {}) {
  if (!note || !note.id) return;
  const modal = openModalShell({ title: note.title || 'Nota' });
  if (!modal || !modal.body) return;

  let titleVal = note.title || '';
  let bodyVal = note.body || '';
  let isOpen = getOpenNoteId() === note.id;

  const createdLabel = (() => {
    const when = new Date(Number(note.createdAt) || 0);
    if (!Number(note.createdAt) || Number.isNaN(when.getTime())) return '';
    return when.toLocaleString('pt-BR', {
      day: 'numeric', month: 'long', year: 'numeric',
      hour: '2-digit', minute: '2-digit'
    });
  })();

  function bindDelete() {
    modal.body.querySelector('#vam-qnote-delete')?.addEventListener('click', async () => {
      const title = titleVal.trim() || note.title || 'Sem título';
      if (!window.confirm(`Excluir permanentemente a nota "${title}"?`)) return;
      if (getOpenNoteId() === note.id) clearOpenNoteId();
      try {
        const raw = window.localStorage.getItem('estudo_biblico_exegesis_simple_notes_v1');
        const list = raw ? JSON.parse(raw) : [];
        if (Array.isArray(list)) {
          window.localStorage.setItem(
            'estudo_biblico_exegesis_simple_notes_v1',
            JSON.stringify(list.filter((n) => n && n.id !== note.id))
          );
        }
      } catch (err) { /* cache local é só espelho; o banco exclui */ }
      await deleteExegesisNote(note.id).catch(() => {});
      closeModal();
      onDeleted(note.id);
      onSaved(null);
      eventBus.emit(EVENTS.TOAST, 'Nota excluída permanentemente.');
    });
  }

  // Tocar na etiqueta da nota abre em leitura (20/12/2026, ordem do Fabio);
  // Editar passa para o formulário, sem perder nenhuma função dele.
  function renderRead() {
    modal.body.innerHTML = `
      <div class="vam-form-stack">
        ${createdLabel ? `<div style="font-size:13px;color:var(--text-muted);">${escapeHtml(createdLabel)}</div>` : ''}
        <div class="vam-preview-box" style="max-height:52vh;font-size:var(--reader-font-size, 19px);line-height:1.6;">${bodyVal.trim() ? escapeHtml(bodyVal) : '<span style="color:var(--text-muted);">Nota sem texto.</span>'}</div>
        <div class="vam-row-inline" style="justify-content:space-between;">
          <button type="button" class="secondary-btn" id="vam-qnote-delete" style="color:#c62828;">Excluir nota</button>
          <span style="display:inline-flex;gap:8px;">
            <button type="button" class="secondary-btn" id="vam-qnote-close">Fechar</button>
            <button type="button" class="primary-btn" id="vam-qnote-edit">Editar</button>
          </span>
        </div>
      </div>
    `;
    modal.body.querySelector('#vam-qnote-close')?.addEventListener('click', closeModal);
    modal.body.querySelector('#vam-qnote-edit')?.addEventListener('click', renderEdit);
    bindDelete();
  }

  function renderEdit() {
    modal.body.innerHTML = `
      <div class="vam-form-stack">
        <input type="text" id="vam-qnote-title" class="vam-input" value="${escapeHtml(titleVal)}" placeholder="Título da nota" />
        <textarea id="vam-qnote-body" class="vam-textarea" style="min-height:190px;" placeholder="Texto da nota...">${escapeHtml(bodyVal)}</textarea>
        <label style="display:inline-flex;align-items:center;gap:6px;font-size:13px;font-weight:500;cursor:pointer;">
          <input type="checkbox" id="vam-qnote-open" ${isOpen ? 'checked' : ''} />
          Manter esta nota aberta para receber versículos diretamente
        </label>
        <div class="vam-row-inline" style="justify-content:space-between;">
          <button type="button" class="secondary-btn" id="vam-qnote-delete" style="color:#c62828;">Excluir nota</button>
          <span style="display:inline-flex;gap:8px;">
            <button type="button" class="secondary-btn" id="vam-qnote-cancel">Cancelar</button>
            <button type="button" class="primary-btn" id="vam-qnote-save">Salvar nota</button>
          </span>
        </div>
      </div>
    `;

    modal.body.querySelector('#vam-qnote-title')?.addEventListener('input', (ev) => {
      titleVal = ev.target.value || '';
    });
    modal.body.querySelector('#vam-qnote-body')?.addEventListener('input', (ev) => {
      bodyVal = ev.target.value || '';
    });
    modal.body.querySelector('#vam-qnote-open')?.addEventListener('change', (ev) => {
      isOpen = Boolean(ev.target.checked);
    });
    modal.body.querySelector('#vam-qnote-cancel')?.addEventListener('click', closeModal);
    bindDelete();
    modal.body.querySelector('#vam-qnote-save')?.addEventListener('click', async () => {
      const saved = await saveExegesisNote({
        ...note,
        title: titleVal.trim() || 'Nota',
        body: bodyVal.trim()
      });
      if (isOpen) setOpenNoteId(saved.id);
      else if (getOpenNoteId() === saved.id) clearOpenNoteId();
      closeModal();
      onSaved(saved);
      eventBus.emit(EVENTS.TOAST, 'Nota atualizada.');
    });
    modal.body.querySelector('#vam-qnote-body')?.focus();
  }

  renderRead();
}

// ============================================================================
// SUBMODAL: EDITAR TEXTO DO VERSÍCULO (CAMADA LOCAL REVERSÍVEL)
// ============================================================================

function openEditVerseTextModal({
  modulePath,
  bibleLabel,
  book,
  chapter,
  verse,
  refLabel,
  verseText,
  onVerseEdited = () => {}
}) {
  const existingEdit = getVerseTextEdit(modulePath, book, chapter, verse);
  const initialVal = existingEdit ? existingEdit.text : verseText;

  const modal = openModalShell({ title: `Editar texto — ${refLabel}` });
  if (!modal || !modal.body) return;

  modal.body.innerHTML = `
    <div class="vam-form-stack">
      <div style="font-size:12.4px;color:var(--text-muted);line-height:1.45;">
        Módulo: <strong>${escapeHtml(bibleLabel || 'Bíblia')}</strong>. A alteração é salva como camada local do aplicativo, preservando intacto o arquivo original.
      </div>
      <textarea id="vam-edit-area" class="vam-textarea">${escapeHtml(initialVal)}</textarea>
      <div class="vam-row-inline" style="justify-content:space-between;">
        <div>
          ${existingEdit ? '<button type="button" class="danger-btn" id="vam-edit-restore">Restaurar original</button>' : ''}
        </div>
        <div class="vam-row-inline">
          <button type="button" class="secondary-btn" id="vam-edit-cancel">Cancelar</button>
          <button type="button" class="primary-btn" id="vam-edit-save">Salvar texto</button>
        </div>
      </div>
    </div>
  `;

  const area = modal.body.querySelector('#vam-edit-area');
  modal.body.querySelector('#vam-edit-cancel')?.addEventListener('click', closeModal);
  modal.body.querySelector('#vam-edit-restore')?.addEventListener('click', () => {
    clearVerseTextEdit(modulePath, book, chapter, verse);
    closeModal();
    onVerseEdited();
    eventBus.emit(EVENTS.TOAST, `Texto original de ${refLabel} restaurado.`);
  });
  modal.body.querySelector('#vam-edit-save')?.addEventListener('click', () => {
    const nextVal = area ? area.value.trim() : '';
    if (!nextVal) {
      eventBus.emit(EVENTS.TOAST, 'Informe o texto do versículo ou restaure o original.');
      return;
    }
    saveVerseTextEdit(modulePath, book, chapter, verse, nextVal);
    closeModal();
    onVerseEdited();
    eventBus.emit(EVENTS.TOAST, `Texto de ${refLabel} atualizado.`);
  });
}

// ============================================================================
// SUBMODAL: COMENTÁRIOS QUE CONTÊM ESTA PASSAGEM
// ============================================================================

async function openCommentariesForVerseModal({
  book,
  chapter,
  verse,
  refLabel,
  onOpenCommentary = () => {},
  onOpenSources = () => {}
}) {
  const allCmts = store.getCommentaries();
  const modal = openModalShell({ title: `Comentários — ${refLabel}` });
  if (!modal || !modal.body) return;

  if (!allCmts.length) {
    modal.body.innerHTML = `
      <div class="empty-state">
        <h2>Nenhum comentário instalado</h2>
        <p>Adicione arquivos .cmt.mybible em Configurações → Fontes para consultar comentários desta passagem.</p>
        <button type="button" class="primary-btn" id="vam-cmt-sources">Configurar Fontes</button>
      </div>
    `;
    modal.body.querySelector('#vam-cmt-sources')?.addEventListener('click', () => {
      closeModal();
      onOpenSources('commentary');
    });
    return;
  }

  let matches = [];
  let scanDone = 0;
  let scanTotal = allCmts.length;
  let isScanning = false;
  let scanController = null;

  const cached = getCachedCommentariesForPassage(allCmts, book, chapter, verse);
  if (cached) {
    matches = cached;
    scanDone = scanTotal;
  } else {
    const nativeRes = await queryNativeCommentariesForPassage(allCmts, book, chapter, verse).catch(() => null);
    if (!modal.body.isConnected) return;
    if (nativeRes && nativeRes.supported) {
      scanTotal = nativeRes.totalCount || allCmts.length;
      matches = nativeRes.matches || [];
      if (nativeRes.ready) {
        scanDone = scanTotal;
        isScanning = false;
      } else {
        scanDone = nativeRes.indexedCount || 0;
        isScanning = true;
      }
    } else {
      isScanning = true;
    }
  }

  function render() {
    if (!modal.body.isConnected) {
      if (scanController) scanController.abort();
      return;
    }

    const statusLine = isScanning
      ? `Verificando comentários (${scanDone}/${scanTotal}) • ${matches.length} ${Number(matches.length)===1?'encontrado':'encontrados'}`
      : `${matches.length} ${Number(matches.length)===1?'comentário':'comentários'} cobrem ${refLabel}`;

    const rowsHtml = matches.length
      ? matches.map((it, idx) => {
          const lbls = getModuleDisplayLabels(it.module, 'commentary');
          const sub = [it.badge, it.label, lbls.secondary].filter(Boolean).join(' • ');
          return `
            <button type="button" class="cmp-modal-item" data-vam-cmt-idx="${idx}">
              <span class="cmp-modal-item-text">
                <span>${escapeHtml(lbls.primary)}${it.module.isFavorite ? ' ★' : ''}</span>
                ${sub ? `<span class="cmp-modal-item-sub">${escapeHtml(sub)}</span>` : ''}
              </span>
              <span class="cmp-modal-arrow">&rsaquo;</span>
            </button>
          `;
        }).join('')
      : `<div class="picker-empty">${isScanning ? 'Procurando comentários desta passagem...' : `Nenhum comentário instalado cobre ${escapeHtml(refLabel)}.`}</div>`;

    modal.body.innerHTML = `
      <div class="vam-form-stack">
        <div style="font-size:12.4px;color:var(--text-muted);">${escapeHtml(statusLine)}</div>
        <div class="cmp-modal-list">${rowsHtml}</div>
      </div>
    `;

    modal.body.querySelectorAll('[data-vam-cmt-idx]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const chosen = matches[Number(btn.getAttribute('data-vam-cmt-idx'))];
        if (!chosen || !chosen.module) return;
        if (scanController) scanController.abort();
        closeModal();
        onOpenCommentary({
          modulePath: chosen.module.path,
          book,
          chapter,
          verse,
          fromVerse: Number(chosen.fromVerse) || 0,
          toVerse: Number(chosen.toVerse) || 0,
          scopeKind: chosen.scopeKind || 'verse'
        });
      });
    });
  }

  render();

  if (isScanning) {
    scanController = new AbortController();
    const activeCmt = store.getActiveCommentary();
    findCommentariesForPassage(allCmts, book, chapter, verse, {
      activePath: activeCmt ? activeCmt.path : '',
      concurrency: 4,
      signal: scanController.signal,
      onProgress: (done, total, partial) => {
        if (scanController.signal.aborted) return;
        scanDone = done;
        scanTotal = total;
        matches = partial;
        render();
      }
    })
      .then((finalList) => {
        if (scanController.signal.aborted) return;
        isScanning = false;
        scanDone = scanTotal;
        matches = finalList;
        render();
      })
      .catch(() => {
        if (scanController.signal.aborted) return;
        isScanning = false;
        render();
      });
  }
}

// ============================================================================
// LEITURA EM VOZ ALTA A PARTIR DO VERSÍCULO (SEM NÚMEROS DE VERSÍCULO)
// ============================================================================

function buildChapterSpeechFromVerse(startVerse, fallbackVerseText, chapterVerses = []) {
  const fromNum = Number(startVerse) || 1;
  const list = (Array.isArray(chapterVerses) ? chapterVerses : [])
    .filter((v) => v && Number(v.verse) >= fromNum)
    .sort((a, b) => Number(a.verse) - Number(b.verse))
    .map((v) => cleanVerseTextForSpeech(v.plainText))
    .filter(Boolean);

  if (list.length) {
    return list.join('\n');
  }
  return cleanVerseTextForSpeech(fallbackVerseText);
}

// ============================================================================
// MENU PRINCIPAL ⋮ DO VERSÍCULO (DISCRETO, SEM × — TOCAR FORA FECHA)
// ============================================================================

/**
 * Coleta as etiquetas visíveis de um versículo a partir dos botões de
 * ícone já renderizados (data-tag-label/data-tag-count). Etiqueta
 * oculta nas preferências (display:none) não entra — ícone e item de
 * menu somem juntos. Tocar no item clica no próprio botão, então o
 * destino é exatamente o mesmo do ícone.
 */
export function collectVerseTags(verseItemEl) {
  if (!verseItemEl || typeof verseItemEl.querySelectorAll !== 'function') return [];
  const tags = [];
  verseItemEl.querySelectorAll('[data-tag-label]').forEach((btn) => {
    const style = typeof window !== 'undefined' && window.getComputedStyle
      ? window.getComputedStyle(btn)
      : null;
    if (style && (style.display === 'none' || style.visibility === 'hidden')) return;
    const label = String(btn.getAttribute('data-tag-label') || '').trim();
    if (!label) return;
    const countRaw = btn.getAttribute('data-tag-count');
    const count = countRaw === null || countRaw === '' ? null : Number(countRaw);
    tags.push({ label, count: Number.isFinite(count) ? count : null, button: btn });
  });
  return tags;
}

export async function openVerseActionsMenu({
  anchorEl = null,
  book = 1,
  chapter = 1,
  verse = 1,
  modulePath = '',
  bibleLabel = '',
  verseText = '',
  chapterVerses = [],
  onVerseEdited = () => {},
  onNotesChanged = () => {},
  onOpenCommentary = () => {},
  onOpenReferences = () => {},
  onOpenSources = () => {},
  verseTags = [],
  onOpenVerseTag = null
} = {}) {
  closeVerseActionsMenu();
  const mySeq = ++openMenuSeq;
  claimMenu('verse-actions', anchorEl);
  ensureVerseActionsMenuStyles();

  const refLabel = formatReference(book, chapter, verse);
  const openNote = await getActiveOpenNote().catch(() => null);
  if (mySeq !== openMenuSeq) return; // toque duplo: só o último menu monta

  const backdrop = document.createElement('div');
  backdrop.className = 'vam-backdrop';
  backdrop.setAttribute('data-bref-skip', '1');
  backdrop.setAttribute('data-ai-no-translate', '1');

  const panel = document.createElement('div');
  panel.className = 'vam-panel';
  panel.setAttribute('role', 'menu');
  panel.setAttribute('aria-label', `Ações para ${refLabel}`);

  const vw = window.innerWidth || 360;
  const vh = window.innerHeight || 640;
  const panelW = Math.min(296, vw - 24);
  const tagList = Array.isArray(verseTags) ? verseTags.filter((t) => t && t.label) : [];
  const estH = (openNote ? 502 : 462) + (tagList.length ? 34 + tagList.length * 39 : 0);

  let left = Math.round((vw - panelW) / 2);
  let top = Math.max(58, Math.round((vh - estH) / 2));

  if (anchorEl && typeof anchorEl.getBoundingClientRect === 'function') {
    const rect = anchorEl.getBoundingClientRect();
    left = Math.max(12, Math.min(vw - panelW - 12, Math.round(rect.right - panelW)));
    const below = Math.round(rect.bottom + 6);
    if (below + estH <= vh - 12) {
      top = Math.max(56, below);
    } else {
      top = Math.max(56, Math.min(vh - estH - 12, Math.round(rect.top - estH - 6)));
    }
  }

  panel.style.left = `${left}px`;
  panel.style.top = `${top}px`;

  panel.innerHTML = `
    <div class="vam-head">
      <span class="vam-ref-title">${escapeHtml(refLabel)}</span>
    </div>
    <div class="vam-list">
      <button type="button" class="vam-item" data-vam-act="read">
        <span>Ler</span>
      </button>
      <button type="button" class="vam-item" data-vam-act="copy">
        <span>Copiar</span>
      </button>
      <button type="button" class="vam-item" data-vam-act="copy_range">
        <span>Copiar intervalo</span>
      </button>
      <button type="button" class="vam-item" data-vam-act="compare">
        <span>Comparar</span>
      </button>
      <button type="button" class="vam-item" data-vam-act="add_study">
        <span>Adicionar a estudo</span>
      </button>
      <button type="button" class="vam-item" data-vam-act="add_note">
        <span>Adicionar a nota</span>
        ${openNote ? `<span class="vam-item-sub">Enviar para nota aberta: ${escapeHtml(openNote.title)}</span>` : ''}
      </button>
      <button type="button" class="vam-item" data-vam-act="edit_text">
        <span>Editar texto</span>
      </button>
      <button type="button" class="vam-item" data-vam-act="commentary">
        <span>Comentário</span>
      </button>
      <button type="button" class="vam-item" data-vam-act="variantes-impacto">
        <span>Variantes e impacto</span>
      </button>
      <button type="button" class="vam-item" data-vam-act="perguntas-traducao">
        <span>Perguntas de tradução</span>
      </button>
      <button type="button" class="vam-item" data-vam-act="at-lxx-nt">
        <span>AT × LXX × NT</span>
      </button>
      <button type="button" class="vam-item" data-vam-act="dossie-passagem">
        <span>Dossiê da passagem</span>
      </button>
      <button type="button" class="vam-item" data-vam-act="ecos-lexicais">
        <span>Ecos lexicais</span>
      </button>
      <button type="button" class="vam-item" data-vam-act="realia-capitulo">
        <span>Plantas, animais e objetos do capítulo</span>
      </button>
      <button type="button" class="vam-item" data-vam-act="rede-catena">
        <span>Rede da Catena</span>
      </button>
      <button type="button" class="vam-item" data-vam-act="grafo">
        <span>Ver no grafo</span>
      </button>
      <button type="button" class="vam-item" data-vam-act="biblioteca">
        <span>Onde aparece na Biblioteca</span>
      </button>
      <button type="button" class="vam-item" data-vam-act="sentido">
        <span>Buscar por sentido</span>
      </button>
      <button type="button" class="vam-item" data-vam-act="citacao">
        <span>Identificar citação</span>
      </button>
      ${tagList.length ? `
        <div class="vam-tags-head">ETIQUETAS</div>
        ${tagList.map((tag, idx) => `
          <button type="button" class="vam-item vam-tag-item" data-vam-tag-idx="${idx}">
            <span>${escapeHtml(tag.label)}</span>
            ${tag.count !== null && tag.count !== undefined ? `<span class="vam-tag-count">${escapeHtml(String(tag.count))}</span>` : ''}
          </button>
        `).join('')}
      ` : ''}
    </div>
    ${openNote ? `
      <div class="vam-open-note-bar">
        <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">Nota aberta: <strong>${escapeHtml(openNote.title)}</strong></span>
        <div style="display:inline-flex;gap:4px;flex-shrink:0;">
          <button type="button" class="vam-mini-btn" id="vam-pick-other-note">Outra</button>
          <button type="button" class="vam-mini-btn" id="vam-close-open-note">Fechar</button>
        </div>
      </div>
    ` : ''}
  `;

  document.body.appendChild(backdrop);
  document.body.appendChild(panel);

  const close = () => {
    backdrop.remove();
    panel.remove();
    window.removeEventListener('keydown', onKey);
    activeMenuCleanup = null;
  };
  const onKey = (ev) => {
    if (ev.key === 'Escape') close();
  };

  backdrop.addEventListener('click', close);
  window.addEventListener('keydown', onKey);
  activeMenuCleanup = close;

  panel.querySelector('#vam-pick-other-note')?.addEventListener('click', () => {
    close();
    handleAddToNoteAction({
      book, chapter, verse, refLabel, bibleLabel, verseText,
      forcePicker: true,
      onNotesChanged
    });
  });

  panel.querySelector('#vam-close-open-note')?.addEventListener('click', () => {
    clearOpenNoteId();
    close();
    eventBus.emit(EVENTS.TOAST, 'Nota aberta fechada.');
  });

  panel.addEventListener('click', async (ev) => {
    const tagBtn = ev.target.closest('[data-vam-tag-idx]');
    if (tagBtn) {
      const tag = tagList[Number(tagBtn.getAttribute('data-vam-tag-idx'))];
      close();
      if (tag) {
        if (typeof onOpenVerseTag === 'function') onOpenVerseTag(tag);
        else if (tag.button && typeof tag.button.click === 'function') tag.button.click();
      }
      return;
    }
    const btn = ev.target.closest('[data-vam-act]');
    if (!btn) return;
    const act = btn.getAttribute('data-vam-act');
    close();

    if (act === 'read') {
      const speechText = buildChapterSpeechFromVerse(verse, verseText, chapterVerses);
      if (!speechText) {
        eventBus.emit(EVENTS.TOAST, 'Nenhum texto legível encontrado neste versículo.');
        return;
      }
      window.dispatchEvent(new CustomEvent('app:tts-speak', {
        detail: {
          text: speechText,
          title: refLabel,
          contextKey: `bible:${book}:${chapter}:v${verse}`
        }
      }));
    } else if (act === 'copy') {
      const payload = bibleLabel
        ? `${refLabel} (${bibleLabel})\n${verseText}`
        : `${refLabel}\n${verseText}`;
      const ok = await copyTextToClipboard(payload);
      eventBus.emit(EVENTS.TOAST, ok ? `${refLabel} copiado.` : 'Não foi possível copiar.');
    } else if (act === 'copy_range') {
      openCopyRangeModal({ book, chapter, verse, bibleLabel, chapterVerses });
    } else if (act === 'compare') {
      openCompareVersionsModal({ book, chapter, verse });
    } else if (act === 'add_study') {
      openAddToStudyModal({ book, chapter, verse, refLabel, bibleLabel, verseText });
    } else if (act === 'add_note') {
      await handleAddToNoteAction({
        book, chapter, verse, refLabel, bibleLabel, verseText,
        forcePicker: false,
        onNotesChanged
      });
    } else if (act === 'edit_text') {
      openEditVerseTextModal({
        modulePath, bibleLabel, book, chapter, verse, refLabel, verseText, onVerseEdited
      });
    } else if (act === 'commentary') {
      openCommentariesForVerseModal({
        book, chapter, verse, refLabel, onOpenCommentary, onOpenSources
      });
    } else if (act === 'ecos-lexicais') {
      window.dispatchEvent(new CustomEvent('app:open-visual-studio', {
        detail: {
          initialTab: 'ecos-lexicais',
          initialBook: book, initialChapter: chapter, initialVerse: verse
        }
      }));
    } else if (act === 'realia-capitulo') {
      window.dispatchEvent(new CustomEvent('app:open-visual-studio', {
        detail: {
          initialTab: 'realia-capitulo',
          initialBook: book, initialChapter: chapter, initialVerse: verse
        }
      }));
    } else if (act === 'rede-catena') {
      window.dispatchEvent(new CustomEvent('app:open-visual-studio', {
        detail: {
          initialTab: 'rede-catena',
          initialBook: book, initialChapter: chapter, initialVerse: verse
        }
      }));
    } else if (act === 'grafo' || act === 'biblioteca' || act === 'sentido' || act === 'citacao') {
      window.dispatchEvent(new CustomEvent('app:open-visual-studio', {
        detail: {
          initialTab: act === 'grafo' ? 'grafo'
            : act === 'biblioteca' ? 'concordancia-biblioteca' : 'sentido-citacao',
          initialFundacaoMode: act === 'citacao' ? 'citacao' : act === 'sentido' ? 'sentido' : '',
          initialBook: book, initialChapter: chapter, initialVerse: verse
        }
      }));
    } else if (act === 'variantes-impacto' || act === 'perguntas-traducao' || act === 'at-lxx-nt' || act === 'dossie-passagem') {
      window.dispatchEvent(new CustomEvent('app:open-exegesis', {
        detail: { initialTab: act, book, chapter, verse }
      }));
    } else if (act === 'references') {
      onOpenReferences({ book, chapter, verse });
    }
  });
}

// FIM verse-actions-menu.js

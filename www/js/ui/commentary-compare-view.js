/**
 * Estúdio Visual → Comentários Paralelos (N8 do Lote 11, Fase 2,
 * 19/12/2026).
 *
 * Mesa comparativa: 2 ou 3 comentários instalados lado a lado
 * no mesmo versículo (paisagem em colunas com rolagem própria,
 * retrato empilhado), navegação sincronizada, texto do
 * versículo na versão de comparação escolhida e indicador de
 * quem tem texto para o versículo — a verificação nos 226
 * comentários só roda ao tocar, em lotes com progresso e
 * cancelar (índice nativo quando pronto; cache da passagem
 * reaproveitado). Referência dentro do comentário abre pela
 * regra do painel, sem popup. Seleção salva.
 */
import { store } from '../core/store.js';
import { CANON_BOOKS, formatReference } from '../core/canon.js';
import {
  myswordCommentaryAdapter, findCommentariesForPassage,
  getCachedCommentariesForPassage
} from '../formats/mysword-commentary.js';
import {
  getSelectedComparisonBiblePath, getComparisonBibleLabel,
  renderComparisonBibleSelectHtml, bindComparisonBibleSelect,
  readVersePlainText
} from './comparison-version-picker.js';
import {
  ensureEvidenceUiStyles, escapeEvidenceHtml as esc,
  renderStatusBox, renderSourceLicenseFooter,
  renderPassagePill, bindPassagePills,
  captureEvScroll, restoreEvScroll
} from './evidence-ui.js';

const STORAGE_KEY = 'gobible_cmt_compare_v1';
const SCOPE_KEY = 'comentarios-paralelos';

function moduleLabel(mod) {
  if (!mod) return 'Comentário';
  const abbr = String(mod.abbr || '').trim();
  const title = String(mod.title || mod.fileName || '').trim();
  if (abbr && title && abbr.toLowerCase() !== title.toLowerCase()) {
    return `${abbr} — ${title}`;
  }
  return abbr || title || 'Comentário';
}

function loadSelection(all) {
  const valid = new Set(all.map((m) => m.path));
  try {
    const saved = JSON.parse(window.localStorage.getItem(STORAGE_KEY) || 'null');
    if (saved && Array.isArray(saved.paths)) {
      const paths = saved.paths.filter((p) => valid.has(p)).slice(0, 3);
      if (paths.length >= 2) {
        return { paths, count: Math.max(2, Math.min(3, Number(saved.count) || paths.length)) };
      }
    }
  } catch (err) { /* padrão abaixo */ }
  const active = store.getActiveCommentary();
  const ordered = [
    ...all.filter((m) => active && m.path === active.path),
    ...all.filter((m) => !active || m.path !== active.path)
  ];
  return { paths: ordered.slice(0, 2).map((m) => m.path), count: 2 };
}

export function renderCommentaryCompareTab(container, opts = {}) {
  if (!container) return () => {};
  ensureEvidenceUiStyles();
  const all = store.getCommentaries();
  const selection = loadSelection(all);
  const state = {
    book: Number(opts.initialBook) || 43,
    chapter: Number(opts.initialChapter) || 3,
    verse: Number(opts.initialVerse) || 16,
    paths: selection.paths,
    count: selection.count,
    columns: [],
    verseText: null,
    comparisonPath: getSelectedComparisonBiblePath(SCOPE_KEY),
    comparisonLabel: getComparisonBibleLabel(SCOPE_KEY),
    presence: null,
    presenceBusy: false,
    presenceProgress: '',
    columnScroll: new Map()
  };
  let destroyed = false;
  let runSeq = 0;
  let presenceAbort = null;

  function saveSelection() {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify({
        paths: state.paths, count: state.count
      }));
    } catch (err) { /* vale na sessão */ }
  }

  function columnPaths() {
    const paths = state.paths.slice(0, state.count);
    while (paths.length < state.count) paths.push('');
    return paths;
  }

  function selectHtml(idx) {
    const current = columnPaths()[idx] || '';
    const options = all.map((mod) => {
      let prefix = '';
      if (state.presence) prefix = state.presence.has(mod.path) ? '● ' : '○ ';
      return `<option value="${esc(mod.path)}"${mod.path === current ? ' selected' : ''}>${prefix}${esc(moduleLabel(mod))}</option>`;
    }).join('');
    return `<label class="ev-field"><span>Comentário ${idx + 1}</span>
      <select class="ev-select" data-cc-col="${idx}" aria-label="Comentário ${idx + 1}">
        <option value=""${current ? '' : ' selected'}>— escolher —</option>
        ${options}
      </select></label>`;
  }

  function controlsHtml() {
    return `
      <div class="ev-grid" style="grid-template-columns:repeat(auto-fit,minmax(140px,1fr));">
        <label class="ev-field"><span>Livro</span>
          <select class="ev-select" data-cc="book" aria-label="Livro">
            ${CANON_BOOKS.filter((b) => b.id <= 66).map((b) => `<option value="${b.id}"${b.id === state.book ? ' selected' : ''}>${esc(b.name)}</option>`).join('')}
          </select></label>
        <label class="ev-field"><span>Capítulo</span>
          <input class="ev-input" data-cc="chapter" type="number" min="1" max="150" value="${state.chapter}" aria-label="Capítulo"></label>
        <label class="ev-field"><span>Versículo</span>
          <input class="ev-input" data-cc="verse" type="number" min="1" max="200" value="${state.verse}" aria-label="Versículo"></label>
        ${renderComparisonBibleSelectHtml(SCOPE_KEY)}
      </div>
      <div class="ev-row" style="margin-top:10px;">
        <button type="button" class="ev-btn ghost small" data-cc-step="-1">‹ Versículo anterior</button>
        <button type="button" class="ev-btn ghost small" data-cc-step="1">Versículo seguinte ›</button>
        <span role="group" aria-label="Número de colunas">
          ${[2, 3].map((n) => `<button type="button" class="ev-chip${state.count === n ? ' is-active' : ''}" data-cc-count="${n}">${n} colunas</button>`).join('')}
        </span>
      </div>
      <div class="ev-row" style="margin-top:10px;">
        <button type="button" class="ev-btn ghost small" data-cc-presence="1" ${state.presenceBusy || !all.length ? 'disabled' : ''}>
          ${state.presenceBusy ? 'Verificando…' : `Quem comenta ${esc(formatReference(state.book, state.chapter, state.verse))}?`}</button>
        ${state.presenceBusy ? '<button type="button" class="ev-btn ghost small" data-cc-presence-cancel="1">Cancelar</button>' : ''}
        <span class="ev-muted" data-cc-presence-note="1">${presenceNote()}</span>
      </div>`;
  }

  function presenceNote() {
    if (state.presenceBusy) return state.presenceProgress || 'Verificando os comentários instalados…';
    if (state.presence) {
      return `${state.presence.size} de ${all.length} ${all.length === 1 ? 'comentário tem' : 'comentários têm'} texto para este versículo (● nos seletores; ○ não comenta).`;
    }
    return all.length === 1 ? 'Verifica o comentário instalado sem abrir coluna vazia.' : `Verifica os ${all.length} comentários instalados sem abrir coluna vazia.`;
  }

  function bindControls(root) {
    if (!root) return;
    root.querySelectorAll('[data-cc]').forEach((field) => {
      const name = field.getAttribute('data-cc');
      field.addEventListener('change', () => {
        state[name] = Math.max(1, Number(field.value) || 1);
        loadPassage();
      });
      field.addEventListener('keydown', (ev) => {
        if (ev.key === 'Enter') { ev.preventDefault(); loadPassage(); }
      });
    });
    root.querySelectorAll('[data-cc-step]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const step = Number(btn.getAttribute('data-cc-step')) || 0;
        state.verse = Math.max(1, state.verse + step);
        loadPassage();
      });
    });
    root.querySelectorAll('[data-cc-count]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.count = Number(btn.getAttribute('data-cc-count')) || 2;
        saveSelection();
        loadPassage();
      });
    });
    root.querySelector('[data-cc-presence]')?.addEventListener('click', runPresence);
    root.querySelector('[data-cc-presence-cancel]')?.addEventListener('click', () => {
      if (presenceAbort) presenceAbort.abort();
    });
    bindComparisonBibleSelect(root, SCOPE_KEY, (path) => {
      state.comparisonPath = path;
      state.comparisonLabel = getComparisonBibleLabel(SCOPE_KEY);
      loadVerseText();
    });
  }

  async function loadVerseText() {
    const seq = runSeq;
    state.verseText = null;
    render();
    const text = state.comparisonPath
      ? await readVersePlainText(
        state.comparisonPath, state.book, state.chapter, state.verse
      ).catch(() => '')
      : '';
    if (destroyed || seq !== runSeq) return;
    state.verseText = text;
    render();
  }

  async function loadPassage() {
    const seq = ++runSeq;
    // Avançar de versículo cancela a verificação "Quem comenta" da
    // passagem anterior e destrava o botão: sem isso presenceBusy
    // ficava true para sempre (o finally antigo só resetava com a
    // mesma sequência) e o botão nascia desabilitado.
    if (presenceAbort) {
      try { presenceAbort.abort(); } catch (err) { /* já abortado */ }
      presenceAbort = null;
    }
    state.presenceBusy = false;
    state.presenceProgress = '';
    state.presence = null;
    const cached = getCachedCommentariesForPassage(
      all, state.book, state.chapter, state.verse
    );
    if (cached) {
      state.presence = new Map(cached.map((m) => [m.module.path, m]));
    }
    const byPath = new Map(all.map((m) => [m.path, m]));
    state.columns = columnPaths().map((path) => ({
      path,
      mod: byPath.get(path) || null,
      loading: Boolean(path),
      error: '',
      entries: []
    }));
    state.verseText = null;
    render();
    const versePromise = state.comparisonPath
      ? readVersePlainText(
        state.comparisonPath, state.book, state.chapter, state.verse
      ).catch(() => '')
      : Promise.resolve('');
    await Promise.all(state.columns.map(async (column) => {
      if (!column.path) return;
      try {
        column.entries = await myswordCommentaryAdapter.getEntriesForPassage(
          column.path, state.book, state.chapter, state.verse
        );
      } catch (err) {
        column.error = 'Não foi possível ler este comentário neste versículo. O módulo pode estar ilegível; os outros comentários não são afetados.';
        column.errorDetail = String((err && err.message) || err || '');
      } finally {
        column.loading = false;
        if (!destroyed && seq === runSeq) render();
      }
    }));
    const text = await versePromise;
    if (destroyed || seq !== runSeq) return;
    state.verseText = text;
    render();
  }

  async function runPresence() {
    if (state.presenceBusy || !all.length) return;
    const seq = runSeq;
    const { book, chapter, verse } = state;
    presenceAbort = typeof AbortController !== 'undefined'
      ? new AbortController() : null;
    state.presenceBusy = true;
    state.presenceProgress = `Verificando 0 de ${all.length} ${all.length === 1 ? 'comentário' : 'comentários'}…`;
    render();
    try {
      const matches = await findCommentariesForPassage(all, book, chapter, verse, {
        signal: presenceAbort ? presenceAbort.signal : null,
        activePath: columnPaths()[0] || '',
        onProgress: (done, total, partial) => {
          if (destroyed || seq !== runSeq) return;
          state.presenceProgress = `Verificando ${done} de ${total} ${total === 1 ? 'comentário' : 'comentários'} — ${Array.isArray(partial) ? partial.length : 0} com texto até aqui…`;
          const note = container.querySelector('[data-cc-presence-note]');
          if (note) note.textContent = state.presenceProgress;
          const dockedNote = document.querySelector('[data-cc-presence-note]');
          if (dockedNote && dockedNote !== note) {
            dockedNote.textContent = state.presenceProgress;
          }
        }
      });
      if (destroyed || seq !== runSeq) return;
      if (presenceAbort && presenceAbort.signal.aborted) return;
      state.presence = new Map((matches || []).map((m) => [m.module.path, m]));
    } catch (err) {
      if (!destroyed && seq === runSeq) {
        state.presenceProgress = 'Não foi possível verificar agora. Tente de novo.';
      }
    } finally {
      if (!destroyed && seq === runSeq) {
        state.presenceBusy = false;
        render();
      }
    }
  }

  function columnHtml(column, idx) {
    const presenceBadge = state.presence && column.path
      ? (state.presence.has(column.path)
        ? '<span class="ev-badge">● tem texto aqui</span>'
        : '<span class="ev-badge">○ não comenta este versículo</span>')
      : '';
    let body = '';
    if (!column.path) {
      body = '<p class="ev-muted">Escolha um comentário para esta coluna.</p>';
    } else if (column.loading) {
      body = '<p class="ev-muted">Lendo o comentário…</p>';
    } else if (column.error) {
      body = renderStatusBox({
        kind: 'error', title: moduleLabel(column.mod),
        message: column.error, copyableDetail: column.errorDetail || ''
      });
    } else if (!column.entries.length) {
      body = `<p class="ev-muted">Este comentário não tem texto para
        ${esc(formatReference(state.book, state.chapter, state.verse))}.
        Use “Quem comenta” para achar os que têm.</p>`;
    } else {
      body = column.entries.map((entry) => `
        <section style="margin-bottom:12px;">
          <div class="ev-card-head">
            <span class="ev-title">${esc(entry.label || '')}</span>
            ${entry.badge ? `<span class="ev-badge">${esc(entry.badge)}</span>` : ''}
          </div>
          <div class="ev-verse"${entry.isRtl ? ' dir="rtl"' : ''}>${entry.html || ''}</div>
        </section>`).join('');
    }
    return `<article class="ev-card" style="max-height:78vh;">
      ${selectHtml(idx)}
      <div class="ev-row" style="margin-top:6px;">
        ${presenceBadge}
        ${column.path ? `<button type="button" class="ev-btn ghost small" data-cc-open="${idx}">Abrir em Comentários</button>` : ''}
      </div>
      <div data-cc-body="${idx}" style="overflow-y:auto;min-height:0;padding-right:2px;">${body}</div>
    </article>`;
  }

  function bodyHtml() {
    if (!all.length) {
      return renderStatusBox({
        kind: 'empty', title: 'Nenhum comentário instalado',
        message: 'Instale comentários no aparelho para lê-los lado a lado aqui.'
      });
    }
    const verseCard = `<section class="vs-card">
      <div class="vs-card-head">
        ${renderPassagePill(state.book, state.chapter, state.verse)}
        
      </div>
      <div class="ev-verse">${state.verseText === null
        ? '<span class="ev-muted">Lendo o versículo na versão escolhida…</span>'
        : state.verseText
          ? `“${esc(state.verseText)}” <span class="ev-muted">(${esc(state.comparisonLabel || 'versão escolhida')})</span>`
          : '<span class="ev-muted">Sem texto deste versículo na versão escolhida.</span>'}</div>
      <p class="ev-muted" style="margin-top:6px;">Lendo em ${state.count} comentários lado a lado, navegação sincronizada.</p>
    </section>`;
    return `${verseCard}
      <div class="ev-grid" style="grid-template-columns:repeat(auto-fit,minmax(min(100%,320px),1fr));align-items:start;">
        ${state.columns.map(columnHtml).join('')}
      </div>
      ${renderSourceLicenseFooter([
        { label: 'Comentários', license: 'módulos instalados escolhidos por você, somente leitura' },
        { label: 'Versículo', license: 'versão de comparação escolhida entre as Bíblias instaladas' }
      ])}`;
  }

  function render() {
    if (destroyed) return;
    container.querySelectorAll('[data-cc-body]').forEach((el) => {
      state.columnScroll.set(el.getAttribute('data-cc-body'), el.scrollTop);
    });
    const prevScrollTop = captureEvScroll(container);
    container.innerHTML = `<div class="ev-wrap" style="overflow-y:auto;max-height:100%;box-sizing:border-box;">
              ${opts.docked ? '' : controlsHtml()}
      
      ${bodyHtml()}
    </div>`;
    restoreEvScroll(container, prevScrollTop);
    container.querySelectorAll('[data-cc-body]').forEach((el) => {
      const saved = state.columnScroll.get(el.getAttribute('data-cc-body'));
      if (saved) el.scrollTop = saved;
    });
    if (!opts.docked) bindControls(container);
    bindColumnControls(container);
    bindPassagePills(container, (ref) => {
      if (typeof opts.onNavigateVerse === 'function') opts.onNavigateVerse(ref);
    });
    if (typeof opts.syncTopControls === 'function') opts.syncTopControls();
  }

  function bindColumnControls(root) {
    root.querySelectorAll('[data-cc-col]').forEach((select) => {
      select.addEventListener('change', () => {
        const idx = Number(select.getAttribute('data-cc-col')) || 0;
        const paths = columnPaths();
        paths[idx] = select.value;
        state.paths = paths.filter(Boolean).slice(0, 3);
        state.columnScroll.delete(String(idx));
        saveSelection();
        loadPassage();
      });
    });
    root.querySelectorAll('[data-cc-open]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.getAttribute('data-cc-open')) || 0;
        const path = columnPaths()[idx];
        if (!path) return;
        window.dispatchEvent(new CustomEvent('app:open-commentary', {
          detail: {
            modulePath: path,
            book: state.book, chapter: state.chapter, verse: state.verse
          }
        }));
      });
    });
  }

  if (opts.docked && typeof opts.registerTopControls === 'function') {
    opts.registerTopControls({
      getLabel: () => `${formatReference(state.book, state.chapter, state.verse)} · Paralelos`,
      hasDot: () => false,
      buildHtml: () => `<section class="vs-card">${controlsHtml()}</section>`,
      bind: (slot) => bindControls(slot),
      onRefresh: () => loadPassage()
    });
  }
  loadPassage();
  return () => {
    destroyed = true;
    runSeq += 1;
    if (presenceAbort) presenceAbort.abort();
  };
}

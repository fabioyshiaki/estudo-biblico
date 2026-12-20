/**
 * Estúdio Visual → Harmonia do AT (Fase 3, lote F3-2,
 * 19/12/2026): relatos paralelos do Antigo Testamento lado a
 * lado na versão de comparação escolhida (nunca fixa), com
 * destaque opcional dos termos exclusivos de cada relato.
 *
 * Referências e catálogo são Fato; a sobreposição lexical é
 * Modelo (mede vocabulário da tradução escolhida). Sem popup:
 * abrir na Bíblia segue a regra do painel. Rolagem infinita
 * com "Fim da lista"; grupos/filtros preservados ao sair e
 * voltar na mesma abertura.
 */
import {
  buildAutoLoadSentinelHtml, bindAutoLoadSentinel, createSentinelTracker
} from '../core/auto-load-more.js';
import {
  OT_HARMONY_CATALOG, OT_HARMONY_GROUPS, getOtHarmonyGroup,
  listOtHarmonyEntries
} from '../domain/ot-harmony-catalog.js';
import { normalizeHarmonyToken } from '../domain/ot-harmony-diff.js';
import { loadOtHarmonyEntry } from '../formats/ot-harmony-service.js';
import {
  getSelectedComparisonBiblePath, getComparisonBibleLabel,
  renderComparisonBibleSelectHtml, bindComparisonBibleSelect
} from './comparison-version-picker.js';
import {
  ensureEvidenceUiStyles, escapeEvidenceHtml as esc,
  renderStatusBox, renderSourceLicenseFooter,
  renderEndOfList, captureEvScroll, restoreEvScroll
} from './evidence-ui.js';
import { preservedViewState } from './preserved-view-state.js';

const SCOPE_KEY = 'harmonia-at';
const PAGE_SIZE = 12;
const STYLE_ID = 'vs-ot-harmony-styles';

function ensureStyles() {
  if (typeof document === 'undefined' || document.getElementById(STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = `
    .oth-cols { display:grid; grid-template-columns:1fr 1fr; gap:9px; }
    .oth-cols.is-stacked { grid-template-columns:1fr; }
    @media (max-width: 860px) {
      .oth-cols:not(.is-side) { grid-template-columns:1fr; }
    }
    .oth-col { min-width:0; box-sizing:border-box; }
    .oth-cols.is-side .oth-col + .oth-col { border-left:1px solid var(--border); padding-left:12px; }
    .oth-col-title { font-weight:800; font-size:var(--fs-3); margin-bottom:6px; }
    .oth-verse { font-size:var(--fs-3); line-height:1.55; margin:0 0 6px; }
    .oth-verse sup { color:var(--text-muted); font-size:var(--fs-1);
      font-weight:700; margin-right:3px; }
    .oth-verse mark { background:var(--accent-soft); color:inherit;
      border-radius:var(--radius-mark); padding:0 2px; }
    .oth-refs { display:flex; flex-wrap:wrap; gap:6px; align-items:center; }
    .oth-x { color:var(--text-muted); font-weight:800; }
  `;
  document.head.appendChild(style);
}

export function renderOtHarmonyTab(container, opts = {}) {
  if (!container) return () => {};
  ensureEvidenceUiStyles();
  ensureStyles();
  const state = {
    group: 'todos', query: '', mode: 'lado', highlight: true,
    visible: PAGE_SIZE, openId: '', loaded: null, loadingId: '',
    error: '', errorDetail: '',
    comparisonPath: getSelectedComparisonBiblePath(SCOPE_KEY),
    comparisonLabel: getComparisonBibleLabel(SCOPE_KEY)
  };
  const preserved = preservedViewState('vs-harmonia-at');
  if (preserved.snapshot) Object.assign(state, preserved.snapshot);
  state.loadingId = '';
  state.comparisonPath = getSelectedComparisonBiblePath(SCOPE_KEY);
  state.comparisonLabel = getComparisonBibleLabel(SCOPE_KEY);
  function savePreserved() {
    preserved.snapshot = {
      group: state.group, query: state.query, mode: state.mode,
      highlight: state.highlight, visible: state.visible,
      openId: state.openId, loaded: state.loaded
    };
  }
  let destroyed = false;
  let loadSeq = 0;
  const sentinels = createSentinelTracker();

  function groupCounts() {
    const counts = { todos: OT_HARMONY_CATALOG.length };
    for (const e of OT_HARMONY_CATALOG) counts[e.group] = (counts[e.group] || 0) + 1;
    return counts;
  }

  function controlsHtml() {
    const counts = groupCounts();
    const chips = [{ id: 'todos', label: 'Todos' }, ...OT_HARMONY_GROUPS]
      .map((g) => `<button type="button" class="ev-chip${state.group === g.id ? ' is-active' : ''}"
        data-oth-group="${g.id}">${esc(g.label)} · ${counts[g.id] || 0}</button>`).join('');
    return `
      <div class="ev-row" style="margin-bottom:8px;" role="group" aria-label="Grupo de relatos">${chips}</div>
      <div class="ev-grid" style="grid-template-columns:repeat(auto-fit,minmax(180px,1fr));">
        <label class="ev-field"><span>Buscar relato ou livro</span>
          <input class="ev-input" type="search" data-oth-query value="${esc(state.query)}"
            placeholder="Ex.: arca, censo, 1Cr…" autocomplete="off"></label>
        ${renderComparisonBibleSelectHtml(SCOPE_KEY)}
      </div>
      <div class="ev-row" style="margin-top:10px;" role="group" aria-label="Modo de leitura">
        <button type="button" class="ev-chip${state.mode === 'lado' ? ' is-active' : ''}" data-oth-mode="lado">Lado a lado</button>
        <button type="button" class="ev-chip${state.mode === 'empilhado' ? ' is-active' : ''}" data-oth-mode="empilhado">Empilhado</button>
        <button type="button" class="ev-chip${state.highlight ? ' is-active' : ''}" data-oth-highlight="1"
          aria-pressed="${state.highlight ? 'true' : 'false'}">Destacar diferenças</button>
        ${opts.onOpenTab ? '<button type="button" class="ev-chip" data-oth-gospels="1">Ver Harmonia dos Evangelhos</button>' : ''}
      </div>`;
  }

  function bindControls(root) {
    if (!root) return;
    root.querySelectorAll('[data-oth-group]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.group = btn.getAttribute('data-oth-group') || 'todos';
        state.visible = PAGE_SIZE;
        render();
      });
    });
    const query = root.querySelector('[data-oth-query]');
    if (query) {
      query.addEventListener('input', () => {
        state.query = query.value || '';
        state.visible = PAGE_SIZE;
        const inDropdown = !container.contains(query);
        render();
        if (!inDropdown) {
          const inp = container.querySelector('[data-oth-query]');
          if (inp) { inp.focus(); inp.setSelectionRange(inp.value.length, inp.value.length); }
        } else if (typeof opts.syncTopControls === 'function') {
          opts.syncTopControls();
        }
      });
    }
    root.querySelectorAll('[data-oth-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.mode = btn.getAttribute('data-oth-mode') || 'lado';
        render();
      });
    });
    root.querySelector('[data-oth-highlight]')?.addEventListener('click', () => {
      state.highlight = !state.highlight;
      render();
    });
    root.querySelector('[data-oth-gospels]')?.addEventListener('click', () => {
      if (typeof opts.onOpenTab === 'function') opts.onOpenTab('harmony');
    });
    bindComparisonBibleSelect(root, SCOPE_KEY, (path) => {
      state.comparisonPath = path;
      state.comparisonLabel = getComparisonBibleLabel(SCOPE_KEY);
      state.loaded = null;
      if (state.openId) openEntry(state.openId, { keepOpen: true });
      else render();
    });
  }

  async function openEntry(entryId, { keepOpen = false } = {}) {
    if (state.openId === entryId && !keepOpen) {
      state.openId = '';
      state.loaded = null;
      render();
      return;
    }
    const entry = OT_HARMONY_CATALOG.find((e) => e.id === entryId);
    if (!entry) return;
    state.openId = entryId;
    state.loadingId = entryId;
    state.error = '';
    state.errorDetail = '';
    const seq = ++loadSeq;
    render();
    try {
      const loaded = await loadOtHarmonyEntry(entry, state.comparisonPath);
      if (destroyed || seq !== loadSeq) return;
      state.loaded = loaded;
    } catch (err) {
      if (destroyed || seq !== loadSeq) return;
      state.loaded = null;
      state.error = 'Não foi possível ler os relatos na versão escolhida. Tente de novo ou escolha outra Bíblia instalada.';
      state.errorDetail = String((err && err.message) || err || '');
    } finally {
      if (!destroyed && seq === loadSeq) {
        state.loadingId = '';
        render();
      }
    }
  }

  function highlightedText(text, exclusiveTerms) {
    if (!state.highlight || !exclusiveTerms || !exclusiveTerms.size) return esc(text);
    return String(text).split(/(\s+)/).map((part) => {
      if (!part.trim()) return part;
      const token = normalizeHarmonyToken(part);
      return exclusiveTerms.has(token) ? `<mark>${esc(part)}</mark>` : esc(part);
    }).join('');
  }

  function columnHtml(column, exclusiveTerms) {
    const body = column.verses.length
      ? column.verses.map((v) => `<p class="oth-verse"><sup>${v.chapter}:${v.verse}</sup>${highlightedText(v.text, exclusiveTerms)}</p>`).join('')
      : '<p class="ev-muted">Sem texto deste trecho na versão escolhida.</p>';
    return `<div class="oth-col">
      <div class="oth-col-title">${esc(column.refLabel)}
        <span class="ev-muted">(${esc(state.comparisonLabel || 'versão escolhida')})</span></div>
      ${body}
      ${column.truncated ? '<p class="ev-muted">Trecho longo: mostrando os primeiros ${column.verses.length} versículos; abra na Bíblia para ler tudo.</p>' : ''}
      <button type="button" class="ev-btn ghost small"
        data-oth-open="${column.book}:${column.chapter}:${column.verse}">
        Abrir ${esc(column.refLabel)} na Bíblia</button>
    </div>`;
  }

  function loadedHtml(entry) {
    if (state.loadingId === entry.id) {
      return renderStatusBox({
        kind: 'loading', title: 'Lendo os relatos…',
        message: `Buscando o texto na versão escolhida (${state.comparisonLabel || 'Bíblia instalada'}).`
      });
    }
    if (state.error) {
      return renderStatusBox({
        kind: 'error', title: 'Não foi possível carregar esta tela',
        message: state.error, copyableDetail: state.errorDetail
      });
    }
    const loaded = state.loaded;
    if (!loaded || !loaded.entry || loaded.entry.id !== entry.id) return '';
    const diff = loaded.diff;
    const onlyA = new Set(diff ? diff.onlyA.map((t) => t.term) : []);
    const onlyB = new Set(diff ? diff.onlyB.map((t) => t.term) : []);
    const diffLine = diff && (diff.termsA || diff.termsB)
      ? `<p class="ev-muted">Sobreposição lexical entre os
          dois primeiros relatos: <strong>${diff.overlapPercent}%</strong> dos termos de
          conteúdo são compartilhados (${diff.shared.length} em comum ·
          ${diff.onlyA.length} só no primeiro · ${diff.onlyB.length} só no segundo).
          ${state.highlight ? 'Termos exclusivos de cada coluna estão destacados.' : ''}
          Mede o vocabulário da tradução escolhida, não prova dependência literária.</p>`
      : '';
    const colsClass = state.mode === 'empilhado' ? 'oth-cols is-stacked' : 'oth-cols is-side';
    return `${diffLine}
      <div class="${colsClass}">
        ${loaded.columns.map((column, idx) => columnHtml(
          column, idx === 0 ? onlyA : idx === 1 ? onlyB : null)).join('')}
      </div>`;
  }

  function entryCard(entry) {
    const group = getOtHarmonyGroup(entry.group);
    const isOpen = state.openId === entry.id;
    const refs = entry.columns.map((c) => (
      `<button type="button" class="ev-ref-pill" data-oth-open="${c.book}:${c.chapter}:${c.startVerse}">${esc(c.refLabel)}</button>`
    )).join('<span class="oth-x">×</span>');
    return `<article class="ev-card" style="border-left:4px solid ${group.color};">
      <div class="ev-card-head">
        <span class="ev-cat" style="color:${group.color};">${esc(group.label)}</span>
        
      </div>
      <div class="ev-title">${esc(entry.title)}</div>
      <div class="oth-refs">${refs}</div>
      <p class="ev-muted" style="margin:0;">${esc(entry.note)}</p>
      <div>
        <button type="button" class="ev-btn ghost small" data-oth-toggle="${esc(entry.id)}"
          aria-expanded="${isOpen ? 'true' : 'false'}">
          ${isOpen ? 'Fechar comparação' : 'Comparar lado a lado'}</button>
      </div>
      ${isOpen ? loadedHtml(entry) : ''}
    </article>`;
  }

  function render() {
    sentinels.clearAll();
    if (destroyed) return;
    const prevScrollTop = captureEvScroll(container);
    const filtered = listOtHarmonyEntries(state.group, state.query);
    const shown = filtered.slice(0, state.visible);
    container.innerHTML = `<div class="ev-wrap" style="box-sizing:border-box;">
      ${opts.docked ? '' : `<section class="vs-card">${controlsHtml()}</section>`}
      <p class="ev-intro">Relatos paralelos do Antigo Testamento — Reis × Crônicas, Lei,
        Salmos e Profetas — comparados no texto real da versão que você escolher.
        Toque em “Comparar lado a lado” num relato.</p>
      <p class="ev-muted">Exibindo <strong>${shown.length}</strong> de ${filtered.length} ${filtered.length === 1 ? 'relato' : 'relatos'}
        ${state.group !== 'todos' ? `em ${esc(getOtHarmonyGroup(state.group).label)}` : 'em todos os grupos'}.</p>
      ${filtered.length
        ? `<div style="display:flex;flex-direction:column;gap:9px;">${shown.map(entryCard).join('')}</div>`
        : renderStatusBox({
          kind: 'empty', title: 'Nenhum relato neste filtro',
          message: 'Troque o grupo ou limpe a busca para ver os relatos paralelos do AT.'
        })}
      ${state.visible < filtered.length
        ? buildAutoLoadSentinelHtml({ id: 'oth-sentinel' })
        : (filtered.length ? renderEndOfList(`Fim da lista — ${filtered.length} ${filtered.length === 1 ? 'relato' : 'relatos'}.`) : '')}
      ${renderSourceLicenseFooter([
        { label: 'Catálogo de relatos paralelos', license: 'curadoria do aplicativo, referências conferíveis na Bíblia' },
        { label: 'Texto dos relatos', license: 'versão escolhida por você entre as Bíblias instaladas' }
      ])}
    </div>`;
    restoreEvScroll(container, prevScrollTop);
    if (!opts.docked) bindControls(container);
    container.querySelectorAll('[data-oth-toggle]').forEach((btn) => {
      btn.addEventListener('click', () => openEntry(btn.getAttribute('data-oth-toggle')));
    });
    container.querySelectorAll('[data-oth-open]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const [book, chapter, verse] = String(btn.getAttribute('data-oth-open') || '')
          .split(':').map(Number);
        if (book > 0 && chapter > 0 && typeof opts.onNavigateVerse === 'function') {
          opts.onNavigateVerse({ book, chapter, verse: verse || 1 });
        }
      });
    });
    const sentinel = container.querySelector('#oth-sentinel');
    if (sentinel) {
      sentinels.track(bindAutoLoadSentinel(container, '#oth-sentinel', () => {
        state.visible += PAGE_SIZE;
        render();
      }));
    }
    savePreserved();
    if (typeof opts.syncTopControls === 'function') opts.syncTopControls();
  }

  if (opts.docked && typeof opts.registerTopControls === 'function') {
    opts.registerTopControls({
      getLabel: () => {
        const parts = [state.group === 'todos'
          ? `Todos · ${OT_HARMONY_CATALOG.length}`
          : getOtHarmonyGroup(state.group).label];
        if (state.comparisonLabel) parts.push(state.comparisonLabel);
        if (state.query.trim()) parts.push(`"${state.query.trim()}"`);
        return parts.join(' · ');
      },
      hasDot: () => state.group !== 'todos' || Boolean(state.query.trim()),
      buildHtml: () => `<section class="vs-card">${controlsHtml()}</section>`,
      bind: (slot) => bindControls(slot)
    });
  }
  render();
  return () => {
    savePreserved();
    destroyed = true;
    loadSeq += 1;
    sentinels.clearAll();
  };
}

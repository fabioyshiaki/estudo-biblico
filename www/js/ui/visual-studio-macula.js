/**
 * Aba Analítica Texto Original (66 livros off-line) para o Estúdio Visual.
 * Compatível com a arquitetura de 2 caixas (`docked: true`) de `visual-studio-modal.js`:
 * - DNA Semântico (SDBH no AT / Louw-Nida no NT)
 * - Perfil Gramatical (Binyanim no AT / Indicativo × Imperativo, Modos, Tempos e Vozes no NT)
 * - Explorador de Orações Condicionais do NT Grego
 * - Ranking de Falantes & Citações Aninhadas (AT + NT)
 * - Comparador Crítico Textual (SBLGNT × Nestle 1904)
 */

import { getBookName } from '../core/canon.js';
import {
  buildAutoLoadSentinelHtml,
  bindAutoLoadSentinel
} from '../core/auto-load-more.js';
import {
  CANON_BOOK_GROUPS,
  getBookShortAbbr
} from '../formats/analytics-service.js';
import {
  getMaculaStatus,
  getSemanticDomainProfile,
  getGrammarProfile,
  getNtConditionalsInScope,
  getSpeakerStatsInScope,
  getEditionDiffsInScope
} from '../formats/macula-service.js';
import { CONDITIONAL_CLASS_PT } from '../formats/macula-pt-labels.js';
import { escapeHtml, formatIntBr } from './visual-studio-renderers.js';
import {
  renderInlinePassageBox,
  parseInlinePassageRefs
} from './inline-passage-preview.js';
import { openMaculaVersePanel } from './macula-verse-panel.js';
import {
  ensureVisualStudioMaculaStyles,
  renderMaculaDrilldownBox
} from './visual-studio-macula-drill.js';

const SUBMODES = Object.freeze([
  { id: 'domains', label: 'DNA Semântico', shortLabel: 'Domínios' },
  { id: 'grammar', label: 'Perfil Gramatical', shortLabel: 'Gramática' },
  { id: 'conditionals', label: 'Condicionais NT', shortLabel: 'Condicionais' },
  { id: 'speakers', label: 'Falantes', shortLabel: 'Falantes' },
  { id: 'diffs', label: 'SBLGNT × N1904', shortLabel: 'Crítica NT' }
]);

const COND_FILTER_KEYS = ['all', '1st', '2nd', '3rd', '4th', 'mixed', 'implied'];

function findGroupById(groupId) {
  return CANON_BOOK_GROUPS.find((g) => g.id === groupId) || CANON_BOOK_GROUPS[0] || { id: 'all', label: 'Toda a Bíblia', books: [] };
}

function buildGroupOptgroupsHtml(selectedId, { ntOnly = false } = {}) {
  const byCat = new Map();
  for (const g of CANON_BOOK_GROUPS) {
    const books = Array.isArray(g.books) ? g.books : [];
    if (ntOnly && !books.some((b) => b >= 40)) continue;
    if (!byCat.has(g.category)) byCat.set(g.category, []);
    byCat.get(g.category).push(g);
  }
  return Array.from(byCat.entries()).map(([cat, list]) => `
    <optgroup label="${escapeHtml(cat)}">
      ${list.map((g) => `<option value="${escapeHtml(g.id)}" ${g.id === selectedId ? 'selected' : ''}>${escapeHtml(g.label)}</option>`).join('')}
    </optgroup>
  `).join('');
}

function buildBooksOptionsHtml(selectedBook, { ntOnly = false, includeAllNt = false } = {}) {
  const start = ntOnly ? 40 : 1;
  const opts = [];
  if (includeAllNt) {
    opts.push(`<option value="0" ${selectedBook === 0 ? 'selected' : ''}>Todo o Novo Testamento (27 livros)</option>`);
  }
  for (let b = start; b <= 66; b++) {
    opts.push(`<option value="${b}" ${b === selectedBook ? 'selected' : ''}>${escapeHtml(getBookName(b))}</option>`);
  }
  return opts.join('');
}

function renderHorizontalBarsHtml(items, {
  valueKey = 'count',
  labelKey = 'labelPt',
  subKey = '',
  color = 'var(--accent, #274c77)',
  activeDrillKey = '',
  compact = false
} = {}) {
  if (!Array.isArray(items) || !items.length) {
    return '<div style="padding:12px 0;color:var(--text-muted);">Nenhum registro encontrado neste recorte.</div>';
  }
  const maxVal = Math.max(1, ...items.map((it) => Number(it[valueKey]) || 0));
  const scrollCls = compact ? 'vs-mac-chart-scroll vs-mac-chart-scroll--compact' : 'vs-mac-chart-scroll';
  return `
    <div class="${scrollCls}">
      ${items.map((it) => {
        const val = Number(it[valueKey]) || 0;
        const pct = Math.max(3, Math.round((val / maxVal) * 100));
        const barCol = it.barColor || color;
        const dKey = it.drillKey || '';
        const isAct = Boolean(dKey && activeDrillKey && dKey === activeDrillKey);
        if (dKey) {
          return `
            <button type="button" class="vs-mac-bar-btn${isAct ? ' is-active' : ''}" data-mac-drill-key="${escapeHtml(dKey)}">
              <div class="vs-mac-bar-head">
                <span class="vs-mac-bar-label">${escapeHtml(it[labelKey] || '')}</span>
                <span class="vs-mac-bar-val">${formatIntBr(val)} <span aria-hidden="true" style="font-size:14px;opacity:0.65;">&rsaquo;</span></span>
              </div>
              ${subKey && it[subKey] ? `<div class="vs-mac-bar-sub">${escapeHtml(it[subKey])}</div>` : ''}
              <div class="vs-mac-bar-track">
                <div class="vs-mac-bar-fill" style="width:${pct}%;background:${escapeHtml(barCol)};"></div>
              </div>
            </button>
          `;
        }
        return `
          <div style="display:flex;flex-direction:column;gap:3px;padding:4px 2px;">
            <div class="vs-mac-bar-head">
              <span class="vs-mac-bar-label">${escapeHtml(it[labelKey] || '')}</span>
              <span class="vs-mac-bar-val">${formatIntBr(val)}</span>
            </div>
            ${subKey && it[subKey] ? `<div class="vs-mac-bar-sub">${escapeHtml(it[subKey])}</div>` : ''}
            <div class="vs-mac-bar-track">
              <div class="vs-mac-bar-fill" style="width:${pct}%;background:${escapeHtml(barCol)};"></div>
            </div>
          </div>
        `;
      }).join('')}
    </div>
  `;
}

export function renderMaculaTab(containerEl, {
  initialBook = 0,
  onNavigateVerse = null,
  onLookupDictionary = null,
  docked = false,
  registerTopControls = null,
  syncTopControls = null,
  closeTopControls = null
} = {}) {
  if (!containerEl) return () => {};
  ensureVisualStudioMaculaStyles();

  const safeInitBook = Number(initialBook) >= 1 && Number(initialBook) <= 66 ? Number(initialBook) : 45;

  let subMode = 'domains'; // 'domains' | 'grammar' | 'conditionals' | 'speakers' | 'diffs'
  let scopeType = 'book';  // 'book' | 'group'
  let selectedBook = safeInitBook;
  let selectedGroupId = safeInitBook >= 40 ? 'pauline' : 'pentateuch';
  let condClassFilter = 'all';
  let diffBook = safeInitBook >= 40 ? safeInitBook : 45;

  let dbStatus = null;
  let loading = true;
  let errorMsg = '';
  let data = null;
  let visibleLimit = 60;
  let activePreviewKey = '';
  let activeDrillKey = '';
  let drillRegistry = new Map();
  let cleanupDrill = null;
  let runSeq = 0;
  let destroyed = false;

  function resetDrillSelection() {
    if (typeof cleanupDrill === 'function') {
      cleanupDrill();
      cleanupDrill = null;
    }
    activeDrillKey = '';
  }

  function notifyTopControls(rebuildDropdown = true) {
    if (docked && typeof syncTopControls === 'function') {
      syncTopControls({ rebuildDropdown });
    }
  }

  function resolveBooksList({ ntOnly = false } = {}) {
    if (scopeType === 'group') {
      const grp = findGroupById(selectedGroupId);
      const list = Array.isArray(grp.books) ? grp.books : [];
      return ntOnly ? list.filter((b) => b >= 40) : list;
    }
    const b = ntOnly && selectedBook < 40 ? 45 : selectedBook;
    return [b];
  }

  function getScopeSummaryLabel({ ntOnly = false } = {}) {
    if (subMode === 'grammar') return getBookName(selectedBook);
    if (subMode === 'diffs') return diffBook > 0 ? getBookName(diffBook) : 'Todo o NT';
    if (scopeType === 'group') {
      const grp = findGroupById(selectedGroupId);
      return grp ? grp.label : 'Coleção';
    }
    const b = ntOnly && selectedBook < 40 ? 45 : selectedBook;
    return getBookName(b);
  }

  function buildControlsHtml() {
    const isGrammar = subMode === 'grammar';
    const isCond = subMode === 'conditionals';
    const isDiffs = subMode === 'diffs';
    const ntOnly = isCond;

    let scopeHtml = '';
    if (isGrammar) {
      scopeHtml = `
        <div class="vs-controls-grid">
          <select class="vs-select" id="vs-mac-book" aria-label="Livro para perfil gramatical">
            ${buildBooksOptionsHtml(selectedBook, { ntOnly: false })}
          </select>
        </div>
      `;
    } else if (isDiffs) {
      scopeHtml = `
        <div class="vs-controls-grid">
          <select class="vs-select" id="vs-mac-diff-book" aria-label="Livro do NT">
            ${buildBooksOptionsHtml(diffBook, { ntOnly: true, includeAllNt: true })}
          </select>
        </div>
      `;
    } else {
      const effectiveBook = ntOnly && selectedBook < 40 ? 45 : selectedBook;
      scopeHtml = `
        <div class="vs-seg-row">
          <button type="button" class="vs-chip-btn${scopeType === 'book' ? ' is-active' : ''}" data-mac-stype="book">Livro</button>
          <button type="button" class="vs-chip-btn${scopeType === 'group' ? ' is-active' : ''}" data-mac-stype="group">Coleção</button>
        </div>
        <div class="vs-controls-grid">
          ${scopeType === 'book'
            ? `<select class="vs-select" id="vs-mac-book" aria-label="Livro">${buildBooksOptionsHtml(effectiveBook, { ntOnly })}</select>`
            : `<select class="vs-select" id="vs-mac-group" aria-label="Coleção">${buildGroupOptgroupsHtml(selectedGroupId, { ntOnly })}</select>`}
        </div>
      `;
    }

    const condFilterHtml = isCond
      ? `
        <div class="vs-seg-row">
          ${COND_FILTER_KEYS.map((k) => {
            const lbl = k === 'all' ? 'Todas' : (CONDITIONAL_CLASS_PT[k]?.shortLabel || k);
            return `<button type="button" class="vs-chip-btn${condClassFilter === k ? ' is-active' : ''}" data-mac-cond-cls="${k}">${escapeHtml(lbl)}</button>`;
          }).join('')}
        </div>
      `
      : '';

    return `
      <section class="vs-card">
        <div style="font-size:12px;font-weight:700;color:var(--text-muted);">Análise (66 livros, fora da internet)</div>
        <div class="vs-seg-row">
          ${SUBMODES.map((m) => `
            <button type="button" class="vs-chip-btn${subMode === m.id ? ' is-active' : ''}" data-mac-sub="${m.id}">
              ${escapeHtml(m.label)}
            </button>
          `).join('')}
        </div>
        ${scopeHtml}
        ${condFilterHtml}
      </section>
    `;
  }

  function bindControls(scopeRoot, { isDropdown = false } = {}) {
    if (!scopeRoot) return;

    scopeRoot.querySelectorAll('[data-mac-sub]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const next = btn.getAttribute('data-mac-sub') || 'domains';
        if (next === subMode) return;
        subMode = next;
        visibleLimit = 60;
        activePreviewKey = '';
        if (subMode === 'conditionals' && scopeType === 'book' && selectedBook < 40) {
          selectedBook = 45;
        }
        if (subMode === 'conditionals' && scopeType === 'group') {
          const grp = findGroupById(selectedGroupId);
          if (!grp.books || !grp.books.some((b) => b >= 40)) {
            selectedGroupId = 'pauline';
          }
        }
        notifyTopControls(true);
        loadData();
      });
    });

    scopeRoot.querySelectorAll('[data-mac-stype]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const next = btn.getAttribute('data-mac-stype') || 'book';
        if (next === scopeType) return;
        scopeType = next;
        visibleLimit = 60;
        activePreviewKey = '';
        notifyTopControls(true);
        loadData();
      });
    });

    scopeRoot.querySelector('#vs-mac-book')?.addEventListener('change', (ev) => {
      selectedBook = Number(ev.target.value) || 1;
      visibleLimit = 60;
      activePreviewKey = '';
      if (isDropdown && typeof closeTopControls === 'function') closeTopControls();
      notifyTopControls(true);
      loadData();
    });

    scopeRoot.querySelector('#vs-mac-group')?.addEventListener('change', (ev) => {
      selectedGroupId = ev.target.value || 'pauline';
      visibleLimit = 60;
      activePreviewKey = '';
      if (isDropdown && typeof closeTopControls === 'function') closeTopControls();
      notifyTopControls(true);
      loadData();
    });

    scopeRoot.querySelector('#vs-mac-diff-book')?.addEventListener('change', (ev) => {
      diffBook = Number(ev.target.value) || 0;
      visibleLimit = 60;
      activePreviewKey = '';
      if (isDropdown && typeof closeTopControls === 'function') closeTopControls();
      notifyTopControls(true);
      loadData();
    });

    scopeRoot.querySelectorAll('[data-mac-cond-cls]').forEach((btn) => {
      btn.addEventListener('click', () => {
        condClassFilter = btn.getAttribute('data-mac-cond-cls') || 'all';
        visibleLimit = 60;
        activePreviewKey = '';
        notifyTopControls(true);
        loadData();
      });
    });
  }

  if (docked && typeof registerTopControls === 'function') {
    registerTopControls({
      getLabel: () => {
        const meta = SUBMODES.find((m) => m.id === subMode) || SUBMODES[0];
        if (dbStatus && !dbStatus.available) return 'Banco Texto Original ausente';
        const sc = getScopeSummaryLabel({ ntOnly: subMode === 'conditionals' });
        const shortSc = sc.length > 16 ? `${sc.slice(0, 14)}…` : sc;
        return `${meta.shortLabel} • ${shortSc}`;
      },
      hasDot: () => Boolean(subMode !== 'domains' || condClassFilter !== 'all'),
      buildHtml: buildControlsHtml,
      bind: (slotEl) => bindControls(slotEl, { isDropdown: true }),
      onRefresh: () => loadData({ forceStatus: true })
    });
  }

function openInlineRef({ key, title, subtitle, refText, fallbackObj }) {
    const host = containerEl.querySelector('#vs-mac-inline-host');
    if (!host) return;
    if (!key || activePreviewKey === key) {
      activePreviewKey = '';
      host.innerHTML = '';
      containerEl.querySelectorAll('[data-mac-ref-key]').forEach((b) => b.classList.remove('is-active'));
      return;
    }

    activePreviewKey = key;
    containerEl.querySelectorAll('[data-mac-ref-key]').forEach((b) => {
      b.classList.toggle('is-active', b.getAttribute('data-mac-ref-key') === activePreviewKey);
    });

    const parsed = parseInlinePassageRefs(refText);
    const payload = parsed.length ? refText : (fallbackObj ? [fallbackObj] : []);
    renderInlinePassageBox(host, {
      title,
      subtitle,
      refs: payload,
      onNavigateVerse,
      onClose: () => {
        activePreviewKey = '';
        containerEl.querySelectorAll('[data-mac-ref-key]').forEach((b) => b.classList.remove('is-active'));
      }
    });
    window.requestAnimationFrame(() => host.scrollIntoView({ behavior: 'smooth', block: 'nearest' }));
  }

  function openDrilldownByKey(dKey) {
    const host = containerEl.querySelector('#vs-mac-drill-host');
    if (!host) return;

    if (!dKey || activeDrillKey === dKey) {
      resetDrillSelection();
      host.innerHTML = '';
      containerEl.querySelectorAll('[data-mac-drill-key]').forEach((b) => b.classList.remove('is-active'));
      return;
    }

    const selection = drillRegistry.get(dKey);
    if (!selection) return;

    if (typeof cleanupDrill === 'function') {
      cleanupDrill();
      cleanupDrill = null;
    }

    activeDrillKey = dKey;
    containerEl.querySelectorAll('[data-mac-drill-key]').forEach((b) => {
      b.classList.toggle('is-active', b.getAttribute('data-mac-drill-key') === activeDrillKey);
    });

    renderMaculaDrilldownBox(host, selection, {
      onNavigateVerse,
      onLookupDictionary,
      onClose: () => {
        activeDrillKey = '';
        cleanupDrill = null;
        containerEl.querySelectorAll('[data-mac-drill-key]').forEach((b) => b.classList.remove('is-active'));
      }
    }).then((disposeFn) => {
      if (destroyed || activeDrillKey !== dKey) {
        if (typeof disposeFn === 'function') disposeFn();
        return;
      }
      cleanupDrill = disposeFn;
    }).catch(() => {});

    window.requestAnimationFrame(() => {
      try {
        host.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      } catch (_) {}
    });
  }

  async function loadData({ forceStatus = false } = {}) {
    if (destroyed) return;
    const seq = ++runSeq;
    resetDrillSelection();
    loading = true;
    errorMsg = '';
    render();

    try {
      const st = await getMaculaStatus({ forceRefresh: forceStatus });
      if (destroyed || seq !== runSeq) return;
      dbStatus = st;

      if (!st || !st.available) {
        loading = false;
        data = null;
        notifyTopControls(true);
        render();
        return;
      }

      let result = null;
      if (subMode === 'domains') {
        const books = resolveBooksList({ ntOnly: false });
        const list = await getSemanticDomainProfile({ books, limit: 30 });
        result = { kind: 'domains', books, items: list };
      } else if (subMode === 'grammar') {
        const profile = await getGrammarProfile({ book: selectedBook });
        result = { kind: 'grammar', profile };
      } else if (subMode === 'conditionals') {
        const books = resolveBooksList({ ntOnly: true });
        const items = await getNtConditionalsInScope({
          books,
          condClass: condClassFilter,
          limit: 300
        });
        result = { kind: 'conditionals', books, items };
      } else if (subMode === 'speakers') {
        const books = resolveBooksList({ ntOnly: false });
        const items = await getSpeakerStatsInScope({ books, limit: 60 });
        result = { kind: 'speakers', books, items };
      } else {
        const items = await getEditionDiffsInScope({ book: diffBook, limit: 300 });
        result = { kind: 'diffs', items };
      }

      if (destroyed || seq !== runSeq) return;
      loading = false;
      data = result;
      notifyTopControls(false);
      render();
    } catch (err) {
      if (destroyed || seq !== runSeq) return;
      loading = false;
      errorMsg = (err && err.message) || 'Erro ao consultar banco de Texto Original.';
      render();
    }
  }

  function buildDomainsResultHtml() {
    const items = (data && data.items) || [];
    const books = (data && data.books) || resolveBooksList({ ntOnly: false });
    const totalOcc = items.reduce((acc, it) => acc + (Number(it.count) || 0), 0);
    const systems = Array.from(new Set(items.map((it) => it.system))).join(' + ') || 'SDBH / Louw-Nida';

    const barItems = items.map((it) => {
      const drillKey = `dom:${it.system}:${it.code}`;
      drillRegistry.set(drillKey, {
        kind: 'domain',
        books,
        system: it.system,
        code: it.code,
        title: it.labelPt || it.code,
        subtitle: `${it.system} • ${getScopeSummaryLabel()}`,
        defaultViewMode: 'words'
      });
      return {
        ...it,
        drillKey,
        barColor: it.system === 'Louw-Nida' ? '#2563eb' : '#059669'
      };
    });

    return `
      <div class="vs-kpi-grid">
        <div class="vs-kpi-card"><span class="vs-kpi-label">Recorte</span><span class="vs-kpi-value" style="font-size:16px;">${escapeHtml(getScopeSummaryLabel())}</span></div>
        <div class="vs-kpi-card"><span class="vs-kpi-label">Sistema</span><span class="vs-kpi-value" style="font-size:16px;">${escapeHtml(systems)}</span></div>
        <div class="vs-kpi-card"><span class="vs-kpi-label">Domínios</span><span class="vs-kpi-value">${formatIntBr(items.length)}</span><span class="vs-kpi-sub">${items.length >= 30 ? 'os 30 mais frequentes do recorte' : 'no recorte'}</span></div>
        <div class="vs-kpi-card"><span class="vs-kpi-label">Ocorrências</span><span class="vs-kpi-value">${formatIntBr(totalOcc)}</span><span class="vs-kpi-sub">somando os domínios acima</span></div>
      </div>

      <section class="vs-card vs-mac-chart-card">
        <div class="vs-card-head">
          <span class="vs-card-title">Campos de Sentido Dominantes</span>
          <span style="font-size:12px;color:var(--text-muted);">toque em um domínio</span>
        </div>
        ${renderHorizontalBarsHtml(
          barItems,
          { labelKey: 'labelPt', valueKey: 'count', subKey: 'system', activeDrillKey }
        )}
      </section>

      <div id="vs-mac-drill-host"></div>
    `;
  }

  function buildGrammarResultHtml() {
    const p = data && data.profile;
    if (!p) return '';

    if (p.testament === 'OT') {
      const totalVerbs = (p.items || []).reduce((acc, x) => acc + (Number(x.count) || 0), 0);
      const barItems = (p.items || []).map((it) => {
        const drillKey = `gram:binyan:${it.key}`;
        drillRegistry.set(drillKey, {
          kind: 'grammar',
          book: p.book,
          grammarKind: 'binyan',
          value: it.key,
          title: `${it.labelPt} — ${p.bookName}`,
          subtitle: it.summary || 'Tronco verbal (Binyan)',
          defaultViewMode: 'words'
        });
        return { ...it, drillKey };
      });
      return `
        <div class="vs-kpi-grid">
          <div class="vs-kpi-card"><span class="vs-kpi-label">Livro (AT)</span><span class="vs-kpi-value" style="font-size:16px;">${escapeHtml(p.bookName)}</span></div>
          <div class="vs-kpi-card"><span class="vs-kpi-label">Verbos Anotados</span><span class="vs-kpi-value">${formatIntBr(totalVerbs)}</span></div>
          <div class="vs-kpi-card"><span class="vs-kpi-label">Troncos (Binyanim)</span><span class="vs-kpi-value">${formatIntBr((p.items || []).length)}</span></div>
        </div>
        <section class="vs-card vs-mac-chart-card">
          <div class="vs-card-head">
            <span class="vs-card-title">Distribuição de Troncos Verbais (Binyanim) — ${escapeHtml(p.bookName)}</span>
            <span style="font-size:12px;color:var(--text-muted);">toque em um tronco</span>
          </div>
          ${renderHorizontalBarsHtml(barItems, { labelKey: 'labelPt', valueKey: 'count', subKey: 'summary', color: '#059669', activeDrillKey })}
        </section>
        <div id="vs-mac-drill-host"></div>
      `;
    }

    const chList = Array.isArray(p.indicativeVsImperative) ? p.indicativeVsImperative : [];
    const totalInd = chList.reduce((acc, c) => acc + (c.indicative || 0), 0);
    const totalImp = chList.reduce((acc, c) => acc + (c.imperative || 0), 0);
    const maxCh = Math.max(1, ...chList.map((c) => Math.max(c.indicative || 0, c.imperative || 0)));

    const tenseBars = (p.tenses || []).map((it) => {
      const drillKey = `gram:tense:${it.key}`;
      drillRegistry.set(drillKey, {
        kind: 'grammar',
        book: p.book,
        grammarKind: 'tense',
        value: it.key,
        title: `Tempo Verbal: ${it.labelPt} — ${p.bookName}`,
        subtitle: 'SBLGNT (Novo Testamento)',
        defaultViewMode: 'words'
      });
      return { ...it, drillKey };
    });

    const voiceBars = (p.voices || []).map((it) => {
      const drillKey = `gram:voice:${it.key}`;
      drillRegistry.set(drillKey, {
        kind: 'grammar',
        book: p.book,
        grammarKind: 'voice',
        value: it.key,
        title: `Voz Verbal: ${it.labelPt} — ${p.bookName}`,
        subtitle: 'SBLGNT (Novo Testamento)',
        defaultViewMode: 'words'
      });
      return { ...it, drillKey };
    });

    return `
      <div class="vs-kpi-grid">
        <div class="vs-kpi-card"><span class="vs-kpi-label">Livro (NT)</span><span class="vs-kpi-value" style="font-size:16px;">${escapeHtml(p.bookName)}</span></div>
        <div class="vs-kpi-card"><span class="vs-kpi-label">Indicativos</span><span class="vs-kpi-value" style="color:#2563eb;">${formatIntBr(totalInd)}</span><span class="vs-kpi-sub">doutrina / fatos</span></div>
        <div class="vs-kpi-card"><span class="vs-kpi-label">Imperativos</span><span class="vs-kpi-value" style="color:#e11d48;">${formatIntBr(totalImp)}</span><span class="vs-kpi-sub">exortação / prática</span></div>
        <div class="vs-kpi-card"><span class="vs-kpi-label">Capítulos</span><span class="vs-kpi-value">${formatIntBr(chList.length)}</span></div>
      </div>

      ${chList.length ? `
        <section class="vs-card vs-mac-chart-card">
          <div class="vs-card-head">
            <span class="vs-card-title">Mapa Indicativo &times; Imperativo por Capítulo</span>
            <span style="font-size:12px;color:var(--text-muted);">
              <strong style="color:#2563eb;">&#9632; Indicativo</strong> &nbsp;
              <strong style="color:#e11d48;">&#9632; Imperativo</strong>
            </span>
          </div>
          <div class="vs-mac-chart-scroll">
            ${chList.map((ch) => {
              const indPct = Math.round(((ch.indicative || 0) / maxCh) * 100);
              const impPct = Math.round(((ch.imperative || 0) / maxCh) * 100);
              const dKey = `gram:chmood:${ch.chapter}`;
              drillRegistry.set(dKey, {
                kind: 'grammar',
                book: p.book,
                grammarKind: 'chapter_mood',
                chapter: ch.chapter,
                title: `${p.bookName} ${ch.chapter} — Indicativo × Imperativo`,
                subtitle: `${ch.indicative} ${ch.indicative === 1 ? 'indicativo' : 'indicativos'} • ${ch.imperative} ${ch.imperative === 1 ? 'imperativo' : 'imperativos'}`,
                defaultViewMode: 'occurrences'
              });
              const isAct = activeDrillKey === dKey;
              return `
                <button type="button" class="vs-mac-bar-btn${isAct ? ' is-active' : ''}" data-mac-drill-key="${escapeHtml(dKey)}" style="display:grid;grid-template-columns:64px 1fr 96px;align-items:center;gap:8px;font-size:12.5px;">
                  <strong>Cap. ${ch.chapter}</strong>
                  <div style="display:flex;flex-direction:column;gap:3px;">
                    <div style="height:6px;border-radius:999px;background:var(--bg-app);overflow:hidden;">
                      <div style="height:100%;width:${Math.max(ch.indicative ? 3 : 0, indPct)}%;background:#2563eb;"></div>
                    </div>
                    <div style="height:6px;border-radius:999px;background:var(--bg-app);overflow:hidden;">
                      <div style="height:100%;width:${Math.max(ch.imperative ? 3 : 0, impPct)}%;background:#e11d48;"></div>
                    </div>
                  </div>
                  <span style="text-align:right;font-size:12.5px;color:var(--text-muted);font-weight:700;">${ch.indicative} / ${ch.imperative} &rsaquo;</span>
                </button>
              `;
            }).join('')}
          </div>
        </section>
      ` : ''}

      <div id="vs-mac-drill-host"></div>

      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:12px;">
        <section class="vs-card vs-mac-chart-card">
          <div class="vs-card-head">
            <span class="vs-card-title">Tempos Verbais (SBLGNT)</span>
            <span style="font-size:12px;color:var(--text-muted);">toque para explorar</span>
          </div>
          ${renderHorizontalBarsHtml(tenseBars, { color: '#0d9488', activeDrillKey, compact: true })}
        </section>
        <section class="vs-card vs-mac-chart-card">
          <div class="vs-card-head">
            <span class="vs-card-title">Vozes Verbais (SBLGNT)</span>
            <span style="font-size:12px;color:var(--text-muted);">toque para explorar</span>
          </div>
          ${renderHorizontalBarsHtml(voiceBars, { color: '#7c3aed', activeDrillKey, compact: true })}
        </section>
      </div>
    `;
  }

  function buildConditionalsResultHtml() {
    const items = (data && data.items) || [];
    const shown = items.slice(0, visibleLimit);
    const byClass = { '1st': 0, '2nd': 0, '3rd': 0, '4th': 0 };
    for (const c of items) {
      if (byClass[c.condClass] !== undefined) byClass[c.condClass]++;
    }

    return `
      <div class="vs-kpi-grid">
        <div class="vs-kpi-card"><span class="vs-kpi-label">Total Filtrado</span><span class="vs-kpi-value">${formatIntBr(items.length)}</span></div>
        <div class="vs-kpi-card"><span class="vs-kpi-label">1.ª Classe</span><span class="vs-kpi-value" style="color:#059669;">${formatIntBr(byClass['1st'])}</span></div>
        <div class="vs-kpi-card"><span class="vs-kpi-label">2.ª Classe</span><span class="vs-kpi-value" style="color:#e11d48;">${formatIntBr(byClass['2nd'])}</span></div>
        <div class="vs-kpi-card"><span class="vs-kpi-label">3.ª Classe</span><span class="vs-kpi-value" style="color:#2563eb;">${formatIntBr(byClass['3rd'])}</span></div>
      </div>

      <div id="vs-mac-inline-host"></div>

      <section class="vs-card">
        <div class="vs-card-head">
          <span class="vs-card-title">Orações Condicionais do NT (${formatIntBr(shown.length)} de ${formatIntBr(items.length)})</span>
          <span style="font-size:12px;color:var(--text-muted);">toque na ref. para ler aqui</span>
        </div>
        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(275px,1fr));gap:9px;">
          ${shown.map((cd) => {
            const rKey = `cond:${cd.id}:${cd.refPt}`;
            return `
              <article style="padding:11px 12px;border-radius:10px;border:1px solid var(--border);border-left:4px solid ${escapeHtml(cd.classColor)};background:var(--bg-app);display:flex;flex-direction:column;gap:5px;font-size:13px;">
                <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap;">
                  <strong style="color:${escapeHtml(cd.classColor)};">${escapeHtml(cd.classLabelPt)}</strong>
                  <span style="display:inline-flex;gap:5px;align-items:center;">
                    <button type="button" class="app-open-ref-btn${activePreviewKey === rKey ? ' is-active' : ''}"
                      data-mac-ref-key="${escapeHtml(rKey)}"
                      data-mac-ref-txt="${escapeHtml(cd.refPt)}"
                      data-mac-fallback="${cd.book}:${cd.chapter}:${cd.verseStart}"
                      data-mac-title="${escapeHtml(`Condicional (${cd.classShortPt}) — ${cd.refPt}`)}"
                      data-mac-sub="${escapeHtml(cd.translationHintPt)}"
                    >${escapeHtml(cd.refPt)}</button>
                    <button type="button" class="vs-chip-btn" data-mac-open-panel="${cd.book}:${cd.chapter}:${cd.verseStart}:discourse">Texto Original</button>
                  </span>
                </div>
                <div style="font-weight:600;">${escapeHtml(cd.translationHintPt)}</div>
                ${cd.protasisText ? `<div style="font-size:12.4px;"><strong style="color:#2563eb;">Prótase:</strong> ${escapeHtml(cd.protasisText)}</div>` : ''}
                ${cd.apodosisText ? `<div style="font-size:12.4px;"><strong style="color:#059669;">Apódose:</strong> ${escapeHtml(cd.apodosisText)}</div>` : ''}
                ${cd.notes ? `<div style="font-size:12px;color:var(--text-muted);">${escapeHtml(cd.notes)}</div>` : ''}
              </article>
            `;
          }).join('') || '<div style="padding:14px;color:var(--text-muted);">Nenhuma condicional encontrada neste recorte.</div>'}
        </div>
        ${items.length > visibleLimit ? buildAutoLoadSentinelHtml({ id: 'vs-mac-more', text: `Carregando mais (${formatIntBr(items.length - visibleLimit)} restantes)…` }) : ''}
        ${items.length >= 300 ? '<p style="margin:0;font-size:12.5px;color:var(--text-muted);">Consulta limitada às 300 primeiras condicionais do recorte; escolha um livro ou coleção menor para ver o restante.</p>' : ''}
      </section>
    `;
  }

  function buildSpeakersResultHtml() {
    const items = (data && data.items) || [];
    const books = (data && data.books) || resolveBooksList({ ntOnly: false });
    const totalQuotes = items.reduce((acc, s) => acc + (s.quoteCount || 0), 0);
    const maxNest = items.reduce((acc, s) => Math.max(acc, s.maxNesting || 1), 1);

    const barItems = items.map((s) => {
      const speakerKey = String(s.speakerLabelPurePt || s.speakerLabel || s.speakerLabelPt || '').toLowerCase();
      const drillKey = `spk:${speakerKey}`;
      drillRegistry.set(drillKey, {
        kind: 'speaker',
        books,
        speakerKey,
        title: `${s.speakerLabelPt} (${s.speakerKindLabelPt})`,
        subtitle: `${getScopeSummaryLabel()} • ${s.booksCount} ${s.booksCount === 1 ? 'livro' : 'livros'}`,
        defaultViewMode: 'quotes'
      });
      return {
        labelPt: `${s.speakerLabelPt} (${s.speakerKindLabelPt})`,
        count: s.quoteCount,
        sub: `${s.booksCount} ${s.booksCount === 1 ? 'livro' : 'livros'} • aninhamento até nível ${s.maxNesting}`,
        barColor: s.speakerColor,
        drillKey
      };
    });

    return `
      <div class="vs-kpi-grid">
        <div class="vs-kpi-card"><span class="vs-kpi-label">Recorte</span><span class="vs-kpi-value" style="font-size:16px;">${escapeHtml(getScopeSummaryLabel())}</span></div>
        <div class="vs-kpi-card"><span class="vs-kpi-label">Falantes</span><span class="vs-kpi-value">${formatIntBr(items.length)}</span><span class="vs-kpi-sub">${items.length >= 60 ? 'os 60 com mais citações do recorte' : 'no recorte'}</span></div>
        <div class="vs-kpi-card"><span class="vs-kpi-label">Citações Diretas</span><span class="vs-kpi-value">${formatIntBr(totalQuotes)}</span></div>
        <div class="vs-kpi-card"><span class="vs-kpi-label">Aninhamento Máx.</span><span class="vs-kpi-value">Nível ${maxNest}</span></div>
      </div>

      <section class="vs-card vs-mac-chart-card">
        <div class="vs-card-head">
          <span class="vs-card-title">Quem Mais Fala no Recorte (Citações Diretas)</span>
          <span style="font-size:12px;color:var(--text-muted);">toque em um falante</span>
        </div>
        <p style="margin:0;color:var(--text-muted);line-height:1.55;font-size:13px;">
          Este recurso conta só as <strong>citações diretas anotadas</strong> na base de falantes
          (Clear-Bible/FCBH): trechos entre aspas nas traduções inglesas, projetados no texto
          original, com o falante identificado. A voz do <strong>autor da carta ou do narrador</strong>
          não entra na contagem — por isso uma epístola como Romanos mostra poucos falantes, quase
          todos vozes do Antigo Testamento citadas por Paulo (Deus, Davi, Isaías, Moisés), e
          saudações como a de <strong>Tércio em Romanos 16:22</strong> não aparecem: na base, ela não
          é anotada como citação direta. Livros narrativos (Gênesis, Atos) têm centenas de citações.
        </p>
        ${renderHorizontalBarsHtml(
          barItems,
          { labelKey: 'labelPt', valueKey: 'count', subKey: 'sub', activeDrillKey }
        )}
      </section>

      <div id="vs-mac-drill-host"></div>
    `;
  }

  function buildDiffsResultHtml() {
    const items = (data && data.items) || [];
    const shown = items.slice(0, visibleLimit);

    return `
      <div class="vs-kpi-grid">
        <div class="vs-kpi-card"><span class="vs-kpi-label">Recorte NT</span><span class="vs-kpi-value" style="font-size:16px;">${escapeHtml(getScopeSummaryLabel())}</span></div>
        <div class="vs-kpi-card"><span class="vs-kpi-label">Versículos com Variante</span><span class="vs-kpi-value" style="color:#d97706;">${formatIntBr(items.length)}</span></div>
      </div>

      <div id="vs-mac-inline-host"></div>

      <section class="vs-card">
        <div class="vs-card-head">
          <span class="vs-card-title">Diferenças Textuais SBLGNT &times; Nestle 1904 (${formatIntBr(shown.length)} de ${formatIntBr(items.length)})</span>
        </div>
        <div style="display:flex;flex-direction:column;gap:9px;">
          ${shown.map((d) => {
            const rKey = `diff:${d.book}:${d.chapter}:${d.verse}`;
            return `
              <article style="padding:11px 12px;border-radius:10px;border:1px solid var(--border);border-left:4px solid #d97706;background:var(--bg-app);display:flex;flex-direction:column;gap:6px;font-size:13px;">
                <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
                  <span style="display:inline-flex;gap:6px;align-items:center;">
                    <button type="button" class="app-open-ref-btn${activePreviewKey === rKey ? ' is-active' : ''}"
                      data-mac-ref-key="${escapeHtml(rKey)}"
                      data-mac-ref-txt="${escapeHtml(d.refPt)}"
                      data-mac-fallback="${d.book}:${d.chapter}:${d.verse}"
                      data-mac-title="${escapeHtml(`Variante SBLGNT × N1904 — ${d.refPt}`)}"
                      data-mac-sub="${escapeHtml(`Tipo: ${d.diffKind}`)}"
                    >${escapeHtml(d.refPt)}</button>
                    <button type="button" class="vs-chip-btn" data-mac-open-panel="${d.book}:${d.chapter}:${d.verse}:discourse">Texto Original</button>
                  </span>
                  <span class="vs-q-badge" style="background:rgba(217,119,6,0.15);color:#b45309;border:0;">${escapeHtml(d.diffKind)}</span>
                </div>
                <div><strong style="color:var(--accent);">SBLGNT:</strong> ${escapeHtml(d.sblgntText || '(ausente)')}</div>
                <div><strong style="color:#0d9488;">N1904:</strong> ${escapeHtml(d.n1904Text || '(ausente)')}</div>
              </article>
            `;
          }).join('') || '<div style="padding:14px;color:var(--text-muted);">Nenhuma diferença textual registrada (ou edição Nestle 1904 não incluída na compilação do banco).</div>'}
        </div>
        ${items.length > visibleLimit ? buildAutoLoadSentinelHtml({ id: 'vs-mac-more', text: `Carregando mais (${formatIntBr(items.length - visibleLimit)} restantes)…` }) : ''}
        ${items.length >= 300 ? '<p style="margin:0;font-size:12.5px;color:var(--text-muted);">Consulta limitada aos 300 primeiros versículos com variante do recorte; escolha um livro para ver o restante.</p>' : ''}
      </section>
    `;
  }

  function render() {
    if (destroyed || !containerEl) return;

    if (loading) {
      containerEl.innerHTML = `${docked ? '' : buildControlsHtml()}<section class="vs-progress-box"><div style="font-weight:700;">Consultando banco de Texto Original off-line...</div></section>`;
      if (!docked) bindControls(containerEl, { isDropdown: false });
      return;
    }

    if (!dbStatus || !dbStatus.available) {
      containerEl.innerHTML = `
        <section class="vs-card">
          <div class="vs-card-title">Banco de Texto Original ainda não instalado</div>
          <p style="margin:0;color:var(--text-muted);line-height:1.55;">
            Para ativar DNA Semântico (SDBH / Louw-Nida), Perfil Gramatical (Binyanim e Indicativo × Imperativo), Condicionais do NT, Ranking de Falantes e Crítica Textual SBLGNT × Nestle 1904:
          </p>
          <ol style="margin:0;padding-left:18px;color:var(--text-muted);line-height:1.6;font-size:13.5px;">
            <li>Execute o workflow de compilação do banco de <strong>Texto Original</strong> na aba <em>Actions</em> do seu GitHub (sem precisar de PC) e baixe o artefato gerado.</li>
            <li>Extraia o arquivo do banco de Texto Original para <code>EstudoBiblico/Download/</code>.</li>
            <li>Volte ao aplicativo e toque no botão abaixo para vincular automaticamente.</li>
          </ol>
          <div class="vs-seg-row">
            <button type="button" class="vs-chip-btn is-active" id="vs-mac-check-inbox">Verificar EstudoBiblico/Download</button>
            <button type="button" class="vs-chip-btn" id="vs-mac-retry">Tentar novamente</button>
          </div>
        </section>
      `;
      containerEl.querySelector('#vs-mac-check-inbox')?.addEventListener('click', () => {
        window.dispatchEvent(new CustomEvent('app:open-download-inbox', { detail: {} }));
      });
      containerEl.querySelector('#vs-mac-retry')?.addEventListener('click', () => {
        loadData({ forceStatus: true });
      });
      return;
    }

    if (errorMsg) {
      containerEl.innerHTML = `${docked ? '' : buildControlsHtml()}<section class="vs-card"><div style="color:#c62828;font-weight:700;">${escapeHtml(errorMsg)}</div></section>`;
      if (!docked) bindControls(containerEl, { isDropdown: false });
      return;
    }

    drillRegistry = new Map();

    let resultHtml = '';
    if (subMode === 'domains') resultHtml = buildDomainsResultHtml();
    else if (subMode === 'grammar') resultHtml = buildGrammarResultHtml();
    else if (subMode === 'conditionals') resultHtml = buildConditionalsResultHtml();
    else if (subMode === 'speakers') resultHtml = buildSpeakersResultHtml();
    else resultHtml = buildDiffsResultHtml();

    containerEl.innerHTML = `${docked ? '' : buildControlsHtml()}${resultHtml}`;
    if (!docked) bindControls(containerEl, { isDropdown: false });

    bindAutoLoadSentinel(containerEl, '#vs-mac-more', () => {
      const prevScroll = containerEl.scrollTop;
      visibleLimit += 60;
      render();
      containerEl.scrollTop = prevScroll;
    });

    containerEl.querySelectorAll('[data-mac-drill-key]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const dKey = btn.getAttribute('data-mac-drill-key') || '';
        openDrilldownByKey(dKey);
      });
    });

    containerEl.querySelectorAll('[data-mac-ref-key]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const key = btn.getAttribute('data-mac-ref-key') || '';
        const refText = btn.getAttribute('data-mac-ref-txt') || '';
        const title = btn.getAttribute('data-mac-title') || refText;
        const subtitle = btn.getAttribute('data-mac-sub') || '';
        const [fbBook, fbCh, fbV] = (btn.getAttribute('data-mac-fallback') || '').split(':').map(Number);
        openInlineRef({
          key,
          title,
          subtitle,
          refText,
          fallbackObj: fbBook > 0 ? { book: fbBook, chapter: fbCh || 1, verse: fbV || 1, label: refText } : null
        });
      });
    });

    containerEl.querySelectorAll('[data-mac-open-panel]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const [pb, pc, pv, ptab] = (btn.getAttribute('data-mac-open-panel') || '').split(':');
        openMaculaVersePanel({
          book: Number(pb) || 1,
          chapter: Number(pc) || 1,
          verse: Number(pv) || 1,
          initialTab: ptab || 'discourse',
          onLookupDictionary,
          onNavigateVerse,
          onAskAiWithGrounding: (prompt) => {
            window.dispatchEvent(new CustomEvent('app:open-gemini-with-prompt', { detail: { prompt } }));
          },
          onOpenInboxSetup: () => {
            window.dispatchEvent(new CustomEvent('app:open-download-inbox', { detail: {} }));
          }
        });
      });
    });
  }

  loadData({ forceStatus: false });

  return () => {
    destroyed = true;
    resetDrillSelection();
    runSeq++;
  };
}

// FIM visual-studio-macula.js

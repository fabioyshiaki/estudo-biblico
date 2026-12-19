import { getBookName } from '../core/canon.js';
import {
  CANON_BOOK_GROUPS,
  getBookGroupById,
  normalizeWordKey
} from '../formats/analytics-service.js';
import { escapeHtml } from './visual-studio-renderers.js';
import { renderInlinePassageBox } from './inline-passage-preview.js';
import { loadEbAppJson } from '../formats/ebapp.js';
import { mountEbAppGate } from './ebapp-gate.js';

// Conteúdo no módulo de Aplicações ConteudoVisual.ebapp (fora do app).
let MIRACLE_DOMAINS = null;
let PERFORMERS = null;
let MIRACLES_DATA = null;

function buildGroupOptgroupsHtml(selectedId) {
  const byCat = new Map();
  for (const g of CANON_BOOK_GROUPS) {
    if (!byCat.has(g.category)) byCat.set(g.category, []);
    byCat.get(g.category).push(g);
  }
  return Array.from(byCat.entries()).map(([cat, list]) => `
    <optgroup label="${escapeHtml(cat)}">
      ${list.map((g) => `<option value="${escapeHtml(g.id)}" ${g.id === selectedId ? 'selected' : ''}>${escapeHtml(g.label)}</option>`).join('')}
    </optgroup>
  `).join('');
}

function renderMiraclesTabInner(containerEl, {
  onNavigateVerse = null,
  docked = false,
  registerTopControls = null,
  syncTopControls = null
} = {}) {
  if (!containerEl) return () => {};

  let scopeType = 'all';
  let selectedGroupId = 'gospels';
  let selectedBook = 40;
  let activePerformer = 'Todos';
  let activeDomain = 'all';
  let searchQuery = '';
  let activePreviewKey = '';
  let destroyed = false;

  const booksWithMiracles = Array.from(
    new Set(MIRACLES_DATA.flatMap((m) => m.refs.map((r) => r.book)))
  ).sort((a, b) => a - b);

  function notifyTopControls(rebuildDropdown = true) {
    if (docked && typeof syncTopControls === 'function') {
      syncTopControls({ rebuildDropdown });
    }
  }

  function hasActiveFilters() {
    return Boolean(
      scopeType !== 'all' ||
      activePerformer !== 'Todos' ||
      activeDomain !== 'all' ||
      searchQuery.trim()
    );
  }

  function resetFilters() {
    scopeType = 'all';
    activePerformer = 'Todos';
    activeDomain = 'all';
    searchQuery = '';
    activePreviewKey = '';
  }

  function matchesScope(m) {
    if (scopeType === 'all') return true;
    if (scopeType === 'ot') return m.refs.some((r) => r.book <= 39);
    if (scopeType === 'nt') return m.refs.some((r) => r.book >= 40);
    if (scopeType === 'group') {
      const grpSet = new Set(getBookGroupById(selectedGroupId).books);
      return m.refs.some((r) => grpSet.has(r.book));
    }
    if (scopeType === 'book') {
      return m.refs.some((r) => r.book === selectedBook);
    }
    return true;
  }

  function buildControlsHtml() {
    return `
      <section class="vs-card">
        <div class="vs-card-title">Milagres da Bíblia — AT &amp; NT (${MIRACLES_DATA.length} registros)</div>
        <div class="vs-seg-row">
          <button type="button" class="vs-chip-btn${scopeType === 'all' ? ' is-active' : ''}" data-mir-scope="all">Toda a Bíblia</button>
          <button type="button" class="vs-chip-btn${scopeType === 'ot' ? ' is-active' : ''}" data-mir-scope="ot">AT</button>
          <button type="button" class="vs-chip-btn${scopeType === 'nt' ? ' is-active' : ''}" data-mir-scope="nt">NT</button>
          <button type="button" class="vs-chip-btn${scopeType === 'group' ? ' is-active' : ''}" data-mir-scope="group">Coleção</button>
          <button type="button" class="vs-chip-btn${scopeType === 'book' ? ' is-active' : ''}" data-mir-scope="book">Livro</button>
        </div>

        <div class="vs-controls-grid">
          ${scopeType === 'group' ? `<select class="vs-select" id="vs-mir-group">${buildGroupOptgroupsHtml(selectedGroupId)}</select>` : ''}
          ${scopeType === 'book' ? `<select class="vs-select" id="vs-mir-book">${booksWithMiracles.map((b) => `<option value="${b}" ${b === selectedBook ? 'selected' : ''}>${escapeHtml(getBookName(b))}</option>`).join('')}</select>` : ''}
          <select class="vs-select" id="vs-mir-perf" aria-label="Quem realizou o milagre">
            ${PERFORMERS.map((p) => `<option value="${escapeHtml(p)}" ${p === activePerformer ? 'selected' : ''}>Realizador: ${escapeHtml(p)}</option>`).join('')}
          </select>
          <input type="search" class="vs-select" id="vs-mir-search" value="${escapeHtml(searchQuery)}" placeholder="Buscar milagre ou local..." autocomplete="off" />
          ${hasActiveFilters() ? '<button type="button" class="vs-chip-btn" id="vs-mir-clear-flt">Limpar</button>' : ''}
        </div>

        <div class="vs-seg-row">
          ${MIRACLE_DOMAINS.map((d) => `
            <button type="button" class="vs-chip-btn${activeDomain === d.id ? ' is-active' : ''}" data-mir-dom="${d.id}">
              ${escapeHtml(d.label)}
            </button>
          `).join('')}
        </div>
      </section>
    `;
  }

  function bindControls(scopeRoot, { isDropdown = false } = {}) {
    if (!scopeRoot) return;
    scopeRoot.querySelectorAll('[data-mir-scope]').forEach((btn) => {
      btn.addEventListener('click', () => {
        scopeType = btn.getAttribute('data-mir-scope') || 'all';
        activePreviewKey = '';
        notifyTopControls(true);
        render();
      });
    });

    scopeRoot.querySelector('#vs-mir-group')?.addEventListener('change', (ev) => {
      selectedGroupId = ev.target.value || 'gospels';
      activePreviewKey = '';
      notifyTopControls(false);
      render();
    });

    scopeRoot.querySelector('#vs-mir-book')?.addEventListener('change', (ev) => {
      selectedBook = Number(ev.target.value) || 40;
      activePreviewKey = '';
      notifyTopControls(false);
      render();
    });

    scopeRoot.querySelector('#vs-mir-perf')?.addEventListener('change', (ev) => {
      activePerformer = ev.target.value || 'Todos';
      activePreviewKey = '';
      notifyTopControls(true);
      render();
    });

    scopeRoot.querySelector('#vs-mir-clear-flt')?.addEventListener('click', () => {
      resetFilters();
      notifyTopControls(true);
      render();
    });

    scopeRoot.querySelector('#vs-mir-search')?.addEventListener('input', (ev) => {
      searchQuery = ev.target.value || '';
      activePreviewKey = '';
      if (isDropdown) {
        notifyTopControls(false);
        render();
      } else {
        render();
        const inp = containerEl.querySelector('#vs-mir-search');
        if (inp) { inp.focus(); inp.setSelectionRange(inp.value.length, inp.value.length); }
      }
    });

    scopeRoot.querySelectorAll('[data-mir-dom]').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeDomain = btn.getAttribute('data-mir-dom') || 'all';
        activePreviewKey = '';
        notifyTopControls(true);
        render();
      });
    });
  }

  if (docked && typeof registerTopControls === 'function') {
    registerTopControls({
      getLabel: () => {
        const parts = [];
        if (scopeType === 'ot') parts.push('AT');
        else if (scopeType === 'nt') parts.push('NT');
        else if (scopeType === 'group') parts.push(getBookGroupById(selectedGroupId).label);
        else if (scopeType === 'book') parts.push(getBookName(selectedBook));

        if (activePerformer !== 'Todos') parts.push(activePerformer);
        if (activeDomain !== 'all') {
          const dObj = MIRACLE_DOMAINS.find((d) => d.id === activeDomain);
          if (dObj) parts.push(dObj.label);
        }
        if (searchQuery.trim()) parts.push(`"${searchQuery.trim()}"`);
        return parts.length ? parts.join(' • ') : `Todos (${MIRACLES_DATA.length})`;
      },
      hasDot: hasActiveFilters,
      buildHtml: buildControlsHtml,
      bind: (slotEl) => bindControls(slotEl, { isDropdown: true })
    });
  }

  function openInlineMiracleRef({ title, subtitle, refLbl, key }) {
    const host = containerEl.querySelector('#vs-mir-inline-host');
    if (!host) return;
    if (!refLbl) {
      activePreviewKey = '';
      host.innerHTML = '';
      return;
    }

    activePreviewKey = key;
    containerEl.querySelectorAll('[data-mir-ref-key]').forEach((b) => {
      b.classList.toggle('is-active', b.getAttribute('data-mir-ref-key') === activePreviewKey);
    });

    renderInlinePassageBox(host, {
      title,
      subtitle,
      refs: refLbl,
      onNavigateVerse,
      onClose: () => {
        activePreviewKey = '';
        containerEl.querySelectorAll('[data-mir-ref-key]').forEach((b) => b.classList.remove('is-active'));
      }
    });

    window.requestAnimationFrame(() => {
      host.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });
  }

  function render() {
    if (destroyed || !containerEl) return;

    const qNorm = normalizeWordKey(searchQuery);
    const filtered = MIRACLES_DATA.filter((m) => {
      if (!matchesScope(m)) return false;
      if (activePerformer !== 'Todos' && m.performer !== activePerformer) return false;
      if (activeDomain !== 'all' && m.domain !== activeDomain) return false;
      if (qNorm) {
        const hay = normalizeWordKey(`${m.title} ${m.place} ${m.performer}`);
        if (!hay.includes(qNorm)) return false;
      }
      return true;
    });

    const domainMap = new Map(MIRACLE_DOMAINS.map((d) => [d.id, d]));
    const counts = {
      healing: filtered.filter((m) => m.domain === 'healing').length,
      nature: filtered.filter((m) => m.domain === 'nature').length,
      deliverance: filtered.filter((m) => m.domain === 'deliverance').length,
      resurrection: filtered.filter((m) => m.domain === 'resurrection').length
    };

    containerEl.innerHTML = `
      <div class="vs-kpi-grid">
        <div class="vs-kpi-card"><span class="vs-kpi-label">Curas Físicas</span><span class="vs-kpi-value" style="color:#0d9488;">${counts.healing}</span></div>
        <div class="vs-kpi-card"><span class="vs-kpi-label">Natureza &amp; Provisão</span><span class="vs-kpi-value" style="color:#2563eb;">${counts.nature}</span></div>
        <div class="vs-kpi-card"><span class="vs-kpi-label">Libertação &amp; Juízo</span><span class="vs-kpi-value" style="color:#7c3aed;">${counts.deliverance}</span></div>
        <div class="vs-kpi-card"><span class="vs-kpi-label">Ressurreições</span><span class="vs-kpi-value" style="color:#e11d48;">${counts.resurrection}</span></div>
      </div>

      ${docked ? '' : buildControlsHtml()}

      <div id="vs-mir-inline-host"></div>

      <section class="vs-card">
        <div class="vs-card-head">
          <span class="vs-card-title">Exibindo ${filtered.length} milagre(s)</span>
          ${docked && hasActiveFilters()
            ? '<button type="button" class="vs-chip-btn" id="vs-mir-clear-inline">Limpar filtro</button>'
            : '<span style="color:var(--text-muted);">toque na referência para ler a passagem aqui</span>'}
        </div>
        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(265px,1fr));gap:9px;">
          ${filtered.map((m, mIdx) => {
            const dom = domainMap.get(m.domain) || MIRACLE_DOMAINS[0];
            return `
              <article style="padding:12px;border-radius:10px;border:1px solid var(--border);border-left:4px solid ${dom.color};background:var(--bg-app);display:flex;flex-direction:column;gap:6px;">
                <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap;">
                  <span style="font-size:12px;font-weight:700;text-transform:uppercase;color:${dom.color};">${escapeHtml(dom.label)}</span>
                  <span style="font-size:12px;font-weight:600;color:var(--text-muted);">${escapeHtml(m.performer)}</span>
                </div>
                <strong>${escapeHtml(m.title)}</strong>
                <div style="font-size:12.5px;color:var(--text-muted);">${escapeHtml(m.place)}</div>
                <div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:auto;padding-top:4px;">
                  ${m.refs.map((r, rIdx) => {
                    const rKey = `${mIdx}:${rIdx}:${r.lbl}`;
                    return `
                      <button
                        type="button"
                        class="app-open-ref-btn${activePreviewKey === rKey ? ' is-active' : ''}"
                        data-mir-ref-key="${escapeHtml(rKey)}"
                        data-mir-idx="${mIdx}"
                        data-mir-ref-lbl="${escapeHtml(r.lbl)}"
                      >${escapeHtml(r.lbl)}</button>
                    `;
                  }).join('')}
                </div>
              </article>
            `;
          }).join('') || '<div style="padding:18px;text-align:center;color:var(--text-muted);">Nenhum milagre encontrado para este filtro.</div>'}
        </div>
      </section>
    `;

    if (!docked) {
      bindControls(containerEl, { isDropdown: false });
    } else {
      containerEl.querySelector('#vs-mir-clear-inline')?.addEventListener('click', () => {
        resetFilters();
        notifyTopControls(true);
        render();
      });
    }

    containerEl.querySelectorAll('[data-mir-ref-key]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const key = btn.getAttribute('data-mir-ref-key') || '';
        const mIdx = Number(btn.getAttribute('data-mir-idx'));
        const refLbl = btn.getAttribute('data-mir-ref-lbl') || '';
        const miracle = filtered[mIdx];
        if (!miracle || !refLbl) return;

        if (activePreviewKey === key) {
          openInlineMiracleRef({ refLbl: '' });
          btn.classList.remove('is-active');
          return;
        }

        openInlineMiracleRef({
          title: miracle.title,
          subtitle: `${miracle.performer} • ${miracle.place}`,
          refLbl,
          key
        });
      });
    });
  }

  render();
  return () => { destroyed = true; };
}

// FIM visual-studio-miracles.js
export function renderMiraclesTab(containerEl, opts = {}) {
  if (!containerEl) return () => {};
  if (MIRACLE_DOMAINS) return renderMiraclesTabInner(containerEl, opts);
  return mountEbAppGate(containerEl, 'conteudo-visual', async () => {
    const d = await loadEbAppJson('conteudo-visual', 'miracles');
    MIRACLE_DOMAINS = d.MIRACLE_DOMAINS; PERFORMERS = d.PERFORMERS; MIRACLES_DATA = d.MIRACLES_DATA;
  }, () => renderMiraclesTabInner(containerEl, opts));
}

import { normalizeWordKey } from '../formats/analytics-service.js';
import { escapeHtml } from './visual-studio-renderers.js';
import { renderInlinePassageBox } from './inline-passage-preview.js';
import { loadEbAppJson } from '../formats/ebapp.js';
import { mountEbAppGate } from './ebapp-gate.js';

// Conteúdo no módulo de Aplicações ConteudoVisual.ebapp (fora do app).
let PARABLE_THEMES = null;
let GOSPEL_SHORT_LABELS = null;
let PARABLES_DATA = null;

function ensureParablesStyles() {
  if (typeof document === 'undefined' || document.getElementById('vs-parables-styles')) return;
  const style = document.createElement('style');
  style.id = 'vs-parables-styles';
  style.textContent = `
    .vs-par-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(265px, 1fr));
      gap: 9px;
    }
    .vs-par-card {
      padding: 12px;
      border-radius: 10px;
      border: 1px solid var(--border, rgba(0, 0, 0, 0.11));
      border-top-width: 3px;
      background: var(--bg-app, #f7f5f0);
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .vs-par-card-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
    }
  `;
  document.head.appendChild(style);
}

function renderParablesTabInner(containerEl, {
  onNavigateVerse = null,
  docked = false,
  registerTopControls = null,
  syncTopControls = null
} = {}) {
  if (!containerEl) return () => {};
  ensureParablesStyles();

  let activeTheme = 'all';
  let activeGospel = 'all';
  let searchQuery = '';
  let activeParableTitle = '';
  let destroyed = false;

  function notifyTopControls(rebuildDropdown = true) {
    if (docked && typeof syncTopControls === 'function') {
      syncTopControls({ rebuildDropdown });
    }
  }

  function hasActiveFilters() {
    return Boolean(activeTheme !== 'all' || activeGospel !== 'all' || searchQuery.trim());
  }

  function buildControlsHtml() {
    return `
      <section class="vs-card">
        <div class="vs-card-head">
          <span class="vs-card-title">Mapa das Parábolas (${PARABLES_DATA.length})</span>
          <div class="vs-seg-row">
            <button type="button" class="vs-chip-btn${activeGospel === 'all' ? ' is-active' : ''}" data-par-g="all">Todos</button>
            <button type="button" class="vs-chip-btn${activeGospel === 'mt' ? ' is-active' : ''}" data-par-g="mt">Mt</button>
            <button type="button" class="vs-chip-btn${activeGospel === 'mc' ? ' is-active' : ''}" data-par-g="mc">Mc</button>
            <button type="button" class="vs-chip-btn${activeGospel === 'lc' ? ' is-active' : ''}" data-par-g="lc">Lc</button>
            <button type="button" class="vs-chip-btn${activeGospel === 'jo' ? ' is-active' : ''}" data-par-g="jo">Jo</button>
          </div>
        </div>
        <div class="vs-seg-row">
          ${PARABLE_THEMES.map((t) => `
            <button type="button" class="vs-chip-btn${activeTheme === t.id ? ' is-active' : ''}" data-par-theme="${t.id}">
              ${escapeHtml(t.label)}
            </button>
          `).join('')}
        </div>
        <div class="vs-controls-grid">
          <input type="search" class="vs-select" id="vs-par-search" value="${escapeHtml(searchQuery)}" placeholder="Buscar parábola por título ou tema..." autocomplete="off" />
          ${hasActiveFilters() ? '<button type="button" class="vs-chip-btn" id="vs-par-clear-flt">Limpar</button>' : ''}
        </div>
      </section>
    `;
  }

  function bindControls(scopeRoot, { isDropdown = false } = {}) {
    if (!scopeRoot) return;
    scopeRoot.querySelectorAll('[data-par-theme]').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeTheme = btn.getAttribute('data-par-theme') || 'all';
        notifyTopControls(true);
        render();
      });
    });

    scopeRoot.querySelectorAll('[data-par-g]').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeGospel = btn.getAttribute('data-par-g') || 'all';
        notifyTopControls(true);
        render();
      });
    });

    scopeRoot.querySelector('#vs-par-clear-flt')?.addEventListener('click', () => {
      activeTheme = 'all';
      activeGospel = 'all';
      searchQuery = '';
      notifyTopControls(true);
      render();
    });

    scopeRoot.querySelector('#vs-par-search')?.addEventListener('input', (ev) => {
      searchQuery = ev.target.value || '';
      if (isDropdown) {
        notifyTopControls(false);
        render();
      } else {
        render();
        const inp = containerEl.querySelector('#vs-par-search');
        if (inp) { inp.focus(); inp.setSelectionRange(inp.value.length, inp.value.length); }
      }
    });
  }

  if (docked && typeof registerTopControls === 'function') {
    registerTopControls({
      getLabel: () => {
        const parts = [];
        if (activeGospel !== 'all') parts.push(GOSPEL_SHORT_LABELS[activeGospel] || activeGospel.toUpperCase());
        if (activeTheme !== 'all') {
          const tObj = PARABLE_THEMES.find((t) => t.id === activeTheme);
          if (tObj) parts.push(tObj.label);
        }
        if (searchQuery.trim()) parts.push(`"${searchQuery.trim()}"`);
        return parts.length ? parts.join(' • ') : `Todas (${PARABLES_DATA.length})`;
      },
      hasDot: hasActiveFilters,
      buildHtml: buildControlsHtml,
      bind: (slotEl) => bindControls(slotEl, { isDropdown: true })
    });
  }

  function getParableRefsString(p) {
    return [p.mt && p.mt.lbl, p.mc && p.mc.lbl, p.lc && p.lc.lbl, p.jo && p.jo.lbl]
      .filter(Boolean)
      .join('; ');
  }

  function paintInlineForParable(p, themeLabel) {
    const host = containerEl.querySelector('#vs-par-inline-host');
    if (!host) return;
    if (!p) {
      host.innerHTML = '';
      return;
    }
    renderInlinePassageBox(host, {
      title: p.title,
      subtitle: themeLabel,
      refs: getParableRefsString(p),
      onNavigateVerse,
      onClose: () => {
        activeParableTitle = '';
        containerEl.querySelectorAll('[data-par-open]').forEach((b) => b.classList.remove('is-active'));
      }
    });
    window.requestAnimationFrame(() => {
      host.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });
  }

  function render() {
    if (destroyed || !containerEl) return;

    const qNorm = normalizeWordKey(searchQuery);
    const filtered = PARABLES_DATA.filter((p) => {
      if (activeTheme !== 'all' && p.theme !== activeTheme) return false;
      if (activeGospel === 'mt' && !p.mt) return false;
      if (activeGospel === 'mc' && !p.mc) return false;
      if (activeGospel === 'lc' && !p.lc) return false;
      if (activeGospel === 'jo' && !p.jo) return false;
      if (qNorm) {
        const hay = normalizeWordKey(`${p.title} ${p.lesson}`);
        if (!hay.includes(qNorm)) return false;
      }
      return true;
    });

    const themeMap = new Map(PARABLE_THEMES.map((t) => [t.id, t]));

    containerEl.innerHTML = `
      ${docked ? '' : buildControlsHtml()}

      <div id="vs-par-inline-host"></div>

      <section class="vs-card">
        <div class="vs-card-head">
          <span class="vs-card-title">Exibindo ${filtered.length} ${filtered.length === 1 ? 'parábola' : 'parábolas'}</span>
          ${docked && hasActiveFilters()
            ? '<button type="button" class="vs-chip-btn" id="vs-par-clear-inline">Limpar filtro</button>'
            : '<span style="color:var(--text-muted);">toque em Abrir para ler a passagem aqui</span>'}
        </div>
        <div class="vs-par-grid">
          ${filtered.map((p, idx) => {
            const th = themeMap.get(p.theme) || PARABLE_THEMES[0];
            const isSel = activeParableTitle === p.title;
            return `
              <article class="vs-par-card" style="border-top-color:${th.color};">
                <div class="vs-par-card-head">
                  <span style="font-size:12px;font-weight:700;text-transform:uppercase;color:${th.color};">${escapeHtml(th.label)}</span>
                  <button type="button" class="app-open-ref-btn${isSel ? ' is-active' : ''}" data-par-open="${idx}">Abrir</button>
                </div>
                <strong>${escapeHtml(p.title)}</strong>
                <div style="color:var(--text-muted);">${escapeHtml(p.lesson)}</div>
                <div style="font-size:12.5px;font-weight:700;color:var(--text-muted);">${escapeHtml(getParableRefsString(p))}</div>
              </article>
            `;
          }).join('') || '<div style="padding:18px;text-align:center;color:var(--text-muted);">Nenhuma parábola encontrada para este filtro.</div>'}
        </div>
      </section>
    `;

    const activeObj = activeParableTitle
      ? filtered.find((p) => p.title === activeParableTitle) || null
      : null;
    if (activeObj) {
      const th = themeMap.get(activeObj.theme) || PARABLE_THEMES[0];
      paintInlineForParable(activeObj, th.label);
    }

    if (!docked) {
      bindControls(containerEl, { isDropdown: false });
    } else {
      containerEl.querySelector('#vs-par-clear-inline')?.addEventListener('click', () => {
        activeTheme = 'all';
        activeGospel = 'all';
        searchQuery = '';
        notifyTopControls(true);
        render();
      });
    }

    containerEl.querySelectorAll('[data-par-open]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.getAttribute('data-par-open'));
        const item = filtered[idx];
        if (!item) return;

        if (activeParableTitle === item.title) {
          activeParableTitle = '';
          paintInlineForParable(null, '');
          btn.classList.remove('is-active');
          return;
        }

        activeParableTitle = item.title;
        containerEl.querySelectorAll('[data-par-open]').forEach((b) => {
          b.classList.toggle('is-active', b === btn);
        });
        const th = themeMap.get(item.theme) || PARABLE_THEMES[0];
        paintInlineForParable(item, th.label);
      });
    });
  }

  render();
  return () => { destroyed = true; };
}

// FIM visual-studio-parables.js
export function renderParablesTab(containerEl, opts = {}) {
  if (!containerEl) return () => {};
  if (PARABLE_THEMES) return renderParablesTabInner(containerEl, opts);
  return mountEbAppGate(containerEl, 'conteudo-visual', async () => {
    const d = await loadEbAppJson('conteudo-visual', 'parables');
    PARABLE_THEMES = d.PARABLE_THEMES; GOSPEL_SHORT_LABELS = d.GOSPEL_SHORT_LABELS; PARABLES_DATA = d.PARABLES_DATA;
  }, () => renderParablesTabInner(containerEl, opts));
}

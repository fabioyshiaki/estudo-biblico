import { normalizeWordKey } from '../formats/analytics-service.js';
import { escapeHtml } from './visual-studio-renderers.js';
import { loadEbAppJson } from '../formats/ebapp.js';
import { mountEbAppGate } from './ebapp-gate.js';

// Conteúdo no módulo de Aplicações ConteudoVisual.ebapp (fora do app).
let HARMONY_PERIODS = null;
let GOSPEL_META = null;
let HARMONY_EVENTS = null;

function getCoverageType(ev) {
  const cnt = [ev.mt, ev.mc, ev.lc, ev.jo].filter(Boolean).length;
  if (cnt === 4) return { id: 'all4', label: '4 Evangelhos', color: '#059669' };
  if (cnt === 1) return { id: 'unique', label: 'Exclusivo', color: '#e11d48' };
  if (ev.mt && ev.mc && ev.lc && !ev.jo) return { id: 'synoptic', label: 'Sinóticos', color: '#2563eb' };
  return { id: 'partial', label: `${cnt} Evangelhos`, color: '#d97706' };
}

function ensureHarmonyStyles() {
  if (typeof document === 'undefined' || document.getElementById('vs-harmony-styles')) return;
  const style = document.createElement('style');
  style.id = 'vs-harmony-styles';
  style.textContent = `
    .vs-harm-table-wrap {
      width: 100%;
      overflow-x: auto;
      border-radius: 10px;
      border: 1px solid var(--border, rgba(0, 0, 0, 0.1));
    }
    .vs-harm-table {
      width: 100%;
      min-width: 580px;
      border-collapse: collapse;
      font-size: 12.2px;
    }
    .vs-harm-table th {
      padding: 8px 8px;
      background: var(--bg-app, #f7f5f0);
      color: var(--text-muted, #626d7a);
      font-size: 11px;
      text-transform: uppercase;
      border-bottom: 1px solid var(--border, rgba(0, 0, 0, 0.1));
      text-align: left;
    }
    .vs-harm-table td {
      padding: 7px 8px;
      border-bottom: 1px solid var(--border, rgba(0, 0, 0, 0.07));
      vertical-align: middle;
    }
    .vs-harm-ref {
      display: inline-block;
      padding: 3px 7px;
      border-radius: 6px;
      border: 1px solid rgba(37, 97, 160, 0.3);
      background: var(--bg-app, #f7f5f0);
      color: var(--accent, #2561a0);
      font-size: 11.5px;
      font-weight: 800;
      cursor: pointer;
      white-space: nowrap;
    }
    .vs-harm-empty { color: var(--text-muted, #94a3b8); opacity: 0.45; font-size: 12px; }
    .vs-harm-tag {
      display: inline-block;
      padding: 1px 6px;
      border-radius: 999px;
      font-size: 10px;
      font-weight: 700;
      color: #ffffff;
      margin-top: 3px;
    }
    .vs-harm-flow-stage {
      width: 100%;
      overflow-x: auto;
      border-radius: 12px;
      border: 1px solid var(--border, rgba(0, 0, 0, 0.1));
      background: var(--bg-app, #f7f5f0);
      padding: 8px;
      -webkit-overflow-scrolling: touch;
    }
    [data-theme="dark"] .vs-harm-flow-stage {
      background: #10151c;
    }
  `;
  document.head.appendChild(style);
}

/**
 * Gráfico estilo Viz.Bible Gospel Parallels Visualizer:
 * 4 trilhas coloridas que convergem nos pontos compartilhados e se ramificam nos trechos próprios.
 */
function buildParallelsFlowSvgHtml(events, selectedIdx) {
  if (!events.length) {
    return '<div style="padding:18px;text-align:center;font-size:12.5px;color:var(--text-muted);">Nenhum evento neste filtro.</div>';
  }

  const ROW_H = 26;
  const TOP_PAD = 34;
  const H = TOP_PAD + events.length * ROW_H + 18;
  const W = 680;
  const LANE_X = { mt: 62, mc: 112, lc: 162, jo: 212 };
  const CONVERGE_X = 137;
  const LABEL_X = 248;

  const trackPaths = { mt: [], mc: [], lc: [], jo: [] };
  const nodesHtml = [];

  events.forEach((ev, idx) => {
    const y = TOP_PAD + idx * ROW_H;
    const presentKeys = GOSPEL_META.filter((g) => Boolean(ev[g.key])).map((g) => g.key);
    const isShared = presentKeys.length >= 2;
    const isSel = idx === selectedIdx;

    for (const g of GOSPEL_META) {
      if (!ev[g.key]) continue;
      const x = isShared ? CONVERGE_X : LANE_X[g.key];
      trackPaths[g.key].push({ x, y });
    }

    const startGuideX = isShared ? CONVERGE_X : LANE_X[presentKeys[0]];
    nodesHtml.push(`
      <g data-harm-sel="${idx}" style="cursor:pointer;">
        ${isSel ? `<rect x="12" y="${y - 11}" width="${W - 24}" height="22" rx="6" fill="var(--accent,#2561a0)" fill-opacity="0.12"></rect>` : ''}
        <line x1="${startGuideX}" y1="${y}" x2="${LABEL_X - 8}" y2="${y}" stroke="currentColor" stroke-opacity="${isSel ? '0.35' : '0.12'}" stroke-dasharray="2 2"></line>
        ${isShared
          ? `<circle cx="${CONVERGE_X}" cy="${y}" r="${isSel ? 7 : 5.2}" fill="${getCoverageType(ev).color}" stroke="var(--bg-surface,#fff)" stroke-width="2"></circle>`
          : `<circle cx="${LANE_X[presentKeys[0]]}" cy="${y}" r="${isSel ? 6.5 : 4.5}" fill="${GOSPEL_META.find((g) => g.key === presentKeys[0]).color}" stroke="var(--bg-surface,#fff)" stroke-width="1.8"></circle>`}
        <text x="${LABEL_X}" y="${y + 4}" font-size="11.2" font-weight="${isSel ? '900' : '600'}" fill="${isSel ? 'var(--accent,#2561a0)' : 'currentColor'}">
          ${escapeHtml(ev.title.length > 52 ? `${ev.title.slice(0, 50)}…` : ev.title)}
        </text>
      </g>
    `);
  });

  const curvesHtml = GOSPEL_META.map((g) => {
    const pts = trackPaths[g.key];
    if (pts.length < 2) return '';
    let d = `M ${pts[0].x} ${pts[0].y}`;
    for (let i = 1; i < pts.length; i++) {
      const p0 = pts[i - 1];
      const p1 = pts[i];
      const midY = (p0.y + p1.y) / 2;
      d += ` C ${p0.x} ${midY.toFixed(1)}, ${p1.x} ${midY.toFixed(1)}, ${p1.x} ${p1.y}`;
    }
    return `<path d="${d}" fill="none" stroke="${g.color}" stroke-width="2.4" stroke-opacity="0.72" stroke-linecap="round"></path>`;
  }).join('');

  return `
    <div class="vs-harm-flow-stage">
      <svg class="vs-svg-texto-legivel" viewBox="0 0 ${W} ${H}" style="width:100%;min-width:560px;height:auto;display:block;user-select:none;" role="img" aria-label="Visualizador de Paralelos dos Evangelhos">
        ${GOSPEL_META.map((g) => `
          <text x="${LANE_X[g.key]}" y="16" text-anchor="middle" font-size="11" font-weight="900" fill="${g.color}">${g.abbr}</text>
          <line x1="${LANE_X[g.key]}" y1="22" x2="${LANE_X[g.key]}" y2="${H - 10}" stroke="${g.color}" stroke-opacity="0.12" stroke-width="1"></line>
        `).join('')}
        <text x="${LABEL_X}" y="16" font-size="11" font-weight="800" fill="var(--text-muted,#64748b)">PERÍCOPE / EVENTO (toque para abrir referências)</text>
        ${curvesHtml}
        ${nodesHtml.join('')}
      </svg>
    </div>
    <div style="font-size:11.5px;color:var(--text-muted);margin-top:4px;">
      Pontos centrais = eventos compartilhados (convergência); desvios laterais = ramificações exclusivas de cada Evangelho.
    </div>
  `;
}

function renderHarmonyTabInner(containerEl, {
  onNavigateVerse = null,
  onOpenTab = null,
  docked = false,
  registerTopControls = null,
  syncTopControls = null
} = {}) {
  if (!containerEl) return () => {};
  ensureHarmonyStyles();

  let listMode = 'detailed'; // 'detailed' | 'essential'
  let viewMode = 'flow'; // 'flow' | 'table'
  let activePeriod = 'all';
  let activeCoverage = 'all';
  let searchQuery = '';
  let selectedIdx = 0;
  let destroyed = false;

  function notifyTopControls(rebuildDropdown = true) {
    if (docked && typeof syncTopControls === 'function') {
      syncTopControls({ rebuildDropdown });
    }
  }

  function hasActiveFilters() {
    return Boolean(activePeriod !== 'all' || activeCoverage !== 'all' || searchQuery.trim());
  }

  function buildControlsHtml() {
    const coreCount = HARMONY_EVENTS.filter((e) => e.core).length;
    return `
      <section class="vs-card">
        <div class="vs-card-head">
          <span class="vs-card-title">Harmonia Sinótica &amp; Paralelos</span>
          <div class="vs-seg-row">
            <button type="button" class="vs-chip-btn${listMode === 'detailed' ? ' is-active' : ''}" data-harm-list="detailed" style="padding:3px 9px;font-size:11.2px;">Detalhada (${HARMONY_EVENTS.length})</button>
            <button type="button" class="vs-chip-btn${listMode === 'essential' ? ' is-active' : ''}" data-harm-list="essential" style="padding:3px 9px;font-size:11.2px;">Essencial (${coreCount})</button>
          </div>
        </div>

        <div class="vs-controls-grid">
          <select class="vs-select" id="vs-harm-period" aria-label="Filtrar por período">
            ${HARMONY_PERIODS.map((p) => `<option value="${p.id}" ${p.id === activePeriod ? 'selected' : ''}>${escapeHtml(p.label)}</option>`).join('')}
          </select>
          <input type="search" class="vs-select" id="vs-harm-search" value="${escapeHtml(searchQuery)}" placeholder="Buscar evento..." autocomplete="off" />
        </div>

        <div class="vs-seg-row" style="justify-content:space-between;">
          <div class="vs-seg-row">
            <button type="button" class="vs-chip-btn${activeCoverage === 'all' ? ' is-active' : ''}" data-harm-cov="all" style="padding:3px 9px;font-size:11.5px;">Todos</button>
            <button type="button" class="vs-chip-btn${activeCoverage === 'all4' ? ' is-active' : ''}" data-harm-cov="all4" style="padding:3px 9px;font-size:11.5px;">4 Evangelhos</button>
            <button type="button" class="vs-chip-btn${activeCoverage === 'synoptic' ? ' is-active' : ''}" data-harm-cov="synoptic" style="padding:3px 9px;font-size:11.5px;">Sinóticos</button>
            <button type="button" class="vs-chip-btn${activeCoverage === 'unique' ? ' is-active' : ''}" data-harm-cov="unique" style="padding:3px 9px;font-size:11.5px;">Exclusivos</button>
          </div>
          <div class="vs-seg-row">
            <button type="button" class="vs-chip-btn${viewMode === 'flow' ? ' is-active' : ''}" data-harm-view="flow" style="padding:4px 9px;font-size:11.5px;">Fluxo Visual</button>
            <button type="button" class="vs-chip-btn${viewMode === 'table' ? ' is-active' : ''}" data-harm-view="table" style="padding:4px 9px;font-size:11.5px;">Tabela</button>
            ${hasActiveFilters() ? '<button type="button" class="vs-chip-btn" id="vs-harm-clear-flt" style="padding:4px 9px;font-size:11.5px;">Limpar</button>' : ''}
            ${onOpenTab ? '<button type="button" class="vs-chip-btn" data-harm-ot="1" style="padding:4px 9px;font-size:12px;">Ver Harmonia do AT</button>' : ''}
          </div>
        </div>
      </section>
    `;
  }

  function bindControls(scopeRoot, { isDropdown = false } = {}) {
    if (!scopeRoot) return;
    scopeRoot.querySelectorAll('[data-harm-list]').forEach((btn) => {
      btn.addEventListener('click', () => {
        listMode = btn.getAttribute('data-harm-list') || 'detailed';
        selectedIdx = 0;
        notifyTopControls(true);
        render();
      });
    });

    scopeRoot.querySelector('#vs-harm-period')?.addEventListener('change', (ev) => {
      activePeriod = ev.target.value || 'all';
      selectedIdx = 0;
      notifyTopControls(true);
      render();
    });

    scopeRoot.querySelector('#vs-harm-search')?.addEventListener('input', (ev) => {
      searchQuery = ev.target.value || '';
      selectedIdx = 0;
      if (isDropdown) {
        notifyTopControls(false);
        render();
      } else {
        render();
        const inp = containerEl.querySelector('#vs-harm-search');
        if (inp) { inp.focus(); inp.setSelectionRange(inp.value.length, inp.value.length); }
      }
    });

    scopeRoot.querySelectorAll('[data-harm-cov]').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeCoverage = btn.getAttribute('data-harm-cov') || 'all';
        selectedIdx = 0;
        notifyTopControls(true);
        render();
      });
    });

    scopeRoot.querySelectorAll('[data-harm-view]').forEach((btn) => {
      btn.addEventListener('click', () => {
        viewMode = btn.getAttribute('data-harm-view') || 'flow';
        notifyTopControls(true);
        render();
      });
    });

    scopeRoot.querySelector('[data-harm-ot]')?.addEventListener('click', () => {
      if (typeof onOpenTab === 'function') onOpenTab('harmonia-at');
    });

    scopeRoot.querySelector('#vs-harm-clear-flt')?.addEventListener('click', () => {
      activePeriod = 'all';
      activeCoverage = 'all';
      searchQuery = '';
      selectedIdx = 0;
      notifyTopControls(true);
      render();
    });
  }

  if (docked && typeof registerTopControls === 'function') {
    registerTopControls({
      getLabel: () => {
        const viewLbl = viewMode === 'table' ? 'Tabela' : 'Fluxo';
        if (searchQuery.trim()) return `Busca: "${searchQuery.trim()}" • ${viewLbl}`;
        const covLabels = { all4: '4 Ev.', synoptic: 'Sinóticos', unique: 'Exclusivos' };
        const parts = [];
        if (activePeriod !== 'all') {
          const pObj = HARMONY_PERIODS.find((p) => p.id === activePeriod);
          parts.push(pObj ? pObj.label.split(' ')[0] : activePeriod);
        } else {
          parts.push(listMode === 'essential' ? 'Essencial' : 'Detalhada');
        }
        if (activeCoverage !== 'all' && covLabels[activeCoverage]) {
          parts.push(covLabels[activeCoverage]);
        }
        parts.push(viewLbl);
        return parts.join(' • ');
      },
      hasDot: () => Boolean(
        listMode !== 'detailed' ||
        viewMode !== 'flow' ||
        activePeriod !== 'all' ||
        activeCoverage !== 'all' ||
        searchQuery.trim()
      ),
      buildHtml: buildControlsHtml,
      bind: (slotEl) => bindControls(slotEl, { isDropdown: true })
    });
  }

  function render() {
    if (destroyed || !containerEl) return;

    const baseList = listMode === 'essential'
      ? HARMONY_EVENTS.filter((e) => e.core)
      : HARMONY_EVENTS;

    const qNorm = normalizeWordKey(searchQuery);
    const filtered = baseList.filter((ev) => {
      if (activePeriod !== 'all' && ev.period !== activePeriod) return false;
      if (activeCoverage !== 'all' && getCoverageType(ev).id !== activeCoverage) return false;
      if (qNorm && !normalizeWordKey(ev.title).includes(qNorm)) return false;
      return true;
    });

    if (selectedIdx >= filtered.length) selectedIdx = 0;
    const selEv = filtered[selectedIdx] || null;

    const cellHtml = (bookNum, ref) => ref
      ? `<button type="button" class="vs-harm-ref" data-harm-jump="${bookNum}:${ref.ch}:${ref.v}">${escapeHtml(ref.label)}</button>`
      : '<span class="vs-harm-empty">—</span>';

    containerEl.innerHTML = `
      ${docked ? '' : buildControlsHtml()}

      ${viewMode === 'flow' && selEv ? `
        <section class="vs-card" style="border:1.5px solid var(--accent,#2561a0);">
          <div class="vs-card-head">
            <div>
              <div style="font-size:15px;font-weight:900;">${escapeHtml(selEv.title)}</div>
              <span class="vs-harm-tag" style="background:${getCoverageType(selEv).color};">${escapeHtml(getCoverageType(selEv).label)}</span>
            </div>
          </div>
          <div class="vs-seg-row">
            ${GOSPEL_META.map((g) => selEv[g.key]
              ? `<button type="button" class="vs-chip-btn is-active" data-harm-jump="${g.book}:${selEv[g.key].ch}:${selEv[g.key].v}" style="background:${g.color};border-color:${g.color};">${g.name} ${escapeHtml(selEv[g.key].label)}</button>`
              : `<span class="vs-chip-btn" style="opacity:0.4;cursor:default;">${g.name}: —</span>`
            ).join('')}
          </div>
        </section>
      ` : ''}

      <section class="vs-card">
        <div class="vs-card-head">
          <span class="vs-card-title">${viewMode === 'flow' ? 'Fluxo Paralelo dos Evangelhos' : 'Matriz Comparativa'} (${filtered.length} evento(s))</span>
          ${docked && hasActiveFilters() ? '<button type="button" class="vs-chip-btn" id="vs-harm-clear-inline">Limpar filtro</button>' : ''}
        </div>
        ${viewMode === 'flow'
          ? buildParallelsFlowSvgHtml(filtered, selectedIdx)
          : `
            <div class="vs-harm-table-wrap">
              <table class="vs-harm-table">
                <thead>
                  <tr>
                    <th>Evento / Perícope</th>
                    <th>Mateus</th>
                    <th>Marcos</th>
                    <th>Lucas</th>
                    <th>João</th>
                  </tr>
                </thead>
                <tbody>
                  ${filtered.map((ev) => {
                    const cov = getCoverageType(ev);
                    return `
                      <tr>
                        <td>
                          <div style="font-weight:700;">${escapeHtml(ev.title)}</div>
                          <span class="vs-harm-tag" style="background:${cov.color};">${escapeHtml(cov.label)}</span>
                        </td>
                        <td>${cellHtml(40, ev.mt)}</td>
                        <td>${cellHtml(41, ev.mc)}</td>
                        <td>${cellHtml(42, ev.lc)}</td>
                        <td>${cellHtml(43, ev.jo)}</td>
                      </tr>
                    `;
                  }).join('')}
                </tbody>
              </table>
            </div>
          `}
      </section>
    `;

    if (!docked) {
      bindControls(containerEl, { isDropdown: false });
    } else {
      containerEl.querySelector('#vs-harm-clear-inline')?.addEventListener('click', () => {
        activePeriod = 'all';
        activeCoverage = 'all';
        searchQuery = '';
        selectedIdx = 0;
        notifyTopControls(true);
        render();
      });
    }

    containerEl.querySelectorAll('[data-harm-sel]').forEach((el) => {
      el.addEventListener('click', () => {
        selectedIdx = Number(el.getAttribute('data-harm-sel')) || 0;
        render();
      });
    });

    containerEl.querySelectorAll('[data-harm-jump]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const [book, chapter, verse] = (btn.getAttribute('data-harm-jump') || '').split(':').map(Number);
        if (book > 0 && chapter > 0 && typeof onNavigateVerse === 'function') {
          onNavigateVerse({ book, chapter, verse: verse || 1 });
        }
      });
    });
  }

  render();
  return () => { destroyed = true; };
}

// FIM visual-studio-harmony.js
export function renderHarmonyTab(containerEl, opts = {}) {
  if (!containerEl) return () => {};
  if (HARMONY_PERIODS) return renderHarmonyTabInner(containerEl, opts);
  return mountEbAppGate(containerEl, 'conteudo-visual', async () => {
    const d = await loadEbAppJson('conteudo-visual', 'harmony');
    HARMONY_PERIODS = d.HARMONY_PERIODS; GOSPEL_META = d.GOSPEL_META; HARMONY_EVENTS = d.HARMONY_EVENTS;
  }, () => renderHarmonyTabInner(containerEl, opts));
}

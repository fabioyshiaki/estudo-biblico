import { escapeHtml, formatIntBr } from './visual-studio-renderers.js';

let coocVisualMode = 'bars'; // 'bars' | 'orbits' | 'radial'
let lastCoocData = null;
let lastSelectedKey = '';
let coocModeDelegateBound = false;

function bindCoocModeDelegation() {
  if (coocModeDelegateBound || typeof document === 'undefined') return;
  coocModeDelegateBound = true;

  document.addEventListener('click', (ev) => {
    const btn = ev.target.closest('[data-cooc-vmode]');
    if (!btn) return;
    const next = btn.getAttribute('data-cooc-vmode') || 'bars';
    if (next === coocVisualMode) return;
    coocVisualMode = next;
    const host = document.getElementById('vs-cooc-viz-host');
    if (host && lastCoocData) {
      host.innerHTML = buildCoocVizInnerHtml(lastCoocData, lastSelectedKey);
      host.dispatchEvent(new CustomEvent('vs-cooc-viz-updated', { bubbles: true }));
    }
  });
}

export function ensureVisualCooccurrenceStyles() {
  bindCoocModeDelegation();
  if (typeof document === 'undefined') return;
  if (document.getElementById('visual-studio-cooccurrence-styles')) return;

  const style = document.createElement('style');
  style.id = 'visual-studio-cooccurrence-styles';
  style.textContent = `
    .vs-cooc-input-row {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      align-items: center;
    }
    .vs-cooc-input {
      flex: 1;
      min-width: 170px;
      padding: 8px 11px;
      border-radius: 10px;
      border: 1px solid var(--border, rgba(0, 0, 0, 0.16));
      background: var(--bg-app, #f7f5f0);
      color: var(--text-main, #1f242b);
      font-size: 13.5px;
      font-weight: 600;
    }
    .vs-cooc-bar-list { display: flex; flex-direction: column; gap: 7px; }
    .vs-cooc-bar-row {
      display: grid;
      grid-template-columns: minmax(95px, 145px) 1fr auto;
      align-items: center;
      gap: 8px;
      padding: 8px 10px;
      border-radius: 10px;
      border: 1px solid var(--border, rgba(0, 0, 0, 0.09));
      background: var(--bg-app, #f7f5f0);
      color: var(--text-main, #1f242b);
      text-align: left;
      cursor: pointer;
    }
    .vs-cooc-bar-row.is-selected {
      border-color: var(--accent, #2561a0);
      background: rgba(37, 97, 160, 0.11);
    }
    .vs-cooc-track {
      display: block;
      width: 100%;
      height: 10px;
      border-radius: 999px;
      background: rgba(128, 128, 128, 0.16);
      overflow: hidden;
    }
    .vs-cooc-fill { display: block; height: 100%; border-radius: 999px; min-width: 4px; }
    .vs-cooc-orbit-tier {
      padding: 10px 11px;
      border-radius: 11px;
      border: 1px solid var(--border, rgba(0, 0, 0, 0.1));
      border-left-width: 4px;
      background: var(--bg-app, #f7f5f0);
      display: flex;
      flex-direction: column;
      gap: 7px;
    }
    .vs-cooc-pill {
      padding: 5px 10px;
      border-radius: 999px;
      border: 1px solid var(--border, rgba(0, 0, 0, 0.14));
      background: var(--bg-surface, #ffffff);
      color: var(--text-main, #1f242b);
      font-size: 12.5px;
      font-weight: 700;
      cursor: pointer;
    }
    .vs-cooc-pill.is-selected {
      border-color: var(--accent, #2561a0);
      background: var(--accent, #2561a0);
      color: #ffffff;
    }
    .vs-cooc-svg-wrap {
      width: 100%;
      overflow-x: auto;
      border-radius: 12px;
      border: 1px solid var(--border, rgba(0, 0, 0, 0.1));
      background: var(--bg-app, #f7f5f0);
      padding: 8px;
    }
    [data-theme="dark"] .vs-cooc-svg-wrap { background: #11161d; }
  `;
  document.head.appendChild(style);
}

export function buildCoocSummaryCardsHtml(data) {
  if (!data) return '';
  const top = (data.neighbors || [])[0] || null;
  const modeLabel = data.queryCount > 1
    ? (data.queryMode === 'AND' ? 'Grupo (E — todas juntas)' : 'Grupo (OU — qualquer uma)')
    : 'Termo único';

  return `
    <div class="vs-kpi-grid">
      <div class="vs-kpi-card">
        <span class="vs-kpi-label">Âncora</span>
        <span class="vs-kpi-value" style="font-size:15px;">${escapeHtml(data.centerTerm)}</span>
        <span class="vs-kpi-sub">${escapeHtml(modeLabel)}</span>
      </div>
      <div class="vs-kpi-card">
        <span class="vs-kpi-label">Versículos-Âncora</span>
        <span class="vs-kpi-value">${formatIntBr(data.anchorVerseCount)}</span>
        <span class="vs-kpi-sub">Raio ±${data.windowRadius} vers.</span>
      </div>
      <div class="vs-kpi-card">
        <span class="vs-kpi-label">Conexão Mais Forte</span>
        <span class="vs-kpi-value" style="font-size:16px;color:#0d9488;">${top ? escapeHtml(top.label) : '—'}</span>
        <span class="vs-kpi-sub">${top ? `${formatIntBr(top.count)}× (${String(top.affinityPct).replace('.', ',')}%)` : 'Sem conexões'}</span>
      </div>
      <div class="vs-kpi-card">
        <span class="vs-kpi-label">Escopo</span>
        <span class="vs-kpi-value" style="font-size:15px;">${escapeHtml(data.scopeLabel)}</span>
        <span class="vs-kpi-sub">${escapeHtml(data.bibleLabel)}</span>
      </div>
    </div>
  `;
}

function buildCoocBarsHtml(data, selectedKey) {
  const list = data.neighbors || [];
  const maxCnt = Math.max(1, (list[0] && list[0].count) || 1);

  return `
    <div class="vs-cooc-bar-list">
      ${list.map((n, idx) => {
        const pct = Math.max(4, Math.round((n.count / maxCnt) * 100));
        const isSel = selectedKey && n.key === selectedKey;
        const barColor = idx < 5 ? '#2563eb' : (idx < 12 ? '#0d9488' : '#7c3aed');
        return `
          <button type="button" class="vs-cooc-bar-row${isSel ? ' is-selected' : ''}" data-cooc-node="${escapeHtml(n.key)}">
            <strong style="font-size:13px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${idx + 1}. ${escapeHtml(n.label)}</strong>
            <span class="vs-cooc-track"><span class="vs-cooc-fill" style="width:${pct}%;background:${barColor};"></span></span>
            <span style="font-size:12px;font-weight:800;white-space:nowrap;">${formatIntBr(n.count)}× <span style="font-weight:500;color:var(--text-muted);font-size:11px;">(${String(n.affinityPct).replace('.', ',')}%)</span></span>
          </button>
        `;
      }).join('')}
    </div>
  `;
}

function buildCoocOrbitsHtml(data, selectedKey) {
  const list = data.neighbors || [];
  const strong = list.slice(0, 6);
  const medium = list.slice(6, 14);
  const peripheral = list.slice(14);

  const renderTier = (title, sub, color, items) => {
    if (!items.length) return '';
    return `
      <div class="vs-cooc-orbit-tier" style="border-left-color:${color};">
        <div style="display:flex;align-items:baseline;justify-content:space-between;gap:6px;flex-wrap:wrap;">
          <strong style="font-size:13px;color:${color};">${escapeHtml(title)}</strong>
          <span style="font-size:11px;color:var(--text-muted);">${escapeHtml(sub)}</span>
        </div>
        <div class="vs-seg-row">
          ${items.map((n) => `
            <button type="button" class="vs-cooc-pill${selectedKey === n.key ? ' is-selected' : ''}" data-cooc-node="${escapeHtml(n.key)}">
              ${escapeHtml(n.label)} <span style="opacity:0.75;font-size:11px;">(${n.count}×)</span>
            </button>
          `).join('')}
        </div>
      </div>
    `;
  };

  return `
    <div style="display:flex;flex-direction:column;gap:9px;">
      <div style="padding:8px 11px;border-radius:10px;background:var(--accent,#2561a0);color:#fff;font-size:13px;font-weight:800;text-align:center;">
        Núcleo: ${escapeHtml(data.centerTerm)} (${formatIntBr(data.anchorVerseCount)} versículos-âncora)
      </div>
      ${renderTier('Camada 1 — Núcleo Forte', 'Maior proximidade temática', '#2563eb', strong)}
      ${renderTier('Camada 2 — Associação Média', 'Contexto recorrente', '#0d9488', medium)}
      ${renderTier('Camada 3 — Contexto Periférico', 'Coocorrência secundária', '#7c3aed', peripheral)}
    </div>
  `;
}

function buildCoocRadialSvgInner(data, selectedKey) {
  const list = (data.neighbors || []).slice(0, 16);
  const W = 520;
  const H = 380;
  const CX = W / 2;
  const CY = H / 2;
  const maxCnt = Math.max(1, (list[0] && list[0].count) || 1);

  const lines = [];
  const nodes = [];

  list.forEach((n, idx) => {
    const angle = (idx / list.length) * Math.PI * 2 - Math.PI / 2;
    const strength = n.count / maxCnt;
    const dist = 148 - strength * 42;
    const x = CX + Math.cos(angle) * dist;
    const y = CY + Math.sin(angle) * dist;
    const r = 19 + strength * 12;
    const isSel = selectedKey && n.key === selectedKey;

    lines.push(`<line x1="${CX}" y1="${CY}" x2="${x.toFixed(1)}" y2="${y.toFixed(1)}" stroke="${isSel ? '#e11d48' : '#2563eb'}" stroke-opacity="${(0.25 + strength * 0.55).toFixed(2)}" stroke-width="${(1.2 + strength * 2.8).toFixed(1)}" style="pointer-events:none;"></line>`);
    nodes.push(`
      <g data-cooc-node="${escapeHtml(n.key)}" pointer-events="all" style="cursor:pointer;">
        <circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${r.toFixed(1)}" fill="${isSel ? '#e11d48' : '#0d9488'}" fill-opacity="0.92" stroke="var(--bg-surface,#fff)" stroke-width="${isSel ? '2.5' : '1.5'}"></circle>
        <text x="${x.toFixed(1)}" y="${(y - 1).toFixed(1)}" text-anchor="middle" font-size="10.5" font-weight="800" fill="#ffffff" style="pointer-events:none;">${escapeHtml(n.label.slice(0, 12))}</text>
        <text x="${x.toFixed(1)}" y="${(y + 10).toFixed(1)}" text-anchor="middle" font-size="9" fill="#ffffff" opacity="0.92" style="pointer-events:none;">${n.count}×</text>
      </g>
    `);
  });

  return `
    <div class="vs-cooc-svg-wrap">
      <svg viewBox="0 0 ${W} ${H}" style="width:100%;max-width:520px;display:block;margin:0 auto;user-select:none;" role="img" aria-label="Grafo radial de coocorrência">
        ${lines.join('')}
        ${nodes.join('')}
        <circle cx="${CX}" cy="${CY}" r="36" fill="#2563eb" stroke="var(--bg-surface,#fff)" stroke-width="2.5"></circle>
        <text x="${CX}" y="${CY + 4}" text-anchor="middle" font-size="11.5" font-weight="900" fill="#ffffff">${escapeHtml(data.centerTerm.slice(0, 14))}</text>
      </svg>
    </div>
  `;
}

function buildCoocVizInnerHtml(data, selectedKey) {
  if (!data || !data.neighbors || !data.neighbors.length) {
    return '<div style="padding:18px;text-align:center;font-size:12.5px;color:var(--text-muted);">Nenhuma coocorrência encontrada para este termo/grupo neste escopo. Dica: use vírgula para grupo OU (ex.: <strong>graça, fé</strong>) ou + para grupo E (ex.: <strong>fé + obras</strong>).</div>';
  }

  const toolbar = `
    <div style="display:flex;flex-wrap:wrap;gap:6px;align-items:center;justify-content:space-between;margin-bottom:8px;">
      <div class="vs-seg-row">
        <button type="button" class="vs-chip-btn${coocVisualMode === 'bars' ? ' is-active' : ''}" data-cooc-vmode="bars" style="padding:4px 9px;font-size:11.5px;">&#128202; Barras</button>
        <button type="button" class="vs-chip-btn${coocVisualMode === 'orbits' ? ' is-active' : ''}" data-cooc-vmode="orbits" style="padding:4px 9px;font-size:11.5px;">&#127919; Órbitas</button>
        <button type="button" class="vs-chip-btn${coocVisualMode === 'radial' ? ' is-active' : ''}" data-cooc-vmode="radial" style="padding:4px 9px;font-size:11.5px;">&#128376;&#65039; Teia Radial</button>
      </div>
      <span style="font-size:11px;color:var(--text-muted);">toque numa palavra para ver versículos</span>
    </div>
  `;

  let body = '';
  if (coocVisualMode === 'orbits') body = buildCoocOrbitsHtml(data, selectedKey);
  else if (coocVisualMode === 'radial') body = buildCoocRadialSvgInner(data, selectedKey);
  else body = buildCoocBarsHtml(data, selectedKey);

  return toolbar + body;
}

export function buildCoocNetworkSvgHtml(data, { selectedKey = '' } = {}) {
  lastCoocData = data;
  lastSelectedKey = selectedKey;
  return `<div id="vs-cooc-viz-host">${buildCoocVizInnerHtml(data, selectedKey)}</div>`;
}

export function buildCoocDetailPanelHtml(neighbor, data) {
  if (!neighbor || !data) return '';
  return `
    <section class="vs-card" id="vs-cooc-detail-card" style="border:1.5px solid var(--accent,#2561a0);">
      <div class="vs-card-head">
        <div>
          <div style="font-size:16px;font-weight:900;color:var(--accent);">
            "${escapeHtml(data.centerTerm)}" &harr; "${escapeHtml(neighbor.label)}"
          </div>
          <div style="font-size:12px;color:var(--text-muted);">
            <strong>${formatIntBr(neighbor.count)}</strong> encontro(s) • afinidade de <strong>${String(neighbor.affinityPct).replace('.', ',')}%</strong>
          </div>
        </div>
        <div class="vs-seg-row">
          <button type="button" class="vs-chip-btn" data-cooc-recenter="${escapeHtml(neighbor.label)}" style="padding:3px 9px;font-size:11.2px;">Centralizar em "${escapeHtml(neighbor.label)}"</button>
          <button type="button" class="vs-chip-btn" data-cooc-dict="${escapeHtml(neighbor.label)}" style="padding:3px 9px;font-size:11.2px;">Dicionário</button>
          <button type="button" class="vs-chip-btn" id="vs-cooc-close-detail">&times;</button>
        </div>
      </div>
      <div class="vs-occ-list">
        ${(neighbor.samples || []).map((s) => `
          <button type="button" class="vs-occ-item" data-cooc-jump="${s.book}:${s.chapter}:${s.verse}">
            <span class="vs-occ-ref">${escapeHtml(s.ref)}</span>
            <span class="vs-occ-snippet">${escapeHtml(s.snippet)}</span>
          </button>
        `).join('')}
      </div>
    </section>
  `;
}

// ==================== TRADUÇÕES STRONG ====================

export function buildStrongSummaryCardsHtml(data) {
  if (!data) return '';
  const top = (data.translations || [])[0] || null;
  return `
    <div class="vs-kpi-grid">
      <div class="vs-kpi-card"><span class="vs-kpi-label">Código Strong</span><span class="vs-kpi-value" style="color:#2563eb;">${escapeHtml(data.strongCode)}</span><span class="vs-kpi-sub">${escapeHtml(data.bibleLabel)}</span></div>
      <div class="vs-kpi-card"><span class="vs-kpi-label">Ocorrências</span><span class="vs-kpi-value">${formatIntBr(data.totalHits)}</span><span class="vs-kpi-sub">em ${formatIntBr(data.verseHits)} vers.</span></div>
      <div class="vs-kpi-card"><span class="vs-kpi-label">Formas Traduzidas</span><span class="vs-kpi-value">${formatIntBr(data.uniqueTranslations)}</span><span class="vs-kpi-sub">palavras diferentes</span></div>
      <div class="vs-kpi-card"><span class="vs-kpi-label">Mais Comum</span><span class="vs-kpi-value" style="font-size:16px;">${top ? escapeHtml(top.label) : '—'}</span><span class="vs-kpi-sub">${top ? `${formatIntBr(top.count)}× (${String(top.sharePct).replace('.', ',')}%)` : 'Sem tags Strong'}</span></div>
    </div>
  `;
}

export function buildStrongTranslationsHtml(data, { selectedKey = '' } = {}) {
  const list = Array.isArray(data && data.translations) ? data.translations : [];
  if (!list.length) {
    return '<div style="padding:16px;text-align:center;font-size:12.5px;color:var(--text-muted);">Nenhuma ocorrência deste código Strong na Bíblia/escopo selecionados.</div>';
  }
  const maxCnt = Math.max(1, list[0].count || 1);
  return `
    <div class="vs-cooc-bar-list">
      ${list.slice(0, 30).map((t) => {
        const pct = Math.max(4, Math.round((t.count / maxCnt) * 100));
        const isSel = selectedKey && t.key === selectedKey;
        return `
          <button type="button" class="vs-cooc-bar-row${isSel ? ' is-selected' : ''}" data-strong-word="${escapeHtml(t.key)}">
            <strong style="font-size:13px;">${escapeHtml(t.label)}</strong>
            <span class="vs-cooc-track"><span class="vs-cooc-fill" style="width:${pct}%;background:#7c3aed;"></span></span>
            <span style="font-size:12px;font-weight:800;">${formatIntBr(t.count)}× <span style="font-weight:500;color:var(--text-muted);font-size:11px;">(${String(t.sharePct).replace('.', ',')}%)</span></span>
          </button>
        `;
      }).join('')}
    </div>
  `;
}

export function buildStrongDetailPanelHtml(trObj, data) {
  if (!trObj || !data) return '';
  return `
    <section class="vs-card" id="vs-strong-detail-card" style="border:1.5px solid var(--accent,#2561a0);">
      <div class="vs-card-head">
        <div>
          <div style="font-size:16px;font-weight:900;color:var(--accent);">${escapeHtml(data.strongCode)} &rarr; "${escapeHtml(trObj.label)}"</div>
          <div style="font-size:12px;color:var(--text-muted);">${formatIntBr(trObj.count)} ocorrência(s) (${String(trObj.sharePct).replace('.', ',')}%)</div>
        </div>
        <div class="vs-seg-row">
          <button type="button" class="vs-chip-btn" data-cooc-dict="${escapeHtml(data.strongCode)}" data-cooc-dict-strong="1" style="padding:3px 9px;font-size:11.2px;">Abrir Léxico Strong</button>
          <button type="button" class="vs-chip-btn" id="vs-strong-close-detail">&times;</button>
        </div>
      </div>
      <div class="vs-occ-list">
        ${(trObj.samples || []).map((s) => `
          <button type="button" class="vs-occ-item" data-cooc-jump="${s.book}:${s.chapter}:${s.verse}">
            <span class="vs-occ-ref">${escapeHtml(s.ref)}</span>
            <span class="vs-occ-snippet">${escapeHtml(s.snippet)}</span>
          </button>
        `).join('')}
      </div>
    </section>
  `;
}

import { escapeHtml, formatIntBr } from './visual-studio-renderers.js';

export function ensureVisualCompareStyles() {
  if (typeof document === 'undefined') return;
  if (document.getElementById('visual-studio-compare-styles')) return;

  const style = document.createElement('style');
  style.id = 'visual-studio-compare-styles';
  style.textContent = `
    .vs-cmp-sides-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(260px, 1fr));
      gap: 10px;
    }
    .vs-cmp-side-box {
      padding: 10px;
      border-radius: 12px;
      border: 1px solid var(--border, rgba(0, 0, 0, 0.12));
      background: var(--bg-app, #f7f5f0);
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .vs-cmp-side-box--a {
      border-top: 3px solid #2561a0;
    }
    .vs-cmp-side-box--b {
      border-top: 3px solid #0f766e;
    }
    [data-theme="dark"] .vs-cmp-side-box--a {
      border-top-color: #5da9ff;
    }
    [data-theme="dark"] .vs-cmp-side-box--b {
      border-top-color: #2dd4bf;
    }
    .vs-cmp-side-label {
      font-size: 11.5px;
      font-weight: 800;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      color: var(--text-muted, #626d7a);
    }
    .vs-cmp-cols {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(280px, 1fr));
      gap: 12px;
    }
    .vs-cmp-col-card {
      border-radius: 14px;
      border: 1px solid var(--border, rgba(0, 0, 0, 0.12));
      background: var(--bg-surface, #ffffff);
      padding: 12px;
      display: flex;
      flex-direction: column;
      gap: 9px;
    }
    .vs-cmp-col-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding-bottom: 6px;
      border-bottom: 1px solid var(--border, rgba(0, 0, 0, 0.08));
    }
    .vs-cmp-col-title {
      font-size: 13.5px;
      font-weight: 800;
    }
    .vs-cmp-col-title--a { color: #2561a0; }
    .vs-cmp-col-title--b { color: #0f766e; }
    [data-theme="dark"] .vs-cmp-col-title--a { color: #7cc4ff; }
    [data-theme="dark"] .vs-cmp-col-title--b { color: #5eead4; }

    .vs-cmp-list {
      display: flex;
      flex-direction: column;
      gap: 7px;
      max-height: 410px;
      overflow-y: auto;
    }
    .vs-cmp-item {
      padding: 8px 9px;
      border-radius: 10px;
      border: 1px solid var(--border, rgba(0, 0, 0, 0.09));
      background: var(--bg-app, #f7f5f0);
      display: flex;
      flex-direction: column;
      gap: 5px;
    }
    .vs-cmp-item-top {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
      flex-wrap: wrap;
    }
    .vs-cmp-word {
      font-size: 13.5px;
      font-weight: 800;
      color: var(--text-main, #1f242b);
    }
    .vs-cmp-badge {
      padding: 2px 7px;
      border-radius: 999px;
      font-size: 10.5px;
      font-weight: 700;
      white-space: nowrap;
      border: 1px solid var(--border, rgba(0, 0, 0, 0.12));
      background: var(--bg-surface, #ffffff);
      color: var(--text-muted, #626d7a);
    }
    .vs-cmp-badge--excl-a {
      border-color: rgba(37, 97, 160, 0.35);
      background: rgba(37, 97, 160, 0.12);
      color: #1e4e82;
    }
    .vs-cmp-badge--excl-b {
      border-color: rgba(15, 118, 110, 0.35);
      background: rgba(15, 118, 110, 0.12);
      color: #115e59;
    }
    [data-theme="dark"] .vs-cmp-badge--excl-a {
      color: #8cc2ff;
      background: rgba(93, 169, 255, 0.16);
    }
    [data-theme="dark"] .vs-cmp-badge--excl-b {
      color: #5eead4;
      background: rgba(45, 212, 191, 0.16);
    }
    .vs-cmp-bar-track {
      display: block;
      width: 100%;
      height: 10px;
      border-radius: 999px;
      background: rgba(128, 128, 128, 0.15);
      overflow: hidden;
    }
    .vs-cmp-bar-fill {
      display: block;
      height: 100%;
      border-radius: 999px;
      min-width: 6px;
    }
    .vs-cmp-bar-fill--a {
      background: linear-gradient(90deg, #2561a0, #3b82f6);
    }
    .vs-cmp-bar-fill--b {
      background: linear-gradient(90deg, #0f766e, #14b8a6);
    }
    .vs-cmp-item-foot {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
      flex-wrap: wrap;
      font-size: 11.3px;
      color: var(--text-muted, #626d7a);
    }
    .vs-cmp-actions {
      display: flex;
      align-items: center;
      gap: 5px;
      flex-wrap: wrap;
    }
    .vs-cmp-mini-btn {
      padding: 2px 7px;
      border-radius: 6px;
      border: 1px solid var(--border, rgba(0, 0, 0, 0.16));
      background: var(--bg-surface, #ffffff);
      color: var(--accent, #2561a0);
      font-size: 11px;
      font-weight: 700;
      cursor: pointer;
    }
    .vs-cmp-shared-row {
      display: grid;
      grid-template-columns: minmax(90px, 145px) 1fr auto;
      align-items: center;
      gap: 8px;
      padding: 7px 9px;
      border-radius: 10px;
      border: 1px solid var(--border, rgba(0, 0, 0, 0.09));
      background: var(--bg-app, #f7f5f0);
    }
    .vs-cmp-dual-bars {
      display: flex;
      flex-direction: column;
      gap: 4px;
    }
  `;
  document.head.appendChild(style);
}

export function buildCompareSummaryCardsHtml(data) {
  if (!data) return '';
  return `
    <div class="vs-kpi-grid">
      <div class="vs-kpi-card">
        <span class="vs-kpi-label">Similaridade Lexical</span>
        <span class="vs-kpi-value">${data.similarityPct}%</span>
        <span class="vs-kpi-sub">${formatIntBr(data.sharedCount)} termos em comum</span>
      </div>
      <div class="vs-kpi-card">
        <span class="vs-kpi-label">Lado A</span>
        <span class="vs-kpi-value" style="font-size:15px;color:#2561a0;">${escapeHtml(data.sideA.scopeLabel)}</span>
        <span class="vs-kpi-sub">${formatIntBr(data.sideA.totalRawWords)} pal. • ${formatIntBr(data.sideA.uniqueCount)} únicas</span>
      </div>
      <div class="vs-kpi-card">
        <span class="vs-kpi-label">Lado B</span>
        <span class="vs-kpi-value" style="font-size:15px;color:#0f766e;">${escapeHtml(data.sideB.scopeLabel)}</span>
        <span class="vs-kpi-sub">${formatIntBr(data.sideB.totalRawWords)} pal. • ${formatIntBr(data.sideB.uniqueCount)} únicas</span>
      </div>
      <div class="vs-kpi-card">
        <span class="vs-kpi-label">Exclusivas (Top 450)</span>
        <span class="vs-kpi-value" style="font-size:16px;">${formatIntBr(data.onlyACount)} × ${formatIntBr(data.onlyBCount)}</span>
        <span class="vs-kpi-sub">Só em A × Só em B</span>
      </div>
    </div>
  `;
}

function buildDistinctiveColumnHtml(items, side, data) {
  const isA = side === 'A';
  const sideLabel = isA ? data.sideA.scopeLabel : data.sideB.scopeLabel;
  const maxScore = items.length ? Math.max(0.01, items[0].score || 1) : 1;

  const listHtml = items.length
    ? items.map((w, idx) => {
        const pct = Math.max(6, Math.min(100, Number((((w.score || 0) / maxScore) * 100).toFixed(1))));
        const countMain = isA ? w.countA : w.countB;
        const countOther = isA ? w.countB : w.countA;
        const rateMain = isA ? w.rateA : w.rateB;
        const ratio = isA ? w.ratioAoverB : w.ratioBoverA;
        const isExcl = isA ? w.exclusiveA : w.exclusiveB;
        const occ = isA ? w.sampleOccA : w.sampleOccB;
        const badgeText = isExcl
          ? (isA ? 'Exclusiva em A' : 'Exclusiva em B')
          : `${String(ratio || 1).replace('.', ',')}× mais frequente`;

        return `
          <div class="vs-cmp-item">
            <div class="vs-cmp-item-top">
              <span class="vs-cmp-word">#${idx + 1} ${escapeHtml(w.label)}</span>
              <span class="vs-cmp-badge${isExcl ? (isA ? ' vs-cmp-badge--excl-a' : ' vs-cmp-badge--excl-b') : ''}">
                ${escapeHtml(badgeText)}
              </span>
            </div>
            <span class="vs-cmp-bar-track">
              <span class="vs-cmp-bar-fill ${isA ? 'vs-cmp-bar-fill--a' : 'vs-cmp-bar-fill--b'}" style="width:${pct}%;"></span>
            </span>
            <div class="vs-cmp-item-foot">
              <span><strong>${formatIntBr(countMain)}×</strong> vs ${formatIntBr(countOther)}× • ${String(rateMain).replace('.', ',')}/1000</span>
              <span class="vs-cmp-actions">
                ${occ ? `<button type="button" class="vs-cmp-mini-btn" data-cmp-jump="${occ.book}:${occ.chapter}:${occ.verse}">${escapeHtml(occ.shortRef)}</button>` : ''}
                <button type="button" class="vs-cmp-mini-btn" data-cmp-dict="${escapeHtml(w.isStrong ? w.key : w.label)}">Dic.</button>
              </span>
            </div>
          </div>
        `;
      }).join('')
    : '<div style="padding:16px;text-align:center;font-size:12.5px;color:var(--text-muted);">Nenhuma assinatura lexical forte encontrada neste lado.</div>';

  return `
    <div class="vs-cmp-col-card">
      <div class="vs-cmp-col-head">
        <span class="vs-cmp-col-title ${isA ? 'vs-cmp-col-title--a' : 'vs-cmp-col-title--b'}">
          Assinatura de ${escapeHtml(sideLabel)}
        </span>
        <span class="vs-cmp-badge">${items.length} termos</span>
      </div>
      <div class="vs-cmp-list">${listHtml}</div>
    </div>
  `;
}

export function buildCompareDistinctiveHtml(data) {
  if (!data) return '';
  return `
    <div class="vs-cmp-cols">
      ${buildDistinctiveColumnHtml(data.distinctiveA || [], 'A', data)}
      ${buildDistinctiveColumnHtml(data.distinctiveB || [], 'B', data)}
    </div>
  `;
}

export function buildCompareSharedHtml(data) {
  if (!data || !Array.isArray(data.shared) || !data.shared.length) {
    return '<div style="padding:16px;text-align:center;font-size:12.5px;color:var(--text-muted);">Nenhum termo compartilhado relevante encontrado.</div>';
  }

  const maxRate = data.shared.reduce((m, w) => Math.max(m, w.rateA || 0, w.rateB || 0), 0.1);

  return `
    <div class="vs-cmp-list" style="max-height:320px;">
      ${data.shared.map((w, idx) => {
        const pctA = Math.max(4, Math.min(100, Number((((w.rateA || 0) / maxRate) * 100).toFixed(1))));
        const pctB = Math.max(4, Math.min(100, Number((((w.rateB || 0) / maxRate) * 100).toFixed(1))));
        return `
          <div class="vs-cmp-shared-row">
            <div>
              <div style="font-size:13px;font-weight:800;">#${idx + 1} ${escapeHtml(w.label)}</div>
              <div style="font-size:11px;color:var(--text-muted);">A: ${formatIntBr(w.countA)}× • B: ${formatIntBr(w.countB)}×</div>
            </div>
            <div class="vs-cmp-dual-bars">
              <span class="vs-cmp-bar-track" title="Lado A: ${w.rateA}/1000"><span class="vs-cmp-bar-fill vs-cmp-bar-fill--a" style="width:${pctA}%;"></span></span>
              <span class="vs-cmp-bar-track" title="Lado B: ${w.rateB}/1000"><span class="vs-cmp-bar-fill vs-cmp-bar-fill--b" style="width:${pctB}%;"></span></span>
            </div>
            <div class="vs-cmp-actions">
              ${w.sampleOccA ? `<button type="button" class="vs-cmp-mini-btn" data-cmp-jump="${w.sampleOccA.book}:${w.sampleOccA.chapter}:${w.sampleOccA.verse}" title="Abrir exemplo no Lado A">A</button>` : ''}
              ${w.sampleOccB ? `<button type="button" class="vs-cmp-mini-btn" data-cmp-jump="${w.sampleOccB.book}:${w.sampleOccB.chapter}:${w.sampleOccB.verse}" title="Abrir exemplo no Lado B">B</button>` : ''}
            </div>
          </div>
        `;
      }).join('')}
    </div>
  `;
}

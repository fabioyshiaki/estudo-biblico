import { escapeHtml, formatIntBr } from './visual-studio-renderers.js';

export function ensureVisualCompareStyles() {
  if (typeof document === 'undefined' || document.getElementById('visual-studio-compare-styles')) return;
  const style = document.createElement('style');
  style.id = 'visual-studio-compare-styles';
  style.textContent = `
    .vs-cmp-sides-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(230px, 1fr));
      gap: 10px;
    }
    .vs-cmp-side-box {
      padding: 10px;
      border-radius: 11px;
      border: 1px solid var(--border, rgba(0, 0, 0, 0.12));
      border-top-width: 3px;
      background: var(--bg-app, #f7f5f0);
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .vs-cmp-side-box--a { border-top-color: #2563eb; }
    .vs-cmp-side-box--b { border-top-color: #0d9488; }
    .vs-cmp-side-label {
      font-size: 12px;
      font-weight: 800;
      text-transform: uppercase;
    }
    .vs-cmp-side-box--a .vs-cmp-side-label { color: #2563eb; }
    .vs-cmp-side-box--b .vs-cmp-side-label { color: #0d9488; }
    .vs-cmp-cols-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(275px, 1fr));
      gap: 12px;
    }
    .vs-cmp-word-details {
      border-radius: 9px;
      border: 1px solid var(--border, rgba(0, 0, 0, 0.09));
      background: var(--bg-app, #f7f5f0);
      overflow: hidden;
    }
    .vs-cmp-word-summary {
      list-style: none;
      padding: 8px 10px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      cursor: pointer;
    }
    .vs-cmp-word-summary::-webkit-details-marker { display: none; }
    .vs-cmp-word-body {
      padding: 8px 10px 10px;
      border-top: 1px solid var(--border, rgba(0, 0, 0, 0.08));
      background: var(--bg-surface, #ffffff);
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .vs-cmp-bridge-track {
      display: flex;
      width: 100%;
      height: 8px;
      border-radius: 999px;
      overflow: hidden;
      background: rgba(128, 128, 128, 0.16);
    }
    .vs-cmp-bridge-a { display: block; height: 100%; background: #2563eb; }
    .vs-cmp-bridge-b { display: block; height: 100%; background: #0d9488; }
  `;
  document.head.appendChild(style);
}

export function buildCompareSummaryCardsHtml(data) {
  if (!data) return '';
  return `
    <div class="vs-kpi-grid">
      <div class="vs-kpi-card">
        <span class="vs-kpi-label">Lado A</span>
        <span class="vs-kpi-value" style="font-size:15px;color:#2563eb;">${escapeHtml(data.sideA.scopeLabel)}</span>
        <span class="vs-kpi-sub">${formatIntBr(data.sideA.uniqueWords)} termos únicos</span>
      </div>
      <div class="vs-kpi-card">
        <span class="vs-kpi-label">Lado B</span>
        <span class="vs-kpi-value" style="font-size:15px;color:#0d9488;">${escapeHtml(data.sideB.scopeLabel)}</span>
        <span class="vs-kpi-sub">${formatIntBr(data.sideB.uniqueWords)} termos únicos</span>
      </div>
      <div class="vs-kpi-card">
        <span class="vs-kpi-label">Similaridade</span>
        <span class="vs-kpi-value">${data.similarityPct}%</span>
        <span class="vs-kpi-sub">${formatIntBr(data.sharedCount)} termos em comum</span>
      </div>
    </div>
  `;
}

function buildVerseListHtml(samples = [], labelPrefix = '') {
  if (!samples.length) {
    return '<div style="font-size:11.5px;color:var(--text-muted);">Sem amostras de versículos disponíveis.</div>';
  }
  return `
    ${labelPrefix ? `<div style="font-size:11px;font-weight:800;color:var(--text-muted);">${escapeHtml(labelPrefix)}</div>` : ''}
    <div class="vs-occ-list" style="max-height:210px;">
      ${samples.map((s) => `
        <button type="button" class="vs-occ-item" data-cmp-jump="${s.book}:${s.chapter}:${s.verse}">
          <span class="vs-occ-ref">${escapeHtml(s.ref)}</span>
          <span class="vs-occ-snippet">${escapeHtml(s.snippet)}</span>
        </button>
      `).join('')}
    </div>
  `;
}

function buildDistinctiveColumnHtml(title, color, list, isSideA) {
  return `
    <section class="vs-card" style="border-top:3px solid ${color};">
      <div class="vs-card-head">
        <span class="vs-card-title" style="color:${color};">${escapeHtml(title)}</span>
        <span style="font-size:11px;color:var(--text-muted);">toque na palavra p/ versículos</span>
      </div>
      <div style="display:flex;flex-direction:column;gap:7px;">
        ${list.map((item) => {
          const mainCount = isSideA ? item.countA : item.countB;
          const otherCount = isSideA ? item.countB : item.countA;
          return `
            <details class="vs-cmp-word-details">
              <summary class="vs-cmp-word-summary">
                <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                  <strong style="font-size:13.5px;">${escapeHtml(item.label)}</strong>
                  ${item.exclusive ? `<span style="padding:1px 6px;border-radius:999px;font-size:10px;font-weight:800;color:#fff;background:${color};">Exclusiva</span>` : ''}
                </div>
                <span style="font-size:11.8px;font-weight:800;color:${color};white-space:nowrap;">
                  ${formatIntBr(mainCount)}× <span style="color:var(--text-muted);font-weight:600;">(vs ${formatIntBr(otherCount)}×)</span> &#9662;
                </span>
              </summary>
              <div class="vs-cmp-word-body">
                <div style="display:flex;justify-content:flex-end;">
                  <button type="button" class="vs-chip-btn" data-cmp-dict="${escapeHtml(item.label)}" style="padding:2px 8px;font-size:11px;">&#128214; Dicionário</button>
                </div>
                ${buildVerseListHtml(item.samples)}
              </div>
            </details>
          `;
        }).join('') || '<div style="font-size:12.5px;color:var(--text-muted);padding:10px 0;">Nenhum termo distintivo encontrado.</div>'}
      </div>
    </section>
  `;
}

export function buildCompareDistinctiveHtml(data) {
  if (!data) return '';
  return `
    <div class="vs-cmp-cols-grid">
      ${buildDistinctiveColumnHtml(`Assinatura de ${data.sideA.scopeLabel}`, '#2563eb', data.distinctiveA || [], true)}
      ${buildDistinctiveColumnHtml(`Assinatura de ${data.sideB.scopeLabel}`, '#0d9488', data.distinctiveB || [], false)}
    </div>
  `;
}

export function buildCompareSharedHtml(data) {
  const list = Array.isArray(data && data.shared) ? data.shared : [];
  if (!list.length) {
    return '<div style="font-size:12.5px;color:var(--text-muted);padding:10px 0;">Nenhum vocabulário compartilhado significativo.</div>';
  }
  return `
    <div style="display:flex;flex-direction:column;gap:7px;">
      ${list.map((item) => `
        <details class="vs-cmp-word-details">
          <summary class="vs-cmp-word-summary" style="flex-direction:column;align-items:stretch;gap:5px;">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
              <strong style="font-size:13.4px;">${escapeHtml(item.label)}</strong>
              <span style="font-size:11.5px;font-weight:700;">
                <span style="color:#2563eb;">A: ${formatIntBr(item.countA)}×</span> • <span style="color:#0d9488;">B: ${formatIntBr(item.countB)}×</span> &#9662;
              </span>
            </div>
            <div class="vs-cmp-bridge-track">
              <span class="vs-cmp-bridge-a" style="width:${item.balanceA}%;"></span>
              <span class="vs-cmp-bridge-b" style="width:${item.balanceB}%;"></span>
            </div>
          </summary>
          <div class="vs-cmp-word-body">
            <div style="display:flex;justify-content:flex-end;">
              <button type="button" class="vs-chip-btn" data-cmp-dict="${escapeHtml(item.label)}" style="padding:2px 8px;font-size:11px;">&#128214; Dicionário</button>
            </div>
            ${buildVerseListHtml(item.samplesA, `Em ${data.sideA.scopeLabel} (${formatIntBr(item.countA)}×):`)}
            ${buildVerseListHtml(item.samplesB, `Em ${data.sideB.scopeLabel} (${formatIntBr(item.countB)}×):`)}
          </div>
        </details>
      `).join('')}
    </div>
  `;
}

import { escapeHtml, formatIntBr } from './visual-studio-renderers.js';

export function ensureVisualCooccurrenceStyles() {
  if (typeof document === 'undefined') return;
  if (document.getElementById('visual-studio-cooc-styles')) return;

  const style = document.createElement('style');
  style.id = 'visual-studio-cooc-styles';
  style.textContent = `
    .vs-cooc-input-row {
      display: flex;
      align-items: center;
      gap: 8px;
      flex-wrap: wrap;
    }
    .vs-cooc-input {
      flex: 1;
      min-width: 170px;
      padding: 8px 11px;
      border-radius: 10px;
      border: 1px solid var(--border, rgba(0, 0, 0, 0.2));
      background: var(--bg-app, #f7f5f0);
      color: var(--text-main, #1f242b);
      font-size: 13.5px;
      font-weight: 600;
    }
    .vs-cooc-svg-stage {
      width: 100%;
      border-radius: 12px;
      border: 1px solid var(--border, rgba(0, 0, 0, 0.1));
      background:
        radial-gradient(circle at 50% 50%, rgba(37, 97, 160, 0.08), transparent 68%),
        var(--bg-app, #f7f5f0);
      padding: 6px;
      overflow-x: auto;
      -webkit-overflow-scrolling: touch;
    }
    [data-theme="dark"] .vs-cooc-svg-stage {
      background:
        radial-gradient(circle at 50% 50%, rgba(93, 169, 255, 0.12), transparent 68%),
        #11161d;
    }
    .vs-cooc-svg {
      display: block;
      width: 100%;
      max-width: 680px;
      margin: 0 auto;
      height: auto;
      user-select: none;
    }
    .vs-cooc-node {
      cursor: pointer;
      transition: opacity 0.14s ease;
    }
    .vs-cooc-node:hover {
      opacity: 0.9;
    }
    .vs-cooc-detail {
      border-radius: 14px;
      border: 1.5px solid var(--accent, #2561a0);
      background: var(--bg-surface, #ffffff);
      padding: 12px;
      display: flex;
      flex-direction: column;
      gap: 9px;
    }
    .vs-cooc-samples {
      display: flex;
      flex-direction: column;
      gap: 6px;
      max-height: 260px;
      overflow-y: auto;
    }
    .vs-cooc-sample-btn {
      display: flex;
      flex-direction: column;
      gap: 3px;
      padding: 8px 10px;
      border-radius: 10px;
      border: 1px solid var(--border, rgba(0, 0, 0, 0.1));
      background: var(--bg-app, #f7f5f0);
      color: var(--text-main, #1f242b);
      text-align: left;
      cursor: pointer;
    }
    .vs-cooc-sample-ref {
      font-size: 12px;
      font-weight: 800;
      color: var(--accent, #2561a0);
    }
    .vs-cooc-sample-txt {
      font-size: 12.5px;
      line-height: 1.4;
    }
    .vs-strong-bars {
      display: flex;
      flex-direction: column;
      gap: 7px;
    }
    .vs-strong-row {
      display: grid;
      grid-template-columns: 28px minmax(92px, 155px) minmax(80px, 1fr) auto;
      align-items: center;
      gap: 8px;
      padding: 7px 9px;
      border-radius: 10px;
      border: 1px solid var(--border, rgba(0, 0, 0, 0.09));
      background: var(--bg-app, #f7f5f0);
      color: var(--text-main, #1f242b);
      text-align: left;
      cursor: pointer;
    }
    .vs-strong-row.is-selected {
      border-color: var(--accent, #2561a0);
      background: rgba(37, 97, 160, 0.11);
    }
    .vs-strong-track {
      display: block;
      width: 100%;
      height: 14px;
      border-radius: 999px;
      background: rgba(128, 128, 128, 0.16);
      overflow: hidden;
    }
    .vs-strong-fill {
      display: block;
      height: 100%;
      border-radius: 999px;
      min-width: 6px;
      background: linear-gradient(90deg, #0f766e, #2561a0);
    }
    [data-theme="dark"] .vs-strong-track {
      background: rgba(255, 255, 255, 0.12);
    }
    [data-theme="dark"] .vs-strong-fill {
      background: linear-gradient(90deg, #2dd4bf, #5da9ff);
    }
  `;
  document.head.appendChild(style);
}

export function buildCoocSummaryCardsHtml(data) {
  if (!data) return '';
  const topNeighbor = data.neighbors && data.neighbors[0] ? data.neighbors[0] : null;
  const radiusText = data.windowRadius === 0
    ? 'Mesmo versículo'
    : `Raio de ±${data.windowRadius} vers.`;

  return `
    <div class="vs-kpi-grid">
      <div class="vs-kpi-card">
        <span class="vs-kpi-label">Termo Central</span>
        <span class="vs-kpi-value" style="font-size:17px;">${escapeHtml(data.targetLabel)}</span>
        <span class="vs-kpi-sub">${formatIntBr(data.targetTotalOccurrences)}× em ${formatIntBr(data.targetVerseHits)} vers.</span>
      </div>
      <div class="vs-kpi-card">
        <span class="vs-kpi-label">Maior Afinidade</span>
        <span class="vs-kpi-value" style="font-size:17px;">${topNeighbor ? escapeHtml(topNeighbor.label) : '—'}</span>
        <span class="vs-kpi-sub">${topNeighbor ? `${formatIntBr(topNeighbor.coocCount)}× juntos (${topNeighbor.affinityPct}%)` : 'Sem vizinhos'}</span>
      </div>
      <div class="vs-kpi-card">
        <span class="vs-kpi-label">Janela de Contexto</span>
        <span class="vs-kpi-value" style="font-size:15px;">${escapeHtml(radiusText)}</span>
        <span class="vs-kpi-sub">${formatIntBr(data.totalVersesScanned)} vers. analisados</span>
      </div>
      <div class="vs-kpi-card">
        <span class="vs-kpi-label">Escopo</span>
        <span class="vs-kpi-value" style="font-size:15px;">${escapeHtml(data.scopeLabel)}</span>
        <span class="vs-kpi-sub">${escapeHtml(data.bibleLabel)}</span>
      </div>
    </div>
  `;
}

/**
 * Grafo radial SVG vetorial conectando o termo-alvo às palavras mais próximas no contexto.
 */
export function buildCoocNetworkSvgHtml(data, { selectedKey = '' } = {}) {
  const neighbors = Array.isArray(data && data.neighbors) ? data.neighbors : [];
  if (!data || !data.targetVerseHits || !neighbors.length) {
    return '<div style="padding:22px;text-align:center;font-size:13px;color:var(--text-muted);">Nenhuma coocorrência encontrada para este termo no escopo escolhido.</div>';
  }

  const W = 680;
  const H = 410;
  const CX = W / 2;
  const CY = H / 2;
  const count = neighbors.length;

  const linesHtml = [];
  const nodesHtml = [];

  for (let i = 0; i < count; i++) {
    const n = neighbors[i];
    const angle = (i / count) * Math.PI * 2 - Math.PI / 2;
    // Palavras mais fortes ficam mais próximas do centro
    const dist = 112 + (1 - (n.weightNorm || 0)) * 58 + (i % 2 === 0 ? 0 : 12);
    const nx = CX + Math.cos(angle) * dist;
    const ny = CY + Math.sin(angle) * dist;

    const isSel = selectedKey && n.key === selectedKey;
    const strokeW = (1.1 + (n.weightNorm || 0) * 3.2).toFixed(2);
    const lineOpacity = isSel ? '0.95' : (0.28 + (n.weightNorm || 0) * 0.45).toFixed(2);
    const strokeColor = isSel ? '#e11d48' : (n.weightNorm >= 0.6 ? '#0f766e' : '#2561a0');

    linesHtml.push(
      `<line x1="${CX}" y1="${CY}" x2="${nx.toFixed(1)}" y2="${ny.toFixed(1)}" stroke="${strokeColor}" stroke-width="${strokeW}" stroke-opacity="${lineOpacity}" stroke-linecap="round"></line>`
    );

    const pillW = Math.max(58, Math.min(118, n.label.length * 7.6 + 24));
    const pillH = 26;
    const rx = (nx - pillW / 2).toFixed(1);
    const ry = (ny - pillH / 2).toFixed(1);
    const fillBg = isSel ? '#e11d48' : (n.weightNorm >= 0.6 ? '#0f766e' : '#2561a0');

    nodesHtml.push(
      `<g class="vs-cooc-node" data-cooc-node="${escapeHtml(n.key)}">` +
        `<rect x="${rx}" y="${ry}" width="${pillW.toFixed(1)}" height="${pillH}" rx="13" fill="${fillBg}" fill-opacity="${isSel ? '1' : '0.9'}"></rect>` +
        `<text x="${nx.toFixed(1)}" y="${(ny + 4).toFixed(1)}" text-anchor="middle" font-size="11.5" font-weight="700" fill="#ffffff">${escapeHtml(n.label)} (${n.coocCount})</text>` +
        `<title>#${n.rank} ${escapeHtml(n.label)}: ${n.coocCount}× no contexto (${n.affinityPct}%)</title>` +
      '</g>'
    );
  }

  const centerW = Math.max(88, Math.min(150, data.targetLabel.length * 9 + 30));
  const centerH = 34;

  return `
    <div class="vs-cooc-svg-stage">
      <svg class="vs-cooc-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Rede de Coocorrência Semântica de ${escapeHtml(data.targetLabel)}">
        ${linesHtml.join('')}
        ${nodesHtml.join('')}
        <g>
          <rect x="${(CX - centerW / 2).toFixed(1)}" y="${(CY - centerH / 2).toFixed(1)}" width="${centerW.toFixed(1)}" height="${centerH}" rx="17" fill="#1e293b" stroke="#f59e0b" stroke-width="2.5"></rect>
          <text x="${CX}" y="${CY + 5}" text-anchor="middle" font-size="13.5" font-weight="900" fill="#ffffff">${escapeHtml(data.targetLabel)}</text>
        </g>
      </svg>
    </div>
    <div style="font-size:11.5px;color:var(--text-muted);text-align:center;">
      Quanto mais próxima e espessa a linha, maior a afinidade contextual • toque em qualquer nó para ver os versículos
    </div>
  `;
}

export function buildCoocDetailPanelHtml(neighborObj, data) {
  if (!neighborObj || !data) return '';
  const samples = Array.isArray(neighborObj.samples) ? neighborObj.samples : [];

  return `
    <div class="vs-cooc-detail" id="vs-cooc-detail-card">
      <div class="vs-card-head">
        <div>
          <div style="font-size:15.5px;font-weight:900;color:var(--accent);">
            ${escapeHtml(data.targetLabel)} &harr; ${escapeHtml(neighborObj.label)}
          </div>
          <div style="font-size:12px;color:var(--text-muted);margin-top:2px;">
            Aparecem juntos em <strong>${formatIntBr(neighborObj.coocCount)}</strong> contexto(s) (${neighborObj.affinityPct}% das ocorrências) • ${formatIntBr(neighborObj.sameVerseCount)}× no mesmo versículo
          </div>
        </div>
        <div class="vs-seg-row">
          <button type="button" class="vs-chip-btn" data-cooc-recenter="${escapeHtml(neighborObj.label)}">&#128269; Centralizar esta</button>
          <button type="button" class="vs-chip-btn" data-cooc-dict="${escapeHtml(neighborObj.label)}">&#128214; Dicionário</button>
          <button type="button" class="vs-chip-btn" id="vs-cooc-close-detail">&times;</button>
        </div>
      </div>

      <div class="vs-cooc-samples">
        ${samples.map((s) => `
          <button type="button" class="vs-cooc-sample-btn" data-cooc-jump="${s.book}:${s.chapter}:${s.verse}">
            <span class="vs-cooc-sample-ref">${escapeHtml(s.ref)}</span>
            <span class="vs-cooc-sample-txt">${escapeHtml(s.snippet)}</span>
          </button>
        `).join('')}
      </div>
    </div>
  `;
}

// ==================== COMPARADOR DE TRADUÇÕES STRONG (2.9) ====================

export function buildStrongSummaryCardsHtml(data) {
  if (!data) return '';
  const topTr = data.translations && data.translations[0] ? data.translations[0] : null;
  return `
    <div class="vs-kpi-grid">
      <div class="vs-kpi-card">
        <span class="vs-kpi-label">Código Strong</span>
        <span class="vs-kpi-value">${escapeHtml(data.strongCode)}</span>
        <span class="vs-kpi-sub">${escapeHtml(data.bibleLabel)}</span>
      </div>
      <div class="vs-kpi-card">
        <span class="vs-kpi-label">Ocorrências</span>
        <span class="vs-kpi-value">${formatIntBr(data.totalHits)}</span>
        <span class="vs-kpi-sub">em ${formatIntBr(data.verseHits)} versículo(s)</span>
      </div>
      <div class="vs-kpi-card">
        <span class="vs-kpi-label">Tradução Principal</span>
        <span class="vs-kpi-value" style="font-size:16px;">${topTr ? escapeHtml(topTr.label) : '—'}</span>
        <span class="vs-kpi-sub">${topTr ? `${formatIntBr(topTr.count)}× (${String(topTr.sharePct).replace('.', ',')}%)` : 'Sem ocorrências'}</span>
      </div>
      <div class="vs-kpi-card">
        <span class="vs-kpi-label">Formas Distintas</span>
        <span class="vs-kpi-value">${formatIntBr(data.uniqueTranslations)}</span>
        <span class="vs-kpi-sub">${escapeHtml(data.scopeLabel)}</span>
      </div>
    </div>
  `;
}

export function buildStrongTranslationsHtml(data, { selectedKey = '' } = {}) {
  if (!data) return '';

  if (!data.hasStrongData) {
    return `
      <div style="padding:18px;text-align:center;font-size:13px;line-height:1.45;color:var(--text-muted);">
        A Bíblia <strong>${escapeHtml(data.bibleLabel)}</strong> não possui marcações Strong embutidas neste escopo. Selecione uma tradução com <strong>(Strong)</strong> no topo para comparar as traduções.
      </div>
    `;
  }

  const list = Array.isArray(data.translations) ? data.translations : [];
  if (!list.length) {
    return `<div style="padding:18px;text-align:center;font-size:13px;color:var(--text-muted);">Nenhuma ocorrência encontrada para <strong>${escapeHtml(data.strongCode)}</strong> em ${escapeHtml(data.scopeLabel)}.</div>`;
  }

  const maxCount = Math.max(1, list[0].count || 1);

  return `
    <div class="vs-strong-bars">
      ${list.map((tr) => {
        const pct = Math.max(3, Math.min(100, Number(((tr.count / maxCount) * 100).toFixed(1))));
        const isSel = selectedKey && tr.key === selectedKey;
        return `
          <button type="button" class="vs-strong-row${isSel ? ' is-selected' : ''}" data-strong-word="${escapeHtml(tr.key)}">
            <span class="vs-bar-rank">#${tr.rank}</span>
            <span class="vs-bar-word">${escapeHtml(tr.label)}</span>
            <span class="vs-strong-track"><span class="vs-strong-fill" style="width:${pct}%;"></span></span>
            <span class="vs-bar-val">${formatIntBr(tr.count)}× <span style="font-weight:500;color:var(--text-muted);font-size:11px;">(${String(tr.sharePct).replace('.', ',')}%)</span></span>
          </button>
        `;
      }).join('')}
    </div>
  `;
}

export function buildStrongDetailPanelHtml(trObj, data) {
  if (!trObj || !data) return '';
  const samples = Array.isArray(trObj.samples) ? trObj.samples : [];
  return `
    <div class="vs-cooc-detail" id="vs-strong-detail-card">
      <div class="vs-card-head">
        <div>
          <div style="font-size:15.5px;font-weight:900;color:var(--accent);">
            ${escapeHtml(data.strongCode)} &rarr; "${escapeHtml(trObj.label)}"
          </div>
          <div style="font-size:12px;color:var(--text-muted);margin-top:2px;">
            Traduzido assim <strong>${formatIntBr(trObj.count)}</strong> vez(es) (${String(trObj.sharePct).replace('.', ',')}% do total)
          </div>
        </div>
        <div class="vs-seg-row">
          <button type="button" class="vs-chip-btn" data-cooc-dict="${escapeHtml(data.strongCode)}" data-cooc-dict-strong="1">&#128214; Léxico Strong</button>
          <button type="button" class="vs-chip-btn" id="vs-strong-close-detail">&times;</button>
        </div>
      </div>
      <div class="vs-cooc-samples">
        ${samples.map((s) => `
          <button type="button" class="vs-cooc-sample-btn" data-cooc-jump="${s.book}:${s.chapter}:${s.verse}">
            <span class="vs-cooc-sample-ref">${escapeHtml(s.ref)}</span>
            <span class="vs-cooc-sample-txt">${escapeHtml(s.snippet)}</span>
          </button>
        `).join('')}
      </div>
    </div>
  `;
}

import { normalizeWordKey } from '../formats/analytics-service.js';
import { escapeHtml, formatIntBr } from './visual-studio-renderers.js';

let numGridLimit = 20;
let numSearchQuery = '';
let lastRenderedData = null;
let lastSelectedId = '';
let delegateBound = false;

const KIND_BADGE = {
  cardinal: { label: 'Cardinal', color: '#2563eb' },
  ordinal: { label: 'Ordinal', color: '#7c3aed' },
  fraction: { label: 'Fração', color: '#0d9488' },
  multiple: { label: 'Multiplicativo', color: '#d97706' }
};

function bindNumGridDelegation() {
  if (delegateBound || typeof document === 'undefined') return;
  delegateBound = true;

  document.addEventListener('click', (ev) => {
    const limBtn = ev.target.closest('[data-num-limit]');
    if (!limBtn) return;
    numGridLimit = Number(limBtn.getAttribute('data-num-limit')) || 20;
    refreshNumGridInDom();
  });

  document.addEventListener('input', (ev) => {
    if (ev.target && ev.target.id === 'vs-num-search-inp') {
      numSearchQuery = ev.target.value || '';
      refreshNumGridInDom();
      const inp = document.getElementById('vs-num-search-inp');
      if (inp) {
        inp.focus();
        inp.setSelectionRange(inp.value.length, inp.value.length);
      }
    }
  });
}

function refreshNumGridInDom() {
  const host = document.getElementById('vs-num-grid-host');
  if (!host || !lastRenderedData) return;
  host.innerHTML = buildNumbersGridInnerHtml(lastRenderedData, lastSelectedId);
}

export function ensureVisualNumqStyles() {
  bindNumGridDelegation();
  if (typeof document === 'undefined') return;
  if (document.getElementById('visual-studio-numq-styles')) return;

  const style = document.createElement('style');
  style.id = 'visual-studio-numq-styles';
  style.textContent = `
    .vs-num-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(145px, 1fr));
      gap: 8px;
    }
    .vs-num-card {
      padding: 10px 11px;
      border-radius: 12px;
      border: 1px solid var(--border, rgba(0, 0, 0, 0.12));
      border-left-width: 4px;
      background: var(--bg-app, #f7f5f0);
      color: var(--text-main, #1f242b);
      display: flex;
      flex-direction: column;
      gap: 6px;
      text-align: left;
      cursor: pointer;
      transition: transform 0.12s ease, box-shadow 0.12s ease;
    }
    .vs-num-card:active { transform: scale(0.97); }
    .vs-num-card.is-selected {
      background: var(--bg-surface, #ffffff);
      border-color: var(--accent, #2561a0);
      box-shadow: 0 0 0 2px rgba(37, 97, 160, 0.24);
    }
    .vs-num-card-head {
      display: flex;
      align-items: baseline;
      justify-content: space-between;
      gap: 6px;
    }
    .vs-num-val { font-size: 14.5px; font-weight: 900; line-height: 1.15; }
    .vs-num-cnt { font-size: 12px; font-weight: 800; color: var(--accent, #2561a0); white-space: nowrap; }
    .vs-num-track {
      display: block;
      width: 100%;
      height: 8px;
      border-radius: 999px;
      background: rgba(128, 128, 128, 0.16);
      overflow: hidden;
    }
    .vs-num-fill { display: block; height: 100%; border-radius: 999px; min-width: 4px; }
    [data-theme="dark"] .vs-num-track { background: rgba(255, 255, 255, 0.12); }
    .vs-num-sub { font-size: 12px; color: var(--text-muted, #626d7a); display: flex; align-items: center; justify-content: space-between; gap: 4px; }
    .vs-num-detail {
      border-radius: 14px;
      border: 1.5px solid var(--accent, #2561a0);
      background: var(--bg-surface, #ffffff);
      padding: 12px;
      display: flex;
      flex-direction: column;
      gap: 10px;
    }
    .vs-num-meaning {
      padding: 2px 10px 2px 12px;
      border-left: 3px solid var(--accent, #2561a0);
      font-size: 12.5px;
      line-height: 1.42;
      color: var(--text-main, #1f242b);
    }
    .vs-q-cat-list { display: flex; flex-direction: column; gap: 7px; }
    .vs-q-cat-row {
      min-height: 44px;
      display: grid;
      grid-template-columns: minmax(110px, 160px) minmax(70px, 1fr) auto;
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
    .vs-q-cat-row.is-selected {
      border-color: var(--accent, #2561a0);
      background: rgba(37, 97, 160, 0.11);
    }
    .vs-q-cat-label {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      font-size: 12.5px;
      font-weight: 700;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .vs-q-dot { display: inline-block; width: 9px; height: 9px; border-radius: 999px; flex-shrink: 0; }
    .vs-q-list { display: flex; flex-direction: column; gap: 7px; }
    .vs-q-item {
      display: flex;
      flex-direction: column;
      gap: 4px;
      padding: 9px 10px;
      border-radius: 10px;
      border: 1px solid var(--border, rgba(0, 0, 0, 0.1));
      border-left-width: 4px;
      background: var(--bg-app, #f7f5f0);
      color: var(--text-main, #1f242b);
      text-align: left;
      cursor: pointer;
    }
    .vs-q-item-head { display: flex; align-items: center; justify-content: space-between; gap: 6px; flex-wrap: wrap; }
    .vs-q-ref { font-size: 12px; font-weight: 800; color: var(--accent, #2561a0); }
    .vs-q-badge {
      padding: 3px 9px;
      border-radius: 999px;
      font-size: 12px;
      font-weight: 700;
      border: 1px solid var(--border, rgba(0, 0, 0, 0.12));
      background: var(--bg-surface, #ffffff);
      color: var(--text-muted, #626d7a);
    }
    .vs-q-text { font-size: 13px; line-height: 1.42; }
  `;
  document.head.appendChild(style);
}

function buildDistributionMiniChartHtml(distribution = [], { color = '#2561a0', title = '' } = {}) {
  const list = Array.isArray(distribution) ? distribution : [];
  const maxVal = list.reduce((m, d) => Math.max(m, d.count || 0), 0);
  if (list.length <= 1 || maxVal <= 0) return '';

  return `
    <div>
      ${title ? `<div style="font-size:12.5px;font-weight:700;color:var(--text-muted);margin-bottom:5px;">${escapeHtml(title)} (pico: ${formatIntBr(maxVal)}×)</div>` : ''}
      <div class="vs-dist-chart">
        ${list.map((d) => {
          const hPct = Math.round((d.count / maxVal) * 100);
          const isPeak = d.count === maxVal && maxVal > 0;
          return `
            <div class="vs-dist-col" title="${escapeHtml(d.label)}: ${formatIntBr(d.count)} ${d.count === 1 ? 'ocorrência' : 'ocorrências'}">
              <span class="vs-dist-val">${d.count > 0 ? d.count : ''}</span>
              <span class="vs-dist-bar${d.count === 0 ? ' is-zero' : (isPeak ? ' is-peak' : '')}" style="height:${Math.max(4, Math.round(hPct * 0.62))}px;${d.count > 0 && !isPeak ? `background:${escapeHtml(color)};` : ''}"></span>
              <span class="vs-dist-lbl">${escapeHtml(d.label)}</span>
            </div>
          `;
        }).join('')}
      </div>
    </div>
  `;
}

// ==================== DASHBOARD DINÂMICO DE NÚMEROS BÍBLICOS ====================

export function buildNumbersSummaryCardsHtml(data) {
  if (!data) return '';
  const topObj = (data.numbers || [])[0] || null;
  const uniqueCount = data.uniqueNumbersCount || (data.numbers || []).length;

  return `
    <div class="vs-kpi-grid">
      <div class="vs-kpi-card">
        <span class="vs-kpi-label">Ocorrências Totais</span>
        <span class="vs-kpi-value">${formatIntBr(data.totalNumberHits)}</span>
        <span class="vs-kpi-sub">em ${formatIntBr(data.totalChapters)} ${data.totalChapters === 1 ? 'capítulo' : 'capítulos'}</span>
      </div>
      <div class="vs-kpi-card">
        <span class="vs-kpi-label">Numerais Diferentes</span>
        <span class="vs-kpi-value">${formatIntBr(uniqueCount)}</span>
        <span class="vs-kpi-sub">encontrados no escopo</span>
      </div>
      <div class="vs-kpi-card">
        <span class="vs-kpi-label">Mais Frequente</span>
        <span class="vs-kpi-value" style="font-size:15px;">${topObj ? escapeHtml(topObj.label) : '—'}</span>
        <span class="vs-kpi-sub">${topObj ? `${formatIntBr(topObj.count)}× em ${formatIntBr(topObj.verseCount)} ${topObj.verseCount === 1 ? 'versículo' : 'versículos'}` : 'Sem ocorrências'}</span>
      </div>
      <div class="vs-kpi-card">
        <span class="vs-kpi-label">Escopo</span>
        <span class="vs-kpi-value" style="font-size:15px;">${escapeHtml(data.scopeLabel)}</span>
        <span class="vs-kpi-sub">${escapeHtml(data.bibleLabel)}</span>
      </div>
    </div>
  `;
}

function buildNumbersGridInnerHtml(data, selectedId = '') {
  const allList = Array.isArray(data && data.numbers) ? data.numbers : [];
  if (!allList.length) {
    return '<div style="padding:16px;text-align:center;font-size:12.5px;color:var(--text-muted);">Nenhum numeral encontrado neste escopo.</div>';
  }

  const rawQ = numSearchQuery.trim();
  const cleanNumQ = rawQ.replace(/\./g, '');
  const normQ = normalizeWordKey(rawQ);

  const filtered = rawQ
    ? allList.filter((n) => {
        if (n.id.includes(cleanNumQ) || n.label.toLowerCase().includes(rawQ.toLowerCase())) return true;
        if (normQ && normalizeWordKey(`${n.label} ${n.meaning || ''} ${n.kind || ''}`).includes(normQ)) return true;
        return false;
      })
    : allList;

  const visible = numGridLimit >= 9999 ? filtered : filtered.slice(0, numGridLimit);
  const maxCount = Math.max(1, (allList[0] && allList[0].count) || 1);

  return `
    <div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;justify-content:space-between;margin-bottom:8px;">
      <input type="text" class="vs-select" id="vs-num-search-inp" value="${escapeHtml(numSearchQuery)}" placeholder="Buscar numeral (ex.: 7, 40, 1º, dobro, metade)…" aria-label="Buscar numeral" style="flex:1;min-width:200px;" />
      <div class="vs-seg-row">
        ${[10, 20, 50, 9999].map((lim) => `
          <button type="button" class="vs-chip-btn${numGridLimit === lim ? ' is-active' : ''}" data-num-limit="${lim}">
            ${lim >= 9999 ? `Todos (${filtered.length})` : `Top ${lim}`}
          </button>
        `).join('')}
      </div>
    </div>
    <div class="vs-num-grid">
      ${visible.map((n) => {
        const pct = Math.max(4, Math.min(100, Number(((n.count / maxCount) * 100).toFixed(1))));
        const isSel = selectedId && n.id === selectedId;
        const km = KIND_BADGE[n.kind] || KIND_BADGE.cardinal;
        return `
          <button
            type="button"
            class="vs-num-card${isSel ? ' is-selected' : ''}"
            data-numq-number="${escapeHtml(n.id)}"
            style="border-left-color:${km.color};"
          >
            <div class="vs-num-card-head">
              <span class="vs-num-val">${escapeHtml(n.label)}${n.meaning ? ' ★' : ''}</span>
              <span class="vs-num-cnt">${formatIntBr(n.count)}×</span>
            </div>
            <span class="vs-num-track">
              <span class="vs-num-fill" style="width:${pct}%;background:${km.color};"></span>
            </span>
            <span class="vs-num-sub">
              <span>${formatIntBr(n.verseCount)} ${n.verseCount === 1 ? 'versículo' : 'versículos'}</span>
              ${n.kind && n.kind !== 'cardinal' ? `<span style="font-weight:800;color:${km.color};">${escapeHtml(km.label)}</span>` : ''}
            </span>
          </button>
        `;
      }).join('') || '<div style="padding:14px;text-align:center;font-size:12.5px;color:var(--text-muted);grid-column:1/-1;">Numeral não encontrado neste escopo.</div>'}
    </div>
  `;
}

export function buildNumbersGridHtml(data, { selectedId = '' } = {}) {
  lastRenderedData = data;
  lastSelectedId = selectedId;
  return `<div id="vs-num-grid-host">${buildNumbersGridInnerHtml(data, selectedId)}</div>`;
}

export function buildNumberDetailPanelHtml(numObj, data) {
  if (!numObj || !data) return '';
  const unitTitle = data.unitMode === 'book'
    ? `Distribuição de ${numObj.label} por livro`
    : `Distribuição de ${numObj.label} por capítulo`;
  const samples = Array.isArray(numObj.samples) ? numObj.samples : [];
  const km = KIND_BADGE[numObj.kind] || KIND_BADGE.cardinal;

  return `
    <div class="vs-num-detail" id="vs-num-detail-card">
      <div class="vs-card-head">
        <div>
          <div style="display:flex;align-items:center;gap:7px;flex-wrap:wrap;">
            <span style="font-size:16px;font-weight:900;color:${km.color};">${escapeHtml(numObj.label)}</span>
            <span style="padding:3px 9px;border-radius:999px;font-size:12px;font-weight:800;color:#fff;background:${km.color};">${escapeHtml(km.label)}</span>
          </div>
          <div style="font-size:12px;color:var(--text-muted);margin-top:2px;">
            <strong>${formatIntBr(numObj.count)}</strong> ${numObj.count === 1 ? 'ocorrência' : 'ocorrências'} em <strong>${formatIntBr(numObj.verseCount)}</strong> ${numObj.verseCount === 1 ? 'versículo' : 'versículos'}
            ${numObj.otCount > 0 || numObj.ntCount > 0 ? ` • AT: ${formatIntBr(numObj.otCount)} | NT: ${formatIntBr(numObj.ntCount)}` : ''}
          </div>
        </div>
        <button type="button" class="vs-chip-btn" id="vs-num-close-detail" aria-label="Fechar detalhe do numeral">&times;</button>
      </div>

      ${numObj.meaning ? `
        <div class="vs-num-meaning">
          <strong>Significado / Uso bíblico recorrente:</strong> ${escapeHtml(numObj.meaning)}
        </div>
      ` : ''}

      ${buildDistributionMiniChartHtml(numObj.distribution, { color: km.color, title: unitTitle })}

      <div>
        <div style="font-size:12.5px;font-weight:700;color:var(--text-muted);margin-bottom:6px;">
          Passagens encontradas (${samples.length}${numObj.verseCount > samples.length ? ` exibidas de ${formatIntBr(numObj.verseCount)}` : ''}) — toque para abrir no leitor:
        </div>
        ${samples.length
          ? `
            <div class="vs-occ-list">
              ${samples.map((s) => `
                <button type="button" class="vs-occ-item" data-numq-jump="${s.book}:${s.chapter}:${s.verse}">
                  <span class="vs-occ-ref">${escapeHtml(s.ref)}${s.matchedTerm ? ` <span style="font-weight:600;color:var(--text-muted);">(${escapeHtml(s.matchedTerm)})</span>` : ''}</span>
                  <span class="vs-occ-snippet">${escapeHtml(s.snippet)}</span>
                </button>
              `).join('')}
            </div>
          `
          : '<div style="padding:12px;text-align:center;font-size:12.5px;color:var(--text-muted);">Nenhuma ocorrência deste numeral no escopo selecionado.</div>'}
      </div>
    </div>
  `;
}

// ==================== RADAR DE PERGUNTAS RETÓRICAS ====================

export function buildQuestionsSummaryCardsHtml(data) {
  if (!data) return '';
  const topCat = data.categories && data.categories[0] ? data.categories[0] : null;
  return `
    <div class="vs-kpi-grid">
      <div class="vs-kpi-card">
        <span class="vs-kpi-label">Perguntas Encontradas</span>
        <span class="vs-kpi-value">${formatIntBr(data.totalQuestions)}</span>
        <span class="vs-kpi-sub">em ${formatIntBr(data.versesWithQuestions)} ${data.versesWithQuestions === 1 ? 'versículo' : 'versículos'}</span>
      </div>
      <div class="vs-kpi-card">
        <span class="vs-kpi-label">Média / Capítulo</span>
        <span class="vs-kpi-value">${String(data.questionsPerChapter).replace('.', ',')}</span>
        <span class="vs-kpi-sub">${formatIntBr(data.totalChapters)} ${data.totalChapters === 1 ? 'capítulo analisado' : 'capítulos analisados'}</span>
      </div>
      <div class="vs-kpi-card">
        <span class="vs-kpi-label">Tipo Dominante</span>
        <span class="vs-kpi-value" style="font-size:16px;">${topCat ? escapeHtml(topCat.label) : '—'}</span>
        <span class="vs-kpi-sub">${topCat ? `${formatIntBr(topCat.count)}× (${String(topCat.sharePct).replace('.', ',')}%)` : 'Sem perguntas'}</span>
      </div>
      <div class="vs-kpi-card">
        <span class="vs-kpi-label">Pico de Concentração</span>
        <span class="vs-kpi-value" style="font-size:16px;">${data.peakUnit && data.peakUnit.count > 0 ? escapeHtml(data.peakUnit.label) : '—'}</span>
        <span class="vs-kpi-sub">${data.peakUnit && data.peakUnit.count > 0 ? `${formatIntBr(data.peakUnit.count)} perguntas` : escapeHtml(data.scopeLabel)}</span>
      </div>
    </div>
  `;
}

export function buildQuestionsCategoriesHtml(data, { activeCategory = 'all' } = {}) {
  const cats = Array.isArray(data && data.categories) ? data.categories : [];
  if (!cats.length) {
    return '<div style="padding:16px;text-align:center;font-size:13px;color:var(--text-muted);">Nenhuma pergunta encontrada neste escopo.</div>';
  }
  const maxCnt = Math.max(1, cats[0].count || 1);

  return `
    <div class="vs-seg-row" style="margin-bottom:6px;">
      <button type="button" class="vs-chip-btn${activeCategory === 'all' ? ' is-active' : ''}" data-q-cat="all">
        Todas (${formatIntBr(data.totalQuestions)})
      </button>
    </div>
    <div class="vs-q-cat-list">
      ${cats.map((c) => {
        const pct = Math.max(4, Math.min(100, Number(((c.count / maxCnt) * 100).toFixed(1))));
        const isSel = activeCategory === c.id;
        return `
          <button type="button" class="vs-q-cat-row${isSel ? ' is-selected' : ''}" data-q-cat="${escapeHtml(c.id)}">
            <span class="vs-q-cat-label">
              <span class="vs-q-dot" style="background:${escapeHtml(c.color)};"></span>
              <span>${escapeHtml(c.label)}</span>
            </span>
            <span class="vs-num-track">
              <span class="vs-num-fill" style="width:${pct}%;background:${escapeHtml(c.color)};"></span>
            </span>
            <span class="vs-bar-val">${formatIntBr(c.count)}× <span style="font-weight:500;color:var(--text-muted);font-size:12px;">(${String(c.sharePct).replace('.', ',')}%)</span></span>
          </button>
        `;
      }).join('')}
    </div>
  `;
}

export function buildQuestionsDistributionHtml(data) {
  if (!data) return '';
  const unitTitle = data.unitMode === 'book'
    ? 'Concentração de perguntas por livro'
    : 'Concentração de perguntas por capítulo';
  return buildDistributionMiniChartHtml(data.distribution, { color: '#7c3aed', title: unitTitle });
}

export function buildQuestionsListHtml(data, { activeCategory = 'all' } = {}) {
  const allQ = Array.isArray(data && data.questions) ? data.questions : [];
  const filtered = activeCategory && activeCategory !== 'all'
    ? allQ.filter((q) => q.categoryId === activeCategory)
    : allQ;

  if (!filtered.length) {
    return '<div style="padding:16px;text-align:center;font-size:12.5px;color:var(--text-muted);">Nenhuma pergunta nesta categoria.</div>';
  }

  const catTotal = activeCategory && activeCategory !== 'all'
    ? ((data.categories || []).find((c) => c.id === activeCategory)?.count || filtered.length)
    : (Number(data.totalQuestions) || filtered.length);
  return `
    <p style="margin:0 0 8px;font-size:12.5px;color:var(--text-muted);">${catTotal > filtered.length
      ? `Mostrando ${filtered.length} de ${formatIntBr(catTotal)} perguntas (as primeiras do recorte); escolha um livro ou conjunto menor para ver o restante.`
      : `${filtered.length} ${filtered.length === 1 ? 'pergunta' : 'perguntas'} neste recorte.`}</p>
    <div class="vs-q-list">
      ${filtered.map((q) => `
        <button type="button" class="vs-q-item" data-numq-jump="${q.book}:${q.chapter}:${q.verse}" style="border-left-color:${escapeHtml(q.categoryColor)};">
          <div class="vs-q-item-head">
            <span class="vs-q-ref">${escapeHtml(q.ref)}</span>
            <span class="vs-q-badge">${escapeHtml(q.categoryLabel)}</span>
          </div>
          <div class="vs-q-text">${escapeHtml(q.text)}</div>
        </button>
      `).join('')}
    </div>
  `;
}

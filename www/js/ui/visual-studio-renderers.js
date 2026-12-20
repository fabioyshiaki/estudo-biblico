import { normalizeWordKey } from '../formats/analytics-service.js';
import {
  ensureCloudCustomStyles,
  normalizeCloudPalette,
  normalizeCloudScale,
  computeCloudStats,
  computeCloudHeatLevel,
  computeCloudWordFontPx,
  buildCloudHeatLegendHtml
} from './visual-studio-cloud-styles.js';

export function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function formatIntBr(n) {
  const num = Number(n) || 0;
  return num.toLocaleString('pt-BR');
}

export function ensureVisualStudioStyles() {
  if (typeof document === 'undefined') return;
  ensureCloudCustomStyles();
  if (document.getElementById('visual-studio-styles')) return;

  const style = document.createElement('style');
  style.id = 'visual-studio-styles';
  style.textContent = `
    .vs-overlay {
      position: fixed;
      inset: 0;
      z-index: 1450;
      background: var(--bg-app, #f7f5f0);
      color: var(--text-main, #1f242b);
      display: flex;
      flex-direction: column;
      font-family: var(--font-ui, system-ui, -apple-system, sans-serif);
      padding-top: env(safe-area-inset-top, 0px);
      padding-bottom: env(safe-area-inset-bottom, 0px);
    }
    .vs-header {
      flex-shrink: 0;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      padding: 10px 14px;
      border-bottom: 1px solid var(--border, rgba(0, 0, 0, 0.12));
      background: var(--bg-surface, #ffffff);
    }
    .vs-header-left {
      display: flex;
      align-items: center;
      gap: 10px;
      min-width: 0;
    }
    .vs-back-btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 36px;
      height: 36px;
      border-radius: 10px;
      border: 1px solid var(--border, rgba(0, 0, 0, 0.14));
      background: var(--bg-app, #f7f5f0);
      color: var(--text-main, #1f242b);
      font-size: 18px;
      font-weight: 700;
      cursor: pointer;
      flex-shrink: 0;
    }
    .vs-title-wrap {
      min-width: 0;
      display: flex;
      flex-direction: column;
      gap: 2px;
    }
    .vs-title {
      font-size: 16px;
      font-weight: 800;
      line-height: 1.2;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .vs-subtitle {
      font-size: 12px;
      color: var(--text-muted, #626d7a);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .vs-hub-tabs {
      flex-shrink: 0;
      display: flex;
      align-items: center;
      gap: 6px;
      padding: 8px 14px;
      border-bottom: 1px solid var(--border, rgba(0, 0, 0, 0.1));
      background: var(--bg-surface, #ffffff);
      overflow-x: auto;
      scrollbar-width: none;
    }
    .vs-hub-tabs::-webkit-scrollbar {
      display: none;
    }
    .vs-hub-tab {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      flex-shrink: 0;
      padding: 6px 12px;
      border-radius: 999px;
      border: 1px solid var(--border, rgba(0, 0, 0, 0.14));
      background: var(--bg-app, #f7f5f0);
      color: var(--text-main, #1f242b);
      font-size: 12.5px;
      font-weight: 700;
      cursor: pointer;
      white-space: nowrap;
    }
    .vs-hub-tab.is-active {
      border-color: var(--accent, #2561a0);
      background: var(--accent, #2561a0);
      color: #ffffff;
    }
    .vs-hub-tab.is-soon {
      opacity: 0.72;
    }
    .vs-body {
      flex: 1;
      overflow-y: auto;
      -webkit-overflow-scrolling: touch;
      padding: 12px 14px 28px;
      display: flex;
      flex-direction: column;
      gap: 12px;
    }
    /* Rolagem única (lote A24a): quem rola é o #vs-body. As abas de
       plugin nascem com .ev-wrap overflow-y:auto inline, o que criava
       uma segunda rolagem interna e quebrava a memória de rolagem e o
       voltar ao topo do modal. Dentro do Estúdio Visual o .ev-wrap de
       topo não rola; fora dele (Exegese) nada muda. */
    #vs-body > .ev-wrap {
      overflow: visible !important;
      max-height: none !important;
      flex: 0 0 auto;
    }
    .vs-card {
      border-radius: 14px;
      border: 1px solid var(--border, rgba(0, 0, 0, 0.12));
      background: var(--bg-surface, #ffffff);
      padding: 12px;
      display: flex;
      flex-direction: column;
      gap: 10px;
    }
    .vs-card-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      flex-wrap: wrap;
    }
    .vs-card-title {
      font-size: 13.5px;
      font-weight: 800;
      letter-spacing: 0.01em;
    }
    .vs-seg-row {
      display: flex;
      align-items: center;
      gap: 6px;
      flex-wrap: wrap;
    }
    .vs-chip-btn {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      padding: 6px 11px;
      border-radius: 999px;
      border: 1px solid var(--border, rgba(0, 0, 0, 0.15));
      background: var(--bg-app, #f7f5f0);
      color: var(--text-main, #1f242b);
      font-size: 12.2px;
      font-weight: 600;
      cursor: pointer;
      white-space: nowrap;
    }
    .vs-chip-btn.is-active {
      border-color: var(--accent, #2561a0);
      background: var(--accent, #2561a0);
      color: #ffffff;
    }
    .vs-chip-btn:disabled {
      opacity: 0.5;
      cursor: default;
    }
    .vs-controls-grid {
      display: flex;
      align-items: center;
      gap: 8px;
      flex-wrap: wrap;
    }
    .vs-select {
      flex: 1;
      min-width: 170px;
      padding: 8px 10px;
      border-radius: 10px;
      border: 1px solid var(--border, rgba(0, 0, 0, 0.18));
      background: var(--bg-app, #f7f5f0);
      color: var(--text-main, #1f242b);
      font-size: 13px;
      font-weight: 600;
    }
    .vs-select--compact {
      flex: 0 1 auto;
      min-width: 110px;
      padding: 6px 8px;
      font-size: 12.2px;
    }
    .vs-toggle-label {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 5px 10px;
      border-radius: 9px;
      border: 1px solid var(--border, rgba(0, 0, 0, 0.12));
      background: var(--bg-app, #f7f5f0);
      font-size: 12px;
      font-weight: 600;
      cursor: pointer;
      user-select: none;
    }
    .vs-custom-books-box {
      display: flex;
      flex-direction: column;
      gap: 8px;
      padding: 10px;
      border-radius: 10px;
      border: 1px solid var(--border, rgba(0, 0, 0, 0.12));
      background: var(--bg-app, #f7f5f0);
      max-height: 250px;
      overflow-y: auto;
    }
    .vs-custom-group-title {
      font-size: var(--fs-1, 12px);
      font-weight: 800;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      color: var(--text-muted, #626d7a);
      margin-top: 2px;
    }
    .vs-book-pills-grid {
      display: flex;
      flex-wrap: wrap;
      gap: 5px;
    }
    .vs-book-pill {
      padding: 4px 8px;
      border-radius: 8px;
      border: 1px solid var(--border, rgba(0, 0, 0, 0.15));
      background: var(--bg-surface, #ffffff);
      color: var(--text-main, #1f242b);
      font-size: var(--fs-1, 12px);
      font-weight: 600;
      cursor: pointer;
    }
    .vs-book-pill.is-picked {
      border-color: var(--accent, #2561a0);
      background: var(--accent, #2561a0);
      color: var(--accent-text, #ffffff);
    }
    .vs-kpi-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(140px, 1fr));
      gap: 8px;
    }
    .vs-kpi-grid--3x2 {
      grid-template-columns: repeat(3, minmax(0, 1fr));
    }
    @media (max-width: 520px) {
      .vs-kpi-grid--3x2 {
        grid-template-columns: repeat(2, minmax(0, 1fr));
      }
    }
    .vs-kpi-card {
      padding: 10px 12px;
      border-radius: 12px;
      border: 1px solid var(--border, rgba(0, 0, 0, 0.1));
      background: var(--bg-surface, #ffffff);
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      gap: 3px;
      min-width: 0;
      font-variant-numeric: tabular-nums;
    }
    .vs-kpi-card--clickable {
      cursor: pointer;
      text-align: left;
      transition: border-color 0.15s ease, background 0.15s ease;
    }
    .vs-kpi-card--clickable:hover {
      border-color: var(--accent, #2561a0);
    }
    .vs-kpi-card--clickable.is-active {
      border-color: var(--accent, #2561a0);
      background: var(--accent-soft, rgba(37, 97, 160, 0.08));
      box-shadow: inset 3px 0 0 var(--accent, #2561a0);
    }
    .vs-kpi-label {
      font-size: var(--fs-1, 12px);
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.03em;
      color: var(--text-muted, #626d7a);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .vs-kpi-value {
      font-size: 19px;
      font-weight: 800;
      line-height: 1.2;
      color: var(--accent, #2561a0);
      font-variant-numeric: tabular-nums;
      display: -webkit-box;
      -webkit-line-clamp: 2;
      -webkit-box-orient: vertical;
      overflow: hidden;
    }
    .vs-kpi-sub {
      font-size: var(--fs-1, 12px);
      color: var(--text-muted, #626d7a);
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .vs-progress-box {
      padding: 18px 14px;
      border-radius: 12px;
      border: 1px solid var(--border, rgba(0, 0, 0, 0.12));
      background: var(--bg-surface, #ffffff);
      display: flex;
      flex-direction: column;
      gap: 10px;
      align-items: center;
      text-align: center;
    }
    .vs-progress-track {
      width: 100%;
      max-width: 420px;
      height: 8px;
      border-radius: 999px;
      background: rgba(37, 97, 160, 0.14);
      overflow: hidden;
    }
    .vs-progress-fill {
      height: 100%;
      background: var(--accent, #2561a0);
      transition: width 0.15s ease;
    }

    /* Nuvem de Palavras proporcional */
    .vs-cloud-stage {
      min-height: 220px;
      padding: 18px 12px;
      border-radius: 12px;
      border: 1px solid var(--border, rgba(0, 0, 0, 0.08));
      background:
        radial-gradient(circle at 50% 45%, rgba(37, 97, 160, 0.06), transparent 70%),
        var(--bg-app, #f7f5f0);
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: center;
      align-content: center;
      gap: 6px 12px;
      line-height: 1.15;
    }
    .vs-cloud-word {
      display: inline-flex;
      align-items: baseline;
      gap: 3px;
      padding: 3px 8px;
      border-radius: 10px;
      border: 1px solid transparent;
      background: transparent;
      cursor: pointer;
      transition: transform 0.12s ease, background 0.12s ease, border-color 0.12s ease;
      line-height: 1.12;
      max-width: 100%;
    }
    .vs-cloud-word:active {
      transform: scale(0.95);
    }
    .vs-cloud-word.is-selected {
      border-color: var(--accent, #2561a0);
      background: rgba(37, 97, 160, 0.14);
      box-shadow: 0 2px 10px rgba(37, 97, 160, 0.16);
    }
    .vs-cloud-word.tier-5 { color: #164e87; font-weight: 900; }
    .vs-cloud-word.tier-4 { color: #0f766e; font-weight: 800; }
    .vs-cloud-word.tier-3 { color: #7c3aed; font-weight: 700; }
    .vs-cloud-word.tier-2 { color: #b45309; font-weight: 600; }
    .vs-cloud-word.tier-1 { color: var(--text-muted, #5c6672); font-weight: 500; }

    [data-theme="dark"] .vs-cloud-word.tier-5,
    [data-theme="midnight"] .vs-cloud-word.tier-5,
    [data-theme="oled"] .vs-cloud-word.tier-5,
    [data-theme-mode="dark"] .vs-cloud-word.tier-5 { color: #8acbff; }
    [data-theme="dark"] .vs-cloud-word.tier-4,
    [data-theme="midnight"] .vs-cloud-word.tier-4,
    [data-theme="oled"] .vs-cloud-word.tier-4,
    [data-theme-mode="dark"] .vs-cloud-word.tier-4 { color: #4be3c8; }
    [data-theme="dark"] .vs-cloud-word.tier-3,
    [data-theme="midnight"] .vs-cloud-word.tier-3,
    [data-theme="oled"] .vs-cloud-word.tier-3,
    [data-theme-mode="dark"] .vs-cloud-word.tier-3 { color: #c4a8ff; }
    [data-theme="dark"] .vs-cloud-word.tier-2,
    [data-theme="midnight"] .vs-cloud-word.tier-2,
    [data-theme="oled"] .vs-cloud-word.tier-2,
    [data-theme-mode="dark"] .vs-cloud-word.tier-2 { color: #f7b963; }
    [data-theme="dark"] .vs-cloud-word.tier-1,
    [data-theme="midnight"] .vs-cloud-word.tier-1,
    [data-theme="oled"] .vs-cloud-word.tier-1,
    [data-theme-mode="dark"] .vs-cloud-word.tier-1 { color: var(--text-muted); }

    [data-theme="sepia"] .vs-cloud-word.tier-5 { color: #6b3410; }
    [data-theme="sepia"] .vs-cloud-word.tier-4 { color: #145a52; }
    [data-theme="sepia"] .vs-cloud-word.tier-3 { color: #5b3a70; }
    [data-theme="sepia"] .vs-cloud-word.tier-2 { color: #92400e; }

    .vs-cloud-cnt {
      font-size: 12px;
      font-weight: 700;
      opacity: 0.68;
      vertical-align: super;
    }

    /* Gráfico de Barras Horizontais */
    .vs-bars-list {
      display: flex;
      flex-direction: column;
      gap: 7px;
    }
    .vs-bar-row {
      display: grid;
      grid-template-columns: 30px minmax(92px, 150px) minmax(80px, 1fr) auto;
      align-items: center;
      gap: 8px;
      padding: 6px 8px;
      border-radius: 10px;
      border: 1px solid var(--border, rgba(0, 0, 0, 0.08));
      background: var(--bg-app, #f7f5f0);
      color: var(--text-main, #1f242b);
      text-align: left;
      cursor: pointer;
    }
    .vs-bar-row.is-selected {
      border-color: var(--accent, #2561a0);
      background: rgba(37, 97, 160, 0.1);
    }
    .vs-bar-rank {
      font-size: var(--fs-1, 12px);
      font-weight: 700;
      color: var(--text-muted, #626d7a);
      text-align: right;
    }
    .vs-bar-word {
      font-size: 13px;
      font-weight: 700;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .vs-bar-track {
      display: block;
      position: relative;
      width: 100%;
      height: 14px;
      border-radius: 999px;
      background: rgba(128, 128, 128, 0.16);
      overflow: hidden;
    }
    .vs-bar-fill {
      display: block;
      height: 100%;
      border-radius: 999px;
      background: linear-gradient(90deg, var(--accent, #2561a0), #0f766e);
      min-width: 6px;
      transition: width 0.2s ease;
    }
    [data-theme="dark"] .vs-bar-track,
    [data-theme="midnight"] .vs-bar-track,
    [data-theme="oled"] .vs-bar-track,
    [data-theme-mode="dark"] .vs-bar-track {
      background: rgba(255, 255, 255, 0.12);
    }
    [data-theme="dark"] .vs-bar-fill,
    [data-theme="midnight"] .vs-bar-fill,
    [data-theme="oled"] .vs-bar-fill,
    [data-theme-mode="dark"] .vs-bar-fill {
      background: linear-gradient(90deg, #5da9ff, #2dd4bf);
    }
    [data-theme="sepia"] .vs-bar-fill {
      background: linear-gradient(90deg, #8b4513, #1e7a6d);
    }
    .vs-bar-val {
      font-size: 12px;
      font-weight: 800;
      white-space: nowrap;
    }

    /* Tabela Analítica */
    .vs-table-wrap {
      width: 100%;
      overflow-x: auto;
      border-radius: 10px;
      border: 1px solid var(--border, rgba(0, 0, 0, 0.1));
    }
    .vs-table {
      width: 100%;
      border-collapse: collapse;
      font-size: 12.5px;
    }
    .vs-table th {
      text-align: left;
      padding: 8px 10px;
      background: var(--bg-app, #f7f5f0);
      color: var(--text-muted, #626d7a);
      font-size: var(--fs-1, 12px);
      text-transform: uppercase;
      letter-spacing: 0.03em;
      border-bottom: 1px solid var(--border, rgba(0, 0, 0, 0.1));
      white-space: nowrap;
    }
    .vs-table td {
      padding: 11px 10px;
      border-bottom: 1px solid var(--border, rgba(0, 0, 0, 0.07));
    }
    .vs-table tr[data-vs-word] {
      cursor: pointer;
    }
    .vs-table tr[data-vs-word].is-selected {
      background: rgba(37, 97, 160, 0.12);
    }

    /* Painel de Inspeção da Palavra Selecionada */
    .vs-detail-card {
      border-radius: 14px;
      border: 1.5px solid var(--accent, #2561a0);
      background: var(--bg-surface, #ffffff);
      padding: 12px;
      display: flex;
      flex-direction: column;
      gap: 10px;
    }
    .vs-dist-chart {
      display: flex;
      align-items: flex-end;
      gap: 4px;
      height: 106px;
      padding: 8px 8px 4px;
      border-radius: 10px;
      background: var(--bg-app, #f7f5f0);
      border: 1px solid var(--border, rgba(0, 0, 0, 0.08));
      overflow-x: auto;
    }
    .vs-dist-col {
      flex: 1 0 22px;
      max-width: 44px;
      height: 100%;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: flex-end;
      gap: 3px;
    }
    .vs-dist-val {
      font-size: 9.5px;
      font-weight: 700;
      color: var(--text-muted, #626d7a);
      line-height: 1;
    }
    .vs-dist-bar {
      display: block;
      width: 100%;
      max-width: 24px;
      border-radius: 4px 4px 1px 1px;
      background: var(--accent, #2561a0);
      opacity: 0.85;
      min-height: 2px;
    }
    .vs-dist-bar.is-zero {
      background: rgba(128, 128, 128, 0.2);
      min-height: 2px;
    }
    .vs-dist-bar.is-peak {
      background: #0f766e;
      opacity: 1;
    }
    .vs-dist-lbl {
      font-size: 9.5px;
      color: var(--text-muted, #626d7a);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      max-width: 100%;
    }
    .vs-occ-list {
      display: flex;
      flex-direction: column;
      gap: 6px;
      max-height: 290px;
      overflow-y: auto;
    }
    .vs-occ-item {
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
    .vs-occ-ref {
      font-size: 12px;
      font-weight: 800;
      color: var(--accent, #2561a0);
    }
    .vs-occ-snippet {
      font-size: 12.6px;
      line-height: 1.42;
      color: var(--text-main, #1f242b);
    }
    .vs-occ-snippet mark {
      background: rgba(251, 191, 36, 0.38);
      color: inherit;
      padding: 0 3px;
      border-radius: 4px;
      font-weight: 700;
    }
    [data-theme="dark"] .vs-occ-snippet mark {
      background: rgba(251, 191, 36, 0.28);
    }
    .vs-excluded-bar {
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 6px;
      font-size: 12px;
      color: var(--text-muted, #626d7a);
    }
    .vs-excluded-pill {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      padding: 3px 8px;
      border-radius: 999px;
      border: 1px solid rgba(198, 40, 40, 0.3);
      background: rgba(198, 40, 40, 0.08);
      color: var(--text-main, #1f242b);
      font-size: 11.5px;
      font-weight: 600;
      cursor: pointer;
    }
    .vs-roadmap-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
      gap: 10px;
    }
    .vs-roadmap-item {
      padding: 12px;
      border-radius: 12px;
      border: 1px dashed var(--border, rgba(0, 0, 0, 0.18));
      background: var(--bg-app, #f7f5f0);
      display: flex;
      flex-direction: column;
      gap: 5px;
    }
  `;
  document.head.appendChild(style);
}

/**
 * Ordena a lista de palavras para a nuvem:
 * - 'center': maiores no centro, menores irradiando para as bordas (efeito nuvem orgânica)
 * - 'rank': da mais frequente para a menos frequente
 * - 'alpha': ordem alfabética (A-Z)
 */
function arrangeWordsForCloud(words, layoutMode = 'center') {
  const list = Array.isArray(words) ? words.slice() : [];
  if (layoutMode === 'rank') return list;
  if (layoutMode === 'alpha') {
    return list.sort((a, b) => a.label.localeCompare(b.label, 'pt'));
  }

  // Distribuição simétrica a partir do centro (sem sobreposição)
  const arranged = [];
  for (let i = 0; i < list.length; i++) {
    if (i % 2 === 0) arranged.push(list[i]);
    else arranged.unshift(list[i]);
  }
  return arranged;
}

function getTierClass(weight) {
  const w = Number(weight) || 0;
  if (w >= 0.82) return 'tier-5';
  if (w >= 0.58) return 'tier-4';
  if (w >= 0.36) return 'tier-3';
  if (w >= 0.18) return 'tier-2';
  return 'tier-1';
}

function computeCloudFontPx(weight) {
  const w = Math.max(0, Math.min(1, Number(weight) || 0));
  return (13 + w * 31).toFixed(1);
}

function highlightTermInSnippet(snippet, wordObj) {
  const raw = String(snippet || '');
  if (!raw || !wordObj || wordObj.isStrong) {
    return escapeHtml(raw);
  }
  const targetKey = wordObj.key;
  const parts = raw.split(/([\p{L}]+(?:[-'][\p{L}]+)*)/gu);
  return parts.map((part) => {
    if (!part) return '';
    if (normalizeWordKey(part) === targetKey) {
      return `<mark>${escapeHtml(part)}</mark>`;
    }
    return escapeHtml(part);
  }).join('');
}

export function buildKpiSummaryHtml(analysis) {
  if (!analysis) return '';
  const topWord = analysis.words && analysis.words[0] ? analysis.words[0] : null;
  const chapOrBookSub = analysis.totalBooks === 1
    ? `${analysis.totalChapters} ${analysis.totalChapters === 1 ? 'capítulo' : 'capítulos'} • ${formatIntBr(analysis.totalVerses)} ${analysis.totalVerses === 1 ? 'versículo' : 'versículos'}`
    : `${analysis.totalBooks} ${analysis.totalBooks === 1 ? 'livro' : 'livros'} • ${formatIntBr(analysis.totalChapters)} ${analysis.totalChapters === 1 ? 'capítulo' : 'capítulos'}`;

  return `
    <div class="vs-kpi-grid">
      <div class="vs-kpi-card">
        <span class="vs-kpi-label">Total de Palavras</span>
        <span class="vs-kpi-value">${formatIntBr(analysis.totalRawWords)}</span>
        <span class="vs-kpi-sub">${escapeHtml(chapOrBookSub)}</span>
      </div>
      <div class="vs-kpi-card">
        <span class="vs-kpi-label">${analysis.mode === 'strong' ? 'Códigos Únicos' : 'Vocabulário Único'}</span>
        <span class="vs-kpi-value">${formatIntBr(analysis.uniqueCount)}</span>
        <span class="vs-kpi-sub">Densidade lexical: ${String(analysis.vocabDensityPct).replace('.', ',')}%</span>
      </div>
      <div class="vs-kpi-card">
        <span class="vs-kpi-label">Mais Frequente</span>
        <span class="vs-kpi-value" style="font-size:17px;">${topWord ? escapeHtml(topWord.label) : '—'}</span>
        <span class="vs-kpi-sub">${topWord ? `${formatIntBr(topWord.count)}× em ${formatIntBr(topWord.verseCount)} ${topWord.verseCount === 1 ? 'versículo' : 'versículos'}` : 'Sem resultados'}</span>
      </div>
      <div class="vs-kpi-card">
        <span class="vs-kpi-label">Bíblia Analisada</span>
        <span class="vs-kpi-value" style="font-size:14px;" title="${escapeHtml(analysis.bibleLabel)}">${escapeHtml(analysis.bibleLabel)}</span>
        <span class="vs-kpi-sub">${escapeHtml(analysis.scopeLabel)}</span>
      </div>
    </div>
  `;
}

export function buildWordCloudHtml(analysis, {
  selectedKey = '',
  layoutMode = 'center',
  showCounts = true,
  visibleLimit = 75,
  colorPalette = 'editorial',
  sizeScale = 'balanced'
} = {}) {
  if (!analysis || !Array.isArray(analysis.words) || !analysis.words.length) {
    return '<div style="padding:24px;text-align:center;color:var(--text-muted);font-size:13px;">Nenhuma palavra encontrada para os filtros selecionados.</div>';
  }

  ensureCloudCustomStyles();
  const safePalette = normalizeCloudPalette(colorPalette);
  const safeScale = normalizeCloudScale(sizeScale);

  const sliced = analysis.words.slice(0, Math.max(15, Number(visibleLimit) || 75));
  const stats = computeCloudStats(sliced);
  const arranged = arrangeWordsForCloud(sliced, layoutMode);

  const itemsHtml = arranged.map((w) => {
    const fontPx = computeCloudWordFontPx(w, safeScale, stats);
    const tierCls = getTierClass(w.weight);
    const heatLvl = computeCloudHeatLevel(w, stats);
    const isSel = selectedKey && w.key === selectedKey;
    const tip = `#${w.rank} ${w.label}: ${formatIntBr(w.count)} ${w.count === 1 ? 'ocorrência' : 'ocorrências'} em ${formatIntBr(w.verseCount)} ${w.verseCount === 1 ? 'versículo' : 'versículos'}`;

    return (
      `<button type="button" class="vs-cloud-word ${tierCls} lvl-${heatLvl}${isSel ? ' is-selected' : ''}" ` +
        `data-vs-word="${escapeHtml(w.key)}" ` +
        `style="font-size:${fontPx}px;" ` +
        `title="${escapeHtml(tip)}">` +
        `<span>${escapeHtml(w.label)}</span>` +
        (showCounts ? `<span class="vs-cloud-cnt">${formatIntBr(w.count)}</span>` : '') +
      '</button>'
    );
  }).join('');

  return (
    `<div class="vs-cloud-stage" id="vs-cloud-stage" data-cloud-palette="${escapeHtml(safePalette)}" data-cloud-scale="${escapeHtml(safeScale)}">${itemsHtml}</div>` +
    buildCloudHeatLegendHtml(safePalette, stats)
  );
}

export function buildBarChartHtml(analysis, { selectedKey = '', visibleLimit = 40 } = {}) {
  if (!analysis || !Array.isArray(analysis.words) || !analysis.words.length) {
    return '<div style="padding:20px;text-align:center;color:var(--text-muted);font-size:13px;">Sem dados para o gráfico de barras.</div>';
  }

  const rows = analysis.words.slice(0, Math.max(10, Number(visibleLimit) || 40));
  const maxFreq = Math.max(1, Number(analysis.maxFreq) || (rows[0] ? Number(rows[0].count) : 1) || 1);

  return `
    <div class="vs-bars-list">
      ${rows.map((w) => {
        const pct = Math.max(2, Math.min(100, Number(((w.count / maxFreq) * 100).toFixed(1))));
        const isSel = selectedKey && w.key === selectedKey;
        const tip = `#${w.rank} ${w.label}: ${formatIntBr(w.count)} ${w.count === 1 ? 'ocorrência' : 'ocorrências'} (${Math.round(pct)}% do termo mais frequente)`;
        return `
          <button type="button" class="vs-bar-row${isSel ? ' is-selected' : ''}" data-vs-word="${escapeHtml(w.key)}" title="${escapeHtml(tip)}">
            <span class="vs-bar-rank">#${w.rank}</span>
            <span class="vs-bar-word">${escapeHtml(w.label)}</span>
            <span class="vs-bar-track"><span class="vs-bar-fill" style="width:${pct}%;"></span></span>
            <span class="vs-bar-val">${formatIntBr(w.count)}× <span style="font-weight:500;color:var(--text-muted);font-size:12px;">(em ${formatIntBr(w.verseCount)} ${w.verseCount === 1 ? 'versículo' : 'versículos'})</span></span>
          </button>
        `;
      }).join('')}
    </div>
  `;
}

export function buildWordsTableHtml(analysis, { selectedKey = '', visibleLimit = 100 } = {}) {
  if (!analysis || !Array.isArray(analysis.words) || !analysis.words.length) {
    return '<div style="padding:20px;text-align:center;color:var(--text-muted);font-size:13px;">Sem dados para a tabela.</div>';
  }

  const rows = analysis.words.slice(0, Math.max(20, Number(visibleLimit) || 100));
  return `
    <div class="vs-table-wrap">
      <table class="vs-table">
        <thead>
          <tr>
            <th>#</th>
            <th>${analysis.mode === 'strong' ? 'Código Strong' : 'Palavra'}</th>
            <th>Vezes</th>
            <th>Versículos</th>
            <th>Por 1.000</th>
            <th>%</th>
          </tr>
        </thead>
        <tbody>
          ${rows.map((w) => {
            const isSel = selectedKey && w.key === selectedKey;
            return `
              <tr data-vs-word="${escapeHtml(w.key)}" class="${isSel ? 'is-selected' : ''}">
                <td style="color:var(--text-muted);font-weight:700;">${w.rank}</td>
                <td style="font-weight:700;">${escapeHtml(w.label)}</td>
                <td style="font-weight:800;color:var(--accent);">${formatIntBr(w.count)}</td>
                <td>${formatIntBr(w.verseCount)}</td>
                <td>${String(w.perThousand).replace('.', ',')}</td>
                <td>${String(w.sharePct).replace('.', ',')}%</td>
              </tr>
            `;
          }).join('')}
        </tbody>
      </table>
    </div>
  `;
}

export function buildWordDetailPanelHtml(wordObj, analysis) {
  if (!wordObj || !analysis) return '';

  const dist = Array.isArray(wordObj.distribution) ? wordObj.distribution : [];
  const maxUnitCount = dist.reduce((m, d) => Math.max(m, d.count || 0), 0);
  const unitTitle = analysis.unitMode === 'book'
    ? 'Distribuição por livro no conjunto'
    : (analysis.unitMode === 'chapter' ? 'Distribuição por capítulo no livro' : 'Distribuição por versículo no capítulo');

  const distChartHtml = dist.length > 1 && maxUnitCount > 0
    ? `
      <div>
        <div style="font-size:12.5px;font-weight:700;color:var(--text-muted);margin-bottom:5px;">
          ${escapeHtml(unitTitle)} (pico: ${formatIntBr(maxUnitCount)}×)
        </div>
        <div class="vs-dist-chart">
          ${dist.map((d) => {
            const hPct = maxUnitCount > 0 ? Math.round((d.count / maxUnitCount) * 100) : 0;
            const isPeak = d.count === maxUnitCount && maxUnitCount > 0;
            return `
              <div class="vs-dist-col" title="${escapeHtml(d.label)}: ${formatIntBr(d.count)} ${d.count === 1 ? 'ocorrência' : 'ocorrências'}">
                <span class="vs-dist-val">${d.count > 0 ? d.count : ''}</span>
                <span class="vs-dist-bar${d.count === 0 ? ' is-zero' : (isPeak ? ' is-peak' : '')}" style="height:${Math.max(4, Math.round(hPct * 0.62))}px;"></span>
                <span class="vs-dist-lbl">${escapeHtml(d.label)}</span>
              </div>
            `;
          }).join('')}
        </div>
      </div>
    `
    : '';

  const occs = Array.isArray(wordObj.occurrences) ? wordObj.occurrences : [];
  const extraVerses = Math.max(0, (wordObj.verseCount || 0) - occs.length);

  return `
    <div class="vs-detail-card" id="vs-word-detail-card">
      <div class="vs-card-head">
        <div>
          <div style="font-size:16px;font-weight:900;color:var(--accent);">
            #${wordObj.rank} · ${escapeHtml(wordObj.label)}
          </div>
          <div style="font-size:12px;color:var(--text-muted);margin-top:2px;">
            <strong>${formatIntBr(wordObj.count)}</strong> ${wordObj.count === 1 ? 'ocorrência' : 'ocorrências'} em <strong>${formatIntBr(wordObj.verseCount)}</strong> ${wordObj.verseCount === 1 ? 'versículo' : 'versículos'} • ${String(wordObj.perThousand).replace('.', ',')} a cada 1.000 palavras (${String(wordObj.sharePct).replace('.', ',')}%)
          </div>
        </div>
        <div class="vs-seg-row">
          <button type="button" class="vs-chip-btn" id="vs-btn-lookup-dict" data-lookup-term="${escapeHtml(wordObj.isStrong ? wordObj.key : wordObj.label)}">
            Dicionário
          </button>
          <button type="button" class="vs-chip-btn" id="vs-btn-hide-word" data-hide-word="${escapeHtml(wordObj.key)}">
            Ocultar da nuvem
          </button>
          <button type="button" class="vs-chip-btn" id="vs-btn-close-detail" aria-label="Fechar detalhe da palavra">&times;</button>
        </div>
      </div>

      ${distChartHtml}

      <div>
        <div style="font-size:12.5px;font-weight:700;color:var(--text-muted);margin-bottom:6px;">
          Versículos encontrados (${occs.length}${extraVerses > 0 ? ` exibidos de ${formatIntBr(wordObj.verseCount)}` : ''}) — toque para abrir no leitor:
        </div>
        <div class="vs-occ-list">
          ${occs.map((occ) => `
            <button type="button" class="vs-occ-item" data-vs-jump="${occ.book}:${occ.chapter}:${occ.verse}">
              <span class="vs-occ-ref">${escapeHtml(occ.ref)}</span>
              <span class="vs-occ-snippet">${highlightTermInSnippet(occ.snippet, wordObj)}</span>
            </button>
          `).join('')}
        </div>
      </div>
    </div>
  `;
}

export function buildRoadmapTabHtml() {
  const modules = [
    {
      icon: '',
      title: 'Referências Cruzadas',
      desc: 'Mapa visual em arco conectando capítulos interligados usando as 336 mil referências cruzadas já presentes no app.'
    },
    {
      icon: '',
      title: 'Comparador de Dois Livros ou Conjuntos',
      desc: 'Compare lado a lado o vocabulário distintivo (ex.: Evangelho de João vs. Sinóticos, ou Romanos vs. Tiago).'
    },
    {
      icon: '',
      title: 'Raio-X Canônico (Tamanho e Densidade)',
      desc: 'Blocos proporcionais ao tamanho dos 66 livros cruzados com contagem de pessoas, locais geográficos e eventos históricos.'
    },
    {
      icon: '',
      title: 'Números e Símbolos na Bíblia',
      desc: 'Infográfico interativo da frequência de números recorrentes (3, 7, 12, 40, 70) por livro e por época.'
    }
  ];

  return `
    <div class="vs-card">
      <div class="vs-card-title">Expansão Modular do Estúdio Visual</div>
      <p style="margin:0;font-size:12.8px;line-height:1.45;color:var(--text-muted);">
        Esta área foi estruturada em abas independentes para receber novos dashboards e infográficos sem alterar o núcleo do leitor. Abaixo estão os próximos módulos prontos para serem acrescentados usando as bases offline já integradas ao aplicativo:
      </p>
      <div class="vs-roadmap-grid">
        ${modules.map((m) => `
          <div class="vs-roadmap-item">
            <div style="font-size:14px;font-weight:800;">${m.icon} ${escapeHtml(m.title)}</div>
            <div style="font-size:12.2px;line-height:1.42;color:var(--text-muted);">${escapeHtml(m.desc)}</div>
          </div>
        `).join('')}
      </div>
    </div>
  `;
}

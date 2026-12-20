/**
 * Estilos do painel do Texto Original (lote A25a), extraídos de
 * macula-verse-panel.js com corpo idêntico. Nenhuma regra visual muda:
 * é a mesma folha injetada uma única vez.
 */

import { ensureExternalDbsPanelStyles } from './external-dbs-panel-view.js';

export function ensureMaculaPanelStyles() {
  if (typeof document === 'undefined') return;
  ensureExternalDbsPanelStyles();
  if (document.getElementById('macula-verse-panel-styles')) return;

  const st = document.createElement('style');
  st.id = 'macula-verse-panel-styles';
  st.textContent = `
    /* Etiquetas legadas mantidas por compatibilidade de estilos */
    .v-macula-bar {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      flex-wrap: wrap;
      margin-left: 5px;
      vertical-align: middle;
    }
    .v-macula-pill {
      display: inline-flex;
      align-items: center;
      gap: 3px;
      padding: 2px 8px;
      border-radius: 999px;
      border: none;
      background: var(--pill-bg, var(--accent, #274c77));
      color: #ffffff;
      font-family: var(--font-ui, system-ui, sans-serif);
      font-size: 10.6px;
      font-weight: 700;
      line-height: 1.35;
      cursor: pointer;
      white-space: nowrap;
      text-decoration: none;
    }
    .v-macula-pill--spk { background: var(--spk-col, #2563eb); }
    .v-macula-pill--cond { background: var(--cond-col, #059669); }
    .v-macula-pill--diff { background: #c2410c; }
    .v-macula-pill--open { background: var(--accent, #274c77); }
    .v-macula-pill--syntax { background: var(--syn-col, #7c3aed); }
    .v-macula-pill--grammar { background: var(--gram-col, #0d9488); }
    .v-macula-pill--discourse { background: var(--disc-col, #0284c7); }
    .v-macula-pill--semantic { background: var(--sem-col, #db2777); }

    /* Modal do Painel Linguístico do Texto Original */
    .mac-backdrop {
      position: fixed;
      inset: 0;
      z-index: 1620;
      background: rgba(12, 16, 22, 0.56);
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 10px;
      font-family: var(--font-ui, system-ui, -apple-system, sans-serif);
    }
    .mac-sheet {
      width: min(760px, 100%);
      max-height: min(90dvh, 840px);
      display: flex;
      flex-direction: column;
      overflow: hidden;
      border-radius: var(--v3-radius-card, 12px);
      border: 1px solid var(--border, rgba(31, 35, 40, 0.18));
      background: var(--bg-elevated, var(--bg-surface, #fbf9f4));
      color: var(--text-main, #1f2328);
      box-shadow: 0 20px 54px rgba(0, 0, 0, 0.42);
    }
    .mac-embedded-host {
      width: 100%;
      height: 100%;
      display: flex;
      flex-direction: column;
      min-height: 0;
      min-width: 0;
      font-family: var(--font-ui, system-ui, -apple-system, sans-serif);
    }
    .mac-embedded-host .mac-sheet {
      width: 100%;
      height: 100%;
      max-width: none;
      max-height: none;
      border-radius: 0;
      border: 0;
      box-shadow: none;
      background: var(--bg-surface, #fbf9f4);
    }
    .mac-head {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: 10px;
      padding: 12px 15px 10px;
      border-bottom: 1px solid var(--border, rgba(31, 35, 40, 0.12));
      background: var(--bg-surface, #fbf9f4);
      flex-shrink: 0;
    }
    .mac-title {
      margin: 0;
      font-size: 16.5px;
      font-weight: 800;
      line-height: 1.2;
      color: var(--text-main, #1f2328);
    }
    .mac-sub {
      margin-top: 3px;
      font-size: 12.2px;
      color: var(--text-muted, #5a616a);
    }
    .mac-tabs {
      display: flex;
      gap: 5px;
      padding: 8px 14px;
      overflow-x: auto;
      border-bottom: 1px solid var(--border, rgba(31, 35, 40, 0.12));
      background: var(--bg-surface, #fbf9f4);
      flex-shrink: 0;
    }
    .mac-tab {
      min-height: 33px;
      padding: 4px 11px;
      border-radius: 8px;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.16));
      background: var(--bg-app, #f5f1e8);
      color: var(--text-main, #1f2328);
      font-family: inherit;
      font-size: 12.6px;
      font-weight: 700;
      cursor: pointer;
      white-space: nowrap;
      flex-shrink: 0;
    }
    .mac-tab.is-active {
      background: var(--accent, #274c77);
      border-color: var(--accent, #274c77);
      color: var(--accent-text, #ffffff);
    }
    /* Hierarquia função → subfunção → fonte: as sub-abas próprias
       de cada fonte não aparecem mais dentro do painel (cada uma
       vive na sua função/subfunção); a navegação é pelos três
       níveis do topo. */
    .mac-step-subtabs, .mac-bhsa-subtabs, .mac-ot-subtabs,
    .mac-n1904-subtabs, .mac-bdb-subtabs, .mac-chj-subtabs,
    [data-bdb-subtab] {
      display: none !important;
    }
    .mac-subfn-bar {
      border-bottom: 0;
      padding-bottom: 2px;
    }
    /* Design 1: seções recolhíveis em linhas + atalhos no rodapé */
    .mac-section-list {
      display: flex;
      flex-direction: column;
      border-top: 1px solid var(--border, rgba(31, 35, 40, 0.14));
    }
    .mac-section-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      width: 100%;
      min-height: 44px;
      padding: 9px 4px;
      border: 0;
      border-bottom: 1px solid var(--border, rgba(31, 35, 40, 0.10));
      background: transparent;
      color: var(--text-main, #1f2328);
      font-family: inherit;
      font-size: 14px;
      font-weight: 600;
      text-align: left;
      cursor: pointer;
    }
    .mac-section-row.is-open {
      color: var(--accent, #274c77);
      font-weight: 800;
    }
    .mac-section-list--open {
      border-top: 0;
    }
    .mac-section-list--open .mac-section-row.is-open .mac-section-chevron {
      color: var(--accent, #274c77);
    }
    .mac-section-chevron {
      color: var(--text-muted, #5a616a);
      font-size: 16px;
      flex-shrink: 0;
    }

    /* Mesa de trabalho do Texto Original — Palavra (exemplo 4 v2):
       índice lateral fixo com estado + conteúdo ao lado. Em painel
       estreito (tela dividida) o índice vira faixa horizontal. */
    .mac-body { container-type: inline-size; }
    /* Exemplo 2 do Interlinear: faixa do versículo fixa no topo
       ao rolar, sem perder a palavra selecionada de vista. */
    .mac-verse-sticky {
      position: sticky;
      top: -13px;
      z-index: 6;
      margin-top: -13px;
      padding-top: 13px;
      padding-bottom: 10px;
      background: var(--bg-surface, #fbf9f4);
    }
    .mac-rail-layout {
      display: grid;
      grid-template-columns: 292px minmax(0, 1fr);
      gap: 14px;
      align-items: start;
    }
    /* Coluna esquerda: índice lateral + ficha da palavra,
       grudada abaixo da faixa fixa do versículo. */
    .mac-rail-side {
      position: sticky;
      top: calc(var(--mac-verse-h, 110px) + 12px);
      display: flex;
      flex-direction: column;
      gap: 12px;
      min-width: 0;
      max-height: calc(100dvh - var(--mac-verse-h, 110px) - 210px);
      overflow-y: auto;
      -webkit-overflow-scrolling: touch;
    }
    .mac-rail-side .mac-kv-grid {
      grid-template-columns: repeat(auto-fit, minmax(118px, 1fr));
    }
    .mac-rail {
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .mac-rail-item {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      width: 100%;
      min-height: 52px;
      padding: 10px 12px;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.16));
      border-radius: 12px;
      background: var(--bg-surface, #fbf9f4);
      color: var(--text-main, #1f2328);
      font-family: inherit;
      font-size: 14px;
      font-weight: 600;
      text-align: left;
      cursor: pointer;
    }
    .mac-rail-item.is-open {
      background: var(--accent, #274c77);
      border-color: var(--accent, #274c77);
      color: var(--accent-text, #ffffff);
      font-weight: 800;
    }
    .mac-rail-label { min-width: 0; }
    .mac-rail-status {
      flex-shrink: 0;
      max-width: 46%;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      font-size: 12px;
      font-weight: 600;
      color: var(--text-muted, #5a616a);
    }
    .mac-rail-item.is-open .mac-rail-status { color: inherit; opacity: 0.85; }
    .mac-rail-content {
      min-width: 0;
      display: flex;
      flex-direction: column;
      gap: 12px;
    }
    /* Fontes Originais exemplo 1 v3 (escolha do Fabio em
       19/12/2026): leitura corrida à esquerda, coluna de análise
       fixa à direita ao rolar; tocar noutra palavra troca só a
       coluna. Vale para as 6 fontes, sem misturar dados. */
    .mac-fontes-split {
      display: grid;
      grid-template-columns: minmax(0, 1.25fr) minmax(0, 1fr);
      gap: 16px;
      align-items: start;
    }
    .mac-fontes-reading {
      min-width: 0;
      display: flex;
      flex-direction: column;
      gap: 12px;
    }
    .mac-fontes-side {
      position: sticky;
      top: 0;
      min-width: 0;
      display: flex;
      flex-direction: column;
      gap: 12px;
      max-height: calc(100dvh - 210px);
      overflow-y: auto;
      -webkit-overflow-scrolling: touch;
    }
    .mac-fontes-side .mac-kv-grid {
      grid-template-columns: repeat(auto-fit, minmax(118px, 1fr));
    }
    @container (max-width: 720px) {
      .mac-fontes-split { grid-template-columns: minmax(0, 1fr); }
      .mac-fontes-side {
        position: static;
        max-height: none;
        overflow: visible;
      }
      .mac-rail-layout { grid-template-columns: minmax(0, 1fr); }
      .mac-rail-side {
        position: static;
        max-height: none;
        overflow: visible;
      }
      .mac-rail {
        flex-direction: row;
        overflow-x: auto;
        padding-bottom: 2px;
        -webkit-overflow-scrolling: touch;
      }
      .mac-rail-item { width: auto; flex-shrink: 0; }
    }
    .mac-body {
      flex: 1 1 auto;
      min-height: 0;
      overflow-y: auto;
      padding: 13px 15px 16px;
      display: flex;
      flex-direction: column;
      gap: 12px;
      -webkit-overflow-scrolling: touch;
    }
    .mac-orig-box {
      padding: 12px 14px;
      border-radius: 10px;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.14));
      background: var(--bg-app, #f5f1e8);
      font-size: 20px;
      line-height: 1.85;
      display: flex;
      flex-wrap: wrap;
      gap: 7px 8px;
      align-items: stretch;
    }
    .mac-orig-box.is-rtl {
      direction: rtl;
      text-align: right;
      font-size: 23px;
    }
    .mac-tok-chip {
      position: relative;
      display: inline-flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      padding: 5px 8px 4px;
      border-radius: 8px;
      border: 1.5px solid var(--border, rgba(31, 35, 40, 0.14));
      background: var(--bg-surface, #ffffff);
      color: var(--text-main, #1f2328);
      cursor: pointer;
      line-height: 1.25;
      transition: border-color 0.12s ease, background 0.12s ease, opacity 0.12s ease, box-shadow 0.12s ease;
    }
    .mac-tok-chip.is-implicit {
      border-style: dashed;
      background: var(--bg-app, #f5f1e8);
    }
    .mac-tok-chip.is-implicit .mac-tok-surf {
      opacity: 0.78;
      font-weight: 600;
    }
    .mac-tok-chip.is-selected {
      border-color: var(--accent, #274c77);
      background: var(--accent-soft, rgba(39, 76, 119, 0.13));
      box-shadow: 0 0 0 1.5px var(--accent, #274c77);
    }
    .mac-tok-chip.has-part-color {
      border-color: var(--p-border, var(--border));
      background: var(--p-soft, var(--bg-surface));
    }
    .mac-tok-chip.is-part-hl {
      border-color: var(--p-col, #d97706);
      background: var(--p-soft, rgba(217, 119, 6, 0.18));
      box-shadow: 0 0 0 2px var(--p-col, #d97706);
    }
    .mac-tok-chip.is-part-dim {
      opacity: 0.42;
    }
    .mac-tok-chip.is-protasis {
      border-bottom: 3px solid #2563eb;
    }
    .mac-tok-chip.is-apodosis {
      border-bottom: 3px solid #059669;
    }
    .mac-tok-pbadge {
      direction: ltr;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      padding: 0 5px;
      margin-bottom: 2px;
      border-radius: 999px;
      background: var(--p-col, #2563eb);
      color: #ffffff;
      font-size: 9.5px;
      font-weight: 800;
      line-height: 1.45;
      letter-spacing: 0.02em;
    }
    .mac-tok-surf {
      font-size: 19px;
      font-weight: 700;
    }
    .mac-orig-box.is-rtl .mac-tok-surf {
      font-size: 22px;
    }
    .mac-tok-gloss {
      direction: ltr;
      font-size: 11px;
      font-weight: 600;
      color: var(--text-muted, #5a616a);
      max-width: 132px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .mac-tok-gloss--orig {
      font-size: 10px;
      font-weight: 500;
      opacity: 0.78;
      font-style: italic;
    }
    .mac-card {
      padding: 12px 13px;
      border-radius: 10px;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.14));
      background: var(--bg-surface, #fbf9f4);
      display: flex;
      flex-direction: column;
      gap: 8px;
      font-size: 13.2px;
      line-height: 1.48;
    }
    .mac-card--accent {
      border-color: var(--accent, #274c77);
    }
    .mac-card--tr {
      border-color: #059669;
      background: rgba(5, 150, 105, 0.06);
    }
    .mac-card.is-focus-target {
      border-color: var(--accent, #274c77);
      box-shadow: 0 0 0 2px rgba(39, 76, 119, 0.25);
    }
    .mac-card-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      flex-wrap: wrap;
    }
    .mac-card-title {
      font-size: 14px;
      font-weight: 800;
      color: var(--text-main, #1f2328);
    }

    /* Crítica Textual destacada da Clear-Bible (padrão de cartões STEPBible + diff inline) */
    .mac-diff-card {
      padding: 10px 11px;
      border-radius: 9px;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.14));
      border-left: 4px solid var(--diff-col, #c2410c);
      background: var(--bg-app, #f5f1e8);
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .mac-diff-badge {
      display: inline-flex;
      align-items: center;
      padding: 1px 8px;
      border-radius: 999px;
      background: var(--diff-col, #c2410c);
      color: #ffffff;
      font-size: 10.4px;
      font-weight: 800;
      line-height: 1.5;
      white-space: nowrap;
    }
    .mac-diff-pair {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(210px, 1fr));
      gap: 6px;
    }
    .mac-diff-side {
      padding: 7px 9px;
      border-radius: 8px;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.12));
      background: var(--bg-surface, #ffffff);
      display: flex;
      flex-direction: column;
      gap: 3px;
    }
    .mac-diff-side-lbl {
      font-size: 10.4px;
      font-weight: 800;
      text-transform: uppercase;
      letter-spacing: 0.03em;
    }
    .mac-diff-side-txt {
      font-size: 15px;
      line-height: 1.55;
      font-weight: 700;
      color: var(--text-main, #1f2328);
      word-break: break-word;
    }
    .mac-diff-side-txt.is-absent {
      font-size: 12.2px;
      font-weight: 600;
      font-style: italic;
      color: var(--text-muted, #5a616a);
    }
    .mac-diff-full-box {
      padding: 9px 11px;
      border-radius: 8px;
      background: var(--bg-app, #f5f1e8);
      border: 1px solid var(--border, rgba(31, 35, 40, 0.12));
      display: flex;
      flex-direction: column;
      gap: 4px;
    }
    .mac-diff-full-txt {
      font-size: 15.5px;
      line-height: 1.72;
      color: var(--text-main, #1f2328);
      user-select: text;
    }
    .mac-diff-tok {
      padding: 1px 4px;
      border-radius: 4px;
      font-weight: 700;
      color: inherit;
    }
    .mac-diff-tok--sbl {
      background: rgba(37, 99, 235, 0.18);
      box-shadow: inset 0 -2px 0 rgba(37, 99, 235, 0.72);
    }
    .mac-diff-tok--n1904 {
      background: rgba(13, 148, 136, 0.18);
      box-shadow: inset 0 -2px 0 rgba(13, 148, 136, 0.75);
    }
    .mac-diff-tok--changed {
      background: rgba(217, 119, 6, 0.22);
      box-shadow: inset 0 -2px 0 rgba(217, 119, 6, 0.8);
    }
    .mac-diff-tok--ortho {
      background: rgba(2, 132, 199, 0.16);
      box-shadow: inset 0 -2px 0 rgba(2, 132, 199, 0.65);
    }

    /* Placar de cobertura + seletores independentes PT-BR | Ambos | Original */
    .mac-tr-grid {
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .mac-tr-row {
      padding: 9px 10px;
      border-radius: 8px;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.14));
      background: var(--bg-surface, #ffffff);
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .mac-tr-row--lxx {
      border-color: rgba(2, 132, 199, 0.42);
      background: rgba(2, 132, 199, 0.05);
    }
    .mac-tr-row--step {
      border-color: rgba(5, 150, 105, 0.46);
      background: rgba(5, 150, 105, 0.05);
    }
    .mac-tr-row-top {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      flex-wrap: wrap;
    }
    .mac-tr-cat {
      font-size: 12.6px;
      font-weight: 800;
      color: var(--text-main, #1f2328);
    }
    .mac-tr-meta {
      font-size: 11.4px;
      font-weight: 700;
      color: var(--text-muted, #5a616a);
    }
    .mac-tr-meta.is-complete {
      color: #047857;
    }
    .mac-tr-bar-track {
      width: 100%;
      height: 6px;
      border-radius: 999px;
      background: var(--bg-app, #e8e3d8);
      overflow: hidden;
    }
    .mac-tr-bar-fill {
      height: 100%;
      border-radius: 999px;
      background: #059669;
      transition: width 0.2s ease;
    }
    .mac-tr-bar-fill--partial { background: #2563eb; }
    .mac-tr-bar-fill--lxx { background: #0284c7; }
    .mac-tr-bar-fill--step { background: #059669; }
    .mac-tr-row-foot {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      flex-wrap: wrap;
    }
    .mac-seg {
      display: inline-flex;
      align-items: center;
      border-radius: 8px;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.18));
      background: var(--bg-app, #f5f1e8);
      padding: 2px;
      gap: 2px;
    }
    .mac-seg-btn {
      min-height: 25px;
      padding: 2px 8px;
      border: none;
      border-radius: 6px;
      background: transparent;
      color: var(--text-muted, #5a616a);
      font-family: inherit;
      font-size: 11.2px;
      font-weight: 700;
      cursor: pointer;
      white-space: nowrap;
    }
    .mac-seg-btn.is-active {
      background: var(--accent, #274c77);
      color: #ffffff;
    }
    .mac-tr-subline {
      font-size: 11.2px;
      color: var(--text-muted, #5a616a);
    }
    .mac-orig-sub {
      font-size: 11.8px;
      color: var(--text-muted, #5a616a);
      font-style: italic;
      margin-top: 2px;
    }

    .mac-kv-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(170px, 1fr));
      gap: 7px;
    }
    .mac-kv {
      padding: 7px 9px;
      border-radius: 8px;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.1));
      background: var(--bg-app, #f5f1e8);
      display: flex;
      flex-direction: column;
      gap: 3px;
    }
    .mac-kv-k {
      font-size: 10.6px;
      font-weight: 800;
      text-transform: uppercase;
      color: var(--text-muted, #5a616a);
    }
    .mac-kv-v {
      font-size: 13px;
      font-weight: 700;
      color: var(--text-main, #1f2328);
      word-break: break-word;
    }
    .mac-more-options { margin-top: 10px; border-top: 1px solid var(--border, rgba(31,35,40,0.12)); }
    .mac-more-options > summary {
      min-height: 44px; display: flex; align-items: center; cursor: pointer;
      font-weight: 700; font-size: 14px; color: var(--text-main, #1f2328);
    }
    .mac-btn-row {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
      align-items: center;
    }
    .mac-btn {
      min-height: 33px;
      padding: 4px 11px;
      border-radius: 8px;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.18));
      background: var(--bg-app, #f5f1e8);
      color: var(--text-main, #1f2328);
      font-family: inherit;
      font-size: 12.4px;
      font-weight: 700;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      gap: 6px;
      white-space: nowrap;
    }
    .mac-btn:disabled {
      opacity: 0.48;
      cursor: not-allowed;
    }
    .mac-btn--primary {
      background: var(--accent, #274c77);
      border-color: var(--accent, #274c77);
      color: var(--accent-text, #ffffff);
    }
    .mac-btn--ok {
      background: #059669;
      border-color: #059669;
      color: #ffffff;
    }
    .mac-btn--lxx {
      background: #0284c7;
      border-color: #0284c7;
      color: #ffffff;
    }
    .mac-btn--step {
      background: #059669;
      border-color: #059669;
      color: #ffffff;
    }
    .mac-btn--danger {
      border-color: rgba(198, 40, 40, 0.48);
      color: #c62828;
    }
    .mac-btn--sm {
      min-height: 27px;
      padding: 2px 9px;
      font-size: 11.4px;
    }
    .mac-part-pill {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      min-height: 32px;
      padding: 4px 10px;
      border-radius: 999px;
      border: 1.5px solid var(--p-border, rgba(37, 99, 235, 0.55));
      background: var(--p-soft, rgba(37, 99, 235, 0.12));
      color: var(--text-main, #1f2328);
      font-family: inherit;
      font-size: 12.4px;
      font-weight: 700;
      cursor: pointer;
      text-align: left;
    }
    .mac-part-pill.is-active {
      background: var(--p-col, #2563eb);
      border-color: var(--p-col, #2563eb);
      color: #ffffff;
    }
    .mac-part-pill.is-active .mac-part-tag {
      background: rgba(255, 255, 255, 0.24);
      color: #ffffff;
    }
    .mac-part-pill.is-active .mac-part-sub {
      color: rgba(255, 255, 255, 0.9);
    }
    .mac-part-pill--inline {
      min-height: 25px;
      padding: 2px 8px;
      font-size: 12px;
    }
    .mac-part-pill--muted {
      border: 1px dashed var(--border, rgba(31, 35, 40, 0.28));
      background: var(--bg-surface, #ffffff);
      color: var(--text-muted, #5a616a);
      cursor: default;
      font-weight: 600;
    }
    .mac-part-tag {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      padding: 1px 6px;
      border-radius: 999px;
      background: var(--p-col, #2563eb);
      color: #ffffff;
      font-size: 10.6px;
      font-weight: 800;
      flex-shrink: 0;
    }
    .mac-part-sub {
      font-size: 11.4px;
      font-weight: 600;
      color: var(--text-muted, #5a616a);
    }

    /* Árvore Sintática Multicor por Camada + Suporte Multi-Versículo */
    .mac-tree-span-banner {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      flex-wrap: wrap;
      padding: 7px 10px;
      border-radius: 8px;
      border: 1px solid rgba(37, 99, 235, 0.34);
      background: rgba(37, 99, 235, 0.08);
      font-size: 12px;
      line-height: 1.4;
      color: var(--text-main, #1f2328);
    }
    .mac-tree-legend {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
      align-items: center;
      padding: 6px 9px;
      border-radius: 8px;
      background: var(--bg-app, #f5f1e8);
      border: 1px solid var(--border, rgba(31, 35, 40, 0.1));
      font-size: 11.2px;
      font-weight: 700;
      color: var(--text-muted, #5a616a);
    }
    .mac-tree-legend-item {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      padding: 1px 7px;
      border-radius: 999px;
      border: 1px solid var(--d-col, #2563eb);
      background: var(--d-bg, rgba(37, 99, 235, 0.08));
      color: var(--d-col, #2563eb);
      font-size: 10.8px;
      font-weight: 800;
    }
    .mac-tree-node {
      border-left: 3.5px solid var(--d-col, #2563eb);
      background: var(--d-bg, rgba(37, 99, 235, 0.05));
      border-radius: 0 8px 8px 0;
      padding: 6px 8px 6px 10px;
      margin: 5px 0 5px 6px;
    }
    .mac-tree-node--clause {
      box-shadow: inset 0 0 0 1px rgba(0, 0, 0, 0.05);
    }
    .mac-tree-lbl {
      display: flex;
      align-items: center;
      gap: 6px;
      flex-wrap: wrap;
      font-size: 11.3px;
      font-weight: 800;
      text-transform: uppercase;
      color: var(--d-col, #2563eb);
      margin-bottom: 4px;
    }
    .mac-tree-depth-tag {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      padding: 0 5px;
      border-radius: 4px;
      background: var(--d-col, #2563eb);
      color: #ffffff;
      font-size: 9.8px;
      font-weight: 800;
      line-height: 1.5;
    }
    .mac-tree-leaf {
      display: inline-flex;
      align-items: baseline;
      gap: 5px;
      margin: 2px 6px 2px 0;
      padding: 3px 8px;
      border-radius: 6px;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.14));
      border-left: 2.5px solid var(--d-col, var(--accent, #274c77));
      background: var(--bg-surface, #ffffff);
      font-size: 13px;
    }
    .mac-tree-leaf.is-current-verse {
      border-color: var(--accent, #274c77);
      box-shadow: 0 0 0 1px rgba(39, 76, 119, 0.28);
      background: var(--bg-surface, #ffffff);
    }
    .mac-tree-leaf.is-other-verse {
      opacity: 0.56;
      border-style: dashed;
    }
    .mac-tree-vtag {
      font-size: 9.8px;
      font-weight: 800;
      padding: 0 4px;
      border-radius: 4px;
      background: var(--bg-app, #f5f1e8);
      color: var(--text-muted, #5a616a);
      border: 1px solid var(--border, rgba(31, 35, 40, 0.16));
    }
    .mac-occ-list {
      display: flex;
      flex-direction: column;
      gap: 5px;
      max-height: 230px;
      overflow-y: auto;
    }
    .mac-occ-item {
      width: 100%;
      padding: 7px 10px;
      border-radius: 8px;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.12));
      background: var(--bg-app, #f5f1e8);
      color: var(--text-main, #1f2328);
      font-family: inherit;
      font-size: 12.6px;
      text-align: left;
      cursor: pointer;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
    }
    .mac-foot {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      flex-wrap: wrap;
      padding: 10px 15px;
      border-top: 1px solid var(--border, rgba(31, 35, 40, 0.12));
      background: var(--bg-surface, #fbf9f4);
      flex-shrink: 0;
    }
  `;
  document.head.appendChild(st);
}

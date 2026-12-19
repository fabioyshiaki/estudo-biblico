/**
 * Estilos do Explorador de arquivos (lote A25f), extraídos de
 * tools-file-explorer.js com corpo idêntico.
 * Entrada: nenhuma. Saída: folha de estilos registrada uma vez.
 */

export function ensureFileExplorerStyles() {
  if (typeof document === 'undefined') return;
  let st = document.getElementById('tools-fm-styles');
  if (!st) {
    st = document.createElement('style');
    st.id = 'tools-fm-styles';
    document.head.appendChild(st);
  }

  st.textContent = `
    .tfm-root {
      position: relative;
      display: flex;
      flex-direction: column;
      height: 100%;
      min-height: 0;
      background: var(--bg-app, #f5f1e8);
      color: var(--text-main, #1f2328);
      font-family: var(--font-ui, system-ui, -apple-system, sans-serif);
    }
    .tfm-perm-banner {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      flex-wrap: wrap;
      padding: 8px 12px;
      background: rgba(217, 119, 6, 0.14);
      border-bottom: 1px solid rgba(217, 119, 6, 0.36);
      color: var(--text-main, #1f2328);
      font-size: 12.2px;
      font-weight: 600;
      flex-shrink: 0;
    }
    .tfm-panes-grid {
      flex: 1 1 auto;
      min-height: 0;
      display: grid;
      grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
      gap: 6px;
      padding: 6px;
      overflow: hidden;
    }
    @media (max-width: 580px) {
      .tfm-panes-grid.is-auto-stack {
        grid-template-columns: minmax(0, 1fr);
        grid-template-rows: minmax(0, 1fr) minmax(0, 1fr);
      }
    }
    /* Rodada 2, proposta 4: no retrato, um painel por vez com largura
       inteira e alternância nomeada; deitado continua lado a lado. */
    .tfm-pane-switch { display: none; }
    @media (orientation: portrait) {
      .tfm-pane-switch { display: flex; gap: 8px; padding: 8px 8px 0; }
      .tfm-pane-switch button { flex: 1; min-height: 44px; border-radius: 999px;
        border: 1px solid var(--border, rgba(31,35,40,.18)); background: transparent;
        color: var(--text-main, #1f2328); font: inherit; font-weight: 700; cursor: pointer;
        overflow: hidden; text-overflow: ellipsis; white-space: nowrap; padding: 0 12px; }
      .tfm-pane-switch button.is-active { background: var(--accent, #274c77); color: #fff;
        border-color: var(--accent, #274c77); }
      .tfm-panes-grid { grid-template-columns: minmax(0, 1fr); }
      .tfm-pane:not(.is-active) { display: none; }
    }
    .tfm-pane {
      display: flex;
      flex-direction: column;
      min-width: 0;
      min-height: 0;
      border-radius: 10px;
      border: 1.5px solid var(--border, rgba(31, 35, 40, 0.16));
      background: var(--bg-surface, #fbf9f4);
      overflow: hidden;
      transition: border-color 0.14s ease, box-shadow 0.14s ease;
    }
    .tfm-pane.is-active {
      border-color: var(--accent, #274c77);
      box-shadow: 0 0 0 1px var(--accent-soft, rgba(39, 76, 119, 0.18));
    }
    .tfm-pane-head {
      display: flex;
      flex-direction: column;
      gap: 5px;
      padding: 7px 8px;
      border-bottom: 1px solid var(--border, rgba(31, 35, 40, 0.12));
      background: var(--bg-elevated, var(--bg-surface, #fbf9f4));
      flex-shrink: 0;
    }
    .tfm-pane-top-row {
      display: flex;
      align-items: center;
      gap: 4px;
      flex-wrap: nowrap;
      min-width: 0;
    }
    .tfm-pane-badge {
      padding: 2px 6px;
      border-radius: 6px;
      font-size: 10.5px;
      font-weight: 800;
      letter-spacing: 0.03em;
      background: var(--bg-app, #ede8dc);
      color: var(--text-muted, #5a616a);
      flex-shrink: 0;
    }
    .tfm-pane.is-active .tfm-pane-badge {
      background: var(--accent, #274c77);
      color: #ffffff;
    }
    .tfm-icon-btn {
      min-width: 28px;
      height: 28px;
      padding: 0 6px;
      border-radius: 7px;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.16));
      background: var(--bg-surface, #ffffff);
      color: var(--text-main, #1f2328);
      font-family: inherit;
      font-size: 11.5px;
      font-weight: 700;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 4px;
      flex-shrink: 0;
    }
    .tfm-icon-btn.is-on {
      background: var(--accent-soft, rgba(39, 76, 119, 0.14));
      border-color: var(--accent, #274c77);
      color: var(--accent, #274c77);
    }
    .tfm-icon-btn:disabled {
      opacity: 0.42;
      cursor: not-allowed;
    }
    .tfm-breadcrumbs {
      display: flex;
      align-items: center;
      gap: 2px;
      overflow-x: auto;
      white-space: nowrap;
      flex: 1 1 auto;
      min-width: 0;
      scrollbar-width: none;
    }
    .tfm-breadcrumbs::-webkit-scrollbar {
      display: none;
    }
    .tfm-crumb-btn {
      border: 0;
      background: transparent;
      color: var(--text-main, #1f2328);
      font-family: inherit;
      font-size: 11.8px;
      font-weight: 700;
      padding: 2px 4px;
      border-radius: 5px;
      cursor: pointer;
    }
    .tfm-crumb-btn:hover,
    .tfm-crumb-btn:active {
      background: var(--accent-soft, rgba(39, 76, 119, 0.12));
      color: var(--accent, #274c77);
    }
    .tfm-crumb-sep {
      font-size: 11px;
      color: var(--text-muted, #5a616a);
      user-select: none;
    }
    .tfm-sub-row {
      display: flex;
      align-items: center;
      gap: 5px;
      flex-wrap: nowrap;
      min-width: 0;
    }
    .tfm-filter-input {
      flex: 1 1 auto;
      min-width: 0;
      height: 28px;
      padding: 0 8px;
      border-radius: 7px;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.16));
      background: var(--bg-app, #f5f1e8);
      color: var(--text-main, #1f2328);
      font-family: inherit;
      font-size: 12px;
      outline: none;
      box-sizing: border-box;
    }
    .tfm-filter-input:focus {
      border-color: var(--accent, #274c77);
      background: var(--bg-surface, #ffffff);
    }
    .tfm-sort-select {
      height: 28px;
      padding: 0 6px;
      border-radius: 7px;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.16));
      background-color: var(--bg-surface, #ffffff);
      color: var(--text-main, #1f2328);
      font-family: inherit;
      font-size: 11.5px;
      font-weight: 600;
      flex-shrink: 0;
    }
    .tfm-bookmarks-row {
      display: flex;
      align-items: center;
      gap: 4px;
      overflow-x: auto;
      scrollbar-width: none;
      padding-top: 1px;
    }
    .tfm-bookmarks-row::-webkit-scrollbar {
      display: none;
    }
    .tfm-bm-chip {
      border: 1px solid var(--border, rgba(31, 35, 40, 0.14));
      background: var(--bg-app, #f5f1e8);
      color: var(--text-muted, #5a616a);
      font-family: inherit;
      font-size: 10.8px;
      font-weight: 700;
      padding: 2px 7px;
      border-radius: 999px;
      cursor: pointer;
      white-space: nowrap;
      flex-shrink: 0;
    }
    .tfm-bm-chip.is-current {
      background: var(--accent-soft, rgba(39, 76, 119, 0.14));
      border-color: var(--accent, #274c77);
      color: var(--accent, #274c77);
    }
    .tfm-pane-body {
      flex: 1 1 auto;
      min-height: 0;
      overflow-y: auto;
      overflow-x: hidden;
      padding: 6px;
      -webkit-overflow-scrolling: touch;
    }
    .tfm-status-msg {
      padding: 18px 12px;
      text-align: center;
      font-size: 12.5px;
      color: var(--text-muted, #5a616a);
      line-height: 1.48;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 10px;
    }
    .tfm-warn-inline {
      margin-bottom: 6px;
      padding: 7px 9px;
      border-radius: 8px;
      border: 1px solid rgba(217, 119, 6, 0.4);
      background: rgba(217, 119, 6, 0.1);
      color: var(--text-main, #1f2328);
      font-size: 11.5px;
      line-height: 1.4;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      flex-wrap: wrap;
    }
    /* MODO LISTA */
    .tfm-list {
      display: flex;
      flex-direction: column;
      gap: 4px;
    }
    .tfm-row {
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 6px 8px;
      border-radius: 8px;
      border: 1px solid transparent;
      background: var(--bg-app, #f5f1e8);
      cursor: pointer;
      user-select: none;
    }
    .tfm-row.is-selected {
      background: var(--accent-soft, rgba(39, 76, 119, 0.15));
      border-color: var(--accent, #274c77);
    }
    .tfm-row-check {
      width: 20px;
      height: 20px;
      border-radius: 5px;
      border: 1.5px solid var(--border, rgba(31, 35, 40, 0.28));
      background: var(--bg-surface, #ffffff);
      color: #ffffff;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      font-size: 12px;
      font-weight: 800;
      flex-shrink: 0;
      cursor: pointer;
      padding: 0;
    }
    .tfm-row.is-selected .tfm-row-check,
    .tfm-card.is-selected .tfm-row-check {
      background: var(--accent, #274c77);
      border-color: var(--accent, #274c77);
    }
    .tfm-row-thumb {
      width: 34px;
      height: 44px;
      border-radius: 5px;
      background: var(--bg-surface, #ffffff);
      border: 1px solid var(--border, rgba(31, 35, 40, 0.14));
      display: flex;
      align-items: center;
      justify-content: center;
      overflow: hidden;
      flex-shrink: 0;
      font-size: 10px;
      font-weight: 800;
      color: var(--accent, #274c77);
    }
    .tfm-row-thumb--dir {
      height: 34px;
      color: #c27803;
      background: rgba(217, 119, 6, 0.12);
      border-color: rgba(217, 119, 6, 0.28);
    }
    .tfm-row-thumb img {
      width: 100%;
      height: 100%;
      object-fit: cover;
      display: block;
    }
    .tfm-row-info {
      flex: 1 1 auto;
      min-width: 0;
      display: flex;
      flex-direction: column;
      gap: 2px;
    }
    .tfm-row-name {
      font-size: 12.8px;
      font-weight: 700;
      color: var(--text-main, #1f2328);
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .tfm-row-meta {
      font-size: 11px;
      color: var(--text-muted, #5a616a);
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    /* MODO GRADE: 2 OU 4 ITENS LADO A LADO EM CADA PAINEL */
    .tfm-grid {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 7px;
    }
    .tfm-grid--2 {
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 7px;
    }
    .tfm-grid--4 {
      grid-template-columns: repeat(4, minmax(0, 1fr));
      gap: 5px;
    }
    .tfm-card {
      position: relative;
      display: flex;
      flex-direction: column;
      min-width: 0;
      border-radius: 9px;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.14));
      background: var(--bg-app, #f5f1e8);
      overflow: hidden;
      cursor: pointer;
      user-select: none;
    }
    .tfm-card.is-selected {
      border-color: var(--accent, #274c77);
      background: var(--accent-soft, rgba(39, 76, 119, 0.14));
      box-shadow: 0 0 0 1px var(--accent, #274c77);
    }
    .tfm-card-check-wrap {
      position: absolute;
      top: 5px;
      left: 5px;
      z-index: 2;
    }
    .tfm-card-cover {
      width: 100%;
      aspect-ratio: 3 / 4;
      background: var(--bg-surface, #ffffff);
      border-bottom: 1px solid var(--border, rgba(31, 35, 40, 0.1));
      display: flex;
      align-items: center;
      justify-content: center;
      overflow: hidden;
      position: relative;
    }
    .tfm-card-cover--dir {
      aspect-ratio: 16 / 10;
      background: rgba(217, 119, 6, 0.1);
      color: #b45309;
    }
    .tfm-card-cover img {
      width: 100%;
      height: 100%;
      object-fit: cover;
      display: block;
    }
    .tfm-card-ext-pill {
      position: absolute;
      right: 5px;
      bottom: 5px;
      padding: 1px 5px;
      border-radius: 5px;
      background: rgba(15, 23, 42, 0.78);
      color: #ffffff;
      font-size: 9.8px;
      font-weight: 800;
      letter-spacing: 0.04em;
    }
    .tfm-card-body {
      padding: 6px 7px;
      display: flex;
      flex-direction: column;
      gap: 2px;
      min-width: 0;
    }
    .tfm-card-title {
      font-size: 11.8px;
      font-weight: 700;
      line-height: 1.28;
      color: var(--text-main, #1f2328);
      display: -webkit-box;
      -webkit-line-clamp: 2;
      -webkit-box-orient: vertical;
      overflow: hidden;
      word-break: break-word;
    }
    .tfm-card-sub {
      font-size: 10.5px;
      color: var(--text-muted, #5a616a);
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    /* Ajustes compactos para 4 itens lado a lado em cada painel */
    .tfm-grid--4 .tfm-card {
      border-radius: 7px;
    }
    .tfm-grid--4 .tfm-card-check-wrap {
      top: 3px;
      left: 3px;
    }
    .tfm-grid--4 .tfm-row-check {
      width: 16px;
      height: 16px;
      font-size: 10px;
      border-radius: 4px;
    }
    .tfm-grid--4 .tfm-card-ext-pill {
      right: 3px;
      bottom: 3px;
      padding: 1px 3px;
      font-size: 8.5px;
    }
    .tfm-grid--4 .tfm-card-body {
      padding: 4px 4px 5px;
      gap: 1px;
    }
    .tfm-grid--4 .tfm-card-title {
      font-size: 10.2px;
      line-height: 1.2;
    }
    .tfm-grid--4 .tfm-card-sub {
      font-size: 9.2px;
    }
    /* CAPA GRANDE (exemplo tablet 1 aprovado pelo Fabio em 19/12/2026):
       grade de 4 colunas no retrato; deitado os dois painéis lado a lado
       somam mais colunas na tela, e painel largo abre 6. A largura do
       painel manda (container), então tela dividida também se ajusta. */
    .tfm-pane-body { container-type: inline-size; }
    .tfm-grid--cover {
      grid-template-columns: repeat(4, minmax(0, 1fr));
      gap: 10px;
    }
    @container (max-width: 700px) {
      .tfm-grid--cover { grid-template-columns: repeat(3, minmax(0, 1fr)); }
    }
    @container (max-width: 460px) {
      .tfm-grid--cover { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    }
    @container (min-width: 1050px) {
      .tfm-grid--cover { grid-template-columns: repeat(6, minmax(0, 1fr)); }
    }
    .tfm-card--cover {
      border-radius: 12px;
      padding: 8px;
      background: var(--bg-surface, #ffffff);
    }
    .tfm-card--cover .tfm-card-cover {
      aspect-ratio: 3 / 4.1;
      border-radius: 5px 9px 9px 5px;
      border-bottom: 0;
      box-shadow: inset 4px 0 0 rgba(0, 0, 0, 0.18), 0 2px 6px rgba(20, 30, 45, 0.22);
    }
    .tfm-card--cover .tfm-card-cover--dir { aspect-ratio: 3 / 4.1; }
    .tfm-card--cover .tfm-card-body { padding: 7px 0 0; }
    .tfm-card--cover .tfm-card-title { font-size: 13.5px; line-height: 1.28; }
    .tfm-card--cover .tfm-card-sub { font-size: 12.5px; white-space: normal; }
    /* Caixa de seleção sobre a capa com alvo de toque de 44px,
       no canto inferior direito como no exemplo aprovado. */
    .tfm-card--cover .tfm-card-check-wrap {
      top: auto;
      left: auto;
      right: 0;
      bottom: 0;
      width: 44px;
      height: 44px;
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .tfm-card--cover .tfm-row-check {
      width: 44px;
      height: 44px;
      border: 0;
      background: transparent;
      position: relative;
    }
    .tfm-card--cover .tfm-row-check::before {
      content: '';
      position: absolute;
      inset: 11px;
      border-radius: 8px;
      border: 1.5px solid var(--border, rgba(31, 35, 40, 0.35));
      background: rgba(255, 255, 255, 0.95);
    }
    .tfm-card--cover.is-selected .tfm-row-check { background: transparent; }
    .tfm-card--cover.is-selected .tfm-row-check::before {
      background: var(--accent, #274c77);
      border-color: var(--accent, #274c77);
    }
    .tfm-card--cover .tfm-row-check span { position: relative; z-index: 1; }
    /* Na capa grande o formato vai na linha de informações; a pílula
       sobre a capa sairia embaixo da caixa de seleção. */
    .tfm-card--cover .tfm-card-ext-pill { display: none; }
    /* VISUALIZADOR DE DOCUMENTO ABERTO NO PAINEL */
    .tfm-doc-viewer {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 10px;
      padding: 10px 8px 14px;
    }
    .tfm-doc-viewer-bar {
      width: 100%;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
    }
    .tfm-doc-cover-frame {
      width: min(210px, 78%);
      aspect-ratio: 3 / 4;
      border-radius: 10px;
      overflow: hidden;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.2));
      background: var(--bg-app, #ede8dc);
      box-shadow: 0 8px 22px rgba(0, 0, 0, 0.16);
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .tfm-doc-cover-frame img {
      width: 100%;
      height: 100%;
      object-fit: cover;
      display: block;
    }
    .tfm-doc-meta-box {
      width: 100%;
      padding: 10px 11px;
      border-radius: 10px;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.14));
      background: var(--bg-app, #f5f1e8);
      display: flex;
      flex-direction: column;
      gap: 4px;
      box-sizing: border-box;
    }
    .tfm-doc-meta-title {
      font-size: 14px;
      font-weight: 800;
      line-height: 1.3;
      color: var(--text-main, #1f2328);
      word-break: break-word;
    }
    .tfm-doc-meta-line {
      font-size: 11.8px;
      color: var(--text-muted, #5a616a);
      word-break: break-word;
    }
    .tfm-doc-actions {
      width: 100%;
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
      justify-content: center;
    }
    /* BARRA INFERIOR DE OPERAÇÕES */
    .tfm-action-hint { color:var(--text-muted); font-size:13px; align-self:center; }
    .tfm-action-bar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
      flex-wrap: wrap;
      padding: 7px 9px;
      border-top: 1px solid var(--border, rgba(31, 35, 40, 0.16));
      background: var(--bg-surface, #fbf9f4);
      flex-shrink: 0;
    }
    .tfm-action-group {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      flex-wrap: wrap;
    }
    .tfm-act-btn {
      min-height: 31px;
      padding: 4px 9px;
      border-radius: 8px;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.18));
      background: var(--bg-app, #f5f1e8);
      color: var(--text-main, #1f2328);
      font-family: inherit;
      font-size: 11.8px;
      font-weight: 700;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      gap: 4px;
      white-space: nowrap;
    }
    .tfm-act-btn:disabled {
      opacity: 0.42;
      cursor: not-allowed;
    }
    .tfm-act-btn--primary {
      background: var(--accent, #274c77);
      border-color: var(--accent, #274c77);
      color: #ffffff;
    }
    .tfm-act-btn--danger {
      color: #c62828;
      border-color: rgba(198, 40, 40, 0.42);
    }
    .tfm-act-btn--danger-armed {
      background: #c62828;
      border-color: #c62828;
      color: #ffffff;
    }
    /* LEITOR INTERNO DE CONFERÊNCIA (PDF/EPUB dentro da tela do
       Explorador, pedido do Fabio em 19/12/2026): cobre só a área do
       Explorador; fechar volta à pasta, seleção e posição de antes. */
    .tfm-reader-overlay {
      position: absolute;
      inset: 0;
      z-index: 30;
      display: flex;
      flex-direction: column;
      background: var(--bg-app, #f5f1e8);
    }
    .tfm-reader-overlay > .lib-reader-shell { flex: 1 1 auto; min-height: 0; }
    /* Só conferência, sem registro na Biblioteca: sem favorito,
       marcações nem leitura em voz alta neste leitor. */
    .tfm-reader-overlay #lib-rd-fav,
    .tfm-reader-overlay #lib-rd-bookmarks,
    .tfm-reader-overlay #lib-rd-tts { display: none; }
    .tfm-reader-error {
      margin: auto;
      max-width: 560px;
      padding: 22px;
      border-radius: 12px;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.18));
      background: var(--bg-surface, #fbf9f4);
      color: var(--text-main, #1f2328);
    }
    .tfm-reader-error h3 { margin: 0 0 8px; font-size: 17px; }
    .tfm-reader-error p { margin: 0 0 10px; font-size: 14px; line-height: 1.5; }
    .tfm-reader-error .tfm-reader-error-detail {
      font-size: 12px; color: var(--text-muted, #5a616a); word-break: break-all;
    }
    .tfm-reader-error-actions { display: flex; gap: 8px; flex-wrap: wrap; margin-top: 14px; }
    /* DIÁLOGO INLINE */
    .tfm-dialog-backdrop {
      position: absolute;
      inset: 0;
      z-index: 20;
      background: rgba(12, 16, 22, 0.52);
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 14px;
    }
    .tfm-dialog-card {
      width: min(440px, 100%);
      max-height: 90%;
      overflow-y: auto;
      border-radius: 12px;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.2));
      background: var(--bg-surface, #fbf9f4);
      color: var(--text-main, #1f2328);
      padding: 14px 16px;
      box-shadow: 0 16px 40px rgba(0, 0, 0, 0.36);
      display: flex;
      flex-direction: column;
      gap: 10px;
    }
    .tfm-dialog-title {
      margin: 0;
      font-size: 15px;
      font-weight: 800;
    }
    .tfm-dialog-input {
      width: 100%;
      height: 38px;
      padding: 0 10px;
      border-radius: 8px;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.22));
      background: var(--bg-app, #f5f1e8);
      color: var(--text-main, #1f2328);
      font-family: inherit;
      font-size: 13.5px;
      box-sizing: border-box;
    }
    .tfm-props-grid {
      display: flex;
      flex-direction: column;
      gap: 6px;
      font-size: 12.5px;
    }
    .tfm-props-row {
      display: flex;
      justify-content: space-between;
      gap: 10px;
      border-bottom: 1px dashed var(--border, rgba(31, 35, 40, 0.14));
      padding-bottom: 4px;
    }
    .tfm-props-val {
      font-weight: 700;
      text-align: right;
      word-break: break-all;
    }
    .tfm-dialog-foot {
      display: flex;
      justify-content: flex-end;
      gap: 8px;
      margin-top: 4px;
    }
    .tfm-cat-list {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
      max-height: 180px;
      overflow-y: auto;
      padding: 6px;
      border-radius: 9px;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.14));
      background: var(--bg-app, #f5f1e8);
    }
    .tfm-cat-opt {
      padding: 5px 10px;
      border-radius: 999px;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.18));
      background: var(--bg-surface, #ffffff);
      color: var(--text-main, #1f2328);
      font-family: inherit;
      font-size: 12px;
      font-weight: 600;
      cursor: pointer;
      text-align: left;
    }
    .tfm-cat-opt.is-selected {
      background: var(--accent-soft, rgba(39, 76, 119, 0.14));
      border-color: var(--accent, #274c77);
      color: var(--accent, #274c77);
      font-weight: 700;
    }
    .tfm-cat-pill {
      display: inline-block;
      margin-top: 3px;
      padding: 1px 7px;
      border-radius: 999px;
      font-size: 10.5px;
      font-weight: 700;
      color: var(--accent, #274c77);
      background: var(--accent-soft, rgba(39, 76, 119, 0.1));
      border: 1px solid color-mix(in srgb, var(--accent, #274c77) 26%, transparent);
      max-width: 100%;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
  `;
}

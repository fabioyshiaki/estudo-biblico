/**
 * Estilos do Tradutor de documentos (lote A25f), extraídos de
 * tools-doc-translator.js com corpo idêntico.
 * Entrada: nenhuma. Saída: folha de estilos registrada uma vez.
 */

export function ensureDocTranslatorStyles() {
  if (typeof document === 'undefined') return;
  let st = document.getElementById('tools-dt-styles');
  if (!st) {
    st = document.createElement('style');
    st.id = 'tools-dt-styles';
    document.head.appendChild(st);
  }

  st.textContent = `
    .tdt-root {
      position: relative;
      display: flex;
      flex-direction: column;
      height: 100%;
      min-height: 0;
      background: var(--bg-app, #f5f1e8);
      color: var(--text-main, #1f2328);
      font-family: var(--font-ui, system-ui, -apple-system, sans-serif);
      overflow: hidden;
    }
    .tdt-scroll {
      flex: 1 1 auto;
      min-height: 0;
      overflow-y: auto;
      padding: 12px;
      -webkit-overflow-scrolling: touch;
    }
    .tdt-shell {
      width: min(920px, 100%);
      margin: 0 auto;
      display: flex;
      flex-direction: column;
      gap: 12px;
      padding-bottom: 26px;
    }
    .tdt-card {
      border-radius: 12px;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.15));
      background: var(--bg-surface, #fbf9f4);
      padding: 14px 15px;
      display: flex;
      flex-direction: column;
      gap: 10px;
    }
    .tdt-card-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      flex-wrap: wrap;
    }
    .tdt-title {
      margin: 0;
      font-size: 14.5px;
      font-weight: 800;
      display: inline-flex;
      align-items: center;
      gap: 6px;
    }
    .tdt-muted {
      font-size: 12px;
      color: var(--text-muted, #5a616a);
      line-height: 1.45;
    }
    .tdt-grid-2 {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(215px, 1fr));
      gap: 9px;
    }
    .tdt-field {
      display: flex;
      flex-direction: column;
      gap: 4px;
      min-width: 0;
    }
    .tdt-field label {
      font-size: 11.8px;
      font-weight: 700;
      color: var(--text-muted, #5a616a);
    }
    .tdt-input,
    .tdt-select,
    .tdt-textarea {
      width: 100%;
      padding: 7px 9px;
      border-radius: 8px;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.18));
      background-color: var(--bg-app, #f5f1e8);
      color: var(--text-main, #1f2328);
      font-family: inherit;
      font-size: 12.8px;
      font-weight: 600;
      box-sizing: border-box;
    }
    .tdt-input,
    .tdt-select {
      height: 36px;
    }
    .tdt-textarea {
      min-height: 92px;
      resize: vertical;
      line-height: 1.48;
      font-weight: 500;
    }
    .tdt-btn {
      min-height: 34px;
      padding: 5px 11px;
      border-radius: 8px;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.18));
      background: var(--bg-app, #f5f1e8);
      color: var(--text-main, #1f2328);
      font-family: inherit;
      font-size: 12.2px;
      font-weight: 700;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 5px;
      white-space: nowrap;
    }
    .tdt-btn:disabled {
      opacity: 0.45;
      cursor: not-allowed;
    }
    .tdt-btn--primary {
      background: var(--accent, #274c77);
      border-color: var(--accent, #274c77);
      color: #ffffff;
    }
    .tdt-btn--danger {
      color: #b71c1c;
      border-color: rgba(183, 28, 28, 0.38);
    }
    .tdt-btn--danger-armed {
      background: #c62828;
      border-color: #c62828;
      color: #ffffff;
    }
    .tdt-btn--sm {
      min-height: 28px;
      padding: 3px 8px;
      font-size: 11.5px;
    }
    .tdt-file-row {
      display: flex;
      align-items: center;
      gap: 8px;
      flex-wrap: wrap;
    }
    .tdt-file-pill {
      flex: 1 1 220px;
      min-width: 0;
      padding: 8px 10px;
      border-radius: 9px;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.16));
      background: var(--bg-app, #f5f1e8);
      font-size: 12.5px;
      font-weight: 700;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .tdt-chip-row {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
    }
    .tdt-chip {
      padding: 3px 9px;
      border-radius: 999px;
      font-size: 11.5px;
      font-weight: 700;
      background: var(--accent-soft, rgba(39, 76, 119, 0.12));
      color: var(--accent, #274c77);
    }
    .tdt-chip--ok {
      background: rgba(46, 125, 50, 0.13);
      color: #1b5e20;
    }
    .tdt-chip--warn {
      background: rgba(217, 119, 6, 0.14);
      color: #92400e;
    }
    .tdt-chip--err {
      background: rgba(198, 40, 40, 0.13);
      color: #b71c1c;
    }
    .tdt-progress-track {
      width: 100%;
      height: 10px;
      border-radius: 999px;
      background: rgba(31, 35, 40, 0.12);
      overflow: hidden;
    }
    .tdt-progress-fill {
      height: 100%;
      background: var(--accent, #274c77);
      border-radius: 999px;
      transition: width 0.25s ease;
    }
    .tdt-list {
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .tdt-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 8px 10px;
      border-radius: 9px;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.13));
      background: var(--bg-app, #f5f1e8);
    }
    .tdt-row.is-active {
      border-color: var(--accent, #274c77);
      background: var(--accent-soft, rgba(39, 76, 119, 0.1));
    }
    .tdt-row-main {
      flex: 1 1 auto;
      min-width: 0;
      cursor: pointer;
    }
    .tdt-row-title {
      font-size: 12.8px;
      font-weight: 800;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .tdt-row-sub {
      font-size: 11.5px;
      color: var(--text-muted, #5a616a);
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      margin-top: 2px;
    }
    .tdt-preview-box {
      border-radius: 10px;
      border: 1px solid var(--accent, #274c77);
      background: var(--bg-surface, #ffffff);
      padding: 11px 12px;
      display: flex;
      flex-direction: column;
      gap: 8px;
      font-size: 12.5px;
      line-height: 1.5;
    }
    .tdt-preview-cols {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));
      gap: 10px;
    }
    .tdt-preview-col {
      max-height: 220px;
      overflow-y: auto;
      padding: 8px 9px;
      border-radius: 8px;
      background: var(--bg-app, #f5f1e8);
      border: 1px solid var(--border, rgba(31, 35, 40, 0.12));
    }
    .tdt-success-box {
      border-radius: 11px;
      border: 1.5px solid #2e7d32;
      background: rgba(46, 125, 50, 0.09);
      padding: 12px 14px;
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .tdt-warn-box {
      border-radius: 10px;
      border: 1px solid rgba(217, 119, 6, 0.45);
      background: rgba(217, 119, 6, 0.09);
      color: #7c2d12;
      padding: 10px 12px;
      font-size: 12.4px;
      line-height: 1.45;
    }
    .tdt-picker-backdrop {
      position: fixed;
      inset: 0;
      z-index: 64;
      background: rgba(12, 16, 22, 0.56);
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 14px;
    }
    .tdt-picker-card {
      width: min(540px, 100%);
      max-height: 84vh;
      border-radius: 14px;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.2));
      background: var(--bg-surface, #fbf9f4);
      color: var(--text-main, #1f2328);
      display: flex;
      flex-direction: column;
      overflow: hidden;
      box-shadow: 0 18px 44px rgba(0, 0, 0, 0.38);
    }
    .tdt-picker-head {
      padding: 12px 14px;
      border-bottom: 1px solid var(--border, rgba(31, 35, 40, 0.14));
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .tdt-picker-list {
      flex: 1 1 auto;
      overflow-y: auto;
      padding: 8px;
      display: flex;
      flex-direction: column;
      gap: 5px;
    }
    .tdt-picker-item {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 8px 10px;
      border-radius: 9px;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.12));
      background: var(--bg-app, #f5f1e8);
      color: var(--text-main, #1f2328);
      font-family: inherit;
      font-size: 12.6px;
      font-weight: 700;
      text-align: left;
      cursor: pointer;
    }
  `;
}

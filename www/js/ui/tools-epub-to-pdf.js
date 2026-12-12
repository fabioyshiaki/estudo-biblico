/**
 * Interface do Conversor EPUB -> PDF com Aparência de Livro Físico (Fase 17B — atualizado).
 * - A barra de pesquisa e seleção de arquivos EPUB fica exclusivamente na 2ª caixa da barra superior.
 * - Conecta-se aos métodos nativos `epubInspectForPdf` e `epubConvertToPdf` (ToolsEpubToPdfEngine.java).
 */

import { nativeBridge } from '../bridge/native-bridge.js';
import { eventBus, EVENTS } from '../core/events.js';
import { renderUiIcon } from './ui-icons.js';
import {
  getEpubQueueSnapshot,
  subscribeEpubQueue,
  enqueueEpubFiles,
  startEpubQueue,
  pauseEpubQueue,
  resumeEpubQueue,
  stopEpubQueue,
  removeEpubQueueItem,
  moveEpubQueueItemTop,
  retryEpubQueueItem,
  retryAllFailedEpubItems,
  clearFinishedEpubQueue,
  clearAllEpubQueue
} from './tools-epub-pdf-queue.js';

const PREFS_KEY = 'estudo_biblico_tools_epub_pdf_prefs_v1';
const DEFAULT_EXPORTS_DIR = '/storage/emulated/0/EstudoBiblico/Exportacoes';
const DEFAULT_LIBRARY_DIR = '/storage/emulated/0/EstudoBiblico/Modulos/Biblioteca';

const DEFAULT_OPTIONS = Object.freeze({
  pageSize: '14x21',
  paperStyle: 'scanned',
  fontSizePt: 10.5,
  lineHeightMult: 1.42,
  mirroredMargins: true,
  justifyText: true,
  dropCap: true,
  runningHeader: true,
  pageNumbers: true,
  includeCover: true,
  includeTitlePage: true,
  includeToc: true,
  includeImages: true,
  startChaptersRight: false,
  outputPreset: 'exports' // exports | library | same
});

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatBytes(bytes) {
  const n = Math.max(0, Number(bytes) || 0);
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1).replace('.', ',')} KB`;
  return `${(n / (1024 * 1024)).toFixed(2).replace('.', ',')} MB`;
}

function parentDirOf(filePath) {
  const s = String(filePath || '').trim().replace(/[\\/]+$/, '');
  const idx = Math.max(s.lastIndexOf('/'), s.lastIndexOf('\\'));
  return idx > 0 ? s.slice(0, idx) : DEFAULT_EXPORTS_DIR;
}

function shortFileName(filePath) {
  const s = String(filePath || '').trim();
  if (!s) return '';
  const parts = s.split(/[\\/]/);
  return parts[parts.length - 1] || s;
}

function loadSavedOptions() {
  try {
    const raw = window.localStorage.getItem(PREFS_KEY);
    if (!raw) return { ...DEFAULT_OPTIONS };
    const parsed = JSON.parse(raw);
    return { ...DEFAULT_OPTIONS, ...(parsed && typeof parsed === 'object' ? parsed : {}) };
  } catch (err) {
    return { ...DEFAULT_OPTIONS };
  }
}

function saveOptions(opts) {
  try {
    window.localStorage.setItem(PREFS_KEY, JSON.stringify(opts));
  } catch (err) {
    // Ignora caso localStorage esteja indisponível
  }
}

export function ensureEpubToPdfStyles() {
  if (typeof document === 'undefined') return;
  let st = document.getElementById('tools-epub-pdf-styles');
  if (!st) {
    st = document.createElement('style');
    st.id = 'tools-epub-pdf-styles';
    document.head.appendChild(st);
  }

  st.textContent = `
    .tep-root {
      position: relative;
      display: flex;
      flex-direction: column;
      height: 100%;
      min-height: 0;
      overflow-y: auto;
      padding: 12px;
      gap: 12px;
      box-sizing: border-box;
      background: var(--bg-app, #f5f1e8);
      color: var(--text-main, #1f2328);
      font-family: var(--font-ui, system-ui, -apple-system, sans-serif);
      -webkit-overflow-scrolling: touch;
    }
    .tep-shell {
      width: min(860px, 100%);
      margin: 0 auto;
      display: flex;
      flex-direction: column;
      gap: 12px;
      padding-bottom: 24px;
    }
    .tep-card {
      border-radius: 12px;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.16));
      background: var(--bg-surface, #fbf9f4);
      padding: 14px 16px;
      display: flex;
      flex-direction: column;
      gap: 10px;
    }
    .tep-card-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      flex-wrap: wrap;
    }
    .tep-card-title {
      margin: 0;
      font-size: 14.5px;
      font-weight: 800;
      color: var(--text-main, #1f2328);
      display: inline-flex;
      align-items: center;
      gap: 7px;
    }
    .tep-muted {
      font-size: 12px;
      color: var(--text-muted, #5a616a);
      line-height: 1.45;
    }
    .tep-empty-hint {
      padding: 11px 12px;
      border-radius: 9px;
      border: 1px dashed var(--border, rgba(31, 35, 40, 0.24));
      background: var(--bg-app, #f5f1e8);
      font-size: 12.6px;
      line-height: 1.48;
      color: var(--text-muted, #5a616a);
    }
    .tep-btn {
      min-height: 36px;
      padding: 6px 12px;
      border-radius: 9px;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.18));
      background: var(--bg-app, #f5f1e8);
      color: var(--text-main, #1f2328);
      font-family: inherit;
      font-size: 12.5px;
      font-weight: 700;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 6px;
      white-space: nowrap;
    }
    .tep-btn:disabled {
      opacity: 0.45;
      cursor: not-allowed;
    }
    .tep-btn--primary {
      background: var(--accent, #274c77);
      border-color: var(--accent, #274c77);
      color: #ffffff;
    }
    .tep-btn--lg {
      min-height: 44px;
      font-size: 14px;
      padding: 8px 18px;
      width: 100%;
    }
    .tep-book-preview {
      display: grid;
      grid-template-columns: 92px minmax(0, 1fr);
      gap: 12px;
      align-items: start;
    }
    .tep-cover-box {
      width: 92px;
      aspect-ratio: 3 / 4;
      border-radius: 8px;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.18));
      background: var(--bg-app, #ede8dc);
      overflow: hidden;
      display: flex;
      align-items: center;
      justify-content: center;
      font-size: 12px;
      font-weight: 800;
      color: var(--accent, #274c77);
    }
    .tep-cover-box img {
      width: 100%;
      height: 100%;
      object-fit: cover;
      display: block;
    }
    .tep-meta-fields {
      display: flex;
      flex-direction: column;
      gap: 7px;
      min-width: 0;
    }
    .tep-input {
      width: 100%;
      height: 34px;
      padding: 0 9px;
      border-radius: 8px;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.18));
      background: var(--bg-app, #f5f1e8);
      color: var(--text-main, #1f2328);
      font-family: inherit;
      font-size: 12.8px;
      font-weight: 600;
      box-sizing: border-box;
    }
    .tep-select {
      width: 100%;
      height: 36px;
      padding: 0 9px;
      border-radius: 8px;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.18));
      background-color: var(--bg-app, #f5f1e8);
      color: var(--text-main, #1f2328);
      font-family: inherit;
      font-size: 12.8px;
      font-weight: 600;
      box-sizing: border-box;
    }
    .tep-stats-bar {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
    }
    .tep-stat-chip {
      padding: 3px 8px;
      border-radius: 999px;
      background: var(--accent-soft, rgba(39, 76, 119, 0.11));
      color: var(--accent, #274c77);
      font-size: 11.5px;
      font-weight: 700;
    }
    .tep-grid-2 {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
      gap: 10px;
    }
    .tep-field {
      display: flex;
      flex-direction: column;
      gap: 4px;
    }
    .tep-field label {
      font-size: 12px;
      font-weight: 700;
      color: var(--text-muted, #5a616a);
    }
    .tep-toggles-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(210px, 1fr));
      gap: 7px;
    }
    .tep-toggle-item {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 7px 10px;
      border-radius: 9px;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.13));
      background: var(--bg-app, #f5f1e8);
      font-size: 12.2px;
      font-weight: 600;
      cursor: pointer;
    }
    .tep-toggle-item input {
      width: 17px;
      height: 17px;
      accent-color: var(--accent, #274c77);
      cursor: pointer;
    }
    .tep-chapters-list {
      max-height: 170px;
      overflow-y: auto;
      border-radius: 8px;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.12));
      background: var(--bg-app, #f5f1e8);
      padding: 6px 8px;
      display: flex;
      flex-direction: column;
      gap: 4px;
      font-size: 12px;
    }
    .tep-chapter-row {
      display: flex;
      justify-content: space-between;
      gap: 8px;
      border-bottom: 1px dashed var(--border, rgba(31, 35, 40, 0.1));
      padding-bottom: 3px;
    }
    .tep-result-box {
      border-radius: 11px;
      border: 1.5px solid #2e7d32;
      background: rgba(46, 125, 50, 0.09);
      padding: 12px 14px;
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .tep-error-box {
      border-radius: 10px;
      border: 1px solid rgba(198, 40, 40, 0.45);
      background: rgba(198, 40, 40, 0.08);
      color: #b71c1c;
      padding: 10px 12px;
      font-size: 12.5px;
      font-weight: 600;
    }
    .tep-actions-row {
      display: grid;
      grid-template-columns: 1fr auto;
      gap: 8px;
      align-items: stretch;
    }
    @media (max-width: 560px) {
      .tep-actions-row { grid-template-columns: 1fr; }
    }
    .tep-queue-bar {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
      align-items: center;
    }
    .tep-progress-track {
      width: 100%;
      height: 7px;
      border-radius: 999px;
      background: var(--bg-app, #ede8dc);
      border: 1px solid var(--border, rgba(31, 35, 40, 0.12));
      overflow: hidden;
    }
    .tep-progress-fill {
      height: 100%;
      background: var(--accent, #274c77);
      transition: width 0.25s ease;
    }
    .tep-queue-list {
      display: flex;
      flex-direction: column;
      gap: 6px;
      max-height: 290px;
      overflow-y: auto;
      padding-right: 2px;
    }
    .tep-q-item {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      padding: 8px 10px;
      border-radius: 9px;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.14));
      background: var(--bg-app, #f5f1e8);
    }
    .tep-q-item.is-running {
      border-color: var(--accent, #274c77);
      background: var(--accent-soft, rgba(39, 76, 119, 0.1));
    }
    .tep-q-item.is-done {
      border-color: rgba(46, 125, 50, 0.35);
    }
    .tep-q-item.is-error {
      border-color: rgba(198, 40, 40, 0.4);
    }
    .tep-q-main {
      min-width: 0;
      flex: 1 1 auto;
      display: flex;
      flex-direction: column;
      gap: 2px;
    }
    .tep-q-name {
      font-size: 12.8px;
      font-weight: 700;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .tep-q-meta {
      font-size: 11.4px;
      color: var(--text-muted, #5a616a);
      font-variant-numeric: tabular-nums;
    }
    .tep-q-badge {
      font-size: 10.8px;
      font-weight: 700;
      padding: 2px 7px;
      border-radius: 999px;
      white-space: nowrap;
      border: 1px solid var(--border);
      background: var(--bg-surface);
      color: var(--text-muted);
    }
    .tep-q-badge.is-running { background: var(--accent); color: #fff; border-color: var(--accent); }
    .tep-q-badge.is-done { background: rgba(46, 125, 50, 0.14); color: #1b5e20; border-color: rgba(46, 125, 50, 0.35); }
    .tep-q-badge.is-error { background: rgba(198, 40, 40, 0.12); color: #b71c1c; border-color: rgba(198, 40, 40, 0.35); }
    .tep-q-actions {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      flex-shrink: 0;
    }
    .tep-mini-btn {
      min-width: 28px;
      height: 28px;
      padding: 0 7px;
      border-radius: 7px;
      border: 1px solid var(--border);
      background: var(--bg-surface);
      color: var(--text-main);
      font-size: 11.5px;
      font-weight: 700;
      cursor: pointer;
    }
  `;
}

export function createToolsEpubToPdf({
  hostEl,
  initialFilePath = '',
  onToast = null,
  onTopbarStateChange = null,
  onSwitchTab = null
} = {}) {
  ensureEpubToPdfStyles();

  const notify = (msg) => {
    if (!msg) return;
    if (typeof onToast === 'function') onToast(msg);
    else eventBus.emit(EVENTS.TOAST, msg);
  };

  const emitTopbarChange = () => {
    if (typeof onTopbarStateChange === 'function') {
      onTopbarStateChange();
    }
  };

  let opts = loadSavedOptions();
  let selectedPath = String(initialFilePath || '').trim();
  let inspectData = null;
  let inspecting = false;
  let converting = false;
  let errorMsg = '';
  let lastResult = null;
  let showChapters = false;
  let overrideTitle = '';
  let overrideAuthor = '';
  let overridePublisher = '';
  let queueSnap = getEpubQueueSnapshot();
  let unsubscribeQueue = null;
  let destroyed = false;

  async function inspectSelectedFile(filePath) {
    const clean = String(filePath || '').trim();
    selectedPath = clean;
    inspectData = null;
    lastResult = null;
    errorMsg = '';
    emitTopbarChange();
    if (!clean) {
      render();
      return;
    }

    inspecting = true;
    render();
    try {
      const res = await nativeBridge.epubInspectForPdf(clean);
      if (destroyed) return;
      if (!res || !res.ok) {
        errorMsg = 'Não foi possível ler este EPUB neste ambiente (verifique se está rodando no Android).';
      } else {
        inspectData = res;
        overrideTitle = res.title || '';
        overrideAuthor = res.author || '';
        overridePublisher = res.publisher || '';
      }
    } catch (err) {
      if (destroyed) return;
      errorMsg = (err && err.message) || 'Erro ao inspecionar o arquivo EPUB.';
    } finally {
      inspecting = false;
      emitTopbarChange();
      if (!destroyed) render();
    }
  }

  function resolveOutputDirectory() {
    if (opts.outputPreset === 'library') return DEFAULT_LIBRARY_DIR;
    if (opts.outputPreset === 'same' && selectedPath) return parentDirOf(selectedPath);
    return DEFAULT_EXPORTS_DIR;
  }

  async function runConversion() {
    if (!selectedPath || converting) return;
    converting = true;
    errorMsg = '';
    lastResult = null;
    emitTopbarChange();
    render();

    try {
      const outDir = resolveOutputDirectory();
      const payloadOpts = {
        pageSize: opts.pageSize,
        paperStyle: opts.paperStyle,
        fontSizePt: Number(opts.fontSizePt) || 10.5,
        lineHeightMult: Number(opts.lineHeightMult) || 1.42,
        mirroredMargins: Boolean(opts.mirroredMargins),
        justifyText: Boolean(opts.justifyText),
        dropCap: Boolean(opts.dropCap),
        runningHeader: Boolean(opts.runningHeader),
        pageNumbers: Boolean(opts.pageNumbers),
        includeCover: Boolean(opts.includeCover),
        includeTitlePage: Boolean(opts.includeTitlePage),
        includeToc: Boolean(opts.includeToc),
        includeImages: Boolean(opts.includeImages),
        startChaptersRight: Boolean(opts.startChaptersRight),
        title: overrideTitle.trim(),
        author: overrideAuthor.trim(),
        publisher: overridePublisher.trim()
      };

      const res = await nativeBridge.epubConvertToPdf(selectedPath, outDir, payloadOpts);
      if (destroyed) return;

      if (res && res.ok) {
        lastResult = res;
        notify(`PDF de livro físico criado com ${res.pageCount} páginas!`);
      } else {
        errorMsg = 'A conversão não pôde ser concluída.';
      }
    } catch (err) {
      if (destroyed) return;
      errorMsg = (err && err.message) || 'Erro durante a conversão para PDF.';
      notify(errorMsg);
    } finally {
      converting = false;
      emitTopbarChange();
      if (!destroyed) render();
    }
  }

  function renderToggle(key, label) {
    const checked = Boolean(opts[key]);
    return `
      <label class="tep-toggle-item">
        <span>${escapeHtml(label)}</span>
        <input type="checkbox" data-tep-toggle="${key}" ${checked ? 'checked' : ''} ${converting ? 'disabled' : ''} />
      </label>
    `;
  }

  function renderBatchQueueCardHtml() {
    const q = queueSnap || getEpubQueueSnapshot();
    const c = q.counts || { total: 0, pending: 0, running: 0, done: 0, errors: 0 };
    const pct = c.total > 0 ? Math.round(((c.done + c.errors) / c.total) * 100) : 0;
    const statusText = q.running
      ? (q.paused ? 'Pausada (fila salva)' : 'Executando em segundo plano (funciona com a tela desligada)')
      : (c.pending > 0 ? 'Fila salva automaticamente • retoma do início do arquivo se o aparelho desligar' : 'Selecione vários EPUBs no Explorador ou adicione arquivos aqui para converter em lote');

    return `
      <section class="tep-card">
        <div class="tep-card-head">
          <h3 class="tep-card-title">
            <span>Fila de Conversão em Lote</span>
            ${c.total > 0 ? `<span class="tep-stat-chip">${c.done}/${c.total}</span>` : ''}
          </h3>
          <span class="tep-muted">${escapeHtml(statusText)}</span>
        </div>

        ${c.total > 0 ? `
          <div class="tep-progress-track">
            <div class="tep-progress-fill" style="width:${pct}%;"></div>
          </div>
          <div class="tep-stats-bar">
            <span class="tep-stat-chip">Pendentes: ${c.pending}</span>
            <span class="tep-stat-chip">Concluídos: ${c.done}</span>
            ${c.errors > 0 ? `<span class="tep-stat-chip" style="color:#b71c1c;background:rgba(198,40,40,0.1);">Erros: ${c.errors}</span>` : ''}
          </div>
        ` : ''}

        <div class="tep-queue-bar">
          ${!q.running ? `
            <button type="button" class="tep-btn tep-btn--primary" id="tep-q-start" ${c.pending === 0 ? 'disabled' : ''}>
              ${c.done > 0 && c.pending > 0 ? `Retomar Fila (${c.pending})` : `Iniciar Conversão em Lote (${c.pending})`}
            </button>
          ` : (q.paused ? `
            <button type="button" class="tep-btn tep-btn--primary" id="tep-q-resume">Retomar Fila</button>
            <button type="button" class="tep-btn" id="tep-q-stop">Parar</button>
          ` : `
            <button type="button" class="tep-btn" id="tep-q-pause">Pausar</button>
            <button type="button" class="tep-btn" id="tep-q-stop">Parar</button>
          `)}
          ${selectedPath ? `<button type="button" class="tep-btn" id="tep-q-add-current">+ Adicionar ativo à fila</button>` : ''}
          ${c.errors > 0 ? `<button type="button" class="tep-btn" id="tep-q-retry-err">Refazer erros (${c.errors})</button>` : ''}
          ${(c.done > 0 || c.errors > 0) ? `<button type="button" class="tep-btn" id="tep-q-clear-done">Limpar concluídos</button>` : ''}
          ${c.total > 0 && !q.running ? `<button type="button" class="tep-btn" id="tep-q-clear-all">Limpar fila</button>` : ''}
        </div>

        ${c.total > 0 ? `
          <div class="tep-queue-list">
            ${q.items.map((it) => {
              const badgeCls = it.status === 'running' ? 'is-running' : it.status === 'done' ? 'is-done' : it.status === 'error' ? 'is-error' : '';
              const badgeTxt = it.status === 'running'
                ? 'Convertendo...'
                : it.status === 'done'
                  ? `Concluído (${it.pageCount || 0} pág.)`
                  : it.status === 'error'
                    ? 'Erro'
                    : 'Na fila';
              const metaTxt = it.status === 'done'
                ? `${formatBytes(it.sizeBytes)} • ${((it.elapsedMs || 0) / 1000).toFixed(1).replace('.', ',')}s`
                : it.status === 'error'
                  ? (it.error || 'Falha na conversão')
                  : it.path;
              return `
                <div class="tep-q-item ${badgeCls}">
                  <div class="tep-q-main">
                    <div class="tep-q-name" title="${escapeHtml(it.fileName)}">${escapeHtml(it.fileName)}</div>
                    <div class="tep-q-meta" title="${escapeHtml(metaTxt)}">${escapeHtml(metaTxt)}</div>
                  </div>
                  <span class="tep-q-badge ${badgeCls}">${escapeHtml(badgeTxt)}</span>
                  <div class="tep-q-actions">
                    ${it.status === 'pending' ? `<button type="button" class="tep-mini-btn" data-tep-q-top="${escapeHtml(it.id)}" title="Mover para o topo da fila">&uarr;</button>` : ''}
                    ${it.status === 'error' ? `<button type="button" class="tep-mini-btn" data-tep-q-retry="${escapeHtml(it.id)}" title="Tentar novamente">&#8635;</button>` : ''}
                    ${it.status !== 'running' ? `<button type="button" class="tep-mini-btn" data-tep-q-del="${escapeHtml(it.id)}" title="Remover da fila">&times;</button>` : ''}
                  </div>
                </div>
              `;
            }).join('')}
          </div>
        ` : ''}
      </section>
    `;
  }

  function render() {
    if (!hostEl || destroyed) return;

    const chapters = Array.isArray(inspectData && inspectData.chapters) ? inspectData.chapters : [];

    hostEl.innerHTML = `
      <div class="tep-root">
        <div class="tep-shell">
          <!-- 1. FILA DE CONVERSÃO EM LOTE (SEGUNDO PLANO + TELA DESLIGADA) -->
          ${renderBatchQueueCardHtml()}

          <!-- 2. INFORMAÇÕES DO EPUB SELECIONADO NA 2ª CAIXA -->
          <section class="tep-card">
            <div class="tep-card-head">
              <h2 class="tep-card-title">
                ${renderUiIcon('exportDoc', { size: 17 })}
                <span>Conversor EPUB → PDF (Livro Físico)</span>
              </h2>
              <span class="tep-muted">Diagramação editorial real em 2 passagens</span>
            </div>

            ${!selectedPath ? `
              <div class="tep-empty-hint">
                Nenhum arquivo EPUB selecionado individualmente. Use a <strong>2ª caixa da barra superior</strong> para escolher um EPUB ou selecione vários no <strong>Explorador</strong> e toque em <strong>EPUB → PDF</strong>.
              </div>
            ` : `
              <div class="tep-muted" style="word-break:break-all;">
                <strong>Arquivo ativo:</strong> ${escapeHtml(shortFileName(selectedPath))}
              </div>
            `}

            ${inspecting ? '<div class="tep-muted">Analisando estrutura, capítulos e capa do EPUB...</div>' : ''}
            ${errorMsg ? `<div class="tep-error-box">${escapeHtml(errorMsg)}</div>` : ''}

            ${inspectData ? `
              <div class="tep-book-preview">
                <div class="tep-cover-box">
                  ${inspectData.coverDataUrl
                    ? `<img src="${inspectData.coverDataUrl}" alt="Capa" />`
                    : 'EPUB'}
                </div>
                <div class="tep-meta-fields">
                  <input type="text" class="tep-input" id="tep-inp-title" value="${escapeHtml(overrideTitle)}" placeholder="Título do livro" ${converting ? 'disabled' : ''} />
                  <input type="text" class="tep-input" id="tep-inp-author" value="${escapeHtml(overrideAuthor)}" placeholder="Autor (opcional)" ${converting ? 'disabled' : ''} />
                  <input type="text" class="tep-input" id="tep-inp-pub" value="${escapeHtml(overridePublisher)}" placeholder="Editora / Nota de rodapé (opcional)" ${converting ? 'disabled' : ''} />
                  <div class="tep-stats-bar">
                    <span class="tep-stat-chip">${inspectData.chapterCount} capítulo(s)</span>
                    <span class="tep-stat-chip">~${inspectData.estimatedPages} pág. est.</span>
                    <span class="tep-stat-chip">${(inspectData.totalWords || 0).toLocaleString('pt-BR')} palavras</span>
                    <span class="tep-stat-chip">${formatBytes(inspectData.sizeBytes)}</span>
                  </div>
                </div>
              </div>

              ${chapters.length ? `
                <div>
                  <button type="button" class="tep-btn" id="tep-toggle-chapters" style="min-height:30px;font-size:12px;">
                    ${showChapters ? 'Ocultar capítulos' : `Ver capítulos detectados (${chapters.length})`}
                  </button>
                  ${showChapters ? `
                    <div class="tep-chapters-list" style="margin-top:6px;">
                      ${chapters.map((c) => `
                        <div class="tep-chapter-row">
                          <span>${c.index}. ${escapeHtml(c.title)}</span>
                          <span class="tep-muted">${c.wordCount} pal.</span>
                        </div>
                      `).join('')}
                    </div>
                  ` : ''}
                </div>
              ` : ''}
            ` : ''}
          </section>

          <!-- 3. FORMATAÇÃO EDITORIAL DE LIVRO FÍSICO -->
          <section class="tep-card">
            <h3 class="tep-card-title">Diagramação de Livro Físico (aplicada ao lote e ao arquivo ativo)</h3>

            <div class="tep-grid-2">
              <div class="tep-field">
                <label for="tep-sel-size">Formato da página</label>
                <select id="tep-sel-size" class="tep-select" ${converting ? 'disabled' : ''}>
                  <option value="14x21" ${opts.pageSize === '14x21' ? 'selected' : ''}>14 × 21 cm (Livro Brasileiro Padrão)</option>
                  <option value="16x23" ${opts.pageSize === '16x23' ? 'selected' : ''}>16 × 23 cm (Acadêmico / Teológico)</option>
                  <option value="a5" ${opts.pageSize === 'a5' ? 'selected' : ''}>A5 (14,8 × 21 cm)</option>
                  <option value="12x18" ${opts.pageSize === '12x18' ? 'selected' : ''}>12 × 18 cm (Edição de Bolso)</option>
                </select>
              </div>

              <div class="tep-field">
                <label for="tep-sel-paper">Acabamento do papel</label>
                <select id="tep-sel-paper" class="tep-select" ${converting ? 'disabled' : ''}>
                  <option value="scanned" ${opts.paperStyle === 'scanned' ? 'selected' : ''}>Livro Físico Digitalizado (Creme + textura + lombada)</option>
                  <option value="cream" ${opts.paperStyle === 'cream' ? 'selected' : ''}>Papel Pólen / Creme Editorial</option>
                  <option value="white" ${opts.paperStyle === 'white' ? 'selected' : ''}>Papel Branco Editorial</option>
                </select>
              </div>

              <div class="tep-field">
                <label for="tep-sel-font">Tamanho da fonte serifada</label>
                <select id="tep-sel-font" class="tep-select" ${converting ? 'disabled' : ''}>
                  <option value="9.5" ${Number(opts.fontSizePt) === 9.5 ? 'selected' : ''}>9,5 pt (Compacto)</option>
                  <option value="10.5" ${Number(opts.fontSizePt) === 10.5 ? 'selected' : ''}>10,5 pt (Editorial Clássico)</option>
                  <option value="11.5" ${Number(opts.fontSizePt) === 11.5 ? 'selected' : ''}>11,5 pt (Confortável)</option>
                  <option value="12.5" ${Number(opts.fontSizePt) === 12.5 ? 'selected' : ''}>12,5 pt (Letra Grande)</option>
                </select>
              </div>

              <div class="tep-field">
                <label for="tep-sel-out">Pasta de destino do PDF</label>
                <select id="tep-sel-out" class="tep-select" ${converting ? 'disabled' : ''}>
                  <option value="exports" ${opts.outputPreset === 'exports' ? 'selected' : ''}>EstudoBiblico/Exportacoes</option>
                  <option value="library" ${opts.outputPreset === 'library' ? 'selected' : ''}>EstudoBiblico/Modulos/Biblioteca</option>
                  <option value="same" ${opts.outputPreset === 'same' ? 'selected' : ''}>Mesma pasta do EPUB original</option>
                </select>
              </div>
            </div>

            <div class="tep-toggles-grid">
              ${renderToggle('mirroredMargins', 'Margens espelhadas (lombada)')}
              ${renderToggle('justifyText', 'Texto justificado editorial')}
              ${renderToggle('dropCap', 'Capitular no início do capítulo')}
              ${renderToggle('runningHeader', 'Cabeçalho corrente (livro/cap.)')}
              ${renderToggle('pageNumbers', 'Numeração de páginas')}
              ${renderToggle('includeCover', 'Incluir capa original')}
              ${renderToggle('includeTitlePage', 'Gerar folha de rosto')}
              ${renderToggle('includeToc', 'Gerar Sumário com páginas reais')}
              ${renderToggle('includeImages', 'Manter ilustrações internas')}
              ${renderToggle('startChaptersRight', 'Abrir capítulos na pág. direita')}
            </div>

            <div class="tep-actions-row">
              <button
                type="button"
                class="tep-btn tep-btn--primary tep-btn--lg"
                id="tep-btn-convert"
                ${!selectedPath || inspecting || converting ? 'disabled' : ''}
              >
                ${converting ? 'Diagramando livro físico em 2 passagens...' : 'Converter EPUB para PDF (Livro Físico)'}
              </button>
              <button
                type="button"
                class="tep-btn"
                id="tep-btn-enqueue-active"
                style="min-height:44px;"
                ${!selectedPath || inspecting ? 'disabled' : ''}
              >
                + Adicionar à Fila
              </button>
            </div>

            ${lastResult ? `
              <div class="tep-result-box">
                <strong style="color:#1b5e20;">PDF de livro físico gerado com sucesso!</strong>
                <div class="tep-muted" style="color:var(--text-main);">
                  <strong>Arquivo:</strong> ${escapeHtml(lastResult.fileName)}<br/>
                  <strong>Páginas:</strong> ${lastResult.pageCount} • <strong>Tamanho:</strong> ${formatBytes(lastResult.sizeBytes)} • <strong>Tempo:</strong> ${((lastResult.elapsedMs || 0) / 1000).toFixed(1).replace('.', ',')}s<br/>
                  <strong>Salvo em:</strong> ${escapeHtml(lastResult.outputPath)}
                </div>
                <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:4px;">
                  <button type="button" class="tep-btn tep-btn--primary" id="tep-btn-open-explorer">
                    Ver no Explorador de Arquivos
                  </button>
                </div>
              </div>
            ` : ''}
          </section>
        </div>
      </div>
    `;
  }

  function addCurrentFileToQueue() {
    if (!selectedPath) return;
    const overrides = {
      title: overrideTitle.trim(),
      author: overrideAuthor.trim(),
      publisher: overridePublisher.trim()
    };
    const added = enqueueEpubFiles([selectedPath], { overridesByPath: { [selectedPath]: overrides } });
    notify(added > 0 ? 'EPUB adicionado à fila de conversão.' : 'Este EPUB já está pendente na fila.');
  }

  function onHostClick(ev) {
    if (destroyed) return;

    if (ev.target.closest('#tep-q-start')) { startEpubQueue(); return; }
    if (ev.target.closest('#tep-q-resume')) { resumeEpubQueue(); return; }
    if (ev.target.closest('#tep-q-pause')) { pauseEpubQueue(); return; }
    if (ev.target.closest('#tep-q-stop')) { stopEpubQueue(); return; }
    if (ev.target.closest('#tep-q-add-current') || ev.target.closest('#tep-btn-enqueue-active')) {
      addCurrentFileToQueue();
      return;
    }
    if (ev.target.closest('#tep-q-retry-err')) {
      const n = retryAllFailedEpubItems();
      if (n > 0) notify(`${n} item(ns) com erro recolocado(s) na fila.`);
      return;
    }
    if (ev.target.closest('#tep-q-clear-done')) { clearFinishedEpubQueue(); return; }
    if (ev.target.closest('#tep-q-clear-all')) { clearAllEpubQueue(); return; }

    const topBtn = ev.target.closest('[data-tep-q-top]');
    if (topBtn) { moveEpubQueueItemTop(topBtn.getAttribute('data-tep-q-top')); return; }

    const retryBtn = ev.target.closest('[data-tep-q-retry]');
    if (retryBtn) { retryEpubQueueItem(retryBtn.getAttribute('data-tep-q-retry')); return; }

    const delBtn = ev.target.closest('[data-tep-q-del]');
    if (delBtn) { removeEpubQueueItem(delBtn.getAttribute('data-tep-q-del')); return; }

    if (ev.target.closest('#tep-toggle-chapters')) {
      showChapters = !showChapters;
      render();
      return;
    }

    if (ev.target.closest('#tep-btn-convert')) {
      runConversion();
      return;
    }

    if (ev.target.closest('#tep-btn-open-explorer')) {
      if (typeof onSwitchTab === 'function') {
        onSwitchTab('explorer');
      }
    }
  }

  function onHostChange(ev) {
    if (destroyed) return;
    const t = ev.target;
    if (!t) return;

    const toggleKey = t.getAttribute && t.getAttribute('data-tep-toggle');
    if (toggleKey) {
      opts[toggleKey] = Boolean(t.checked);
      saveOptions(opts);
      return;
    }

    if (t.id === 'tep-sel-size') {
      opts.pageSize = t.value || '14x21';
      saveOptions(opts);
    } else if (t.id === 'tep-sel-paper') {
      opts.paperStyle = t.value || 'scanned';
      saveOptions(opts);
    } else if (t.id === 'tep-sel-font') {
      opts.fontSizePt = Number(t.value) || 10.5;
      saveOptions(opts);
    } else if (t.id === 'tep-sel-out') {
      opts.outputPreset = t.value || 'exports';
      saveOptions(opts);
    }
  }

  function onHostInput(ev) {
    if (destroyed) return;
    const t = ev.target;
    if (!t) return;
    if (t.id === 'tep-inp-title') overrideTitle = t.value || '';
    else if (t.id === 'tep-inp-author') overrideAuthor = t.value || '';
    else if (t.id === 'tep-inp-pub') overridePublisher = t.value || '';
  }

  if (hostEl) {
    hostEl.addEventListener('click', onHostClick);
    hostEl.addEventListener('change', onHostChange);
    hostEl.addEventListener('input', onHostInput);
  }

  unsubscribeQueue = subscribeEpubQueue((snap) => {
    queueSnap = snap;
    if (!destroyed) {
      emitTopbarChange();
      render();
    }
  });

  render();
  if (selectedPath) {
    inspectSelectedFile(selectedPath);
  }

  return {
    getTopbarState() {
      return {
        selectedPath,
        fileName: shortFileName(selectedPath),
        inspecting,
        converting: converting || Boolean(queueSnap && queueSnap.running)
      };
    },
    selectFilePath(filePath) {
      if (!filePath || converting) return;
      inspectSelectedFile(filePath);
    },
    reinspect() {
      if (selectedPath && !converting && !inspecting) {
        inspectSelectedFile(selectedPath);
      }
    },
    destroy() {
      destroyed = true;
      if (typeof unsubscribeQueue === 'function') {
        unsubscribeQueue();
        unsubscribeQueue = null;
      }
      if (hostEl) {
        hostEl.removeEventListener('click', onHostClick);
        hostEl.removeEventListener('change', onHostChange);
        hostEl.removeEventListener('input', onHostInput);
        hostEl.innerHTML = '';
      }
    }
  };
}

// FIM tools-epub-to-pdf.js

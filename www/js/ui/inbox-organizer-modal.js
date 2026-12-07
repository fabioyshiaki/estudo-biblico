/**
 * Popup interativo e controlador automático da caixa de entrada pública:
 * `/storage/emulated/0/EstudoBiblico/Download`
 * - Varre automaticamente a pasta ao iniciar o app e ao retornar do gerenciador de arquivos.
 * - Exibe toast informativo quando módulos, bancos ou repositórios Clear-Bible (-main) são
 *   organizados automaticamente e notifica o app para recarregar fontes/Pessoas/MACULA.
 * - Abre popup de atenção sempre que restar qualquer arquivo não reconhecido em Download/,
 *   permitindo definir a pasta de destino, mover ou excluir com confirmação em 2 toques.
 * - No modo manual (ou no rodapé expansível), exibe a conferência em tempo real dos arquivos
 *   essenciais dos 4 repositórios Clear-Bible e do banco `macula_bible.db`.
 */

import { nativeBridge } from '../bridge/native-bridge.js';
import { eventBus, EVENTS } from '../core/events.js';
import { appLogger } from '../core/logger.js';
import { renderUiIcon } from './ui-icons.js';

const AUTO_SCAN_MIN_INTERVAL_MS = 2500;
const DELETE_ARM_TIMEOUT_MS = 5000;

let activeModalClose = null;
let scanInFlight = null;
let lastAutoScanAt = 0;
let dismissedFingerprint = '';
let autoSyncInstalled = false;

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatFileSize(bytes) {
  const n = Math.max(0, Number(bytes) || 0);
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1).replace('.', ',')} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1).replace('.', ',')} MB`;
  return `${(n / (1024 * 1024 * 1024)).toFixed(2).replace('.', ',')} GB`;
}

function buildUnrecognizedFingerprint(list) {
  if (!Array.isArray(list) || !list.length) return '';
  return list
    .map((u) => `${String(u.path || '')}|${Number(u.sizeBytes) || 0}`)
    .sort()
    .join('||');
}

function suggestDestinationKey(item) {
  const name = String((item && item.name) || '').toLowerCase();
  const ext = String((item && item.extension) || '').toLowerCase();

  // Arquivos compactados ficam sem sugestão fixa para evitar mover .zip antes de extrair
  if (ext === '.zip' || ext === '.rar' || ext === '.7z') return '';

  if (name.includes('macula-hebrew')) return 'clearMaculaHebrew';
  if (name.includes('macula-greek')) return 'clearMaculaGreek';
  if (name.includes('conditional')) return 'clearNtConditionals';
  if (name.includes('speaker') || name.includes('quotation')) return 'clearSpeakerQuotations';
  if (name.includes('macula') && (ext === '.db' || ext === '.sqlite' || ext === '.sqlite3')) return 'maculaDbDir';
  if ((name.includes('people') || name.includes('pessoa')) && (ext === '.mybible' || ext === '.db' || ext === '.sqlite')) return 'peopleDbDir';
  if (name.includes('backup') && ext === '.json') return 'backups';
  if (ext === '.db' || ext === '.sqlite' || ext === '.sqlite3') return 'indicesDbDir';
  return '';
}

function ensureInboxModalStyles() {
  if (typeof document === 'undefined') return;
  if (document.getElementById('inbox-org-modal-styles')) return;

  const st = document.createElement('style');
  st.id = 'inbox-org-modal-styles';
  st.textContent = `
    .ibox-backdrop {
      position: fixed;
      inset: 0;
      z-index: 1680;
      background: rgba(12, 16, 22, 0.56);
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 12px;
      font-family: var(--font-ui, system-ui, -apple-system, sans-serif);
    }
    .ibox-sheet {
      width: min(640px, 100%);
      max-height: min(88dvh, 760px);
      display: flex;
      flex-direction: column;
      overflow: hidden;
      border-radius: var(--v3-radius-card, 12px);
      border: 1px solid var(--border, rgba(31, 35, 40, 0.18));
      background: var(--bg-elevated, var(--bg-surface, #fbf9f4));
      color: var(--text-main, #1f2328);
      box-shadow: 0 20px 52px rgba(0, 0, 0, 0.42);
    }
    .ibox-head {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: 10px;
      padding: 14px 16px 12px;
      border-bottom: 1px solid var(--border, rgba(31, 35, 40, 0.12));
      background: var(--bg-surface, #fbf9f4);
      flex-shrink: 0;
    }
    .ibox-title {
      margin: 0;
      font-size: 16.5px;
      font-weight: 800;
      line-height: 1.25;
      color: var(--text-main, #1f2328);
    }
    .ibox-sub {
      margin-top: 3px;
      font-size: 12.2px;
      color: var(--text-muted, #5a616a);
      word-break: break-all;
    }
    .ibox-body {
      flex: 1 1 auto;
      min-height: 0;
      overflow-y: auto;
      padding: 14px 16px;
      display: flex;
      flex-direction: column;
      gap: 12px;
      -webkit-overflow-scrolling: touch;
    }
    .ibox-banner {
      padding: 10px 12px;
      border-radius: 10px;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.14));
      font-size: 13px;
      line-height: 1.45;
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .ibox-banner--ok {
      background: rgba(5, 150, 105, 0.1);
      border-color: rgba(5, 150, 105, 0.34);
    }
    .ibox-banner--warn {
      background: rgba(217, 119, 6, 0.11);
      border-color: rgba(217, 119, 6, 0.38);
    }
    .ibox-sec-title {
      font-size: 12.2px;
      font-weight: 800;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      color: var(--text-muted, #5a616a);
      margin: 2px 0 0;
    }
    .ibox-list {
      display: flex;
      flex-direction: column;
      gap: 9px;
    }
    .ibox-item-card {
      padding: 11px 12px;
      border-radius: 10px;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.14));
      border-left: 4px solid #d97706;
      background: var(--bg-app, #f5f1e8);
      display: flex;
      flex-direction: column;
      gap: 7px;
    }
    .ibox-item-head {
      display: flex;
      align-items: baseline;
      justify-content: space-between;
      gap: 8px;
      flex-wrap: wrap;
    }
    .ibox-item-name {
      font-size: 14px;
      font-weight: 800;
      color: var(--text-main, #1f2328);
      word-break: break-word;
    }
    .ibox-item-meta {
      font-size: 11.8px;
      font-weight: 700;
      color: var(--text-muted, #5a616a);
      white-space: nowrap;
    }
    .ibox-item-reason {
      font-size: 12.6px;
      color: var(--text-muted, #5a616a);
      line-height: 1.4;
    }
    .ibox-item-controls {
      display: flex;
      flex-wrap: wrap;
      gap: 7px;
      align-items: center;
    }
    .ibox-select {
      flex: 1 1 220px;
      min-width: 0;
      min-height: 36px;
      padding: 6px 10px;
      border-radius: 8px;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.2));
      background: var(--bg-surface, #ffffff);
      color: var(--text-main, #1f2328);
      font-family: inherit;
      font-size: 13px;
      font-weight: 600;
    }
    .ibox-btn {
      min-height: 36px;
      padding: 6px 12px;
      border-radius: 8px;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.2));
      background: var(--bg-surface, #ffffff);
      color: var(--text-main, #1f2328);
      font-family: inherit;
      font-size: 12.8px;
      font-weight: 700;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 5px;
      white-space: nowrap;
    }
    .ibox-btn:disabled {
      opacity: 0.48;
      cursor: not-allowed;
    }
    .ibox-btn--primary {
      background: var(--accent, #274c77);
      border-color: var(--accent, #274c77);
      color: #ffffff;
    }
    .ibox-btn--danger {
      border-color: rgba(198, 40, 40, 0.45);
      color: #c62828;
    }
    .ibox-btn--danger-armed {
      background: #c62828;
      border-color: #c62828;
      color: #ffffff;
    }
    .ibox-moved-ul {
      margin: 0;
      padding-left: 18px;
      font-size: 12.4px;
      display: flex;
      flex-direction: column;
      gap: 3px;
      max-height: 150px;
      overflow-y: auto;
    }
    .ibox-status-grid {
      display: flex;
      flex-direction: column;
      gap: 6px;
      margin-top: 8px;
    }
    .ibox-status-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 7px 10px;
      border-radius: 8px;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.12));
      background: var(--bg-app, #f5f1e8);
      font-size: 12.4px;
    }
    .ibox-pill {
      padding: 2px 7px;
      border-radius: 999px;
      font-size: 11px;
      font-weight: 800;
      white-space: nowrap;
      flex-shrink: 0;
    }
    .ibox-pill--ok {
      background: rgba(5, 150, 105, 0.16);
      color: #059669;
    }
    .ibox-pill--miss {
      background: rgba(217, 119, 6, 0.16);
      color: #b45309;
    }
    .ibox-foot {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      flex-wrap: wrap;
      padding: 10px 16px;
      border-top: 1px solid var(--border, rgba(31, 35, 40, 0.12));
      background: var(--bg-surface, #fbf9f4);
      flex-shrink: 0;
    }
    .ibox-foot-group {
      display: inline-flex;
      align-items: center;
      gap: 7px;
      flex-wrap: wrap;
    }
  `;
  document.head.appendChild(st);
}

function notifyPostActionHooks(res, {
  onSourcesUpdated = null,
  onPeopleUpdated = null,
  onMaculaUpdated = null
} = {}) {
  if (!res || typeof res !== 'object') return;
  if (res.sourcesUpdated) {
    if (typeof onSourcesUpdated === 'function') {
      try { onSourcesUpdated(res); } catch (err) { /* noop */ }
    }
    eventBus.emit(EVENTS.SOURCES_UPDATED, {
      sources: res.sources || null,
      modules: res.modules || null,
      origin: 'download_inbox'
    });
  }
  if (res.peopleUpdated && typeof onPeopleUpdated === 'function') {
    try { onPeopleUpdated(res); } catch (err) { /* noop */ }
  }
  if (res.maculaUpdated && typeof onMaculaUpdated === 'function') {
    try { onMaculaUpdated(res); } catch (err) { /* noop */ }
  }
}

function buildMovedToastSummary(res) {
  if (!res) return '';
  const moved = Number(res.movedCount) || 0;
  const deleted = Number(res.deletedRepoFilesCount) || 0;
  const repos = Array.isArray(res.reposProcessed) ? res.reposProcessed : [];

  if (moved <= 0 && deleted <= 0) return '';

  const parts = [];
  if (moved > 0) parts.push(`${moved} item(ns) organizado(s) de EstudoBiblico/Download`);
  if (repos.length > 0) parts.push(`Clear-Bible: ${repos.join(', ')}`);
  if (deleted > 0) parts.push(`${deleted} sobra(s) de repositório apagada(s)`);
  if (res.sourcesUpdated) parts.push('módulos atualizados');
  if (res.maculaUpdated) parts.push('banco MACULA vinculado');
  if (res.peopleUpdated) parts.push('banco de Pessoas vinculado');
  return parts.join(' • ');
}

export function closeDownloadInboxModal() {
  if (typeof activeModalClose === 'function') {
    const fn = activeModalClose;
    activeModalClose = null;
    fn();
  }
}

/**
 * Abre o popup da Caixa de Entrada `EstudoBiblico/Download`.
 * Exibe os arquivos que merecem atenção do usuário (para definir destino ou excluir),
 * o resumo dos itens organizados automaticamente e o status do ecossistema Clear-Bible.
 */
export function openDownloadInboxModal({
  initialResult = null,
  manual = false,
  onSourcesUpdated = null,
  onPeopleUpdated = null,
  onMaculaUpdated = null
} = {}) {
  closeDownloadInboxModal();
  ensureInboxModalStyles();

  let currentResult = initialResult || {
    ok: true,
    inboxPath: '/storage/emulated/0/EstudoBiblico/Download',
    movedCount: 0,
    deletedRepoFilesCount: 0,
    unrecognizedCount: 0,
    reposProcessed: [],
    moved: [],
    unrecognized: [],
    destinations: []
  };

  let clearStatus = null;
  let loadingScan = false;
  let busyPath = '';
  let armedDeletePath = '';
  let armedDeleteTimer = null;
  let destroyed = false;

  const selectedDestByPath = new Map();

  function hydrateSuggestions(result) {
    const items = Array.isArray(result && result.unrecognized) ? result.unrecognized : [];
    for (const item of items) {
      if (item && item.path && !selectedDestByPath.has(item.path)) {
        selectedDestByPath.set(item.path, suggestDestinationKey(item));
      }
    }
  }

  hydrateSuggestions(currentResult);

  const backdrop = document.createElement('div');
  backdrop.id = 'download-inbox-organizer-backdrop';
  backdrop.className = 'ibox-backdrop';
  backdrop.setAttribute('role', 'dialog');
  backdrop.setAttribute('aria-modal', 'true');
  backdrop.setAttribute('aria-label', 'Atenção: Arquivos em EstudoBiblico/Download');
  backdrop.setAttribute('data-bref-skip', '1');
  backdrop.setAttribute('data-ai-no-translate', '1');

  document.body.appendChild(backdrop);

  function clearArmedDelete() {
    armedDeletePath = '';
    if (armedDeleteTimer) {
      window.clearTimeout(armedDeleteTimer);
      armedDeleteTimer = null;
    }
  }

  function closeModal({ rememberDismissed = true } = {}) {
    if (destroyed) return;
    destroyed = true;
    clearArmedDelete();
    if (rememberDismissed) {
      const rem = Array.isArray(currentResult && currentResult.unrecognized)
        ? currentResult.unrecognized
        : [];
      dismissedFingerprint = buildUnrecognizedFingerprint(rem);
    }
    window.removeEventListener('keydown', onKeyDown);
    backdrop.remove();
    if (activeModalClose === closeModal) activeModalClose = null;
  }

  function onKeyDown(ev) {
    if (ev.key === 'Escape') {
      closeModal({ rememberDismissed: true });
    }
  }

  activeModalClose = () => closeModal({ rememberDismissed: false });
  window.addEventListener('keydown', onKeyDown);

  async function loadClearBibleStatus() {
    if (!nativeBridge.isWorkspaceInboxSupported()) return;
    try {
      const st = await nativeBridge.inspectClearBibleWorkspace();
      if (!destroyed && st && st.ok) {
        clearStatus = st;
        render();
      }
    } catch (err) {
      // ignora silenciosamente
    }
  }

  async function rescanInbox() {
    if (loadingScan || destroyed) return;
    loadingScan = true;
    clearArmedDelete();
    render();
    try {
      const res = await nativeBridge.processDownloadInbox();
      if (destroyed) return;
      currentResult = res || currentResult;
      hydrateSuggestions(currentResult);
      notifyPostActionHooks(currentResult, { onSourcesUpdated, onPeopleUpdated, onMaculaUpdated });
      const msg = buildMovedToastSummary(currentResult);
      if (msg) {
        eventBus.emit(EVENTS.TOAST, msg);
      } else if (manual && (!currentResult.unrecognized || !currentResult.unrecognized.length)) {
        eventBus.emit(EVENTS.TOAST, 'Nenhum arquivo pendente em EstudoBiblico/Download.');
      }
      await loadClearBibleStatus();
    } catch (err) {
      eventBus.emit(EVENTS.TOAST, `Erro ao verificar Download: ${(err && err.message) || err}`);
    } finally {
      if (!destroyed) {
        loadingScan = false;
        render();
      }
    }
  }

  async function handleMoveItem(itemPath) {
    const destKey = selectedDestByPath.get(itemPath) || '';
    if (!destKey) {
      eventBus.emit(EVENTS.TOAST, 'Selecione primeiro a pasta de destino para este arquivo.');
      return;
    }
    busyPath = itemPath;
    clearArmedDelete();
    render();

    try {
      const res = await nativeBridge.moveDownloadInboxItem(itemPath, destKey);
      if (destroyed) return;

      const list = Array.isArray(currentResult.unrecognized) ? currentResult.unrecognized : [];
      currentResult.unrecognized = list.filter((x) => x.path !== itemPath);
      currentResult.unrecognizedCount = currentResult.unrecognized.length;
      currentResult.moved = Array.isArray(currentResult.moved) ? currentResult.moved.slice() : [];
      currentResult.moved.push({
        name: res.name,
        fromPath: res.fromPath,
        toPath: res.toPath,
        destinationKey: res.destinationKey,
        destinationLabel: res.destinationLabel,
        category: 'Movido manualmente'
      });
      currentResult.movedCount = currentResult.moved.length;
      selectedDestByPath.delete(itemPath);

      notifyPostActionHooks(res, { onSourcesUpdated, onPeopleUpdated, onMaculaUpdated });
      eventBus.emit(EVENTS.TOAST, `"${res.name}" movido para ${res.destinationLabel}.`);
      loadClearBibleStatus();

      if (!manual && currentResult.unrecognized.length === 0) {
        dismissedFingerprint = '';
        closeModal({ rememberDismissed: false });
        return;
      }
    } catch (err) {
      eventBus.emit(EVENTS.TOAST, (err && err.message) || 'Falha ao mover arquivo.');
    } finally {
      if (!destroyed) {
        busyPath = '';
        render();
      }
    }
  }

  async function handleDeleteItem(itemPath, itemName) {
    if (armedDeletePath !== itemPath) {
      clearArmedDelete();
      armedDeletePath = itemPath;
      armedDeleteTimer = window.setTimeout(() => {
        if (!destroyed && armedDeletePath === itemPath) {
          armedDeletePath = '';
          render();
        }
      }, DELETE_ARM_TIMEOUT_MS);
      render();
      return;
    }

    clearArmedDelete();
    busyPath = itemPath;
    render();

    try {
      await nativeBridge.deleteDownloadInboxItem(itemPath);
      if (destroyed) return;

      const list = Array.isArray(currentResult.unrecognized) ? currentResult.unrecognized : [];
      currentResult.unrecognized = list.filter((x) => x.path !== itemPath);
      currentResult.unrecognizedCount = currentResult.unrecognized.length;
      selectedDestByPath.delete(itemPath);

      eventBus.emit(EVENTS.TOAST, `"${itemName}" excluído de EstudoBiblico/Download.`);

      if (!manual && currentResult.unrecognized.length === 0) {
        dismissedFingerprint = '';
        closeModal({ rememberDismissed: false });
        return;
      }
    } catch (err) {
      eventBus.emit(EVENTS.TOAST, (err && err.message) || 'Falha ao excluir arquivo.');
    } finally {
      if (!destroyed) {
        busyPath = '';
        render();
      }
    }
  }

  function buildClearStatusSectionHtml() {
    if (!clearStatus || !Array.isArray(clearStatus.items) || !clearStatus.items.length) {
      return '';
    }
    const foundEss = Number(clearStatus.foundEssentialCount) || 0;
    const totalEss = Number(clearStatus.totalEssentialCount) || 0;
    const dbReady = Boolean(clearStatus.maculaDbExists);

    return `
      <details style="border-top:1px solid var(--border);padding-top:10px;" ${manual ? 'open' : ''}>
        <summary style="font-size:13px;font-weight:800;color:var(--accent);cursor:pointer;list-style:none;">
          Status Clear-Bible (${foundEss}/${totalEss} essenciais) &amp; Banco MACULA (${dbReady ? 'Pronto' : 'Pendente'}) &#9662;
        </summary>
        <div class="ibox-status-grid">
          <div class="ibox-status-row">
            <div>
              <strong>Banco SQLite Unificado (macula_bible.db)</strong>
              <div style="font-size:11.5px;color:var(--text-muted);">EstudoBiblico/Bancos/MACULA/</div>
            </div>
            <span class="ibox-pill ${dbReady ? 'ibox-pill--ok' : 'ibox-pill--miss'}">
              ${dbReady ? `OK (${formatFileSize(clearStatus.maculaDbSizeBytes)})` : 'Aguardando'}
            </span>
          </div>
          ${clearStatus.items.map((it) => `
            <div class="ibox-status-row">
              <div style="min-width:0;">
                <div style="font-weight:700;">${escapeHtml(it.label)}${it.required ? '' : ' <span style="font-weight:500;color:var(--text-muted);">(Opcional / Onda 3)</span>'}</div>
                <div style="font-size:11.4px;color:var(--text-muted);">${escapeHtml(it.expectedRelPath || '')}</div>
              </div>
              <span class="ibox-pill ${it.exists ? 'ibox-pill--ok' : 'ibox-pill--miss'}">
                ${it.exists
                  ? (it.kind === 'directory' ? `OK (${it.entriesCount || 0} arq.)` : `OK (${formatFileSize(it.sizeBytes)})`)
                  : 'Faltando'}
              </span>
            </div>
          `).join('')}
        </div>
      </details>
    `;
  }

  function render() {
    if (destroyed) return;

    const unrecognized = Array.isArray(currentResult && currentResult.unrecognized)
      ? currentResult.unrecognized
      : [];
    const moved = Array.isArray(currentResult && currentResult.moved)
      ? currentResult.moved
      : [];
    const destinations = Array.isArray(currentResult && currentResult.destinations)
      ? currentResult.destinations
      : [];
    const deletedCount = Number(currentResult && currentResult.deletedRepoFilesCount) || 0;
    const inboxPath = String((currentResult && currentResult.inboxPath) || '/storage/emulated/0/EstudoBiblico/Download');

    const titleText = unrecognized.length > 0
      ? `Atenção: ${unrecognized.length} arquivo(s) em Download`
      : 'Pasta EstudoBiblico/Download organizada';

    backdrop.innerHTML = `
      <div class="ibox-sheet">
        <div class="ibox-head">
          <div style="min-width:0;">
            <h2 class="ibox-title">${escapeHtml(titleText)}</h2>
            <div class="ibox-sub">${escapeHtml(inboxPath)}</div>
          </div>
          <button type="button" class="ibox-btn" id="ibox-btn-close-x" aria-label="Fechar">&times;</button>
        </div>

        <div class="ibox-body">
          ${moved.length > 0 || deletedCount > 0 ? `
            <div class="ibox-banner ibox-banner--ok">
              <strong>Organização automática concluída:</strong>
              <div>
                ${moved.length > 0 ? `${moved.length} item(ns) movido(s) automaticamente para o destino correto.` : ''}
                ${deletedCount > 0 ? ` ${deletedCount} arquivo(s) desnecessário(s) dos repositórios GitHub removido(s).` : ''}
              </div>
              ${moved.length > 0 ? `
                <details>
                  <summary style="font-size:12.4px;font-weight:700;cursor:pointer;">Ver itens movidos (${moved.length})</summary>
                  <ul class="ibox-moved-ul" style="margin-top:6px;">
                    ${moved.map((m) => `
                      <li><strong>${escapeHtml(m.name)}</strong> &rarr; ${escapeHtml(m.destinationLabel || m.destinationKey)}</li>
                    `).join('')}
                  </ul>
                </details>
              ` : ''}
            </div>
          ` : ''}

          ${unrecognized.length > 0 ? `
            <div class="ibox-banner ibox-banner--warn">
              <strong>Estes arquivos merecem sua atenção:</strong>
              <span>O aplicativo não apagou nenhum arquivo desconhecido. Escolha em qual pasta deseja guardar cada item ou exclua manualmente.</span>
            </div>

            <div class="ibox-sec-title">Pendentes de definição (${unrecognized.length})</div>
            <div class="ibox-list">
              ${unrecognized.map((item, idx) => {
                const chosen = selectedDestByPath.get(item.path) || '';
                const isBusy = busyPath === item.path;
                const isArmed = armedDeletePath === item.path;
                return `
                  <article class="ibox-item-card" data-ibox-idx="${idx}">
                    <div class="ibox-item-head">
                      <span class="ibox-item-name">${escapeHtml(item.name)}</span>
                      <span class="ibox-item-meta">${escapeHtml(formatFileSize(item.sizeBytes))}</span>
                    </div>
                    ${item.relativePath && item.relativePath !== item.name ? `
                      <div style="font-size:11.6px;color:var(--text-muted);">Download/${escapeHtml(item.relativePath)}</div>
                    ` : ''}
                    <div class="ibox-item-reason">${escapeHtml(item.reason || 'Formato não reconhecido automaticamente.')}</div>
                    <div class="ibox-item-controls">
                      <select class="ibox-select" data-ibox-dest-idx="${idx}" ${isBusy ? 'disabled' : ''} aria-label="Pasta de destino para ${escapeHtml(item.name)}">
                        <option value="" ${!chosen ? 'selected' : ''}>— Escolher pasta de destino —</option>
                        ${destinations.map((d) => `
                          <option value="${escapeHtml(d.key)}" ${d.key === chosen ? 'selected' : ''}>${escapeHtml(d.label)}</option>
                        `).join('')}
                      </select>
                      <button
                        type="button"
                        class="ibox-btn ibox-btn--primary"
                        data-ibox-move-idx="${idx}"
                        ${(!chosen || isBusy) ? 'disabled' : ''}
                      >${isBusy ? 'Movendo...' : 'Mover'}</button>
                      <button
                        type="button"
                        class="ibox-btn ${isArmed ? 'ibox-btn--danger-armed' : 'ibox-btn--danger'}"
                        data-ibox-del-idx="${idx}"
                        ${isBusy ? 'disabled' : ''}
                      >${isArmed ? 'Confirmar exclusão?' : 'Excluir'}</button>
                    </div>
                  </article>
                `;
              }).join('')}
            </div>
          ` : `
            <div class="ibox-banner ibox-banner--ok">
              <strong>Nenhum arquivo pendente em EstudoBiblico/Download.</strong>
              <span>Solte arquivos de módulos, bancos de dados, PDFs, EPUBs, backups ou pastas extraídas do GitHub (<code>-main</code>) nesta pasta e o aplicativo organizará tudo automaticamente.</span>
            </div>
          `}

          ${buildClearStatusSectionHtml()}
        </div>

        <div class="ibox-foot">
          <div class="ibox-foot-group">
            <button type="button" class="ibox-btn" id="ibox-btn-open-folder">Abrir pasta Download</button>
            <button type="button" class="ibox-btn" id="ibox-btn-rescan" ${loadingScan ? 'disabled' : ''}>
              ${renderUiIcon('refresh', { size: 14 })}
              <span>${loadingScan ? 'Verificando...' : 'Reescanear'}</span>
            </button>
          </div>
          <button type="button" class="ibox-btn ibox-btn--primary" id="ibox-btn-done">
            ${unrecognized.length > 0 ? 'Decidir depois' : 'Fechar'}
          </button>
        </div>
      </div>
    `;

    backdrop.onclick = (ev) => {
      if (ev.target === backdrop) closeModal({ rememberDismissed: true });
    };

    backdrop.querySelector('#ibox-btn-close-x')?.addEventListener('click', () => closeModal({ rememberDismissed: true }));
    backdrop.querySelector('#ibox-btn-done')?.addEventListener('click', () => closeModal({ rememberDismissed: true }));
    backdrop.querySelector('#ibox-btn-rescan')?.addEventListener('click', rescanInbox);

    backdrop.querySelector('#ibox-btn-open-folder')?.addEventListener('click', async () => {
      try {
        const openRes = await nativeBridge.openWorkspaceFolder('downloadInbox');
        if (!openRes || !openRes.opened) {
          eventBus.emit(EVENTS.TOAST, `Pasta: ${inboxPath}`);
        }
      } catch (err) {
        eventBus.emit(EVENTS.TOAST, `Pasta: ${inboxPath}`);
      }
    });

    backdrop.querySelectorAll('[data-ibox-dest-idx]').forEach((sel) => {
      sel.addEventListener('change', () => {
        const idx = Number(sel.getAttribute('data-ibox-dest-idx'));
        const item = unrecognized[idx];
        if (!item) return;
        selectedDestByPath.set(item.path, sel.value || '');
        const moveBtn = backdrop.querySelector(`[data-ibox-move-idx="${idx}"]`);
        if (moveBtn) moveBtn.disabled = !sel.value;
      });
    });

    backdrop.querySelectorAll('[data-ibox-move-idx]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.getAttribute('data-ibox-move-idx'));
        const item = unrecognized[idx];
        if (item) handleMoveItem(item.path);
      });
    });

    backdrop.querySelectorAll('[data-ibox-del-idx]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.getAttribute('data-ibox-del-idx'));
        const item = unrecognized[idx];
        if (item) handleDeleteItem(item.path, item.name);
      });
    });
  }

  render();
  loadClearBibleStatus();
}

/**
 * Executa a criação/verificação das pastas `EstudoBiblico/` e a organização da pasta
 * `EstudoBiblico/Download/`. Se houver arquivos não reconhecidos, abre o popup de atenção.
 */
export async function runDownloadInboxCheck({
  manual = false,
  onSourcesUpdated = null,
  onPeopleUpdated = null,
  onMaculaUpdated = null
} = {}) {
  if (!nativeBridge.isWorkspaceInboxSupported()) {
    if (manual) {
      eventBus.emit(EVENTS.TOAST, 'A organização automática de EstudoBiblico/Download está disponível no APK Android atualizado.');
    }
    return null;
  }

  if (scanInFlight) return scanInFlight;

  const now = Date.now();
  if (!manual && (now - lastAutoScanAt) < AUTO_SCAN_MIN_INTERVAL_MS) {
    return null;
  }
  lastAutoScanAt = now;

  scanInFlight = (async () => {
    try {
      const perm = await nativeBridge.checkStoragePermission().catch(() => ({ granted: false }));
      if (!perm || !perm.granted) {
        if (manual) {
          eventBus.emit(EVENTS.TOAST, 'Conceda a permissão de acesso aos arquivos em Configurações → Fontes para criar e organizar EstudoBiblico/Download.');
        }
        return null;
      }

      await nativeBridge.ensureWorkspaceFolders().catch(() => null);
      const res = await nativeBridge.processDownloadInbox();
      if (!res || res.permissionRequired) return res;

      notifyPostActionHooks(res, { onSourcesUpdated, onPeopleUpdated, onMaculaUpdated });

      const movedMsg = buildMovedToastSummary(res);
      const unrecognized = Array.isArray(res.unrecognized) ? res.unrecognized : [];
      const fp = buildUnrecognizedFingerprint(unrecognized);

      if (unrecognized.length === 0) {
        dismissedFingerprint = '';
      }

      if (movedMsg) {
        eventBus.emit(EVENTS.TOAST, movedMsg);
      }

      if (manual) {
        openDownloadInboxModal({
          initialResult: res,
          manual: true,
          onSourcesUpdated,
          onPeopleUpdated,
          onMaculaUpdated
        });
      } else if (unrecognized.length > 0 && fp !== dismissedFingerprint) {
        openDownloadInboxModal({
          initialResult: res,
          manual: false,
          onSourcesUpdated,
          onPeopleUpdated,
          onMaculaUpdated
        });
      }

      return res;
    } catch (err) {
      appLogger.warn('INBOX', 'Falha na verificação automática de EstudoBiblico/Download', err);
      if (manual) {
        eventBus.emit(EVENTS.TOAST, `Erro ao organizar EstudoBiblico/Download: ${(err && err.message) || err}`);
      }
      return null;
    } finally {
      scanInFlight = null;
    }
  })();

  return scanInFlight;
}

/**
 * Instala a varredura automática ao iniciar o aplicativo e sempre que o usuário retornar
 * ao app após usar o gerenciador de arquivos ou extrair ZIPs em `EstudoBiblico/Download/`.
 */
export function setupDownloadInboxAutoSync({
  onSourcesUpdated = null,
  onPeopleUpdated = null,
  onMaculaUpdated = null
} = {}) {
  if (autoSyncInstalled) return;
  autoSyncInstalled = true;

  const trigger = () => {
    runDownloadInboxCheck({
      manual: false,
      onSourcesUpdated,
      onPeopleUpdated,
      onMaculaUpdated
    }).catch(() => {});
  };

  // Primeira verificação logo após a inicialização do app
  window.setTimeout(trigger, 900);

  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        trigger();
      }
    });
  }

  window.addEventListener('focus', () => {
    trigger();
  });
}

// FIM inbox-organizer-modal.js

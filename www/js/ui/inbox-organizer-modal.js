/**
 * Popup interativo e controlador automático da caixa de entrada pública:
 * `/storage/emulated/0/EstudoBiblico/Download` (v2.1 — Agrupamento + IA em Lote + Execução Nativa em Massa).
 * - Varre automaticamente a pasta ao iniciar o app e ao retornar do gerenciador de arquivos.
 * - Agrupa arquivos pendentes por (subpasta + extensão) com paginação para suportar milhares de itens.
 * - Permite delegar a decisão de todos os grupos pendentes à IA Gemini em lote (até 150 grupos por
 *   requisição), revisar/ajustar qualquer grupo e aplicar tudo de uma vez via `applyDownloadInboxBatch`.
 * - Mantém o painel de conferência dos arquivos do Texto Original e o status do banco `macula_bible.db`.
 */

import { nativeBridge } from '../bridge/native-bridge.js';
import { eventBus, EVENTS } from '../core/events.js';
import { appLogger } from '../core/logger.js';
import {
  buildAutoLoadSentinelHtml,
  bindAutoLoadSentinel
} from '../core/auto-load-more.js';
import { hasGeminiApiKey } from '../ai/gemini-config.js';
import {
  MAX_GROUPS_PER_AI_REQUEST,
  buildInboxFileGroups,
  classifyInboxWithGeminiBatch
} from '../ai/inbox-ai-classifier.js';
import { renderUiIcon } from './ui-icons.js';
import { userErrorMessage } from '../core/user-facing-error.js';
import { recordModulesFromDownload } from '../formats/drive-module-updates.js';

const AUTO_SCAN_MIN_INTERVAL_MS = 2500;
const CONFIRM_ARM_TIMEOUT_MS = 6000;
const GROUPS_PAGE_SIZE = 40;
const NATIVE_BATCH_CHUNK_SIZE = 800;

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

function formatDestinationLabel(destKey, fallbackLabel = '') {
  if (destKey === 'maculaDbDir') return 'Bancos → Texto Original (AT + NT)';
  return String(fallbackLabel || destKey || '');
}

function buildUnrecognizedFingerprint(list) {
  if (!Array.isArray(list) || !list.length) return '';
  const sample = list.slice(0, 60).map((u) => `${String(u.path || '')}|${Number(u.sizeBytes) || 0}`).sort().join('||');
  return `${list.length}::${sample}`;
}

function suggestDestinationKeyForGroup(grp) {
  if (!grp || !Array.isArray(grp.items) || !grp.items.length) return '';
  const ext = String(grp.extension || '').toLowerCase();
  if (ext === '.zip' || ext === '.rar' || ext === '.7z') return '';

  const folderLow = String(grp.folder || '').toLowerCase();
  const sampleLow = String(grp.samples && grp.samples[0] ? grp.samples[0] : '').toLowerCase();
  const combined = `${folderLow}/${sampleLow}`;

  if (combined.includes('macula-hebrew')) return 'clearMaculaHebrew';
  if (combined.includes('macula-greek')) return 'clearMaculaGreek';
  if (combined.includes('conditional')) return 'clearNtConditionals';
  if (combined.includes('speaker') || combined.includes('quotation')) return 'clearSpeakerQuotations';
  if (sampleLow.includes('macula') && (ext === '.db' || ext === '.sqlite' || ext === '.sqlite3')) return 'maculaDbDir';
  if ((sampleLow.includes('people') || sampleLow.includes('pessoa')) && (ext === '.mybible' || ext === '.db' || ext === '.sqlite')) return 'peopleDbDir';
  if (sampleLow.includes('backup') && ext === '.json') return 'backups';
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
      background: rgba(12, 16, 22, 0.58);
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 10px;
      font-family: var(--font-ui, system-ui, -apple-system, sans-serif);
    }
    .ibox-sheet {
      width: min(720px, 100%);
      max-height: min(90dvh, 820px);
      display: flex;
      flex-direction: column;
      overflow: hidden;
      border-radius: var(--v3-radius-card, 12px);
      border: 1px solid var(--border, rgba(31, 35, 40, 0.18));
      background: var(--bg-elevated, var(--bg-surface, #fbf9f4));
      color: var(--text-main, #1f2328);
      box-shadow: 0 20px 54px rgba(0, 0, 0, 0.44);
    }
    .ibox-head {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: 10px;
      padding: 13px 16px 11px;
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
      font-size: 12.1px;
      color: var(--text-muted, #5a616a);
      word-break: break-all;
    }
    .ibox-body {
      flex: 1 1 auto;
      min-height: 0;
      overflow-y: auto;
      padding: 13px 16px;
      display: flex;
      flex-direction: column;
      gap: 11px;
      -webkit-overflow-scrolling: touch;
    }
    .ibox-banner {
      padding: 10px 12px;
      border-radius: 10px;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.14));
      font-size: 12.9px;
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
    .ibox-banner--ai {
      background: var(--accent-soft, rgba(39, 76, 119, 0.1));
      border-color: var(--accent, #274c77);
    }
    .ibox-ai-bar {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 10px 12px;
      border-radius: 10px;
      border: 1px solid var(--accent, #274c77);
      background: var(--bg-surface, #fbf9f4);
    }
    .ibox-filter-row {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
    }
    .ibox-seg-row {
      display: inline-flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 5px;
    }
    .ibox-chip {
      min-height: 29px;
      padding: 3px 10px;
      border-radius: 999px;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.18));
      background: var(--bg-app, #f5f1e8);
      color: var(--text-main, #1f2328);
      font-family: inherit;
      font-size: 11.8px;
      font-weight: 700;
      cursor: pointer;
      white-space: nowrap;
    }
    .ibox-chip.is-active {
      background: var(--accent, #274c77);
      border-color: var(--accent, #274c77);
      color: #ffffff;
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
    .ibox-item-card--move {
      border-left-color: #059669;
    }
    .ibox-item-card--delete {
      border-left-color: #c62828;
    }
    .ibox-item-card--keep {
      border-left-color: #64748b;
    }
    .ibox-item-head {
      display: flex;
      align-items: baseline;
      justify-content: space-between;
      gap: 8px;
      flex-wrap: wrap;
    }
    .ibox-item-name {
      font-size: 13.8px;
      font-weight: 800;
      color: var(--text-main, #1f2328);
      word-break: break-word;
    }
    .ibox-item-meta {
      font-size: 11.6px;
      font-weight: 700;
      color: var(--text-muted, #5a616a);
      white-space: nowrap;
    }
    .ibox-item-samples {
      font-size: 11.6px;
      color: var(--text-muted, #5a616a);
      word-break: break-word;
    }
    .ibox-item-reason {
      font-size: 12.2px;
      color: var(--text-main, #1f2328);
      line-height: 1.4;
    }
    .ibox-item-controls {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
      align-items: center;
    }
    .ibox-select {
      flex: 1 1 200px;
      min-width: 0;
      min-height: 35px;
      padding: 5px 9px;
      border-radius: 8px;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.2));
      background: var(--bg-surface, #ffffff);
      color: var(--text-main, #1f2328);
      font-family: inherit;
      font-size: 12.6px;
      font-weight: 600;
    }
    .ibox-btn {
      min-height: 35px;
      padding: 5px 11px;
      border-radius: 8px;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.2));
      background: var(--bg-surface, #ffffff);
      color: var(--text-main, #1f2328);
      font-family: inherit;
      font-size: 12.5px;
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
    .ibox-btn--ok {
      background: #059669;
      border-color: #059669;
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
      font-size: 12.3px;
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
      font-size: 12.3px;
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
    .ibox-pill--del {
      background: rgba(198, 40, 40, 0.15);
      color: #c62828;
    }
    .ibox-pill--keep {
      background: rgba(100, 116, 139, 0.16);
      color: #475569;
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
  // Módulo registrado vindo de EstudoBiblico/Download entra na fila
  // de envio ao Drive (Fabio, 25/12/2026): sobe sozinho para
  // Módulos criados se lá não tiver ou estiver mais velho, para o
  // outro aparelho baixar. O que baixou do Drive não sobe de volta.
  try { recordModulesFromDownload(res.moved); } catch (err) { /* fila é retomada */ }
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
  const orgErrors = Array.isArray(res.organizeErrors) ? res.organizeErrors : [];

  // Falha de organização/registro aparece mesmo sem nada movido
  // (Fabio, 22/12/2026): antes, moved=0 engolia organizeErrors e
  // applicationsRejected e o registro falhava em silêncio.
  if (moved <= 0 && deleted <= 0 && !orgErrors.length
      && !res.applicationsRejected) return '';

  const parts = [];
  if (moved > 0) parts.push(`${moved} item(ns) organizado(s) de EstudoBiblico/Download`);
  if (repos.length > 0) parts.push(`Texto Original: ${repos.join(', ')}`);
  if (deleted > 0) parts.push(`${deleted} ${Number(deleted)===1?'sobra':'sobras'} removida(s) automaticamente`);
  // Sucesso só com contagem real do registro (18/12/2026): nada de
  // "módulos atualizados" com 0 .ebapp registrados.
  const appsRegistered = Number(res.applicationsRegistered) || 0;
  if (appsRegistered > 0) parts.push(`${appsRegistered} ${Number(appsRegistered)===1?'módulo':'módulos'} de Aplicações registrado(s)`);
  else if (res.sourcesUpdated) parts.push('fontes de módulos atualizadas');
  if (res.applicationsRejected) parts.push(`não registrado(s): ${res.applicationsRejected}`);
  if (orgErrors.length) {
    parts.push(`${orgErrors.length} ${Number(orgErrors.length)===1?'falha':'falhas'} ao organizar: ${orgErrors[0]}`
      + (orgErrors.length > 1 ? ` (e mais ${orgErrors.length - 1})` : ''));
  }
  if (res.maculaUpdated) parts.push('base do Texto Original vinculada');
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
 * Agrupa arquivos por (subpasta + extensão), permite classificar tudo em lote pela IA Gemini
 * e aplicar todas as movimentações/exclusões de uma vez.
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
    unrecognizedTruncated: false,
    reposProcessed: [],
    moved: [],
    unrecognized: [],
    destinations: []
  };

  let groups = [];
  const decisionByGroupId = new Map();

  let clearStatus = null;
  let filterMode = 'all'; // 'all' | 'move' | 'delete' | 'keep'
  let visibleGroupLimit = GROUPS_PAGE_SIZE;

  let loadingScan = false;
  let aiBusy = false;
  let aiProgressText = '';
  let aiSummaryText = '';
  let aiErrorText = '';
  let aiAbort = null;

  let batchBusy = false;
  let batchProgressText = '';
  let armedApplyAll = false;
  let armedApplyTimer = null;
  let armedSingleGroupId = '';
  let armedSingleTimer = null;
  let destroyed = false;

  function rebuildGroupsFromResult() {
    const unrecognized = Array.isArray(currentResult && currentResult.unrecognized)
      ? currentResult.unrecognized
      : [];
    groups = buildInboxFileGroups(unrecognized);
    decisionByGroupId.clear();

    for (const grp of groups) {
      const suggestedDest = suggestDestinationKeyForGroup(grp);
      decisionByGroupId.set(grp.groupId, {
        action: 'keep',
        destinationKey: suggestedDest,
        reason: (grp.items[0] && grp.items[0].reason) || 'Formato não reconhecido automaticamente.',
        source: 'local'
      });
    }
    visibleGroupLimit = GROUPS_PAGE_SIZE;
    filterMode = 'all';
    clearArmedTimers();
  }

  function clearArmedTimers() {
    armedApplyAll = false;
    armedSingleGroupId = '';
    if (armedApplyTimer) {
      window.clearTimeout(armedApplyTimer);
      armedApplyTimer = null;
    }
    if (armedSingleTimer) {
      window.clearTimeout(armedSingleTimer);
      armedSingleTimer = null;
    }
  }

  function computeDecisionCounts() {
    let moveGroups = 0;
    let moveFiles = 0;
    let deleteGroups = 0;
    let deleteFiles = 0;
    let keepGroups = 0;
    let keepFiles = 0;

    for (const grp of groups) {
      const dec = decisionByGroupId.get(grp.groupId) || { action: 'keep', destinationKey: '' };
      if (dec.action === 'move' && dec.destinationKey) {
        moveGroups++;
        moveFiles += grp.count;
      } else if (dec.action === 'delete') {
        deleteGroups++;
        deleteFiles += grp.count;
      } else {
        keepGroups++;
        keepFiles += grp.count;
      }
    }

    return {
      moveGroups,
      moveFiles,
      deleteGroups,
      deleteFiles,
      keepGroups,
      keepFiles,
      actionableFiles: moveFiles + deleteFiles
    };
  }

  rebuildGroupsFromResult();

  const backdrop = document.createElement('div');
  backdrop.id = 'download-inbox-organizer-backdrop';
  backdrop.className = 'ibox-backdrop';
  backdrop.setAttribute('role', 'dialog');
  backdrop.setAttribute('aria-modal', 'true');
  backdrop.setAttribute('aria-label', 'Organizador de EstudoBiblico/Download');
  backdrop.setAttribute('data-bref-skip', '1');
  backdrop.setAttribute('data-ai-no-translate', '1');
  document.body.appendChild(backdrop);

  function closeModal({ rememberDismissed = true } = {}) {
    if (destroyed) return;
    destroyed = true;
    clearArmedTimers();
    if (aiAbort) {
      try { aiAbort.abort(); } catch (err) { /* noop */ }
      aiAbort = null;
    }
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

  async function rescanInbox({ silentToast = false } = {}) {
    if (loadingScan || destroyed) return;
    loadingScan = true;
    clearArmedTimers();
    render();
    try {
      const res = await nativeBridge.processDownloadInbox();
      if (destroyed) return;
      currentResult = res || currentResult;
      aiSummaryText = '';
      aiErrorText = '';
      rebuildGroupsFromResult();
      notifyPostActionHooks(currentResult, { onSourcesUpdated, onPeopleUpdated, onMaculaUpdated });
      if (!silentToast) {
        const msg = buildMovedToastSummary(currentResult);
        if (msg) {
          eventBus.emit(EVENTS.TOAST, msg);
        } else if (manual && (!currentResult.unrecognized || !currentResult.unrecognized.length)) {
          eventBus.emit(EVENTS.TOAST, 'Nenhum arquivo pendente em EstudoBiblico/Download.');
        }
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

  async function runAiBatchClassification() {
    if (aiBusy || batchBusy || !groups.length || destroyed) return;
    if (!hasGeminiApiKey()) {
      aiErrorText = 'Configure sua chave gratuita da API Gemini em Configurações → Assistente IA para classificar tudo em lote.';
      render();
      return;
    }

    clearArmedTimers();
    aiBusy = true;
    aiErrorText = '';
    aiSummaryText = '';
    const estReqs = Math.max(1, Math.ceil(groups.length / MAX_GROUPS_PER_AI_REQUEST));
    aiProgressText = `Enviando ${groups.length} ${Number(groups.length)===1?'grupo':'grupos'} em ${estReqs} requisição(ões) para a IA...`;
    aiAbort = new AbortController();
    render();

    try {
      const res = await classifyInboxWithGeminiBatch({
        unrecognized: currentResult.unrecognized || [],
        destinations: currentResult.destinations || [],
        signal: aiAbort.signal,
        onProgress: (p) => {
          if (destroyed) return;
          aiProgressText = `Consultando IA (lote ${p.batchIndex}/${p.totalBatches} • ${p.groupsInBatch} grupos nesta requisição)...`;
          render();
        }
      });
      if (destroyed) return;

      groups = res.groups;
      decisionByGroupId.clear();
      for (const grp of groups) {
        const dec = res.decisionsByGroupId.get(grp.groupId) || {
          action: 'keep',
          destinationKey: '',
          reason: 'Mantido por segurança.'
        };
        decisionByGroupId.set(grp.groupId, {
          action: dec.action,
          destinationKey: dec.destinationKey || '',
          reason: dec.reason || '',
          source: 'ai'
        });
      }

      aiSummaryText =
        `IA (${res.modelId || 'Gemini'}) analisou ${res.counts.totalFiles} ${Number(res.counts.totalFiles)===1?'arquivo':'arquivos'} em ${res.requestsUsed} requisição(ões): ` +
        `${res.counts.move} para mover • ${res.counts.delete} para excluir • ${res.counts.keep} para manter. ` +
        `Revise se desejar e toque em "Aplicar decisões".`;
      eventBus.emit(EVENTS.TOAST, `IA concluiu em ${res.requestsUsed} requisição(ões).`);
    } catch (err) {
      if (destroyed) return;
      aiErrorText = (err && err.code === 'ABORTED')
        ? 'Classificação pela IA cancelada.'
        : ((err && err.message) || 'Falha ao consultar a IA em lote.');
    } finally {
      if (!destroyed) {
        aiBusy = false;
        aiProgressText = '';
        aiAbort = null;
        render();
      }
    }
  }

  async function executeActionsList(actions) {
    if (!Array.isArray(actions) || !actions.length) {
      return { movedCount: 0, deletedCount: 0, failedCount: 0 };
    }

    let totalMoved = 0;
    let totalDeleted = 0;
    let totalFailed = 0;
    let mergedHooks = {
      sourcesUpdated: false, peopleUpdated: false, maculaUpdated: false, moved: []
    };

    if (nativeBridge.isWorkspaceBatchSupported()) {
      const totalChunks = Math.ceil(actions.length / NATIVE_BATCH_CHUNK_SIZE);
      for (let i = 0; i < totalChunks; i++) {
        if (destroyed) break;
        const slice = actions.slice(i * NATIVE_BATCH_CHUNK_SIZE, (i + 1) * NATIVE_BATCH_CHUNK_SIZE);
        batchProgressText = totalChunks > 1
          ? `Aplicando lote ${i + 1}/${totalChunks} (${slice.length} arquivos)...`
          : `Aplicando ${slice.length} ${Number(slice.length)===1?'arquivo':'arquivos'} no armazenamento...`;
        render();

        const res = await nativeBridge.applyDownloadInboxBatch(slice);
        if (res) {
          totalMoved += Number(res.movedCount) || 0;
          totalDeleted += Number(res.deletedCount) || 0;
          totalFailed += Number(res.failedCount) || 0;
          if (res.sourcesUpdated) {
            mergedHooks.sourcesUpdated = true;
            mergedHooks.sources = res.sources || mergedHooks.sources;
            mergedHooks.modules = res.modules || mergedHooks.modules;
          }
          if (res.peopleUpdated) mergedHooks.peopleUpdated = true;
          if (res.maculaUpdated) mergedHooks.maculaUpdated = true;
          if (Array.isArray(res.moved)) mergedHooks.moved.push(...res.moved);
        }
      }
    } else {
      // Fallback para APK anterior sem applyDownloadInboxBatch
      for (let i = 0; i < actions.length; i++) {
        if (destroyed) break;
        const act = actions[i];
        if (i % 10 === 0) {
          batchProgressText = `Processando ${i + 1}/${actions.length}...`;
          render();
        }
        try {
          if (act.action === 'move' && act.destinationKey) {
            const r = await nativeBridge.moveDownloadInboxItem(act.path, act.destinationKey);
            totalMoved++;
            if (r && r.name && r.toPath) mergedHooks.moved.push(r);
            if (r && r.sourcesUpdated) mergedHooks.sourcesUpdated = true;
            if (r && r.peopleUpdated) mergedHooks.peopleUpdated = true;
            if (r && r.maculaUpdated) mergedHooks.maculaUpdated = true;
          } else if (act.action === 'delete') {
            await nativeBridge.deleteDownloadInboxItem(act.path);
            totalDeleted++;
          }
        } catch (err) {
          totalFailed++;
        }
      }
    }

    notifyPostActionHooks(mergedHooks, { onSourcesUpdated, onPeopleUpdated, onMaculaUpdated });
    return { movedCount: totalMoved, deletedCount: totalDeleted, failedCount: totalFailed };
  }

  async function handleApplyAllDecisions() {
    if (batchBusy || aiBusy || destroyed) return;
    const counts = computeDecisionCounts();
    if (counts.actionableFiles <= 0) {
      eventBus.emit(EVENTS.TOAST, 'Nenhuma ação de Mover ou Excluir definida. Use a IA em lote ou escolha os destinos.');
      return;
    }

    // Confirmação em 2 toques sempre que o lote incluir exclusões
    if (counts.deleteFiles > 0 && !armedApplyAll) {
      clearArmedTimers();
      armedApplyAll = true;
      armedApplyTimer = window.setTimeout(() => {
        if (!destroyed && armedApplyAll) {
          armedApplyAll = false;
          render();
        }
      }, CONFIRM_ARM_TIMEOUT_MS);
      render();
      return;
    }

    clearArmedTimers();
    const actions = [];
    for (const grp of groups) {
      const dec = decisionByGroupId.get(grp.groupId);
      if (!dec) continue;
      if (dec.action === 'move' && dec.destinationKey) {
        for (const it of grp.items) {
          actions.push({ path: it.path, action: 'move', destinationKey: dec.destinationKey });
        }
      } else if (dec.action === 'delete') {
        for (const it of grp.items) {
          actions.push({ path: it.path, action: 'delete' });
        }
      }
    }

    batchBusy = true;
    batchProgressText = `Aplicando ${actions.length} ação(ões)...`;
    render();

    try {
      const summary = await executeActionsList(actions);
      if (destroyed) return;

      const parts = [];
      if (summary.movedCount > 0) parts.push(`${summary.movedCount} ${Number(summary.movedCount)===1?'movido':'movidos'}`);
      if (summary.deletedCount > 0) parts.push(`${summary.deletedCount} ${Number(summary.deletedCount)===1?'excluído':'excluídos'}`);
      if (summary.failedCount > 0) parts.push(`${summary.failedCount} ${Number(summary.failedCount)===1?'falha':'falhas'}`);
      eventBus.emit(EVENTS.TOAST, `Lote concluído: ${parts.join(' • ') || 'sem alterações'}.`);

      batchBusy = false;
      batchProgressText = '';
      await rescanInbox({ silentToast: true });

      if (!manual && (!currentResult.unrecognized || !currentResult.unrecognized.length)) {
        dismissedFingerprint = '';
        closeModal({ rememberDismissed: false });
      }
    } catch (err) {
      if (!destroyed) {
        batchBusy = false;
        batchProgressText = '';
        eventBus.emit(EVENTS.TOAST, (err && err.message) || 'Falha ao aplicar decisões em lote.');
        render();
      }
    }
  }

  async function handleApplySingleGroup(groupId) {
    if (batchBusy || aiBusy || destroyed) return;
    const grp = groups.find((g) => g.groupId === groupId);
    const dec = decisionByGroupId.get(groupId);
    if (!grp || !dec) return;

    if (dec.action === 'keep') {
      eventBus.emit(EVENTS.TOAST, 'Este grupo está marcado como "Manter em Download".');
      return;
    }
    if (dec.action === 'move' && !dec.destinationKey) {
      eventBus.emit(EVENTS.TOAST, 'Selecione primeiro a pasta de destino para este grupo.');
      return;
    }

    if (dec.action === 'delete' && armedSingleGroupId !== groupId) {
      clearArmedTimers();
      armedSingleGroupId = groupId;
      armedSingleTimer = window.setTimeout(() => {
        if (!destroyed && armedSingleGroupId === groupId) {
          armedSingleGroupId = '';
          render();
        }
      }, CONFIRM_ARM_TIMEOUT_MS);
      render();
      return;
    }

    clearArmedTimers();
    const actions = grp.items.map((it) => ({
      path: it.path,
      action: dec.action,
      destinationKey: dec.action === 'move' ? dec.destinationKey : ''
    }));

    batchBusy = true;
    batchProgressText = dec.action === 'delete'
      ? `Excluindo ${grp.count} ${Number(grp.count)===1?'arquivo':'arquivos'}...`
      : `Movendo ${grp.count} ${Number(grp.count)===1?'arquivo':'arquivos'}...`;
    render();

    try {
      const summary = await executeActionsList(actions);
      if (destroyed) return;

      const removedPaths = new Set(grp.items.map((it) => it.path));
      currentResult.unrecognized = (currentResult.unrecognized || []).filter((x) => !removedPaths.has(x.path));
      currentResult.unrecognizedCount = Math.max(0, (Number(currentResult.unrecognizedCount) || 0) - grp.count);
      groups = groups.filter((g) => g.groupId !== groupId);
      decisionByGroupId.delete(groupId);

      const actionLbl = dec.action === 'delete'
        ? `${summary.deletedCount} ${Number(summary.deletedCount)===1?'excluído':'excluídos'}`
        : `${summary.movedCount} ${Number(summary.movedCount)===1?'movido':'movidos'}`;
      eventBus.emit(EVENTS.TOAST, `Grupo aplicado: ${actionLbl}.`);
      loadClearBibleStatus();

      if (!manual && groups.length === 0 && !currentResult.unrecognizedTruncated) {
        dismissedFingerprint = '';
        closeModal({ rememberDismissed: false });
        return;
      }
      if (groups.length === 0 && currentResult.unrecognizedTruncated) {
        batchBusy = false;
        batchProgressText = '';
        await rescanInbox({ silentToast: true });
        return;
      }
    } catch (err) {
      eventBus.emit(EVENTS.TOAST, (err && err.message) || 'Falha ao aplicar grupo.');
    } finally {
      if (!destroyed) {
        batchBusy = false;
        batchProgressText = '';
        render();
      }
    }
  }

  // Nome interno da base nunca aparece na tela (regra do Fabio):
  // rótulo/caminho vindos do nativo são exibidos como Texto Original.
  function rotuloSemNomeInterno(texto) {
    return String(texto || '')
      .replace(/macula_bible\.db/gi, 'base do Texto Original')
      .replace(/MACULA/g, 'Texto Original')
      .replace(/macula/gi, 'Texto Original');
  }

  function buildClearStatusSectionHtml() {
    if (!clearStatus || !Array.isArray(clearStatus.items) || !clearStatus.items.length) {
      return '';
    }
    const foundEss = Number(clearStatus.foundEssentialCount) || 0;
    const totalEss = Number(clearStatus.totalEssentialCount) || 0;
    const dbReady = Boolean(clearStatus.maculaDbExists);

    return `
      <details style="border-top:1px solid var(--border);padding-top:10px;" ${manual && !groups.length ? 'open' : ''}>
        <summary style="font-size:13px;font-weight:800;color:var(--accent);cursor:pointer;list-style:none;">
          Status do Texto Original (${foundEss}/${totalEss} essenciais) &amp; Banco (${dbReady ? 'Pronto' : 'Pendente'}) &#9662;
        </summary>
        <div class="ibox-status-grid">
          <div class="ibox-status-row">
            <div>
              <strong>Base do Texto Original</strong>
              <div style="font-size:11.5px;color:var(--text-muted);">Arquivo da base do Texto Original, organizado pelo aplicativo</div>
            </div>
            <span class="ibox-pill ${dbReady ? 'ibox-pill--ok' : 'ibox-pill--miss'}">
              ${dbReady ? `OK (${formatFileSize(clearStatus.maculaDbSizeBytes)})` : 'Aguardando'}
            </span>
          </div>
          ${clearStatus.items.map((it) => `
            <div class="ibox-status-row">
              <div style="min-width:0;">
                <div style="font-weight:700;">${escapeHtml(rotuloSemNomeInterno(it.label))}${it.required ? '' : ' <span style="font-weight:500;color:var(--text-muted);">(Opcional / Onda 3)</span>'}</div>
                <div style="font-size:11.4px;color:var(--text-muted);">${escapeHtml(rotuloSemNomeInterno(it.expectedRelPath || ''))}</div>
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

    const totalUnrec = Number(currentResult && currentResult.unrecognizedCount) || groups.reduce((s, g) => s + g.count, 0);
    const moved = Array.isArray(currentResult && currentResult.moved) ? currentResult.moved : [];
    const destinations = Array.isArray(currentResult && currentResult.destinations) ? currentResult.destinations : [];
    const deletedAutoCount = Number(currentResult && currentResult.deletedRepoFilesCount) || 0;
    const inboxPath = String((currentResult && currentResult.inboxPath) || '/storage/emulated/0/EstudoBiblico/Download');
    const counts = computeDecisionCounts();

    const filteredGroups = groups.filter((grp) => {
      const dec = decisionByGroupId.get(grp.groupId) || { action: 'keep', destinationKey: '' };
      if (filterMode === 'move') return dec.action === 'move' && Boolean(dec.destinationKey);
      if (filterMode === 'delete') return dec.action === 'delete';
      if (filterMode === 'keep') return dec.action === 'keep' || (dec.action === 'move' && !dec.destinationKey);
      return true;
    });

    const visibleGroups = filteredGroups.slice(0, visibleGroupLimit);
    const estReqs = Math.max(1, Math.ceil(groups.length / MAX_GROUPS_PER_AI_REQUEST));
    const isLocked = aiBusy || batchBusy || loadingScan;

    const titleText = totalUnrec > 0
      ? `Download: ${totalUnrec} ${Number(totalUnrec)===1?'arquivo':'arquivos'} em ${groups.length} ${Number(groups.length)===1?'grupo':'grupos'}`
      : 'Pasta EstudoBiblico/Download organizada';

    const applyAllLabel = armedApplyAll
      ? `Confirmar: mover ${counts.moveFiles} e excluir ${counts.deleteFiles} arq.?`
      : `Aplicar decisões (${counts.actionableFiles} arq.)`;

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
          ${moved.length > 0 || deletedAutoCount > 0 ? `
            <div class="ibox-banner ibox-banner--ok">
              <strong>Organização automática concluída:</strong>
              <div>
                ${moved.length > 0 ? `${Number(currentResult.movedCount) || moved.length} item(ns) movido(s) automaticamente.` : ''}
                ${deletedAutoCount > 0 ? ` ${deletedAutoCount} ${Number(deletedAutoCount)===1?'sobra':'sobras'} de repositório/build removida(s) automaticamente.` : ''}
              </div>
              ${moved.length > 0 ? `
                <details>
                  <summary style="font-size:12.2px;font-weight:700;cursor:pointer;">Ver últimos itens movidos (${moved.length})</summary>
                  <ul class="ibox-moved-ul" style="margin-top:6px;">
                    ${moved.map((m) => `
                      <li><strong>${escapeHtml(m.name)}</strong> &rarr; ${escapeHtml(formatDestinationLabel(m.destinationKey, m.destinationLabel))}</li>
                    `).join('')}
                  </ul>
                </details>
              ` : ''}
            </div>
          ` : ''}

          ${groups.length > 0 ? `
            <div class="ibox-ai-bar">
              <div style="min-width:0;flex:1 1 260px;">
                <div style="font-size:13.2px;font-weight:800;color:var(--accent);">Classificação automática em lote com IA Gemini</div>
                <div style="font-size:12px;color:var(--text-muted);">
                  Os ${totalUnrec} ${Number(totalUnrec)===1?'arquivo':'arquivos'} foram agrupados em <strong>${groups.length} ${Number(groups.length)===1?'grupo':'grupos'}</strong> por pasta e extensão — a IA analisa tudo de uma vez em apenas <strong>${estReqs} requisição(ões)</strong>.
                </div>
              </div>
              <div class="ibox-seg-row">
                ${aiBusy
                  ? '<button type="button" class="ibox-btn ibox-btn--danger" id="ibox-btn-ai-cancel">Cancelar IA</button>'
                  : `<button type="button" class="ibox-btn ibox-btn--primary" id="ibox-btn-ai-batch" ${isLocked ? 'disabled' : ''}>Decidir tudo com IA (${estReqs} req.)</button>`}
              </div>
            </div>

            ${aiProgressText ? `<div class="ibox-banner ibox-banner--ai"><strong>${escapeHtml(aiProgressText)}</strong></div>` : ''}
            ${batchProgressText ? `<div class="ibox-banner ibox-banner--ai"><strong>${escapeHtml(batchProgressText)}</strong></div>` : ''}
            ${aiSummaryText ? `<div class="ibox-banner ibox-banner--ok">${escapeHtml(aiSummaryText)}</div>` : ''}
            ${aiErrorText ? `<div class="ibox-banner ibox-banner--warn" style="color:#b91c1c;font-weight:700;">${escapeHtml(aiErrorText)}</div>` : ''}
            ${currentResult.unrecognizedTruncated ? `
              <div class="ibox-banner ibox-banner--warn">
                Exibindo os primeiros ${currentResult.unrecognized.length} de ${totalUnrec} ${Number(totalUnrec)===1?'arquivo':'arquivos'}. Ao aplicar este lote, o aplicativo carregará automaticamente os restantes.
              </div>
            ` : ''}

            <div class="ibox-filter-row">
              <div class="ibox-seg-row">
                <button type="button" class="ibox-chip${filterMode === 'all' ? ' is-active' : ''}" data-ibox-filter="all">Todos (${groups.length})</button>
                <button type="button" class="ibox-chip${filterMode === 'move' ? ' is-active' : ''}" data-ibox-filter="move">Mover (${counts.moveFiles})</button>
                <button type="button" class="ibox-chip${filterMode === 'delete' ? ' is-active' : ''}" data-ibox-filter="delete">Excluir (${counts.deleteFiles})</button>
                <button type="button" class="ibox-chip${filterMode === 'keep' ? ' is-active' : ''}" data-ibox-filter="keep">Manter (${counts.keepFiles})</button>
              </div>
              ${counts.actionableFiles > 0 ? `
                <button type="button" class="ibox-btn ${armedApplyAll ? 'ibox-btn--danger-armed' : 'ibox-btn--ok'}" id="ibox-btn-apply-all" ${isLocked ? 'disabled' : ''}>
                  ${escapeHtml(applyAllLabel)}
                </button>
              ` : ''}
            </div>

            <div class="ibox-list">
              ${visibleGroups.map((grp) => {
                const dec = decisionByGroupId.get(grp.groupId) || { action: 'keep', destinationKey: '', reason: '', source: 'local' };
                const isSingleArmed = armedSingleGroupId === grp.groupId;
                const cardMod = dec.action === 'move' && dec.destinationKey
                  ? 'ibox-item-card--move'
                  : (dec.action === 'delete' ? 'ibox-item-card--delete' : 'ibox-item-card--keep');
                const badgeHtml = dec.action === 'move' && dec.destinationKey
                  ? '<span class="ibox-pill ibox-pill--ok">Mover</span>'
                  : (dec.action === 'delete'
                      ? '<span class="ibox-pill ibox-pill--del">Excluir</span>'
                      : '<span class="ibox-pill ibox-pill--keep">Manter</span>');

                return `
                  <article class="ibox-item-card ${cardMod}" data-ibox-gid="${escapeHtml(grp.groupId)}">
                    <div class="ibox-item-head">
                      <span class="ibox-item-name">${escapeHtml(grp.title)}</span>
                      <span class="ibox-seg-row">
                        ${badgeHtml}
                        ${dec.source === 'ai' ? '<span class="ibox-pill ibox-pill--miss">IA</span>' : ''}
                        <span class="ibox-item-meta">${escapeHtml(formatFileSize(grp.totalBytes))}</span>
                      </span>
                    </div>
                    ${grp.count > 1 ? `
                      <div class="ibox-item-samples">Exemplos: ${escapeHtml(grp.samples.join(', '))}${grp.count > grp.samples.length ? ` (+${grp.count - grp.samples.length})` : ''}</div>
                    ` : (grp.folder !== '(raiz de Download)' ? `<div class="ibox-item-samples">Download/${escapeHtml(grp.folder)}</div>` : '')}
                    ${dec.reason ? `<div class="ibox-item-reason">${escapeHtml(dec.reason)}</div>` : ''}

                    <div class="ibox-item-controls">
                      <select class="ibox-select" style="flex:0 1 132px;" data-ibox-act-gid="${escapeHtml(grp.groupId)}" ${isLocked ? 'disabled' : ''} aria-label="Ação para ${escapeHtml(grp.title)}">
                        <option value="keep" ${dec.action === 'keep' ? 'selected' : ''}>Manter</option>
                        <option value="move" ${dec.action === 'move' ? 'selected' : ''}>Mover para…</option>
                        <option value="delete" ${dec.action === 'delete' ? 'selected' : ''}>Excluir</option>
                      </select>

                      ${dec.action === 'move' ? `
                        <select class="ibox-select" data-ibox-dest-gid="${escapeHtml(grp.groupId)}" ${isLocked ? 'disabled' : ''} aria-label="Pasta de destino">
                          <option value="" ${!dec.destinationKey ? 'selected' : ''}>— Escolher destino —</option>
                          ${destinations.map((d) => `
                            <option value="${escapeHtml(d.key)}" ${d.key === dec.destinationKey ? 'selected' : ''}>${escapeHtml(formatDestinationLabel(d.key, d.label))}</option>
                          `).join('')}
                        </select>
                      ` : ''}

                      ${dec.action !== 'keep' ? `
                        <button
                          type="button"
                          class="ibox-btn ${dec.action === 'delete' ? (isSingleArmed ? 'ibox-btn--danger-armed' : 'ibox-btn--danger') : 'ibox-btn--primary'}"
                          data-ibox-exec-gid="${escapeHtml(grp.groupId)}"
                          ${isLocked || (dec.action === 'move' && !dec.destinationKey) ? 'disabled' : ''}
                        >
                          ${dec.action === 'delete'
                            ? (isSingleArmed ? `Confirmar excluir (${grp.count})?` : `Excluir (${grp.count})`)
                            : `Mover (${grp.count})`}
                        </button>
                      ` : ''}
                    </div>
                  </article>
                `;
              }).join('')}
            </div>

            ${filteredGroups.length > visibleGroupLimit ? buildAutoLoadSentinelHtml({
              id: 'ibox-btn-more-groups',
              text: `Carregando mais grupos (${filteredGroups.length - visibleGroupLimit} restantes)...`
            }) : ''}
          ` : `
            <div class="ibox-banner ibox-banner--ok">
              <strong>Nenhum arquivo pendente em EstudoBiblico/Download.</strong>
              <span>Solte módulos bíblicos, bancos SQLite, PDFs, EPUBs, backups ou pastas extraídas do GitHub nesta pasta e o aplicativo organizará tudo automaticamente.</span>
            </div>
          `}

          ${buildClearStatusSectionHtml()}
        </div>

        <div class="ibox-foot">
          <div class="ibox-foot-group">
            <button type="button" class="ibox-btn" id="ibox-btn-open-folder" ${isLocked ? 'disabled' : ''}>Abrir Download</button>
            <button type="button" class="ibox-btn" id="ibox-btn-rescan" ${isLocked ? 'disabled' : ''}>
              ${renderUiIcon('refresh', { size: 14 })}
              <span>${loadingScan ? 'Verificando...' : 'Reescanear'}</span>
            </button>
          </div>
          <div class="ibox-foot-group">
            ${counts.actionableFiles > 0 ? `
              <button type="button" class="ibox-btn ${armedApplyAll ? 'ibox-btn--danger-armed' : 'ibox-btn--ok'}" id="ibox-btn-apply-all-foot" ${isLocked ? 'disabled' : ''}>
                ${escapeHtml(applyAllLabel)}
              </button>
            ` : ''}
            <button type="button" class="ibox-btn ibox-btn--primary" id="ibox-btn-done">
              ${groups.length > 0 ? 'Decidir depois' : 'Fechar'}
            </button>
          </div>
        </div>
      </div>
    `;

    bindEvents();
  }

  function bindEvents() {
    backdrop.onclick = (ev) => {
      if (ev.target === backdrop && !batchBusy && !aiBusy) {
        closeModal({ rememberDismissed: true });
      }
    };

    backdrop.querySelector('#ibox-btn-close-x')?.addEventListener('click', () => closeModal({ rememberDismissed: true }));
    backdrop.querySelector('#ibox-btn-done')?.addEventListener('click', () => closeModal({ rememberDismissed: true }));
    backdrop.querySelector('#ibox-btn-rescan')?.addEventListener('click', () => rescanInbox());

    backdrop.querySelector('#ibox-btn-ai-batch')?.addEventListener('click', runAiBatchClassification);
    backdrop.querySelector('#ibox-btn-ai-cancel')?.addEventListener('click', () => {
      if (aiAbort) {
        try { aiAbort.abort(); } catch (err) { /* noop */ }
      }
    });

    backdrop.querySelector('#ibox-btn-apply-all')?.addEventListener('click', handleApplyAllDecisions);
    backdrop.querySelector('#ibox-btn-apply-all-foot')?.addEventListener('click', handleApplyAllDecisions);

    bindAutoLoadSentinel(backdrop, '#ibox-btn-more-groups', () => {
      const bodyScrollEl = backdrop.querySelector('.ibox-body');
      const prevScroll = bodyScrollEl ? bodyScrollEl.scrollTop : 0;
      visibleGroupLimit += GROUPS_PAGE_SIZE;
      render();
      const nextBodyScrollEl = backdrop.querySelector('.ibox-body');
      if (nextBodyScrollEl) nextBodyScrollEl.scrollTop = prevScroll;
    });

    backdrop.querySelectorAll('[data-ibox-filter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        filterMode = btn.getAttribute('data-ibox-filter') || 'all';
        visibleGroupLimit = GROUPS_PAGE_SIZE;
        render();
      });
    });

    backdrop.querySelector('#ibox-btn-open-folder')?.addEventListener('click', async () => {
      const inboxPath = String((currentResult && currentResult.inboxPath) || '/storage/emulated/0/EstudoBiblico/Download');
      try {
        const openRes = await nativeBridge.openWorkspaceFolder('downloadInbox');
        if (!openRes || !openRes.opened) {
          eventBus.emit(EVENTS.TOAST, `Pasta: ${inboxPath}`);
        }
      } catch (err) {
        eventBus.emit(EVENTS.TOAST, `Pasta: ${inboxPath}`);
      }
    });

    backdrop.querySelectorAll('[data-ibox-act-gid]').forEach((sel) => {
      sel.addEventListener('change', () => {
        const gid = sel.getAttribute('data-ibox-act-gid') || '';
        const prev = decisionByGroupId.get(gid) || { action: 'keep', destinationKey: '', reason: '', source: 'user' };
        const nextAction = sel.value || 'keep';
        clearArmedTimers();
        decisionByGroupId.set(gid, {
          ...prev,
          action: nextAction,
          destinationKey: nextAction === 'move' ? (prev.destinationKey || '') : '',
          source: 'user'
        });
        render();
      });
    });

    backdrop.querySelectorAll('[data-ibox-dest-gid]').forEach((sel) => {
      sel.addEventListener('change', () => {
        const gid = sel.getAttribute('data-ibox-dest-gid') || '';
        const prev = decisionByGroupId.get(gid) || { action: 'move', destinationKey: '', reason: '', source: 'user' };
        clearArmedTimers();
        decisionByGroupId.set(gid, {
          ...prev,
          action: 'move',
          destinationKey: sel.value || '',
          source: 'user'
        });
        render();
      });
    });

    backdrop.querySelectorAll('[data-ibox-exec-gid]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const gid = btn.getAttribute('data-ibox-exec-gid') || '';
        if (gid) handleApplySingleGroup(gid);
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
  reportError = false,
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
      // Automático de fundo continua em silêncio; disparo explícito
      // (ex.: registrar módulo recém-baixado do Drive) relata a falha
      // em pt-BR, sem misturar com o aviso de download que deu certo.
      if (manual || reportError) {
        eventBus.emit(EVENTS.TOAST, userErrorMessage(err,
          'Não foi possível registrar o que está em EstudoBiblico/Download. Tente de novo; se continuar, feche e reabra o aplicativo.'));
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
let autoSyncHooks = null;

export function setupDownloadInboxAutoSync({
  onSourcesUpdated = null,
  onPeopleUpdated = null,
  onMaculaUpdated = null
} = {}) {
  autoSyncHooks = { onSourcesUpdated, onPeopleUpdated, onMaculaUpdated };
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

/**
 * Dispara a organização de EstudoBiblico/Download agora, com os mesmos
 * avisos da varredura automática (ex.: módulo recém-baixado do Drive
 * registra sem esperar reabrir o aplicativo).
 */
export function triggerDownloadInboxCheck() {
  const hooks = autoSyncHooks || {};
  return runDownloadInboxCheck({
    manual: false,
    reportError: true,
    onSourcesUpdated: hooks.onSourcesUpdated || null,
    onPeopleUpdated: hooks.onPeopleUpdated || null,
    onMaculaUpdated: hooks.onMaculaUpdated || null
  }).catch(() => null);
}

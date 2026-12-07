/**
 * Orquestrador enxuto do modal de Configurações (7 abas).
 * Delega o conteúdo de cada aba para módulos independentes e curtos:
 * - settings-reading-prio-tabs.js (Leitura, Prioridades e Dados & Offline)
 * - settings-sources-tab.js (Fontes)
 * - settings-ai-tab.js (IA Dual-Instance: Pro Créditos + Free Tier)
 * - settings-system-manual-tabs.js (Sistema/Logs e Manual)
 * - Inclui atalho rápido para a pasta pública `EstudoBiblico/Download` e status do Texto Original
 *   nas abas Fontes e Dados & Offline.
 */

import { nativeBridge } from '../bridge/native-bridge.js';
import { eventBus, EVENTS } from '../core/events.js';
import { appLogger } from '../core/logger.js';
import { openModalShell } from './nav-modal.js';
import { createReadingPrioDataTabs } from './settings-reading-prio-tabs.js';
import { createSourcesSettingsTab } from './settings-sources-tab.js';
import { createAiSettingsTab } from './settings-ai-tab.js';
import { createSystemManualTabs } from './settings-system-manual-tabs.js';
import { runDownloadInboxCheck } from './inbox-organizer-modal.js';

function normalizeSettingsTab(rawTab) {
  if (rawTab === 'logs' || rawTab === 'system') return 'system';
  if (
    rawTab === 'reading' ||
    rawTab === 'sources' ||
    rawTab === 'priorities' ||
    rawTab === 'gemini' ||
    rawTab === 'data' ||
    rawTab === 'manual'
  ) {
    return rawTab;
  }
  return 'sources';
}

export function openSettingsModal({ initialTab = 'sources', initialKind = null } = {}) {
  let activeTab = normalizeSettingsTab(initialTab);

  const initStats = appLogger.getStats();
  const errLabel = initStats.errors > 0 ? ` (${initStats.errors})` : '';

  const modal = openModalShell({
    title: 'Configurações',
    tabsHtml: `
      <button type="button" class="modal-tab ${activeTab === 'reading' ? 'active' : ''}" data-cfg-tab="reading">Leitura</button>
      <button type="button" class="modal-tab ${activeTab === 'sources' ? 'active' : ''}" data-cfg-tab="sources">Fontes</button>
      <button type="button" class="modal-tab ${activeTab === 'priorities' ? 'active' : ''}" data-cfg-tab="priorities">Prioridades</button>
      <button type="button" class="modal-tab ${activeTab === 'gemini' ? 'active' : ''}" data-cfg-tab="gemini">IA</button>
      <button type="button" class="modal-tab ${activeTab === 'data' ? 'active' : ''}" data-cfg-tab="data">Dados &amp; Offline</button>
      <button type="button" class="modal-tab ${activeTab === 'system' ? 'active' : ''}" data-cfg-tab="system" id="cfg-tab-system">Sistema${errLabel}</button>
      <button type="button" class="modal-tab ${activeTab === 'manual' ? 'active' : ''}" data-cfg-tab="manual">Manual</button>
    `
  });
  if (!modal || !modal.body) return;

  // Faixa compacta de acesso rápido à pasta pública EstudoBiblico/Download e status do Texto Original
  const workspaceStrip = document.createElement('div');
  workspaceStrip.id = 'cfg-workspace-inbox-strip';
  workspaceStrip.style.cssText = [
    'display:flex',
    'align-items:center',
    'justify-content:space-between',
    'gap:8px',
    'flex-wrap:wrap',
    'padding:8px 14px',
    'border-bottom:1px solid var(--border, rgba(31, 35, 40, 0.12))',
    'background:var(--bg-app, #f5f1e8)',
    'font-size:12.4px',
    'flex-shrink:0'
  ].join(';');
  workspaceStrip.innerHTML = `
    <span style="color:var(--text-muted, #5a616a);font-weight:700;">
      Pasta pública: <strong style="color:var(--text-main, #1f2328);">EstudoBiblico/Download</strong>
    </span>
    <span style="display:inline-flex;align-items:center;gap:6px;flex-wrap:wrap;">
      <button type="button" class="vs-chip-btn is-active" id="cfg-btn-check-inbox" style="min-height:30px;padding:4px 10px;font-size:12.2px;">
        Organizar Download &amp; Texto Original
      </button>
      <button type="button" class="vs-chip-btn" id="cfg-btn-open-workspace" style="min-height:30px;padding:4px 10px;font-size:12.2px;">
        Abrir pasta
      </button>
    </span>
  `;

  if (modal.body.parentNode) {
    modal.body.parentNode.insertBefore(workspaceStrip, modal.body);
  }

  workspaceStrip.querySelector('#cfg-btn-check-inbox')?.addEventListener('click', () => {
    const detail = { handled: false };
    window.dispatchEvent(new CustomEvent('app:open-download-inbox', { detail }));
    if (!detail.handled) {
      runDownloadInboxCheck({ manual: true }).catch(() => {});
    }
  });

  workspaceStrip.querySelector('#cfg-btn-open-workspace')?.addEventListener('click', async () => {
    try {
      const res = await nativeBridge.openWorkspaceFolder('root');
      if (!res || !res.opened) {
        eventBus.emit(EVENTS.TOAST, `Pasta pública: ${(res && res.folderPath) || '/storage/emulated/0/EstudoBiblico'}`);
      }
    } catch (err) {
      eventBus.emit(EVENTS.TOAST, 'Pasta pública: /storage/emulated/0/EstudoBiblico');
    }
  });

  function isModalOpen() {
    return Boolean(modal && modal.sheet && modal.sheet.isConnected);
  }

  function isTabActive(tabId) {
    return activeTab === tabId;
  }

  function syncTabs() {
    modal.sheet.querySelectorAll('[data-cfg-tab]').forEach((btn) => {
      const isAct = btn.dataset.cfgTab === activeTab;
      btn.classList.toggle('active', isAct);
      if (isAct && typeof btn.scrollIntoView === 'function') {
        window.requestAnimationFrame(() => {
          btn.scrollIntoView({ behavior: 'auto', inline: 'center', block: 'nearest' });
        });
      }
    });
    const sysTabBtn = modal.sheet.querySelector('#cfg-tab-system');
    if (sysTabBtn) {
      const st = appLogger.getStats();
      sysTabBtn.textContent = st.errors > 0 ? `Sistema (${st.errors})` : 'Sistema';
    }
    workspaceStrip.style.display = (activeTab === 'sources' || activeTab === 'data') ? 'flex' : 'none';
  }

  function switchToTab(nextTab) {
    activeTab = normalizeSettingsTab(nextTab);
    renderCurrentTab();
  }

  const readingPrioDataTabs = createReadingPrioDataTabs({
    modal,
    isModalOpen,
    isTabActive,
    switchToTab
  });

  const sourcesTab = createSourcesSettingsTab({
    modal,
    initialKind,
    isModalOpen,
    isTabActive
  });

  const aiTab = createAiSettingsTab({
    modal,
    isModalOpen,
    isTabActive
  });

  const systemManualTabs = createSystemManualTabs({
    modal,
    isModalOpen,
    syncTabs
  });

  function renderCurrentTab() {
    syncTabs();
    if (activeTab === 'reading') readingPrioDataTabs.renderReadingTab();
    else if (activeTab === 'sources') sourcesTab.render();
    else if (activeTab === 'priorities') readingPrioDataTabs.renderPrioritiesTab();
    else if (activeTab === 'gemini') aiTab.render();
    else if (activeTab === 'data') readingPrioDataTabs.renderDataTab();
    else if (activeTab === 'manual') systemManualTabs.renderManualTab();
    else systemManualTabs.renderSystemTab();
  }

  modal.sheet.querySelectorAll('[data-cfg-tab]').forEach((tabBtn) => {
    tabBtn.addEventListener('click', () => {
      activeTab = normalizeSettingsTab(tabBtn.dataset.cfgTab);
      renderCurrentTab();
    });
  });

  renderCurrentTab();
  sourcesTab.syncNativePeopleDb();

  if (activeTab === 'sources' && initialKind === 'people') {
    sourcesTab.openBrowserAt('', 'people');
  }
}

// FIM sources-modal.js

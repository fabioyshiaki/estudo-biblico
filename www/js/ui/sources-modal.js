/**
 * Orquestrador enxuto do modal de Configurações (8 abas limpas e focadas).
 * Delega o conteúdo de cada aba para módulos independentes e curtos:
 * - settings-reading-prio-tabs.js (Leitura, Prioridades e Dados & Offline)
 * - settings-sources-tab.js (Fontes + Pasta de Downloads)
 * - settings-ai-tab.js (Assistente IA — Gemini Dual-Instance Pro + Free)
 * - settings-google-cloud-section.js (Google Cloud — OAuth 2.0, Cloud TTS e Franquias Grátis)
 * - settings-system-manual-tabs.js (Sistema/Logs e Manual)
 */

import { appLogger } from '../core/logger.js';
import { openModalShell } from './nav-modal.js';
import { createReadingPrioDataTabs } from './settings-reading-prio-tabs.js';
import { createSourcesSettingsTab } from './settings-sources-tab.js';
import { createAiSettingsTab } from './settings-ai-tab.js';
import { createGoogleCloudSettingsTab } from './settings-google-cloud-section.js';
import { createSystemManualTabs } from './settings-system-manual-tabs.js';
import { createModulesSettingsTab } from './settings-modules-tab.js';
import { registerModalRootPanelTab } from '../core/app-tabs-bridge.js';
import { updateTabMeta } from './app-tabs-manager.js';

const SETTINGS_TAB_LABELS = Object.freeze({
  reading: 'Leitura',
  sources: 'Fontes',
  priorities: 'Prioridades',
  gemini: 'Assistente IA',
  gcloud: 'Google Cloud',
  data: 'Dados & Offline',
  modules: 'Módulos instalados',
  system: 'Sistema',
  manual: 'Manual'
});

function normalizeSettingsTab(rawTab) {
  if (rawTab === 'logs' || rawTab === 'system') return 'system';
  if (rawTab === 'gcloud' || rawTab === 'cloud' || rawTab === 'tts') return 'gcloud';
  if (
    rawTab === 'reading' ||
    rawTab === 'sources' ||
    rawTab === 'priorities' ||
    rawTab === 'gemini' ||
    rawTab === 'data' ||
    rawTab === 'modules' ||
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
      <button type="button" class="modal-tab ${activeTab === 'gemini' ? 'active' : ''}" data-cfg-tab="gemini">Assistente IA</button>
      <button type="button" class="modal-tab ${activeTab === 'gcloud' ? 'active' : ''}" data-cfg-tab="gcloud">Google Cloud</button>
      <button type="button" class="modal-tab ${activeTab === 'data' ? 'active' : ''}" data-cfg-tab="data">Dados &amp; Offline</button>
      <button type="button" class="modal-tab ${activeTab === 'modules' ? 'active' : ''}" data-cfg-tab="modules">Módulos</button>
      <button type="button" class="modal-tab ${activeTab === 'system' ? 'active' : ''}" data-cfg-tab="system" id="cfg-tab-system">Sistema${errLabel}</button>
      <button type="button" class="modal-tab ${activeTab === 'manual' ? 'active' : ''}" data-cfg-tab="manual">Manual</button>
    `
  });
  if (!modal || !modal.body) return;

  registerModalRootPanelTab({
    id: 'panel:settings',
    title: 'Configurações',
    subtitle: SETTINGS_TAB_LABELS[activeTab] || 'Configurações Gerais',
    icon: 'settings',
    onReopen: () => openSettingsModal({ initialTab: activeTab, initialKind })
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
    isTabActive,
    switchToTab
  });

  const googleCloudTab = createGoogleCloudSettingsTab({
    modal,
    isModalOpen,
    isTabActive
  });

  const modulesTab = createModulesSettingsTab({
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
    updateTabMeta('panel:settings', { subtitle: SETTINGS_TAB_LABELS[activeTab] || 'Configurações Gerais' });
    if (activeTab === 'reading') readingPrioDataTabs.renderReadingTab();
    else if (activeTab === 'sources') sourcesTab.render();
    else if (activeTab === 'priorities') readingPrioDataTabs.renderPrioritiesTab();
    else if (activeTab === 'gemini') aiTab.render();
    else if (activeTab === 'gcloud') googleCloudTab.render();
    else if (activeTab === 'data') readingPrioDataTabs.renderDataTab();
    else if (activeTab === 'modules') modulesTab.render();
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

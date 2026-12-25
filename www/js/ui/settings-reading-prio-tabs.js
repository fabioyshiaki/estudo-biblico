/**
 * Abas "Prioridades" e "Dados & Offline" de Configurações.
 * Extraídas de sources-modal.js para manter módulos enxutos e seguros para manutenção.
 * Inclui o painel de Backup Incremental no Google Drive (Fase 5 — OAuth 2.0 drive.file).
 */

import { store } from '../core/store.js';
import { eventBus, EVENTS } from '../core/events.js';
import { userErrorMessage } from '../core/user-facing-error.js';
import {
  setActiveWorkspace,
  setWorkspaceScroll,
  patchWorkspaceState,
  flushWorkspaceState
} from '../core/workspace-state.js';
import {
  ROUTING_CATEGORIES,
  getAllRoutingPreferences,
  setRoutingPreference,
  doesDictionaryMatchRoutingCategory,
  getModuleProfile,
  getLanguageMeta,
  getDictProfileMeta
} from '../core/module-capabilities.js';
import {
  getOfflinePackagesStatus,
  clearAllOfflineGeoData
} from '../formats/geo-layers-service.js';
import { nativeBridge } from '../bridge/native-bridge.js';
import {
  getGoogleDriveStatus,
  getSavedGoogleDriveClientId,
  connectGoogleDrive,
  disconnectGoogleDrive,
  runGoogleDriveBackup,
  runGoogleDriveRestore,
  sendSettingsToDrive,
  receiveSettingsFromDrive,
  getAppFoldersBackupPreview
} from '../formats/google-drive-backup-service.js';
import { openLocalBackupDialog } from './library-dialogs.js';
import {
  getDeviceSyncState,
  setDeviceSyncEnabled,
  syncDeviceDataNow
} from '../formats/device-sync-service.js';
import { createDataPackagesSection } from './settings-data-packages-section.js';
import {
  loadUnifiedHistory,
  clearUnifiedHistory
} from './unified-search-config.js';
import { claimMenu, registerMenuCloser, markMenuPanelNested } from './menu-coordinator.js';

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatDateBr(ts) {
  const n = Number(ts) || 0;
  if (!n) return '';
  try {
    return new Date(n).toLocaleString('pt-BR');
  } catch (err) {
    return '';
  }
}

function getDictSelectLabel(mod) {
  if (!mod) return '';
  const sortBy = store.getPrefs().bibleSortBy === 'title' ? 'title' : 'abbr';
  const base = sortBy === 'title'
    ? (mod.title || mod.abbr || mod.fileName || '')
    : (mod.abbr || mod.title || mod.fileName || '');
  const prof = getModuleProfile(mod);
  const metaBits = [];
  if (prof && prof.language) metaBits.push(getLanguageMeta(prof.language).shortLabel);
  if (prof && prof.profile) metaBits.push(getDictProfileMeta(prof.profile).label);
  return metaBits.length ? `${base} (${metaBits.join(' • ')})` : base;
}

export function createReadingPrioDataTabs({
  modal,
  isModalOpen,
  isTabActive,
  switchToTab
}) {
  let offlineStatus = null;
  let offlineStatusLoaded = false;
  let clearingOffline = false;

  let driveStatus = null;
  let driveStatusLoaded = false;
  let driveStatusLoading = false;
  let driveBusy = false;
  let driveBusyLabel = '';
  let driveError = '';
  // Autorização expirada sobrevive ao fechar o aplicativo: sem isto, ao
  // reabrir a tela voltava a dizer "Conectado" e o aviso só reaparecia
  // depois de outro backup falhar.
  const DRIVE_AUTH_EXPIRED_KEY = 'estudo_biblico_drive_auth_expired_v1';
  let driveAuthExpired = false;
  try {
    const savedExpired = window.localStorage.getItem(DRIVE_AUTH_EXPIRED_KEY);
    if (savedExpired) {
      driveAuthExpired = true;
      driveError = savedExpired;
    }
  } catch (err) { /* sem armazenamento: vale o sinal em memória */ }
  function setDriveAuthExpired(expired, message = '') {
    driveAuthExpired = Boolean(expired);
    try {
      if (driveAuthExpired) {
        window.localStorage.setItem(DRIVE_AUTH_EXPIRED_KEY,
          message || driveError || 'A autorização do Google Drive expirou ou foi revogada. Toque em Conectar Google Drive para autorizar de novo; nenhum backup foi apagado da nuvem.');
      } else {
        window.localStorage.removeItem(DRIVE_AUTH_EXPIRED_KEY);
      }
    } catch (err) { /* idem */ }
  }
  let showDriveCreds = false;
  // Client ID salvo inteiro, só em memória e só depois do toque em
  // Mostrar (Fabio, 22/12/2026): o status traz só a máscara e ele
  // precisa do valor inteiro para colar no celular. Nunca vai para
  // armazenamento, log ou backup; o Client Secret não é mostrado.
  let savedClientIdShown = '';
  let appFoldersPreview = null;
  let appFoldersPreviewLoaded = false;
  // Opção A (Fabio, 18/12/2026): Dados & Offline agrupado recolhível,
  // um grupo aberto por vez; estado preservado em redesenho.
  let openDataGroup = ''; // nasce tudo fechado (Fabio, 18/12/2026)
  let openPrioCat = ''; // Prioridades opção C: lista compacta, nasce fechada
  let dataMenuPanel = null;
  let dataPackagesSection = null;

  function closeDataMenu() {
    if (dataMenuPanel) { dataMenuPanel.remove(); dataMenuPanel = null; }
  }
  registerMenuCloser('settings-data', closeDataMenu, () => dataMenuPanel);

  // Menu ⋮ das ações raras/perigosas: um por vez (coordenador),
  // toque fora fecha, aninhado na folha (não fecha Configurações).
  function openDataMenu(anchor, items) {
    const wasOpen = Boolean(dataMenuPanel);
    closeDataMenu();
    if (wasOpen && anchor.dataset.dataMenuOpen === '1') {
      anchor.dataset.dataMenuOpen = '';
      return;
    }
    claimMenu('settings-data', anchor);
    const panel = document.createElement('div');
    panel.className = 'data-menu-panel';
    panel.setAttribute('role', 'menu');
    panel.style.cssText = 'position:fixed;z-index:10000;min-width:220px;max-width:min(320px,90vw);'
      + 'background:var(--bg-app);border:1px solid var(--border);border-radius:12px;'
      + 'box-shadow:0 12px 32px rgba(0,0,0,.22);padding:6px;';
    items.forEach((item) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.textContent = item.label;
      btn.disabled = Boolean(item.disabled);
      btn.style.cssText = 'display:block;width:100%;text-align:left;background:none;border:none;'
        + 'padding:11px 12px;border-radius:8px;font-size:14.5px;cursor:pointer;'
        + `color:${item.danger ? '#dc2626' : 'var(--text-main)'};`;
      btn.addEventListener('click', () => {
        closeDataMenu();
        anchor.dataset.dataMenuOpen = '';
        if (item.action) item.action();
      });
      panel.appendChild(btn);
    });
    document.body.appendChild(panel);
    markMenuPanelNested(panel, anchor);
    const rect = anchor.getBoundingClientRect();
    const pw = panel.offsetWidth;
    const ph = panel.offsetHeight;
    panel.style.left = `${Math.max(8, Math.min(rect.right - pw, window.innerWidth - pw - 8))}px`;
    panel.style.top = `${rect.bottom + ph + 8 > window.innerHeight
      ? Math.max(8, rect.top - ph - 6) : rect.bottom + 6}px`;
    dataMenuPanel = panel;
    anchor.dataset.dataMenuOpen = '1';
  }

  function toggleDataGroup(id) {
    openDataGroup = openDataGroup === id ? '' : id;
    renderDataTab();
  }

  function dataGroupHtml(id, title, summary, bodyHtml) {
    const open = openDataGroup === id;
    return `
      <div class="cfg-row-group${open ? ' is-open' : '' }">
        <button type="button" data-data-group="${id}" aria-expanded="${open}" class="cfg-row-group-head">
          <span class="cfg-row-group-title">${title}</span>
          <span class="cfg-row-group-summary" data-data-summary="${id}">${escapeHtml(summary)}</span>
          <span class="cfg-row-group-chev">${open ? '&#8743;' : '&#8744;'}</span>
        </button>
        ${open ? `<div class="cfg-row-group-body">${bodyHtml}</div>` : ''}
      </div>`;
  }

  function dataDotsBtn(id, label) {
    return `<button type="button" id="${id}" aria-label="${escapeHtml(label)}"
      style="border:none;background:none;box-shadow:none;padding:6px 10px;font-size:18px;line-height:1;color:var(--text-muted);">&#8942;</button>`;
  }

  function formatBytes(bytes) {
    const n = Number(bytes) || 0;
    if (n < 1024) return `${n} B`;
    const units = ['KB', 'MB', 'GB'];
    let value = n;
    let unit = 'B';
    for (const u of units) {
      if (value < 1024) break;
      value /= 1024;
      unit = u;
    }
    const text = value >= 100
      ? Math.round(value).toLocaleString('pt-BR')
      : value.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    return `${text} ${unit}`;
  }

  async function ensureAppFoldersPreview(force = false) {
    if (appFoldersPreviewLoaded && !force) return appFoldersPreview;
    appFoldersPreviewLoaded = true;
    try {
      appFoldersPreview = await getAppFoldersBackupPreview();
    } catch (err) {
      appFoldersPreview = null;
    }
    if (isModalOpen() && isTabActive('data') && !driveBusy) renderDataTab();
    return appFoldersPreview;
  }

  function appFoldersPreviewText() {
    if (!appFoldersPreview) return 'Contando arquivos das pastas do aplicativo...';
    const roots = (appFoldersPreview.roots || [])
      .map((r) => `${r.id}: ${Number(r.fileCount || 0).toLocaleString('pt-BR')} arquivo(s), ${formatBytes(r.totalBytes)}`)
      .join(' · ');
    const excluded = Number(appFoldersPreview.excludedSecretCount || 0);
    const converted = Number(appFoldersPreview.excludedConvertedCount || 0);
    const unreadable = Number(appFoldersPreview.unreadableCount || 0);
    return `${Number(appFoldersPreview.fileCount || 0).toLocaleString('pt-BR')} arquivo(s), ${formatBytes(appFoldersPreview.totalBytes)} (${roots}).`
      + (converted ? ` ${converted.toLocaleString('pt-BR')} ${Number(converted)===1?'arquivo convertido fica':'arquivos convertidos ficam'} fora (${formatBytes(appFoldersPreview.excludedConvertedBytes)}).` : '')
      + (excluded ? ` ${excluded} ${Number(excluded)===1?'arquivo':'arquivos'} com nome de segredo/chave ficam fora.` : '')
      + (unreadable ? ` ${unreadable} item(ns) ilegível(is) não entram.` : '');
  }

  async function ensureOfflineStatusLoaded(force = false) {
    if (offlineStatusLoaded && !force) return;
    offlineStatusLoaded = true;
    try {
      const res = await getOfflinePackagesStatus();
      if (!isModalOpen()) return;
      offlineStatus = res || null;
      if (isTabActive('data')) {
        renderDataTab();
      }
    } catch (err) {
      offlineStatus = null;
    }
  }

  // Relê o status a cada redesenho (com uma leitura por vez): a aba
  // ficava com o estado da primeira abertura e continuava dizendo
  // "não conectado" depois de conectar em Fontes → Módulos do Drive
  // ou de fechar e reabrir as Configurações (Fabio, 22/12/2026).
  // Redesenha só quando algo mudou, para não entrar em laço.
  async function ensureDriveStatusLoaded(force = false) {
    if (driveStatusLoading && !force) return;
    driveStatusLoading = true;
    try {
      const res = await getGoogleDriveStatus();
      driveStatusLoaded = true;
      if (!isModalOpen()) return;
      // O sinal de autorização expirada pode ter sido limpo na outra
      // aba ao reconectar: sincroniza com o armazenamento.
      try {
        const savedExpired = window.localStorage.getItem(DRIVE_AUTH_EXPIRED_KEY);
        if (!savedExpired && driveAuthExpired) {
          driveAuthExpired = false;
          driveError = '';
        }
      } catch (err) { /* sem armazenamento: vale o sinal em memória */ }
      const next = res || null;
      const changed = JSON.stringify(next) !== JSON.stringify(driveStatus);
      driveStatus = next;
      // Conectado com leitura autorizada: erro antigo de conexão não
      // continua na tela como se ainda valesse.
      if (driveStatus && driveStatus.connected && driveStatus.canReadDriveModules
          && !driveAuthExpired && driveError
          && /conectar|Client Secret|autorização do Google Drive/i.test(driveError)) {
        driveError = '';
        if (isTabActive('data') && !driveBusy) renderDataTab();
        return;
      }
      if (changed && isTabActive('data') && !driveBusy) {
        renderDataTab();
      }
    } catch (err) {
      driveStatus = { supported: false, connected: false };
    } finally {
      driveStatusLoading = false;
    }
  }

  // Autorização expirada/revogada: o status nativo continua dizendo
  // "conectado" (o token salvo existe), então quem manda na tela é este
  // sinal, ligado pelo erro real e desligado ao reconectar/desconectar.
  function isDriveAuthExpiredError(err) {
    const msg = String((err && err.message) || err || '');
    return /expirou|revogad|invalid_grant|unauthorized|\b401\b/i.test(msg);
  }

  async function noteDriveError(err, fallback) {
    driveError = userErrorMessage(err, fallback);
    if (isDriveAuthExpiredError(err) || isDriveAuthExpiredError(driveError)) {
      setDriveAuthExpired(true, driveError);
      showDriveCreds = true;
      await ensureDriveStatusLoaded(true);
    }
  }

  // ==========================================================================
  // ABA 3: PRIORIDADES (Principal e Secundário por Tipo de Dicionário)
  // ==========================================================================
  function renderPrioritiesTab() {
    const allDicts = store.getDictionaries();
    if (!allDicts.length) {
      modal.body.innerHTML = `
        <div class="settings-card">
          <div class="row-title">Nenhum dicionário instalado</div>
          <p class="row-sub" style="margin: 6px 0 12px;">
            Adicione arquivos .dct.mybible na aba Fontes para definir os dicionários principais e secundários de cada categoria.
          </p>
          <button type="button" class="primary-btn" id="cfg-prio-go-sources">Ir para Fontes</button>
        </div>
      `;
      modal.body.querySelector('#cfg-prio-go-sources')?.addEventListener('click', () => {
        if (typeof switchToTab === 'function') switchToTab('sources');
      });
      return;
    }

    const prefsMap = getAllRoutingPreferences();
    const configuredCount = ROUTING_CATEGORIES.filter((c) => {
      const p = prefsMap[c.id];
      return Boolean(p && (p.primary || p.secondary));
    }).length;

    const buildDictOptions = (catId, selectedPath, excludePath = '') => {
      const compatible = [];
      const others = [];
      for (const mod of allDicts) {
        if (excludePath && mod.path === excludePath) continue;
        if (doesDictionaryMatchRoutingCategory(mod, catId)) compatible.push(mod);
        else others.push(mod);
      }

      const renderOpt = (m) => (
        `<option value="${escapeHtml(m.path)}"${m.path === selectedPath ? ' selected' : ''}>${escapeHtml(getDictSelectLabel(m))}</option>`
      );

      let html = `<option value=""${!selectedPath ? ' selected' : ''}>Automático (qualquer compatível)</option>`;
      if (compatible.length) {
        html += `<optgroup label="Compatíveis (${compatible.length})">${compatible.map(renderOpt).join('')}</optgroup>`;
      }
      if (others.length) {
        html += `<optgroup label="Outros dicionários (${others.length})">${others.map(renderOpt).join('')}</optgroup>`;
      }
      return html;
    };

    const shortName = (path) => {
      if (!path) return 'Automático';
      const mod = allDicts.find((m) => m.path === path);
      if (!mod) return 'Automático';
      let name = String(mod.abbr || mod.title || '').trim();
      name = name.replace(/^(Dicionário|Enciclopédia)\s+/i, '').replace(/\s*\([^)]*\)\s*$/, '').trim();
      return name || 'Automático';
    };

    // Opção C (Fabio, 19/12/2026): lista única compacta — linha por
    // categoria com resumo "Principal · depois Secundário"; tocar abre
    // os seletores Principal/Secundário. Nasce tudo fechado, um por vez.
    const cardsHtml = ROUTING_CATEGORIES.map((cat) => {
      const rec = prefsMap[cat.id] || { primary: '', secondary: '' };
      const open = openPrioCat === cat.id;
      const summary = rec.primary || rec.secondary
        ? `${shortName(rec.primary)} · depois ${shortName(rec.secondary)}`
        : 'Automático · Automático';
      return `
        <div class="cfg-row-group${open ? ' is-open' : '' }">
          <button type="button" data-prio-cat="${escapeHtml(cat.id)}" aria-expanded="${open}" class="cfg-row-group-head">
            <span class="cfg-row-group-title">${escapeHtml(cat.label)}</span>
          <span class="cfg-row-group-summary">${escapeHtml(summary)}</span>
            <span class="cfg-row-group-chev">${open ? '&#8743;' : '&#8744;'}</span>
          </button>
          ${open ? `
          <div class="cfg-row-group-body">
            <p class="row-sub" style="margin:0 0 10px;">${escapeHtml(cat.description)}</p>
            <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:10px;">
              <label style="display:flex;flex-direction:column;gap:4px;">
                <span class="section-label" style="margin:0;">Principal</span>
                <select class="map-select" data-prio-primary="${escapeHtml(cat.id)}" aria-label="Dicionário principal para ${escapeHtml(cat.label)}">
                  ${buildDictOptions(cat.id, rec.primary, '')}
                </select>
              </label>
              <label style="display:flex;flex-direction:column;gap:4px;">
                <span class="section-label" style="margin:0;">Secundário</span>
                <select class="map-select" data-prio-secondary="${escapeHtml(cat.id)}" aria-label="Dicionário secundário para ${escapeHtml(cat.label)}">
                  ${buildDictOptions(cat.id, rec.secondary, rec.primary)}
                </select>
              </label>
            </div>
          </div>` : ''}
        </div>
      `;
    }).join('');

    modal.body.innerHTML = `
      <div class="settings-card">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
          <div class="row-title">Direcionamento ao clicar na Bíblia</div>
          ${configuredCount > 0 ? `<button type="button" class="danger-btn" id="cfg-prio-clear-all">Limpar (${configuredCount})</button>` : ''}
        </div>
        <p class="row-sub" style="margin: 5px 0 0;">
          Ao tocar em uma palavra ou código na Bíblia, o aplicativo consulta primeiro o <strong>Principal</strong>; não encontrando verbete, tenta o <strong>Secundário</strong>; se ainda não houver, busca automaticamente em qualquer outro dicionário compatível.
        </p>
      </div>
      ${cardsHtml}
    `;

    modal.body.querySelectorAll('[data-prio-cat]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const catId = btn.getAttribute('data-prio-cat');
        openPrioCat = openPrioCat === catId ? '' : catId;
        renderPrioritiesTab();
      });
    });

    modal.body.querySelector('#cfg-prio-clear-all')?.addEventListener('click', () => {
      if (!window.confirm(`Limpar as ${configuredCount} ${Number(configuredCount)===1?'prioridade':'prioridades'} configurada(s) e voltar tudo para automático?`)) return;
      for (const cat of ROUTING_CATEGORIES) {
        setRoutingPreference(cat.id, { primary: '', secondary: '' });
      }
      eventBus.emit(EVENTS.TOAST, 'Prioridades de dicionários restauradas para automático.');
      renderPrioritiesTab();
    });

    modal.body.querySelectorAll('[data-prio-primary]').forEach((sel) => {
      sel.addEventListener('change', () => {
        const catId = sel.getAttribute('data-prio-primary');
        if (!catId) return;
        setRoutingPreference(catId, { primary: sel.value || '' });
        renderPrioritiesTab();
      });
    });

    modal.body.querySelectorAll('[data-prio-secondary]').forEach((sel) => {
      sel.addEventListener('change', () => {
        const catId = sel.getAttribute('data-prio-secondary');
        if (!catId) return;
        setRoutingPreference(catId, { secondary: sel.value || '' });
        renderPrioritiesTab();
      });
    });
  }

  // ==========================================================================
  // ABA 5: DADOS & OFFLINE (Google Drive, Cache Offline, Históricos, Memória)
  // ==========================================================================
  function renderGoogleDriveBodyHtml() {
    if (!driveStatus) {
      return '<p class="row-sub" style="margin:0;">Verificando status do Google Drive...</p>';
    }

    if (!driveStatus.supported) {
      return '<p class="row-sub" style="margin:0;">Backup no Google Drive disponível apenas no aplicativo Android instalado.</p>';
    }

    const connected = Boolean(driveStatus.connected) && !driveAuthExpired;
    // Conectado só com a permissão antiga do backup: falta autorizar a
    // leitura (pasta Módulos criados). Nesse estado o botão de
    // reconectar tem que estar visível aqui — o aviso de Fontes →
    // Módulos do Drive aponta para ele (Fabio, 21/12/2026 às 14:32:
    // o aviso mandava tocar em Reconectar e a opção não existia).
    const needsReadAuth = connected && !driveStatus.canReadDriveModules;
    const lastBkpStr = formatDateBr(driveStatus.lastBackupAt);
    const lastResStr = formatDateBr(driveStatus.lastRestoreAt);
    const needCredForm = !connected || showDriveCreds || driveAuthExpired;

    return `
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
          <div class="row-title">Backup na Nuvem (Google Drive)</div>
          <span style="font-size:12px;font-weight:700;padding:2px 8px;border-radius:6px;border:1px solid var(--border);background:${driveAuthExpired ? 'rgba(185,28,28,0.12)' : needsReadAuth ? 'rgba(180,83,9,0.12)' : connected ? 'rgba(21,128,61,0.14)' : 'var(--bg-app)'};color:${driveAuthExpired ? '#b91c1c' : needsReadAuth ? '#b45309' : connected ? '#15803d' : 'var(--text-muted)'};">
            ${driveAuthExpired ? 'Autorização expirada' : needsReadAuth ? 'Falta autorizar a leitura' : connected ? 'Conectado' : 'Não conectado'}
          </span>
        </div>

        <p class="row-sub" style="margin:5px 0 8px;">
          Salva incrementalmente (envia só o que mudou) na pasta <strong>EstudoBiblicoDigital/</strong> usando <code>drive.file</code> para o backup e leitura (<code>drive.readonly</code>) só para enxergar a pasta Módulos criados: Biblioteca v6 (.eblib), Cadernos, Traduções PT-BR, <strong>todas as configurações do aplicativo</strong> e <strong>os arquivos de EstudoBiblico/ e Documents/EstudoBiblico/</strong> (módulos, bancos, backups e dados salvos), com manifesto e conferência de cada arquivo. Ficam fora a biblioteca do cartão (ex.: gospel/), a pasta mysword/, <strong>os arquivos convertidos</strong> (pastas Exportacoes/ e PDFs_Separados/ e PDFs corrigidos gerados) e <strong>chaves de API, que nunca são enviadas</strong>.
        </p>
        <div class="browser-path" style="margin:0 0 9px;">
          <strong>Pastas do aplicativo:</strong> ${escapeHtml(appFoldersPreviewText())}
        </div>

        ${lastBkpStr || lastResStr ? `
          <div class="browser-path" style="margin:0 0 9px;">
            ${lastBkpStr ? `<div><strong>Último backup:</strong> ${escapeHtml(lastBkpStr)}${driveStatus.lastBackupSummary ? ` (${escapeHtml(driveStatus.lastBackupSummary)})` : ''}</div>` : ''}
            ${lastResStr ? `<div><strong>Última restauração:</strong> ${escapeHtml(lastResStr)}</div>` : ''}
          </div>
        ` : ''}

        ${needsReadAuth ? `
          <div class="browser-path" style="margin:0 0 9px;border-color:#b45309;color:#b45309;font-weight:600;">
            <div>Falta autorizar a leitura do Drive: a conexão atual só alcança os arquivos do backup e não enxerga a pasta Módulos criados. Reconecte uma vez e autorize a leitura e o envio; o backup continua como está.</div>
            <div class="browser-actions" style="margin:8px 0 0;">
              <button type="button" class="primary-btn" id="cfg-gd-authorize-read" ${driveBusy ? 'disabled' : ''}>
                Reconectar e autorizar leitura e envio do Drive
              </button>
            </div>
          </div>
        ` : ''}

        ${driveBusy ? `
          <div class="browser-path" data-drive-busy-label style="margin:0 0 9px;color:var(--accent);font-weight:600;">
            ${escapeHtml(driveBusyLabel || 'Sincronizando com o Google Drive...')}
          </div>
        ` : ''}

        ${driveError ? `
          <div class="browser-path" style="margin:0 0 9px;border-color:#b91c1c;color:#b91c1c;font-weight:600;">
            <div>${escapeHtml(driveError)}</div>
            ${driveAuthExpired ? `
              <div class="browser-actions" style="margin:8px 0 0;">
                <button type="button" class="primary-btn" id="cfg-gd-reconnect" ${driveBusy ? 'disabled' : ''}>
                  Conectar Google Drive
                </button>
              </div>` : ''}
          </div>
        ` : ''}

        <div class="browser-actions" style="margin:0 0 8px;flex-wrap:wrap;align-items:center;">
          ${connected ? `
            <button type="button" class="primary-btn" id="cfg-gd-backup-inc" ${driveBusy ? 'disabled' : ''}>
              Fazer Backup Agora
            </button>` : ''}
          ${dataDotsBtn('cfg-backup-menu', 'Mais opções de backup')}
        </div>

        ${driveStatus.clientIdSaved ? `
        <div class="browser-path" style="margin:0 0 9px;">
          <div><strong>Client ID salvo:</strong> ${escapeHtml(driveStatus.clientIdHint)}</div>
          <p class="row-sub" style="margin:4px 0 8px;">
            Para conectar o Google Drive no outro aparelho, mostre ou copie o Client ID inteiro e cole lá, no campo Client ID OAuth 2.0. O Client Secret não é mostrado nem copiado.
          </p>
          <div class="browser-actions" style="margin:0;flex-wrap:wrap;gap:8px;">
            <button type="button" class="secondary-btn" id="cfg-gd-toggle-saved-client-id" style="min-height:44px;" ${driveBusy ? 'disabled' : ''}>
              ${savedClientIdShown ? 'Ocultar Client ID salvo' : 'Mostrar Client ID salvo'}
            </button>
            <button type="button" class="secondary-btn" id="cfg-gd-copy-saved-client-id" style="min-height:44px;" ${driveBusy ? 'disabled' : ''}>
              Copiar Client ID salvo
            </button>
          </div>
          ${savedClientIdShown ? `
          <input
            type="text"
            class="map-select"
            id="cfg-gd-saved-client-id"
            value="${escapeHtml(savedClientIdShown)}"
            readonly
            autocomplete="off"
            aria-label="Client ID salvo inteiro"
            style="width:100%;box-sizing:border-box;margin-top:8px;"
          />` : ''}
        </div>` : ''}

        <div style="border-top:1px solid var(--border);margin:12px 0 0;padding-top:12px;">
          <div class="row-title">Configurações entre aparelhos</div>
          <p class="row-sub" style="margin:5px 0 8px;">
            Envia <strong>todas as configurações</strong> deste aparelho (tema, fontes, Mapas, caneta e conjuntos de cores, busca, Estúdio Visual, Harpa, voz, prioridades e o restante) para o outro aparelho receber e aplicar, sem baixar a Biblioteca nem os arquivos das pastas. <strong>Chaves de API nunca são enviadas</strong> e as já cadastradas no aparelho que recebe não são apagadas; módulos das pastas mysword continuam independentes em cada aparelho. No tablet, toque em enviar; no celular, toque em receber.
          </p>
          <div class="browser-actions" style="margin:0;flex-wrap:wrap;gap:8px;">
            <button type="button" class="primary-btn" id="cfg-settings-send" ${driveBusy || !connected ? 'disabled' : ''}>
              Enviar configurações agora
            </button>
            <button type="button" class="primary-btn" id="cfg-settings-receive" ${driveBusy || !connected ? 'disabled' : ''}>
              Receber configurações neste aparelho
            </button>
          </div>
          ${connected ? '' : '<p class="row-sub" style="margin:8px 0 0;">Conecte o Google Drive neste aparelho (botão Conectar Google Drive logo abaixo) para enviar ou receber configurações.</p>'}
        </div>

        ${(() => {
          const sync = getDeviceSyncState();
          const lastSyncStr = formatDateBr(sync.lastAt);
          return `
        <div style="border-top:1px solid var(--border);margin:12px 0 0;padding-top:12px;">
          <div class="row-title">Sincronização entre aparelhos</div>
          <p class="row-sub" style="margin:5px 0 8px;">
            Notas, textos do Editor, marcações e as marcações da Biblioteca sincronizam entre o tablet e o celular pelo Google Drive (arquivo próprio em <strong>EstudoBiblicoDigital/Sincronizacao/</strong>), depois da abertura, a cada 15 minutos com o aplicativo aberto e ao voltar ao primeiro plano. <strong>Os módulos das pastas mysword de cada aparelho são independentes</strong> e não são enviados por esta sincronização; Arquivos de livro, arquivos do aparelho e preferências também ficam fora; marcação de livro ainda não catalogado no outro aparelho fica guardada e entra quando o livro aparecer. Editar a mesma nota ou texto nos dois aparelhos ao mesmo tempo vale a edição mais recente.
          </p>
          <div class="browser-path" style="margin:0 0 9px;">
            ${lastSyncStr ? `<div><strong>Última sincronização:</strong> ${escapeHtml(lastSyncStr)}</div>` : '<div>Ainda não sincronizou neste aparelho.</div>'}
            ${sync.lastError ? `<div style="color:#b91c1c;font-weight:600;">Último erro: ${escapeHtml(sync.lastError)}</div>` : ''}
            ${connected ? '' : '<div>Conecte o Google Drive neste aparelho (botão Conectar Google Drive logo abaixo) para sincronizar.</div>'}
          </div>
          <label style="display:flex;align-items:center;gap:10px;min-height:44px;cursor:pointer;">
            <input type="checkbox" id="cfg-device-sync-auto" ${sync.enabled ? 'checked' : ''} style="width:22px;height:22px;" />
            <span>Sincronizar automaticamente entre aparelhos</span>
          </label>
          <div class="browser-actions" style="margin:4px 0 0;flex-wrap:wrap;">
            <button type="button" class="primary-btn" id="cfg-device-sync-now" ${driveBusy ? 'disabled' : ''}>
              Sincronizar notas, Editor e marcações agora
            </button>
          </div>
        </div>`;
        })()}

        ${needCredForm ? `
          <form id="cfg-gd-login-form" style="display:flex;flex-direction:column;gap:8px;margin-top:6px;">
            <label style="display:flex;flex-direction:column;gap:4px;">
              <span class="section-label" style="margin:0;">
                Client ID OAuth 2.0 (App para computador)${driveStatus.clientIdSaved ? ` — salvo: ${escapeHtml(driveStatus.clientIdHint)}` : ''}
              </span>
              <input
                type="text"
                class="map-select"
                id="cfg-gd-client-id"
                placeholder="${driveStatus.clientIdSaved ? 'Deixe vazio para reutilizar o Client ID salvo' : 'xxxxxxxxxxxx.apps.googleusercontent.com'}"
                autocomplete="off"
              />
              ${driveStatus.clientIdSaved ? '<span class="row-sub">O Client ID salvo inteiro pode ser mostrado ou copiado no bloco “Client ID salvo”, nesta mesma seção de Backup.</span>' : ''}
            </label>
            <label style="display:flex;flex-direction:column;gap:4px;">
              <span class="section-label" style="margin:0;">Client Secret${driveStatus.clientSecretSaved ? ' — salvo neste aparelho' : ' (obrigatório neste cliente)'}</span>
              <input
                type="password"
                class="map-select"
                id="cfg-gd-client-secret"
                placeholder="${driveStatus.clientSecretSaved ? 'Deixe vazio para reutilizar o Client Secret salvo' : 'GOCSPX-...'}"
                autocomplete="off"
              />
              <span class="row-sub">Sem o Client Secret o Google autoriza no navegador, mas recusa concluir a conexão. Pegue o do mesmo cliente em console.cloud.google.com → APIs e serviços → Credenciais. Ele não é mostrado nem copiado do outro aparelho.</span>
            </label>
            <div class="browser-actions" style="margin:0;">
              <button type="submit" class="primary-btn" ${driveBusy ? 'disabled' : ''}>
                ${connected || driveAuthExpired ? 'Reconectar Google Drive' : 'Conectar Google Drive'}
              </button>
            </div>
          </form>
        ` : ''}
    `;
  }

  function backupSummary() {
    if (driveBusy) return driveBusyLabel || 'sincronizando…';
    if (!driveStatus) return 'verificando…';
    if (!driveStatus.supported) return 'só no Android';
    if (driveAuthExpired) return 'autorização expirada';
    if (!driveStatus.connected) return 'não conectado';
    if (!driveStatus.canReadDriveModules) return 'falta autorizar a leitura';
    return appFoldersPreview
      ? `Drive · ${formatBytes(appFoldersPreview.totalBytes)}`
      : 'Drive conectado';
  }

  function renderDataTab() {
    ensureOfflineStatusLoaded(false);
    ensureDriveStatusLoaded(false);
    ensureAppFoldersPreview(false);

    const histBible = loadUnifiedHistory('bible').length;
    const histCmt = loadUnifiedHistory('commentary').length;
    const histDict = loadUnifiedHistory('dictionary').length;
    const totalHist = histBible + histCmt + histDict;

    let offlineCardHtml = '<p class="row-sub" style="margin:6px 0 0;">Verificando armazenamento offline...</p>';
    if (offlineStatus) {
      if (!offlineStatus.supported) {
        offlineCardHtml = '<p class="row-sub" style="margin:6px 0 0;">Armazenamento IndexedDB indisponível neste ambiente.</p>';
      } else {
        const downloadedPkgs = (offlineStatus.packages || []).filter((p) => p.downloaded).length;
        const customCount = (offlineStatus.customGeoLayers || []).length;
        offlineCardHtml = `
          <div style="display:flex;flex-direction:column;gap:8px;margin-top:8px;">
            <div class="browser-path" style="margin:0;">
              <strong>Total salvo offline:</strong> ${escapeHtml(offlineStatus.formattedTotal || '0 B')}
              • ${downloadedPkgs} ${Number(downloadedPkgs)===1?'pacote':'pacotes'} GeoJSON
              ${customCount > 0 ? ` • ${customCount} ${Number(customCount)===1?'camada':'camadas'} importada(s)` : ''}
              ${offlineStatus.cachedMediaCount > 0 ? ` • ${offlineStatus.cachedMediaCount} ${Number(offlineStatus.cachedMediaCount)===1?'foto':'fotos'} aérea(s) (${escapeHtml(offlineStatus.cachedMediaFormatted)})` : ''}
            </div>
            <div class="browser-actions" style="margin:0;align-items:center;">
              <button type="button" class="secondary-btn" id="cfg-refresh-offline">Atualizar uso</button>
              ${dataDotsBtn('cfg-offline-menu', 'Mais opções do armazenamento offline')}
            </div>
          </div>
        `;
      }
    }

    const offlineSummary = clearingOffline
      ? 'limpando…'
      : offlineStatus
        ? (offlineStatus.supported ? (offlineStatus.formattedTotal || '0 B') : 'indisponível')
        : 'verificando…';
    const historicosBody = `
      <div class="cfg-grid-2">
        <div style="display:flex;flex-direction:column;justify-content:space-between;">
          <div>
            <div class="row-title">Históricos da Pesquisa Unificada</div>
            <p class="row-sub" style="margin: 4px 0 10px;font-variant-numeric:tabular-nums;">
              Termos recentes salvos para sugestão rápida: <strong>${histBible.toLocaleString('pt-BR')}</strong> em Bíblias • <strong>${histCmt.toLocaleString('pt-BR')}</strong> em Comentários • <strong>${histDict.toLocaleString('pt-BR')}</strong> em Dicionários.
            </p>
          </div>
          <div class="browser-actions" style="margin:0;align-items:center;">
            ${dataDotsBtn('cfg-hist-menu', 'Opções dos históricos de pesquisa')}
          </div>
        </div>
        <div style="display:flex;flex-direction:column;justify-content:space-between;">
          <div>
            <div class="row-title">Memória de telas e rolagem</div>
            <p class="row-sub" style="margin: 4px 0 10px;">
              Restaura a memória das telas abertas (Estudo, Mapas, Fotos, Linha do Tempo, Personagens, Estúdio Visual, Pesquisa e IA) sem apagar fontes, favoritos nem chaves.
            </p>
          </div>
          <div class="browser-actions" style="margin:0;align-items:center;">
            ${dataDotsBtn('cfg-memory-menu', 'Opções da memória de telas')}
          </div>
        </div>
      </div>`;

    modal.body.innerHTML = `
      ${dataGroupHtml('backup', 'Backup', backupSummary(), renderGoogleDriveBodyHtml())}
      ${dataGroupHtml('armazenamento', 'Armazenamento offline', offlineSummary, `
        <p class="row-sub" style="margin:0 0 6px;">
          Mapas e Fotos Aéreas: pacotes geográficos baixados e pranchas das Fotos Aéreas de 1917–1925 salvas localmente.
        </p>
        ${offlineCardHtml}`)}
      <div data-data-packages-section></div>
      ${dataGroupHtml('historicos', 'Históricos e memória', `${totalHist.toLocaleString('pt-BR')} ${Number(totalHist)===1?'termo':'termos'}`, historicosBody)}
    `;

    modal.body.querySelectorAll('[data-data-group]').forEach((btn) => {
      btn.addEventListener('click', () => toggleDataGroup(btn.getAttribute('data-data-group')));
    });

    const dataPackagesHost = modal.body.querySelector('[data-data-packages-section]');
    if (dataPackagesHost) {
      if (!dataPackagesSection) {
        dataPackagesSection = createDataPackagesSection({
          onToast: (msg) => eventBus.emit(EVENTS.TOAST, msg),
          getOpenGroup: () => openDataGroup,
          onToggleGroup: (id) => toggleDataGroup(id)
        });
      }
      dataPackagesSection.mount(dataPackagesHost);
    }

    // --- Eventos Google Drive ---

    // Conectar/reconectar num caminho só: formulário, botão visível de
    // autorizar a leitura, botão de autorização expirada e menu ⋮.
    // Sem Client ID salvo, mostra o formulário (a opção pedida existe
    // na tela); com ele salvo, abre direto o navegador do Google, que
    // pede o backup e a leitura somente leitura juntos.
    const handleDriveConnect = async ({ clientId = '', clientSecret = '' } = {}) => {
      if (driveBusy) return;
      if (!clientId && !(driveStatus && driveStatus.clientIdSaved)) {
        showDriveCreds = true;
        driveError = 'Informe o Client ID OAuth 2.0 no formulário abaixo e toque em Conectar Google Drive.';
        renderDataTab();
        modal.body.querySelector('#cfg-gd-client-id')?.focus();
        return;
      }
      // Cliente "App para computador" exige o Client Secret na troca
      // do código: sem ele (nem salvo para este Client ID), abrir o
      // navegador só desperdiça o consentimento (Fabio, 22/12/2026).
      if (!clientSecret && (clientId || !(driveStatus && driveStatus.clientSecretSaved))) {
        showDriveCreds = true;
        driveError = 'Falta o Client Secret deste cliente OAuth: sem ele o Google autoriza no navegador, mas recusa concluir a conexão. Pegue o Client Secret do mesmo cliente em console.cloud.google.com → APIs e serviços → Credenciais, cole no campo Client Secret abaixo e toque em Conectar Google Drive.';
        renderDataTab();
        modal.body.querySelector('#cfg-gd-client-secret')?.focus();
        return;
      }
      driveBusy = true;
      driveError = '';
      // Conectar pode trocar o Client ID salvo: o inteiro mostrado
      // antes não pode continuar na tela como se fosse o atual.
      savedClientIdShown = '';
      driveBusyLabel = 'Abrindo navegador para autorizar sua conta Google...';
      renderDataTab();
      try {
        await connectGoogleDrive({ clientId, clientSecret });
        setDriveAuthExpired(false);
        showDriveCreds = false;
        driveStatus = await getGoogleDriveStatus().catch(() => driveStatus);
        driveStatusLoaded = true;
        eventBus.emit(EVENTS.TOAST, driveStatus && driveStatus.canReadDriveModules
          ? 'Google Drive conectado e leitura autorizada. Em Fontes → Módulos do Drive, toque em Procurar atualização de módulos.'
          : 'Google Drive conectado, mas a leitura e o envio não foram autorizados. Toque em Reconectar e autorizar leitura e envio do Drive e aceite na tela do Google.');
      } catch (err) {
        await noteDriveError(err, 'Falha ao conectar com o Google Drive.');
        await ensureDriveStatusLoaded(true).catch(() => {});
      } finally {
        driveBusy = false;
        driveBusyLabel = '';
        if (isModalOpen() && isTabActive('data')) renderDataTab();
      }
    };

    modal.body.querySelector('#cfg-gd-login-form')?.addEventListener('submit', (ev) => {
      ev.preventDefault();
      const clientId = (modal.body.querySelector('#cfg-gd-client-id')?.value || '').trim();
      const clientSecret = (modal.body.querySelector('#cfg-gd-client-secret')?.value || '').trim();
      handleDriveConnect({ clientId, clientSecret });
    });

    // Mostrar/copiar o Client ID salvo inteiro (Fabio, 22/12/2026):
    // a máscara do status não basta para colar no outro aparelho.
    // Só o Client ID sai do nativo, a pedido do toque; o Client
    // Secret nunca é mostrado, copiado nem registrado.
    const copySavedClientIdText = async (text) => {
      try {
        if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
          await navigator.clipboard.writeText(text);
          return true;
        }
      } catch (err) { /* tenta o caminho nativo abaixo */ }
      try {
        if (typeof nativeBridge.writeClipboard === 'function') {
          const res = await nativeBridge.writeClipboard(text);
          return Boolean(res && (res.ok === undefined || res.ok));
        }
      } catch (err) { /* sem área de transferência: mostra para copiar na mão */ }
      return false;
    };

    modal.body.querySelector('#cfg-gd-toggle-saved-client-id')?.addEventListener('click', async () => {
      if (savedClientIdShown) {
        savedClientIdShown = '';
        renderDataTab();
        return;
      }
      try {
        savedClientIdShown = await getSavedGoogleDriveClientId();
      } catch (err) {
        eventBus.emit(EVENTS.TOAST, userErrorMessage(err, 'Não foi possível mostrar o Client ID salvo.'));
        return;
      }
      if (isModalOpen() && isTabActive('data')) renderDataTab();
    });

    modal.body.querySelector('#cfg-gd-copy-saved-client-id')?.addEventListener('click', async () => {
      let clientId = savedClientIdShown;
      try {
        if (!clientId) clientId = await getSavedGoogleDriveClientId();
      } catch (err) {
        eventBus.emit(EVENTS.TOAST, userErrorMessage(err, 'Não foi possível copiar o Client ID salvo.'));
        return;
      }
      if (await copySavedClientIdText(clientId)) {
        eventBus.emit(EVENTS.TOAST, 'Client ID salvo copiado inteiro. Cole no outro aparelho, no campo Client ID OAuth 2.0.');
        return;
      }
      // Sem área de transferência: mostra inteiro e seleciona, para
      // copiar com toque longo — nunca finge que copiou.
      savedClientIdShown = clientId;
      if (isModalOpen() && isTabActive('data')) {
        renderDataTab();
        const shownInput = modal.body.querySelector('#cfg-gd-saved-client-id');
        if (shownInput) {
          shownInput.focus();
          shownInput.select();
        }
      }
      eventBus.emit(EVENTS.TOAST, 'Não foi possível copiar automaticamente. O Client ID salvo está mostrado inteiro: toque longo nele para copiar.');
    });

    modal.body.querySelector('#cfg-gd-authorize-read')?.addEventListener('click', () => {
      handleDriveConnect();
    });

    const handleDriveBackup = async (forceFull) => {
      if (driveBusy) return;
      const preview = await ensureAppFoldersPreview(true);
      const previewLine = preview
        ? `${Number(preview.fileCount || 0).toLocaleString('pt-BR')} arquivo(s) das pastas do aplicativo, ${formatBytes(preview.totalBytes)}, além de Biblioteca, Cadernos, Traduções e Preferências.`
        : 'Não foi possível contar antes os arquivos das pastas do aplicativo.';
      if (!window.confirm(`Fazer backup no Google Drive?\n\n${previewLine}\n\nFicam fora a biblioteca do cartão (ex.: gospel/), a pasta mysword/ e chaves de API.`)) return;
      driveBusy = true;
      driveError = '';
      driveBusyLabel = forceFull
        ? 'Enviando backup completo para EstudoBiblicoDigital/...'
        : 'Verificando alterações (SHA-256) e enviando backup incremental...';
      renderDataTab();
      let lastPercent = -1;
      try {
        const res = await runGoogleDriveBackup({
          forceFull,
          onProgress: (ev) => {
            const percent = Number(ev && ev.percent) || 0;
            if (percent === lastPercent) return;
            lastPercent = percent;
            driveBusyLabel = `Pastas do aplicativo: ${percent}% — ${Number(ev.current || 0).toLocaleString('pt-BR')} de ${Number(ev.total || 0).toLocaleString('pt-BR')} arquivo(s) conferido(s).`;
            const labelEl = modal.body.querySelector('[data-drive-busy-label]');
            if (labelEl) labelEl.textContent = driveBusyLabel;
            const summaryEl = modal.body.querySelector('[data-data-summary="backup"]');
            if (summaryEl) summaryEl.textContent = driveBusyLabel;
          }
        });
        setDriveAuthExpired(false);
        eventBus.emit(EVENTS.TOAST, `Backup no Google Drive concluído: ${(res && res.summary) || 'OK'}.`);
        await ensureDriveStatusLoaded(true);
      } catch (err) {
        await noteDriveError(err, 'Erro ao enviar backup para o Google Drive.');
      } finally {
        driveBusy = false;
        driveBusyLabel = '';
        if (isModalOpen() && isTabActive('data')) renderDataTab();
      }
    };

    modal.body.querySelector('#cfg-gd-reconnect')?.addEventListener('click', () => {
      handleDriveConnect();
    });
    modal.body.querySelector('#cfg-gd-backup-inc')?.addEventListener('click', () => handleDriveBackup(false));

    modal.body.querySelector('#cfg-device-sync-auto')?.addEventListener('change', (ev) => {
      setDeviceSyncEnabled(Boolean(ev.target.checked));
      eventBus.emit(EVENTS.TOAST, ev.target.checked
        ? 'Sincronização automática entre aparelhos ligada.'
        : 'Sincronização automática entre aparelhos desligada. O botão manual continua funcionando.');
    });
    modal.body.querySelector('#cfg-device-sync-now')?.addEventListener('click', async () => {
      if (driveBusy) return;
      driveBusy = true;
      driveBusyLabel = 'Sincronizando notas, Editor e marcações...';
      driveError = '';
      if (isModalOpen() && isTabActive('data')) renderDataTab();
      try {
        await syncDeviceDataNow({ manual: true });
        eventBus.emit(EVENTS.TOAST, 'Notas, Editor e marcações (inclusive da Biblioteca) sincronizados entre os aparelhos.');
      } catch (err) {
        await noteDriveError(err, 'Erro ao sincronizar notas, Editor e marcações (inclusive da Biblioteca).');
      } finally {
        driveBusy = false;
        driveBusyLabel = '';
        if (isModalOpen() && isTabActive('data')) renderDataTab();
      }
    });

    modal.body.querySelector('#cfg-settings-send')?.addEventListener('click', async () => {
      if (driveBusy) return;
      driveBusy = true;
      driveBusyLabel = 'Enviando todas as configurações para o Google Drive...';
      driveError = '';
      if (isModalOpen() && isTabActive('data')) renderDataTab();
      try {
        const res = await sendSettingsToDrive();
        eventBus.emit(EVENTS.TOAST,
          `Configurações enviadas: ${Number(res.settingsCount || 0).toLocaleString('pt-BR')} item(ns). No celular, toque em "Receber configurações neste aparelho".`);
      } catch (err) {
        await noteDriveError(err, 'Erro ao enviar as configurações.');
      } finally {
        driveBusy = false;
        driveBusyLabel = '';
        if (isModalOpen() && isTabActive('data')) renderDataTab();
      }
    });

    modal.body.querySelector('#cfg-settings-receive')?.addEventListener('click', async () => {
      if (driveBusy) return;
      if (!window.confirm('Receber as configurações enviadas pelo outro aparelho e aplicar neste? Tema, fontes e as demais configurações passam a ser as enviadas. Chaves de API já cadastradas aqui não são apagadas e nenhum módulo é alterado.')) return;
      driveBusy = true;
      driveBusyLabel = 'Baixando e aplicando as configurações...';
      driveError = '';
      if (isModalOpen() && isTabActive('data')) renderDataTab();
      try {
        const res = await receiveSettingsFromDrive();
        const origem = res.fromDevice ? ` do ${res.fromDevice}` : '';
        const quando = res.sentAt ? ` enviadas em ${formatDateBr(res.sentAt)}` : '';
        eventBus.emit(EVENTS.TOAST,
          `Configurações${origem}${quando} aplicadas: ${Number(res.settingsCount || 0).toLocaleString('pt-BR')} item(ns).`);
        if (window.confirm('Configurações aplicadas! Deseja recarregar o aplicativo agora para valer em todas as telas?')) {
          window.location.reload();
        }
      } catch (err) {
        await noteDriveError(err, 'Erro ao receber as configurações.');
      } finally {
        driveBusy = false;
        driveBusyLabel = '';
        if (isModalOpen() && isTabActive('data')) renderDataTab();
      }
    });

    const handleDriveRestore = async () => {
      if (driveBusy) return;
      if (!window.confirm('Restaurar o backup salvo no Google Drive (Biblioteca, Cadernos, Traduções, Preferências e todos os arquivos das pastas do aplicativo, substituindo os de mesmo caminho)? Backup antigo, sem manifesto das pastas, restaura só os itens antigos.')) {
        return;
      }
      driveBusy = true;
      driveError = '';
      driveBusyLabel = 'Baixando e validando backup do Google Drive...';
      renderDataTab();
      try {
        let lastRestorePercent = -1;
        const res = await runGoogleDriveRestore({
          onProgress: (ev) => {
            const percent = Number(ev && ev.percent) || 0;
            if (percent === lastRestorePercent) return;
            lastRestorePercent = percent;
            driveBusyLabel = `Restaurando pastas do aplicativo: ${percent}% — ${Number(ev.current || 0).toLocaleString('pt-BR')} de ${Number(ev.total || 0).toLocaleString('pt-BR')} arquivo(s).`;
            const labelEl = modal.body.querySelector('[data-drive-busy-label]');
            if (labelEl) labelEl.textContent = driveBusyLabel;
            const summaryEl = modal.body.querySelector('[data-data-summary="backup"]');
            if (summaryEl) summaryEl.textContent = driveBusyLabel;
          }
        });
        await ensureDriveStatusLoaded(true);
        const parts = [];
        if (res.libraryRestored) parts.push('Biblioteca');
        if (res.notebooksCount > 0) parts.push(`${res.notebooksCount} ${Number(res.notebooksCount)===1?'caderno':'cadernos'}`);
        if (res.translationsCount > 0) parts.push(`${res.translationsCount} tradução(ões)`);
        if (res.prefsCount > 0) parts.push('Preferências');
        if (res.authorialCount > 0 || res.richStudiesCount > 0) {
          parts.push('Notas, estudos e dados autorais (mesclados, sem apagar os deste aparelho)');
        }
        if (res.exegesisRestored) parts.push('Anotações do Estudo e Lousa');
        if (res.appFiles && res.appFiles.manifestFound) {
          parts.push(`${Number(res.appFiles.restoredCount || 0).toLocaleString('pt-BR')} arquivo(s) das pastas conferido(s) por SHA-256`);
        }
        // B1: mensagem decidida pela lista por item, nunca sucesso vazio.
        const restoreItems = Array.isArray(res.items) ? res.items : [];
        const doneItems = restoreItems.filter((i) => i.estado === 'restaurado');
        const missingItems = restoreItems.filter((i) => i.estado !== 'restaurado');
        let msg;
        if (!doneItems.length) {
          const anyWritten = restoreItems.some((i) => Number(i.obtido) > 0);
          msg = anyWritten
            ? `Nada foi restaurado por completo. Faltou: ${missingItems.map((i) => `${i.nome} (${i.estado})`).join(', ')}.`
            : `Nada foi restaurado do Google Drive e nada foi alterado. Faltou: ${missingItems.map((i) => `${i.nome} (${i.estado})`).join(', ') || 'itens do backup'}.`;
        } else if (missingItems.length) {
          msg = `Restaurado em parte: ${doneItems.length} de ${restoreItems.length} itens (${doneItems.map((i) => i.nome).join(', ')}). Faltou: ${missingItems.map((i) => `${i.nome} (${i.estado})`).join(', ')}.`;
        } else {
          msg = `Restaurado do Google Drive: ${parts.length ? parts.join(', ') : doneItems.map((i) => i.nome).join(', ')}.`;
        }
        eventBus.emit(EVENTS.TOAST, msg);
        const restoredSomething = doneItems.length > 0;
        if (restoredSomething && window.confirm('Dados restaurados! Deseja recarregar o aplicativo agora para aplicar tudo (notas, estudos, Lousa, cadernos e preferências)?')) {
          window.location.reload();
        }
      } catch (err) {
        await noteDriveError(err, 'Erro ao restaurar backup do Google Drive.');
      } finally {
        driveBusy = false;
        driveBusyLabel = '';
        if (isModalOpen() && isTabActive('data')) renderDataTab();
      }
    };

    const handleDriveDisconnect = async () => {
      if (driveBusy) return;
      if (!window.confirm('Desconectar a conta Google Drive deste aplicativo? Os arquivos já salvos na nuvem não serão apagados.')) {
        return;
      }
      try {
        await disconnectGoogleDrive();
        setDriveAuthExpired(false);
        driveError = '';
        eventBus.emit(EVENTS.TOAST, 'Google Drive desconectado.');
        await ensureDriveStatusLoaded(true);
      } catch (err) {
        driveError = userErrorMessage(err, 'Erro ao desconectar.');
      }
      if (isModalOpen() && isTabActive('data')) renderDataTab();
    };

    const handleLocalLibraryBackup = () => {
      const host = document.createElement('div');
      document.body.appendChild(host);
      openLocalBackupDialog({
        dialogHostEl: host,
        onClose: () => host.remove(),
        onToast: (msg) => eventBus.emit(EVENTS.TOAST, msg),
        onRestored: async () => { host.remove(); }
      });
    };

    modal.body.querySelector('#cfg-backup-menu')?.addEventListener('click', (ev) => {
      const connected = Boolean(driveStatus && driveStatus.connected) && !driveAuthExpired;
      const needsReadAuth = connected && !(driveStatus && driveStatus.canReadDriveModules);
      openDataMenu(ev.currentTarget, [
        ...(driveAuthExpired || !connected ? [
          { label: 'Conectar Google Drive', disabled: driveBusy,
            action: () => handleDriveConnect() }
        ] : []),
        ...(needsReadAuth ? [
          { label: 'Reconectar e autorizar leitura e envio do Drive', disabled: driveBusy,
            action: () => handleDriveConnect() }
        ] : []),
        { label: 'Backup local da Biblioteca (.eblib)', disabled: driveBusy, action: handleLocalLibraryBackup },
        ...(connected ? [
          { label: 'Forçar backup completo', disabled: driveBusy, action: () => handleDriveBackup(true) },
          { label: 'Restaurar do Drive', disabled: driveBusy, action: handleDriveRestore },
          ...(!needsReadAuth ? [
            { label: 'Reconectar Google Drive', disabled: driveBusy,
              action: () => handleDriveConnect() }
          ] : []),
          { label: showDriveCreds ? 'Ocultar Client ID' : 'Trocar Client ID', disabled: driveBusy,
            action: () => { showDriveCreds = !showDriveCreds; renderDataTab(); } },
          { label: 'Desconectar', danger: true, disabled: driveBusy, action: handleDriveDisconnect }
        ] : []),
        ...(driveAuthExpired ? [
          { label: 'Desconectar', danger: true, disabled: driveBusy, action: handleDriveDisconnect }
        ] : [])
      ]);
    });

    // --- Eventos Offline / Históricos / Memória ---
    modal.body.querySelector('#cfg-refresh-offline')?.addEventListener('click', () => {
      ensureOfflineStatusLoaded(true);
    });

    const handleClearOffline = async () => {
      if (clearingOffline) return;
      if (!window.confirm(`Limpar o cache offline de mapas e fotos aéreas (${(offlineStatus && offlineStatus.formattedTotal) || '0 B'})? Pacotes e fotos salvos serão apagados do aparelho.`)) return;
      clearingOffline = true;
      renderDataTab();
      try {
        await clearAllOfflineGeoData();
        eventBus.emit(EVENTS.TOAST, 'Cache offline de mapas e fotos limpo.');
        await ensureOfflineStatusLoaded(true);
      } catch (err) {
        eventBus.emit(EVENTS.TOAST, (err && err.message) || 'Erro ao limpar cache offline.');
      } finally {
        clearingOffline = false;
        if (isModalOpen() && isTabActive('data')) renderDataTab();
      }
    };
    modal.body.querySelector('#cfg-offline-menu')?.addEventListener('click', (ev) => {
      openDataMenu(ev.currentTarget, [{
        label: clearingOffline ? 'Limpando cache offline…' : 'Limpar cache offline',
        danger: true,
        disabled: clearingOffline || !(offlineStatus && offlineStatus.totalBytes > 0),
        action: handleClearOffline
      }]);
    });

    modal.body.querySelector('#cfg-hist-menu')?.addEventListener('click', (ev) => {
      openDataMenu(ev.currentTarget, [{
        label: `Limpar históricos (${totalHist.toLocaleString('pt-BR')})`,
        danger: true,
        disabled: totalHist <= 0,
        action: () => {
          if (!window.confirm(`Limpar os ${totalHist.toLocaleString('pt-BR')} ${Number(totalHist)===1?'termo':'termos'} dos históricos de pesquisa?`)) return;
          clearUnifiedHistory('bible');
          clearUnifiedHistory('commentary');
          clearUnifiedHistory('dictionary');
          eventBus.emit(EVENTS.TOAST, 'Históricos de pesquisa limpos.');
          renderDataTab();
        }
      }]);
    });

    modal.body.querySelector('#cfg-memory-menu')?.addEventListener('click', (ev) => {
      openDataMenu(ev.currentTarget, [{
        label: 'Restaurar memória de telas',
        action: () => {
          if (!window.confirm('Restaurar a memória das telas abertas? Fontes, favoritos e chaves não são apagados.')) return;
          setActiveWorkspace('bible');
          setWorkspaceScroll('bible', 0);
          setWorkspaceScroll('commentary', 0);
          setWorkspaceScroll('dictionary', 0);
          patchWorkspaceState('maps', { lat: null, lng: null, zoom: null, placeName: '', pinScopeMode: 'verse', viewMode: 'geo', overlayCleared: false, overlayRowid: 0 });
          patchWorkspaceState('photos', { tab: 'local', query: '', plateId: '', entryRowid: 0 });
          patchWorkspaceState('timeline', { mode: 'timeline', eventId: 0, era: 'all', query: '', scrollTop: 0 });
          patchWorkspaceState('people', { mode: 'search', personId: 0, groupIndex: -1, groupCategory: 'all', groupQuery: '', searchQuery: '', selectedGroupIdx: -1, filterGender: '', filterProper: 'all', timelineEra: 'all', scrollTop: 0 });
          patchWorkspaceState('visual_studio', { tab: 'words', scrollTop: 0, sub: {} });
          patchWorkspaceState('gemini_ai', { view: 'chat', scrollTop: 0 });
          patchWorkspaceState('search', { query: '', refineQuery: '', selectedGroupVal: '', scrollTop: 0 });
          patchWorkspaceState('exegesis', { catalogTab: 'dictionaries' });
          flushWorkspaceState();
          eventBus.emit(EVENTS.TOAST, 'Memória de telas restaurada.');
        }
      }]);
    });
  }

  return {
    renderPrioritiesTab,
    renderDataTab
  };
}

// FIM settings-reading-prio-tabs.js

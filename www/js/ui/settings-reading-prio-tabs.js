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
import {
  getGoogleDriveStatus,
  connectGoogleDrive,
  disconnectGoogleDrive,
  runGoogleDriveBackup,
  runGoogleDriveRestore,
  getAppFoldersBackupPreview
} from '../formats/google-drive-backup-service.js';
import {
  checkDriveModuleUpdates,
  isAutoDownloadEnabled,
  setAutoDownloadEnabled,
  lastDriveModuleCheck
} from '../formats/drive-module-updates.js';
import { triggerDownloadInboxCheck } from './inbox-organizer-modal.js';
import { openLocalBackupDialog } from './library-dialogs.js';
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
  // Módulos do Drive (pasta "Módulos criados"): estado da busca manual.
  let driveModulesBusy = false;
  let driveModulesLabel = '';
  let driveModulesResult = null;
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

  async function ensureDriveStatusLoaded(force = false) {
    if (driveStatusLoaded && !force) return;
    driveStatusLoaded = true;
    try {
      const res = await getGoogleDriveStatus();
      if (!isModalOpen()) return;
      driveStatus = res || null;
      if (isTabActive('data')) {
        renderDataTab();
      }
    } catch (err) {
      driveStatus = { supported: false, connected: false };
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
    const lastBkpStr = formatDateBr(driveStatus.lastBackupAt);
    const lastResStr = formatDateBr(driveStatus.lastRestoreAt);
    const needCredForm = !connected || showDriveCreds || driveAuthExpired;

    return `
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
          <div class="row-title">Backup na Nuvem (Google Drive)</div>
          <span style="font-size:12px;font-weight:700;padding:2px 8px;border-radius:6px;border:1px solid var(--border);background:${driveAuthExpired ? 'rgba(185,28,28,0.12)' : connected ? 'rgba(21,128,61,0.14)' : 'var(--bg-app)'};color:${driveAuthExpired ? '#b91c1c' : connected ? '#15803d' : 'var(--text-muted)'};">
            ${driveAuthExpired ? 'Autorização expirada' : connected ? 'Conectado' : 'Não conectado'}
          </span>
        </div>

        <p class="row-sub" style="margin:5px 0 8px;">
          Salva incrementalmente (envia só o que mudou) na pasta <strong>EstudoBiblicoDigital/</strong> usando <code>drive.file</code> para o backup e leitura (<code>drive.readonly</code>) só para enxergar a pasta Módulos criados: Biblioteca v6 (.eblib), Cadernos, Traduções PT-BR, Preferências e <strong>os arquivos de EstudoBiblico/ e Documents/EstudoBiblico/</strong> (módulos, bancos, backups e dados salvos), com manifesto e conferência de cada arquivo. Ficam fora a biblioteca do cartão (ex.: gospel/), a pasta mysword/, <strong>os arquivos convertidos</strong> (pastas Exportacoes/ e PDFs_Separados/ e PDFs corrigidos gerados) e <strong>chaves de API, que nunca são enviadas</strong>.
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
            </label>
            <label style="display:flex;flex-direction:column;gap:4px;">
              <span class="section-label" style="margin:0;">Client Secret (opcional se o Google exigir no seu projeto)</span>
              <input
                type="password"
                class="map-select"
                id="cfg-gd-client-secret"
                placeholder="GOCSPX-... (opcional)"
                autocomplete="off"
              />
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
    return appFoldersPreview
      ? `Drive · ${formatBytes(appFoldersPreview.totalBytes)}`
      : 'Drive conectado';
  }

  function driveModulesSummary() {
    if (driveModulesBusy) return driveModulesLabel || 'procurando…';
    if (!driveStatus) return 'verificando…';
    if (!driveStatus.supported) return 'só no Android';
    if (!driveStatus.connected || driveAuthExpired) return 'Drive não conectado';
    if (!driveStatus.canReadDriveModules) return 'falta autorizar a leitura';
    const last = driveModulesResult || lastDriveModuleCheck();
    if (last && last.at) {
      const pending = Number(last.pendingCount) || 0;
      const downloaded = Number(last.downloadedCount) || 0;
      if (downloaded) return `${downloaded} baixado(s) · ${formatDateBr(last.at)}`;
      if (pending) return `${pending} aguardando · ${formatDateBr(last.at)}`;
      return `atualizado · ${formatDateBr(last.at)}`;
    }
    return 'procurar atualização';
  }

  function renderDriveModulesBodyHtml() {
    const connected = Boolean(driveStatus && driveStatus.connected) && !driveAuthExpired;
    const canRead = connected && Boolean(driveStatus.canReadDriveModules);
    const last = driveModulesResult || lastDriveModuleCheck();
    const autoDownload = isAutoDownloadEnabled();
    return `
      <div class="row-title">Módulos criados no Google Drive</div>
      <p class="row-sub" style="margin:5px 0 8px;">
        Procura na pasta <strong>Módulos criados</strong> do seu Drive (subpastas Bíblia, Dicionários e Comentários),
        compara a versão do nome do arquivo (ex.: <code>_v1.1</code>) com a instalada e baixa a mais nova direto
        para <strong>EstudoBiblico/Download</strong>, onde o aplicativo registra o módulo. A versão antiga continua
        no aparelho e nada é apagado do Drive. A verificação roda sozinha a cada abertura e de tempos em tempos
        com o aplicativo aberto.
      </p>
      ${!connected ? `
        <p class="row-sub" style="margin:0 0 8px;">Conecte o Google Drive no grupo <strong>Backup</strong> acima para ativar.</p>
      ` : !canRead ? `
        <div class="browser-path" style="margin:0 0 9px;border-color:#b45309;color:#b45309;font-weight:600;">
          Falta autorizar a leitura do Drive: a pasta Módulos criados foi criada fora do aplicativo e a permissão
          antiga do backup não a enxerga. Toque em Reconectar no grupo Backup e autorize a leitura uma vez.
        </div>
      ` : ''}
      ${driveModulesBusy ? `
        <div class="browser-path" data-drive-modules-label style="margin:0 0 9px;color:var(--accent);font-weight:600;">
          ${escapeHtml(driveModulesLabel || 'Procurando módulos no Google Drive...')}
        </div>
      ` : last && last.message ? `
        <div class="browser-path" style="margin:0 0 9px;">
          ${last.at ? `<div><strong>Última verificação:</strong> ${escapeHtml(formatDateBr(last.at))}</div>` : ''}
          <div>${escapeHtml(last.message)}</div>
        </div>
      ` : ''}
      <div class="browser-actions" style="margin:0 0 8px;flex-wrap:wrap;align-items:center;">
        <button type="button" class="primary-btn" id="cfg-drive-modules-check" ${driveModulesBusy || !canRead ? 'disabled' : ''}>
          Procurar atualização de módulos
        </button>
        <label style="display:inline-flex;align-items:center;gap:6px;font-size:13px;">
          <input type="checkbox" id="cfg-drive-modules-auto" ${autoDownload ? 'checked' : ''} />
          Baixar automaticamente quando achar versão nova
        </label>
      </div>
    `;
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
      ${dataGroupHtml('modulos-drive', 'Módulos do Drive', driveModulesSummary(), renderDriveModulesBodyHtml())}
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

    modal.body.querySelector('#cfg-gd-login-form')?.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      if (driveBusy) return;
      const clientId = (modal.body.querySelector('#cfg-gd-client-id')?.value || '').trim();
      const clientSecret = (modal.body.querySelector('#cfg-gd-client-secret')?.value || '').trim();
      driveBusy = true;
      driveError = '';
      driveBusyLabel = 'Abrindo navegador para autorizar sua conta Google...';
      renderDataTab();
      try {
        await connectGoogleDrive({ clientId, clientSecret });
        setDriveAuthExpired(false);
        showDriveCreds = false;
        eventBus.emit(EVENTS.TOAST, 'Google Drive conectado com sucesso!');
        await ensureDriveStatusLoaded(true);
      } catch (err) {
        await noteDriveError(err, 'Falha ao conectar com o Google Drive.');
      } finally {
        driveBusy = false;
        driveBusyLabel = '';
        if (isModalOpen() && isTabActive('data')) renderDataTab();
      }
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
      showDriveCreds = true;
      renderDataTab();
      modal.body.querySelector('#cfg-gd-login-form')?.requestSubmit();
    });
    modal.body.querySelector('#cfg-gd-backup-inc')?.addEventListener('click', () => handleDriveBackup(false));

    modal.body.querySelector('#cfg-drive-modules-auto')?.addEventListener('change', (ev) => {
      setAutoDownloadEnabled(Boolean(ev.currentTarget.checked));
      eventBus.emit(EVENTS.TOAST, ev.currentTarget.checked
        ? 'Módulos novos do Drive serão baixados automaticamente.'
        : 'Módulos novos do Drive só serão avisados, sem baixar sozinho.');
    });

    modal.body.querySelector('#cfg-drive-modules-check')?.addEventListener('click', async () => {
      if (driveModulesBusy) return;
      driveModulesBusy = true;
      driveModulesLabel = 'Procurando módulos na pasta Módulos criados...';
      renderDataTab();
      try {
        const res = await checkDriveModuleUpdates({
          download: true,
          onProgress: (ev) => {
            const pct = Number(ev && ev.percent) || 0;
            driveModulesLabel = ev && ev.starting
              ? `Baixando ${ev.fileName}...`
              : `Baixando ${ev.fileName}... ${pct}%`;
            const labelEl = modal.body.querySelector('[data-drive-modules-label]');
            if (labelEl) labelEl.textContent = driveModulesLabel;
            const summaryEl = modal.body.querySelector('[data-data-summary="modulos-drive"]');
            if (summaryEl) summaryEl.textContent = driveModulesLabel;
          }
        });
        driveModulesResult = {
          at: Date.now(),
          status: res.status,
          message: res.message,
          pendingCount: (res.updates || []).length,
          downloadedCount: (res.downloaded || []).length
        };
        eventBus.emit(EVENTS.TOAST, res.message);
        if ((res.downloaded || []).length) {
          // Registra já, sem esperar reabrir: mesmo caminho de mover
          // o módulo para EstudoBiblico/Download na mão.
          triggerDownloadInboxCheck();
        }
      } finally {
        driveModulesBusy = false;
        driveModulesLabel = '';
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
        const msg = parts.length
          ? `Restaurado do Google Drive: ${parts.join(', ')}.`
          : 'Backup restaurado do Google Drive.';
        eventBus.emit(EVENTS.TOAST, msg);
        const restoredSomething = parts.length > 0;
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
      openDataMenu(ev.currentTarget, [
        ...(driveAuthExpired || !connected ? [
          { label: 'Conectar Google Drive', disabled: driveBusy,
            action: () => { showDriveCreds = true; renderDataTab(); modal.body.querySelector('#cfg-gd-login-form')?.requestSubmit(); } }
        ] : []),
        { label: 'Backup local da Biblioteca (.eblib)', disabled: driveBusy, action: handleLocalLibraryBackup },
        ...(connected ? [
          { label: 'Forçar backup completo', disabled: driveBusy, action: () => handleDriveBackup(true) },
          { label: 'Restaurar do Drive', disabled: driveBusy, action: handleDriveRestore },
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

/**
 * Abas "Sistema" (Versão, Bancos Embutidos e Logs de Diagnóstico) e "Manual"
 * (Guia completo offline pesquisável) de Configurações.
 */

import { store } from '../core/store.js';
import { eventBus, EVENTS } from '../core/events.js';
import { appLogger } from '../core/logger.js';
import {
  APP_MANUAL_SECTIONS,
  searchManualSections
} from '../core/app-manual-content.js';
import { getPeopleDatasetInfo } from '../formats/people-service.js';
import { getEventsDatasetInfo } from '../formats/events-service.js';
import { getXrefDatasetInfo } from '../formats/xref-service.js';
import { getBiblePlacesStats } from '../formats/map-gazetteer.js';
import { getGeoLayersStats } from '../formats/geo-layers-service.js';
import { getAerialPhotosStats } from '../formats/aerial-photos-service.js';
import { claimMenu, registerMenuCloser, markMenuPanelNested } from './menu-coordinator.js';

const MANUAL_CATEGORIES = Object.freeze([
  'Todas',
  'Navegação',
  'Leitura',
  'Ferramentas',
  'Inteligência Artificial',
  'Sistema'
]);

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatLogClock(ts) {
  try {
    const d = new Date(ts);
    const pad = (n) => String(n).padStart(2, '0');
    return `${pad(d.getDate())}/${pad(d.getMonth() + 1)} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
  } catch (err) {
    return '';
  }
}

function formatVersionBadge(rawVer) {
  const clean = String(rawVer || '').trim();
  if (!clean || clean === '__legacy__') return 'v. anterior';
  if (clean === 'local') return 'v. local';
  return clean.startsWith('v') ? clean : `v${clean}`;
}

async function copyTextSafe(text) {
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch (err) {
    // Segue para fallback de textarea no WebView
  }

  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', 'readonly');
    ta.style.position = 'fixed';
    ta.style.top = '-9999px';
    ta.style.left = '-9999px';
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    ta.setSelectionRange(0, text.length);
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return Boolean(ok);
  } catch (err) {
    return false;
  }
}

export function createSystemManualTabs({
  modal,
  isModalOpen,
  syncTabs
}) {
  let logFilter = 'all'; // 'all' | 'error' | 'warn'
  let logVersionFilter = 'all';
  let checkingLogs = false;
  let showVersionHistory = false;
  // Sistema opção B (Fabio, 19/12/2026): estado primeiro, grupos
  // recolhíveis nascendo fechados, um aberto por vez (§4.23).
  let openSystemGroup = '';
  let systemMenuPanel = null;

  function closeSystemMenu() {
    if (systemMenuPanel) { systemMenuPanel.remove(); systemMenuPanel = null; }
  }
  registerMenuCloser('settings-system', closeSystemMenu, () => systemMenuPanel);

  // Menu ⋮ das ações raras/perigosas: um por vez (coordenador),
  // toque fora fecha, aninhado na folha (não fecha Configurações).
  function openSystemMenu(anchor, items) {
    const wasOpen = Boolean(systemMenuPanel);
    closeSystemMenu();
    if (wasOpen && anchor.dataset.systemMenuOpen === '1') {
      anchor.dataset.systemMenuOpen = '';
      return;
    }
    claimMenu('settings-system', anchor);
    const panel = document.createElement('div');
    panel.className = 'system-menu-panel';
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
        + `color:${item.danger ? '#dc2626' : 'var(--text-main)'};`
        + (item.disabled ? 'opacity:.45;cursor:default;' : '');
      btn.addEventListener('click', () => {
        closeSystemMenu();
        anchor.dataset.systemMenuOpen = '';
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
    systemMenuPanel = panel;
    anchor.dataset.systemMenuOpen = '1';
  }

  function systemGroupHtml(id, title, summary, bodyHtml) {
    const open = openSystemGroup === id;
    return `
      <div style="border:1px solid var(--border);border-radius:14px;margin-bottom:10px;overflow:hidden;
        ${open ? 'background:var(--bg-soft);border-left:4px solid var(--accent);' : 'background:var(--bg-app);'}">
        <button type="button" data-system-group="${id}" aria-expanded="${open}"
          style="display:flex;align-items:center;gap:10px;width:100%;background:none;border:none;cursor:pointer;
          padding:14px 16px;text-align:left;">
          <span style="flex:1;min-width:0;">
            <span style="display:block;font-weight:800;letter-spacing:.02em;font-size:14.5px;text-transform:uppercase;
              color:${open ? 'var(--accent)' : 'var(--text-main)'};">${escapeHtml(title)}</span>
            <span class="row-sub" style="display:block;margin-top:2px;font-size:13.5px;">${escapeHtml(summary)}</span>
          </span>
          <span style="color:var(--text-muted);font-size:15px;">${open ? '&#8743;' : '&#8744;'}</span>
        </button>
        ${open ? `<div style="padding:0 16px 14px;">${bodyHtml}</div>` : ''}
      </div>`;
  }

  let manualQuery = '';
  let manualCategory = 'Todas';
  const manualExpanded = new Set(['topbar_menu', 'bible_reader']);

  // ==========================================================================
  // ABA 6: SISTEMA (Bancos Embutidos, Versão e Logs de Diagnóstico)
  // ==========================================================================
  function renderSystemTab() {
    const stats = appLogger.getStats();
    const buildInfo = appLogger.getBuildInfo();
    const versionHistory = appLogger.getVersionHistory();
    const loggedVersions = appLogger.getLoggedVersions();
    const diag = appLogger.getLastDiagnosticResult();

    const peopleInfo = getPeopleDatasetInfo();
    const eventsInfo = getEventsDatasetInfo();
    const xrefInfo = getXrefDatasetInfo();
    const placesInfo = getBiblePlacesStats();
    const geoInfo = getGeoLayersStats();
    const aerialInfo = getAerialPhotosStats();

    if (logVersionFilter !== 'all' && !loggedVersions.includes(logVersionFilter)) {
      logVersionFilter = 'all';
    }

    const items = appLogger.getLogs({ level: logFilter, version: logVersionFilter });

    const levelColor = (lvl) => {
      if (lvl === 'error') return 'var(--text-red-letter, #c62828)';
      if (lvl === 'warn') return '#b26a00';
      return 'var(--accent)';
    };

    const currentVerBadge = formatVersionBadge(buildInfo.version);
    const metaSubBits = [];
    if (buildInfo.buildDate) metaSubBits.push(`Compilado em ${buildInfo.buildDate}`);
    if (buildInfo.commitSha) metaSubBits.push(`#${buildInfo.commitSha}`);

    const currentChangesHtml = Array.isArray(buildInfo.changes) && buildInfo.changes.length
      ? `
        <div style="margin-top:8px;padding-top:8px;border-top:1px solid var(--border);">
          <div style="font-size:12px;font-weight:700;color:var(--text-muted);text-transform:uppercase;letter-spacing:0.03em;margin-bottom:5px;">
            O que mudou nesta versão
          </div>
          <ul style="margin:0;padding-left:18px;font-family:var(--font-ui);font-size:13px;line-height:1.45;color:var(--text-main);">
            ${buildInfo.changes.slice(0, 6).map((ch) => `
              <li style="margin-bottom:3px;">
                ${escapeHtml(ch.message)}
                ${ch.date ? `<span style="color:var(--text-muted);font-size:11.5px;"> (${escapeHtml(ch.date)})</span>` : ''}
              </li>
            `).join('')}
          </ul>
        </div>
      `
      : '<p class="row-sub" style="margin:6px 0 0;">As notas de alteração são gravadas automaticamente em cada compilação no GitHub Actions.</p>';

    const prevVersions = versionHistory.filter((h) => h && h.version && h.version !== buildInfo.version);
    const historyPanelHtml = showVersionHistory && prevVersions.length
      ? `
        <div style="margin-top:10px;padding-top:8px;border-top:1px solid var(--border);display:flex;flex-direction:column;gap:8px;">
          ${prevVersions.map((verItem) => {
            const chList = Array.isArray(verItem.changes) ? verItem.changes.slice(0, 4) : [];
            return `
              <div style="padding:8px 10px;border-radius:var(--v3-radius-ctrl, 8px);border:1px solid var(--border);background:var(--bg-app);">
                <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;font-family:var(--font-ui);font-size:12.5px;">
                  <strong>${escapeHtml(formatVersionBadge(verItem.version))}</strong>
                  <span style="color:var(--text-muted);font-size:11.5px;">${escapeHtml(verItem.buildDate || (verItem.installedAt ? formatLogClock(verItem.installedAt) : ''))}</span>
                </div>
                ${chList.length ? `
                  <ul style="margin:5px 0 0;padding-left:16px;font-family:var(--font-ui);font-size:12.5px;line-height:1.4;color:var(--text-muted);">
                    ${chList.map((c) => `<li>${escapeHtml(c.message)}</li>`).join('')}
                  </ul>
                ` : '<div style="margin-top:4px;font-size:12px;color:var(--text-muted);">Sem notas detalhadas registradas.</div>'}
              </div>
            `;
          }).join('')}
        </div>
      `
      : '';

    const datasetsSummaryHtml = `
        <div class="cfg-grid-3">
          <div class="cfg-stat-tile">
            <strong>Módulos locais</strong>
            <div class="row-sub">${store.getBibles().length.toLocaleString('pt-BR')} Bíblia(s) • ${store.getCommentaries().length.toLocaleString('pt-BR')} Com. • ${store.getDictionaries().length.toLocaleString('pt-BR')} Dic.</div>
          </div>
          <div class="cfg-stat-tile">
            <strong>Pessoas &amp; Grupos</strong>
            <div class="row-sub">${peopleInfo.count ? `${peopleInfo.count.toLocaleString('pt-BR')} pessoas • ${(peopleInfo.groupCount || 0).toLocaleString('pt-BR')} grupos` : 'Carregado sob demanda'}</div>
          </div>
          <div class="cfg-stat-tile">
            <strong>Linha do Tempo</strong>
            <div class="row-sub">${eventsInfo.loaded ? `${eventsInfo.count.toLocaleString('pt-BR')} eventos cronológicos` : 'Carregado sob demanda'}</div>
          </div>
          <div class="cfg-stat-tile">
            <strong>Referências Cruzadas</strong>
            <div class="row-sub">${xrefInfo.loaded ? `${xrefInfo.totalLinks.toLocaleString('pt-BR')} ligações em ${xrefInfo.totalVerses.toLocaleString('pt-BR')} vers.` : 'Carregado sob demanda'}</div>
          </div>
          <div class="cfg-stat-tile">
            <strong>Geografia &amp; Rotas</strong>
            <div class="row-sub">${(placesInfo.totalPlaces || 0).toLocaleString('pt-BR')} locais • ${(geoInfo.journeysCount || 0).toLocaleString('pt-BR')} rotas bíblicas</div>
          </div>
          <div class="cfg-stat-tile">
            <strong>Fotos Aéreas 1925</strong>
            <div class="row-sub">${aerialInfo.loaded ? `${aerialInfo.totalPlates.toLocaleString('pt-BR')} pranchas (Dalman)` : 'Carregado sob demanda'}</div>
          </div>
        </div>
    `;

    const versionCardHtml = `
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
            <span class="row-title">Versão instalada</span>
            <span style="display:inline-flex;align-items:center;padding:2px 9px;border-radius:6px;background:var(--accent);color:var(--accent-text);font-family:var(--font-ui);font-size:12px;font-weight:700;font-variant-numeric:tabular-nums;">
              ${escapeHtml(currentVerBadge)}
            </span>
          </div>
          ${prevVersions.length ? `
            <button type="button" class="secondary-btn" id="btn-toggle-ver-history">
              ${showVersionHistory ? 'Ocultar histórico' : `Histórico (${prevVersions.length})`}
            </button>
          ` : ''}
        </div>
        ${metaSubBits.length ? `<div class="row-sub" style="margin-top:4px;">${escapeHtml(metaSubBits.join(' • '))}</div>` : ''}
        ${currentChangesHtml}
        ${historyPanelHtml}
    `;

    const diagBoxHtml = diag
      ? `
        <div style="margin-top:10px;padding:10px 12px;border-radius:8px;border:1px solid var(--border);background:var(--bg-app);">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;font-family:var(--font-ui);font-size:13px;margin-bottom:6px;">
            <strong>Verificação: ${diag.passedChecks}/${diag.totalChecks} módulos OK</strong>
            <span style="color:var(--text-muted);font-size:12px;">${escapeHtml(formatLogClock(diag.checkedAt))}</span>
          </div>
          <div style="font-family:var(--font-ui);font-size:12.5px;color:var(--text-muted);margin-bottom:6px;">
            ${diag.removedCount > 0
              ? `${diag.removedCount} erro(s) já resolvido(s) foram removidos automaticamente.`
              : (diag.remainingErrors === 0
                ? 'Nenhum erro pendente encontrado.'
                : `${diag.remainingErrors} erro(s) ainda permanecem registrados.`)}
          </div>
          <div style="display:flex;flex-wrap:wrap;gap:6px;">
            ${(diag.checks || []).map((chk) => `
              <span
                style="display:inline-flex;align-items:center;gap:4px;padding:3px 8px;border-radius:6px;font-family:var(--font-ui);font-size:12px;font-weight:600;border:1px solid ${chk.ok ? 'rgba(31,122,90,0.35)' : 'rgba(198,40,40,0.38)'};background:${chk.ok ? 'rgba(31,122,90,0.1)' : 'rgba(198,40,40,0.1)'};color:${chk.ok ? '#186349' : '#b71c1c'};"
                title="${escapeHtml(chk.detail || '')}"
              >
                ${chk.ok ? '&#10003;' : '&#10005;'} ${escapeHtml(chk.label)}
              </span>
            `).join('')}
          </div>
        </div>
      `
      : '';

    const versionFilterHtml = loggedVersions.length
      ? `
        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-top:8px;">
          <span style="font-family:var(--font-ui);font-size:13px;color:var(--text-muted);">Versão do erro:</span>
          <select id="select-log-version" class="map-select" style="width:auto;min-width:150px;">
            <option value="all" ${logVersionFilter === 'all' ? 'selected' : ''}>Todas as versões</option>
            ${loggedVersions.map((v) => `
              <option value="${escapeHtml(v)}" ${logVersionFilter === v ? 'selected' : ''}>${escapeHtml(formatVersionBadge(v))}</option>
            `).join('')}
          </select>
        </div>
      `
      : '';

    const listHtml = items.length
      ? items.map((it) => {
          const itemVer = formatVersionBadge(it.version);
          return `
            <div style="padding:10px 12px;border-radius:8px;border:1px solid var(--border);background:var(--bg-app);margin-bottom:8px;">
              <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;margin-bottom:4px;font-family:var(--font-ui);font-size:12px;">
                <span style="display:inline-flex;align-items:center;gap:6px;flex-wrap:wrap;">
                  <span style="font-weight:700;color:${levelColor(it.level)};">[${escapeHtml(it.level.toUpperCase())}] ${escapeHtml(it.scope)}</span>
                  <span style="padding:1px 7px;border-radius:6px;background:var(--bg-surface);border:1px solid var(--border);color:var(--text-muted);font-size:11px;font-weight:700;">${escapeHtml(itemVer)}</span>
                </span>
                <span style="color:var(--text-muted);">${escapeHtml(formatLogClock(it.ts))}</span>
              </div>
              <div style="font-family:var(--font-ui);font-size:13.5px;font-weight:600;color:var(--text-main);word-break:break-word;">
                ${escapeHtml(it.message)}
              </div>
              ${it.detail ? `<pre style="margin:6px 0 0;padding:8px;border-radius:6px;background:var(--bg-surface);border:1px solid var(--border);font-size:12px;line-height:1.45;white-space:pre-wrap;word-break:break-word;color:var(--text-muted);max-height:220px;overflow:auto;">${escapeHtml(it.detail)}</pre>` : ''}
            </div>
          `;
        }).join('')
      : '<p class="row-sub" style="margin:8px 0;">Nenhum log registrado neste filtro. Quando ocorrer um erro no app, ele aparecerá salvo aqui com a versão correspondente.</p>';

    const statusTitle = stats.errors > 0 ? 'Há erros no registro' : 'Tudo funcionando';
    const statusSummary = `${stats.errors.toLocaleString('pt-BR')} erro(s) \u00b7 ${stats.warns.toLocaleString('pt-BR')} aviso(s) no registro \u00b7 versão ${currentVerBadge}`;
    const versionSummary = [currentVerBadge, buildInfo.buildDate ? `compilada em ${buildInfo.buildDate}` : '']
      .filter(Boolean).join(' \u00b7 ');
    const acervoSummary = `${store.getBibles().length.toLocaleString('pt-BR')} Bíblia(s) \u00b7 ${store.getCommentaries().length.toLocaleString('pt-BR')} comentários \u00b7 ${store.getDictionaries().length.toLocaleString('pt-BR')} dicionários`;
    const registroSummary = `${stats.errors.toLocaleString('pt-BR')} erro(s) \u00b7 ${stats.warns.toLocaleString('pt-BR')} aviso(s)`;

    const registroBodyHtml = `
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;margin-bottom:4px;">
          <div class="cfg-segmented">
            <button type="button" class="cfg-seg-btn${logFilter === 'all' ? ' is-active' : ''}" data-log-filter="all">Todos (${stats.total.toLocaleString('pt-BR')})</button>
            <button type="button" class="cfg-seg-btn${logFilter === 'error' ? ' is-active' : ''}" data-log-filter="error">Erros (${stats.errors.toLocaleString('pt-BR')})</button>
            <button type="button" class="cfg-seg-btn${logFilter === 'warn' ? ' is-active' : ''}" data-log-filter="warn">Avisos (${stats.warns.toLocaleString('pt-BR')})</button>
          </div>
          <button type="button" id="btn-system-logs-menu" aria-label="Mais ações do registro de erros"
            style="border:none;background:none;box-shadow:none;padding:6px 10px;font-size:18px;line-height:1;color:var(--text-muted);">&#8942;</button>
        </div>
        <p class="row-sub" style="margin: 0 0 10px;font-variant-numeric:tabular-nums;">
          Salvo automaticamente no dispositivo (${stats.total.toLocaleString('pt-BR')} registro(s) \u2022 ${stats.errors.toLocaleString('pt-BR')} erro(s) \u2022 ${stats.warns.toLocaleString('pt-BR')} aviso(s)).
        </p>
        <div class="browser-actions" style="margin:0;">
          <button type="button" class="primary-btn" id="btn-copy-logs" ${items.length ? '' : 'disabled'}>Copiar logs</button>
        </div>
        ${versionFilterHtml}
        ${diagBoxHtml}
        <div id="logs-list-box" style="margin-top:10px;">${listHtml}</div>
    `;

    modal.body.innerHTML = `
      <div class="settings-card" style="background:var(--accent-soft);">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;">
          <div style="flex:1;min-width:200px;">
            <div class="row-title" style="color:var(--accent);">${escapeHtml(statusTitle)}</div>
            <div class="row-sub" style="margin-top:3px;">${escapeHtml(statusSummary)}</div>
          </div>
          <button type="button" class="primary-btn" id="btn-check-app-update">Verificar</button>
        </div>
        <div id="app-update-status" class="row-sub" role="status" style="margin-top:6px;"></div>
      </div>
      ${systemGroupHtml('versao', 'Versão instalada', versionSummary, versionCardHtml)}
      ${systemGroupHtml('acervo', 'Acervo e bancos', acervoSummary, datasetsSummaryHtml)}
      ${systemGroupHtml('registro', 'Registro de erros', registroSummary, registroBodyHtml)}
    `;

    modal.body.querySelectorAll('[data-system-group]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const gid = btn.getAttribute('data-system-group');
        openSystemGroup = openSystemGroup === gid ? '' : gid;
        renderSystemTab();
      });
    });

    modal.body.querySelector('#btn-check-app-update')?.addEventListener('click', async (ev) => {
      const btn = ev.currentTarget;
      const status = modal.body.querySelector('#app-update-status');
      btn.disabled = true;
      if (status) status.textContent = 'Consultando o GitHub…';
      try {
        const { checkForAppUpdate } = await import('../core/app-update.js');
        const message = await checkForAppUpdate({ manual: true });
        if (status) status.textContent = message || '';
      } catch (err) {
        if (status) status.textContent = 'Não foi possível verificar atualização agora.';
      } finally {
        btn.disabled = false;
      }
    });

    modal.body.querySelector('#btn-toggle-ver-history')?.addEventListener('click', () => {
      showVersionHistory = !showVersionHistory;
      renderSystemTab();
    });

    modal.body.querySelector('#select-log-version')?.addEventListener('change', (ev) => {
      logVersionFilter = ev.target.value || 'all';
      renderSystemTab();
    });

    modal.body.querySelector('#btn-copy-logs')?.addEventListener('click', async () => {
      const report = appLogger.formatLogsForShare({
        level: logFilter,
        version: logVersionFilter,
        maxItems: 80
      });
      const ok = await copyTextSafe(report);
      if (ok) {
        eventBus.emit(EVENTS.TOAST, 'Logs copiados! Agora é só colar na conversa.');
      } else {
        const box = modal.body.querySelector('#logs-list-box');
        if (box) {
          box.innerHTML =
            '<p class="row-sub" style="margin:0 0 6px;">Selecione e copie o texto abaixo:</p>' +
            `<textarea style="width:100%;min-height:260px;padding:8px;border-radius:8px;border:1px solid var(--border);background:var(--bg-app);color:var(--text-main);font-family:monospace;font-size:12px;" readonly>${escapeHtml(report)}</textarea>`;
        }
      }
    });

    modal.body.querySelector('#btn-system-logs-menu')?.addEventListener('click', (ev) => {
      openSystemMenu(ev.currentTarget, [
        {
          label: checkingLogs ? 'Verificando...' : 'Atualizar e verificar',
          disabled: checkingLogs,
          action: async () => {
            if (checkingLogs) return;
            checkingLogs = true;
            renderSystemTab();
            try {
              const res = await appLogger.verifyAndPruneResolvedLogs();
              if (res.removedCount > 0) {
                eventBus.emit(
                  EVENTS.TOAST,
                  `Verificado (${res.passedChecks}/${res.totalChecks} OK): ${res.removedCount} erro(s) já resolvido(s) apagado(s).`
                );
              } else if (res.remainingErrors === 0) {
                eventBus.emit(
                  EVENTS.TOAST,
                  `Tudo OK (${res.passedChecks}/${res.totalChecks} módulos verificados). Nenhum erro pendente.`
                );
              } else {
                eventBus.emit(
                  EVENTS.TOAST,
                  `Verificado (${res.passedChecks}/${res.totalChecks} OK): ${res.remainingErrors} erro(s) ainda pendente(s).`
                );
              }
            } catch (err) {
              eventBus.emit(EVENTS.TOAST, err && err.message ? err.message : 'Falha ao verificar logs.');
            } finally {
              checkingLogs = false;
              if (isModalOpen()) {
                if (typeof syncTabs === 'function') syncTabs();
                renderSystemTab();
              }
            }
          }
        },
        {
          label: 'Limpar registro...',
          danger: true,
          disabled: !stats.total || checkingLogs,
          action: () => {
            if (!window.confirm(`Limpar os ${stats.total.toLocaleString('pt-BR')} registro(s) de erro e aviso salvos no dispositivo?`)) return;
            appLogger.clearLogs();
            logVersionFilter = 'all';
            if (typeof syncTabs === 'function') syncTabs();
            renderSystemTab();
            eventBus.emit(EVENTS.TOAST, 'Logs limpos.');
          }
        }
      ]);
    });

    modal.body.querySelectorAll('[data-log-filter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        logFilter = btn.dataset.logFilter || 'all';
        renderSystemTab();
      });
    });
  }

  // ==========================================================================
  // ABA 7: MANUAL COMPLETO (Offline • Blueprint Técnico Oculto fica em app-ai-blueprint.js)
  // ==========================================================================
  function renderManualTab() {
    const totalTopicsAll = APP_MANUAL_SECTIONS.reduce((acc, s) => acc + (s.items ? s.items.length : 0), 0);

    modal.body.innerHTML = `
      <div class="settings-card">
        <div class="row-title">Manual Completo do Aplicativo</div>
        <p class="row-sub" style="margin: 4px 0 10px;">
          Guia ponto a ponto de todas as funcionalidades (${APP_MANUAL_SECTIONS.length} seções • ${totalTopicsAll} tópicos • consulta 100% offline).
        </p>

        <div style="display:flex;gap:8px;align-items:center;margin-bottom:10px;">
          <input
            type="search"
            id="cfg-manual-search"
            class="map-text-input"
            value="${escapeHtml(manualQuery)}"
            placeholder="Buscar recurso, aba, botão ou dúvida (ex.: Strong, tradução, mapa, Payne)..."
            autocomplete="off"
            spellcheck="false"
            style="flex:1;min-width:0;"
          />
          <button type="button" class="secondary-btn${manualQuery ? '' : ' hidden'}" id="cfg-manual-clear">Limpar</button>
        </div>

        <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:10px;" id="cfg-manual-cats">
          ${MANUAL_CATEGORIES.map((cat) => `
            <button type="button" class="${manualCategory === cat ? 'primary-btn' : 'secondary-btn'}" data-manual-cat="${escapeHtml(cat)}">
              ${escapeHtml(cat)}
            </button>
          `).join('')}
        </div>

        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
          <span class="row-sub" id="cfg-manual-meta"></span>
          <div style="display:inline-flex;gap:6px;">
            <button type="button" class="secondary-btn" id="cfg-manual-expand-all">Expandir tudo</button>
            <button type="button" class="secondary-btn" id="cfg-manual-collapse-all">Recolher tudo</button>
          </div>
        </div>
      </div>

      <div id="cfg-manual-list"></div>
    `;

    const searchInput = modal.body.querySelector('#cfg-manual-search');
    const clearBtn = modal.body.querySelector('#cfg-manual-clear');
    const metaEl = modal.body.querySelector('#cfg-manual-meta');
    const catsWrap = modal.body.querySelector('#cfg-manual-cats');
    const listBox = modal.body.querySelector('#cfg-manual-list');

    function syncCatButtons() {
      catsWrap?.querySelectorAll('[data-manual-cat]').forEach((btn) => {
        const isAct = btn.getAttribute('data-manual-cat') === manualCategory;
        btn.className = isAct ? 'primary-btn' : 'secondary-btn';
      });
    }

    function renderManualListOnly() {
      const hasQuery = Boolean(manualQuery.trim());
      clearBtn?.classList.toggle('hidden', !manualQuery.length);

      let matched = searchManualSections(manualQuery);
      if (manualCategory !== 'Todas') {
        matched = matched.filter((sec) => sec.category === manualCategory);
      }

      const shownTopics = matched.reduce((acc, s) => acc + (s.items ? s.items.length : 0), 0);
      if (metaEl) {
        metaEl.textContent = hasQuery || manualCategory !== 'Todas'
          ? `Exibindo ${matched.length} seção(ões) • ${shownTopics} tópico(s) encontrado(s)`
          : `${matched.length} seções • ${shownTopics} tópicos detalhados`;
      }

      if (!listBox) return;
      if (!matched.length) {
        listBox.innerHTML = `
          <div class="settings-card">
            <p class="row-sub" style="margin:0;">Nenhum tópico encontrado para "${escapeHtml(manualQuery.trim())}" nesta categoria.</p>
          </div>
        `;
        return;
      }

      listBox.innerHTML = matched.map((sec) => {
        const isOpen = hasQuery || manualExpanded.has(sec.id);
        return `
          <div class="settings-card" style="padding:13px 15px;">
            <button
              type="button"
              data-manual-toggle="${escapeHtml(sec.id)}"
              style="width:100%;display:flex;align-items:flex-start;justify-content:space-between;gap:10px;border:0;background:transparent;padding:0;text-align:left;cursor:pointer;color:var(--text-main);"
            >
              <span style="display:flex;flex-direction:column;gap:4px;min-width:0;flex:1;">
                <span style="display:flex;align-items:center;gap:7px;flex-wrap:wrap;">
                  <span class="row-title">${escapeHtml(sec.title)}</span>
                  <span style="display:inline-flex;align-items:center;padding:2px 7px;border-radius:var(--v3-radius-tag, 6px);background:var(--accent-soft);color:var(--accent);border:1px solid var(--border);font-size:11.5px;font-weight:600;">
                    ${escapeHtml(sec.category)}
                  </span>
                  <span style="font-size:12px;color:var(--text-muted);font-weight:600;">
                    (${sec.items.length})
                  </span>
                </span>
                <span class="row-sub">${escapeHtml(sec.summary)}</span>
              </span>
              <span style="font-size:16px;color:var(--text-muted);line-height:1.2;flex-shrink:0;padding-top:2px;" aria-hidden="true">
                ${isOpen ? '&#9662;' : '&#9656;'}
              </span>
            </button>

            ${isOpen ? `
              <div style="margin-top:11px;padding-top:11px;border-top:1px solid var(--border);display:flex;flex-direction:column;gap:8px;">
                ${sec.items.map((item) => `
                  <div style="padding:10px 12px;border-radius:var(--v3-radius-ctrl, 8px);border:1px solid var(--border);background:var(--bg-app);">
                    <div style="font-size:14px;font-weight:700;color:var(--accent);margin-bottom:4px;">
                      ${escapeHtml(item.name)}
                    </div>
                    <div style="font-size:13.8px;line-height:1.52;color:var(--text-main);">
                      ${escapeHtml(item.desc)}
                    </div>
                  </div>
                `).join('')}
              </div>
            ` : ''}
          </div>
        `;
      }).join('');
    }

    searchInput?.addEventListener('input', () => {
      manualQuery = searchInput.value || '';
      renderManualListOnly();
    });

    clearBtn?.addEventListener('click', () => {
      manualQuery = '';
      if (searchInput) {
        searchInput.value = '';
        searchInput.focus();
      }
      renderManualListOnly();
    });

    catsWrap?.addEventListener('click', (ev) => {
      const btn = ev.target.closest('[data-manual-cat]');
      if (!btn) return;
      manualCategory = btn.getAttribute('data-manual-cat') || 'Todas';
      syncCatButtons();
      renderManualListOnly();
    });

    modal.body.querySelector('#cfg-manual-expand-all')?.addEventListener('click', () => {
      for (const sec of APP_MANUAL_SECTIONS) manualExpanded.add(sec.id);
      renderManualListOnly();
    });

    modal.body.querySelector('#cfg-manual-collapse-all')?.addEventListener('click', () => {
      manualExpanded.clear();
      renderManualListOnly();
    });

    listBox?.addEventListener('click', (ev) => {
      const toggleBtn = ev.target.closest('[data-manual-toggle]');
      if (!toggleBtn) return;
      const sid = toggleBtn.getAttribute('data-manual-toggle');
      if (!sid) return;
      if (manualExpanded.has(sid)) manualExpanded.delete(sid);
      else manualExpanded.add(sid);
      renderManualListOnly();
    });

    renderManualListOnly();
  }

  return {
    renderSystemTab,
    renderManualTab
  };
}

// FIM settings-system-manual-tabs.js

/**
 * Grupo "Módulos do Drive" da aba Fontes de Configurações
 * (Fabio, 21/12/2026 às 14:31: a procura de módulos no Drive fica
 * junto das opções de procura de fontes, não em Dados & Offline).
 * Botão manual, última verificação, interruptor de baixar
 * automaticamente e aviso de autorizar a leitura — o serviço é
 * drive-module-updates.js; conectar/reconectar o Drive continua
 * em Dados & Offline → Backup.
 */

import { eventBus, EVENTS } from '../core/events.js';
import { getGoogleDriveStatus } from '../formats/google-drive-backup-service.js';
import {
  checkDriveModuleUpdates,
  isAutoDownloadEnabled,
  setAutoDownloadEnabled,
  lastDriveModuleCheck
} from '../formats/drive-module-updates.js';
import { triggerDownloadInboxCheck } from './inbox-organizer-modal.js';

// Mesmo sinal da aba Dados & Offline: autorização expirada/revogada
// sobrevive ao fechar o aplicativo e manda na tela.
const DRIVE_AUTH_EXPIRED_KEY = 'estudo_biblico_drive_auth_expired_v1';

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

export function createDriveModulesSection({ modal, isModalOpen, isTabActive, rerender }) {
  let driveStatus = null;
  let statusLoading = false;
  let busy = false;
  let busyLabel = '';
  let result = null;

  function authExpired() {
    try {
      return Boolean(window.localStorage.getItem(DRIVE_AUTH_EXPIRED_KEY));
    } catch (err) {
      return false;
    }
  }

  // Relê o status a cada redesenho da aba (reconectar em Dados &
  // Offline → Backup precisa refletir aqui sem reabrir o aplicativo),
  // redesenhando só quando algo mudou de verdade.
  function ensureStatusLoaded() {
    if (statusLoading) return;
    statusLoading = true;
    getGoogleDriveStatus()
      .then((res) => {
        const next = res || null;
        const changed = JSON.stringify(next) !== JSON.stringify(driveStatus);
        driveStatus = next;
        if (changed && isModalOpen() && isTabActive('sources') && !busy) rerender();
      })
      .catch(() => {
        const next = { supported: false, connected: false };
        const changed = JSON.stringify(next) !== JSON.stringify(driveStatus);
        driveStatus = next;
        if (changed && isModalOpen() && isTabActive('sources') && !busy) rerender();
      })
      .finally(() => { statusLoading = false; });
  }

  function summary() {
    if (busy) return busyLabel || 'procurando…';
    if (!driveStatus) return 'verificando…';
    if (!driveStatus.supported) return 'só no Android';
    if (!driveStatus.connected || authExpired()) return 'Drive não conectado';
    if (!driveStatus.canReadDriveModules) return 'falta autorizar a leitura';
    const last = result || lastDriveModuleCheck();
    if (last && last.at) {
      const pending = Number(last.pendingCount) || 0;
      const downloaded = Number(last.downloadedCount) || 0;
      if (downloaded) return `${downloaded} baixado(s) · ${formatDateBr(last.at)}`;
      if (pending) return `${pending} aguardando · ${formatDateBr(last.at)}`;
      return `atualizado · ${formatDateBr(last.at)}`;
    }
    return 'procurar atualização';
  }

  function bodyHtml() {
    const connected = Boolean(driveStatus && driveStatus.connected) && !authExpired();
    const canRead = connected && Boolean(driveStatus.canReadDriveModules);
    const last = result || lastDriveModuleCheck();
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
        <p class="row-sub" style="margin:0 0 8px;">Conecte o Google Drive em <strong>Dados &amp; Offline → Backup</strong> para ativar.</p>
      ` : !canRead ? `
        <div class="browser-path" style="margin:0 0 9px;border-color:#b45309;color:#b45309;font-weight:600;">
          Falta autorizar a leitura do Drive: a pasta Módulos criados foi criada fora do aplicativo e a permissão
          antiga do backup não a enxerga. Toque em Reconectar em Dados &amp; Offline → Backup e autorize a leitura uma vez.
        </div>
      ` : ''}
      ${busy ? `
        <div class="browser-path" data-drive-modules-label style="margin:0 0 9px;color:var(--accent);font-weight:600;">
          ${escapeHtml(busyLabel || 'Procurando módulos no Google Drive...')}
        </div>
      ` : last && last.message ? `
        <div class="browser-path" style="margin:0 0 9px;">
          ${last.at ? `<div><strong>Última verificação:</strong> ${escapeHtml(formatDateBr(last.at))}</div>` : ''}
          <div>${escapeHtml(last.message)}</div>
        </div>
      ` : ''}
      <div class="browser-actions" style="margin:0 0 8px;flex-wrap:wrap;align-items:center;">
        <button type="button" class="primary-btn" id="cfg-drive-modules-check" ${busy || !canRead ? 'disabled' : ''}>
          Procurar atualização de módulos
        </button>
        <label style="display:inline-flex;align-items:center;gap:6px;font-size:13px;">
          <input type="checkbox" id="cfg-drive-modules-auto" ${autoDownload ? 'checked' : ''} />
          Baixar automaticamente quando achar versão nova
        </label>
      </div>
    `;
  }

  function bindEvents() {
    modal.body.querySelector('#cfg-drive-modules-auto')?.addEventListener('change', (ev) => {
      setAutoDownloadEnabled(Boolean(ev.currentTarget.checked));
      eventBus.emit(EVENTS.TOAST, ev.currentTarget.checked
        ? 'Módulos novos do Drive serão baixados automaticamente.'
        : 'Módulos novos do Drive só serão avisados, sem baixar sozinho.');
    });

    modal.body.querySelector('#cfg-drive-modules-check')?.addEventListener('click', async () => {
      if (busy) return;
      busy = true;
      busyLabel = 'Procurando módulos na pasta Módulos criados...';
      rerender();
      try {
        const res = await checkDriveModuleUpdates({
          download: true,
          onProgress: (ev) => {
            const pct = Number(ev && ev.percent) || 0;
            busyLabel = ev && ev.starting
              ? `Baixando ${ev.fileName}...`
              : `Baixando ${ev.fileName}... ${pct}%`;
            const labelEl = modal.body.querySelector('[data-drive-modules-label]');
            if (labelEl) labelEl.textContent = busyLabel;
            const summaryEl = modal.body.querySelector('[data-src-summary="modulos-drive"]');
            if (summaryEl) summaryEl.textContent = busyLabel;
          }
        });
        result = {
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
        busy = false;
        busyLabel = '';
        if (isModalOpen() && isTabActive('sources')) rerender();
      }
    });
  }

  return { ensureStatusLoaded, summary, bodyHtml, bindEvents };
}

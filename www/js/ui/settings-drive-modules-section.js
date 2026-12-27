/**
 * Grupo "Módulos do Drive" da aba Fontes de Configurações
 * (Fabio, 21/12/2026 às 14:31: a procura de módulos no Drive fica
 * junto das opções de procura de fontes, não em Dados & Offline).
 * Botão manual, última verificação, interruptor de baixar
 * automaticamente e aviso de autorizar a leitura — o serviço é
 * drive-module-updates.js. Quando falta conectar ou autorizar a
 * leitura, o botão de conectar/reconectar fica visível aqui mesmo
 * (e também em Dados & Offline → Backup): aviso nunca manda tocar
 * numa opção que não existe (Fabio, 21/12/2026 às 14:32/14:33).
 */

import { eventBus, EVENTS } from '../core/events.js';
import { userErrorMessage } from '../core/user-facing-error.js';
import {
  getGoogleDriveStatus,
  connectGoogleDrive
} from '../formats/google-drive-backup-service.js';
import {
  checkDriveModuleUpdates,
  isAutoDownloadEnabled,
  setAutoDownloadEnabled,
  lastDriveModuleCheck,
  moduleInventoryStatus
} from '../formats/drive-module-updates.js';
import { triggerDownloadInboxCheck } from './inbox-organizer-modal.js';
import {
  mjBoxStatus,
  addMjRequest,
  syncMjDriveBox,
  setUsageLearningEnabled
} from '../formats/mj-drive-box.js';
import {
  mjPrintQueueStatus,
  flushMjPrintQueue
} from '../formats/mj-print.js';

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
  let connectError = '';

  function authExpired() {
    try {
      return Boolean(window.localStorage.getItem(DRIVE_AUTH_EXPIRED_KEY));
    } catch (err) {
      return false;
    }
  }

  // Relê o status a cada redesenho da aba (reconectar aqui ou em
  // Dados & Offline → Backup precisa refletir sem reabrir o aplicativo),
  // redesenhando só quando algo mudou de verdade.
  function ensureStatusLoaded() {
    if (statusLoading) return;
    statusLoading = true;
    getGoogleDriveStatus()
      .then((res) => {
        const next = res || null;
        const changed = JSON.stringify(next) !== JSON.stringify(driveStatus);
        driveStatus = next;
        // Conectou (aqui ou em Dados & Offline → Backup): erro antigo
        // de conexão não continua na tela como se ainda valesse.
        if (driveStatus && driveStatus.connected && driveStatus.canReadDriveModules
            && driveStatus.canWriteDriveModules && !authExpired()) {
          connectError = '';
        }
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
    if (!driveStatus.canWriteDriveModules) return 'falta autorizar o envio';
    const lastRaw = result || lastDriveModuleCheck();
    const last = (lastRaw
      && (lastRaw.status === 'not-connected' || lastRaw.status === 'needs-reconnect'))
      ? null : lastRaw;
    if (last && last.at) {
      const pending = (Number(last.pendingCount) || 0)
        + (Number(last.uploadPendingCount) || 0);
      const downloaded = Number(last.downloadedCount) || 0;
      const uploaded = Number(last.uploadedCount) || 0;
      if (uploaded) return `${uploaded} enviado(s) · ${formatDateBr(last.at)}`;
      if (downloaded) return `${downloaded} baixado(s) · ${formatDateBr(last.at)}`;
      if (pending) return `${pending} aguardando · ${formatDateBr(last.at)}`;
      return `atualizado · ${formatDateBr(last.at)}`;
    }
    return 'procurar atualização';
  }

  // Relatório curto e legível (Fabio, 25/12/2026, capturas das
  // 14:30): resumo com contagens no topo, nomes agrupados por
  // motivo e diagnóstico uma vez só, atrás de "Ver detalhes"
  // recolhível. Relatório antigo gigante (sem estrutura) também
  // não ocupa a página: resumo de uma linha + detalhe recolhido.
  function reportHtml(last) {
    const report = last.report && typeof last.report === 'object'
      ? last.report : null;
    if (!report) {
      const msg = String(last.message || '');
      if (msg.length <= 800) return `<div>${escapeHtml(msg)}</div>`;
      return `<div>Verificação anterior com muitos itens — resumo em Ver detalhes.</div>
        <details style="margin-top:6px;">
          <summary style="cursor:pointer;font-weight:600;">Ver detalhes</summary>
          <div style="margin-top:6px;word-break:break-word;">${escapeHtml(msg)}</div>
        </details>`;
    }
    const downloaded = Array.isArray(report.downloaded) ? report.downloaded : [];
    const uploaded = Array.isArray(report.uploaded) ? report.uploaded : [];
    const uploadPending = Array.isArray(report.uploadPending)
      ? report.uploadPending : [];
    const pending = Array.isArray(report.pending) ? report.pending : [];
    const groups = Array.isArray(report.failedGroups) ? report.failedGroups : [];
    const uploadGroups = Array.isArray(report.uploadFailedGroups)
      ? report.uploadFailedGroups : [];
    const failedCount = groups.reduce(
      (sum, g) => sum + (Array.isArray(g.names) ? g.names.length : 0), 0)
      + uploadGroups.reduce(
        (sum, g) => sum + (Array.isArray(g.names) ? g.names.length : 0), 0);
    const nameList = (names) => names
      .map((n) => `<div style="word-break:break-word;">${escapeHtml(n)}</div>`)
      .join('');
    const hasDetail = downloaded.length || uploaded.length
      || uploadPending.length || pending.length || failedCount
      || report.diagnostic;
    return `
      <div>${escapeHtml(last.message)}</div>
      ${hasDetail ? `
      <details style="margin-top:6px;">
        <summary style="cursor:pointer;font-weight:600;">Ver detalhes</summary>
        <div style="margin-top:6px;">
          ${uploaded.length ? `<div><strong>Enviados ao Drive (${uploaded.length}):</strong></div>${nameList(uploaded)}` : ''}
          ${downloaded.length ? `<div style="margin-top:6px;"><strong>Baixados (${downloaded.length}):</strong></div>${nameList(downloaded)}` : ''}
          ${uploadPending.length ? `<div style="margin-top:6px;"><strong>Aguardando envio (${uploadPending.length})${report.networkLost ? ' — rede caiu, retoma sozinho' : ''}:</strong></div>${nameList(uploadPending)}` : ''}
          ${pending.length ? `<div style="margin-top:6px;"><strong>Pendentes (${pending.length})${report.networkLost ? ' — rede caiu, retoma sozinho' : ''}:</strong></div>${nameList(pending)}` : ''}
          ${groups.map((g) => `
            <div style="margin-top:6px;"><strong>Não baixaram (${(g.names || []).length}):</strong> ${escapeHtml(g.reason || '')}</div>
            ${nameList(g.names || [])}`).join('')}
          ${uploadGroups.map((g) => `
            <div style="margin-top:6px;"><strong>Não subiram (${(g.names || []).length}):</strong> ${escapeHtml(g.reason || '')}</div>
            ${nameList(g.names || [])}`).join('')}
          ${report.diagnostic ? `<div style="margin-top:6px;">${escapeHtml(report.diagnostic)}</div>` : ''}
        </div>
      </details>` : ''}`;
  }

  function bodyHtml() {
    const connected = Boolean(driveStatus && driveStatus.connected) && !authExpired();
    const canRead = connected && Boolean(driveStatus.canReadDriveModules);
    const canWrite = connected && Boolean(driveStatus.canWriteDriveModules);
    const lastRaw = result || lastDriveModuleCheck();
    // Última verificação de quando ainda não estava conectado não
    // continua mandando conectar depois que a conexão existe.
    const last = (canRead && lastRaw
      && (lastRaw.status === 'not-connected' || lastRaw.status === 'needs-reconnect'))
      ? null : lastRaw;
    const autoDownload = isAutoDownloadEnabled();
    const inventory = moduleInventoryStatus();
    const mj = mjBoxStatus();
    const printQueue = mjPrintQueueStatus();
    const inventoryLine = inventory.sentAt
      ? `Lista dos módulos instalados neste ${inventory.deviceLabel}: <strong>${escapeHtml(inventory.path)}</strong> (${inventory.total} módulo(s), enviada em ${escapeHtml(formatDateBr(inventory.sentAt))}${inventory.pending ? '; há mudança aguardando envio, sobe sozinha na próxima verificação' : ''}). Sem mudança, não reenvia.`
      : `A lista dos módulos instalados neste ${inventory.deviceLabel} fica em <strong>${escapeHtml(inventory.path)}</strong> no Drive e sobe sozinha na primeira verificação com o envio autorizado; depois só quando um módulo entrar, sair ou atualizar.`;
    return `
      <div class="row-title">Módulos criados no Google Drive</div>
      <p class="row-sub" style="margin:5px 0 8px;">
        Procura na pasta <strong>Módulos criados</strong> do seu Drive: subpastas Bíblia, Dicionários e Comentários
        (módulos MySword) e <strong>Go Bible</strong> (módulos próprios do aplicativo, <code>.ebapp</code>). Compara a
        versão do nome do arquivo (ex.: <code>_v1.1</code>) com a instalada — módulo próprio sem versão no nome é
        comparado pela presença e pelo tamanho — e baixa só o novo ou atualizado, direto para
        <strong>EstudoBiblico/Download</strong>, onde o aplicativo registra o módulo na área dele. O que já está
        instalado igual não baixa de novo. Registrada a versão nova, as antigas do
        mesmo módulo são apagadas do aparelho — fica só a mais nova; se a nova falhar, a antiga continua.
        Módulo que você adicionar em <strong>EstudoBiblico/Download</strong> sobe sozinho para a subpasta certa
        daqui, se lá não tiver ou estiver mais velho — colocou pelo celular, o tablet baixa; colocou pelo
        tablet, o celular baixa. Atualização conferida tira o antigo do mesmo módulo desta pasta (lixeira do
        Drive); nada fora dela é apagado.
        A verificação roda sozinha a cada abertura e de tempos em tempos com o aplicativo aberto.
      </p>
      <p class="row-sub" style="margin:0 0 8px;">${inventoryLine}</p>
      ${!driveStatus ? `
        <p class="row-sub" style="margin:0 0 8px;">Verificando a conexão com o Google Drive...</p>
      ` : !driveStatus.supported ? `
        <p class="row-sub" style="margin:0 0 8px;">A busca de módulos no Google Drive funciona no aplicativo Android instalado e atualizado.</p>
      ` : !connected ? `
        <div class="browser-path" style="margin:0 0 9px;border-color:#b45309;color:#b45309;font-weight:600;">
          <div>Conecte o Google Drive e autorize a leitura e o envio para o aplicativo procurar e enviar módulos na pasta Módulos criados.</div>
          <div class="browser-actions" style="margin:8px 0 0;">
            <button type="button" class="primary-btn" id="cfg-drive-modules-connect" ${busy ? 'disabled' : ''}>
              Conectar Google Drive e autorizar leitura e envio
            </button>
          </div>
        </div>
      ` : !canRead ? `
        <div class="browser-path" style="margin:0 0 9px;border-color:#b45309;color:#b45309;font-weight:600;">
          <div>Falta autorizar a leitura do Drive: a pasta Módulos criados foi criada fora do aplicativo e a permissão antiga do backup não a enxerga. Reconecte uma vez e autorize a leitura e o envio; o backup continua como está. O mesmo botão está em Dados &amp; Offline → Backup.</div>
          <div class="browser-actions" style="margin:8px 0 0;">
            <button type="button" class="primary-btn" id="cfg-drive-modules-connect" ${busy ? 'disabled' : ''}>
              Reconectar e autorizar leitura e envio do Drive
            </button>
          </div>
        </div>
      ` : !canWrite ? `
        <div class="browser-path" style="margin:0 0 9px;border-color:#b45309;color:#b45309;font-weight:600;">
          <div>Falta autorizar o envio ao Drive: a leitura já funciona, mas subir módulo de EstudoBiblico/Download para Módulos criados (e tirar o antigo de lá) pede a permissão de escrita. Reconecte uma vez e autorize; o que estiver aguardando sobe sozinho depois.</div>
          <div class="browser-actions" style="margin:8px 0 0;">
            <button type="button" class="primary-btn" id="cfg-drive-modules-connect" ${busy ? 'disabled' : ''}>
              Reconectar e autorizar leitura e envio do Drive
            </button>
          </div>
        </div>
      ` : ''}
      ${connectError ? `
        <div class="browser-path" style="margin:0 0 9px;border-color:#b91c1c;color:#b91c1c;font-weight:600;">
          ${escapeHtml(connectError)}
        </div>
      ` : ''}
      ${busy ? `
        <div class="browser-path" data-drive-modules-label style="margin:0 0 9px;color:var(--accent);font-weight:600;">
          ${escapeHtml(busyLabel || 'Procurando módulos no Google Drive...')}
        </div>
      ` : last && last.message ? `
        <div class="browser-path" style="margin:0 0 9px;">
          ${last.at ? `<div><strong>Última verificação:</strong> ${escapeHtml(formatDateBr(last.at))}</div>` : ''}
          ${reportHtml(last)}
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

      <div class="row-title" style="margin-top:14px;">Caixa da MJ</div>
      <p class="row-sub" style="margin:5px 0 8px;">
        Canal entre este aplicativo e a MJ pelo Drive, em <strong>${escapeHtml(mj.path)}</strong>:
        o aplicativo deixa lá, só quando muda, os erros explicados deste ${escapeHtml(mj.deviceLabel)},
        os módulos novos para auditoria e os pedidos que você fizer aqui; a MJ responde e deixa
        sugestões preparadas fora do aplicativo, que aparecem abaixo como texto. Nada vindo do
        Drive é executado e nenhuma IA é gasta dentro do aplicativo por isto.
        ${mj.pending.length ? `Aguardando envio: ${escapeHtml(mj.pending.join(', '))} — sobe sozinho na próxima verificação.` : ''}
      </p>
      ${printQueue.pending ? `
      <div class="browser-path" style="margin:0 0 9px;border-color:#b45309;color:#b45309;font-weight:600;">
        <div>Prints para a MJ aguardando envio ao Drive: ${printQueue.prints} print(s) em ${printQueue.pending} remessa(s), guardados neste aparelho — ainda não chegaram à MJ.</div>
        ${printQueue.lastError ? `<div style="margin-top:4px;">Motivo: ${escapeHtml(printQueue.lastError)}</div>` : ''}
        ${printQueue.needsReconnect && !canWrite ? `<div style="margin-top:4px;">Toque no botão Reconectar e autorizar leitura e envio do Drive, acima nesta mesma tela, e autorize uma vez; os prints sobem sozinhos depois.</div>` : ''}
        <div class="browser-actions" style="margin:8px 0 0;">
          <button type="button" class="primary-btn" id="cfg-mj-prints-send" ${busy ? 'disabled' : ''}>
            Enviar prints aguardando agora
          </button>
        </div>
      </div>` : ''}
      <div style="margin:0 0 8px;">
        <label for="cfg-mj-request" style="display:block;font-size:13px;margin:0 0 4px;">Pedir ajuda ou melhoria à MJ, de dentro do aplicativo</label>
        <textarea id="cfg-mj-request" rows="3" style="width:100%;box-sizing:border-box;" placeholder="Escreva o pedido ou a pergunta para a MJ"></textarea>
        <div class="browser-actions" style="margin:6px 0 0;flex-wrap:wrap;align-items:center;">
          <button type="button" class="primary-btn" id="cfg-mj-request-send">Enviar pedido à MJ</button>
          <label style="display:inline-flex;align-items:center;gap:6px;font-size:13px;">
            <input type="checkbox" id="cfg-mj-usage" ${mj.usageEnabled ? 'checked' : ''} />
            Anotar o que mais uso (só contagem, sem conteúdo) para a MJ sugerir melhor
          </label>
        </div>
        ${mj.pedidos.length ? `<p class="row-sub" style="margin:6px 0 0;">Último pedido: ${escapeHtml(mj.pedidos[0].pedido)} (${mj.pedidos[0].estado === 'enviado' ? 'enviado ao Drive' : 'aguardando envio, sobe sozinho'}).</p>` : ''}
      </div>
      ${mj.respostas.length ? `
      <div class="browser-path" style="margin:0 0 9px;">
        <div><strong>Respostas da MJ (${mj.respostas.length})</strong></div>
        ${mj.respostas.map((r) => `<div style="margin-top:6px;"><strong>${escapeHtml(r.titulo)}</strong>${r.data ? ` · ${escapeHtml(r.data)}` : ''}<div>${escapeHtml(r.texto)}</div></div>`).join('')}
      </div>` : ''}
      ${mj.sugestoes.length ? `
      <div class="browser-path" style="margin:0 0 9px;">
        <div><strong>Sugestões da MJ (${mj.sugestoes.length})</strong></div>
        ${mj.sugestoes.map((r) => `<div style="margin-top:6px;"><strong>${escapeHtml(r.titulo)}</strong>${r.data ? ` · ${escapeHtml(r.data)}` : ''}<div>${escapeHtml(r.texto)}</div></div>`).join('')}
      </div>` : ''}
    `;
  }

  function bindEvents() {
    modal.body.querySelector('#cfg-drive-modules-connect')?.addEventListener('click', async () => {
      if (busy) return;
      if (driveStatus && driveStatus.clientIdSaved && !driveStatus.clientSecretSaved) {
        // Sem o Client Secret o Google autoriza no navegador, mas
        // recusa concluir (Fabio, 22/12/2026): o campo que o aviso
        // aponta existe e fica visível em Dados & Offline → Backup.
        connectError = 'Falta o Client Secret deste cliente OAuth: sem ele o Google autoriza no navegador, mas recusa concluir a conexão. Pegue o Client Secret do mesmo cliente em console.cloud.google.com → APIs e serviços → Credenciais, cole no campo Client Secret em Dados & Offline → Backup e toque em Conectar Google Drive.';
        eventBus.emit(EVENTS.TOAST, connectError);
        rerender();
        return;
      }
      if (!(driveStatus && driveStatus.clientIdSaved)) {
        // Sem Client ID salvo não há como abrir a autorização daqui:
        // o formulário que o aviso aponta existe e fica visível em
        // Dados & Offline → Backup enquanto não há conexão.
        connectError = 'Falta o Client ID OAuth 2.0: preencha o formulário em Dados & Offline → Backup e toque em Conectar Google Drive.';
        eventBus.emit(EVENTS.TOAST, connectError);
        rerender();
        return;
      }
      busy = true;
      busyLabel = 'Abrindo navegador para autorizar sua conta Google...';
      connectError = '';
      rerender();
      try {
        await connectGoogleDrive({});
        try { window.localStorage.removeItem(DRIVE_AUTH_EXPIRED_KEY); } catch (err) { /* sem armazenamento */ }
        driveStatus = await getGoogleDriveStatus();
        const ok = Boolean(driveStatus && driveStatus.connected
          && driveStatus.canReadDriveModules && driveStatus.canWriteDriveModules);
        result = {
          at: Date.now(),
          status: ok ? 'authorized' : 'needs-reconnect',
          message: ok
            ? 'Leitura e envio do Drive autorizados. Toque em Procurar atualização de módulos.'
            : 'O Google Drive conectou, mas a leitura e o envio não foram autorizados. Toque em Reconectar e autorizar leitura e envio do Drive e aceite na tela do Google.',
          pendingCount: 0,
          downloadedCount: 0,
          uploadedCount: 0,
          uploadPendingCount: 0
        };
        eventBus.emit(EVENTS.TOAST, result.message);
        if (ok) {
          // Autorizou o envio: o que aguardava (prints para a MJ e
          // caixa) sobe sozinho, sem esperar a próxima abertura.
          try {
            const flushed = await flushMjPrintQueue();
            if (flushed.sent > 0) {
              eventBus.emit(EVENTS.TOAST,
                'Prints aguardando foram enviados para a MJ pelo Drive.');
            }
          } catch (err) { /* estado continua visível em Fontes */ }
          try { await syncMjDriveBox(); } catch (err) { /* idem */ }
        }
      } catch (err) {
        connectError = userErrorMessage(err, 'Falha ao conectar com o Google Drive.');
        eventBus.emit(EVENTS.TOAST, connectError);
        driveStatus = await getGoogleDriveStatus().catch(() => driveStatus);
      } finally {
        busy = false;
        busyLabel = '';
        if (isModalOpen() && isTabActive('sources')) rerender();
      }
    });

    modal.body.querySelector('#cfg-drive-modules-auto')?.addEventListener('change', (ev) => {
      setAutoDownloadEnabled(Boolean(ev.currentTarget.checked));
      eventBus.emit(EVENTS.TOAST, ev.currentTarget.checked
        ? 'Módulos novos do Drive serão baixados automaticamente.'
        : 'Módulos novos do Drive só serão avisados, sem baixar sozinho.');
    });

    modal.body.querySelector('#cfg-mj-usage')?.addEventListener('change', (ev) => {
      setUsageLearningEnabled(Boolean(ev.currentTarget.checked));
      eventBus.emit(EVENTS.TOAST, ev.currentTarget.checked
        ? 'Contagem de uso ligada: só números de abertura, sem conteúdo.'
        : 'Contagem de uso desligada e apagada neste aparelho.');
    });

    modal.body.querySelector('#cfg-mj-request-send')?.addEventListener('click', async () => {
      const field = modal.body.querySelector('#cfg-mj-request');
      const text = field ? String(field.value || '').trim() : '';
      if (!text) {
        eventBus.emit(EVENTS.TOAST, 'Escreva o pedido para a MJ antes de enviar.');
        return;
      }
      addMjRequest(text, 'Configurações → Fontes → Caixa da MJ');
      eventBus.emit(EVENTS.TOAST, 'Pedido guardado. Enviando para a caixa da MJ no Drive...');
      try { await syncMjDriveBox(); } catch (err) { /* fica aguardando envio */ }
      if (isModalOpen() && isTabActive('sources')) rerender();
    });

    modal.body.querySelector('#cfg-mj-prints-send')?.addEventListener('click', async () => {
      if (busy) return;
      busy = true;
      busyLabel = 'Enviando prints aguardando para a MJ pelo Drive...';
      rerender();
      try {
        const flushed = await flushMjPrintQueue();
        eventBus.emit(EVENTS.TOAST, flushed.sent > 0
          ? 'Prints enviados para a MJ pelo Drive.'
          : (flushed.lastError
            || 'Os prints continuam guardados neste aparelho, aguardando envio.'));
      } finally {
        busy = false;
        busyLabel = '';
        if (isModalOpen() && isTabActive('sources')) rerender();
      }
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
            const verb = ev && ev.uploading ? 'Enviando' : 'Baixando';
            busyLabel = ev && ev.starting
              ? `${verb} ${ev.fileName}...`
              : `${verb} ${ev.fileName}... ${pct}%`;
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
          pendingCount: (res.pending || res.updates || []).length,
          downloadedCount: (res.downloaded || []).length,
          uploadedCount: (res.uploaded || []).length,
          uploadPendingCount: (res.uploadPending || []).length,
          report: res.report || null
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

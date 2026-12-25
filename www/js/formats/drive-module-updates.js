/**
 * Módulos criados no Google Drive (pedido do Fabio, 21/12/2026).
 *
 * Os módulos que o Zé cria ficam na pasta "Módulos criados" do Drive
 * dele: Bíblia, Dicionários e Comentários com os módulos MySword
 * (versão no nome do arquivo, ex.:
 * Dicionario_Biblico_Wycliffe_v1.1.dct.mybible) e Go Bible com os
 * módulos próprios .ebapp do aplicativo (Fabio, 21/12/2026). Este
 * serviço procura nessas subpastas, compara a versão do nome com a do
 * módulo instalado e baixa a mais nova para EstudoBiblico/Download,
 * de onde o organizador registra como qualquer módulo movido para lá
 * (.ebapp vai para Modulos/Aplicacoes, MySword para a pasta dele).
 *
 * Limite técnico: a pasta foi criada fora do aplicativo, então o
 * escopo antigo do backup (drive.file, só arquivos criados pelo app)
 * não a enxerga. A conexão passou a pedir também drive.readonly
 * (somente leitura); quem já tinha conectado precisa reconectar uma
 * vez e autorizar a leitura. Nada é apagado do Drive. No aparelho,
 * registrada a versão nova, as antigas do mesmo módulo são apagadas
 * e fica só a mais nova (Fabio, 21/12/2026; limpeza nativa em
 * ModuleVersionCleanup, só módulo registrado dentro de
 * EstudoBiblico/Modulos, identidade conferida; se a nova falhar no
 * download ou no registro, a antiga fica).
 */

import { nativeBridge } from '../bridge/native-bridge.js';
import { eventBus, EVENTS } from '../core/events.js';
import { userErrorMessage } from '../core/user-facing-error.js';
import { isRetiredEbAppFileName, clearEbAppCache } from './ebapp.js';
import {
  getGoogleDriveStatus,
  isGoogleDriveBackupAvailable
} from './google-drive-backup-service.js';

const LAST_CHECK_KEY = 'go_bible_drive_modules_last_check_v1';
const AUTO_DOWNLOAD_KEY = 'go_bible_drive_modules_auto_download_v1';
const LAST_RESULT_KEY = 'go_bible_drive_modules_last_result_v1';
const PENDING_KEY = 'go_bible_drive_modules_pending_v1';

// Extensões de módulo aceitas na pasta (as mesmas que o organizador de
// EstudoBiblico/Download reconhece para Bíblia/Comentários/Dicionário).
const MODULE_EXTENSIONS = [
  '.bbl.mybible', '.cmt.mybible', '.dct.mybible', '.bok.mybible',
  '.mybible', '.ebapp'
];
// Base do Texto Original (25/12/2026): macula_bible.db mora na
// pasta Go Bible do Drive e baixa como módulo; o organizador de
// EstudoBiblico/Download já sabe guardá-la em Bancos/MACULA.
// Só este nome exato — .db genérico nunca entra.
const MACULA_FILE_NAME = 'macula_bible.db';

function getPlugin() {
  if (typeof window === 'undefined') return null;
  const cap = window.Capacitor;
  if (!cap || !cap.Plugins || !cap.Plugins.GoogleDriveBackup) return null;
  return cap.Plugins.GoogleDriveBackup;
}

export function isDriveModuleUpdateSupported() {
  const p = getPlugin();
  return Boolean(isGoogleDriveBackupAvailable()
    && p && typeof p.listDriveModuleFiles === 'function'
    && typeof p.downloadDriveModuleFile === 'function');
}

/**
 * Quebra o nome do arquivo em base + versão.
 * "Dicionario_Biblico_Wycliffe_v1.1.dct.mybible"
 *   -> { base: 'dicionario_biblico_wycliffe', version: [1,1], versionLabel: 'v1.1' }
 * Sem versão no nome -> version null (instalado antigo, anterior ao
 * padrão de versão no nome; qualquer versão no Drive conta como nova).
 */
export function parseModuleFileName(fileName) {
  const raw = String(fileName || '').trim();
  const lower = raw.toLowerCase();
  const ext = lower === MACULA_FILE_NAME
    ? '.db'
    : (MODULE_EXTENSIONS.find((e) => lower.endsWith(e)) || '');
  if (!ext) return null;
  const stem = raw.slice(0, raw.length - ext.length);
  const match = stem.match(/^(.*?)[_\-\s]v(\d+(?:\.\d+)*)$/i);
  if (match) {
    return {
      fileName: raw,
      base: match[1].toLowerCase(),
      extension: ext,
      version: match[2].split('.').map((n) => Number(n) || 0),
      versionLabel: `v${match[2]}`
    };
  }
  return {
    fileName: raw,
    base: stem.toLowerCase(),
    extension: ext,
    version: null,
    versionLabel: ''
  };
}

/** -1 a mais velha, 0 igual, 1 a mais nova. Sem versão = mais velha que qualquer versão. */
export function compareModuleVersions(a, b) {
  if (!a && !b) return 0;
  if (!a) return -1;
  if (!b) return 1;
  const len = Math.max(a.length, b.length);
  for (let i = 0; i < len; i++) {
    const diff = (a[i] || 0) - (b[i] || 0);
    if (diff !== 0) return diff > 0 ? 1 : -1;
  }
  return 0;
}

function moduleKey(parsed) {
  return `${parsed.base}|${parsed.extension}`;
}

/**
 * Decide, para cada arquivo do Drive, se é novo, atualização ou já
 * está no aparelho na mesma versão (ou mais nova). Puro, testável.
 * installed: nomes de arquivo dos módulos registrados, ou objetos
 * { name/fileName, fileSize } (o tamanho entra na comparação do
 * .ebapp, abaixo). remoteFiles: [{ id, name, category, sizeBytes,
 * md5, modifiedTime }] — category é a subpasta (Bíblia, Dicionários,
 * Comentários ou Go Bible).
 *
 * Módulo próprio .ebapp (subpasta Go Bible) costuma não ter versão no
 * nome (ex.: HarpaCrista.ebapp): sem versão dos dois lados, presença
 * com o mesmo tamanho conta como já instalado igual e não baixa de
 * novo; tamanho diferente é arquivo refeito no Drive e baixa (o
 * organizador sempre substitui o .ebapp de destino, então não entra
 * em laço). Com versão no nome, vale a versão, como no MySword.
 */
export function planDriveModuleUpdates(installed, remoteFiles) {
  const installedByKey = new Map();
  for (const item of installed || []) {
    const name = typeof item === 'string'
      ? item
      : String((item && (item.fileName || item.name
        || String(item.path || '').split(/[\\/]/).pop())) || '');
    const parsed = parseModuleFileName(name);
    if (!parsed) continue;
    parsed.fileSize = typeof item === 'string'
      ? 0 : Number(item && (item.fileSize ?? item.sizeBytes)) || 0;
    const key = moduleKey(parsed);
    if (!installedByKey.has(key)) installedByKey.set(key, []);
    installedByKey.get(key).push(parsed);
  }

  // No Drive pode haver mais de uma versão do mesmo módulo: vale a maior.
  const remoteByKey = new Map();
  for (const file of remoteFiles || []) {
    const parsed = parseModuleFileName(file && file.name);
    if (!parsed) continue;
    // .ebapp aposentado (aplicação removida/transformado em MySword)
    // que ainda estiver na pasta Go Bible do Drive não baixa de
    // novo: sem isso, a limpeza do aparelho e a procura entrariam
    // em laço de baixar/apagar. Nada é apagado do Drive.
    if (isRetiredEbAppFileName(parsed.fileName)) continue;
    const key = moduleKey(parsed);
    const prev = remoteByKey.get(key);
    if (!prev || compareModuleVersions(parsed.version, prev.parsed.version) > 0) {
      remoteByKey.set(key, { file, parsed });
    }
  }

  const updates = [];
  const upToDate = [];
  for (const [key, { file, parsed }] of remoteByKey) {
    const copies = installedByKey.get(key) || [];
    // Instalado que manda na comparação: a maior versão; empatando,
    // qualquer cópia com o mesmo tamanho do arquivo do Drive prova
    // que ele já está no aparelho igual.
    let installedBest = null;
    for (const copy of copies) {
      if (!installedBest
          || compareModuleVersions(copy.version, installedBest.version) > 0) {
        installedBest = copy;
      }
    }
    const remoteSize = Number(file.sizeBytes) || 0;
    const sameSizeInstalled = installedBest && remoteSize > 0 && copies.some(
      (copy) => compareModuleVersions(copy.version, installedBest.version) === 0
        && copy.fileSize === remoteSize);
    const entry = {
      id: String(file.id || ''),
      name: parsed.fileName,
      category: String(file.category || ''),
      sizeBytes: remoteSize,
      md5: String(file.md5 || ''),
      modifiedTime: String(file.modifiedTime || ''),
      remoteVersionLabel: parsed.versionLabel,
      installedVersionLabel: installedBest ? installedBest.versionLabel : '',
      installedFileName: installedBest ? installedBest.fileName : '',
      kind: !installedBest ? 'novo' : 'atualizacao'
    };
    const versionCmp = installedBest
      ? compareModuleVersions(parsed.version, installedBest.version) : 1;
    // .ebapp sem versão nova no nome, mas com tamanho diferente do
    // instalado: foi refeito no Drive e baixa. MySword na mesma
    // versão não baixa por tamanho (o organizador preserva cópia
    // diferente mais recente e a busca entraria em laço).
    const ebappRefreshed = Boolean(installedBest) && versionCmp === 0
      && (parsed.extension === '.ebapp' || parsed.extension === '.db')
      && remoteSize > 0
      && installedBest.fileSize > 0 && !sameSizeInstalled;
    if (!installedBest || versionCmp > 0 || ebappRefreshed) {
      updates.push(entry);
    } else {
      upToDate.push(entry);
    }
  }
  const byName = (a, b) => a.name.localeCompare(b.name, 'pt-BR');
  updates.sort(byName);
  upToDate.sort(byName);
  return { updates, upToDate };
}

export function isAutoDownloadEnabled() {
  try {
    return window.localStorage.getItem(AUTO_DOWNLOAD_KEY) !== '0';
  } catch (err) {
    return true;
  }
}

export function setAutoDownloadEnabled(enabled) {
  try {
    window.localStorage.setItem(AUTO_DOWNLOAD_KEY, enabled ? '1' : '0');
  } catch (err) { /* sem persistência: vale o padrão ligado */ }
}

export function lastDriveModuleCheck() {
  try {
    const raw = window.localStorage.getItem(LAST_RESULT_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch (err) {
    return null;
  }
}

function saveLastResult(result) {
  try {
    window.localStorage.setItem(LAST_CHECK_KEY, String(Date.now()));
    window.localStorage.setItem(LAST_RESULT_KEY, JSON.stringify(result));
  } catch (err) { /* resumo é conveniência, não bloqueia */ }
}

async function installedModules() {
  // Sem filtro de tipo: a lista traz Bíblia/Comentários/Dicionários
  // MySword e também os módulos próprios .ebapp (Aplicações), que é
  // o que a subpasta Go Bible compara.
  const res = await nativeBridge.listModules();
  const modules = res && Array.isArray(res.modules) ? res.modules : [];
  const installed = modules
    .map((m) => ({
      fileName: String((m && (m.fileName
        || String(m.path || '').split(/[\\/]/).pop())) || ''),
      fileSize: Number(m && m.fileSize) || 0
    }))
    .filter((m) => m.fileName);
  // macula_bible.db não é módulo registrado: sem isto, baixaria de
  // novo (392 MB) a cada procura. Instalada e válida, entra na
  // comparação pelo tamanho, como .ebapp.
  try {
    if (typeof nativeBridge.getMaculaDb === 'function') {
      const macula = await nativeBridge.getMaculaDb();
      if (macula && macula.valid && macula.path) {
        installed.push({
          fileName: MACULA_FILE_NAME,
          fileSize: Number(macula.sizeBytes) || 0
        });
      }
    }
  } catch (err) { /* sem base: ela entra como nova e baixa */ }
  return installed;
}

let checkInFlight = null;
let resumeTimer = null;
let resumeAttempt = 0;

// Perda de rede/DNS no meio do lote (Fabio, 25/12/2026): o lote
// baixou 2 módulos e tentou dezenas de arquivos um a um com o mesmo
// erro de DNS por extenso. Perda de rede PARA o lote na hora: o
// arquivo da vez e os seguintes viram pendentes guardados, e a
// retomada é sozinha quando a rede voltar (evento online, volta ao
// primeiro plano ou espera crescente), sem Fabio tocar em nada.
export function isDriveNetworkLoss(err) {
  if (err && err.code === 'DRIVE_NETWORK_LOST') return true;
  const msg = String((err && err.message) || err || '');
  return /sem internet|falha de DNS|nenhuma rede ativa|não conseguiu localizar o servidor|conexão com o Google foi cortada|não conseguiu abrir a conexão/i
    .test(msg);
}

function savePending(names) {
  try {
    if (names && names.length) {
      window.localStorage.setItem(PENDING_KEY, JSON.stringify({
        at: Date.now(), names
      }));
    } else {
      window.localStorage.removeItem(PENDING_KEY);
    }
  } catch (err) { /* pendente é conveniência de retomada */ }
}

export function pendingDriveModules() {
  try {
    const raw = window.localStorage.getItem(PENDING_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    return parsed && Array.isArray(parsed.names) ? parsed.names : [];
  } catch (err) {
    return [];
  }
}

function resumePending() {
  if (!pendingDriveModules().length || checkInFlight) return;
  if (typeof document !== 'undefined' && document.hidden) return;
  checkDriveModuleUpdates({ download: true }).then((res) => {
    if ((res.status === 'downloaded' || res.status === 'partial')
        && (res.downloaded || []).length) {
      eventBus.emit(EVENTS.TOAST, res.message);
    }
  }).catch(() => { /* retomada automática nunca vira erro na tela */ });
}

function scheduleResume() {
  if (resumeTimer || typeof window === 'undefined') return;
  const waits = [60_000, 5 * 60_000, 15 * 60_000, 30 * 60_000];
  const wait = waits[Math.min(resumeAttempt, waits.length - 1)];
  resumeAttempt += 1;
  resumeTimer = window.setTimeout(() => {
    resumeTimer = null;
    if (typeof document !== 'undefined' && document.hidden) {
      scheduleResume();
      return;
    }
    resumePending();
  }, wait);
}

let resumeListenersBound = false;
function bindResumeListeners() {
  if (resumeListenersBound || typeof window === 'undefined') return;
  resumeListenersBound = true;
  window.addEventListener('online', resumePending);
  document.addEventListener('visibilitychange', resumePending);
  // Módulo ausente detectado numa tela entra na fila de pendentes
  // (ebapp.js) e avisa aqui: baixa sozinho, sem esperar a próxima
  // procura de 6 horas nem Fabio mover arquivo.
  window.addEventListener('gb:drive-module-wanted', resumePending);
}

/**
 * Procura módulos novos/atualizados na pasta do Drive e, se
 * download=true, baixa os pendentes um a um para
 * EstudoBiblico/Download (o organizador registra em seguida).
 * Nunca lança: devolve { status, message, updates, downloaded, ... }
 * com mensagem em pt-BR pronta para a tela.
 */
export function checkDriveModuleUpdates({ download = true, onProgress = null } = {}) {
  bindResumeListeners();
  if (checkInFlight) return checkInFlight;
  checkInFlight = (async () => {
    const finish = (result) => {
      saveLastResult({
        at: Date.now(),
        status: result.status,
        message: result.message,
        pendingCount: (result.pending || result.updates || []).length,
        downloadedCount: (result.downloaded || []).length,
        // Relatório estruturado e curto (25/12/2026): nomes agrupados
        // por motivo e diagnóstico uma vez só; a tela nunca repete o
        // mesmo parágrafo por módulo.
        report: result.report || null
      });
      return result;
    };
    try {
      if (!isDriveModuleUpdateSupported()) {
        return finish({
          status: 'unsupported', updates: [], downloaded: [],
          message: 'A busca de módulos no Google Drive funciona no aplicativo Android instalado e atualizado.'
        });
      }
      const status = await getGoogleDriveStatus();
      if (!status || !status.connected) {
        return finish({
          status: 'not-connected', updates: [], downloaded: [],
          message: 'Conecte o Google Drive tocando em "Conectar Google Drive e autorizar leitura" em Configurações → Fontes → Módulos do Drive (ou em Dados & Offline → Backup) para o aplicativo procurar módulos na pasta Módulos criados.'
        });
      }
      if (!status.canReadDriveModules) {
        return finish({
          status: 'needs-reconnect', updates: [], downloaded: [],
          message: 'Falta autorizar a leitura do Drive: toque em "Reconectar e autorizar leitura do Drive" em Configurações → Fontes → Módulos do Drive (o mesmo botão está em Dados & Offline → Backup) e autorize a leitura uma vez. É isso que permite enxergar a pasta Módulos criados; o backup continua como está.'
        });
      }

      const plugin = getPlugin();
      const listed = await plugin.listDriveModuleFiles();
      if (!listed || listed.ok !== true) {
        return finish({
          status: listed && listed.needsReconnect ? 'needs-reconnect' : 'folder-missing',
          updates: [], downloaded: [],
          message: String((listed && listed.message)
            || 'Não consegui ler a pasta Módulos criados no Google Drive.')
        });
      }

      const remoteFiles = Array.isArray(listed.files) ? listed.files : [];
      const { updates, upToDate } = planDriveModuleUpdates(
        await installedModules(), remoteFiles);

      if (!updates.length) {
        return finish({
          status: 'up-to-date', updates: [], upToDate, downloaded: [],
          message: remoteFiles.length
            ? `Tudo atualizado: ${upToDate.length} módulo(s) da pasta já estão no aparelho na versão mais nova.`
            : 'A pasta Módulos criados está vazia no Google Drive (subpastas Bíblia, Dicionários, Comentários e Go Bible).'
        });
      }

      if (!download) {
        return finish({
          status: 'updates-available', updates, upToDate, downloaded: [],
          message: `${updates.length} módulo(s) novo(s) ou atualizado(s) na pasta do Drive, aguardando download.`
        });
      }

      const downloaded = [];
      const failed = [];
      const pending = [];
      let networkLost = false;
      let diagnostic = '';
      let progressHandle = null;
      if (typeof onProgress === 'function' && typeof plugin.addListener === 'function') {
        try {
          progressHandle = await plugin.addListener(
            'driveModuleDownloadProgress', onProgress);
        } catch (err) { progressHandle = null; }
      }
      // Primeiro plano discreto durante o lote (mesmo tratamento do
      // OAuth): sair do aplicativo não derruba a rede do processo.
      if (typeof plugin.beginDriveModuleBatch === 'function') {
        try { await plugin.beginDriveModuleBatch(); } catch (err) { /* segue sem */ }
      }
      try {
        for (let i = 0; i < updates.length; i++) {
          const entry = updates[i];
          if (typeof onProgress === 'function') {
            onProgress({ fileName: entry.name, percent: 0, starting: true });
          }
          try {
            const res = await plugin.downloadDriveModuleFile({
              fileId: entry.id,
              fileName: entry.name,
              sizeBytes: entry.sizeBytes,
              md5: entry.md5
            });
            downloaded.push({ ...entry, path: String((res && res.path) || '') });
          } catch (err) {
            const error = String((err && err.message) || err || 'falha no download');
            // Perda de rede/DNS para o lote na hora: este e os
            // seguintes são pendentes guardados para retomar
            // sozinho, não falhas repetidas arquivo a arquivo.
            if (isDriveNetworkLoss(err)) {
              networkLost = true;
              const diag = error.match(/Diagnóstico:[^.]*\./);
              diagnostic = diag ? diag[0] : '';
              for (let j = i; j < updates.length; j++) pending.push(updates[j]);
              break;
            }
            failed.push({ ...entry, error });
            // Auth expirada para o lote: repetir arquivo a arquivo só
            // repetiria o mesmo 401. O resto vira pendente nomeado.
            if (/autoriza[cç][aã]o expirou/i.test(error)) {
              for (let j = i + 1; j < updates.length; j++) pending.push(updates[j]);
              break;
            }
          }
        }
      } finally {
        if (typeof plugin.endDriveModuleBatch === 'function') {
          try { await plugin.endDriveModuleBatch(); } catch (err) { /* já parou */ }
        }
        try {
          if (progressHandle && typeof progressHandle.remove === 'function') {
            await progressHandle.remove();
          }
        } catch (err) { /* listener já removido */ }
      }

      if (downloaded.length) clearEbAppCache();
      if (networkLost) {
        savePending(pending.map((u) => u.name));
        bindResumeListeners();
        scheduleResume();
      } else {
        savePending([]);
        resumeAttempt = 0;
      }

      // Relatório curto: resumo com contagens, nomes agrupados por
      // motivo e diagnóstico uma vez só (Fabio, 25/12/2026 — antes
      // cada módulo repetia o parágrafo inteiro do erro e a página
      // nem cabia). Detalhe completo fica atrás de "Ver detalhes"
      // na tela, a partir de report.
      const reasonOf = (f) => userErrorMessage(
        f.error, 'falha no download, tente de novo')
        .replace(/\s*Diagnóstico:[^.]*\./, '').trim();
      const failedByReason = new Map();
      for (const f of failed) {
        const reason = reasonOf(f);
        if (!failedByReason.has(reason)) failedByReason.set(reason, []);
        failedByReason.get(reason).push(f.name);
      }
      const report = {
        downloaded: downloaded.map((d) => d.name),
        failedGroups: [...failedByReason.entries()]
          .map(([reason, names]) => ({ reason, names })),
        pending: pending.map((u) => u.name),
        networkLost,
        diagnostic
      };
      const parts = [];
      if (downloaded.length) {
        parts.push(`Baixados ${downloaded.length} módulo(s) para EstudoBiblico/Download, registrando agora (fica só a versão mais nova de cada um).`);
      }
      if (networkLost) {
        parts.push(`A rede caiu no meio: ${pending.length} módulo(s) ficaram pendentes e o aplicativo retoma sozinho quando a internet voltar.`);
      } else if (pending.length) {
        parts.push(`${pending.length} módulo(s) ficaram pendentes para a próxima verificação.`);
      }
      if (failed.length) {
        parts.push(`${failed.length} módulo(s) não baixaram — motivo em Ver detalhes.`);
      }
      return finish({
        status: (failed.length || pending.length) ? 'partial' : 'downloaded',
        updates, upToDate, downloaded, failed, pending, networkLost, report,
        message: parts.join(' ')
      });
    } catch (err) {
      return finish({
        status: 'error', updates: [], downloaded: [],
        message: 'Não foi possível procurar módulos no Google Drive agora. Confira a internet e tente de novo.'
      });
    } finally {
      checkInFlight = null;
    }
  })();
  return checkInFlight;
}

const AUTO_CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000;
let autoCheckScheduled = false;

/**
 * Monitoramento como o da atualização do aplicativo: verifica depois
 * da abertura (fora do pré-voo, rede nunca bloqueia) e a cada 6 horas
 * com o aplicativo aberto. Silêncio total sem novidade, sem internet
 * ou sem autorização de leitura — o aviso de reconectar fica na tela
 * de Configurações, sem insistir a cada abertura. Baixa sozinho só se
 * "Baixar automaticamente" estiver ligado; desligado, só avisa.
 */
export function scheduleDriveModuleUpdateCheck({ onDownloaded = null } = {}) {
  if (autoCheckScheduled) return;
  autoCheckScheduled = true;
  const run = async () => {
    // Escondido em segundo plano não procura nem baixa (25/12/2026):
    // rede + download acordando o processo parado só aumenta a
    // pegada e a chance de o Android encerrá-lo. A próxima abertura
    // (4s) ou o botão manual em Fontes fazem a procura.
    if (typeof document !== 'undefined' && document.hidden) return;
    try {
      const res = await checkDriveModuleUpdates({
        // Pendente de lote interrompido por rede retoma mesmo com o
        // automático desligado: foi download já começado.
        download: isAutoDownloadEnabled() || pendingDriveModules().length > 0
      });
      if (res.status === 'downloaded' || res.status === 'partial') {
        eventBus.emit(EVENTS.TOAST, res.message);
        if ((res.downloaded || []).length && typeof onDownloaded === 'function') {
          onDownloaded(res);
        }
      } else if (res.status === 'updates-available') {
        eventBus.emit(EVENTS.TOAST,
          `${res.message} Baixe em Configurações → Fontes → Módulos do Drive.`);
      }
    } catch (err) { /* automático nunca vira erro na tela */ }
  };
  bindResumeListeners();
  window.setTimeout(run, 4000);
  window.setInterval(run, AUTO_CHECK_INTERVAL_MS);
}

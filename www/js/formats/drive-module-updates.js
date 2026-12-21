/**
 * Módulos criados no Google Drive (pedido do Fabio, 21/12/2026).
 *
 * Os módulos que o Zé cria ficam na pasta "Módulos criados" do Drive
 * dele, nas subpastas Bíblia, Dicionários e Comentários, com a versão
 * no nome do arquivo (ex.: Dicionario_Biblico_Wycliffe_v1.1.dct.mybible).
 * Este serviço procura nessa pasta, compara a versão do nome com a do
 * módulo instalado e baixa a mais nova para EstudoBiblico/Download,
 * de onde o organizador registra como qualquer módulo movido para lá.
 *
 * Limite técnico: a pasta foi criada fora do aplicativo, então o
 * escopo antigo do backup (drive.file, só arquivos criados pelo app)
 * não a enxerga. A conexão passou a pedir também drive.readonly
 * (somente leitura); quem já tinha conectado precisa reconectar uma
 * vez e autorizar a leitura. Nada é apagado do Drive nem do aparelho:
 * versão nova tem nome novo e convive com a antiga.
 */

import { nativeBridge } from '../bridge/native-bridge.js';
import { eventBus, EVENTS } from '../core/events.js';
import {
  getGoogleDriveStatus,
  isGoogleDriveBackupAvailable
} from './google-drive-backup-service.js';

const LAST_CHECK_KEY = 'go_bible_drive_modules_last_check_v1';
const AUTO_DOWNLOAD_KEY = 'go_bible_drive_modules_auto_download_v1';
const LAST_RESULT_KEY = 'go_bible_drive_modules_last_result_v1';

// Extensões de módulo aceitas na pasta (as mesmas que o organizador de
// EstudoBiblico/Download reconhece para Bíblia/Comentários/Dicionário).
const MODULE_EXTENSIONS = [
  '.bbl.mybible', '.cmt.mybible', '.dct.mybible', '.bok.mybible',
  '.mybible', '.ebapp'
];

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
  const ext = MODULE_EXTENSIONS.find((e) => lower.endsWith(e)) || '';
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
 * installedNames: nomes de arquivo dos módulos registrados.
 * remoteFiles: [{ id, name, category, sizeBytes, md5, modifiedTime }]
 */
export function planDriveModuleUpdates(installedNames, remoteFiles) {
  const installedByKey = new Map();
  for (const name of installedNames || []) {
    const parsed = parseModuleFileName(name);
    if (!parsed) continue;
    const key = moduleKey(parsed);
    const prev = installedByKey.get(key);
    if (!prev || compareModuleVersions(parsed.version, prev.version) > 0) {
      installedByKey.set(key, parsed);
    }
  }

  // No Drive pode haver mais de uma versão do mesmo módulo: vale a maior.
  const remoteByKey = new Map();
  for (const file of remoteFiles || []) {
    const parsed = parseModuleFileName(file && file.name);
    if (!parsed) continue;
    const key = moduleKey(parsed);
    const prev = remoteByKey.get(key);
    if (!prev || compareModuleVersions(parsed.version, prev.parsed.version) > 0) {
      remoteByKey.set(key, { file, parsed });
    }
  }

  const updates = [];
  const upToDate = [];
  for (const [key, { file, parsed }] of remoteByKey) {
    const installed = installedByKey.get(key) || null;
    const entry = {
      id: String(file.id || ''),
      name: parsed.fileName,
      category: String(file.category || ''),
      sizeBytes: Number(file.sizeBytes) || 0,
      md5: String(file.md5 || ''),
      modifiedTime: String(file.modifiedTime || ''),
      remoteVersionLabel: parsed.versionLabel,
      installedVersionLabel: installed ? installed.versionLabel : '',
      installedFileName: installed ? installed.fileName : '',
      kind: !installed ? 'novo' : 'atualizacao'
    };
    if (!installed || compareModuleVersions(parsed.version, installed.version) > 0) {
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

async function installedModuleNames() {
  const res = await nativeBridge.listModules();
  const modules = res && Array.isArray(res.modules) ? res.modules : [];
  return modules
    .map((m) => String((m && (m.fileName
      || String(m.path || '').split(/[\\/]/).pop())) || ''))
    .filter(Boolean);
}

let checkInFlight = null;

/**
 * Procura módulos novos/atualizados na pasta do Drive e, se
 * download=true, baixa os pendentes um a um para
 * EstudoBiblico/Download (o organizador registra em seguida).
 * Nunca lança: devolve { status, message, updates, downloaded, ... }
 * com mensagem em pt-BR pronta para a tela.
 */
export function checkDriveModuleUpdates({ download = true, onProgress = null } = {}) {
  if (checkInFlight) return checkInFlight;
  checkInFlight = (async () => {
    const finish = (result) => {
      saveLastResult({
        at: Date.now(),
        status: result.status,
        message: result.message,
        pendingCount: (result.updates || []).length,
        downloadedCount: (result.downloaded || []).length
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
        await installedModuleNames(), remoteFiles);

      if (!updates.length) {
        return finish({
          status: 'up-to-date', updates: [], upToDate, downloaded: [],
          message: remoteFiles.length
            ? `Tudo atualizado: ${upToDate.length} módulo(s) da pasta já estão no aparelho na versão mais nova.`
            : 'A pasta Módulos criados está vazia no Google Drive (subpastas Bíblia, Dicionários e Comentários).'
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
      let progressHandle = null;
      if (typeof onProgress === 'function' && typeof plugin.addListener === 'function') {
        try {
          progressHandle = await plugin.addListener(
            'driveModuleDownloadProgress', onProgress);
        } catch (err) { progressHandle = null; }
      }
      try {
        for (const entry of updates) {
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
            failed.push({
              ...entry,
              error: String((err && err.message) || err || 'falha no download')
            });
          }
        }
      } finally {
        try {
          if (progressHandle && typeof progressHandle.remove === 'function') {
            await progressHandle.remove();
          }
        } catch (err) { /* listener já removido */ }
      }

      const names = downloaded.map((d) => d.name).join(', ');
      return finish({
        status: failed.length ? 'partial' : 'downloaded',
        updates, upToDate, downloaded, failed,
        message: downloaded.length
          ? `Baixado(s) para EstudoBiblico/Download: ${names}. O aplicativo registra e o módulo aparece na área dele; a versão antiga continua no aparelho.`
            + (failed.length ? ` Não baixou: ${failed.map((f) => f.name).join(', ')}.` : '')
          : `Não foi possível baixar: ${failed.map((f) => `${f.name} (${f.error})`).join('; ')}`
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
    try {
      const res = await checkDriveModuleUpdates({
        download: isAutoDownloadEnabled()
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
  window.setTimeout(run, 4000);
  window.setInterval(run, AUTO_CHECK_INTERVAL_MS);
}

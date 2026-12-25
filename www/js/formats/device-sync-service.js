/**
 * Sincronização entre aparelhos (Fabio, 21/12/2026 — tablet x Samsung A55).
 *
 * Sincroniza SOMENTE o que Fabio produz: notas, textos do Editor,
 * marcações e as marcações da Biblioteca (S12, decisão dele em
 * 23/12/2026: identidade e lápide — apagar num aparelho não ressuscita
 * no outro; livro ainda não catalogado no outro aparelho fica pendente
 * preservado até aparecer). Módulos das pastas mysword são
 * independentes em cada aparelho e NUNCA entram aqui; arquivos de
 * livro, arquivos das pastas do aplicativo, preferências gerais e
 * chaves de API também ficam fora.
 *
 * Caminho: arquivo dedicado EstudoBiblicoDigital/Sincronizacao/
 * notas-editor-marcacoes.json no Google Drive já conectado. Cada
 * sincronização baixa, mescla no aparelho e envia o estado mesclado de
 * volta — os dois aparelhos convergem sem um apagar o trabalho do outro.
 * Não é tempo real: roda depois da abertura, a cada 15 minutos com o
 * aplicativo aberto, ao voltar ao primeiro plano (no mínimo 5 minutos
 * entre voltas) e quando Fabio toca no botão em Configurações.
 * Editar a MESMA nota/texto nos dois aparelhos ao mesmo tempo continua
 * valendo a edição mais recente (updatedAt) — declarado na tela.
 */
import {
  collectSafePreferencesAndExegesisPayload,
  restoreSafePreferencesAndExegesisPayload,
  downloadDeviceSyncJson,
  uploadDeviceSyncJson,
  getGoogleDriveStatus,
  isGoogleDriveBackupAvailable
} from './google-drive-backup-service.js';

const KEY_ENABLED = 'gb_device_sync_enabled_v1';
const KEY_LAST_AT = 'gb_device_sync_last_at_v1';
const KEY_LAST_ERROR = 'gb_device_sync_last_error_v1';
const AUTO_INTERVAL_MS = 15 * 60 * 1000;
const FOREGROUND_MIN_GAP_MS = 5 * 60 * 1000;
const START_DELAY_MS = 20 * 1000;

let syncing = false;
let scheduled = false;

function readKey(key) {
  try { return window.localStorage.getItem(key); } catch (err) { return null; }
}
function writeKey(key, value) {
  try {
    if (value === null || value === undefined || value === '') window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, String(value));
  } catch (err) { /* cota: estado da sincronização é dispensável */ }
}

export function isDeviceSyncEnabled() {
  // Ligado por padrão: só age se o Drive já estiver conectado; sem
  // conexão, fica quieto (nenhum login é inventado por conta própria).
  return readKey(KEY_ENABLED) !== '0';
}

export function setDeviceSyncEnabled(enabled) {
  writeKey(KEY_ENABLED, enabled ? '1' : '0');
}

export function getDeviceSyncState() {
  return {
    enabled: isDeviceSyncEnabled(),
    lastAt: Number(readKey(KEY_LAST_AT)) || 0,
    lastError: readKey(KEY_LAST_ERROR) || '',
    syncing
  };
}

function deviceLabel() {
  try {
    return document.documentElement.dataset.gbDevice === 'celular' ? 'celular' : 'tablet';
  } catch (err) {
    return 'aparelho';
  }
}

/**
 * Uma rodada completa: baixar -> mesclar -> enviar o mesclado.
 * Automática nunca lança nem mostra erro (sem internet/conexão é
 * silêncio); manual devolve o erro para a tela explicar.
 */
export async function syncDeviceDataNow({ manual = false } = {}) {
  if (syncing) return { ok: false, skipped: 'ja-sincronizando' };
  if (!isGoogleDriveBackupAvailable()) {
    if (manual) throw new Error('A sincronização entre aparelhos está disponível apenas no aplicativo Android instalado.');
    return { ok: false, skipped: 'sem-aplicativo' };
  }
  syncing = true;
  try {
    const status = await getGoogleDriveStatus().catch(() => null);
    if (!status || !status.connected) {
      const msg = 'Google Drive ainda não conectado neste aparelho. Conecte em Configurações → Dados & Offline → Backup (botão Conectar Google Drive) e sincronize de novo.';
      if (manual) throw new Error(msg);
      return { ok: false, skipped: 'sem-conexao' };
    }

    const remote = await downloadDeviceSyncJson();
    let merged = null;
    if (remote && remote.exists) {
      // B2-núcleo: remoto existente ilegível nunca é sobrescrito.
      let parsed = null;
      try { parsed = JSON.parse(remote.syncJson); } catch (err) { parsed = null; }
      const payload = parsed && parsed.payload && typeof parsed.payload === 'object'
        ? parsed.payload
        : parsed;
      if (!remote.syncJson || !payload || typeof payload !== 'object' || Array.isArray(payload)) {
        throw new Error('A cópia de sincronização no Google Drive está ilegível e não foi sobrescrita. Nada foi apagado neste aparelho; tente de novo ou reconecte o Drive em Configurações → Dados & Offline.');
      }
      merged = await restoreSafePreferencesAndExegesisPayload(
        JSON.stringify(payload),
        { restorePrefs: false, restoreExegesis: true }
      );
      const bad = (merged && merged.items || []).filter((i) => i.estado === 'ilegivel' || i.estado === 'falhou');
      if (bad.length) {
        throw new Error(`A sincronização foi interrompida sem enviar: não foi possível conferir ${bad.map((i) => i.nome).join(', ')}. A cópia no Google Drive não foi sobrescrita.`);
      }
    }

    const localPayload = await collectSafePreferencesAndExegesisPayload({
      includePrefs: false,
      includeExegesis: true
    });
    const envelope = {
      schema: 'go_bible_device_sync_v1',
      syncedAt: Date.now(),
      fromDevice: deviceLabel(),
      // Só dados autorais: sem preferências, sem módulos, sem arquivos.
      payload: localPayload
    };
    const up = await uploadDeviceSyncJson(JSON.stringify(envelope));
    // B2-núcleo: sucesso só depois de reler e conferir o enviado.
    const check = await downloadDeviceSyncJson();
    let checked = null;
    try { checked = JSON.parse(check && check.syncJson); } catch (err) { checked = null; }
    if (!check || !check.exists || !checked || checked.schema !== envelope.schema || Number(checked.syncedAt) !== envelope.syncedAt) {
      throw new Error('A sincronização foi enviada, mas não foi conferida ao reler do Google Drive. Nada foi anunciado como concluído; tente de novo.');
    }
    const at = envelope.syncedAt;
    writeKey(KEY_LAST_AT, at);
    writeKey(KEY_LAST_ERROR, '');
    return { ok: true, syncedAt: at, merged };
  } catch (err) {
    // Erro cru de rede em inglês nunca fica na tela (captura do Fabio
    // em 21/12/2026: "Software caused connection abort").
    const rawMsg = (err && err.message) ? err.message : 'Falha ao sincronizar.';
    const msg = /connection abort|connection reset|broken pipe|timed out|failed to fetch/i.test(rawMsg)
      ? 'A conexão com o Google Drive caiu no meio do caminho (rede instável). Nada foi apagado; a próxima sincronização tenta de novo.'
      : rawMsg;
    writeKey(KEY_LAST_ERROR, msg);
    if (manual) throw new Error(msg);
    return { ok: false, error: err };
  } finally {
    syncing = false;
  }
}

/** Agenda a sincronização automática (só no lado principal da divisão). */
export function scheduleDeviceSync() {
  if (scheduled || typeof window === 'undefined') return;
  scheduled = true;
  const runAuto = () => {
    if (!isDeviceSyncEnabled() || document.hidden) return;
    syncDeviceDataNow({ manual: false }).catch(() => {});
  };
  window.setTimeout(runAuto, START_DELAY_MS);
  window.setInterval(runAuto, AUTO_INTERVAL_MS);
  let lastForegroundRun = 0;
  document.addEventListener('visibilitychange', () => {
    if (document.hidden || !isDeviceSyncEnabled()) return;
    const now = Date.now();
    if (now - lastForegroundRun < FOREGROUND_MIN_GAP_MS) return;
    lastForegroundRun = now;
    syncDeviceDataNow({ manual: false }).catch(() => {});
  });
}

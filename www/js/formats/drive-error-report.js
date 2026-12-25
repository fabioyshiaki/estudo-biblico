/**
 * Documento de erros no Drive (Fabio, 25/12/2026).
 *
 * Quando o aplicativo registra erro/falha/problema, manda para o
 * Drive um documento explicando o erro completo — o que aconteceu,
 * onde, quando, aparelho, versão do aplicativo e contexto, sem dado
 * sensível e sem segredo (o logger já redige chave/token/senha) —
 * para a MJ ler periodicamente, ser avisada de erro novo, criar a
 * solução de antemão e mandar a atualização, tudo automatizado.
 *
 * Onde cai: Módulos criados/Erros do aplicativo/
 *   erros-go-bible-tablet.md  (tablet)
 *   erros-go-bible-celular.md (celular A55)
 * Arquivo estável por aparelho, atualizado no lugar.
 *
 * Não inunda: só envia quando há erro com impressão digital nova,
 * erro conhecido voltando em versão nova do aplicativo, ou erro
 * ainda não enviado (sem rede/sem autorização fica pendente e sobe
 * sozinho na próxima oportunidade: erro novo, volta ao primeiro
 * plano, rede de volta, abertura e verificação periódica).
 * Repetição do mesmo erro na mesma versão só soma contagem local.
 * Falha do próprio envio não vira erro novo no documento (sem laço).
 */

import { appLogger, redactSecrets } from '../core/logger.js';
import { isPhoneMode } from '../core/phone-mode.js';
import {
  getGoogleDriveStatus,
  isGoogleDriveBackupAvailable
} from './google-drive-backup-service.js';

const STATE_KEY = 'go_bible_drive_error_report_v1';
const SEND_DEBOUNCE_MS = 30_000;
const PERIODIC_MS = 6 * 60 * 60 * 1000;
const MAX_PROBLEMS_IN_DOC = 80;

let scheduled = false;
let sendTimer = 0;
let sending = false;

function getPlugin() {
  if (typeof window === 'undefined') return null;
  const cap = window.Capacitor;
  if (!cap || !cap.Plugins || !cap.Plugins.GoogleDriveBackup) return null;
  return cap.Plugins.GoogleDriveBackup;
}

export function errorReportFileName() {
  return isPhoneMode() ? 'erros-go-bible-celular.md' : 'erros-go-bible-tablet.md';
}

export function errorReportPath() {
  return `Módulos criados/Erros do aplicativo/${errorReportFileName()}`;
}

function loadState() {
  try {
    const parsed = JSON.parse(window.localStorage.getItem(STATE_KEY) || 'null');
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch (err) {
    return {};
  }
}

function saveState(state) {
  try {
    window.localStorage.setItem(STATE_KEY, JSON.stringify(state));
  } catch (err) { /* sem registro, o próximo envio repete o documento */ }
}

/** Erros que disparam envio: nível error, fora o próprio envio. */
export function reportableErrors(problems) {
  return (problems || []).filter((p) => p && p.level === 'error'
    && String(p.scope || '').toUpperCase() !== 'DRIVE_ERROS');
}

/**
 * O que ainda não foi enviado (puro, testável): impressão digital
 * ausente do último envio confirmado, ou mesma impressão em versão
 * do aplicativo diferente da enviada. Contagem maior sozinha não é
 * mudança — repetição não reenvia.
 */
export function pendingErrorChanges(problems, sent) {
  const sentMap = (sent && typeof sent === 'object') ? sent : {};
  return reportableErrors(problems).filter((p) => {
    const fp = p.fingerprint || '';
    if (!fp) return true;
    if (!(fp in sentMap)) return true;
    return Boolean(p.version) && sentMap[fp] !== p.version;
  });
}

function formatWhen(ts) {
  const d = new Date(Number(ts) || Date.now());
  const pad = (n) => String(n).padStart(2, '0');
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} `
    + `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

/**
 * Monta o documento completo (puro, testável): cabeçalho com
 * aparelho/versão/data, resumo e um bloco por problema agrupado —
 * o que aconteceu, onde (área + contexto), quando (primeira e
 * última vez, contagem, aberturas), versões em que apareceu e o
 * detalhe técnico já redigido pelo logger.
 */
export function buildErrorReportDocument({
  problems, deviceLabel, buildInfo, generatedAt, userAgent
} = {}) {
  const list = (problems || [])
    .filter((p) => p && String(p.scope || '').toUpperCase() !== 'DRIVE_ERROS')
    .slice(0, MAX_PROBLEMS_IN_DOC);
  const errors = list.filter((p) => p.level === 'error');
  const warns = list.filter((p) => p.level === 'warn');
  const version = buildInfo && buildInfo.version && buildInfo.version !== 'local'
    ? `v${buildInfo.version}${buildInfo.commitSha ? ` (#${buildInfo.commitSha})` : ''}`
    : 'sem manifesto de build';
  const lines = [
    `# Erros do Go Bible — ${deviceLabel}`,
    '',
    `- Aparelho: ${deviceLabel}`,
    `- Versão do aplicativo: ${version}`,
    `- Documento gerado em: ${formatWhen(generatedAt)} (hora do aparelho)`,
    `- Problemas agrupados: ${errors.length} erro(s), ${warns.length} aviso(s)`,
    userAgent ? `- Plataforma: ${redactSecrets(userAgent)}` : '',
    '',
    'Documento automático para a MJ corrigir sem o Fabio precisar mandar log.',
    'Cada bloco é um defeito agrupado por impressão digital: repetição soma',
    'contagem, não cria bloco novo. Sem segredo: chave/token/senha são',
    'redigidos no registro.',
    ''
  ].filter((l) => l !== '' || true);

  if (!list.length) {
    lines.push('Nenhum erro ou aviso registrado neste aparelho.');
    return lines.join('\n');
  }

  for (const p of list) {
    lines.push(`## [${String(p.level).toUpperCase()}] ${p.scope} — ${p.message}`);
    lines.push('');
    lines.push(`- Impressão digital: \`${p.fingerprint || 'sem'}\``);
    lines.push(`- Primeira vez: ${formatWhen(p.firstTs || p.ts)}`
      + ` · última: ${formatWhen(p.lastTs || p.ts)}`
      + ` · repetições: ${Number(p.count) || 1}`
      + `${Number(p.sessions) > 1 ? ` · em ${p.sessions} aberturas` : ''}`);
    const versions = (Array.isArray(p.versionsSeen) && p.versionsSeen.length
      ? p.versionsSeen : [p.version]).filter(Boolean);
    if (versions.length) {
      lines.push(`- Versões do aplicativo em que apareceu: ${versions.join(', ')}`);
    }
    if (p.context && Object.keys(p.context).length) {
      lines.push('- Onde/contexto: '
        + Object.entries(p.context).map(([k, v]) => `${k}=${v}`).join(' · '));
    }
    if (p.detail) {
      lines.push('- Detalhe técnico:');
      lines.push('');
      lines.push('```');
      lines.push(redactSecrets(String(p.detail)).slice(0, 1600));
      lines.push('```');
    }
    lines.push('');
  }
  return lines.join('\n').trim() + '\n';
}

/** Estado para declarar em Configurações, se a tela quiser. */
export function errorReportStatus() {
  const state = loadState();
  const pending = pendingErrorChanges(
    appLogger.getGroupedProblems(), state.sent || {}).length;
  return {
    path: errorReportPath(),
    sentAt: Number(state.sentAt) || 0,
    pending
  };
}

/**
 * Envia o documento se houver erro novo/mudança pendente. Silêncio
 * total na tela: sem rede, sem autorização de escrita ou escondido
 * em segundo plano, fica pendente e tenta de novo sozinho depois.
 */
export async function syncErrorReportToDrive() {
  if (sending) return { sent: false, reason: 'em-envio' };
  const plugin = getPlugin();
  if (!plugin || typeof plugin.uploadErrorReport !== 'function'
      || !isGoogleDriveBackupAvailable()) {
    return { sent: false, reason: 'indisponivel' };
  }
  if (typeof document !== 'undefined' && document.hidden) {
    return { sent: false, reason: 'segundo-plano' };
  }
  const problems = appLogger.getGroupedProblems();
  const state = loadState();
  const pending = pendingErrorChanges(problems, state.sent || {});
  if (!pending.length) return { sent: false, reason: 'sem-novidade' };

  sending = true;
  try {
    const status = await getGoogleDriveStatus().catch(() => null);
    if (!status || !status.connected) return { sent: false, reason: 'sem-conexao' };
    const deviceLabel = isPhoneMode() ? 'celular' : 'tablet';
    const documentText = buildErrorReportDocument({
      problems,
      deviceLabel,
      buildInfo: appLogger.getBuildInfo(),
      generatedAt: Date.now(),
      userAgent: typeof navigator !== 'undefined' ? navigator.userAgent : ''
    });
    const res = await plugin.uploadErrorReport({
      fileName: errorReportFileName(),
      document: documentText
    });
    if (res && res.ok === true) {
      const sent = { ...(state.sent || {}) };
      for (const p of reportableErrors(problems)) {
        if (p.fingerprint) sent[p.fingerprint] = p.version || '';
      }
      saveState({ sent, sentAt: Date.now(), path: res.path || errorReportPath() });
      return { sent: true, pending: pending.length, path: res.path };
    }
    return { sent: false, reason: res && res.needsReconnect
      ? 'precisa-autorizar-envio' : 'falha' };
  } catch (err) {
    // Falha do envio não entra no documento nem dispara outro envio:
    // fica pendente e a próxima oportunidade tenta de novo.
    return { sent: false, reason: 'falha' };
  } finally {
    sending = false;
  }
}

function scheduleSend() {
  if (sendTimer) return;
  sendTimer = window.setTimeout(() => {
    sendTimer = 0;
    syncErrorReportToDrive().catch(() => {});
  }, SEND_DEBOUNCE_MS);
}

/**
 * Liga o envio automático: erro novo agenda envio em 30s (rajada de
 * erros vira um documento só), abertura/volta ao primeiro plano/
 * rede de volta tentam o pendente, e uma verificação a cada 6 horas
 * com o aplicativo aberto cobre o que escapou. Fora do pré-voo.
 */
export function scheduleErrorReportSync() {
  if (scheduled || typeof window === 'undefined') return;
  scheduled = true;
  appLogger.onNewError(() => scheduleSend());
  window.setTimeout(() => syncErrorReportToDrive().catch(() => {}), 8000);
  window.setInterval(() => syncErrorReportToDrive().catch(() => {}), PERIODIC_MS);
  window.addEventListener('online', () => scheduleSend());
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) scheduleSend();
  });
}

/**
 * Ponte JS para o plugin nativo `AiBackground` (Segundo Plano Nativo v2 — Android Foreground Service).
 * - Mantém tarefas da IA e OCR off-line ativas com a tela desligada (PARTIAL_WAKE_LOCK).
 * - Expõe execução 100% nativa da Auditoria Off-line de PDFs (independente do WebView)
 *   para nunca congelar ao sair do aplicativo ou bloquear a tela.
 * - Atualiza a notificação persistente com throttle (850ms) para tarefas coordenadas pelo JS
 *   e evita sobrescrever a notificação quando o worker nativo está no controle.
 * - Recebe ações dos botões Pausar / Retomar / Parar da notificação do Android e eventos
 *   de progresso nativo (`nativeAuditUpdate`).
 */

const UPDATE_THROTTLE_MS = 850;
const NATIVE_PDF_AUDIT_KIND = 'pdf_ocr_audit_native';

let controlListenerBound = false;
let nativeAuditListenerBound = false;
const nativeAuditCallbacks = new Set();

let serviceActive = false;
let suppressGenericService = false;
let lastPushAt = 0;
let lastStatusSent = '';

function getNativePlugin() {
  if (typeof window === 'undefined') return null;
  const cap = window.Capacitor;
  if (!cap || !cap.Plugins || !cap.Plugins.AiBackground) return null;
  return cap.Plugins.AiBackground;
}

export function isNativeBackgroundAvailable() {
  const p = getNativePlugin();
  return Boolean(p && typeof p.startService === 'function');
}

export function isNativePdfAuditAvailable() {
  const p = getNativePlugin();
  return Boolean(p && typeof p.startNativePdfAudit === 'function');
}

export function bindNativeBackgroundControlListener({
  onPause = () => {},
  onResume = () => {},
  onStop = () => {}
} = {}) {
  if (controlListenerBound) return true;
  const p = getNativePlugin();
  if (!p || typeof p.addListener !== 'function') return false;

  try {
    controlListenerBound = true;
    p.addListener('controlAction', (payload) => {
      const action = String((payload && payload.action) || '').trim().toLowerCase();
      if (action === 'pause') onPause();
      else if (action === 'resume') onResume();
      else if (action === 'stop') onStop();
    });
    return true;
  } catch (err) {
    controlListenerBound = false;
    return false;
  }
}

export function bindNativeAuditUpdateListener(callback) {
  if (typeof callback === 'function') {
    nativeAuditCallbacks.add(callback);
  }
  if (nativeAuditListenerBound) {
    return () => {
      if (typeof callback === 'function') nativeAuditCallbacks.delete(callback);
    };
  }

  const p = getNativePlugin();
  if (!p || typeof p.addListener !== 'function') {
    return () => {
      if (typeof callback === 'function') nativeAuditCallbacks.delete(callback);
    };
  }

  try {
    nativeAuditListenerBound = true;
    p.addListener('nativeAuditUpdate', (snapshot) => {
      for (const fn of nativeAuditCallbacks) {
        try {
          fn(snapshot);
        } catch (err) {
          // ignora erro isolado de assinante
        }
      }
    });
  } catch (err) {
    nativeAuditListenerBound = false;
  }

  return () => {
    if (typeof callback === 'function') nativeAuditCallbacks.delete(callback);
  };
}

// ============================================================================
// AUDITORIA OFF-LINE DE PDFs 100% NATIVA (JAVA / FOREGROUND SERVICE)
// ============================================================================

export async function startNativePdfAudit({ title = '', items = [] } = {}) {
  const p = getNativePlugin();
  if (!p || typeof p.startNativePdfAudit !== 'function') {
    return { ok: false, started: false, unsupported: true };
  }
  return p.startNativePdfAudit({
    title: String(title || 'Auditoria Off-line (OCR & Orientação)'),
    items: Array.isArray(items) ? items : []
  });
}

export async function pauseNativePdfAudit() {
  const p = getNativePlugin();
  if (!p || typeof p.pauseNativePdfAudit !== 'function') return { ok: false };
  try {
    return await p.pauseNativePdfAudit();
  } catch (err) {
    return { ok: false };
  }
}

export async function resumeNativePdfAudit() {
  const p = getNativePlugin();
  if (!p || typeof p.resumeNativePdfAudit !== 'function') return { ok: false };
  try {
    return await p.resumeNativePdfAudit();
  } catch (err) {
    return { ok: false };
  }
}

export async function stopNativePdfAudit() {
  const p = getNativePlugin();
  if (!p || typeof p.stopNativePdfAudit !== 'function') return { ok: false };
  try {
    return await p.stopNativePdfAudit();
  } catch (err) {
    return { ok: false };
  }
}

export async function getNativePdfAuditStatus() {
  const p = getNativePlugin();
  if (!p || typeof p.getNativePdfAuditStatus !== 'function') return null;
  try {
    return await p.getNativePdfAuditStatus();
  } catch (err) {
    return null;
  }
}

// ============================================================================
// ISENÇÃO DE OTIMIZAÇÃO DE BATERIA DO ANDROID
// ============================================================================

export async function isBatteryOptimizationIgnored() {
  const p = getNativePlugin();
  if (!p || typeof p.isBatteryOptimizationIgnored !== 'function') return true;
  try {
    const res = await p.isBatteryOptimizationIgnored();
    return Boolean(res && res.ignored);
  } catch (err) {
    return true;
  }
}

export async function requestIgnoreBatteryOptimizations() {
  const p = getNativePlugin();
  if (!p || typeof p.requestIgnoreBatteryOptimizations !== 'function') {
    return { opened: false, ignored: false };
  }
  try {
    return await p.requestIgnoreBatteryOptimizations();
  } catch (err) {
    return { opened: false, ignored: false };
  }
}

// ============================================================================
// SERVIÇO GENÉRICO DE NOTIFICAÇÃO E WAKELOCK (TAREFAS JS)
// ============================================================================

function buildServicePayload(task) {
  const detailParts = [];
  if (task.currentItem) detailParts.push(String(task.currentItem));
  if (task.status === 'cooldown' && task.cooldownReason) {
    detailParts.push(String(task.cooldownReason));
  } else if (task.detail) {
    detailParts.push(String(task.detail));
  }

  return {
    title: String(task.title || 'Tarefa da IA'),
    detail: detailParts.join(' • ').slice(0, 240),
    done: Math.max(0, Math.trunc(Number(task.done) || 0)),
    total: Math.max(0, Math.trunc(Number(task.total) || 0)),
    status: String(task.status || 'running'),
    instance: task.instance === 'pro' ? 'pro' : 'free'
  };
}

export function startNativeBackgroundService(task) {
  if (task && task.kind === NATIVE_PDF_AUDIT_KIND) {
    suppressGenericService = true;
    serviceActive = false;
    lastStatusSent = '';
    lastPushAt = 0;
    return;
  }

  suppressGenericService = false;
  const p = getNativePlugin();
  if (!p || !task || typeof p.startService !== 'function') return;

  const payload = buildServicePayload(task);
  serviceActive = true;
  lastPushAt = Date.now();
  lastStatusSent = payload.status;

  try {
    Promise.resolve(p.startService(payload)).catch(() => {});
  } catch (err) {
    // ignora fora do Android
  }
}

export function updateNativeBackgroundService(task, { force = false } = {}) {
  if (suppressGenericService || (task && task.kind === NATIVE_PDF_AUDIT_KIND)) {
    return;
  }

  const p = getNativePlugin();
  if (!p || !task || !serviceActive || typeof p.updateService !== 'function') return;

  const payload = buildServicePayload(task);
  const now = Date.now();
  const statusChanged = payload.status !== lastStatusSent;

  if (!force && !statusChanged && (now - lastPushAt) < UPDATE_THROTTLE_MS) {
    return;
  }

  lastPushAt = now;
  lastStatusSent = payload.status;

  try {
    Promise.resolve(p.updateService(payload)).catch(() => {});
  } catch (err) {
    // ignora
  }
}

export function stopNativeBackgroundService() {
  if (suppressGenericService) {
    suppressGenericService = false;
    serviceActive = false;
    lastStatusSent = '';
    lastPushAt = 0;
    return;
  }

  const p = getNativePlugin();
  serviceActive = false;
  lastStatusSent = '';
  lastPushAt = 0;

  if (!p || typeof p.stopService !== 'function') return;
  try {
    Promise.resolve(p.stopService()).catch(() => {});
  } catch (err) {
    // ignora
  }
}

// FIM ai-background-native.js

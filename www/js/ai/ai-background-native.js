/**
 * Ponte JS para o plugin nativo `AiBackground` (Fase 4 — Android Foreground Service).
 * - Mantém tarefas da IA e OCR off-line ativas com a tela desligada (PARTIAL_WAKE_LOCK).
 * - Atualiza a notificação persistente com throttle (850ms) para economizar bateria/IPC.
 * - Recebe ações dos botões Pausar / Retomar / Parar da notificação do Android.
 */

const UPDATE_THROTTLE_MS = 850;

let listenerBound = false;
let serviceActive = false;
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

export function bindNativeBackgroundControlListener({
  onPause = () => {},
  onResume = () => {},
  onStop = () => {}
} = {}) {
  if (listenerBound) return true;
  const p = getNativePlugin();
  if (!p || typeof p.addListener !== 'function') return false;

  try {
    listenerBound = true;
    p.addListener('controlAction', (payload) => {
      const action = String((payload && payload.action) || '').trim().toLowerCase();
      if (action === 'pause') onPause();
      else if (action === 'resume') onResume();
      else if (action === 'stop') onStop();
    });
    return true;
  } catch (err) {
    listenerBound = false;
    return false;
  }
}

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

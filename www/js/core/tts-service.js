/**
 * Serviço Unificado de Leitura em Voz Alta (TTS Offline em Português) — v3.0.
 * - No Android (Capacitor): usa o motor tri-híbrido `BibleCore.tts*` (Piper VITS rápido em
 *   EstudoBiblico/Vozes/piper/ + Kokoro-82M em EstudoBiblico/Vozes/kokoro/ + Android TextToSpeech).
 * - No Navegador Web: faz fallback automático para `window.speechSynthesis`.
 * - Prioriza automaticamente as vozes Piper quando instaladas pela menor latência na CPU,
 *   permitindo alternar livremente para Kokoro-82M ou Android TTS no seletor da barra.
 */

const TTS_PREFS_KEY = 'estudo_biblico_tts_prefs_v1';

const stateListeners = new Set();

function loadPrefs() {
  try {
    const raw = window.localStorage.getItem(TTS_PREFS_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    if (parsed && typeof parsed === 'object') {
      return {
        voiceName: String(parsed.voiceName || ''),
        rate: Math.max(0.6, Math.min(2.0, Number(parsed.rate) || 1.0)),
        pitch: Math.max(0.7, Math.min(1.4, Number(parsed.pitch) || 1.0))
      };
    }
  } catch (err) { /* noop */ }
  return { voiceName: '', rate: 1.0, pitch: 1.0 };
}

let prefs = loadPrefs();
let voicesCache = [];
let piperInstalled = false;
let kokoroInstalled = false;
let queueChunks = [];
let currentIndex = 0;
let currentTitle = '';
let status = 'idle'; // 'idle' | 'playing' | 'paused'
let activeUtteranceId = '';
let nativeListenerBound = false;

function savePrefs() {
  try {
    window.localStorage.setItem(TTS_PREFS_KEY, JSON.stringify(prefs));
  } catch (err) { /* noop */ }
}

function emitTtsToast(message) {
  if (!message || typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent('app:toast', {
    detail: { message: String(message) }
  }));
}

function getBibleCorePlugin() {
  if (typeof window === 'undefined') return null;
  const cap = window.Capacitor;
  if (!cap || !cap.Plugins || !cap.Plugins.BibleCore) return null;
  return cap.Plugins.BibleCore;
}

function isNativeTtsAvailable() {
  const p = getBibleCorePlugin();
  return Boolean(p && typeof p.ttsSpeak === 'function');
}

function notify() {
  const snap = getTtsState();
  for (const fn of stateListeners) {
    try { fn(snap); } catch (err) { /* noop */ }
  }
}

export function subscribeTtsState(fn) {
  if (typeof fn !== 'function') return () => {};
  stateListeners.add(fn);
  try { fn(getTtsState()); } catch (err) { /* noop */ }
  return () => stateListeners.delete(fn);
}

export function getTtsState() {
  return {
    status,
    title: currentTitle,
    currentIndex,
    totalChunks: queueChunks.length,
    currentText: queueChunks[currentIndex] || '',
    voiceName: prefs.voiceName,
    rate: prefs.rate,
    pitch: prefs.pitch,
    voices: voicesCache.slice(),
    piperInstalled,
    kokoroInstalled,
    isNative: isNativeTtsAvailable()
  };
}

export function updateTtsPrefs(partial = {}) {
  if (!partial || typeof partial !== 'object') return;
  if (typeof partial.voiceName === 'string') prefs.voiceName = partial.voiceName;
  if (typeof partial.rate === 'number' && Number.isFinite(partial.rate)) {
    prefs.rate = Math.max(0.6, Math.min(2.0, partial.rate));
  }
  if (typeof partial.pitch === 'number' && Number.isFinite(partial.pitch)) {
    prefs.pitch = Math.max(0.7, Math.min(1.4, partial.pitch));
  }
  savePrefs();
  notify();

  if (status === 'playing') {
    speakCurrentChunk();
  }
}

function splitTextIntoChunks(rawText) {
  const clean = String(rawText || '')
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]+/g, ' ')
    .trim();
  if (!clean) return [];

  const paragraphs = clean.split(/\n+/).map((p) => p.trim()).filter(Boolean);
  const chunks = [];

  for (const para of paragraphs) {
    if (para.length <= 360) {
      chunks.push(para);
      continue;
    }
    const sentences = para.split(/(?<=[.!?;:])\s+/);
    let buf = '';
    for (const s of sentences) {
      if (!s) continue;
      if ((buf + ' ' + s).trim().length <= 360) {
        buf = (buf ? `${buf} ${s}` : s).trim();
      } else {
        if (buf) chunks.push(buf);
        if (s.length <= 360) {
          buf = s;
        } else {
          const words = s.split(/\s+/);
          let wBuf = '';
          for (const w of words) {
            if ((wBuf + ' ' + w).trim().length <= 340) {
              wBuf = (wBuf ? `${wBuf} ${w}` : w).trim();
            } else {
              if (wBuf) chunks.push(wBuf);
              wBuf = w;
            }
          }
          buf = wBuf;
        }
      }
    }
    if (buf) chunks.push(buf);
  }

  return chunks;
}

function bindNativeTtsEventsOnce() {
  if (nativeListenerBound) return;
  const plugin = getBibleCorePlugin();
  if (!plugin || typeof plugin.addListener !== 'function') return;
  nativeListenerBound = true;

  plugin.addListener('ttsDone', (info) => {
    const uid = info && info.utteranceId ? String(info.utteranceId) : '';
    if (status !== 'playing') return;
    if (uid && activeUtteranceId && uid !== activeUtteranceId) return;
    advanceChunkAfterDone();
  });

  plugin.addListener('ttsError', (info) => {
    const uid = info && info.utteranceId ? String(info.utteranceId) : '';
    if (status !== 'playing') return;
    if (uid && activeUtteranceId && uid !== activeUtteranceId) return;
    status = 'paused';
    notify();
    if (info && info.message) {
      emitTtsToast(info.message);
    }
  });
}

function advanceChunkAfterDone() {
  if (status !== 'playing') return;
  if (currentIndex + 1 < queueChunks.length) {
    currentIndex++;
    notify();
    speakCurrentChunk();
  } else {
    status = 'idle';
    currentIndex = 0;
    activeUtteranceId = '';
    notify();
  }
}

export async function loadPortugueseTtsVoices() {
  if (isNativeTtsAvailable()) {
    try {
      const res = await getBibleCorePlugin().ttsGetVoices();
      const list = Array.isArray(res && res.voices) ? res.voices : [];
      piperInstalled = Boolean(res && res.piperInstalled);
      kokoroInstalled = Boolean(res && res.kokoroInstalled);
      voicesCache = list;

      const currentStillExists = prefs.voiceName && list.some((v) => v.name === prefs.voiceName);
      if (!currentStillExists && list.length) {
        const preferred =
          list.find((v) => v.engine === 'piper') ||
          list.find((v) => v.engine === 'kokoro') ||
          list.find((v) => v.offline) ||
          list[0];
        if (preferred) {
          prefs.voiceName = preferred.name;
          savePrefs();
        }
      }
      notify();
      return voicesCache;
    } catch (err) {
      return voicesCache;
    }
  }

  if (typeof window !== 'undefined' && window.speechSynthesis) {
    const all = window.speechSynthesis.getVoices() || [];
    voicesCache = all
      .filter((v) => v && String(v.lang || '').toLowerCase().startsWith('pt'))
      .map((v) => ({
        name: v.name,
        label: `${v.name} (${v.lang}${v.localService ? ' • Offline' : ''})`,
        locale: v.lang,
        offline: Boolean(v.localService),
        quality: 400,
        engine: 'web'
      }));
    notify();
  }
  return voicesCache;
}

async function speakCurrentChunk() {
  const text = queueChunks[currentIndex];
  if (!text) {
    stopTts();
    return;
  }

  const uid = `utt_${Date.now()}_${currentIndex}`;
  activeUtteranceId = uid;

  if (isNativeTtsAvailable()) {
    bindNativeTtsEventsOnce();
    try {
      const res = await getBibleCorePlugin().ttsSpeak({
        text,
        voiceName: prefs.voiceName,
        rate: prefs.rate,
        pitch: prefs.pitch,
        utteranceId: uid
      });
      if (!res || !res.ok) {
        status = 'paused';
        notify();
        emitTtsToast((res && res.error) || 'Não foi possível reproduzir o áudio.');
      }
    } catch (err) {
      status = 'paused';
      notify();
      emitTtsToast((err && err.message) || 'Erro ao acionar o motor de voz.');
    }
    return;
  }

  if (typeof window !== 'undefined' && window.speechSynthesis) {
    try {
      window.speechSynthesis.cancel();
      const utt = new SpeechSynthesisUtterance(text);
      utt.lang = 'pt-BR';
      utt.rate = prefs.rate;
      utt.pitch = prefs.pitch;
      if (prefs.voiceName) {
        const vObj = (window.speechSynthesis.getVoices() || []).find((v) => v.name === prefs.voiceName);
        if (vObj) utt.voice = vObj;
      }
      utt.onend = () => {
        if (activeUtteranceId === uid && status === 'playing') {
          advanceChunkAfterDone();
        }
      };
      utt.onerror = () => {
        if (activeUtteranceId === uid && status === 'playing') {
          status = 'paused';
          notify();
        }
      };
      window.speechSynthesis.speak(utt);
    } catch (err) {
      status = 'paused';
      notify();
    }
  }
}

export async function startTtsReading({ text = '', title = 'Leitura em voz alta' } = {}) {
  const chunks = splitTextIntoChunks(text);
  if (!chunks.length) return false;

  await stopTts({ keepQueue: false });
  await loadPortugueseTtsVoices().catch(() => {});

  queueChunks = chunks;
  currentIndex = 0;
  currentTitle = String(title || 'Leitura em voz alta');
  status = 'playing';
  notify();
  await speakCurrentChunk();
  return true;
}

export function pauseTts() {
  if (status !== 'playing') return;
  status = 'paused';
  activeUtteranceId = '';
  if (isNativeTtsAvailable()) {
    getBibleCorePlugin().ttsStop().catch(() => {});
  } else if (typeof window !== 'undefined' && window.speechSynthesis) {
    try { window.speechSynthesis.cancel(); } catch (err) { /* noop */ }
  }
  notify();
}

export function resumeTts() {
  if (!queueChunks.length) return;
  if (status === 'playing') return;
  status = 'playing';
  notify();
  speakCurrentChunk();
}

export function stepTtsChunk(delta) {
  if (!queueChunks.length) return;
  const next = Math.max(0, Math.min(queueChunks.length - 1, currentIndex + Number(delta || 0)));
  if (next === currentIndex && status === 'playing') return;
  currentIndex = next;
  status = 'playing';
  notify();
  speakCurrentChunk();
}

export async function stopTts({ keepQueue = false } = {}) {
  status = 'idle';
  activeUtteranceId = '';
  if (!keepQueue) {
    queueChunks = [];
    currentIndex = 0;
    currentTitle = '';
  }
  if (isNativeTtsAvailable()) {
    try { await getBibleCorePlugin().ttsStop(); } catch (err) { /* noop */ }
  } else if (typeof window !== 'undefined' && window.speechSynthesis) {
    try { window.speechSynthesis.cancel(); } catch (err) { /* noop */ }
  }
  notify();
}

// FIM tts-service.js

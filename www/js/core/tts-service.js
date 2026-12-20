/**
 * Serviço Unificado de Leitura em Voz Alta (Google Cloud TTS + Fallback Android Local) — v4.0.
 *
 * - Motor principal: Google Cloud Text-to-Speech (vozes PT-BR Neural2, Chirp 3 HD, WaveNet e Standard)
 *   com reprodução HTML5 Audio (pausa/retomada exata, seek -10s/+10s, mudança instantânea de velocidade,
 *   cache local de sessão para não gastar duas vezes no mesmo trecho e pré-carregamento do próximo bloco).
 * - Controle de créditos Pro: verifica o teto mensal ANTES de cada síntese (`cloud-tts-client.js`).
 *   Ao atingir o limite ou ficar sem internet/chave, alterna automaticamente para o Android TTS local.
 * - Motor de contingência: Android TextToSpeech nativo (`BibleCore.tts*`) ou `window.speechSynthesis` na web.
 */

import {
  CLOUD_TTS_VOICES,
  DEFAULT_CLOUD_TTS_VOICE,
  checkCloudTtsBudget,
  getCloudTtsStatusSnapshot,
  getCloudTtsVoiceMeta,
  isCloudTtsVoiceName,
  synthesizeCloudTts
} from '../ai/cloud-tts-client.js';
import { userErrorMessage } from './user-facing-error.js';

const TTS_PREFS_KEY = 'estudo_biblico_tts_prefs_v2';
const LEGACY_TTS_PREFS_KEY = 'estudo_biblico_tts_prefs_v1';
const MAX_AUDIO_CACHE_ENTRIES = 8;
const CHARS_PER_SEC_AT_1X = 14.5;

const stateListeners = new Set();

function loadPrefs() {
  try {
    const raw = window.localStorage.getItem(TTS_PREFS_KEY) || window.localStorage.getItem(LEGACY_TTS_PREFS_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    if (parsed && typeof parsed === 'object') {
      let voiceName = String(parsed.voiceName || '').trim();
      // Migra vozes antigas Piper/Kokoro ou Cloud TTS legado para o novo catálogo Gemini TTS
      if (/^(piper:|kokoro:)/i.test(voiceName)) {
        voiceName = DEFAULT_CLOUD_TTS_VOICE;
      } else if (isCloudTtsVoiceName(voiceName)) {
        voiceName = getCloudTtsVoiceMeta(voiceName).name;
      }
      return {
        voiceName: voiceName || DEFAULT_CLOUD_TTS_VOICE,
        rate: Math.max(0.6, Math.min(2.0, Number(parsed.rate) || 1.0)),
        pitch: Math.max(0.7, Math.min(1.4, Number(parsed.pitch) || 1.0)),
        // N29: audiolivro contínuo ligado por padrão.
        autoAdvance: parsed.autoAdvance !== false
      };
    }
  } catch (err) { /* noop */ }
  return { voiceName: DEFAULT_CLOUD_TTS_VOICE, rate: 1.0, pitch: 1.0, autoAdvance: true };
}

let prefs = loadPrefs();
let localVoicesCache = [];
let voicesCache = CLOUD_TTS_VOICES.slice();
let queueChunks = [];
let chunkCumulativeChars = [];
let totalQueueChars = 0;
let currentIndex = 0;
let currentTitle = '';
let status = 'idle'; // 'idle' | 'loading' | 'playing' | 'paused'
let activeEngine = ''; // '' | 'cloud' | 'android' | 'web'
let activeEngineBadge = '';
let fallbackNotice = '';
let lastFallbackToastReason = '';
let activeUtteranceId = '';
let nativeListenerBound = false;
let playbackToken = 0;
// N29 — audiolivro contínuo: âncora de cada trecho (versículo/parágrafo),
// continuação ao fim da fila e temporizador de sono (sessão).
let queueAnchors = [];
let onQueueFinishedCb = null;
let currentContext = null;
let sleepTimerMode = 'off'; // 'off'|'15'|'30'|'45'|'60'|'end_of_unit'
let sleepTimerEndsAt = 0;
let sleepTimerInterval = 0;

function emitChunkActive() {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent('app:tts-chunk-active', {
    detail: {
      index: currentIndex,
      total: queueChunks.length,
      text: queueChunks[currentIndex] || '',
      anchor: queueAnchors[currentIndex] || null
    }
  }));
}

function emitChunkCleared() {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent('app:tts-chunk-active', {
    detail: { index: -1, total: queueChunks.length, text: '', anchor: null }
  }));
}

export function setTtsSleepTimer(mode) {
  const valid = ['off', '15', '30', '45', '60', 'end_of_unit'];
  sleepTimerMode = valid.includes(String(mode)) ? String(mode) : 'off';
  sleepTimerEndsAt = ['15', '30', '45', '60'].includes(sleepTimerMode)
    ? Date.now() + Number(sleepTimerMode) * 60 * 1000
    : 0;
  if (sleepTimerInterval) { clearInterval(sleepTimerInterval); sleepTimerInterval = 0; }
  if (sleepTimerEndsAt) {
    sleepTimerInterval = setInterval(() => {
      if (!sleepTimerEndsAt || Date.now() < sleepTimerEndsAt) { notify(); return; }
      sleepTimerMode = 'off';
      sleepTimerEndsAt = 0;
      clearInterval(sleepTimerInterval);
      sleepTimerInterval = 0;
      pauseTts();
      emitChunkCleared();
      emitTtsToast('Leitura pausada pelo temporizador de sono.');
      notify();
    }, 1000);
  }
  notify();
  return sleepTimerMode;
}

// Estado do player de áudio HTML5 (usado pelo Google Cloud TTS)
let activeAudio = null;
let activeAudioChunkIdx = -1;
let activeAbortController = null;
let prefetchAbortController = null;
let chunkCurrentTime = 0;
let chunkDuration = 0;
let lastProgressNotifyTs = 0;

// Cache LRU em memória de áudios MP3 sintetizados nesta sessão (evita cobrar de novo ao voltar)
const audioCache = new Map(); // key -> { url, voiceName, text }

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

function clearAudioCache() {
  for (const entry of audioCache.values()) {
    try { URL.revokeObjectURL(entry.url); } catch (err) { /* noop */ }
  }
  audioCache.clear();
}

function makeAudioCacheKey(voiceName, text) {
  return `${voiceName}::${text}`;
}

function putAudioCache(voiceName, text, blob) {
  const key = makeAudioCacheKey(voiceName, text);
  if (audioCache.has(key)) {
    const existing = audioCache.get(key);
    audioCache.delete(key);
    audioCache.set(key, existing);
    return existing.url;
  }
  const url = URL.createObjectURL(blob);
  audioCache.set(key, { url, voiceName, text });
  while (audioCache.size > MAX_AUDIO_CACHE_ENTRIES) {
    const oldestKey = audioCache.keys().next().value;
    const oldest = audioCache.get(oldestKey);
    audioCache.delete(oldestKey);
    if (oldest && oldest.url) {
      if (activeAudio && activeAudio.src === oldest.url) {
        // Ainda tocando: revoga só quando o áudio terminar/parar,
        // para não cortar a reprodução em andamento.
        const playingAudio = activeAudio;
        const revokeLater = () => {
          try { URL.revokeObjectURL(oldest.url); } catch (err) { /* noop */ }
        };
        playingAudio.addEventListener('ended', revokeLater, { once: true });
        playingAudio.addEventListener('pause', revokeLater, { once: true });
      } else {
        try { URL.revokeObjectURL(oldest.url); } catch (err) { /* noop */ }
      }
    }
  }
  return url;
}

function getCachedAudioUrl(voiceName, text) {
  const key = makeAudioCacheKey(voiceName, text);
  const hit = audioCache.get(key);
  if (!hit) return '';
  audioCache.delete(key);
  audioCache.set(key, hit);
  return hit.url;
}

function rebuildVoicesList() {
  voicesCache = [
    ...CLOUD_TTS_VOICES,
    ...localVoicesCache
  ];
}

function computeProgressMetrics() {
  if (!queueChunks.length || totalQueueChars <= 0) {
    return {
      progressRatio: 0,
      elapsedSeconds: 0,
      totalEstimatedSeconds: 0
    };
  }
  const rate = Math.max(0.6, Number(prefs.rate) || 1.0);
  const charsBefore = chunkCumulativeChars[currentIndex] || 0;
  const curChunkLen = (queueChunks[currentIndex] || '').length;
  const chunkFrac = (activeEngine === 'cloud' && chunkDuration > 0)
    ? Math.max(0, Math.min(1, chunkCurrentTime / chunkDuration))
    : 0;
  const effectiveChars = charsBefore + curChunkLen * chunkFrac;
  const progressRatio = Math.max(0, Math.min(1, effectiveChars / totalQueueChars));
  const totalEstimatedSeconds = Math.max(1, Math.round(totalQueueChars / (CHARS_PER_SEC_AT_1X * rate)));
  const elapsedSeconds = Math.min(totalEstimatedSeconds, Math.round(totalEstimatedSeconds * progressRatio));

  return {
    progressRatio,
    elapsedSeconds,
    totalEstimatedSeconds
  };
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
  const selectedCloudVoice = isCloudTtsVoiceName(prefs.voiceName)
    ? prefs.voiceName
    : DEFAULT_CLOUD_TTS_VOICE;
  const metrics = computeProgressMetrics();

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
    activeEngine,
    activeEngineBadge,
    fallbackNotice,
    chunkCurrentTime,
    chunkDuration,
    progressRatio: metrics.progressRatio,
    elapsedSeconds: metrics.elapsedSeconds,
    totalEstimatedSeconds: metrics.totalEstimatedSeconds,
    cloudStatus: getCloudTtsStatusSnapshot(selectedCloudVoice),
    isNative: isNativeTtsAvailable(),
    autoAdvance: prefs.autoAdvance !== false,
    sleepTimerMode,
    sleepTimerEndsAt,
    sleepRemainingSec: sleepTimerEndsAt
      ? Math.max(0, Math.ceil((sleepTimerEndsAt - Date.now()) / 1000)) : 0,
    currentAnchor: queueAnchors[currentIndex] || null
  };
}

export function updateTtsPrefs(partial = {}) {
  if (!partial || typeof partial !== 'object') return;
  const prevVoice = prefs.voiceName;
  const prevRate = prefs.rate;
  const prevPitch = prefs.pitch;

  if (typeof partial.voiceName === 'string') {
    prefs.voiceName = partial.voiceName.trim() || DEFAULT_CLOUD_TTS_VOICE;
  }
  if (typeof partial.rate === 'number' && Number.isFinite(partial.rate)) {
    prefs.rate = Math.max(0.6, Math.min(2.0, partial.rate));
  }
  if (typeof partial.pitch === 'number' && Number.isFinite(partial.pitch)) {
    prefs.pitch = Math.max(0.7, Math.min(1.4, partial.pitch));
  }
  if (typeof partial.autoAdvance === 'boolean') {
    prefs.autoAdvance = partial.autoAdvance;
  }
  savePrefs();

  const voiceChanged = prefs.voiceName !== prevVoice;
  const rateChanged = Math.abs(prefs.rate - prevRate) > 0.005;
  const pitchChanged = Math.abs(prefs.pitch - prevPitch) > 0.005;

  if (voiceChanged) {
    lastFallbackToastReason = '';
    fallbackNotice = '';
  }

  // No Cloud TTS, ajustar velocidade NÃO precisa re-sintetizar na API (0 custo extra!)
  if (activeEngine === 'cloud' && activeAudio && !voiceChanged && !pitchChanged && rateChanged) {
    try { activeAudio.playbackRate = prefs.rate; } catch (err) { /* noop */ }
    notify();
    return;
  }

  notify();

  if ((status === 'playing' || status === 'loading') && (voiceChanged || rateChanged || pitchChanged)) {
    speakCurrentChunk();
  }
}

function splitTextIntoChunks(rawText) {
  const clean = String(rawText || '')
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]+/g, ' ')
    .trim();
  if (!clean) return [];

  const MAX_CHUNK_LEN = 680;
  const paragraphs = clean.split(/\n+/).map((p) => p.trim()).filter(Boolean);
  const chunks = [];

  for (const para of paragraphs) {
    if (para.length <= MAX_CHUNK_LEN) {
      chunks.push(para);
      continue;
    }
    const sentences = para.split(/(?<=[.!?;:])\s+/);
    let buf = '';
    for (const s of sentences) {
      if (!s) continue;
      if ((buf + ' ' + s).trim().length <= MAX_CHUNK_LEN) {
        buf = (buf ? `${buf} ${s}` : s).trim();
      } else {
        if (buf) chunks.push(buf);
        if (s.length <= MAX_CHUNK_LEN) {
          buf = s;
        } else {
          const words = s.split(/\s+/);
          let wBuf = '';
          for (const w of words) {
            if ((wBuf + ' ' + w).trim().length <= MAX_CHUNK_LEN - 20) {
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

function indexQueueLengths(chunks) {
  chunkCumulativeChars = [];
  let acc = 0;
  for (let i = 0; i < chunks.length; i++) {
    chunkCumulativeChars.push(acc);
    acc += (chunks[i] || '').length;
  }
  totalQueueChars = acc;
}

function cancelCloudRequestsAndAudio({ keepAudio = false } = {}) {
  if (activeAbortController) {
    try { activeAbortController.abort(); } catch (err) { /* noop */ }
    activeAbortController = null;
  }
  if (prefetchAbortController) {
    try { prefetchAbortController.abort(); } catch (err) { /* noop */ }
    prefetchAbortController = null;
  }
  if (!keepAudio && activeAudio) {
    try {
      activeAudio.onended = null;
      activeAudio.onerror = null;
      activeAudio.ontimeupdate = null;
      activeAudio.onloadedmetadata = null;
      activeAudio.pause();
      activeAudio.removeAttribute('src');
      activeAudio.load();
    } catch (err) { /* noop */ }
    activeAudio = null;
    activeAudioChunkIdx = -1;
    chunkCurrentTime = 0;
    chunkDuration = 0;
  }
}

function stopLocalSpeech() {
  activeUtteranceId = '';
  if (isNativeTtsAvailable()) {
    getBibleCorePlugin().ttsStop().catch(() => {});
  } else if (typeof window !== 'undefined' && window.speechSynthesis) {
    try { window.speechSynthesis.cancel(); } catch (err) { /* noop */ }
  }
}

function bindNativeTtsEventsOnce() {
  if (nativeListenerBound) return;
  const plugin = getBibleCorePlugin();
  if (!plugin || typeof plugin.addListener !== 'function') return;
  nativeListenerBound = true;

  plugin.addListener('ttsDone', (info) => {
    const uid = info && info.utteranceId ? String(info.utteranceId) : '';
    if (status !== 'playing' || activeEngine !== 'android') return;
    if (uid && activeUtteranceId && uid !== activeUtteranceId) return;
    advanceChunkAfterDone();
  });

  plugin.addListener('ttsError', (info) => {
    const uid = info && info.utteranceId ? String(info.utteranceId) : '';
    if (status !== 'playing' || activeEngine !== 'android') return;
    if (uid && activeUtteranceId && uid !== activeUtteranceId) return;
    status = 'paused';
    notify();
    if (info && info.message) {
      emitTtsToast(userErrorMessage(info.message,
        'A leitura em voz alta foi interrompida. Toque em reproduzir para continuar.'));
    }
  });
}

function advanceChunkAfterDone() {
  if (status !== 'playing') return;
  if (currentIndex + 1 < queueChunks.length) {
    currentIndex++;
    chunkCurrentTime = 0;
    chunkDuration = 0;
    notify();
    emitChunkActive();
    speakCurrentChunk();
    return;
  }
  // Fim da fila (capítulo/página): sono "fim do capítulo" vence o
  // auto-avançar; senão a continuação registrada assume (próximo
  // capítulo/página), respeitando a trava de créditos no caminho normal.
  const finishedTitle = currentTitle;
  const finishedContext = currentContext;
  const continuation = onQueueFinishedCb;
  cancelCloudRequestsAndAudio();
  status = 'idle';
  currentIndex = 0;
  activeUtteranceId = '';
  chunkCurrentTime = 0;
  chunkDuration = 0;
  emitChunkCleared();
  if (sleepTimerMode === 'end_of_unit') {
    sleepTimerMode = 'off';
    sleepTimerEndsAt = 0;
    notify();
    emitTtsToast('Temporizador de sono concluído (fim do capítulo).');
    return;
  }
  notify();
  if (prefs.autoAdvance !== false && typeof continuation === 'function') {
    try {
      const res = continuation({ title: finishedTitle, currentContext: finishedContext });
      if (res && typeof res.catch === 'function') res.catch(() => {});
    } catch (err) { /* continuação falhou: leitura encerra aqui */ }
  }
}

export async function loadPortugueseTtsVoices() {
  if (isNativeTtsAvailable()) {
    try {
      const res = await getBibleCorePlugin().ttsGetVoices();
      const list = Array.isArray(res && res.voices) ? res.voices : [];
      localVoicesCache = list.filter((v) => v && v.engine === 'android');
    } catch (err) {
      // mantém cache atual
    }
  } else if (typeof window !== 'undefined' && window.speechSynthesis) {
    // getVoices() pode vir vazio na 1ª chamada; repovoa quando a lista chega.
    if (!window.__gbVoicesChangedBound && typeof window.speechSynthesis.addEventListener === 'function') {
      window.__gbVoicesChangedBound = true;
      window.speechSynthesis.addEventListener('voiceschanged', () => { loadPortugueseTtsVoices(); });
    }
    const all = window.speechSynthesis.getVoices() || [];
    localVoicesCache = all
      .filter((v) => v && String(v.lang || '').toLowerCase().startsWith('pt'))
      .map((v) => ({
        name: v.name,
        shortLabel: `${v.name} (Local)`,
        label: `Local — ${v.name} (${v.lang}${v.localService ? ' • Offline' : ''})`,
        locale: v.lang,
        offline: Boolean(v.localService),
        quality: 400,
        badge: 'Local',
        engine: 'web'
      }));
  }

  rebuildVoicesList();

  const currentStillExists = prefs.voiceName && voicesCache.some((v) => v.name === prefs.voiceName);
  if (!currentStillExists) {
    prefs.voiceName = DEFAULT_CLOUD_TTS_VOICE;
    savePrefs();
  }

  notify();
  return voicesCache;
}

function resolveDefaultLocalVoiceName() {
  if (!isCloudTtsVoiceName(prefs.voiceName) && prefs.voiceName) {
    return prefs.voiceName;
  }
  const preferredLocal = localVoicesCache.find((v) => v.offline) || localVoicesCache[0];
  return preferredLocal ? preferredLocal.name : '';
}

async function speakChunkLocally(text, token, reasonNotice = '') {
  if (token !== playbackToken) return;
  cancelCloudRequestsAndAudio();

  if (reasonNotice) {
    fallbackNotice = reasonNotice;
    if (reasonNotice !== lastFallbackToastReason) {
      lastFallbackToastReason = reasonNotice;
      emitTtsToast(reasonNotice);
    }
  }

  const uid = `utt_${Date.now()}_${currentIndex}`;
  activeUtteranceId = uid;
  const localVoiceName = resolveDefaultLocalVoiceName();

  if (isNativeTtsAvailable()) {
    activeEngine = 'android';
    activeEngineBadge = 'Android Local';
    status = 'playing';
    notify();

    bindNativeTtsEventsOnce();
    try {
      const res = await getBibleCorePlugin().ttsSpeak({
        text,
        voiceName: localVoiceName,
        rate: prefs.rate,
        pitch: prefs.pitch,
        utteranceId: uid
      });
      if (token !== playbackToken) return;
      if (!res || !res.ok) {
        status = 'paused';
        notify();
        emitTtsToast(userErrorMessage(res && res.error,
        'Não foi possível reproduzir o áudio no Android.'));
      }
    } catch (err) {
      if (token !== playbackToken) return;
      status = 'paused';
      notify();
      emitTtsToast(userErrorMessage(err,
        'Erro ao acionar o motor de voz local do Android.'));
    }
    return;
  }

  if (typeof window !== 'undefined' && window.speechSynthesis) {
    activeEngine = 'web';
    activeEngineBadge = 'Voz Local';
    status = 'playing';
    notify();

    try {
      window.speechSynthesis.cancel();
      const utt = new SpeechSynthesisUtterance(text);
      utt.lang = 'pt-BR';
      utt.rate = prefs.rate;
      utt.pitch = prefs.pitch;
      if (localVoiceName) {
        const vObj = (window.speechSynthesis.getVoices() || []).find((v) => v.name === localVoiceName);
        if (vObj) utt.voice = vObj;
      }
      utt.onend = () => {
        if (token === playbackToken && activeUtteranceId === uid && status === 'playing') {
          advanceChunkAfterDone();
        }
      };
      utt.onerror = () => {
        if (token === playbackToken && activeUtteranceId === uid && status === 'playing') {
          status = 'paused';
          notify();
        }
      };
      window.speechSynthesis.speak(utt);
    } catch (err) {
      status = 'paused';
      notify();
    }
    return;
  }

  status = 'paused';
  notify();
  emitTtsToast('Nenhum motor de voz local disponível neste dispositivo.');
}

function prefetchNextCloudChunk(nextIdx, voiceName, token) {
  if (token !== playbackToken) return;
  if (nextIdx < 0 || nextIdx >= queueChunks.length) return;
  const nextText = queueChunks[nextIdx];
  if (!nextText) return;
  if (getCachedAudioUrl(voiceName, nextText)) return;

  // Só faz pré-carregamento se o orçamento permitir com folga
  const check = checkCloudTtsBudget(voiceName, nextText);
  if (!check.allowed) return;

  if (prefetchAbortController) {
    try { prefetchAbortController.abort(); } catch (err) { /* noop */ }
  }
  const ctrl = new AbortController();
  prefetchAbortController = ctrl;

  synthesizeCloudTts({
    text: nextText,
    voiceName,
    rate: 1.0, // Sintetiza em 1.0x e aplica prefs.rate no HTMLAudioElement.playbackRate
    pitch: prefs.pitch,
    signal: ctrl.signal
  }).then((res) => {
    if (token !== playbackToken || ctrl.signal.aborted) return;
    if (res && res.ok && res.blob) {
      putAudioCache(voiceName, nextText, res.blob);
      notify();
    }
  }).catch(() => {});
}

async function playCloudAudioUrl(url, voiceMeta, token, chunkIdx) {
  if (token !== playbackToken) return;
  cancelCloudRequestsAndAudio();

  const audio = new Audio(url);
  audio.preload = 'auto';
  audio.playbackRate = prefs.rate;
  activeAudio = audio;
  activeAudioChunkIdx = chunkIdx;
  activeEngine = 'cloud';
  activeEngineBadge = voiceMeta.badge || 'Cloud TTS';
  fallbackNotice = '';
  chunkCurrentTime = 0;
  chunkDuration = 0;

  audio.onloadedmetadata = () => {
    if (token !== playbackToken || activeAudio !== audio) return;
    chunkDuration = Number.isFinite(audio.duration) ? audio.duration : 0;
    notify();
  };

  audio.ontimeupdate = () => {
    if (token !== playbackToken || activeAudio !== audio) return;
    chunkCurrentTime = Number.isFinite(audio.currentTime) ? audio.currentTime : 0;
    if (Number.isFinite(audio.duration) && audio.duration > 0) {
      chunkDuration = audio.duration;
    }
    const now = Date.now();
    if (now - lastProgressNotifyTs >= 280) {
      lastProgressNotifyTs = now;
      notify();
    }
  };

  audio.onended = () => {
    if (token !== playbackToken || activeAudio !== audio) return;
    if (status === 'playing') {
      advanceChunkAfterDone();
    }
  };

  audio.onerror = () => {
    if (token !== playbackToken || activeAudio !== audio) return;
    speakChunkLocally(queueChunks[chunkIdx] || '', token, 'Falha ao reproduzir áudio Cloud TTS. Usando voz local do Android.');
  };

  try {
    await audio.play();
    if (token !== playbackToken) {
      try { audio.pause(); } catch (err) { /* noop */ }
      return;
    }
    status = 'playing';
    notify();
    prefetchNextCloudChunk(chunkIdx + 1, voiceMeta.name, token);
  } catch (err) {
    if (token !== playbackToken) return;
    status = 'paused';
    notify();
    emitTtsToast('Toque em Reproduzir para iniciar o áudio.');
  }
}

async function speakCurrentChunk() {
  const text = queueChunks[currentIndex];
  if (!text) {
    stopTts();
    return;
  }

  const token = ++playbackToken;
  const chunkIdx = currentIndex;
  stopLocalSpeech();
  cancelCloudRequestsAndAudio();

  const wantsCloud = !prefs.voiceName || isCloudTtsVoiceName(prefs.voiceName);
  if (!wantsCloud) {
    await speakChunkLocally(text, token, '');
    return;
  }

  const voiceMeta = getCloudTtsVoiceMeta(prefs.voiceName || DEFAULT_CLOUD_TTS_VOICE);
  const cachedUrl = getCachedAudioUrl(voiceMeta.name, text);
  if (cachedUrl) {
    await playCloudAudioUrl(cachedUrl, voiceMeta, token, chunkIdx);
    return;
  }

  // Checa limite ANTES de exibir estado de carregamento na nuvem
  const preCheck = checkCloudTtsBudget(voiceMeta.name, text);
  if (!preCheck.allowed) {
    await speakChunkLocally(text, token, preCheck.reason || 'Limite de créditos atingido. Usando voz local do Android.');
    return;
  }

  status = 'loading';
  activeEngine = 'cloud';
  activeEngineBadge = voiceMeta.badge || 'Cloud TTS';
  notify();

  const ctrl = new AbortController();
  activeAbortController = ctrl;

  const res = await synthesizeCloudTts({
    text,
    voiceName: voiceMeta.name,
    rate: 1.0, // Sintetiza em 1.0x para que mudança de velocidade no player seja instantânea e sem custo extra
    pitch: prefs.pitch,
    signal: ctrl.signal
  });

  if (token !== playbackToken || ctrl.signal.aborted) return;

  if (!res || !res.ok || !res.blob) {
    if (res && res.aborted) return;
    await speakChunkLocally(
      text,
      token,
      (res && res.reason) || 'Google Cloud TTS indisponível. Alternando para voz local do Android.'
    );
    return;
  }

  const resolvedVoiceMeta = res.badge ? { ...voiceMeta, badge: res.badge } : voiceMeta;
  const url = putAudioCache(voiceMeta.name, text, res.blob);
  await playCloudAudioUrl(url, resolvedVoiceMeta, token, chunkIdx);
}

export async function startTtsReading({
  text = '', title = 'Leitura em voz alta',
  chunkAnchors = [], segments = null,
  onQueueFinished = null, currentContext: context = null
} = {}) {
  // segments: [{text, anchor}] — cada segmento vira 1+ trechos com a
  // mesma âncora (versículo/parágrafo), para o destaque acompanhar.
  let chunks = [];
  let anchors = [];
  if (Array.isArray(segments) && segments.length) {
    for (const seg of segments) {
      const parts = splitTextIntoChunks(seg && seg.text ? seg.text : '');
      for (const part of parts) {
        chunks.push(part);
        anchors.push((seg && seg.anchor) || null);
      }
    }
  } else {
    chunks = splitTextIntoChunks(text);
    anchors = chunks.map((_, i) => (Array.isArray(chunkAnchors) ? chunkAnchors[i] : null) || null);
  }
  if (!chunks.length) return false;

  // Invalida qualquer leitura anterior antes do primeiro await:
  // sem isso, um término tardio da fila velha avançava a nova.
  playbackToken++;
  await stopTts({ keepQueue: false });
  await loadPortugueseTtsVoices().catch(() => {});

  queueChunks = chunks;
  queueAnchors = anchors;
  onQueueFinishedCb = typeof onQueueFinished === 'function' ? onQueueFinished : null;
  currentContext = context;
  indexQueueLengths(chunks);
  currentIndex = 0;
  currentTitle = String(title || 'Leitura em voz alta');
  lastFallbackToastReason = '';
  fallbackNotice = '';
  status = 'loading';
  notify();
  emitChunkActive();
  await speakCurrentChunk();
  return true;
}

export function pauseTts() {
  if (status !== 'playing' && status !== 'loading') return;
  emitChunkCleared();

  if (status === 'loading') {
    playbackToken++;
    cancelCloudRequestsAndAudio();
    status = 'paused';
    notify();
    return;
  }

  status = 'paused';
  if (activeEngine === 'cloud' && activeAudio) {
    try { activeAudio.pause(); } catch (err) { /* noop */ }
    notify();
    return;
  }

  stopLocalSpeech();
  notify();
}

export function resumeTts() {
  if (!queueChunks.length) return;
  if (status === 'playing' || status === 'loading') return;

  if (activeEngine === 'cloud' && activeAudio && activeAudioChunkIdx === currentIndex && activeAudio.src) {
    status = 'playing';
    emitChunkActive();
    try { activeAudio.playbackRate = prefs.rate; } catch (err) { /* noop */ }
    notify();
    activeAudio.play().catch(() => {
      speakCurrentChunk();
    });
    return;
  }

  status = 'playing';
  notify();
  emitChunkActive();
  speakCurrentChunk();
}

export function stepTtsChunk(delta) {
  if (!queueChunks.length) return;
  const next = Math.max(0, Math.min(queueChunks.length - 1, currentIndex + Number(delta || 0)));
  if (next === currentIndex && status === 'playing') return;
  currentIndex = next;
  chunkCurrentTime = 0;
  chunkDuration = 0;
  status = 'playing';
  notify();
  emitChunkActive();
  speakCurrentChunk();
}

export function seekTtsToChunk(targetIndex) {
  if (!queueChunks.length) return;
  const clamped = Math.max(0, Math.min(queueChunks.length - 1, Math.round(Number(targetIndex) || 0)));
  currentIndex = clamped;
  chunkCurrentTime = 0;
  chunkDuration = 0;
  const shouldPlay = status === 'playing' || status === 'loading';
  notify();
  emitChunkActive();
  if (shouldPlay) {
    speakCurrentChunk();
  } else {
    cancelCloudRequestsAndAudio();
    stopLocalSpeech();
    status = 'paused';
    notify();
  }
}

export function seekTtsBySeconds(deltaSeconds = 10) {
  if (!queueChunks.length) return;
  const delta = Number(deltaSeconds) || 0;
  if (!delta) return;

  if (activeEngine === 'cloud' && activeAudio && Number.isFinite(activeAudio.duration) && activeAudio.duration > 0) {
    const nextTime = activeAudio.currentTime + delta;
    if (nextTime < 0) {
      if (currentIndex > 0) {
        stepTtsChunk(-1);
      } else {
        activeAudio.currentTime = 0;
        chunkCurrentTime = 0;
        notify();
      }
      return;
    }
    if (nextTime >= activeAudio.duration - 0.15) {
      if (currentIndex + 1 < queueChunks.length) {
        stepTtsChunk(1);
      } else {
        activeAudio.currentTime = Math.max(0, activeAudio.duration - 0.1);
        chunkCurrentTime = activeAudio.currentTime;
        notify();
      }
      return;
    }
    activeAudio.currentTime = nextTime;
    chunkCurrentTime = nextTime;
    notify();
    return;
  }

  // No Android local (sem seek intra-trecho), pula 1 trecho para trás/frente
  stepTtsChunk(delta < 0 ? -1 : 1);
}

export async function stopTts({ keepQueue = false } = {}) {
  playbackToken++;
  status = 'idle';
  // Parar encerra também o temporizador de sono: sem isso o
  // intervalo seguia vivo e pausava uma leitura futura.
  if (sleepTimerInterval) { clearInterval(sleepTimerInterval); sleepTimerInterval = 0; }
  sleepTimerMode = 'off';
  sleepTimerEndsAt = 0;
  cancelCloudRequestsAndAudio();
  stopLocalSpeech();
  activeEngine = '';
  activeEngineBadge = '';
  fallbackNotice = '';

  emitChunkCleared();
  if (!keepQueue) {
    queueChunks = [];
    queueAnchors = [];
    onQueueFinishedCb = null;
    currentContext = null;
    chunkCumulativeChars = [];
    totalQueueChars = 0;
    currentIndex = 0;
    currentTitle = '';
    clearAudioCache();
  }
  notify();
}

// FIM tts-service.js

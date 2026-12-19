/**
 * Harpa Cristã — motor de áudio WebAudio (item H2 do plano
 * docs/plano-harpa-partitura.md, Antigravity, executado 19/12/2026).
 *
 * Três timbres sintetizados sem nenhum arquivo externo (órgão de
 * igreja, piano de estudo, coral suave), agendador com lookahead
 * para pausar/retomar/pular de compasso e mudar andamento, tom,
 * timbre e vozes enquanto toca, reverberação sintética de capela e
 * metrônomo pela fórmula de compasso real. 100% offline.
 */

import { flattenScoreToEvents, beatsPerMeasure } from './harpa-score-schema.js';

export const HARPA_TIMBRES = [
  ['organ', 'Órgão'],
  ['piano', 'Piano'],
  ['choir', 'Coral']
];
export const HARPA_VOICE_MIXES = [
  ['satb', 'Completo'],
  ['melody', 'Só melodia'],
  ['melody_bass', 'Melodia + baixo'],
  ['accompaniment', 'Acompanhamento']
];
const MIX_GAINS = {
  satb: { s: 1.0, a: 0.65, t: 0.65, b: 0.85 },
  melody: { s: 1.0, a: 0, t: 0, b: 0 },
  melody_bass: { s: 1.0, a: 0, t: 0, b: 0.85 },
  accompaniment: { s: 0.15, a: 0.85, t: 0.85, b: 0.95 }
};

let sharedCtx = null;
let sharedReverb = null;

function audioContext() {
  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtx) throw new Error('Este aparelho não oferece síntese de áudio (WebAudio).');
  if (!sharedCtx || sharedCtx.state === 'closed') {
    sharedCtx = new AudioCtx();
    sharedReverb = null;
  }
  if (sharedCtx.state === 'suspended') sharedCtx.resume().catch(() => {});
  return sharedCtx;
}

/** Reverberação sintética de capela: ruído filtrado com decaimento. */
function chapelReverb(ctx) {
  if (sharedReverb && sharedReverb.ctx === ctx) return sharedReverb.node;
  const seconds = 0.9;
  const rate = ctx.sampleRate;
  const buffer = ctx.createBuffer(2, Math.floor(rate * seconds), rate);
  for (let ch = 0; ch < 2; ch += 1) {
    const data = buffer.getChannelData(ch);
    let last = 0;
    for (let i = 0; i < data.length; i += 1) {
      const t = i / data.length;
      const white = Math.random() * 2 - 1;
      last = last * 0.72 + white * 0.28; // passa-baixas simples: cauda morna
      data[i] = last * Math.pow(1 - t, 2.4) * 0.55;
    }
  }
  const node = ctx.createConvolver();
  node.buffer = buffer;
  sharedReverb = { ctx, node };
  return node;
}

function makeMaster(ctx, timbre) {
  const master = ctx.createGain();
  master.gain.value = 0.9;
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -18;
  comp.knee.value = 24;
  comp.ratio.value = 4;
  comp.attack.value = 0.004;
  comp.release.value = 0.18;
  master.connect(comp);
  comp.connect(ctx.destination);
  const wet = ctx.createGain();
  wet.gain.value = timbre === 'piano' ? 0.10 : 0.20;
  const reverb = chapelReverb(ctx);
  master.connect(wet);
  wet.connect(reverb);
  reverb.connect(comp);
  return master;
}

function envelope(ctx, dest, start, dur, peak, attack, release) {
  const gain = ctx.createGain();
  const end = start + dur;
  gain.gain.setValueAtTime(0, start);
  gain.gain.linearRampToValueAtTime(peak, start + Math.min(attack, dur / 2));
  gain.gain.setValueAtTime(peak, Math.max(start + attack, end - release));
  gain.gain.linearRampToValueAtTime(0, end);
  gain.connect(dest);
  return gain;
}

function osc(ctx, type, freq, dest, start, stopAt, level, detuneCents = 0) {
  const o = ctx.createOscillator();
  o.type = type;
  o.frequency.value = freq;
  if (detuneCents) o.detune.value = detuneCents;
  const g = ctx.createGain();
  g.gain.value = level;
  o.connect(g);
  g.connect(dest);
  o.start(start);
  o.stop(stopAt);
  return o;
}

/**
 * Agenda uma nota no timbre escolhido. Devolve função para cortar
 * graciosamente (30 ms, sem clique) em seek/pausa.
 */
function scheduleTimbreNote(ctx, dest, { midi, start, dur, timbre, voiceGain, isBass }) {
  const freq = 440 * Math.pow(2, (midi - 69) / 12);
  const peak = 0.17 * voiceGain;
  const nodes = [];
  let gainNode;
  if (timbre === 'piano') {
    const decay = Math.max(0.7, Math.min(2.2, 2.6 - (midi - 36) * 0.028));
    const audible = Math.min(dur + 0.35, decay);
    gainNode = ctx.createGain();
    gainNode.gain.setValueAtTime(0, start);
    gainNode.gain.linearRampToValueAtTime(peak, start + 0.008);
    gainNode.gain.exponentialRampToValueAtTime(Math.max(0.001, peak * 0.24), start + audible * 0.55);
    gainNode.gain.linearRampToValueAtTime(0, start + audible);
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(3800, start);
    filter.frequency.exponentialRampToValueAtTime(900, start + 0.5);
    gainNode.connect(filter);
    filter.connect(dest);
    const stopAt = start + audible + 0.05;
    nodes.push(osc(ctx, 'triangle', freq, gainNode, start, stopAt, 1));
    nodes.push(osc(ctx, 'sine', freq * 2, gainNode, start, stopAt, 0.38));
    nodes.push(osc(ctx, 'sine', freq * 3, gainNode, start, stopAt, 0.14));
  } else if (timbre === 'choir') {
    gainNode = envelope(ctx, dest, start, dur, peak * 0.9, 0.07, 0.14);
    const stopAt = start + dur + 0.05;
    for (const formant of [700, 1250]) {
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = formant;
      bp.Q.value = 1.1;
      const bg = ctx.createGain();
      bg.gain.value = formant === 700 ? 0.9 : 0.45;
      bp.connect(bg);
      bg.connect(gainNode);
      for (const detune of [-4, 4]) {
        const o = osc(ctx, 'sawtooth', freq, bp, start, stopAt, 0.5, detune);
        nodes.push(o);
        // Vibrato discreto depois de 220 ms.
        const lfo = ctx.createOscillator();
        lfo.frequency.value = 5.2;
        const lfoGain = ctx.createGain();
        lfoGain.gain.setValueAtTime(0, start);
        lfoGain.gain.linearRampToValueAtTime(3, start + 0.22 + 0.25);
        lfo.connect(lfoGain);
        lfoGain.connect(o.frequency);
        lfo.start(start + 0.22);
        lfo.stop(stopAt);
        nodes.push(lfo);
      }
    }
  } else {
    // Órgão de tubos: drawbars.
    gainNode = envelope(ctx, dest, start, dur, peak, 0.025, 0.09);
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 2600;
    filter.Q.value = 0.7;
    gainNode.disconnect();
    gainNode.connect(filter);
    filter.connect(dest);
    const stopAt = start + dur + 0.05;
    const drawbars = [[0.5, isBass ? 0.25 : 0], [1, 1.0], [2, 0.55], [3, 0.22], [4, 0.12]];
    for (const [mult, level] of drawbars) {
      if (!level) continue;
      nodes.push(osc(ctx, 'sine', freq * mult, gainNode, start, stopAt, level));
    }
  }
  return () => {
    try {
      const now = ctx.currentTime;
      gainNode.gain.cancelScheduledValues(now);
      gainNode.gain.setValueAtTime(gainNode.gain.value, now);
      gainNode.gain.linearRampToValueAtTime(0, now + 0.03);
      nodes.forEach((o) => { try { o.stop(now + 0.05); } catch (err) { /* já parou */ } });
    } catch (err) { /* contexto fechado */ }
  };
}

function scheduleClick(ctx, dest, start, freq) {
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = 'sine';
  o.frequency.value = freq;
  g.gain.setValueAtTime(0.10, start);
  g.gain.exponentialRampToValueAtTime(0.001, start + 0.07);
  o.connect(g);
  g.connect(dest);
  o.start(start);
  o.stop(start + 0.09);
  return () => { try { o.stop(); } catch (err) { /* já parou */ } };
}

/** Toca uma nota só (retorno imediato do editor H4). */
export function previewHarpaNote(midi, timbre = 'piano') {
  try {
    const ctx = audioContext();
    const master = makeMaster(ctx, timbre);
    scheduleTimbreNote(ctx, master, {
      midi: Math.max(21, Math.min(108, Math.round(Number(midi) || 60))),
      start: ctx.currentTime + 0.01,
      dur: 0.45,
      timbre,
      voiceGain: 1,
      isBass: midi < 55
    });
  } catch (err) { /* sem áudio: edição continua visual */ }
}

/**
 * Player com lookahead. Opções: bpm, transpose (-6..6), timbre,
 * voiceMix, metronome, repeatCount (estrofes), loopRange
 * ({startBeat,endBeat}|null), onProgress, onEnd.
 */
export function createHarpaAudioPlayer(scoreV2, options = {}) {
  const flat = flattenScoreToEvents(scoreV2);
  if (!flat.events.length) throw new Error('Sem notas para tocar.');
  const { beats: beatsPerBar, beatUnit } = beatsPerMeasure(scoreV2.compasso);
  const ctx = audioContext();
  let master = null;

  const state = {
    bpm: Math.max(36, Math.min(200, Number(options.bpm) || Number(scoreV2.andamento) || 72)),
    transpose: Math.max(-6, Math.min(6, Number(options.transpose) || 0)),
    timbre: ['organ', 'piano', 'choir'].includes(options.timbre) ? options.timbre : 'organ',
    voiceMix: MIX_GAINS[options.voiceMix] ? options.voiceMix : 'satb',
    metronome: Boolean(options.metronome),
    repeatCount: Math.max(1, Math.min(12, Number(options.repeatCount) || 1)),
    loopRange: options.loopRange || null,
    isPlaying: false,
    isPaused: false,
    verse: 1
  };
  const onProgress = typeof options.onProgress === 'function' ? options.onProgress : null;
  const onEnd = typeof options.onEnd === 'function' ? options.onEnd : null;

  // Linha do tempo expandida com repetições de estrofe (1 compasso de
  // respiração entre elas) ou faixa de loop do editor.
  function buildTimeline() {
    if (state.loopRange) {
      const { startBeat, endBeat } = state.loopRange;
      return {
        events: flat.events.filter((e) => e.inicio >= startBeat && e.inicio < endBeat)
          .map((e) => ({ ...e, inicio: e.inicio - startBeat })),
        totalBeats: Math.max(0.5, endBeat - startBeat),
        loop: true
      };
    }
    const events = [];
    const gap = state.repeatCount > 1 ? beatsPerBar : 0;
    for (let v = 0; v < state.repeatCount; v += 1) {
      const offset = v * (flat.totalBeats + gap);
      for (const e of flat.events) events.push({ ...e, inicio: e.inicio + offset, verse: v + 1 });
    }
    return {
      events,
      totalBeats: state.repeatCount * flat.totalBeats + (state.repeatCount - 1) * gap,
      loop: false
    };
  }

  let timeline = buildTimeline();
  let nextEventIndex = 0;
  let nextClickBeat = 0;
  let anchorCtxTime = 0;   // ctx.currentTime correspondente a anchorBeat
  let anchorBeat = 0;
  let pausedBeat = 0;
  let timer = null;
  let activeCuts = [];
  let lastProgressBar = -1;

  const secPerBeat = () => 60 / state.bpm;
  const beatToCtx = (beat) => anchorCtxTime + (beat - anchorBeat) * secPerBeat();
  const ctxToBeat = () => anchorBeat + (ctx.currentTime - anchorCtxTime) / secPerBeat();

  function barAtBeat(beat) {
    const local = state.loopRange
      ? beat + state.loopRange.startBeat
      : beat % (flat.totalBeats + (state.repeatCount > 1 ? beatsPerBar : 0));
    let current = null;
    for (const [n, off] of flat.barOffsets.entries()) {
      if (!current) current = { n, ...off };
      if (local >= off.start) current = { n, ...off };
    }
    return current;
  }

  function emitProgress(force = false) {
    if (!onProgress) return;
    const beat = state.isPlaying ? Math.min(ctxToBeat(), timeline.totalBeats) : pausedBeat;
    const bar = barAtBeat(Math.min(beat, timeline.totalBeats - 0.001));
    const barNumber = bar ? bar.n : 0;
    if (!force && barNumber === lastProgressBar) return;
    lastProgressBar = barNumber;
    const verse = state.loopRange ? 1
      : Math.min(state.repeatCount, Math.floor(beat / (flat.totalBeats + (state.repeatCount > 1 ? beatsPerBar : 0))) + 1);
    onProgress({
      beat,
      totalBeats: timeline.totalBeats,
      barNumber,
      totalBars: scoreV2.compassos.length,
      secao: bar ? bar.secao : 'estrofe',
      sistemaIndex: (() => {
        const ev = flat.events.find((e) => e.compassoN === barNumber);
        return ev ? ev.sistemaIndex : -1;
      })(),
      currentVerse: verse,
      totalVerses: state.repeatCount,
      elapsedSec: beat * secPerBeat(),
      totalSec: timeline.totalBeats * secPerBeat(),
      isPlaying: state.isPlaying,
      isPaused: state.isPaused
    });
  }

  function cutActive() {
    activeCuts.forEach((cut) => cut());
    activeCuts = [];
  }

  function scheduleAhead() {
    const horizonBeat = ctxToBeat() + 0.18 / secPerBeat();
    const gains = MIX_GAINS[state.voiceMix];
    while (nextEventIndex < timeline.events.length
      && timeline.events[nextEventIndex].inicio <= horizonBeat) {
      const ev = timeline.events[nextEventIndex];
      nextEventIndex += 1;
      const voiceGain = gains[ev.voz] || 0;
      if (!voiceGain) continue;
      const midi = Math.max(21, Math.min(108, ev.midi + state.transpose));
      const cut = scheduleTimbreNote(ctx, master, {
        midi,
        start: Math.max(ctx.currentTime + 0.005, beatToCtx(ev.inicio)),
        dur: Math.max(0.09, ev.duracao * secPerBeat() * 0.97),
        timbre: state.timbre,
        voiceGain,
        isBass: ev.voz === 'b'
      });
      activeCuts.push(cut);
    }
    if (state.metronome) {
      while (nextClickBeat <= Math.min(horizonBeat, timeline.totalBeats)) {
        const bar = barAtBeat(nextClickBeat);
        const inBar = bar ? nextClickBeat - (state.loopRange ? bar.start - state.loopRange.startBeat : bar.start) : 0;
        const isDown = Math.abs(inBar) < 0.01;
        const isStrong = !isDown && beatsPerBar >= 4 && Math.abs(inBar - beatsPerBar / 2) < 0.01;
        activeCuts.push(scheduleClick(
          ctx, master,
          Math.max(ctx.currentTime + 0.005, beatToCtx(nextClickBeat)),
          isDown ? 1568 : (isStrong ? 1175 : 988)
        ));
        nextClickBeat += beatUnit;
      }
    } else {
      nextClickBeat = Math.max(nextClickBeat, Math.ceil(ctxToBeat() / beatUnit) * beatUnit);
    }
    if (activeCuts.length > 400) activeCuts = activeCuts.slice(-200);
  }

  function tick() {
    if (!state.isPlaying) return;
    scheduleAhead();
    emitProgress();
    if (ctxToBeat() >= timeline.totalBeats) {
      if (timeline.loop) {
        seekToBeat(0);
        return;
      }
      stopInternal(false);
      emitProgress(true);
      if (onEnd) onEnd();
    }
  }

  function startTimer() {
    window.clearInterval(timer);
    timer = window.setInterval(tick, 40);
  }

  function play(fromBeat = null) {
    if (state.isPlaying) return;
    if (!master) master = makeMaster(ctx, state.timbre);
    const startBeat = fromBeat !== null ? fromBeat : (state.isPaused ? pausedBeat : 0);
    anchorBeat = startBeat;
    anchorCtxTime = ctx.currentTime + 0.06;
    nextEventIndex = timeline.events.findIndex((e) => e.inicio >= startBeat - 0.001);
    if (nextEventIndex < 0) nextEventIndex = timeline.events.length;
    nextClickBeat = Math.ceil(startBeat / beatUnit) * beatUnit;
    state.isPlaying = true;
    state.isPaused = false;
    lastProgressBar = -1;
    startTimer();
    tick();
    emitProgress(true);
  }

  function pause() {
    if (!state.isPlaying) return;
    pausedBeat = Math.max(0, Math.min(ctxToBeat(), timeline.totalBeats));
    state.isPlaying = false;
    state.isPaused = true;
    window.clearInterval(timer);
    cutActive();
    emitProgress(true);
  }

  function stopInternal(resetBeat = true) {
    state.isPlaying = false;
    state.isPaused = false;
    window.clearInterval(timer);
    cutActive();
    if (resetBeat) pausedBeat = 0;
    lastProgressBar = -1;
  }

  function seekToBeat(beat) {
    const target = Math.max(0, Math.min(beat, timeline.totalBeats - 0.01));
    const wasPlaying = state.isPlaying;
    cutActive();
    pausedBeat = target;
    if (wasPlaying) {
      state.isPlaying = false;
      play(target);
    } else {
      state.isPaused = target > 0;
      emitProgress(true);
    }
  }

  function seekToBar(barNumber) {
    const off = flat.barOffsets.get(Number(barNumber));
    if (!off) return false;
    const base = state.loopRange ? off.start - state.loopRange.startBeat : off.start;
    seekToBeat(Math.max(0, base));
    return true;
  }

  function rebuildKeepingPosition() {
    const wasPlaying = state.isPlaying;
    const beat = wasPlaying ? ctxToBeat() : pausedBeat;
    cutActive();
    timeline = buildTimeline();
    state.isPlaying = false;
    pausedBeat = Math.min(beat, timeline.totalBeats - 0.01);
    if (wasPlaying) play(pausedBeat);
    else emitProgress(true);
  }

  return {
    play: () => play(),
    pause,
    resume: () => play(),
    stop: () => { stopInternal(true); emitProgress(true); },
    seekToBar,
    seekToBeat,
    seekToCoro: () => (flat.coroStartBar !== null ? seekToBar(flat.coroStartBar) : false),
    coroStartBar: flat.coroStartBar,
    totalBeats: () => timeline.totalBeats,
    totalSec: () => timeline.totalBeats * secPerBeat(),
    isPlaying: () => state.isPlaying,
    isPaused: () => state.isPaused,
    setBpm(bpm) {
      const next = Math.max(36, Math.min(200, Number(bpm) || state.bpm));
      if (state.isPlaying) {
        const beat = ctxToBeat();
        anchorBeat = beat;
        anchorCtxTime = ctx.currentTime;
      }
      state.bpm = next;
      emitProgress(true);
    },
    setTranspose(t) { state.transpose = Math.max(-6, Math.min(6, Number(t) || 0)); },
    setTimbre(timbre) {
      if (!['organ', 'piano', 'choir'].includes(timbre)) return;
      state.timbre = timbre;
      if (master) {
        // Novo barramento com a reverberação do timbre; notas já
        // agendadas terminam no antigo, as próximas usam o novo.
        master = makeMaster(ctx, timbre);
      }
    },
    setVoiceMix(mix) { if (MIX_GAINS[mix]) state.voiceMix = mix; },
    setMetronome(on) { state.metronome = Boolean(on); },
    setRepeatCount(n) {
      state.repeatCount = Math.max(1, Math.min(12, Number(n) || 1));
      if (!state.loopRange) rebuildKeepingPosition();
    },
    setLoopRange(range) {
      state.loopRange = range || null;
      rebuildKeepingPosition();
    },
    destroy() {
      stopInternal(true);
      master = null;
    }
  };
}

/**
 * Harpa Cristã — conferência e correção nota a nota (item H4 do
 * plano docs/plano-harpa-partitura.md, Antigravity, 19/12/2026).
 *
 * Grupo recolhível fechado abaixo do player: pílulas por compasso
 * (aviso âmbar onde a conferência automática achou problema), tocar
 * ou repetir o compasso, corrigir altura/duração com prévia sonora
 * imediata, salvar como conferido pelo Fabio (origem 'usuario',
 * vence qualquer leitura futura) e exportar MIDI.
 */

import {
  HARPA_VOICES,
  HARPA_VOICE_LABELS,
  midiToPtName,
  beatsPerMeasure,
  validateHarpaScore,
  saveStoredHarpaScore,
  flattenScoreToEvents
} from '../formats/harpa-score-schema.js';
import { previewHarpaNote } from '../formats/harpa-audio-engine.js';

const DURATIONS = [0.25, 0.5, 0.75, 1, 1.5, 2, 3, 4];
const DUR_LABELS = {
  0.25: '¼', 0.5: '½', 0.75: '¾', 1: '1', 1.5: '1½', 2: '2', 3: '3', 4: '4'
};

function esc(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function cloneScore(score) {
  return JSON.parse(JSON.stringify(score));
}

/** MIDI SMF tipo 1 puro: 480 ticks/semínima, 1 trilha por voz. */
export function buildHarpaMidi(score, { timbre = 'organ' } = {}) {
  const PPQ = 480;
  const flat = flattenScoreToEvents(score);
  const bpm = Math.max(30, Math.min(208, Number(score.andamento) || 78));
  const usPerBeat = Math.round(60000000 / bpm);
  const [num, den] = String(score.compasso || '4/4').split('/').map(Number);
  const denPow = [1, 2, 4, 8, 16].indexOf(den || 4);
  const program = timbre === 'piano' ? 0 : 19;

  const vlq = (value) => {
    let v = Math.max(0, Math.round(value));
    const bytes = [v & 0x7f];
    v >>= 7;
    while (v > 0) { bytes.unshift((v & 0x7f) | 0x80); v >>= 7; }
    return bytes;
  };
  const u32 = (v) => [(v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255];
  const u16 = (v) => [(v >>> 8) & 255, v & 255];
  const ascii = (s) => [...s].map((c) => c.charCodeAt(0) & 127);

  const tracks = [];
  // Trilha 0: tempo + fórmula de compasso.
  tracks.push([
    ...vlq(0), 0xff, 0x51, 0x03,
    (usPerBeat >>> 16) & 255, (usPerBeat >>> 8) & 255, usPerBeat & 255,
    ...vlq(0), 0xff, 0x58, 0x04, num || 4, denPow < 0 ? 2 : denPow, 24, 8,
    ...vlq(0), 0xff, 0x2f, 0x00
  ]);
  HARPA_VOICES.forEach((voz, vi) => {
    const events = flat.events.filter((e) => e.voz === voz);
    if (!events.length) return;
    const channel = vi;
    const msgs = [];
    events.forEach((e) => {
      const start = Math.round(e.inicio * PPQ);
      const end = start + Math.max(30, Math.round(e.duracao * PPQ * 0.96));
      msgs.push({ tick: start, bytes: [0x90 | channel, e.midi, 88] });
      msgs.push({ tick: end, bytes: [0x80 | channel, e.midi, 0] });
    });
    msgs.sort((a, b) => a.tick - b.tick || a.bytes[0] - b.bytes[0]);
    const track = [
      ...vlq(0), 0xc0 | channel, program
    ];
    let last = 0;
    msgs.forEach((m) => {
      track.push(...vlq(m.tick - last), ...m.bytes);
      last = m.tick;
    });
    track.push(...vlq(0), 0xff, 0x2f, 0x00);
    tracks.push(track);
  });

  const bytes = [
    ...ascii('MThd'), ...u32(6), ...u16(1), ...u16(tracks.length), ...u16(PPQ)
  ];
  tracks.forEach((track) => {
    bytes.push(...ascii('MTrk'), ...u32(track.length), ...track);
  });
  return new Uint8Array(bytes);
}

/**
 * Monta o editor dentro de `container`.
 * opts: { score, hymn, letraBlocos, getTimbre, ensurePlayer,
 *         stopPlayer, onSaved(score) }
 */
export function mountHarpaScoreEditor(container, opts) {
  if (!container || !opts || !opts.score) return;
  const original = cloneScore(opts.score);
  let draft = cloneScore(opts.score);
  let barIndex = 0;
  let voz = 's';
  let looping = false;

  const per = () => beatsPerMeasure(draft.compasso).beats;
  const barSum = (bar, v) => (bar[v] || []).reduce((acc, n) => acc + n.dur, 0);
  const barWarnings = () => {
    const v = validateHarpaScore(draft, { letraBlocos: opts.letraBlocos || null });
    const map = new Map();
    (v.avisos || []).forEach((aviso) => {
      const m = /Compasso (\d+)/.exec(aviso);
      if (m) {
        const n = Number(m[1]);
        if (!map.has(n)) map.set(n, []);
        map.get(n).push(aviso);
      }
    });
    return { validation: v, map };
  };

  function render() {
    const { validation, map } = barWarnings();
    const bar = draft.compassos[barIndex] || draft.compassos[0];
    if (!bar) { container.innerHTML = ''; return; }
    const presentVoices = HARPA_VOICES.filter((v) =>
      draft.compassos.some((b) => (b[v] || []).some((n) => n.midi > 0)));
    if (!presentVoices.includes(voz)) voz = presentVoices[0] || 's';
    const sum = barSum(bar, voz);
    const target = (barIndex === 0 && draft.anacruseBatidas > 0)
      ? draft.anacruseBatidas : per();
    const sumOk = Math.abs(sum - target) <= 0.05;
    const warningsHere = map.get(bar.n) || [];
    const notes = bar[voz] || [];
    const summary = draft.origem === 'usuario'
      ? 'Conferido por você'
      : `${draft.compassos.length} compassos · ${validation.avisos.length} aviso(s)`;

    container.innerHTML = `
    <details class="harpa-settings harpa-editor" ${container.dataset.open === '1' ? 'open' : ''}>
      <summary>Conferir e corrigir compassos (${esc(summary)})</summary>
      <div class="harpa-settings-body">
        <div class="harpa-editor-bars" role="group" aria-label="Compassos">
          ${draft.compassos.map((b, i) => `
            <button type="button" class="harpa-pill${i === barIndex ? ' is-active' : ''}${map.has(b.n) ? ' has-warning' : ''}"
              data-ed-bar="${i}" title="${map.has(b.n) ? esc((map.get(b.n) || []).join(' ')) : `Compasso ${b.n}`}">C${b.n}${map.has(b.n) ? ' ⚠' : ''}</button>`).join('')}
        </div>
        ${warningsHere.length ? `<p class="harpa-editor-warning">${warningsHere.map(esc).join('<br>')}</p>` : ''}
        <div class="harpa-player-row">
          <button type="button" class="harpa-btn" data-ed-play-bar="1">Tocar este compasso</button>
          <button type="button" class="harpa-btn${looping ? ' is-active' : ''}" data-ed-loop="1">${looping ? 'Parar repetição' : 'Repetir compasso'}</button>
          <span class="harpa-row-label">Voz</span>
          ${presentVoices.map((v) => `<button type="button" class="harpa-pill${v === voz ? ' is-active' : ''}" data-ed-voice="${v}">${HARPA_VOICE_LABELS[v]}</button>`).join('')}
          <span class="harpa-row-label">Seção</span>
          <button type="button" class="harpa-pill${bar.secao !== 'coro' ? ' is-active' : ''}" data-ed-section="estrofe">Estrofe</button>
          <button type="button" class="harpa-pill${bar.secao === 'coro' ? ' is-active' : ''}" data-ed-section="coro">Coro</button>
        </div>
        <div class="harpa-editor-notes">
          ${notes.map((nota, ni) => `
          <div class="harpa-editor-note">
            <span class="harpa-editor-note-name">${nota.midi > 0 ? esc(midiToPtName(nota.midi)) : 'Pausa'}</span>
            <button type="button" class="harpa-btn" data-ed-down="${ni}" aria-label="Baixar meio tom" ${nota.midi <= 0 ? 'disabled' : ''}>↓</button>
            <button type="button" class="harpa-btn" data-ed-up="${ni}" aria-label="Subir meio tom" ${nota.midi <= 0 ? 'disabled' : ''}>↑</button>
            <select data-ed-dur="${ni}" aria-label="Duração em semínimas">
              ${DURATIONS.map((d) => `<option value="${d}"${Math.abs(d - nota.dur) < 0.01 ? ' selected' : ''}>${DUR_LABELS[d]}</option>`).join('')}
            </select>
            <button type="button" class="harpa-btn" data-ed-rest="${ni}" aria-label="Virar pausa">×</button>
          </div>`).join('') || '<p class="harpa-muted">Sem notas nesta voz neste compasso.</p>'}
        </div>
        <div class="harpa-player-row">
          <button type="button" class="harpa-btn" data-ed-add="1">+ Adicionar nota</button>
          <span class="harpa-editor-sum ${sumOk ? 'is-ok' : 'is-warn'}">Soma da voz: ${sum.toFixed(2).replace('.', ',')}/${String(target).replace('.', ',')} ${sumOk ? '✓' : '⚠'}</span>
        </div>
        <div class="harpa-player-row">
          <button type="button" class="harpa-btn is-primary" data-ed-save="1">Salvar correção</button>
          <button type="button" class="harpa-btn" data-ed-undo="1">Desfazer alterações</button>
          <button type="button" class="harpa-btn" data-ed-midi="1">Exportar MIDI</button>
        </div>
        <p class="harpa-muted" data-ed-msg></p>
      </div>
    </details>`;

    const details = container.querySelector('details');
    details.addEventListener('toggle', () => {
      container.dataset.open = details.open ? '1' : '';
    });
    const msg = (txt) => {
      const el = container.querySelector('[data-ed-msg]');
      if (el) el.textContent = txt;
    };
    const preview = (midi) => {
      if (midi > 0) previewHarpaNote(midi, opts.getTimbre ? opts.getTimbre() : 'piano');
    };

    container.querySelectorAll('[data-ed-bar]').forEach((btn) => {
      btn.addEventListener('click', () => {
        barIndex = Number(btn.dataset.edBar) || 0;
        render();
      });
    });
    container.querySelectorAll('[data-ed-voice]').forEach((btn) => {
      btn.addEventListener('click', () => { voz = btn.dataset.edVoice; render(); });
    });
    container.querySelectorAll('[data-ed-section]').forEach((btn) => {
      btn.addEventListener('click', () => {
        bar.secao = btn.dataset.edSection;
        render();
      });
    });
    const playBar = (loop) => {
      if (!opts.ensurePlayer) return;
      const player = opts.ensurePlayer(draft);
      if (!player) return;
      const flat = flattenScoreToEvents(draft);
      const off = flat.barOffsets.get(bar.n);
      if (!off) return;
      if (loop) {
        player.setLoopRange({ startBeat: off.start, endBeat: off.start + per() });
        looping = true;
      } else {
        player.setLoopRange(null);
        looping = false;
      }
      player.seekToBar(bar.n);
      player.play();
      render();
    };
    container.querySelector('[data-ed-play-bar]')?.addEventListener('click', () => playBar(false));
    container.querySelector('[data-ed-loop]')?.addEventListener('click', () => {
      if (looping) {
        looping = false;
        if (opts.ensurePlayer) {
          const player = opts.ensurePlayer(draft);
          if (player) { player.setLoopRange(null); player.stop(); }
        }
        render();
      } else {
        playBar(true);
      }
    });
    container.querySelectorAll('[data-ed-down]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const nota = notes[Number(btn.dataset.edDown)];
        if (nota && nota.midi > 21) { nota.midi -= 1; preview(nota.midi); render(); }
      });
    });
    container.querySelectorAll('[data-ed-up]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const nota = notes[Number(btn.dataset.edUp)];
        if (nota && nota.midi < 108) { nota.midi += 1; preview(nota.midi); render(); }
      });
    });
    container.querySelectorAll('[data-ed-dur]').forEach((sel) => {
      sel.addEventListener('change', () => {
        const nota = notes[Number(sel.dataset.edDur)];
        if (nota) { nota.dur = Number(sel.value) || 1; preview(nota.midi); render(); }
      });
    });
    container.querySelectorAll('[data-ed-rest]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const nota = notes[Number(btn.dataset.edRest)];
        if (nota) { nota.midi = 0; render(); }
      });
    });
    container.querySelector('[data-ed-add]')?.addEventListener('click', () => {
      const last = [...notes].reverse().find((n) => n.midi > 0);
      const midi = last ? last.midi : (voz === 'b' ? 43 : 67);
      bar[voz] = [...notes, { midi, dur: 1 }];
      preview(midi);
      render();
    });
    container.querySelector('[data-ed-undo]')?.addEventListener('click', () => {
      draft = cloneScore(original);
      render();
      msg('Alterações desfeitas; voltou à leitura guardada.');
    });
    container.querySelector('[data-ed-save]')?.addEventListener('click', async () => {
      draft.origem = 'usuario';
      draft.fonte = 'conferido por você';
      draft.criadoEm = new Date().toISOString();
      draft.validacao = validateHarpaScore(draft, { letraBlocos: opts.letraBlocos || null });
      try {
        await saveStoredHarpaScore(draft);
        render();
        msg('Correção salva neste aparelho. Ela passa a valer no lugar de qualquer leitura automática.');
        if (opts.onSaved) opts.onSaved(cloneScore(draft));
      } catch (err) {
        msg(`Não foi possível salvar: ${err && err.message ? err.message : err}`);
      }
    });
    container.querySelector('[data-ed-midi]')?.addEventListener('click', () => {
      try {
        const bytes = buildHarpaMidi(draft, {
          timbre: opts.getTimbre ? opts.getTimbre() : 'organ'
        });
        const titulo = String((opts.hymn && opts.hymn.titulo) || '')
          .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
          .replace(/[^A-Za-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40);
        const fileName = `Harpa_${String(draft.numero).padStart(3, '0')}${titulo ? `_${titulo}` : ''}.mid`;
        const blob = new Blob([bytes], { type: 'audio/midi' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = fileName;
        document.body.appendChild(a);
        a.click();
        a.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 1800);
        msg(`MIDI gerado: ${fileName} (download do aparelho; guarde onde quiser, por exemplo em EstudoBiblico/Exportacoes).`);
      } catch (err) {
        msg(`Não foi possível gerar o MIDI: ${err && err.message ? err.message : err}`);
      }
    });
  }

  render();
}

/**
 * Harpa Cristã — acompanhamento offline a partir das cifras
 * (item H5A do plano docs/plano-harpa-partitura.md, Antigravity,
 * 19/12/2026).
 *
 * Só funciona quando a cifra do .bok é TEXTO. Se o HTML é só
 * imagem, devolve indisponível com motivo — nunca inventa acorde.
 * O resultado é acompanhamento harmônico (baixo + vozes internas
 * com condução mínima), origem 'cifra', selo de inferência na tela:
 * não é a melodia da partitura.
 */

const ROOT_PC = {
  C: 0, 'C#': 1, Db: 1, D: 2, 'D#': 3, Eb: 3, E: 4, F: 5, 'F#': 6,
  Gb: 6, G: 7, 'G#': 8, Ab: 8, A: 9, 'A#': 10, Bb: 10, B: 11
};

// Token de cifra: raiz + qualidade/extensões + baixo opcional.
// Ex.: G, Am, D7, C#m7(b5), Bb/F, G/B, Eº, F#ø7, Csus4, Aadd9.
const CHORD_TOKEN = /^([A-G](?:#|b)?)(m|min|maj|dim|aug|ø|º|°)?(maj7|7M|M7|6|7|9|11|13|5|sus[24]?|add9|add11)?(\([^)]{1,8}\))?(?:\/([A-G](?:#|b)?))?$/;

function parseChordToken(token) {
  const m = CHORD_TOKEN.exec(token);
  if (!m) return null;
  const root = ROOT_PC[m[1]];
  if (root === undefined) return null;
  const quality = m[2] || '';
  const ext = m[3] || '';
  let intervals;
  if (quality === 'dim' || quality === 'º' || quality === '°') intervals = [0, 3, 6];
  else if (quality === 'ø') intervals = [0, 3, 6, 10];
  else if (quality === 'aug') intervals = [0, 4, 8];
  else if (quality === 'm' || quality === 'min') intervals = [0, 3, 7];
  else if (ext.startsWith('sus')) intervals = [0, ext === 'sus2' ? 2 : 5, 7];
  else intervals = [0, 4, 7];
  if (ext === '6') intervals.push(9);
  else if (ext === '7') intervals.push(quality === 'dim' || quality === 'º' ? 9 : 10);
  else if (ext === 'maj7' || ext === '7M' || ext === 'M7' || quality === 'maj') intervals.push(11);
  else if (ext === '9') intervals.push(10, 14);
  else if (ext === '11') intervals.push(10, 17);
  else if (ext === '13') intervals.push(10, 21);
  else if (ext === 'add9') intervals.push(14);
  else if (ext === 'add11') intervals.push(17);
  if (m[4] && /b5/.test(m[4])) {
    intervals = intervals.map((i) => (i === 7 ? 6 : i));
  }
  const bass = m[5] ? ROOT_PC[m[5]] : root;
  return { token, root, bass, intervals: [...new Set(intervals)] };
}

function htmlToLines(html) {
  const withBreaks = String(html || '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|tr|li|h\d)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n) || 32));
  return withBreaks.split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean);
}

/**
 * Extrai a sequência de acordes do HTML da cifra.
 * Linha de cifras = maioria dos tokens são cifras válidas (evita
 * pegar palavras do português como "A", "E", "D..." soltas na letra:
 * token de uma letra só conta se a linha for quase só cifras).
 */
export function parseHarpaChordsFromHtml(html) {
  const raw = String(html || '');
  const lines = htmlToLines(raw);
  const textLen = lines.join(' ').length;
  const hasImage = /<img\b/i.test(raw);
  if (textLen < 40 && hasImage) {
    return { available: false, reason: 'cifra_em_imagem', chords: [] };
  }
  const chords = [];
  lines.forEach((line) => {
    const tokens = line.split(' ').filter(Boolean);
    if (!tokens.length || tokens.length > 24) return;
    const parsed = tokens.map((t) => parseChordToken(t.replace(/[|,:;]$/g, '')));
    const valid = parsed.filter(Boolean);
    const strong = valid.filter((c) => c.token.length > 1 || c.bass !== c.root);
    const ratio = valid.length / tokens.length;
    const isChordLine = (ratio >= 0.7 && valid.length >= 2)
      || (ratio === 1 && strong.length >= 1 && tokens.length <= 8);
    if (isChordLine) chords.push(...valid);
  });
  if (chords.length < 4) {
    return {
      available: false,
      reason: hasImage && textLen < 200 ? 'cifra_em_imagem' : 'poucos_acordes',
      chords
    };
  }
  return { available: true, reason: '', chords };
}

function nearestMidi(pc, around) {
  let best = null;
  for (let midi = 36; midi <= 84; midi += 1) {
    if (midi % 12 !== pc) continue;
    if (best === null || Math.abs(midi - around) < Math.abs(best - around)) best = midi;
  }
  return best;
}

const KEY_NAMES = ['Dó', 'Ré♭', 'Ré', 'Mi♭', 'Mi', 'Fá', 'Fá♯', 'Sol', 'Lá♭', 'Lá', 'Si♭', 'Si'];

/**
 * Converte a sequência de acordes em esquema v2 tocável:
 * 1 compasso por acorde, baixo na oitava 2–3 respeitando a
 * inversão, vozes internas com condução mínima (nota comum fica,
 * demais movem o mínimo), melodia = topo do acorde.
 */
export function chordsToHarpaScoreV2(chords, {
  numero = 0,
  compasso = '4/4',
  andamento = 78
} = {}) {
  const list = Array.isArray(chords) ? chords.filter(Boolean) : [];
  if (list.length < 4) return null;
  const beats = compasso === '3/4' ? 3 : compasso === '6/8' ? 3 : 4;
  // Tonalidade provável: raiz mais frequente (primeiro acorde pesa).
  const counts = new Map();
  list.forEach((c, i) => counts.set(c.root, (counts.get(c.root) || 0) + (i === 0 ? 2 : 1)));
  const keyPc = [...counts.entries()].sort((a, b) => b[1] - a[1])[0][0];

  let prevVoices = null; // [tenor, contralto, soprano]
  const compassos = list.map((chord, idx) => {
    const bassMidi = nearestMidi(chord.bass, 43);
    const pcs = chord.intervals.map((i) => (chord.root + i) % 12);
    // Três vozes internas a partir das classes do acorde.
    const targets = prevVoices || [55, 60, 64];
    const voices = targets.map((around, vi) => {
      const pc = pcs[Math.min(vi, pcs.length - 1)];
      return nearestMidi(pc, around);
    }).sort((a, b) => a - b);
    // Evita cruzamento/uníssono repetido quando há classe sobrando.
    for (let i = 1; i < voices.length; i += 1) {
      if (voices[i] <= voices[i - 1]) voices[i] = voices[i - 1] + (pcs.includes((voices[i - 1] + 4) % 12) ? 4 : 3);
    }
    prevVoices = voices;
    const note = (midi) => ({ midi, dur: beats });
    return {
      n: idx + 1,
      secao: 'estrofe',
      acorde: chord.token,
      s: [note(voices[2])],
      a: [note(voices[1])],
      t: [note(voices[0])],
      b: [note(bassMidi)]
    };
  });

  return {
    v: 2,
    numero: Number(numero) || 0,
    andamento: Math.max(40, Math.min(160, Number(andamento) || 78)),
    compasso,
    tonalidade: `${KEY_NAMES[keyPc]} maior (inferida das cifras)`,
    armadura: '',
    anacruseBatidas: 0,
    compassos,
    sistemas: [],
    origem: 'cifra',
    fonte: 'acompanhamento gerado das cifras do arquivo (offline)',
    criadoEm: new Date().toISOString(),
    validacao: {
      status: 'avisos',
      compassosTotal: compassos.length,
      compassosComAviso: 0,
      avisos: ['Acompanhamento harmônico das cifras: não é a melodia da partitura.']
    }
  };
}

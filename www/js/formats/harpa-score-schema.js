/**
 * Harpa Cristã — esquema v2 por compasso + validador + cache
 * IndexedDB (item H1 do plano docs/plano-harpa-partitura.md,
 * Antigravity, executado 19/12/2026).
 *
 * Por que por compasso: no formato v1 ({midi, inicio, duracao} plano)
 * um erro de meia batida no compasso 2 desalinhava todos os seguintes.
 * No v2 cada compasso reinicia no seu tempo teórico exato ao achatar
 * para a linha do tempo (flattenScoreToEvents).
 *
 * Nenhum conteúdo da Harpa mora neste arquivo: só código. As notas de
 * cada hino ficam no aparelho (IndexedDB/módulo baixável do Fabio).
 */

const NOTE_NAMES_PT = ['Dó', 'Dó♯', 'Ré', 'Ré♯', 'Mi', 'Fá', 'Fá♯', 'Sol', 'Sol♯', 'Lá', 'Lá♯', 'Si'];
const LETTER_SEMITONE = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
export const HARPA_VOICES = ['s', 'a', 't', 'b'];
export const HARPA_VOICE_LABELS = { s: 'Melodia', a: 'Contralto', t: 'Tenor', b: 'Baixo' };

/** "G4"/"Bb3"/"F#4"/"R" ou número MIDI → MIDI (0 = pausa, null = inválido). */
export function parseNoteToken(tok) {
  if (typeof tok === 'number') {
    const m = Math.round(tok);
    return (m === 0 || (m >= 21 && m <= 108)) ? m : null;
  }
  const s = String(tok || '').trim();
  if (!s) return null;
  if (/^(r|rest|pausa)$/i.test(s)) return 0;
  if (/^\d{1,3}$/.test(s)) return parseNoteToken(Number(s));
  const m = /^([A-Ga-g])(#|b|♯|♭)?(-?\d)$/.exec(s);
  if (!m) return null;
  let semi = LETTER_SEMITONE[m[1].toUpperCase()];
  if (m[2] === '#' || m[2] === '♯') semi += 1;
  if (m[2] === 'b' || m[2] === '♭') semi -= 1;
  const midi = (Number(m[3]) + 1) * 12 + semi;
  return (midi >= 21 && midi <= 108) ? midi : null;
}

/** 67 → "Sol4"; 66 → "Fá♯4"; 0 → "Pausa". */
export function midiToPtName(midi) {
  const m = Math.round(Number(midi));
  if (!m) return 'Pausa';
  if (!Number.isFinite(m) || m < 21 || m > 108) return '—';
  return `${NOTE_NAMES_PT[m % 12]}${Math.floor(m / 12) - 1}`;
}

/** Fórmula de compasso → batidas em semínimas por compasso. */
export function beatsPerMeasure(compasso) {
  const m = /^(\d{1,2})\s*\/\s*(2|4|8|16)$/.exec(String(compasso || '').trim());
  const numerator = m ? Number(m[1]) : 4;
  const denominator = m ? Number(m[2]) : 4;
  const beats = numerator * (4 / denominator);
  return { beats, beatUnit: 4 / denominator, numerator, denominator };
}

function clampDur(dur) {
  const d = Number(dur);
  if (!Number.isFinite(d) || d <= 0 || d > 16) return null;
  return Math.round(d * 48) / 48;
}

function normalizeVoiceList(list) {
  const out = [];
  if (!Array.isArray(list)) return out;
  for (const item of list) {
    let midi = null;
    let dur = null;
    if (Array.isArray(item)) {
      midi = parseNoteToken(item[0]);
      dur = clampDur(item[1]);
    } else if (item && typeof item === 'object') {
      midi = parseNoteToken(item.midi !== undefined ? item.midi : item.nota);
      dur = clampDur(item.dur !== undefined ? item.dur : item.duracao);
    }
    if (midi === null || dur === null) continue;
    out.push({ midi, dur });
    if (out.length >= 128) break;
  }
  return out;
}

function emptyBar(n, secao) {
  return { n, secao: secao === 'coro' ? 'coro' : 'estrofe', s: [], a: [], t: [], b: [] };
}

/**
 * Converte v1 legado ({notas:[{midi,inicio,duracao,voz}]}) para v2,
 * fatiando pelos limites teóricos de compasso. Nota que cruza o
 * limite é cortada em duas (ligadura implícita) para o compasso
 * seguinte nunca herdar o erro.
 */
function convertV1(raw, numero) {
  const compasso = String(raw.compasso || '4/4').slice(0, 12);
  const { beats } = beatsPerMeasure(compasso);
  const notas = (Array.isArray(raw.notas) ? raw.notas : [])
    .filter((n) => n && Number.isFinite(Number(n.inicio)))
    .sort((a, b) => Number(a.inicio) - Number(b.inicio));
  const total = notas.reduce((mx, n) => Math.max(mx, Number(n.inicio) + (Number(n.duracao) || 0)), 0);
  const barCount = Math.min(256, Math.max(1, Math.ceil(total / beats)));
  const compassos = [];
  for (let i = 0; i < barCount; i += 1) compassos.push(emptyBar(i + 1, 'estrofe'));
  for (const nota of notas) {
    const midi = parseNoteToken(nota.midi);
    if (midi === null || midi === 0) continue;
    let inicio = Math.max(0, Number(nota.inicio) || 0);
    let restante = clampDur(nota.duracao) || 1;
    const voz = nota.voz === 'baixo' ? 'b' : 's';
    let guard = 0;
    while (restante > 0.001 && guard < 8) {
      guard += 1;
      const barIndex = Math.floor(inicio / beats);
      if (barIndex >= compassos.length) break;
      const dentro = inicio - barIndex * beats;
      const cabe = Math.min(restante, beats - dentro);
      if (cabe > 0.001) compassos[barIndex][voz].push({ midi, dur: Math.round(cabe * 48) / 48 });
      inicio += cabe;
      restante -= cabe;
    }
  }
  // Ordena cada voz dentro do compasso pela ordem de chegada já é a
  // cronológica; compassos vazios no fim saem.
  while (compassos.length > 1 && HARPA_VOICES.every((v) => !compassos[compassos.length - 1][v].length)) {
    compassos.pop();
  }
  return {
    v: 2,
    numero,
    andamento: Math.max(36, Math.min(200, Math.round(Number(raw.andamento)) || 72)),
    compasso,
    tonalidade: String(raw.tonalidade || '').slice(0, 12),
    armadura: String(raw.armadura || '').slice(0, 60),
    anacruseBatidas: 0,
    sistemas: [],
    compassos,
    origem: raw.origem || 'ia_v1',
    fonte: String(raw.fonte || 'leitura anterior guardada no aparelho').slice(0, 160),
    criadoEm: String(raw.criadoEm || new Date().toISOString())
  };
}

/**
 * Normaliza qualquer entrada (v2 compacto, v2 completo ou v1 legado)
 * para HarpaScoreV2. Devolve null se não houver melodia utilizável.
 */
export function normalizeHarpaScoreV2(raw, numero) {
  if (!raw || typeof raw !== 'object') return null;
  const n = Number(numero) || Number(raw.numero) || 0;
  let score;
  if (Array.isArray(raw.compassos) && raw.compassos.length) {
    const compassos = raw.compassos.slice(0, 256).map((bar, i) => {
      const b = bar && typeof bar === 'object' ? bar : {};
      const out = emptyBar(
        Number.isFinite(Number(b.n)) ? Number(b.n) : i + 1,
        b.secao
      );
      if (b.acorde) out.acorde = String(b.acorde).slice(0, 24);
      for (const v of HARPA_VOICES) out[v] = normalizeVoiceList(b[v]);
      return out;
    });
    score = {
      v: 2,
      numero: n,
      andamento: Math.max(36, Math.min(200, Math.round(Number(raw.andamento)) || 72)),
      compasso: String(raw.compasso || '4/4').slice(0, 12),
      tonalidade: String(raw.tonalidade || '').slice(0, 12),
      armadura: String(raw.armadura || '').slice(0, 60),
      anacruseBatidas: Math.max(0, Math.min(8, Number(raw.anacruseBatidas) || 0)),
      sistemas: (Array.isArray(raw.sistemas) ? raw.sistemas : []).slice(0, 64).map((s) => ({
        imgIndex: Math.max(0, Number(s && s.imgIndex) || 0),
        y0: Math.max(0, Math.min(1, Number(s && s.y0) || 0)),
        y1: Math.max(0, Math.min(1, Number(s && s.y1) || 0)),
        compassoInicio: Number(s && s.compassoInicio) || 0,
        compassoFim: Number(s && s.compassoFim) || 0
      })).filter((s) => s.y1 > s.y0),
      compassos,
      origem: String(raw.origem || 'ia_sistema').slice(0, 24),
      fonte: String(raw.fonte || '').slice(0, 160),
      criadoEm: String(raw.criadoEm || new Date().toISOString())
    };
  } else if (Array.isArray(raw.notas) && raw.notas.length) {
    score = convertV1(raw, n);
  } else {
    return null;
  }
  const melodyNotes = score.compassos.reduce(
    (acc, bar) => acc + bar.s.filter((x) => x.midi > 0).length, 0
  );
  if (melodyNotes < 4) return null;
  score.validacao = validateHarpaScore(score);
  return score;
}

/**
 * Achata para a linha do tempo reiniciando o relógio em cada
 * compasso: compasso 2 começa no tempo teórico mesmo se o compasso 1
 * somou 3,5 batidas em 4/4.
 */
export function flattenScoreToEvents(scoreV2) {
  const score = scoreV2 && Array.isArray(scoreV2.compassos) ? scoreV2 : null;
  const events = [];
  const barOffsets = new Map();
  if (!score) return { events, totalBeats: 0, barOffsets, coroStartBar: null };
  const { beats } = beatsPerMeasure(score.compasso);
  const anacruse = Math.max(0, Number(score.anacruseBatidas) || 0);
  let coroStartBar = null;
  score.compassos.forEach((bar, idx) => {
    // Compasso 0 é a anacruse (dura anacruseBatidas); os cheios
    // seguintes começam em anacruse + (posição entre os cheios)*beats.
    const cheiosAntes = score.compassos.slice(0, idx).filter((b) => b.n >= 1).length;
    const start = bar.n === 0 ? 0 : anacruse + cheiosAntes * beats;
    const durBar = bar.n === 0 ? (anacruse || beats) : beats;
    barOffsets.set(bar.n, { start, end: start + durBar, secao: bar.secao, index: idx });
    if (bar.secao === 'coro' && coroStartBar === null) coroStartBar = bar.n;
    const sistemaIndex = (score.sistemas || []).findIndex(
      (s) => bar.n >= s.compassoInicio && bar.n <= s.compassoFim
    );
    for (const voz of HARPA_VOICES) {
      let cursor = start;
      for (const nota of bar[voz] || []) {
        if (nota.midi > 0) {
          events.push({
            midi: nota.midi,
            inicio: Math.round(cursor * 48) / 48,
            duracao: nota.dur,
            voz,
            compassoN: bar.n,
            secao: bar.secao,
            sistemaIndex
          });
        }
        cursor += nota.dur;
      }
    }
  });
  const totalBeats = score.compassos.length
    ? Math.max(...Array.from(barOffsets.values()).map((o) => o.end))
    : 0;
  events.sort((a, b) => a.inicio - b.inicio || b.midi - a.midi);
  return { events, totalBeats, barOffsets, coroStartBar };
}

/* ---------------- Validador musical ---------------- */

const KEY_ROOT = {
  C: 0, G: 7, D: 2, A: 9, E: 4, B: 11, 'F#': 6, F: 5, Bb: 10, Eb: 3,
  Ab: 8, Db: 1, Am: 9, Em: 4, Bm: 11, Dm: 2, Gm: 7, Cm: 0, Fm: 5
};

function scalePitchClasses(tonalidade) {
  const key = String(tonalidade || '').trim();
  if (!(key in KEY_ROOT)) return null;
  const root = KEY_ROOT[key];
  const minor = /m$/.test(key);
  const steps = minor ? [0, 2, 3, 5, 7, 8, 10] : [0, 2, 4, 5, 7, 9, 11];
  return new Set(steps.map((s) => (root + s) % 12));
}

function countSyllablesPt(text) {
  return String(text || '')
    .toLowerCase()
    .split(/[^a-zà-ÿ]+/)
    .filter(Boolean)
    .reduce((acc, word) => {
      const groups = word.match(/[aeiouáéíóúâêôãõàü]+/g);
      return acc + Math.max(1, groups ? groups.length : 1);
    }, 0);
}

/**
 * Verificação automática (Modelo/Inferência, nunca verdade absoluta):
 * ritmo por compasso, escala/saltos, sílabas da 1.ª estrofe e baixo ×
 * cifra. Nunca altera nota — só avisa.
 */
export function validateHarpaScore(scoreV2, { letraBlocos = null, cifraAcordes = null } = {}) {
  const avisos = [];
  const comAviso = new Set();
  const compassos = scoreV2 && Array.isArray(scoreV2.compassos) ? scoreV2.compassos : [];
  const { beats } = beatsPerMeasure(scoreV2 && scoreV2.compasso);
  const anacruse = Math.max(0, Number(scoreV2 && scoreV2.anacruseBatidas) || 0);

  compassos.forEach((bar, idx) => {
    const isLast = idx === compassos.length - 1;
    for (const voz of ['s', 'b']) {
      const list = bar[voz] || [];
      if (!list.length) continue;
      const soma = list.reduce((acc, x) => acc + x.dur, 0);
      const esperado = bar.n === 0 ? anacruse : beats;
      if (!esperado) continue;
      // Último compasso complementar à anacruse pode somar menos.
      const complementar = isLast && anacruse > 0 && Math.abs(soma - (beats - anacruse)) <= 0.05;
      if (!complementar && Math.abs(soma - esperado) > 0.05) {
        comAviso.add(bar.n);
        avisos.push(
          `Compasso ${bar.n} (${HARPA_VOICE_LABELS[voz].toLowerCase()}) soma ` +
          `${soma.toFixed(1).replace('.', ',')} batidas em ${scoreV2.compasso} ` +
          `(esperado ${String(esperado).replace('.', ',')}).`
        );
      }
    }
    const melodia = (bar.s || []).filter((x) => x.midi > 0);
    for (let i = 1; i < melodia.length; i += 1) {
      if (Math.abs(melodia[i].midi - melodia[i - 1].midi) > 14) {
        comAviso.add(bar.n);
        avisos.push(`Compasso ${bar.n}: salto melódico maior que uma oitava — confira a leitura.`);
        break;
      }
    }
  });

  const scale = scalePitchClasses(scoreV2 && scoreV2.tonalidade);
  if (scale) {
    const melodia = compassos.flatMap((bar) => (bar.s || []).filter((x) => x.midi > 0));
    if (melodia.length >= 8) {
      const fora = melodia.filter((x) => !scale.has(x.midi % 12)).length;
      if (fora / melodia.length > 0.3) {
        avisos.push(
          `Muitas notas da melodia (${fora} de ${melodia.length}) estão fora da escala de ` +
          `${scoreV2.tonalidade} — a armadura ou a leitura podem estar erradas.`
        );
      }
    }
  }

  if (Array.isArray(letraBlocos) && letraBlocos.length) {
    const primeira = letraBlocos.find((b) => b && b.tipo !== 'coro') || letraBlocos[0];
    const silabas = countSyllablesPt((primeira.linhas || []).join(' '));
    const notasEstrofe = compassos
      .filter((bar) => bar.secao !== 'coro')
      .reduce((acc, bar) => acc + (bar.s || []).filter((x) => x.midi > 0).length, 0);
    if (silabas >= 8 && notasEstrofe > 0
      && Math.abs(notasEstrofe - silabas) / silabas > 0.35) {
      avisos.push(
        `A melodia lida tem ${notasEstrofe} notas na estrofe frente a cerca de ` +
        `${silabas} sílabas da 1.ª estrofe — confira se faltou ou sobrou um sistema.`
      );
    }
  }

  if (Array.isArray(cifraAcordes) && cifraAcordes.length) {
    cifraAcordes.forEach((acorde, i) => {
      const bar = compassos[i];
      if (!bar || !acorde) return;
      const rootTok = /^([A-G][#b]?)/.exec(String(acorde).trim());
      const baixo = (bar.b || []).find((x) => x.midi > 0);
      if (!rootTok || !baixo) return;
      const rootMidi = parseNoteToken(`${rootTok[1]}3`);
      if (rootMidi !== null && rootMidi % 12 !== baixo.midi % 12) {
        avisos.push(
          `Compasso ${bar.n}: o baixo lido (${midiToPtName(baixo.midi)}) não bate ` +
          `com a cifra (${acorde}).`
        );
      }
    });
  }

  return {
    status: avisos.length ? 'avisos' : 'ok',
    compassosTotal: compassos.length,
    compassosComAviso: Array.from(comAviso).sort((a, b) => a - b),
    avisos: avisos.slice(0, 24)
  };
}

/* ---------------- Cache IndexedDB + migração v1 ---------------- */

const DB_NAME = 'gobible_harpa_scores_v2';
const STORE = 'scores';
const LEGACY_KEY = 'gobible_harpa_notas_v1';
let dbPromise = null;

function openDb() {
  if (typeof indexedDB === 'undefined') return Promise.reject(new Error('sem IndexedDB'));
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains(STORE)) {
          req.result.createObjectStore(STORE, { keyPath: 'numero' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  return dbPromise;
}

function idbRequest(makeRequest) {
  return openDb().then((db) => new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    const req = makeRequest(tx.objectStore(STORE));
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  }));
}

export async function getStoredHarpaScore(numero) {
  const n = Number(numero) || 0;
  try {
    const found = await idbRequest((store) => store.get(n));
    if (found) return normalizeHarpaScoreV2(found, n);
  } catch (err) { /* cai para a migração legada */ }
  // Migração silenciosa única do cache v1 (localStorage).
  try {
    const raw = window.localStorage.getItem(LEGACY_KEY);
    const cache = raw ? JSON.parse(raw) : {};
    const entry = cache && cache[String(n)];
    if (entry && Array.isArray(entry.notas) && entry.notas.length) {
      const score = normalizeHarpaScoreV2({ ...entry, origem: 'ia_v1' }, n);
      if (score) {
        // Só considera migrado depois de gravar; o legado fica como
        // reserva enquanto a gravação não confirmar.
        await saveStoredHarpaScore(n, score).catch(() => {});
        return score;
      }
    }
  } catch (err) { /* sem legado legível */ }
  return null;
}

export async function saveStoredHarpaScore(numero, scoreV2) {
  const n = Number(numero) || 0;
  const score = normalizeHarpaScoreV2(scoreV2, n);
  if (!score) throw new Error('Notas insuficientes para guardar.');
  await idbRequest((store) => store.put(score));
  return score;
}

export async function deleteStoredHarpaScore(numero) {
  const n = Number(numero) || 0;
  await idbRequest((store) => store.delete(n)).catch(() => {});
  try {
    const raw = window.localStorage.getItem(LEGACY_KEY);
    if (raw) {
      const cache = JSON.parse(raw);
      if (cache && cache[String(n)]) {
        delete cache[String(n)];
        window.localStorage.setItem(LEGACY_KEY, JSON.stringify(cache));
      }
    }
  } catch (err) { /* legado já limpo */ }
}

export async function listStoredHarpaNumbers() {
  try {
    const keys = await idbRequest((store) => store.getAllKeys());
    return (Array.isArray(keys) ? keys : []).map(Number).filter((n) => n > 0);
  } catch (err) {
    return [];
  }
}

/**
 * Viagem e Alcance (Itens 34+35, única fusão autorizada) e base do
 * Campo de Visão (Item 41) — 19/12/2026.
 *
 * Lê o módulo ElevacaoBiblica.ebapp (grade SRTM real amostrada a cada
 * 0,01° ≈ 1,1 km + lugares identificados/debatidos). Rotas por A*
 * sobre a grade com velocidade de Tobler (inclinação) e custo de mar;
 * isócronas por Dijkstra — faixas irregulares por custo de terreno,
 * nunca círculos. Barco só em água; inverno = mare clausum declarado.
 *
 * Selos: distância/referência = Fato; rota/paradas = Inferência
 * (Lucas não descreve a rota Nazaré→Belém); duração/alcance = Modelo
 * com premissas editáveis na tela.
 */
import { loadEbAppJson, ebappMissingMessage } from './ebapp.js';

let cache = null;

export async function loadElevationData() {
  if (cache) return cache;
  try {
    cache = await loadEbAppJson('elevacao-biblica', 'dados');
  } catch (err) {
    throw new Error(ebappMissingMessage('elevacao-biblica'));
  }
  return cache;
}

export function gridCell(data, lat, lng) {
  const g = data.grade;
  const row = Math.round((g.latMax - lat) / g.passo);
  const col = Math.round((lng - g.lngMin) / g.passo);
  return {
    row: Math.max(0, Math.min(g.linhas - 1, row)),
    col: Math.max(0, Math.min(g.colunas - 1, col))
  };
}

export function cellLatLng(data, row, col) {
  const g = data.grade;
  return { lat: g.latMax - row * g.passo, lng: g.lngMin + col * g.passo };
}

export function elevationAt(data, lat, lng) {
  const { row, col } = gridCell(data, lat, lng);
  const value = data.grade.elevacoes[row][col];
  return value === null || value === undefined ? null : value;
}

/** Água: abaixo do nível do mar fora das depressões secas conhecidas
 *  (Mar Morto/vale do Jordão/Arabá ficam a leste de 35,35° e abaixo
 *  de -100 m em terra). Mar Mediterrâneo e lago da Galileia contam. */
export function isWaterCell(data, row, col) {
  const elev = data.grade.elevacoes[row][col];
  if (elev === null || elev === undefined || elev > 0) return false;
  const { lat, lng } = cellLatLng(data, row, col);
  const deadSeaBasin = lng > 35.35 && lat < 32.2;
  if (deadSeaBasin) return false;
  return elev <= 0;
}

function haversineKm(a, b) {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLng = (b.lng - a.lng) * rad;
  const h = Math.sin(dLat / 2) ** 2
    + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function straightKm(a, b) { return haversineKm(a, b); }

/** Velocidade de Tobler (km/h) pela inclinação dh/dx. */
function toblerKmh(slope) {
  return 6 * Math.exp(-3.5 * Math.abs(slope + 0.05));
}

const DIRS = [[-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [-1, 1], [1, -1], [1, 1]];

/**
 * Custo em horas para atravessar de uma célula à vizinha.
 * Terra: Tobler × fator do transporte; água a pé/animal/caravana é
 * barreira forte (contorna); barco só anda em água (e embarca/
 * desembarca na margem com custo fixo). Inverno fecha o mar.
 */
function stepHours(data, from, to, opts) {
  const a = cellLatLng(data, from.row, from.col);
  const b = cellLatLng(data, to.row, to.col);
  const distKm = haversineKm(a, b);
  const elevA = data.grade.elevacoes[from.row][from.col] ?? 0;
  const elevB = data.grade.elevacoes[to.row][to.col] ?? 0;
  const waterA = isWaterCell(data, from.row, from.col);
  const waterB = isWaterCell(data, to.row, to.col);
  const transport = (data.transportes || {})[opts.transporte] || { fator: 1 };
  if (opts.transporte === 'barco') {
    if (!opts.marAberto && (waterA || waterB)) return Infinity;
    if (waterA && waterB) return distKm / (9 * (transport.fator / 3.2));
    if (waterA !== waterB) return 0.6 + distKm / 4; // embarcar/desembarcar
    return distKm / 2.2; // trecho curto em terra até o porto
  }
  if (waterB) return distKm * 6; // barreira: contorna lago/mar
  const slope = (elevB - elevA) / (distKm * 1000);
  // Tobler puro superestima marcha sustentada com paradas/água/carga:
  // teto prático declarado (Modelo) de ~4 km/h no plano.
  const speed = Math.min(4.2, Math.max(0.6, toblerKmh(slope) * 0.78)) * transport.fator
    * (opts.ritmo || 1) * (opts.carga === 'pesada' ? 0.8 : opts.carga === 'leve' ? 1.08 : 1);
  return distKm / speed;
}

class MinHeap {
  constructor() { this.keys = []; this.values = []; }
  get size() { return this.keys.length; }
  push(key, value) {
    this.keys.push(key); this.values.push(value);
    let i = this.keys.length - 1;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (this.keys[parent] <= this.keys[i]) break;
      [this.keys[parent], this.keys[i]] = [this.keys[i], this.keys[parent]];
      [this.values[parent], this.values[i]] = [this.values[i], this.values[parent]];
      i = parent;
    }
  }
  pop() {
    const topKey = this.keys[0]; const topValue = this.values[0];
    const lastKey = this.keys.pop(); const lastValue = this.values.pop();
    if (this.keys.length) {
      this.keys[0] = lastKey; this.values[0] = lastValue;
      let i = 0;
      for (;;) {
        const left = i * 2 + 1; const right = left + 1;
        let smallest = i;
        if (left < this.keys.length && this.keys[left] < this.keys[smallest]) smallest = left;
        if (right < this.keys.length && this.keys[right] < this.keys[smallest]) smallest = right;
        if (smallest === i) break;
        [this.keys[smallest], this.keys[i]] = [this.keys[i], this.keys[smallest]];
        [this.values[smallest], this.values[i]] = [this.values[i], this.values[smallest]];
        i = smallest;
      }
    }
    return [topKey, topValue];
  }
}

/**
 * Rota dia a dia entre dois lugares da grade. Devolve caminho
 * (células), distância, ganho de elevação, horas de marcha e etapas
 * diárias pela janela de luz/ritmo escolhidos.
 */
export function planRoute(data, origem, destino, opts = {}) {
  const options = { transporte: 'pe', marAberto: true, ritmo: 1, carga: 'normal', horasDia: 7, ...opts };
  if (options.transporte === 'barco' && !options.marAberto) {
    return { bloqueado: 'mare-clausum', points: [], etapas: [] };
  }
  const start = gridCell(data, origem.lat, origem.lng);
  const goal = gridCell(data, destino.lat, destino.lng);
  const { linhas, colunas } = data.grade;
  const index = (r, c) => r * colunas + c;
  const dist = new Float64Array(linhas * colunas).fill(Infinity);
  const prev = new Int32Array(linhas * colunas).fill(-1);
  const heap = new MinHeap();
  dist[index(start.row, start.col)] = 0;
  heap.push(0, index(start.row, start.col));
  const goalIdx = index(goal.row, goal.col);
  const heuristic = (r, c) => haversineKm(cellLatLng(data, r, c), destino) / 6;
  let guard = 0;
  while (heap.size && guard < 400000) {
    guard += 1;
    const [, current] = heap.pop();
    if (current === goalIdx) break;
    const row = Math.floor(current / colunas);
    const col = current % colunas;
    for (const [dr, dc] of DIRS) {
      const nr = row + dr; const nc = col + dc;
      if (nr < 0 || nc < 0 || nr >= linhas || nc >= colunas) continue;
      const step = stepHours(data, { row, col }, { row: nr, col: nc }, options);
      if (!Number.isFinite(step)) continue;
      const next = dist[current] + step;
      const nIdx = index(nr, nc);
      if (next < dist[nIdx]) {
        dist[nIdx] = next;
        prev[nIdx] = current;
        heap.push(next + heuristic(nr, nc), nIdx);
      }
    }
  }
  if (!Number.isFinite(dist[goalIdx])) return null;
  const cells = [];
  for (let at = goalIdx; at !== -1; at = prev[at]) {
    cells.push({ row: Math.floor(at / colunas), col: at % colunas });
  }
  cells.reverse();
  let distanceKm = 0; let gainM = 0; let lossM = 0;
  const points = cells.map((cell, i) => {
    const ll = cellLatLng(data, cell.row, cell.col);
    const elev = data.grade.elevacoes[cell.row][cell.col] ?? 0;
    if (i > 0) {
      const before = cells[i - 1];
      distanceKm += haversineKm(cellLatLng(data, before.row, before.col), ll);
      const delta = elev - (data.grade.elevacoes[before.row][before.col] ?? 0);
      if (delta > 0) gainM += delta; else lossM -= delta;
    }
    return { ...ll, elev, km: distanceKm };
  });
  // A grade de 1,1 km suaviza curvas: estradas e trilhas serpenteiam.
  // Fator de sinuosidade declarado (Modelo) sobre a distância.
  distanceKm *= 1.25;
  points.forEach((p) => { p.km *= 1.25; });
  const hours = dist[goalIdx];
  const daysExact = hours / Math.max(2, options.horasDia);
  const etapas = [];
  const totalDays = Math.max(1, Math.ceil(daysExact));
  for (let day = 1; day <= totalDays; day += 1) {
    const frac = Math.min(1, day / daysExact);
    const targetKm = distanceKm * frac;
    const stop = points.reduce((best, p) => (Math.abs(p.km - targetKm) < Math.abs(best.km - targetKm) ? p : best), points[0]);
    const startKm = day === 1 ? 0 : etapas[day - 2].fimKm;
    etapas.push({
      dia: day, inicioKm: startKm, fimKm: day === totalDays ? distanceKm : stop.km,
      km: (day === totalDays ? distanceKm : stop.km) - startKm,
      parada: day === totalDays ? destino : stop,
      elevacaoParada: day === totalDays ? elevationAt(data, destino.lat, destino.lng) : stop.elev
    });
  }
  return {
    points, distanceKm, gainM, lossM, hours, daysExact,
    daysMin: Math.max(1, Math.round(daysExact - 0.5)),
    daysMax: Math.max(1, Math.round(daysExact + 0.7)),
    etapas,
    straightKm: haversineKm(origem, destino)
  };
}

/**
 * Isócrona: Dijkstra até o orçamento de horas de marcha; devolve as
 * células alcançáveis com o tempo — faixa irregular por terreno.
 */
export function planIsochrone(data, origem, opts = {}) {
  const options = { transporte: 'pe', marAberto: true, ritmo: 1, carga: 'normal', horas: 8, ...opts };
  if (options.transporte === 'barco' && !options.marAberto) {
    return { cells: [], maxKm: 0, lugaresAlcancados: [], bloqueado: 'mare-clausum' };
  }
  const start = gridCell(data, origem.lat, origem.lng);
  const { linhas, colunas } = data.grade;
  const index = (r, c) => r * colunas + c;
  const dist = new Float64Array(linhas * colunas).fill(Infinity);
  const heap = new MinHeap();
  dist[index(start.row, start.col)] = 0;
  heap.push(0, index(start.row, start.col));
  let guard = 0;
  while (heap.size && guard < 400000) {
    guard += 1;
    const [cost, current] = heap.pop();
    if (cost > dist[current] || cost > options.horas) continue;
    const row = Math.floor(current / colunas);
    const col = current % colunas;
    for (const [dr, dc] of DIRS) {
      const nr = row + dr; const nc = col + dc;
      if (nr < 0 || nc < 0 || nr >= linhas || nc >= colunas) continue;
      const step = stepHours(data, { row, col }, { row: nr, col: nc }, options);
      if (!Number.isFinite(step)) continue;
      const next = cost + step;
      const nIdx = index(nr, nc);
      if (next < dist[nIdx] && next <= options.horas) {
        dist[nIdx] = next;
        heap.push(next, nIdx);
      }
    }
  }
  const cells = [];
  let maxKm = 0;
  for (let r = 0; r < linhas; r += 1) {
    for (let c = 0; c < colunas; c += 1) {
      const cost = dist[index(r, c)];
      if (!Number.isFinite(cost)) continue;
      const ll = cellLatLng(data, r, c);
      maxKm = Math.max(maxKm, haversineKm(origem, ll));
      cells.push({ row: r, col: c, horas: cost, ...ll });
    }
  }
  const lugaresAlcancados = (data.lugares || []).filter((place) => {
    const cell = gridCell(data, place.lat, place.lng);
    return Number.isFinite(dist[index(cell.row, cell.col)]);
  });
  return { cells, maxKm, lugaresAlcancados };
}

/** Perfil altimétrico entre dois pontos (amostras da grade). */
export function elevationProfile(data, a, b, samples = 90) {
  const out = [];
  for (let i = 0; i <= samples; i += 1) {
    const frac = i / samples;
    const lat = a.lat + (b.lat - a.lat) * frac;
    const lng = a.lng + (b.lng - a.lng) * frac;
    out.push({
      frac, lat, lng,
      km: haversineKm(a, { lat, lng }),
      elev: elevationAt(data, lat, lng)
    });
  }
  return out;
}

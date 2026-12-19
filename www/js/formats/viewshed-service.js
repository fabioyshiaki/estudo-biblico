/**
 * Campo de Visão (Item 41, 19/12/2026). Reusa ElevacaoBiblica.
 * 1 ponto: viewshed por raios sobre a grade SRTM (visível × oculto).
 * 2 pontos: perfil altimétrico + linha de visão, nomeando a elevação
 * que bloqueia. Vegetação, névoa e muralhas antigas fora do cálculo
 * (declarado na tela). Selos: Modelo / Inferência (sítio debatido).
 */
import { loadElevationData, gridCell, cellLatLng, elevationAt, straightKm }
  from './travel-isochrone-service.js';

export { loadElevationData, elevationAt, straightKm };

/**
 * Viewshed: para cada célula num raio, amostra a linha até o
 * observador e compara o ângulo. Grade de 1,1 km: leitura de
 * paisagem, não de rua.
 */
export function computeViewshed(data, origem, { alturaObservadorM = 2, raioKm = 25 } = {}) {
  const g = data.grade;
  const obs = gridCell(data, origem.lat, origem.lng);
  const obsElev = (g.elevacoes[obs.row][obs.col] ?? 0) + alturaObservadorM;
  const cellKm = 1.11;
  const radiusCells = Math.ceil(raioKm / cellKm);
  const visible = [];
  const hidden = [];
  for (let r = Math.max(0, obs.row - radiusCells); r <= Math.min(g.linhas - 1, obs.row + radiusCells); r += 1) {
    for (let c = Math.max(0, obs.col - radiusCells); c <= Math.min(g.colunas - 1, obs.col + radiusCells); c += 1) {
      const dr = r - obs.row; const dc = c - obs.col;
      const distCells = Math.hypot(dr, dc);
      if (distCells > radiusCells || distCells === 0) continue;
      const targetElev = g.elevacoes[r][c];
      if (targetElev === null || targetElev === undefined) continue;
      // Ângulo de elevação: a célula aparece se o ângulo até ela
      // supera o maior ângulo do terreno no caminho (linha do céu).
      const targetAngle = Math.atan2(targetElev + 2 - obsElev, distCells * cellKm * 1000);
      const steps = Math.max(2, Math.ceil(distCells * 2));
      let blocked = false;
      for (let i = 1; i < steps; i += 1) {
        const frac = i / steps;
        const sr = Math.round(obs.row + dr * frac);
        const sc = Math.round(obs.col + dc * frac);
        if (sr === r && sc === c) continue;
        const midElev = g.elevacoes[sr][sc];
        if (midElev === null || midElev === undefined) continue;
        const midAngle = Math.atan2(midElev - obsElev, distCells * frac * cellKm * 1000);
        if (midAngle > targetAngle + 0.0005) { blocked = true; break; }
      }
      const ll = cellLatLng(data, r, c);
      (blocked ? hidden : visible).push({ row: r, col: c, ...ll, elev: targetElev });
    }
  }
  const lugaresVisiveis = (data.lugares || []).filter((place) => {
    const cell = gridCell(data, place.lat, place.lng);
    return visible.some((v) => v.row === cell.row && v.col === cell.col);
  });
  return { visible, hidden, lugaresVisiveis, obsElev };
}

/** Linha de visão entre dois pontos com o bloqueio identificado. */
export function lineOfSight(data, a, b, { alturaA = 2, alturaB = 2 } = {}) {
  const elevA = (elevationAt(data, a.lat, a.lng) ?? 0) + alturaA;
  const elevB = (elevationAt(data, b.lat, b.lng) ?? 0) + alturaB;
  const samples = 120;
  let blocker = null;
  const profile = [];
  for (let i = 0; i <= samples; i += 1) {
    const frac = i / samples;
    const lat = a.lat + (b.lat - a.lat) * frac;
    const lng = a.lng + (b.lng - a.lng) * frac;
    const elev = elevationAt(data, lat, lng);
    const lineElev = elevA + (elevB - elevA) * frac;
    profile.push({ frac, lat, lng, elev, lineElev, km: straightKm(a, { lat, lng }) });
    if (i > 0 && i < samples && elev !== null && elev > lineElev + 2) {
      if (!blocker || elev - lineElev > blocker.excessoM) {
        blocker = { lat, lng, elev, lineElev, excessoM: elev - lineElev, km: profile[i].km };
      }
    }
  }
  return {
    visible: !blocker, blocker, profile,
    distanceKm: straightKm(a, b), elevA, elevB
  };
}

/**
 * Harpa Cristã — fatiador local de sistemas da partitura (item H3 do
 * plano docs/plano-harpa-partitura.md, Antigravity, 19/12/2026).
 *
 * 100% local (Canvas2D, zero dependência): limpa o scan e recorta
 * cada sistema (par clave de sol + clave de fá) em alta nitidez
 * antes de qualquer leitura por IA. Faixa recortada tem 2–3× mais
 * pixels por linha de pauta que a página inteira reduzida, que era
 * a causa principal de nota errada e de leitura lenta.
 *
 * Fallback seguro: se não achar ao menos 2 sistemas claros, divide
 * em faixas com sobreposição ou devolve a imagem inteira limpa —
 * nunca lista vazia.
 */

const MAX_SOURCE_WIDTH = 2000;
const MAX_SLICE_WIDTH = 1800;

function loadImage(dataUrl) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Não foi possível abrir a imagem da partitura.'));
    img.src = dataUrl;
  });
}

/**
 * Perfis por linha: fração escura contínua (pauta) e densidade de
 * tinta. Limiar adaptativo simples descarta o cinza claro do
 * vazamento do verso e mantém a tinta da pauta/notas.
 */
function rowProfiles(canvas) {
  const { width, height } = canvas;
  const data = canvas.getContext('2d').getImageData(0, 0, width, height).data;
  const darkRunRatio = new Float32Array(height);
  const inkDensity = new Float32Array(height);
  // Amostra colunas de 2 em 2 para manter o custo baixo no tablet.
  const step = width > 1200 ? 2 : 1;
  const cols = Math.ceil(width / step);
  for (let y = 0; y < height; y += 1) {
    let dark = 0;
    let ink = 0;
    const base = y * width * 4;
    for (let x = 0; x < width; x += step) {
      const i = base + x * 4;
      const lum = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
      if (lum < 150) dark += 1;
      if (lum < 205) ink += 1;
    }
    darkRunRatio[y] = dark / cols;
    inkDensity[y] = ink / cols;
  }
  return { darkRunRatio, inkDensity };
}

/**
 * Acha pautas: grupos de 5 linhas horizontais equidistantes.
 * Linha de pauta = pico fino de darkRunRatio (a linha atravessa
 * quase toda a largura do sistema).
 */
function findStaves(darkRunRatio, height) {
  const lineRows = [];
  for (let y = 1; y < height - 1; y += 1) {
    if (darkRunRatio[y] > 0.42
      && darkRunRatio[y] >= darkRunRatio[y - 1]
      && darkRunRatio[y] >= darkRunRatio[y + 1]) {
      // Mescla picos vizinhos (linha grossa de 2–3 px).
      const last = lineRows[lineRows.length - 1];
      if (last !== undefined && y - last <= 3) {
        if (darkRunRatio[y] > darkRunRatio[last]) lineRows[lineRows.length - 1] = y;
      } else {
        lineRows.push(y);
      }
    }
  }
  const staves = [];
  let i = 0;
  while (i + 4 < lineRows.length) {
    const group = lineRows.slice(i, i + 5);
    const gaps = [1, 2, 3, 4].map((k) => group[k] - group[k - 1]);
    const d = gaps.reduce((a, b) => a + b, 0) / 4;
    const regular = d >= 5 && d <= 30
      && gaps.every((g) => Math.abs(g - d) <= Math.max(2, d * 0.35));
    if (regular) {
      staves.push({ top: group[0], bottom: group[4], spacing: d });
      i += 5;
    } else {
      i += 1;
    }
  }
  return staves;
}

/** Agrupa pautas em sistemas (par sol+fá quando próximos). */
function groupSystems(staves, height) {
  const systems = [];
  let i = 0;
  while (i < staves.length) {
    const first = staves[i];
    const second = staves[i + 1];
    const pairGap = second ? second.top - first.bottom : Infinity;
    const isPair = second && pairGap > 0 && pairGap < first.spacing * 14;
    const last = isPair ? second : first;
    const margin = Math.round(2.6 * first.spacing);
    systems.push({
      y0px: Math.max(0, first.top - margin),
      y1px: Math.min(height, last.bottom + margin),
      spacing: first.spacing
    });
    i += isPair ? 2 : 1;
  }
  // Sem invadir o vizinho: corta no meio do vão entre sistemas.
  for (let k = 0; k + 1 < systems.length; k += 1) {
    if (systems[k].y1px > systems[k + 1].y0px) {
      const mid = Math.round((systems[k].y1px + systems[k + 1].y0px) / 2);
      systems[k].y1px = mid;
      systems[k + 1].y0px = mid;
    }
  }
  return systems.filter((s) => s.y1px - s.y0px >= 24);
}

function cleanAndExport(sourceCanvas, y0, y1) {
  const srcW = sourceCanvas.width;
  const srcH = Math.max(1, y1 - y0);
  const scale = Math.min(1, MAX_SLICE_WIDTH / srcW);
  const out = document.createElement('canvas');
  out.width = Math.max(1, Math.round(srcW * scale));
  out.height = Math.max(1, Math.round(srcH * scale));
  const ctx = out.getContext('2d');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, out.width, out.height);
  ctx.drawImage(sourceCanvas, 0, y0, srcW, srcH, 0, 0, out.width, out.height);
  // Limpeza suave: fundo claro vira branco, tinta escura firma.
  try {
    const imgData = ctx.getImageData(0, 0, out.width, out.height);
    const d = imgData.data;
    for (let i = 0; i < d.length; i += 4) {
      const lum = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
      if (lum > 205) {
        d[i] = 255; d[i + 1] = 255; d[i + 2] = 255;
      } else if (lum < 130) {
        const f = 0.72;
        d[i] = Math.round(d[i] * f);
        d[i + 1] = Math.round(d[i + 1] * f);
        d[i + 2] = Math.round(d[i + 2] * f);
      }
    }
    ctx.putImageData(imgData, 0, 0);
  } catch (err) { /* sem limpeza: faixa original já serve */ }
  const dataUrl = out.toDataURL('image/jpeg', 0.88);
  const m = /^data:(image\/jpeg);base64,(.+)$/.exec(dataUrl);
  if (!m) return null;
  return {
    mimeType: m[1],
    base64: m[2],
    kb: Math.round(m[2].length * 3 / 4 / 1024)
  };
}

async function sliceOneImage(dataUrl, imgIndex, startIndex) {
  const img = await loadImage(dataUrl);
  const scale = Math.min(1, MAX_SOURCE_WIDTH / (img.naturalWidth || MAX_SOURCE_WIDTH));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round((img.naturalWidth || 1) * scale));
  canvas.height = Math.max(1, Math.round((img.naturalHeight || 1) * scale));
  canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);

  const { darkRunRatio } = rowProfiles(canvas);
  const staves = findStaves(darkRunRatio, canvas.height);
  let systems = groupSystems(staves, canvas.height);
  let fallback = false;
  if (systems.length < 2) {
    fallback = true;
    if (canvas.height > canvas.width * 0.9) {
      // Faixas com sobreposição suave de 12%.
      const bands = 3;
      const bandH = canvas.height / bands;
      const overlap = bandH * 0.12;
      systems = Array.from({ length: bands }, (_, k) => ({
        y0px: Math.max(0, Math.round(k * bandH - (k ? overlap : 0))),
        y1px: Math.min(canvas.height, Math.round((k + 1) * bandH + (k < bands - 1 ? overlap : 0))),
        spacing: 10
      }));
    } else {
      systems = [{ y0px: 0, y1px: canvas.height, spacing: 10 }];
    }
  }
  const out = [];
  systems.forEach((sys, k) => {
    const exported = cleanAndExport(canvas, sys.y0px, sys.y1px);
    if (!exported) return;
    out.push({
      imgIndex,
      systemIndex: startIndex + out.length,
      y0: sys.y0px / canvas.height,
      y1: sys.y1px / canvas.height,
      fallback,
      ...exported
    });
  });
  if (!out.length) {
    const exported = cleanAndExport(canvas, 0, canvas.height);
    if (exported) {
      out.push({
        imgIndex, systemIndex: startIndex, y0: 0, y1: 1, fallback: true, ...exported
      });
    }
  }
  return out;
}

/**
 * Fatia as imagens do hino em sistemas. imagens: [{dados: dataUrl}].
 * Devolve [{imgIndex, systemIndex, y0, y1, mimeType, base64, kb,
 * fallback}] — coordenadas normalizadas para o destaque visual.
 */
export async function sliceScoreImagesIntoSystems(imagens) {
  const all = [];
  const list = Array.isArray(imagens) ? imagens : [];
  for (let i = 0; i < list.length; i += 1) {
    const dados = String((list[i] && list[i].dados) || '');
    if (!dados) continue;
    const slices = await sliceOneImage(dados, i, all.length);
    all.push(...slices);
  }
  return all;
}

/**
 * Catálogo de Paletas de Cores (incluindo Zonas de Calor graduais em 8 níveis)
 * e Proporções de Tamanhos entre letras para a Nuvem de Palavras do Estúdio Visual.
 */

const CLOUD_STYLE_ID = 'vs-cloud-custom-styles';

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export const CLOUD_PALETTES = Object.freeze([
  {
    id: 'editorial',
    label: 'Editorial Clássico',
    hint: '5 cores distintas por faixa',
    isGradient: false,
    swatches: ['#64748b', '#b45309', '#7c3aed', '#0f766e', '#164e87']
  },
  {
    id: 'heat_crimson',
    label: 'Zona de Calor (Âmbar → Vinho)',
    hint: 'Escurece do âmbar suave ao vinho intenso',
    isGradient: true,
    swatches: ['#c6a488', '#d4894a', '#d95d24', '#b91c1c', '#6b0f1a']
  },
  {
    id: 'heat_blue',
    label: 'Calor Azul (Céu → Marinho)',
    hint: 'Escurece do azul claro ao marinho profundo',
    isGradient: true,
    swatches: ['#94a9c4', '#5b8fd9', '#2563eb', '#1d4ed8', '#0c244d']
  },
  {
    id: 'heat_emerald',
    label: 'Calor Esmeralda (Menta → Floresta)',
    hint: 'Escurece do verde suave ao pinho escuro',
    isGradient: true,
    swatches: ['#8fb3a2', '#3da58a', '#0d9488', '#047857', '#06402e']
  },
  {
    id: 'heat_ink',
    label: 'Tinta / Monocromático',
    hint: 'Cinza claro até preto tinta intenso',
    isGradient: true,
    swatches: ['#9ca3af', '#6b7280', '#4b5563', '#1f2937', '#090d16']
  },
  {
    id: 'heat_gold',
    label: 'Pergaminho & Bronze',
    hint: 'Areia suave até sépia / bronze profundo',
    isGradient: true,
    swatches: ['#bca98e', '#b0894c', '#9a5b13', '#78350f', '#3f1806']
  },
  {
    id: 'thermal_classic',
    label: 'Térmico Completo',
    hint: 'Frio (azul) → médio (verde/âmbar) → quente (vermelho)',
    isGradient: true,
    swatches: ['#64748b', '#0284c7', '#059669', '#d97706', '#991b1b']
  }
]);

export const CLOUD_SCALES = Object.freeze([
  {
    id: 'balanced',
    label: 'Equilibrada',
    hint: '13–44 px • Linear padrão'
  },
  {
    id: 'logarithmic',
    label: 'Logarítmica',
    hint: '13–43 px • Destaca bem as médias'
  },
  {
    id: 'gentle',
    label: 'Suave / Uniforme',
    hint: '14–30 px • Pouca diferença entre letras'
  },
  {
    id: 'pronounced',
    label: 'Acentuada',
    hint: '12–52 px • Contraste forte nas principais'
  },
  {
    id: 'dramatic',
    label: 'Impacto / Pôster',
    hint: '11–62 px • Top palavras bem grandes'
  },
  {
    id: 'compact',
    label: 'Compacta',
    hint: '11,5–28 px • Cabe mais palavras na tela'
  }
]);

const VALID_PALETTE_IDS = new Set(CLOUD_PALETTES.map((p) => p.id));
const VALID_SCALE_IDS = new Set(CLOUD_SCALES.map((s) => s.id));

export function normalizeCloudPalette(id) {
  return VALID_PALETTE_IDS.has(id) ? id : 'editorial';
}

export function normalizeCloudScale(id) {
  return VALID_SCALE_IDS.has(id) ? id : 'balanced';
}

export function getCloudPaletteMeta(id) {
  const safe = normalizeCloudPalette(id);
  return CLOUD_PALETTES.find((p) => p.id === safe) || CLOUD_PALETTES[0];
}

export function getCloudScaleMeta(id) {
  const safe = normalizeCloudScale(id);
  return CLOUD_SCALES.find((s) => s.id === safe) || CLOUD_SCALES[0];
}

/**
 * Calcula estatísticas de frequência da fatia visível para normalizações precisas.
 */
export function computeCloudStats(words) {
  const list = Array.isArray(words) ? words : [];
  if (!list.length) {
    return { minCount: 0, maxCount: 1, minLog: 0, maxLog: 1 };
  }
  let minCount = Infinity;
  let maxCount = 0;
  for (const w of list) {
    const c = Math.max(0, Number(w && w.count) || 0);
    if (c < minCount) minCount = c;
    if (c > maxCount) maxCount = c;
  }
  if (!Number.isFinite(minCount)) minCount = 0;
  if (maxCount < minCount) maxCount = minCount;
  return {
    minCount,
    maxCount,
    minLog: Math.log1p(minCount),
    maxLog: Math.log1p(maxCount)
  };
}

function getNormalizedRatio(wordObj, stats, useLog = false) {
  const count = Math.max(0, Number(wordObj && wordObj.count) || 0);
  if (stats && stats.maxCount > stats.minCount) {
    if (useLog) {
      const spanLog = Math.max(0.0001, stats.maxLog - stats.minLog);
      return Math.max(0, Math.min(1, (Math.log1p(count) - stats.minLog) / spanLog));
    }
    return Math.max(0, Math.min(1, (count - stats.minCount) / (stats.maxCount - stats.minCount)));
  }
  return Math.max(0, Math.min(1, Number(wordObj && wordObj.weight) || 0));
}

/**
 * Calcula o nível de calor/intensidade (1..8) com distribuição equilibrada
 * (mistura de escala logarítmica e linear para que palavras intermediárias
 * também mostrem progressão clara de cor).
 */
export function computeCloudHeatLevel(wordObj, stats) {
  const lin = getNormalizedRatio(wordObj, stats, false);
  const log = getNormalizedRatio(wordObj, stats, true);
  const blended = (log * 0.65) + (lin * 0.35);
  const lvl = Math.round(1 + blended * 7);
  return Math.max(1, Math.min(8, lvl));
}

/**
 * Calcula o tamanho de fonte em pixels conforme a proporção escolhida pelo usuário.
 */
export function computeCloudWordFontPx(wordObj, scaleId = 'balanced', stats = null) {
  const safeScale = normalizeCloudScale(scaleId);
  const lin = getNormalizedRatio(wordObj, stats, false);
  const log = getNormalizedRatio(wordObj, stats, true);

  let px;
  if (safeScale === 'logarithmic') {
    px = 13 + log * 30;
  } else if (safeScale === 'gentle') {
    px = 14 + Math.pow(log, 0.85) * 16;
  } else if (safeScale === 'pronounced') {
    px = 12 + Math.pow(lin, 0.8) * 40;
  } else if (safeScale === 'dramatic') {
    px = 12 + Math.pow(lin, 1.05) * 50;
  } else if (safeScale === 'compact') {
    px = 12 + Math.pow(log, 0.9) * 16;
  } else {
    // 'balanced' (padrão original 13..44 px)
    const w = Math.max(0, Math.min(1, Number(wordObj && wordObj.weight) || lin));
    px = 13 + w * 31;
  }

  return px.toFixed(1);
}

const CLOUD_CUSTOM_CSS = `
/* Níveis progressivos de peso para paletas de zona de calor (1 = mais leve, 8 = mais intenso) */
.vs-cloud-stage[data-cloud-palette]:not([data-cloud-palette="editorial"]) .vs-cloud-word.lvl-1 { font-weight: 450; }
.vs-cloud-stage[data-cloud-palette]:not([data-cloud-palette="editorial"]) .vs-cloud-word.lvl-2 { font-weight: 500; }
.vs-cloud-stage[data-cloud-palette]:not([data-cloud-palette="editorial"]) .vs-cloud-word.lvl-3 { font-weight: 550; }
.vs-cloud-stage[data-cloud-palette]:not([data-cloud-palette="editorial"]) .vs-cloud-word.lvl-4 { font-weight: 600; }
.vs-cloud-stage[data-cloud-palette]:not([data-cloud-palette="editorial"]) .vs-cloud-word.lvl-5 { font-weight: 700; }
.vs-cloud-stage[data-cloud-palette]:not([data-cloud-palette="editorial"]) .vs-cloud-word.lvl-6 { font-weight: 750; }
.vs-cloud-stage[data-cloud-palette]:not([data-cloud-palette="editorial"]) .vs-cloud-word.lvl-7 { font-weight: 800; }
.vs-cloud-stage[data-cloud-palette]:not([data-cloud-palette="editorial"]) .vs-cloud-word.lvl-8 { font-weight: 900; }

/* 1. Zona de Calor (Âmbar → Vermelho Vinho Escuro) */
.vs-cloud-stage[data-cloud-palette="heat_crimson"] .vs-cloud-word.lvl-1 { color: #b9997b; }
.vs-cloud-stage[data-cloud-palette="heat_crimson"] .vs-cloud-word.lvl-2 { color: #c78b56; }
.vs-cloud-stage[data-cloud-palette="heat_crimson"] .vs-cloud-word.lvl-3 { color: #d47634; }
.vs-cloud-stage[data-cloud-palette="heat_crimson"] .vs-cloud-word.lvl-4 { color: #d95d24; }
.vs-cloud-stage[data-cloud-palette="heat_crimson"] .vs-cloud-word.lvl-5 { color: #cc3a1e; }
.vs-cloud-stage[data-cloud-palette="heat_crimson"] .vs-cloud-word.lvl-6 { color: #b51f1f; }
.vs-cloud-stage[data-cloud-palette="heat_crimson"] .vs-cloud-word.lvl-7 { color: #8f141c; }
.vs-cloud-stage[data-cloud-palette="heat_crimson"] .vs-cloud-word.lvl-8 { color: #5c0a14; }

[data-theme="dark"] .vs-cloud-stage[data-cloud-palette="heat_crimson"] .vs-cloud-word.lvl-1,
[data-theme="midnight"] .vs-cloud-stage[data-cloud-palette="heat_crimson"] .vs-cloud-word.lvl-1,
[data-theme="oled"] .vs-cloud-stage[data-cloud-palette="heat_crimson"] .vs-cloud-word.lvl-1 { color: #7c6f64; }
[data-theme="dark"] .vs-cloud-stage[data-cloud-palette="heat_crimson"] .vs-cloud-word.lvl-2,
[data-theme="midnight"] .vs-cloud-stage[data-cloud-palette="heat_crimson"] .vs-cloud-word.lvl-2,
[data-theme="oled"] .vs-cloud-stage[data-cloud-palette="heat_crimson"] .vs-cloud-word.lvl-2 { color: #a5805d; }
[data-theme="dark"] .vs-cloud-stage[data-cloud-palette="heat_crimson"] .vs-cloud-word.lvl-3,
[data-theme="midnight"] .vs-cloud-stage[data-cloud-palette="heat_crimson"] .vs-cloud-word.lvl-3,
[data-theme="oled"] .vs-cloud-stage[data-cloud-palette="heat_crimson"] .vs-cloud-word.lvl-3 { color: #c99254; }
[data-theme="dark"] .vs-cloud-stage[data-cloud-palette="heat_crimson"] .vs-cloud-word.lvl-4,
[data-theme="midnight"] .vs-cloud-stage[data-cloud-palette="heat_crimson"] .vs-cloud-word.lvl-4,
[data-theme="oled"] .vs-cloud-stage[data-cloud-palette="heat_crimson"] .vs-cloud-word.lvl-4 { color: #e69d45; }
[data-theme="dark"] .vs-cloud-stage[data-cloud-palette="heat_crimson"] .vs-cloud-word.lvl-5,
[data-theme="midnight"] .vs-cloud-stage[data-cloud-palette="heat_crimson"] .vs-cloud-word.lvl-5,
[data-theme="oled"] .vs-cloud-stage[data-cloud-palette="heat_crimson"] .vs-cloud-word.lvl-5 { color: #f58a3b; }
[data-theme="dark"] .vs-cloud-stage[data-cloud-palette="heat_crimson"] .vs-cloud-word.lvl-6,
[data-theme="midnight"] .vs-cloud-stage[data-cloud-palette="heat_crimson"] .vs-cloud-word.lvl-6,
[data-theme="oled"] .vs-cloud-stage[data-cloud-palette="heat_crimson"] .vs-cloud-word.lvl-6 { color: #fb6b44; }
[data-theme="dark"] .vs-cloud-stage[data-cloud-palette="heat_crimson"] .vs-cloud-word.lvl-7,
[data-theme="midnight"] .vs-cloud-stage[data-cloud-palette="heat_crimson"] .vs-cloud-word.lvl-7,
[data-theme="oled"] .vs-cloud-stage[data-cloud-palette="heat_crimson"] .vs-cloud-word.lvl-7 { color: #ff5252; }
[data-theme="dark"] .vs-cloud-stage[data-cloud-palette="heat_crimson"] .vs-cloud-word.lvl-8,
[data-theme="midnight"] .vs-cloud-stage[data-cloud-palette="heat_crimson"] .vs-cloud-word.lvl-8,
[data-theme="oled"] .vs-cloud-stage[data-cloud-palette="heat_crimson"] .vs-cloud-word.lvl-8 { color: #ff384c; }

/* 2. Calor Azul (Céu → Azul Marinho Escuro) */
.vs-cloud-stage[data-cloud-palette="heat_blue"] .vs-cloud-word.lvl-1 { color: #90a4bd; }
.vs-cloud-stage[data-cloud-palette="heat_blue"] .vs-cloud-word.lvl-2 { color: #6e92bf; }
.vs-cloud-stage[data-cloud-palette="heat_blue"] .vs-cloud-word.lvl-3 { color: #4c80c4; }
.vs-cloud-stage[data-cloud-palette="heat_blue"] .vs-cloud-word.lvl-4 { color: #2f6cc4; }
.vs-cloud-stage[data-cloud-palette="heat_blue"] .vs-cloud-word.lvl-5 { color: #1e55b0; }
.vs-cloud-stage[data-cloud-palette="heat_blue"] .vs-cloud-word.lvl-6 { color: #164191; }
.vs-cloud-stage[data-cloud-palette="heat_blue"] .vs-cloud-word.lvl-7 { color: #0f2f6d; }
.vs-cloud-stage[data-cloud-palette="heat_blue"] .vs-cloud-word.lvl-8 { color: #091d47; }

[data-theme="dark"] .vs-cloud-stage[data-cloud-palette="heat_blue"] .vs-cloud-word.lvl-1,
[data-theme="midnight"] .vs-cloud-stage[data-cloud-palette="heat_blue"] .vs-cloud-word.lvl-1,
[data-theme="oled"] .vs-cloud-stage[data-cloud-palette="heat_blue"] .vs-cloud-word.lvl-1 { color: #64748b; }
[data-theme="dark"] .vs-cloud-stage[data-cloud-palette="heat_blue"] .vs-cloud-word.lvl-2,
[data-theme="midnight"] .vs-cloud-stage[data-cloud-palette="heat_blue"] .vs-cloud-word.lvl-2,
[data-theme="oled"] .vs-cloud-stage[data-cloud-palette="heat_blue"] .vs-cloud-word.lvl-2 { color: #748fae; }
[data-theme="dark"] .vs-cloud-stage[data-cloud-palette="heat_blue"] .vs-cloud-word.lvl-3,
[data-theme="midnight"] .vs-cloud-stage[data-cloud-palette="heat_blue"] .vs-cloud-word.lvl-3,
[data-theme="oled"] .vs-cloud-stage[data-cloud-palette="heat_blue"] .vs-cloud-word.lvl-3 { color: #7fa7d6; }
[data-theme="dark"] .vs-cloud-stage[data-cloud-palette="heat_blue"] .vs-cloud-word.lvl-4,
[data-theme="midnight"] .vs-cloud-stage[data-cloud-palette="heat_blue"] .vs-cloud-word.lvl-4,
[data-theme="oled"] .vs-cloud-stage[data-cloud-palette="heat_blue"] .vs-cloud-word.lvl-4 { color: #6eb0f0; }
[data-theme="dark"] .vs-cloud-stage[data-cloud-palette="heat_blue"] .vs-cloud-word.lvl-5,
[data-theme="midnight"] .vs-cloud-stage[data-cloud-palette="heat_blue"] .vs-cloud-word.lvl-5,
[data-theme="oled"] .vs-cloud-stage[data-cloud-palette="heat_blue"] .vs-cloud-word.lvl-5 { color: #56b4ff; }
[data-theme="dark"] .vs-cloud-stage[data-cloud-palette="heat_blue"] .vs-cloud-word.lvl-6,
[data-theme="midnight"] .vs-cloud-stage[data-cloud-palette="heat_blue"] .vs-cloud-word.lvl-6,
[data-theme="oled"] .vs-cloud-stage[data-cloud-palette="heat_blue"] .vs-cloud-word.lvl-6 { color: #47c2ff; }
[data-theme="dark"] .vs-cloud-stage[data-cloud-palette="heat_blue"] .vs-cloud-word.lvl-7,
[data-theme="midnight"] .vs-cloud-stage[data-cloud-palette="heat_blue"] .vs-cloud-word.lvl-7,
[data-theme="oled"] .vs-cloud-stage[data-cloud-palette="heat_blue"] .vs-cloud-word.lvl-7 { color: #7dd3fc; }
[data-theme="dark"] .vs-cloud-stage[data-cloud-palette="heat_blue"] .vs-cloud-word.lvl-8,
[data-theme="midnight"] .vs-cloud-stage[data-cloud-palette="heat_blue"] .vs-cloud-word.lvl-8,
[data-theme="oled"] .vs-cloud-stage[data-cloud-palette="heat_blue"] .vs-cloud-word.lvl-8 { color: #bae6fd; }

/* 3. Calor Esmeralda (Menta → Verde Floresta Escuro) */
.vs-cloud-stage[data-cloud-palette="heat_emerald"] .vs-cloud-word.lvl-1 { color: #8aa89b; }
.vs-cloud-stage[data-cloud-palette="heat_emerald"] .vs-cloud-word.lvl-2 { color: #639e88; }
.vs-cloud-stage[data-cloud-palette="heat_emerald"] .vs-cloud-word.lvl-3 { color: #3c9476; }
.vs-cloud-stage[data-cloud-palette="heat_emerald"] .vs-cloud-word.lvl-4 { color: #1a8866; }
.vs-cloud-stage[data-cloud-palette="heat_emerald"] .vs-cloud-word.lvl-5 { color: #0e7657; }
.vs-cloud-stage[data-cloud-palette="heat_emerald"] .vs-cloud-word.lvl-6 { color: #0a6046; }
.vs-cloud-stage[data-cloud-palette="heat_emerald"] .vs-cloud-word.lvl-7 { color: #074a36; }
.vs-cloud-stage[data-cloud-palette="heat_emerald"] .vs-cloud-word.lvl-8 { color: #043325; }

[data-theme="dark"] .vs-cloud-stage[data-cloud-palette="heat_emerald"] .vs-cloud-word.lvl-1,
[data-theme="midnight"] .vs-cloud-stage[data-cloud-palette="heat_emerald"] .vs-cloud-word.lvl-1,
[data-theme="oled"] .vs-cloud-stage[data-cloud-palette="heat_emerald"] .vs-cloud-word.lvl-1 { color: #657c74; }
[data-theme="dark"] .vs-cloud-stage[data-cloud-palette="heat_emerald"] .vs-cloud-word.lvl-2,
[data-theme="midnight"] .vs-cloud-stage[data-cloud-palette="heat_emerald"] .vs-cloud-word.lvl-2,
[data-theme="oled"] .vs-cloud-stage[data-cloud-palette="heat_emerald"] .vs-cloud-word.lvl-2 { color: #6c9a8b; }
[data-theme="dark"] .vs-cloud-stage[data-cloud-palette="heat_emerald"] .vs-cloud-word.lvl-3,
[data-theme="midnight"] .vs-cloud-stage[data-cloud-palette="heat_emerald"] .vs-cloud-word.lvl-3,
[data-theme="oled"] .vs-cloud-stage[data-cloud-palette="heat_emerald"] .vs-cloud-word.lvl-3 { color: #64b59c; }
[data-theme="dark"] .vs-cloud-stage[data-cloud-palette="heat_emerald"] .vs-cloud-word.lvl-4,
[data-theme="midnight"] .vs-cloud-stage[data-cloud-palette="heat_emerald"] .vs-cloud-word.lvl-4,
[data-theme="oled"] .vs-cloud-stage[data-cloud-palette="heat_emerald"] .vs-cloud-word.lvl-4 { color: #4ec9a4; }
[data-theme="dark"] .vs-cloud-stage[data-cloud-palette="heat_emerald"] .vs-cloud-word.lvl-5,
[data-theme="midnight"] .vs-cloud-stage[data-cloud-palette="heat_emerald"] .vs-cloud-word.lvl-5,
[data-theme="oled"] .vs-cloud-stage[data-cloud-palette="heat_emerald"] .vs-cloud-word.lvl-5 { color: #34d399; }
[data-theme="dark"] .vs-cloud-stage[data-cloud-palette="heat_emerald"] .vs-cloud-word.lvl-6,
[data-theme="midnight"] .vs-cloud-stage[data-cloud-palette="heat_emerald"] .vs-cloud-word.lvl-6,
[data-theme="oled"] .vs-cloud-stage[data-cloud-palette="heat_emerald"] .vs-cloud-word.lvl-6 { color: #4ade80; }
[data-theme="dark"] .vs-cloud-stage[data-cloud-palette="heat_emerald"] .vs-cloud-word.lvl-7,
[data-theme="midnight"] .vs-cloud-stage[data-cloud-palette="heat_emerald"] .vs-cloud-word.lvl-7,
[data-theme="oled"] .vs-cloud-stage[data-cloud-palette="heat_emerald"] .vs-cloud-word.lvl-7 { color: #6ee7b7; }
[data-theme="dark"] .vs-cloud-stage[data-cloud-palette="heat_emerald"] .vs-cloud-word.lvl-8,
[data-theme="midnight"] .vs-cloud-stage[data-cloud-palette="heat_emerald"] .vs-cloud-word.lvl-8,
[data-theme="oled"] .vs-cloud-stage[data-cloud-palette="heat_emerald"] .vs-cloud-word.lvl-8 { color: #a7f3d0; }

/* 4. Tinta / Monocromático (Cinza Claro → Preto Intenso) */
.vs-cloud-stage[data-cloud-palette="heat_ink"] .vs-cloud-word.lvl-1 { color: #9ca3af; }
.vs-cloud-stage[data-cloud-palette="heat_ink"] .vs-cloud-word.lvl-2 { color: #7c8594; }
.vs-cloud-stage[data-cloud-palette="heat_ink"] .vs-cloud-word.lvl-3 { color: #636c7a; }
.vs-cloud-stage[data-cloud-palette="heat_ink"] .vs-cloud-word.lvl-4 { color: #4b5563; }
.vs-cloud-stage[data-cloud-palette="heat_ink"] .vs-cloud-word.lvl-5 { color: #374151; }
.vs-cloud-stage[data-cloud-palette="heat_ink"] .vs-cloud-word.lvl-6 { color: #252f3f; }
.vs-cloud-stage[data-cloud-palette="heat_ink"] .vs-cloud-word.lvl-7 { color: #161e2e; }
.vs-cloud-stage[data-cloud-palette="heat_ink"] .vs-cloud-word.lvl-8 { color: #05080f; }

[data-theme="dark"] .vs-cloud-stage[data-cloud-palette="heat_ink"] .vs-cloud-word.lvl-1,
[data-theme="midnight"] .vs-cloud-stage[data-cloud-palette="heat_ink"] .vs-cloud-word.lvl-1,
[data-theme="oled"] .vs-cloud-stage[data-cloud-palette="heat_ink"] .vs-cloud-word.lvl-1 { color: #64707d; }
[data-theme="dark"] .vs-cloud-stage[data-cloud-palette="heat_ink"] .vs-cloud-word.lvl-2,
[data-theme="midnight"] .vs-cloud-stage[data-cloud-palette="heat_ink"] .vs-cloud-word.lvl-2,
[data-theme="oled"] .vs-cloud-stage[data-cloud-palette="heat_ink"] .vs-cloud-word.lvl-2 { color: #7c8794; }
[data-theme="dark"] .vs-cloud-stage[data-cloud-palette="heat_ink"] .vs-cloud-word.lvl-3,
[data-theme="midnight"] .vs-cloud-stage[data-cloud-palette="heat_ink"] .vs-cloud-word.lvl-3,
[data-theme="oled"] .vs-cloud-stage[data-cloud-palette="heat_ink"] .vs-cloud-word.lvl-3 { color: #95a0ad; }
[data-theme="dark"] .vs-cloud-stage[data-cloud-palette="heat_ink"] .vs-cloud-word.lvl-4,
[data-theme="midnight"] .vs-cloud-stage[data-cloud-palette="heat_ink"] .vs-cloud-word.lvl-4,
[data-theme="oled"] .vs-cloud-stage[data-cloud-palette="heat_ink"] .vs-cloud-word.lvl-4 { color: #aeb8c4; }
[data-theme="dark"] .vs-cloud-stage[data-cloud-palette="heat_ink"] .vs-cloud-word.lvl-5,
[data-theme="midnight"] .vs-cloud-stage[data-cloud-palette="heat_ink"] .vs-cloud-word.lvl-5,
[data-theme="oled"] .vs-cloud-stage[data-cloud-palette="heat_ink"] .vs-cloud-word.lvl-5 { color: #c7d0da; }
[data-theme="dark"] .vs-cloud-stage[data-cloud-palette="heat_ink"] .vs-cloud-word.lvl-6,
[data-theme="midnight"] .vs-cloud-stage[data-cloud-palette="heat_ink"] .vs-cloud-word.lvl-6,
[data-theme="oled"] .vs-cloud-stage[data-cloud-palette="heat_ink"] .vs-cloud-word.lvl-6 { color: #dce3ec; }
[data-theme="dark"] .vs-cloud-stage[data-cloud-palette="heat_ink"] .vs-cloud-word.lvl-7,
[data-theme="midnight"] .vs-cloud-stage[data-cloud-palette="heat_ink"] .vs-cloud-word.lvl-7,
[data-theme="oled"] .vs-cloud-stage[data-cloud-palette="heat_ink"] .vs-cloud-word.lvl-7 { color: #eef2f7; }
[data-theme="dark"] .vs-cloud-stage[data-cloud-palette="heat_ink"] .vs-cloud-word.lvl-8,
[data-theme="midnight"] .vs-cloud-stage[data-cloud-palette="heat_ink"] .vs-cloud-word.lvl-8,
[data-theme="oled"] .vs-cloud-stage[data-cloud-palette="heat_ink"] .vs-cloud-word.lvl-8 { color: #ffffff; }

/* 5. Pergaminho & Bronze (Areia → Sépia / Bronze Escuro) */
.vs-cloud-stage[data-cloud-palette="heat_gold"] .vs-cloud-word.lvl-1 { color: #b5a389; }
.vs-cloud-stage[data-cloud-palette="heat_gold"] .vs-cloud-word.lvl-2 { color: #ab9069; }
.vs-cloud-stage[data-cloud-palette="heat_gold"] .vs-cloud-word.lvl-3 { color: #a37a43; }
.vs-cloud-stage[data-cloud-palette="heat_gold"] .vs-cloud-word.lvl-4 { color: #966424; }
.vs-cloud-stage[data-cloud-palette="heat_gold"] .vs-cloud-word.lvl-5 { color: #854d14; }
.vs-cloud-stage[data-cloud-palette="heat_gold"] .vs-cloud-word.lvl-6 { color: #6e3b0c; }
.vs-cloud-stage[data-cloud-palette="heat_gold"] .vs-cloud-word.lvl-7 { color: #542a08; }
.vs-cloud-stage[data-cloud-palette="heat_gold"] .vs-cloud-word.lvl-8 { color: #381904; }

[data-theme="dark"] .vs-cloud-stage[data-cloud-palette="heat_gold"] .vs-cloud-word.lvl-1,
[data-theme="midnight"] .vs-cloud-stage[data-cloud-palette="heat_gold"] .vs-cloud-word.lvl-1,
[data-theme="oled"] .vs-cloud-stage[data-cloud-palette="heat_gold"] .vs-cloud-word.lvl-1 { color: #7c705d; }
[data-theme="dark"] .vs-cloud-stage[data-cloud-palette="heat_gold"] .vs-cloud-word.lvl-2,
[data-theme="midnight"] .vs-cloud-stage[data-cloud-palette="heat_gold"] .vs-cloud-word.lvl-2,
[data-theme="oled"] .vs-cloud-stage[data-cloud-palette="heat_gold"] .vs-cloud-word.lvl-2 { color: #9c8663; }
[data-theme="dark"] .vs-cloud-stage[data-cloud-palette="heat_gold"] .vs-cloud-word.lvl-3,
[data-theme="midnight"] .vs-cloud-stage[data-cloud-palette="heat_gold"] .vs-cloud-word.lvl-3,
[data-theme="oled"] .vs-cloud-stage[data-cloud-palette="heat_gold"] .vs-cloud-word.lvl-3 { color: #bd9c66; }
[data-theme="dark"] .vs-cloud-stage[data-cloud-palette="heat_gold"] .vs-cloud-word.lvl-4,
[data-theme="midnight"] .vs-cloud-stage[data-cloud-palette="heat_gold"] .vs-cloud-word.lvl-4,
[data-theme="oled"] .vs-cloud-stage[data-cloud-palette="heat_gold"] .vs-cloud-word.lvl-4 { color: #d8af63; }
[data-theme="dark"] .vs-cloud-stage[data-cloud-palette="heat_gold"] .vs-cloud-word.lvl-5,
[data-theme="midnight"] .vs-cloud-stage[data-cloud-palette="heat_gold"] .vs-cloud-word.lvl-5,
[data-theme="oled"] .vs-cloud-stage[data-cloud-palette="heat_gold"] .vs-cloud-word.lvl-5 { color: #eab95c; }
[data-theme="dark"] .vs-cloud-stage[data-cloud-palette="heat_gold"] .vs-cloud-word.lvl-6,
[data-theme="midnight"] .vs-cloud-stage[data-cloud-palette="heat_gold"] .vs-cloud-word.lvl-6,
[data-theme="oled"] .vs-cloud-stage[data-cloud-palette="heat_gold"] .vs-cloud-word.lvl-6 { color: #f6c963; }
[data-theme="dark"] .vs-cloud-stage[data-cloud-palette="heat_gold"] .vs-cloud-word.lvl-7,
[data-theme="midnight"] .vs-cloud-stage[data-cloud-palette="heat_gold"] .vs-cloud-word.lvl-7,
[data-theme="oled"] .vs-cloud-stage[data-cloud-palette="heat_gold"] .vs-cloud-word.lvl-7 { color: #fcd97a; }
[data-theme="dark"] .vs-cloud-stage[data-cloud-palette="heat_gold"] .vs-cloud-word.lvl-8,
[data-theme="midnight"] .vs-cloud-stage[data-cloud-palette="heat_gold"] .vs-cloud-word.lvl-8,
[data-theme="oled"] .vs-cloud-stage[data-cloud-palette="heat_gold"] .vs-cloud-word.lvl-8 { color: #fef0b5; }

/* 6. Térmico Completo (Azul Frio → Verde → Âmbar → Vermelho Escuro) */
.vs-cloud-stage[data-cloud-palette="thermal_classic"] .vs-cloud-word.lvl-1 { color: #64748b; }
.vs-cloud-stage[data-cloud-palette="thermal_classic"] .vs-cloud-word.lvl-2 { color: #2b6cb0; }
.vs-cloud-stage[data-cloud-palette="thermal_classic"] .vs-cloud-word.lvl-3 { color: #0284c7; }
.vs-cloud-stage[data-cloud-palette="thermal_classic"] .vs-cloud-word.lvl-4 { color: #0d9488; }
.vs-cloud-stage[data-cloud-palette="thermal_classic"] .vs-cloud-word.lvl-5 { color: #2f855a; }
.vs-cloud-stage[data-cloud-palette="thermal_classic"] .vs-cloud-word.lvl-6 { color: #d97706; }
.vs-cloud-stage[data-cloud-palette="thermal_classic"] .vs-cloud-word.lvl-7 { color: #dc2626; }
.vs-cloud-stage[data-cloud-palette="thermal_classic"] .vs-cloud-word.lvl-8 { color: #7f1d1d; }

[data-theme="dark"] .vs-cloud-stage[data-cloud-palette="thermal_classic"] .vs-cloud-word.lvl-1,
[data-theme="midnight"] .vs-cloud-stage[data-cloud-palette="thermal_classic"] .vs-cloud-word.lvl-1,
[data-theme="oled"] .vs-cloud-stage[data-cloud-palette="thermal_classic"] .vs-cloud-word.lvl-1 { color: #7c8da0; }
[data-theme="dark"] .vs-cloud-stage[data-cloud-palette="thermal_classic"] .vs-cloud-word.lvl-2,
[data-theme="midnight"] .vs-cloud-stage[data-cloud-palette="thermal_classic"] .vs-cloud-word.lvl-2,
[data-theme="oled"] .vs-cloud-stage[data-cloud-palette="thermal_classic"] .vs-cloud-word.lvl-2 { color: #60a5fa; }
[data-theme="dark"] .vs-cloud-stage[data-cloud-palette="thermal_classic"] .vs-cloud-word.lvl-3,
[data-theme="midnight"] .vs-cloud-stage[data-cloud-palette="thermal_classic"] .vs-cloud-word.lvl-3,
[data-theme="oled"] .vs-cloud-stage[data-cloud-palette="thermal_classic"] .vs-cloud-word.lvl-3 { color: #38bdf8; }
[data-theme="dark"] .vs-cloud-stage[data-cloud-palette="thermal_classic"] .vs-cloud-word.lvl-4,
[data-theme="midnight"] .vs-cloud-stage[data-cloud-palette="thermal_classic"] .vs-cloud-word.lvl-4,
[data-theme="oled"] .vs-cloud-stage[data-cloud-palette="thermal_classic"] .vs-cloud-word.lvl-4 { color: #2dd4bf; }
[data-theme="dark"] .vs-cloud-stage[data-cloud-palette="thermal_classic"] .vs-cloud-word.lvl-5,
[data-theme="midnight"] .vs-cloud-stage[data-cloud-palette="thermal_classic"] .vs-cloud-word.lvl-5,
[data-theme="oled"] .vs-cloud-stage[data-cloud-palette="thermal_classic"] .vs-cloud-word.lvl-5 { color: #4ade80; }
[data-theme="dark"] .vs-cloud-stage[data-cloud-palette="thermal_classic"] .vs-cloud-word.lvl-6,
[data-theme="midnight"] .vs-cloud-stage[data-cloud-palette="thermal_classic"] .vs-cloud-word.lvl-6,
[data-theme="oled"] .vs-cloud-stage[data-cloud-palette="thermal_classic"] .vs-cloud-word.lvl-6 { color: #fbbf24; }
[data-theme="dark"] .vs-cloud-stage[data-cloud-palette="thermal_classic"] .vs-cloud-word.lvl-7,
[data-theme="midnight"] .vs-cloud-stage[data-cloud-palette="thermal_classic"] .vs-cloud-word.lvl-7,
[data-theme="oled"] .vs-cloud-stage[data-cloud-palette="thermal_classic"] .vs-cloud-word.lvl-7 { color: #fb923c; }
[data-theme="dark"] .vs-cloud-stage[data-cloud-palette="thermal_classic"] .vs-cloud-word.lvl-8,
[data-theme="midnight"] .vs-cloud-stage[data-cloud-palette="thermal_classic"] .vs-cloud-word.lvl-8,
[data-theme="oled"] .vs-cloud-stage[data-cloud-palette="thermal_classic"] .vs-cloud-word.lvl-8 { color: #f87171; }

/* Painel e controles de Estilo da Nuvem */
.vs-cloud-style-panel {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 10px 12px;
  border-radius: 10px;
  border: 1px solid var(--border);
  background: var(--bg-app);
}

.vs-cloud-style-group {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.vs-cloud-style-label {
  font-size: 12px;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: var(--text-muted);
}

.vs-cloud-palette-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(175px, 1fr));
  gap: 6px;
}

.vs-cloud-palette-btn {
  min-height: 44px;
  display: flex;
  flex-direction: column;
  gap: 5px;
  padding: 7px 9px;
  border-radius: 9px;
  border: 1px solid var(--border);
  background: var(--bg-surface);
  color: var(--text-main);
  text-align: left;
  cursor: pointer;
  transition: border-color 0.12s ease, background-color 0.12s ease;
}

.vs-cloud-palette-btn.is-active {
  border-color: var(--accent, #274c77);
  background: var(--accent-soft, rgba(39, 76, 119, 0.1));
}

.vs-cloud-palette-name {
  font-size: 12.4px;
  font-weight: 700;
  color: var(--text-main);
  line-height: 1.2;
}

.vs-cloud-palette-btn.is-active .vs-cloud-palette-name {
  color: var(--accent, #274c77);
}

.vs-cloud-swatches {
  display: flex;
  align-items: center;
  gap: 3px;
  height: 7px;
  width: 100%;
}

.vs-cloud-swatch {
  flex: 1 1 0;
  height: 100%;
  border-radius: 999px;
}

.vs-cloud-scale-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(155px, 1fr));
  gap: 6px;
}

.vs-cloud-scale-btn {
  min-height: 44px;
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 7px 9px;
  border-radius: 9px;
  border: 1px solid var(--border);
  background: var(--bg-surface);
  color: var(--text-main);
  text-align: left;
  cursor: pointer;
  transition: border-color 0.12s ease, background-color 0.12s ease;
}

.vs-cloud-scale-btn.is-active {
  border-color: var(--accent, #274c77);
  background: var(--accent-soft, rgba(39, 76, 119, 0.1));
}

.vs-cloud-scale-name {
  font-size: 12.6px;
  font-weight: 700;
  color: var(--text-main);
}

.vs-cloud-scale-btn.is-active .vs-cloud-scale-name {
  color: var(--accent, #274c77);
}

.vs-cloud-scale-hint {
  font-size: 12px;
  color: var(--text-muted);
  line-height: 1.25;
}

.vs-cloud-legend {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 7px;
  margin-top: 6px;
  font-size: 12px;
  color: var(--text-muted);
}

.vs-cloud-legend-bar {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  width: 84px;
  height: 6px;
}

.vs-cloud-legend-bar > span {
  flex: 1 1 0;
  height: 100%;
  border-radius: 999px;
}
`;

export function ensureCloudCustomStyles() {
  if (typeof document === 'undefined') return;
  let st = document.getElementById(CLOUD_STYLE_ID);
  if (!st) {
    st = document.createElement('style');
    st.id = CLOUD_STYLE_ID;
    document.head.appendChild(st);
  }
  if (st.textContent !== CLOUD_CUSTOM_CSS) {
    st.textContent = CLOUD_CUSTOM_CSS;
  }
}

export function buildCloudHeatLegendHtml(paletteId, stats) {
  const meta = getCloudPaletteMeta(paletteId);
  if (!meta || !meta.isGradient) return '';
  const minTxt = stats && stats.minCount > 0 ? `${stats.minCount}×` : 'Menor';
  const maxTxt = stats && stats.maxCount > 0 ? `${stats.maxCount}×` : 'Maior';
  return `
    <div class="vs-cloud-legend" aria-hidden="true">
      <span>${escapeHtml(meta.label)}:</span>
      <span>${escapeHtml(minTxt)}</span>
      <span class="vs-cloud-legend-bar">
        ${meta.swatches.map((hex) => `<span style="background:${escapeHtml(hex)};"></span>`).join('')}
      </span>
      <span>${escapeHtml(maxTxt)}</span>
    </div>
  `;
}

export function buildCloudStyleControlsHtml({
  paletteId = 'editorial',
  scaleId = 'balanced',
  inDropdown = false
} = {}) {
  const curPal = normalizeCloudPalette(paletteId);
  const curScale = normalizeCloudScale(scaleId);
  const wrapCls = inDropdown ? 'vs-cloud-style-panel' : 'vs-cloud-style-panel';

  return `
    <div class="${wrapCls}">
      <div class="vs-cloud-style-group">
        <span class="vs-cloud-style-label">Cores da Nuvem</span>
        <div class="vs-cloud-palette-grid">
          ${CLOUD_PALETTES.map((p) => `
            <button type="button" class="vs-cloud-palette-btn${p.id === curPal ? ' is-active' : ''}" data-vs-cloud-palette="${escapeHtml(p.id)}" title="${escapeHtml(p.hint)}">
              <span class="vs-cloud-palette-name">${escapeHtml(p.label)}</span>
              <span class="vs-cloud-swatches" aria-hidden="true">
                ${p.swatches.map((hex) => `<span class="vs-cloud-swatch" style="background:${escapeHtml(hex)};"></span>`).join('')}
              </span>
            </button>
          `).join('')}
        </div>
      </div>

      <div class="vs-cloud-style-group">
        <span class="vs-cloud-style-label">Proporção de Tamanhos das Letras</span>
        <div class="vs-cloud-scale-grid">
          ${CLOUD_SCALES.map((s) => `
            <button type="button" class="vs-cloud-scale-btn${s.id === curScale ? ' is-active' : ''}" data-vs-cloud-scale="${escapeHtml(s.id)}">
              <span class="vs-cloud-scale-name">${escapeHtml(s.label)}</span>
              <span class="vs-cloud-scale-hint">${escapeHtml(s.hint)}</span>
            </button>
          `).join('')}
        </div>
      </div>
    </div>
  `;
}

export function bindCloudStyleControls(rootEl, {
  onSelectPalette = null,
  onSelectScale = null
} = {}) {
  if (!rootEl) return;

  rootEl.querySelectorAll('[data-vs-cloud-palette]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const next = btn.getAttribute('data-vs-cloud-palette') || 'editorial';
      if (typeof onSelectPalette === 'function') onSelectPalette(next);
    });
  });

  rootEl.querySelectorAll('[data-vs-cloud-scale]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const next = btn.getAttribute('data-vs-cloud-scale') || 'balanced';
      if (typeof onSelectScale === 'function') onSelectScale(next);
    });
  });
}

// FIM visual-studio-cloud-styles.js

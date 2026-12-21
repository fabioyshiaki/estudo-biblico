/**
 * Ícones vetoriais 3D sombreados fiéis ao estojo de ferramentas do Notein
 * (expandido e miniatura 64×64) + catálogo visual das 14 formas da Caneta de Formas.
 * Módulo puro de apresentação (sem estado, sem DOM global, sem banco).
 */

export const NOTEIN_SHAPE_PRESETS = Object.freeze([
  { id: 'auto', label: 'Automática (ao segurar)', icon: '<path d="M4 16 C7 6, 13 6, 16 11 L20 6 M15 6 h5 v5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>' },
  { id: 'line', label: 'Linha reta', icon: '<line x1="4" y1="19" x2="20" y2="5" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>' },
  { id: 'arrow', label: 'Seta simples', icon: '<path d="M4 19 L19 5 M12 5 h7 v7" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>' },
  { id: 'double-arrow', label: 'Seta dupla', icon: '<path d="M5 19 L19 5 M13 5 h6 v6 M11 19 H5 v-6" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/>' },
  { id: 'dashed-line', label: 'Linha tracejada', icon: '<line x1="4" y1="19" x2="20" y2="5" stroke="currentColor" stroke-width="2" stroke-dasharray="3.2 3" stroke-linecap="round"/>' },
  { id: 'wavy-line', label: 'Linha ondulada', icon: '<path d="M3 14 Q6 8 9 14 T15 14 T21 14" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/>' },
  { id: 'arc', label: 'Curva / Arco', icon: '<path d="M4 18 Q12 4 20 18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>' },
  { id: 'rect', label: 'Retângulo', icon: '<rect x="4" y="6" width="16" height="12" rx="1.8" fill="none" stroke="currentColor" stroke-width="1.9"/>' },
  { id: 'ellipse', label: 'Círculo / Elipse', icon: '<ellipse cx="12" cy="12" rx="8" ry="6.5" fill="none" stroke="currentColor" stroke-width="1.9"/>' },
  { id: 'triangle', label: 'Triângulo', icon: '<polygon points="12,5 20,19 4,19" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"/>' },
  { id: 'diamond', label: 'Losango', icon: '<polygon points="12,4 20,12 12,20 4,12" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"/>' },
  { id: 'pentagon', label: 'Pentágono', icon: '<polygon points="12,4 20,10 17,19 7,19 4,10" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"/>' },
  { id: 'bracket', label: 'Chave exegética', icon: '<path d="M9 4 C6 4 6 9 6 10.5 C6 11.5 4.5 12 4 12 C4.5 12 6 12.5 6 13.5 C6 15 6 20 9 20 M15 4 C18 4 18 9 18 10.5 C18 11.5 19.5 12 20 12 C19.5 12 18 12.5 18 13.5 C18 15 18 20 15 20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>' },
  { id: 'speech-bubble', label: 'Balão de nota', icon: '<path d="M5 6 h14 a2 2 0 0 1 2 2 v7 a2 2 0 0 1 -2 2 H11 l-4 3 v-3 H5 a2 2 0 0 1 -2 -2 V8 a2 2 0 0 1 2 -2 Z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/>' },
  { id: 'star', label: 'Estrela', icon: '<polygon points="12,3.8 14.5,9 20.2,9.8 16,13.8 17,19.5 12,16.8 7,19.5 8,13.8 3.8,9.8 9.5,9" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/>' }
]);

function safeHex(hex, fallback) {
  const s = String(hex || '').trim();
  return /^#[0-9a-fA-F]{3,8}$/.test(s) ? s : fallback;
}

/**
 * Estrela dourada 3D arredondada (Favoritos do estojo Notein).
 */
export function renderNoteinGoldStarSvg(uid = 'fav', active = false) {
  const id = `ni_star_${uid}`;
  return `<svg viewBox="0 0 28 28" width="24" height="24" aria-hidden="true">
    <defs>
      <linearGradient id="${id}_g" x1="0" y1="0" x2="0.3" y2="1">
        <stop offset="0%" stop-color="#ffe566"/>
        <stop offset="48%" stop-color="#f7b519"/>
        <stop offset="100%" stop-color="#c97a06"/>
      </linearGradient>
      <filter id="${id}_sh" x="-20%" y="-20%" width="140%" height="140%">
        <feDropShadow dx="0" dy="1.2" stdDeviation="1" flood-color="#000" flood-opacity="0.42"/>
      </filter>
    </defs>
    <path filter="url(#${id}_sh)"
      d="M14 2.7 C14.9 2.7 15.5 3.4 16.0 4.5 L17.9 8.7 L22.5 9.3 C23.7 9.5 24.4 10.1 24.6 10.9 C24.8 11.7 24.3 12.5 23.4 13.3 L20.0 16.5 L20.9 21.1 C21.1 22.3 20.9 23.1 20.2 23.6 C19.5 24.1 18.6 23.9 17.5 23.3 L14 21.3 L10.5 23.3 C9.4 23.9 8.5 24.1 7.8 23.6 C7.1 23.1 6.9 22.3 7.1 21.1 L8.0 16.5 L4.6 13.3 C3.7 12.5 3.2 11.7 3.4 10.9 C3.6 10.1 4.3 9.5 5.5 9.3 L10.1 8.7 L12.0 4.5 C12.5 3.4 13.1 2.7 14 2.7 Z"
      fill="url(#${id}_g)" stroke="${active ? '#fff6c4' : '#b46904'}" stroke-width="${active ? '1.3' : '0.6'}"/>
    <ellipse cx="12.2" cy="9.4" rx="2.6" ry="1.4" transform="rotate(-24 12.2 9.4)" fill="#fff8cf" opacity="0.45"/>
  </svg>`;
}

/**
 * Renderiza cada um dos 8 instrumentos 3D do Notein.
 * viewBox 0 0 36 74 (base encostada em y=74 para cortar rente à borda inferior da barra).
 */
export function renderNoteinToolSvg(toolId, {
  color = '#0b0c0e',
  subtype = '',
  tapeStyle = 'striped-blue',
  laserColor = '#ff2626',
  uid = 't',
  width = 32,
  height = 64
} = {}) {
  const id = `ni_${toolId}_${uid}`;
  const darkCyl = `<linearGradient id="${id}_dc" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0%" stop-color="#141619"/>
      <stop offset="28%" stop-color="#25282d"/>
      <stop offset="56%" stop-color="#454951"/>
      <stop offset="76%" stop-color="#26292e"/>
      <stop offset="100%" stop-color="#101214"/>
    </linearGradient>`;

  if (toolId === 'pen') {
    const band = safeHex(color, '#08090b');
    const isVeryDark = ['#08090b', '#0b0c0e', '#111827', '#000000'].includes(band.toLowerCase());
    return `<svg viewBox="0 0 36 74" width="${width}" height="${height}" aria-hidden="true">
      <defs>
        ${darkCyl}
        <linearGradient id="${id}_cone" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stop-color="#17191c"/>
          <stop offset="52%" stop-color="#3e4249"/>
          <stop offset="100%" stop-color="#121316"/>
        </linearGradient>
      </defs>
      <!-- Ponta fina -->
      <polygon points="18,4 20.1,13.5 15.9,13.5" fill="#070809"/>
      ${subtype === 'fountain' ? '<line x1="18" y1="5.5" x2="18" y2="12.5" stroke="#9aa0aa" stroke-width="0.7"/>' : ''}
      <!-- Cone escalonado fosco -->
      <polygon points="15.3,13.5 20.7,13.5 22.3,26.5 13.7,26.5" fill="url(#${id}_cone)"/>
      <rect x="12.8" y="26.5" width="10.4" height="6.5" rx="0.8" fill="url(#${id}_dc)"/>
      <rect x="12.0" y="33" width="12.0" height="4.2" rx="0.6" fill="url(#${id}_dc)"/>
      <!-- Anel de cor da tinta -->
      <rect x="11.8" y="37.2" width="12.4" height="4.8" fill="${isVeryDark ? '#050607' : band}"/>
      <rect x="18.2" y="37.2" width="2.5" height="4.8" fill="#ffffff" opacity="${isVeryDark ? '0.08' : '0.24'}"/>
      <!-- Corpo cilíndrico inferior cortado na base -->
      <rect x="11.8" y="42" width="12.4" height="32" fill="url(#${id}_dc)"/>
    </svg>`;
  }

  if (toolId === 'pencil') {
    const band = safeHex(color, '#08090b');
    const isRainbow = subtype === 'rainbow';
    return `<svg viewBox="0 0 36 74" width="${width}" height="${height}" aria-hidden="true">
      <defs>
        <linearGradient id="${id}_wood" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stop-color="#a87d5e"/>
          <stop offset="42%" stop-color="#eabfa0"/>
          <stop offset="68%" stop-color="#d5a887"/>
          <stop offset="100%" stop-color="#8b6347"/>
        </linearGradient>
        <linearGradient id="${id}_rb" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stop-color="#ef4444"/>
          <stop offset="35%" stop-color="#facc15"/>
          <stop offset="70%" stop-color="#22c55e"/>
          <stop offset="100%" stop-color="#3b82f6"/>
        </linearGradient>
      </defs>
      <!-- Cone de madeira + grafite -->
      <polygon points="18,14 23.8,39 12.2,39" fill="url(#${id}_wood)"/>
      <polygon points="18,14 20.1,23.2 15.9,23.2" fill="${isRainbow ? `url(#${id}_rb)` : band}"/>
      <!-- Facetas hexagonais do corpo -->
      <rect x="12.2" y="39" width="3.6" height="35" fill="#202226"/>
      <rect x="15.8" y="39" width="4.6" height="35" fill="#3a3e45"/>
      <rect x="20.4" y="39" width="3.4" height="35" fill="#16181b"/>
      <!-- Ondulação da madeira no topo das facetas -->
      <path d="M12.2,39 Q14,41.2 15.8,39 Q18.1,41.4 20.4,39 Q22.1,41.2 23.8,39 L23.8,37.8 L12.2,37.8 Z" fill="url(#${id}_wood)"/>
      <!-- Anel de cor -->
      <rect x="12.2" y="42.5" width="11.6" height="4.6" fill="${isRainbow ? `url(#${id}_rb)` : band}"/>
      <rect x="16.2" y="42.5" width="3.6" height="4.6" fill="#ffffff" opacity="0.16"/>
    </svg>`;
  }

  if (toolId === 'highlighter') {
    const tip = safeHex(color, '#f2c935');
    return `<svg viewBox="0 0 36 74" width="${width}" height="${height}" aria-hidden="true">
      <defs>
        ${darkCyl}
        <linearGradient id="${id}_tip" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stop-color="${tip}"/>
          <stop offset="50%" stop-color="${tip}"/>
          <stop offset="100%" stop-color="${tip}"/>
        </linearGradient>
      </defs>
      <!-- Ponta de feltro arredondada / chanfrada -->
      <path d="M14.4,23 L14.4,17.2 C14.4,14.5 21.6,14.5 21.6,17.2 L21.6,23 Z" fill="url(#${id}_tip)"/>
      <path d="M18.4,15.3 C20.4,15.6 21.4,16.5 21.4,17.5 L21.4,23 L19.2,23 Z" fill="#000000" opacity="0.14"/>
      <path d="M15.1,16.3 L16.8,15.6 L16.8,22.8 L15.1,22.8 Z" fill="#ffffff" opacity="0.28"/>
      <!-- Pescoço e ombro curvo escuro -->
      <rect x="13.5" y="22.8" width="9.0" height="7.2" rx="0.8" fill="url(#${id}_dc)"/>
      <path d="M13.5,29.6 C13.5,33 11.4,34.5 11.4,38.2 L24.6,38.2 C24.6,34.5 22.5,33 22.5,29.6 Z" fill="url(#${id}_dc)"/>
      <!-- Corpo + faixa colorida -->
      <rect x="11.4" y="38" width="13.2" height="36" fill="url(#${id}_dc)"/>
      <rect x="11.4" y="48.5" width="13.2" height="5.4" fill="${tip}"/>
      <rect x="17.8" y="48.5" width="3.0" height="5.4" fill="#ffffff" opacity="0.26"/>
      <rect x="22.2" y="48.5" width="2.4" height="5.4" fill="#000000" opacity="0.16"/>
    </svg>`;
  }

  if (toolId === 'tape') {
    const stripeCol = tapeStyle === 'striped-dark' ? '#64748b'
      : tapeStyle === 'solid' ? safeHex(color, '#93c5fd')
        : '#bdd4f2';
    const baseCol = tapeStyle === 'solid' ? safeHex(color, '#dbeafe') : '#f5f7fb';
    return `<svg viewBox="0 0 36 74" width="${width}" height="${height}" aria-hidden="true">
      <defs>
        <pattern id="${id}_pat" width="9.5" height="9.5" patternUnits="userSpaceOnUse" patternTransform="rotate(-42)">
          <rect width="9.5" height="9.5" fill="${baseCol}"/>
          ${tapeStyle === 'solid' ? '' : `<rect x="0" y="0" width="4.8" height="9.5" fill="${stripeCol}"/>`}
        </pattern>
        <linearGradient id="${id}_shd" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stop-color="#000000" stop-opacity="0.14"/>
          <stop offset="22%" stop-color="#ffffff" stop-opacity="0.18"/>
          <stop offset="75%" stop-color="#ffffff" stop-opacity="0"/>
          <stop offset="100%" stop-color="#000000" stop-opacity="0.20"/>
        </linearGradient>
      </defs>
      <path d="M10,23.5 A8,8 0 0 1 26,23.5 L26,74 L10,74 Z" fill="url(#${id}_pat)"/>
      <path d="M10,23.5 A8,8 0 0 1 26,23.5 L26,74 L10,74 Z" fill="url(#${id}_shd)"/>
    </svg>`;
  }

  if (toolId === 'eraser') {
    return `<svg viewBox="0 0 36 74" width="${width}" height="${height}" aria-hidden="true">
      <defs>
        ${darkCyl}
        <linearGradient id="${id}_rub" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stop-color="#b86663"/>
          <stop offset="38%" stop-color="#f1a19e"/>
          <stop offset="65%" stop-color="#df8784"/>
          <stop offset="100%" stop-color="#964c4a"/>
        </linearGradient>
      </defs>
      <!-- Cabeça cilíndrica rosa-salmão -->
      <path d="M10.4,20.5 C10.4,15.6 25.6,15.6 25.6,20.5 L25.6,36 L10.4,36 Z" fill="url(#${id}_rub)"/>
      <!-- Capa fosca escura -->
      <rect x="10.4" y="35.2" width="15.2" height="38.8" fill="url(#${id}_dc)"/>
      <line x1="10.4" y1="35.4" x2="25.6" y2="35.4" stroke="#0d0e10" stroke-width="0.9"/>
    </svg>`;
  }

  if (toolId === 'lasso') {
    return `<svg viewBox="0 0 36 74" width="${width}" height="${height}" aria-hidden="true">
      <defs>
        ${darkCyl}
        <pattern id="${id}_lpat" width="6.2" height="6.2" patternUnits="userSpaceOnUse" patternTransform="rotate(-32)">
          <rect width="6.2" height="6.2" fill="#32353b"/>
          <rect x="0" y="0" width="3.1" height="6.2" fill="#d9dde3"/>
        </pattern>
        <linearGradient id="${id}_lsh" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stop-color="#000" stop-opacity="0.32"/>
          <stop offset="48%" stop-color="#fff" stop-opacity="0.16"/>
          <stop offset="100%" stop-color="#000" stop-opacity="0.38"/>
        </linearGradient>
      </defs>
      <!-- Ponta cônica listrada -->
      <path d="M18,15.5 C19.2,15.5 23.6,32.5 23.6,32.5 L12.4,32.5 C12.4,32.5 16.8,15.5 18,15.5 Z" fill="url(#${id}_lpat)"/>
      <path d="M18,15.5 C19.2,15.5 23.6,32.5 23.6,32.5 L12.4,32.5 C12.4,32.5 16.8,15.5 18,15.5 Z" fill="url(#${id}_lsh)"/>
      <!-- Corpo fosco escuro -->
      <path d="M12.4,32.4 L23.6,32.4 L24.6,38 L24.6,74 L11.4,74 L11.4,38 Z" fill="url(#${id}_dc)"/>
      <!-- Símbolo de laço fino no corpo -->
      <ellipse cx="18" cy="46.5" rx="4.2" ry="3.3" transform="rotate(-14 18 46.5)"
        fill="none" stroke="#b6bbc4" stroke-width="1.15"/>
      <path d="M15.1,49.1 C14.5,51.2 15.8,52.8 17.5,51.5" fill="none" stroke="#b6bbc4" stroke-width="1.1" stroke-linecap="round"/>
    </svg>`;
  }

  if (toolId === 'precision') {
    const ink = safeHex(color, '#d91c24');
    return `<svg viewBox="0 0 36 74" width="${width}" height="${height}" aria-hidden="true">
      <defs>
        ${darkCyl}
        <linearGradient id="${id}_met" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stop-color="#454950"/>
          <stop offset="48%" stop-color="#8b9099"/>
          <stop offset="100%" stop-color="#373a40"/>
        </linearGradient>
      </defs>
      <!-- Agulha técnica colorida -->
      <rect x="17.1" y="14.5" width="1.8" height="7.5" rx="0.7" fill="${ink}"/>
      <polygon points="16.4,22 19.6,22 20.1,24.4 15.9,24.4" fill="${ink}"/>
      <!-- Dois colares metálicos escalonados -->
      <rect x="15.3" y="24.4" width="5.4" height="5.2" rx="0.5" fill="url(#${id}_met)"/>
      <rect x="14.0" y="29.6" width="8.0" height="4.8" rx="0.5" fill="url(#${id}_met)"/>
      <!-- Ombro curvo + corpo escuro -->
      <path d="M14.0,34.4 C14.0,37.4 11.6,38.8 11.6,42 L24.4,42 C24.4,38.8 22.0,37.4 22.0,34.4 Z" fill="url(#${id}_dc)"/>
      <rect x="11.6" y="41.8" width="12.8" height="32.2" fill="url(#${id}_dc)"/>
      <!-- Anel de cor viva -->
      <rect x="11.6" y="52" width="12.8" height="5.4" fill="${ink}"/>
      <rect x="17.8" y="52" width="2.8" height="5.4" fill="#ffffff" opacity="0.25"/>
    </svg>`;
  }

  // Ponteiro Laser metálico cromado
  const beam = safeHex(laserColor, '#ff2626');
  return `<svg viewBox="0 0 36 74" width="${width}" height="${height}" aria-hidden="true">
    <defs>
      <linearGradient id="${id}_chr" x1="0" y1="0" x2="1" y2="0">
        <stop offset="0%" stop-color="#696d75"/>
        <stop offset="20%" stop-color="#d4d8df"/>
        <stop offset="40%" stop-color="#ffffff"/>
        <stop offset="58%" stop-color="#a5aab3"/>
        <stop offset="77%" stop-color="#2c2f35"/>
        <stop offset="92%" stop-color="#c3c8d0"/>
        <stop offset="100%" stop-color="#7a7f88"/>
      </linearGradient>
      <filter id="${id}_glow" x="-120%" y="-30%" width="340%" height="160%">
        <feGaussianBlur stdDeviation="1.8" result="blur"/>
        <feMerge>
          <feMergeNode in="blur"/>
          <feMergeNode in="SourceGraphic"/>
        </feMerge>
      </filter>
    </defs>
    <!-- Feixe luminoso -->
    <polygon points="18,14.5 19.5,35 16.5,35" fill="${beam}" opacity="0.45" filter="url(#${id}_glow)"/>
    <polygon points="18,15 18.9,35 17.1,35" fill="${beam}"/>
    <line x1="18" y1="16.5" x2="18" y2="34.5" stroke="#ffd6d6" stroke-width="0.65"/>
    <!-- Tampa preta + cilindro cromado com frisos -->
    <rect x="11.6" y="35" width="12.8" height="3.2" rx="0.8" fill="#101215"/>
    <rect x="11.6" y="38.2" width="12.8" height="35.8" fill="url(#${id}_chr)"/>
    <line x1="11.6" y1="56.5" x2="24.4" y2="56.5" stroke="#181a1e" stroke-width="1.4"/>
    <line x1="19.3" y1="38.2" x2="19.3" y2="74" stroke="#1e2025" stroke-width="0.9" opacity="0.75"/>
  </svg>`;
}

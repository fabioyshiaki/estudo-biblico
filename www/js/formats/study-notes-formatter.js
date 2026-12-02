const SHORT_BOOK_NAMES = [
  '',
  'Gn', 'Êx', 'Lv', 'Nm', 'Dt', 'Js', 'Jz', 'Rt', '1Sm', '2Sm',
  '1Rs', '2Rs', '1Cr', '2Cr', 'Ed', 'Ne', 'Et', 'Jó', 'Sl', 'Pv',
  'Ec', 'Ct', 'Is', 'Jr', 'Lm', 'Ez', 'Dn', 'Os', 'Jl', 'Am',
  'Ob', 'Jn', 'Mq', 'Na', 'Hc', 'Sf', 'Ag', 'Zc', 'Ml',
  'Mt', 'Mc', 'Lc', 'Jo', 'At', 'Rm', '1Co', '2Co', 'Gl', 'Ef',
  'Fp', 'Cl', '1Ts', '2Ts', '1Tm', '2Tm', 'Tt', 'Fm', 'Hb', 'Tg',
  '1Pe', '2Pe', '1Jo', '2Jo', '3Jo', 'Jd', 'Ap'
];

const BOOK_ABBR_MAP = {
  gn: 1, gen: 1, genesis: 1,
  ex: 2, exo: 2, exodo: 2,
  lv: 3, lev: 3, levitico: 3,
  nm: 4, num: 4, numeros: 4,
  dt: 5, deu: 5, deut: 5, deuteronomio: 5,
  js: 6, jos: 6, josue: 6,
  jz: 7, jdg: 7, juizes: 7,
  rt: 8, rth: 8, rute: 8,
  '1sm': 9, '1sam': 9, '2sm': 10, '2sam': 10,
  '1rs': 11, '1re': 11, '1ki': 11, '2rs': 12, '2re': 12, '2ki': 12,
  '1cr': 13, '1cro': 13, '1ch': 13, '2cr': 14, '2cro': 14, '2ch': 14,
  ed: 15, ezr: 15, esdras: 15,
  ne: 16, neh: 16, neemias: 16,
  et: 17, est: 17, ester: 17,
  job: 18,
  sl: 19, sal: 19, ps: 19, psa: 19, salmos: 19,
  pv: 20, pro: 20, prov: 20, proverbios: 20,
  ec: 21, ecl: 21, ecc: 21, eclesiastes: 21,
  ct: 22, cnt: 22, cant: 22, son: 22, ss: 22,
  is: 23, isa: 23, isaias: 23,
  jr: 24, jer: 24, jeremias: 24,
  lm: 25, lam: 25, lamentacoes: 25,
  ez: 26, eze: 26, ezequiel: 26,
  dn: 27, dan: 27, daniel: 27,
  os: 28, hos: 28, oseias: 28,
  jl: 29, joe: 29, joel: 29,
  am: 30, amo: 30, amos: 30,
  ob: 31, oba: 31, obadias: 31,
  jn: 32, jon: 32, jonas: 32,
  mq: 33, mic: 33, miqueias: 33,
  na: 34, nah: 34, naum: 34,
  hc: 35, hab: 35, habacuque: 35,
  sf: 36, zep: 36, sofonias: 36,
  ag: 37, hag: 37, ageu: 37,
  zc: 38, zec: 38, zacarias: 38,
  ml: 39, mal: 39, malaquias: 39,
  mt: 40, mat: 40, mateus: 40,
  mc: 41, mar: 41, mr: 41, marcos: 41,
  lc: 42, luk: 42, lu: 42, lucas: 42,
  jo: 43, joh: 43, joao: 43,
  at: 44, act: 44, atos: 44,
  rm: 45, rom: 45, romanos: 45,
  '1co': 46, '1cor': 46, '2co': 47, '2cor': 47,
  gl: 48, gal: 48, galatas: 48,
  ef: 49, eph: 49, efesios: 49,
  fp: 50, fl: 50, php: 50, filipenses: 50,
  cl: 51, col: 51, colossenses: 51,
  '1ts': 52, '1th': 52, '2ts': 53, '2th': 53,
  '1tm': 54, '1ti': 54, '2tm': 55, '2ti': 55,
  tt: 56, tit: 56, tito: 56,
  fm: 57, phm: 57, filemom: 57,
  hb: 58, heb: 58, hebreus: 58,
  tg: 59, jas: 59, tiago: 59,
  '1pe': 60, '1pt': 60, '2pe': 61, '2pt': 61,
  '1jo': 62, '1jn': 62, '2jo': 63, '2jn': 63, '3jo': 64, '3jn': 64,
  jd: 65, jud: 65, judas: 65,
  ap: 66, rev: 66, apocalipse: 66
};

const RE_RESOURCE_DECOR = /[【】「」『』✎]/;
const RE_CHAPTER_LABEL = /^(?:ÍNDICE|INDICE|NOTAS?\s+INTRODUT|INTRODU[ÇC][ÃA]O|TEMAS\s+B[ÍI]BLICOS|CADEIA\s+ALFAB|ESBO[ÇC]O\s+D[EO]\s+LIVRO|PANORAMA)/i;
const RE_REFERENCE_LABEL = /\b(?:UTSK|TSKE|TSK|TCR|CROSS|REFER[ÊE]NCIA)\b/i;
const RE_SERMON_LABEL = /\b(?:PREGADOR|PENTEC|SERM[ÃA]O|SERM[ÕO]ES|ESBO[ÇC]O|HOMIL)\b/i;
const RE_HEBREW = /[\u0590-\u05FF\u0700-\u074F]/;

const BLOCK_TAGS = new Set([
  'P', 'DIV', 'BLOCKQUOTE', 'UL', 'OL', 'LI',
  'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'HR'
]);

const CATEGORY_ORDER = {
  chapter: 0,
  commentary: 1,
  reference: 2,
  sermon: 3,
  note: 4
};

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function stripDiacritics(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

export function normalizeStudyNoteLabel(rawLabel) {
  const cleaned = String(rawLabel || '')
    .replace(/[【】「」『』✎]/g, '')
    .replace(/^\s*\[([^\]]+)\]\s*$/, '$1')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned;
}

export function classifyStudyNote({ rawLabel = '', fromHeading = false } = {}) {
  const raw = String(rawLabel || '').trim();
  const label = normalizeStudyNoteLabel(raw);

  if (fromHeading || (label && RE_CHAPTER_LABEL.test(label))) {
    return {
      label: label || 'Recursos do Capítulo',
      category: 'chapter',
      placement: 'chapter',
      order: CATEGORY_ORDER.chapter
    };
  }

  const hasDecor = RE_RESOURCE_DECOR.test(raw);
  const isNamedResource = Boolean(label) && (hasDecor || label.length >= 3);

  if (!isNamedResource) {
    return {
      label: label || '*',
      category: 'note',
      placement: 'inline',
      order: CATEGORY_ORDER.note
    };
  }

  let category = 'commentary';
  if (RE_REFERENCE_LABEL.test(label)) {
    category = 'reference';
  } else if (RE_SERMON_LABEL.test(label)) {
    category = 'sermon';
  }

  return {
    label,
    category,
    placement: 'tray',
    order: CATEGORY_ORDER[category] ?? 4
  };
}

function resolveBookId(rawAbbr) {
  const clean = String(rawAbbr || '').replace(/\./g, '').replace(/\s+/g, '').trim();
  if (!clean) return 0;

  // Diferencia Jó (18) de Jo / João (43) antes de remover acentos
  if (/^j[óò]$/i.test(clean)) return 18;

  const key = stripDiacritics(clean).toLowerCase();
  return BOOK_ABBR_MAP[key] || 0;
}

function parseBibleHref(href) {
  const raw = String(href || '').trim();
  if (!raw) return null;

  // Formato numérico MySword: #b1.1.1, #b1.1.26-1.1.27, #b1.1.0
  const numMatch = /^#?b(\d{1,2})\.(\d{1,3})(?:\.(\d{1,3}))?/i.exec(raw);
  if (numMatch) {
    const book = Number(numMatch[1]);
    const chapter = Number(numMatch[2]);
    const verse = Number(numMatch[3]) || 1;
    if (book >= 1 && book <= 66 && chapter >= 1) {
      return { book, chapter, verse };
    }
  }

  // Formato abreviado PT-BR: bGn 1.10, bÊx 20.11, b1Pe 2.9, bml 4.2
  const abbrMatch = /^#?b\s*([123]?\s*[A-Za-zÀ-ÿ]{2,14})\.?\s+(\d{1,3})(?:[:.](\d{1,3}))?/i.exec(raw);
  if (abbrMatch) {
    const book = resolveBookId(abbrMatch[1]);
    const chapter = Number(abbrMatch[2]);
    const verse = Number(abbrMatch[3]) || 1;
    if (book >= 1 && book <= 66 && chapter >= 1) {
      return { book, chapter, verse };
    }
  }

  return null;
}

function parseStrongHref(href) {
  const raw = String(href || '').trim();
  const m = /^#?s([GH])(\d+)[a-z]?$/i.exec(raw);
  if (!m) return '';
  return `${m[1].toUpperCase()}${m[2]}`;
}

function parseDictHref(href) {
  const raw = String(href || '').trim();
  const m = /^#?d-([^\s]+)\s+(.+)$/i.exec(raw);
  if (!m) return null;
  const hint = m[1].trim();
  const term = m[2].trim();
  if (!term) return null;
  return { hint, term };
}

function mapHexToColorClass(hexRaw) {
  const clean = String(hexRaw || '').replace(/^#/, '').trim();
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return '';

  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);

  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  // Cores neutras/pretas/cinzas seguem a cor normal do tema
  if (max - min < 32) return '';

  if (r >= g && r >= b) {
    if (g > 110 && b < 90) return 'sn-c-amber';
    if (b > 110 && g < 100) return 'sn-c-purple';
    return 'sn-c-red';
  }
  if (g >= r && g >= b) {
    return 'sn-c-green';
  }
  if (r > 105 && g < 95) return 'sn-c-purple';
  return 'sn-c-blue';
}

function mapNamedColorToClass(colorStr) {
  const s = String(colorStr || '').trim().toLowerCase();
  if (!s) return '';
  if (s.startsWith('#')) return mapHexToColorClass(s);
  if (/red|crimson|maroon|firebrick|darkred/.test(s)) return 'sn-c-red';
  if (/green|teal|olive|emerald|forest/.test(s)) return 'sn-c-green';
  if (/blue|navy|indigo|cyan|royal|steel/.test(s)) return 'sn-c-blue';
  if (/orange|brown|gold|amber|sienna|chocolate|darkorange/.test(s)) return 'sn-c-amber';
  if (/purple|violet|magenta|fuchsia|plum/.test(s)) return 'sn-c-purple';
  return '';
}

function extractColorClassFromElement(el) {
  const cls = String(el.getAttribute('class') || '');
  const hexMatch = /(?:^|\s)_([0-9a-fA-F]{6})(?=\s|$)/.exec(cls);
  if (hexMatch) {
    const mapped = mapHexToColorClass(hexMatch[1]);
    if (mapped) return mapped;
  }

  const colorAttr = el.getAttribute('color');
  if (colorAttr) {
    const mapped = mapNamedColorToClass(colorAttr);
    if (mapped) return mapped;
  }

  const styleAttr = String(el.getAttribute('style') || '');
  const styleColor = /(?:^|;)\s*color\s*:\s*([^;]+)/i.exec(styleAttr);
  if (styleColor) {
    const mapped = mapNamedColorToClass(styleColor[1]);
    if (mapped) return mapped;
  }

  return '';
}

function preprocessNoteHtml(rawHtml) {
  let s = String(rawHtml || '').replace(/\r\n/g, '\n');

  // Remove blocos perigosos e tags de imagem sem arquivo local
  s = s
    .replace(/<(script|style|iframe)[\s\S]*?<\/\1>/gi, '')
    .replace(/<img\b[^>]*\/?>/gi, '');

  // Corrige aspas duplicadas em style=""..."" e links corrompidos href="'>
  s = s
    .replace(/style\s*=\s*""([^"]*)""/gi, 'style="$1"')
    .replace(/href\s*=\s*"'>/gi, 'href="">');

  // Converte <RX 13.1.1-4> em link clicável legível
  s = s.replace(/<RX\s+(\d{1,2})\.(\d{1,3})\.(\d{1,3})([^>]*)>/gi, (_, bStr, cStr, vStr, tail) => {
    const b = Number(bStr);
    const abbr = SHORT_BOOK_NAMES[b] || `L${b}`;
    const tailClean = String(tail || '').trim();
    const label = `${abbr} ${cStr}:${vStr}${tailClean}`;
    return `<a href="#b${b}.${cStr}.${vStr}">${label}</a>`;
  });

  // Converte tags semânticas do MySword
  s = s
    .replace(/<CL>|<CM>|<CI>/gi, '<br>')
    .replace(/<PI\d?>|<PF\d?>/gi, '<br>')
    .replace(/<nd>/gi, '<span class="v-nd">')
    .replace(/<\/nd>/gi, '</span>')
    .replace(/<FR>/g, '<span class="sn-c-red">')
    .replace(/<\/?Fr>|<\/FR>/g, '</span>')
    .replace(/<FI>/g, '<em>')
    .replace(/<\/?Fi>|<\/FI>/g, '</em>')
    .replace(/<FO>/g, '<span class="sn-quote">')
    .replace(/<\/?Fo>|<\/FO>/g, '</span>')
    .replace(/<FU>/g, '<u>')
    .replace(/<\/?Fu>|<\/FU>/g, '</u>')
    .replace(/<W([GH])(\d+)[a-z]?>/gi, (_, lang, num) => {
      const code = `${lang.toUpperCase()}${num}`;
      return ` <a href="#s${code}">${code}</a> `;
    });

  return s;
}

function sanitizeNodeToHtml(node) {
  if (!node) return '';

  if (node.nodeType === 3) {
    const txt = String(node.nodeValue || '');
    if (!txt) return '';
    return escapeHtml(txt);
  }

  if (node.nodeType !== 1) return '';

  const tag = node.tagName;
  if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'IFRAME' || tag === 'IMG') {
    return '';
  }

  if (tag === 'BR') return '<br>';
  if (tag === 'HR') return '<hr class="sn-hr">';

  const childrenHtml = Array.from(node.childNodes).map(sanitizeNodeToHtml).join('');
  const plainText = String(node.textContent || '').replace(/\s+/g, ' ').trim();

  if (tag === 'A') {
    const href = String(node.getAttribute('href') || '').trim();
    const displayHtml = childrenHtml.trim() || escapeHtml(plainText);
    if (!displayHtml) return '';

    const bibleRef = parseBibleHref(href);
    if (bibleRef) {
      return (
        `<button type="button" class="sn-link sn-link--ref" ` +
        `data-sn-book="${bibleRef.book}" data-sn-chapter="${bibleRef.chapter}" data-sn-verse="${bibleRef.verse}">` +
        `${displayHtml}</button>`
      );
    }

    const strongCode = parseStrongHref(href);
    if (strongCode) {
      return (
        `<button type="button" class="sn-link sn-link--strong" data-sn-strong="${escapeHtml(strongCode)}">` +
        `${displayHtml}</button>`
      );
    }

    const dictRef = parseDictHref(href);
    if (dictRef) {
      return (
        `<button type="button" class="sn-link sn-link--dict" ` +
        `data-sn-dict-hint="${escapeHtml(dictRef.hint)}" data-sn-dict-term="${escapeHtml(dictRef.term)}">` +
        `${displayHtml}</button>`
      );
    }

    return displayHtml;
  }

  if (!childrenHtml.trim()) return '';

  if (tag === 'B' || tag === 'STRONG') return `<strong>${childrenHtml}</strong>`;
  if (tag === 'I' || tag === 'EM') return `<em>${childrenHtml}</em>`;
  if (tag === 'U') return `<u>${childrenHtml}</u>`;
  if (tag === 'SUP') return `<sup>${childrenHtml}</sup>`;
  if (tag === 'SUB') return `<sub>${childrenHtml}</sub>`;

  if (BLOCK_TAGS.has(tag)) {
    const colorCls = extractColorClassFromElement(node);
    const styleStr = String(node.getAttribute('style') || '');
    const isBold = /font-weight\s*:\s*(?:bold|[6-9]00)/i.test(styleStr);
    const isItalic = /font-style\s*:\s*italic/i.test(styleStr);
    const outTag = /^H[1-6]$/.test(tag) ? 'h4' : tag.toLowerCase();
    const classes = [];
    if (outTag === 'h4') classes.push('sn-heading');
    if (colorCls) classes.push(colorCls);
    if (isBold && outTag !== 'h4') classes.push('sn-bold');
    if (isItalic) classes.push('sn-italic');

    const clsAttr = classes.length ? ` class="${classes.join(' ')}"` : '';
    const dirAttr = RE_HEBREW.test(plainText) && !/[A-Za-zÀ-ÿ]{3,}/.test(plainText) ? ' dir="rtl"' : '';
    return `<${outTag}${clsAttr}${dirAttr}>${childrenHtml}</${outTag}>`;
  }

  if (tag === 'SPAN' || tag === 'FONT') {
    const classes = [];
    const rawCls = String(node.getAttribute('class') || '');
    if (/\bv-nd\b/.test(rawCls)) classes.push('v-nd');
    if (/\bsn-quote\b/.test(rawCls)) classes.push('sn-quote');
    if (/\bsn-c-[a-z]+\b/.test(rawCls)) {
      const m = /\b(sn-c-[a-z]+)\b/.exec(rawCls);
      if (m) classes.push(m[1]);
    } else {
      const colorCls = extractColorClassFromElement(node);
      if (colorCls) classes.push(colorCls);
    }

    const styleStr = String(node.getAttribute('style') || '');
    if (/font-weight\s*:\s*(?:bold|[6-9]00)/i.test(styleStr)) classes.push('sn-bold');
    if (/font-style\s*:\s*italic/i.test(styleStr)) classes.push('sn-italic');
    if (/text-decoration\s*:\s*underline/i.test(styleStr)) classes.push('sn-underline');

    if (!classes.length) return childrenHtml;
    return `<span class="${classes.join(' ')}">${childrenHtml}</span>`;
  }

  return childrenHtml;
}

export function formatStudyNoteHtml(rawHtml) {
  const prepared = preprocessNoteHtml(rawHtml);
  if (!prepared.trim()) return '';

  if (typeof DOMParser === 'undefined') {
    return escapeHtml(prepared).replace(/\n+/g, '<br>');
  }

  const doc = new DOMParser().parseFromString(`<div id="sn-root">${prepared}</div>`, 'text/html');
  const root = doc.getElementById('sn-root') || doc.body;
  if (!root) return '';

  const html = Array.from(root.childNodes)
    .map(sanitizeNodeToHtml)
    .join('')
    .replace(/(?:<br>\s*){3,}/gi, '<br><br>')
    .replace(/^(?:<br>\s*)+/i, '')
    .replace(/(?:<br>\s*)+$/i, '')
    .trim();

  return html;
}

// FIM study-notes-formatter.js

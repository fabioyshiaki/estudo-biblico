/**
 * Ajudantes em português do cartão de lugar dos Mapas (lote A25c):
 * tradução de variantes/idiomas/legendas e formatações, extraídos de
 * map-place-card.js com corpos idênticos. Funções puras de texto.
 * Entrada: valores crus das bases. Saída: texto em pt-BR.
 */

export const LANG_LABEL_PT = {
  he: 'Hebraico',
  heb: 'Hebraico',
  hbo: 'Hebraico',
  grc: 'Grego',
  el: 'Grego',
  gre: 'Grego',
  la: 'Latim',
  lat: 'Latim',
  ar: 'Árabe',
  ara: 'Árabe',
  arc: 'Aramaico',
  akk: 'Acádio',
  egy: 'Egípcio'
};

export const VARIANT_PT_MAP = {
  'salem': 'Salém',
  'zion': 'Sião',
  'jebus': 'Jebus',
  'ariel': 'Ariel',
  'jerusalem': 'Jerusalém',
  'city of david': 'Cidade de Davi',
  'city of god': 'Cidade de Deus',
  'city of the lord': 'Cidade do Senhor',
  'city of judah': 'Cidade de Judá',
  'city of palms': 'Cidade das Palmeiras',
  'holy city': 'Cidade Santa',
  'daughter of zion': 'Filha de Sião',
  'daughter zion': 'Filha de Sião',
  'daughter of judah': 'Filha de Judá',
  'daughter judah': 'Filha de Judá',
  'the lord is there': 'O Senhor Está Ali',
  'eden': 'Éden',
  'eden (garden)': 'Éden (Jardim)',
  'garden of eden': 'Jardim do Éden',
  'bethlehem': 'Belém',
  'ephrath': 'Efrata',
  'ephrathah': 'Efrata',
  'nazareth': 'Nazaré',
  'capernaum': 'Cafarnaum',
  'bethsaida': 'Betsaida',
  'cana': 'Caná',
  'jericho': 'Jericó',
  'hebron': 'Hebrom',
  'kiriath-arba': 'Quiriate-Arba',
  'bethel': 'Betel',
  'shechem': 'Siquém',
  'beersheba': 'Berseba',
  'shiloh': 'Siló',
  'damascus': 'Damasco',
  'babylon': 'Babilônia',
  'babylonia': 'Babilônia',
  'nineveh': 'Nínive',
  'assyria': 'Assíria',
  'egypt': 'Egito',
  'canaan': 'Canaã',
  'judea': 'Judeia',
  'judah': 'Judá',
  'israel': 'Israel',
  'galilee': 'Galileia',
  'samaria': 'Samaria',
  'syria': 'Síria',
  'phoenicia': 'Fenícia',
  'philistia': 'Filístia',
  'moab': 'Moabe',
  'ammon': 'Amom',
  'edom': 'Edom',
  'gilead': 'Gileade',
  'bashan': 'Basã',
  'lebanon': 'Líbano',
  'armenia': 'Armênia',
  'persia': 'Pérsia',
  'arabia': 'Arábia',
  'ethiopia': 'Etiópia',
  'libya': 'Líbia',
  'greece': 'Grécia',
  'macedonia': 'Macedônia',
  'italy': 'Itália',
  'rome': 'Roma',
  'spain': 'Espanha',
  'cyprus': 'Chipre',
  'crete': 'Creta',
  'asia': 'Ásia',
  'galatia': 'Galácia',
  'ephesus': 'Éfeso',
  'corinth': 'Corinto',
  'athens': 'Atenas',
  'antioch': 'Antioquia',
  'tarsus': 'Tarso',
  'tyre': 'Tiro',
  'sidon': 'Sidom',
  'caesarea': 'Cesareia',
  'joppa': 'Jope',
  'jordan': 'Jordão',
  'euphrates': 'Eufrates',
  'tigris': 'Tigre',
  'nile': 'Nilo',
  'dead sea': 'Mar Morto',
  'salt sea': 'Mar Salgado',
  'red sea': 'Mar Vermelho',
  'sea of galilee': 'Mar da Galileia',
  'mount of olives': 'Monte das Oliveiras',
  'mount zion': 'Monte Sião',
  'mount sinai': 'Monte Sinai',
  'mount horeb': 'Monte Horebe',
  'mount carmel': 'Monte Carmelo',
  'mount hermon': 'Monte Hermom',
  'mount tabor': 'Monte Tabor',
  'mount nebo': 'Monte Nebo',
  'david': 'Davi',
  'solomon': 'Salomão',
  'god': 'Deus',
  'lord': 'Senhor',
  'benjamin': 'Benjamim',
  'ephraim': 'Efraim',
  'manasseh': 'Manassés',
  'reuben': 'Rúben',
  'simeon': 'Simeão',
  'issachar': 'Issacar',
  'zebulun': 'Zebulom',
  'naphtali': 'Naftali',
  'gad': 'Gade',
  'asher': 'Aser'
};

export const PHOTO_REGION_IN_PT = {
  'armenia': 'na Armênia',
  'israel': 'em Israel',
  'palestine': 'na Palestina',
  'judea': 'na Judeia',
  'galilee': 'na Galileia',
  'samaria': 'em Samaria',
  'jerusalem': 'em Jerusalém',
  'egypt': 'no Egito',
  'syria': 'na Síria',
  'jordan': 'na Jordânia',
  'lebanon': 'no Líbano',
  'turkey': 'na Turquia',
  'greece': 'na Grécia',
  'italy': 'na Itália',
  'iraq': 'no Iraque',
  'iran': 'no Irã',
  'cyprus': 'em Chipre',
  'crete': 'em Creta',
  'sinai': 'no Sinai',
  'negev': 'no Neguebe'
};

export function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function cleanXmlPlaceLabel(raw) {
  return String(raw || '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+\d+$/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeAscii(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

export function capitalizeFirst(str) {
  const s = String(str || '').trim();
  if (!s) return '';
  return s.charAt(0).toUpperCase() + s.slice(1);
}

export function isInternalRecordId(str) {
  const clean = String(str || '').trim();
  if (!clean) return true;
  // Descarta IDs internos do Airtable/Theographic (ex.: rec49TXccUxr6Dnhe, Rec3SLjiyY0ddRB03)
  if (/^rec[a-z0-9]{11,}$/i.test(clean)) return true;
  if (/^[a-z0-9]{15,}$/i.test(clean) && /\d/.test(clean) && /[a-z]/i.test(clean)) return true;
  return false;
}

export function translateVariantToPt(rawName, depth = 0) {
  const clean = cleanXmlPlaceLabel(rawName);
  if (!clean) return '';
  const low = clean.toLowerCase();
  if (VARIANT_PT_MAP[low]) return VARIANT_PT_MAP[low];
  if (depth > 3) return clean;

  const parenM = /^(.+?)\s*\(([^)]+)\)$/.exec(clean);
  if (parenM && parenM[1] && parenM[2]) {
    const qMap = {
      garden: 'Jardim',
      territory: 'Território',
      tribe: 'Tribo',
      region: 'Região',
      kingdom: 'Reino',
      city: 'Cidade',
      river: 'Rio',
      mount: 'Monte',
      valley: 'Vale'
    };
    const qPt = qMap[parenM[2].trim().toLowerCase()] || translateVariantToPt(parenM[2], depth + 1);
    return `${translateVariantToPt(parenM[1], depth + 1)} (${qPt})`;
  }

  const patterns = [
    [/^city\s+of\s+the\s+(.+)$/i, 'Cidade do '],
    [/^city\s+of\s+(.+)$/i, 'Cidade de '],
    [/^kingdom\s+of\s+(.+)$/i, 'Reino de '],
    [/^land\s+of\s+(.+)$/i, 'Terra de '],
    [/^house\s+of\s+(.+)$/i, 'Casa de '],
    [/^garden\s+of\s+(.+)$/i, 'Jardim de '],
    [/^daughter\s+(?:of\s+)?(.+)$/i, 'Filha de '],
    [/^(?:mount|mt\.?)\s+(.+)$/i, 'Monte '],
    [/^valley\s+of\s+(.+)$/i, 'Vale de '],
    [/^wilderness\s+of\s+(.+)$/i, 'Deserto de '],
    [/^desert\s+of\s+(.+)$/i, 'Deserto de '],
    [/^plain\s+of\s+(.+)$/i, 'Planície de '],
    [/^river\s+(?:of\s+)?(.+)$/i, 'Rio '],
    [/^sea\s+of\s+(.+)$/i, 'Mar de '],
    [/^gate\s+of\s+(.+)$/i, 'Porta de '],
    [/^tower\s+of\s+(.+)$/i, 'Torre de '],
    [/^pool\s+of\s+(.+)$/i, 'Tanque de '],
    [/^spring\s+of\s+(.+)$/i, 'Fonte de '],
    [/^well\s+of\s+(.+)$/i, 'Poço de ']
  ];

  for (const [re, prefix] of patterns) {
    const m = re.exec(clean);
    if (m && m[1]) {
      return `${prefix}${translateVariantToPt(m[1].replace(/^the\s+/i, ''), depth + 1)}`;
    }
  }

  return clean;
}

export function translateLangCode(rawLang) {
  const clean = String(rawLang || '').trim().toLowerCase();
  if (!clean || clean === 'en' || clean === 'eng' || clean === 'pt' || clean === 'pt-br') {
    return '';
  }
  return LANG_LABEL_PT[clean] || rawLang;
}

export function translatePhotoCaptionPt(rawCaption) {
  const clean = String(rawCaption || '').replace(/\s+/g, ' ').trim();
  if (!clean) return '';

  const replacePlaceTail = (rawTail) => {
    let tail = String(rawTail || '').trim();
    tail = tail.replace(/\bin\s+([A-Za-z][A-Za-z\s-]{2,26})$/i, (full, reg) => {
      const mapped = PHOTO_REGION_IN_PT[reg.trim().toLowerCase()];
      return mapped || `em ${translateVariantToPt(reg.trim())}`;
    });
    tail = tail.replace(/\bon\s+([A-Za-z'\s-]{2,26})$/i, (_full, target) => `em ${translateVariantToPt(target.trim())}`);
    tail = tail.replace(/\bnear\s+([A-Za-z'\s-]{2,26})$/i, (_full, target) => `próximo a ${translateVariantToPt(target.trim())}`);
    return translateVariantToPt(tail);
  };

  const leadRules = [
    [/^aerial\s+cityscape\s+of\s+(.+)$/i, 'Vista aérea de '],
    [/^aerial\s+view\s+of\s+(.+)$/i, 'Vista aérea de '],
    [/^aerial\s+panorama\s+of\s+(.+)$/i, 'Panorama aéreo de '],
    [/^cityscape\s+of\s+(.+)$/i, 'Vista urbana de '],
    [/^panorama\s+of\s+a\s+valley\s+(.+)$/i, 'Panorama de um vale '],
    [/^panorama\s+of\s+(.+)$/i, 'Panorama de '],
    [/^panoramic\s+view\s+of\s+(.+)$/i, 'Vista panorâmica de '],
    [/^landscape\s+of\s+(.+)$/i, 'Paisagem de '],
    [/^view\s+of\s+(?:the\s+)?(.+)$/i, 'Vista de '],
    [/^ruins\s+of\s+(?:the\s+)?(.+)$/i, 'Ruínas de '],
    [/^archaeological\s+remains\s+of\s+(?:the\s+)?(.+)$/i, 'Vestígios arqueológicos de '],
    [/^remains\s+of\s+(?:the\s+)?(.+)$/i, 'Vestígios de '],
    [/^excavations\s+(?:at|of)\s+(?:the\s+)?(.+)$/i, 'Escavações em '],
    [/^ancient\s+ruins\s+(?:at|of)\s+(?:the\s+)?(.+)$/i, 'Ruínas antigas de '],
    [/^tell\s+of\s+(.+)$/i, 'Monte arqueológico (Tell) de '],
    [/^harbor\s+of\s+(.+)$/i, 'Porto de '],
    [/^valley\s+of\s+(.+)$/i, 'Vale de '],
    [/^desert\s+of\s+(.+)$/i, 'Deserto de '],
    [/^mountain\s+of\s+(.+)$/i, 'Monte de '],
    [/^spring\s+(?:at|of)\s+(.+)$/i, 'Fonte de '],
    [/^pool\s+of\s+(.+)$/i, 'Tanque de ']
  ];

  for (const [re, ptLead] of leadRules) {
    const m = re.exec(clean);
    if (m && m[1]) {
      return `${ptLead}${replacePlaceTail(m[1])}`;
    }
  }

  return capitalizeFirst(clean);
}

export function translateHistoricalCommentPt(rawComment) {
  const clean = String(rawComment || '').replace(/\s+/g, ' ').trim();
  if (!clean) return '';

  const low = clean.toLowerCase().replace(/[.]+$/, '');
  if (low === 'original location most likely unidentifiable due to the global flood') {
    return 'Localização original provavelmente inidentificável devido ao dilúvio global.';
  }
  if (low === 'location unknown' || low === 'exact location unknown' || low === 'unknown location') {
    return 'Localização exata desconhecida.';
  }
  if (low === 'traditional location' || low === 'traditional site') {
    return 'Localização tradicional.';
  }

  return clean
    .replace(/\bOriginal location most likely unidentifiable due to the global flood\b/gi, 'Localização original provavelmente inidentificável devido ao dilúvio global')
    .replace(/\bExact location (?:is )?unknown\b/gi, 'A localização exata é desconhecida')
    .replace(/\bLocation (?:is )?uncertain\b/gi, 'A localização é incerta')
    .replace(/\bTraditional site\b/gi, 'Sítio tradicional')
    .replace(/\bUnidentified location\b/gi, 'Localidade não identificada');
}

export function normalizeWikimediaPhotoUrl(rawUrl, width = 960) {
  const clean = String(rawUrl || '').trim();
  if (!clean) return '';

  const wikiFileMatch =
    /wikimedia\.org\/wiki\/(?:File|Image):([^?#]+)/i.exec(clean) ||
    /wikipedia\.org\/wiki\/(?:File|Image):([^?#]+)/i.exec(clean);

  if (wikiFileMatch && wikiFileMatch[1]) {
    let fileName = wikiFileMatch[1].trim();
    try {
      fileName = decodeURIComponent(fileName);
    } catch (err) {
      // Mantém valor original
    }
    const normalizedFile = fileName.replace(/^File:/i, '').replace(/ /g, '_').trim();
    if (normalizedFile) {
      return `https://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(normalizedFile)}?width=${width}`;
    }
  }
  return clean;
}

export function isLegacyBrokenPhotoUrl(url) {
  const s = String(url || '').trim();
  if (!s) return true;
  return (
    /a\.openbible\.info\/geo\/thumbnails\//i.test(s) ||
    /\/wiki\/(?:File|Image):/i.test(s) ||
    /flickr\.com\/photos\//i.test(s)
  );
}

export function resolvePhotoEndpoints(photo) {
  if (!photo || typeof photo !== 'object') {
    return { rawUrl: '', fullUrl: '', thumbUrl: '' };
  }
  const rawUrl = String(photo.url || '').trim();
  const rawThumb = String(photo.thumbUrl || '').trim();
  const rawCredit = String(photo.creditUrl || '').trim();

  const fromUrl = normalizeWikimediaPhotoUrl(rawUrl, 960);
  const fromCredit = normalizeWikimediaPhotoUrl(rawCredit, 960);

  let fullUrl = !isLegacyBrokenPhotoUrl(fromUrl) ? fromUrl : '';
  if (!fullUrl && !isLegacyBrokenPhotoUrl(fromCredit)) {
    fullUrl = fromCredit;
  }
  if (!fullUrl) {
    fullUrl = fromUrl || rawUrl || rawThumb;
  }

  let thumbUrl = normalizeWikimediaPhotoUrl(rawThumb, 420);
  if (isLegacyBrokenPhotoUrl(thumbUrl)) {
    const thumbFromCredit = normalizeWikimediaPhotoUrl(rawCredit, 420);
    if (!isLegacyBrokenPhotoUrl(thumbFromCredit)) {
      thumbUrl = thumbFromCredit;
    } else if (/Special:FilePath\//i.test(fullUrl)) {
      thumbUrl = fullUrl.replace(/width=\d+/i, 'width=420');
    } else {
      thumbUrl = fullUrl;
    }
  }

  return {
    rawUrl,
    fullUrl,
    thumbUrl: thumbUrl || fullUrl
  };
}

export function formatCoord(lat, lng) {
  const la = Number(lat);
  const ln = Number(lng);
  if (!Number.isFinite(la) || !Number.isFinite(ln)) return '';
  const ns = la >= 0 ? 'N' : 'S';
  const ew = ln >= 0 ? 'E' : 'O';
  return `${Math.abs(la).toFixed(4)}°${ns}, ${Math.abs(ln).toFixed(4)}°${ew}`;
}

export function formatDecimalCoord(lat, lng) {
  const la = Number(lat);
  const ln = Number(lng);
  if (!Number.isFinite(la) || !Number.isFinite(ln)) return '';
  return `${la.toFixed(4)}, ${ln.toFixed(4)}`;
}

export function formatHistoricSpan(startYear, endYear) {
  const fmt = (y) => {
    if (y === null || y === undefined || y === '') return '';
    const n = Math.trunc(Number(y));
    if (!Number.isFinite(n) || n === 0) return '';
    return n < 0 ? `${Math.abs(n)} a.C.` : `${n} d.C.`;
  };
  const s = fmt(startYear);
  const e = fmt(endYear);
  if (s && e && s !== e) return `${s} – ${e}`;
  return s || e || '';
}

export function formatRadiusLabel(meters) {
  const m = Number(meters) || 0;
  if (m <= 0) return '';
  if (m >= 1000) {
    const km = m / 1000;
    return km >= 10 ? `${Math.round(km)} km` : `${km.toFixed(1).replace('.', ',')} km`;
  }
  return `${Math.round(m)} m`;
}

export function formatDisplayAliases(place) {
  if (!place || !Array.isArray(place.aliases)) return [];
  const mainNorm = normalizeAscii(place.name);
  const enNorm = normalizeAscii(place.nameEn || '');
  const out = [];
  const seen = new Set([mainNorm, enNorm].filter(Boolean));
  for (const al of place.aliases) {
    const clean = cleanXmlPlaceLabel(al);
    if (!clean || isInternalRecordId(clean)) continue;
    const translated = translateVariantToPt(clean);
    const norm = normalizeAscii(translated);
    if (!norm || seen.has(norm)) continue;
    seen.add(norm);
    out.push(translated);
  }
  return out.slice(0, 10);
}

export async function copyTextToClipboard(text) {
  const val = String(text || '').trim();
  if (!val) return false;
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(val);
      return true;
    }
  } catch (err) {
    // Segue para fallback
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = val;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return Boolean(ok);
  } catch (err) {
    return false;
  }
}

import { eventBus, EVENTS } from '../core/events.js';
import { appLogger } from '../core/logger.js';
import {
  buildAutoLoadSentinelHtml,
  bindAutoLoadSentinel
} from '../core/auto-load-more.js';
import {
  getFeatureTypeMeta,
  getPrecisionLabel,
  getConfidenceMeta,
  getModifierLabel,
  getPlaceExternalLinks,
  getPlaceHierarchy,
  getPlaceVerseRefs,
  getPlaceEnrichmentMeta,
  resolveEnrichedPlace
} from '../formats/map-gazetteer.js';
import {
  ensureOccupationLoaded,
  getOccupationForPlace,
  getOccupationLoadError
} from '../formats/ponto6-bancos.js';
import { getBookName, formatReference } from '../core/canon.js';
import {
  getHistoricalNameVariants,
  getPlaceExtendedMetadata,
  findJourneysForPlace,
  getOpenBiblePhotosForPlace,
  isPhotoCachedOffline,
  getCachedPhotoUrl,
  savePhotoOffline,
  removeCachedPhoto
} from '../formats/geo-layers-service.js';
import {
  getAerialPlatesForPlace,
  isAerialPlateCached
} from '../formats/aerial-photos-service.js';
import {
  buildGoogleMapsExternalLinks,
  buildGoogleMapsStaticSatelliteUrl,
  buildGoogleMapsStreetViewImageUrl
} from '../ai/google-cloud-services.js';
import { openYouTubeStudyVideosDialog } from './google-cloud-tools-ui.js';
import { epigrafiaDoLugar, fotosHistoricasBusca } from '../formats/fontes-novas-service.js';

const INITIAL_EVENTS_PREVIEW = 6;
const INITIAL_PEOPLE_PREVIEW = 10;
const INITIAL_VERSE_REFS_PREVIEW = 60;
const VERSE_REFS_PAGE_SIZE = 120;

const LANG_LABEL_PT = {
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

const VARIANT_PT_MAP = {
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

const PHOTO_REGION_IN_PT = {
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

let cardRenderSeq = 0;

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function cleanXmlPlaceLabel(raw) {
  return String(raw || '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+\d+$/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeAscii(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

function capitalizeFirst(str) {
  const s = String(str || '').trim();
  if (!s) return '';
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function isInternalRecordId(str) {
  const clean = String(str || '').trim();
  if (!clean) return true;
  // Descarta IDs internos do Airtable/Theographic (ex.: rec49TXccUxr6Dnhe, Rec3SLjiyY0ddRB03)
  if (/^rec[a-z0-9]{11,}$/i.test(clean)) return true;
  if (/^[a-z0-9]{15,}$/i.test(clean) && /\d/.test(clean) && /[a-z]/i.test(clean)) return true;
  return false;
}

function translateVariantToPt(rawName, depth = 0) {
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

function translateLangCode(rawLang) {
  const clean = String(rawLang || '').trim().toLowerCase();
  if (!clean || clean === 'en' || clean === 'eng' || clean === 'pt' || clean === 'pt-br') {
    return '';
  }
  return LANG_LABEL_PT[clean] || rawLang;
}

function translatePhotoCaptionPt(rawCaption) {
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

function translateHistoricalCommentPt(rawComment) {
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

function normalizeWikimediaPhotoUrl(rawUrl, width = 960) {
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

function isLegacyBrokenPhotoUrl(url) {
  const s = String(url || '').trim();
  if (!s) return true;
  return (
    /a\.openbible\.info\/geo\/thumbnails\//i.test(s) ||
    /\/wiki\/(?:File|Image):/i.test(s) ||
    /flickr\.com\/photos\//i.test(s)
  );
}

function resolvePhotoEndpoints(photo) {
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

function formatCoord(lat, lng) {
  const la = Number(lat);
  const ln = Number(lng);
  if (!Number.isFinite(la) || !Number.isFinite(ln)) return '';
  const ns = la >= 0 ? 'N' : 'S';
  const ew = ln >= 0 ? 'E' : 'O';
  return `${Math.abs(la).toFixed(4)}°${ns}, ${Math.abs(ln).toFixed(4)}°${ew}`;
}

function formatDecimalCoord(lat, lng) {
  const la = Number(lat);
  const ln = Number(lng);
  if (!Number.isFinite(la) || !Number.isFinite(ln)) return '';
  return `${la.toFixed(4)}, ${ln.toFixed(4)}`;
}

function formatHistoricSpan(startYear, endYear) {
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

function formatRadiusLabel(meters) {
  const m = Number(meters) || 0;
  if (m <= 0) return '';
  if (m >= 1000) {
    const km = m / 1000;
    return km >= 10 ? `${Math.round(km)} km` : `${km.toFixed(1).replace('.', ',')} km`;
  }
  return `${Math.round(m)} m`;
}

function formatDisplayAliases(place) {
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

async function copyTextToClipboard(text) {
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

export function ensureMapPlaceCardStyles() {
  if (typeof document === 'undefined') return;
  if (document.getElementById('map-place-card-styles')) return;

  const style = document.createElement('style');
  style.id = 'map-place-card-styles';
  style.textContent = `
    .mpc-conf-badge {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      padding: 2px 8px;
      border-radius: 999px;
      font-size: 11px;
      font-weight: 700;
      border: 1px solid rgba(31, 122, 90, 0.34);
      background: rgba(31, 122, 90, 0.1);
      color: #186349;
    }
    .mpc-conf-badge--high {
      border-color: rgba(37, 97, 160, 0.34);
      background: rgba(37, 97, 160, 0.1);
      color: #2561a0;
    }
    .mpc-conf-badge--medium {
      border-color: rgba(180, 106, 20, 0.36);
      background: rgba(180, 106, 20, 0.1);
      color: #9a5408;
    }
    .mpc-conf-badge--debated,
    .mpc-conf-badge--low {
      border-color: rgba(185, 45, 38, 0.36);
      background: rgba(185, 45, 38, 0.1);
      color: #a12922;
    }
    [data-theme="dark"] .mpc-conf-badge {
      border-color: rgba(123, 216, 180, 0.4);
      background: rgba(123, 216, 180, 0.14);
      color: #7bd8b4;
    }
    [data-theme="dark"] .mpc-conf-badge--high {
      border-color: rgba(140, 194, 255, 0.4);
      background: rgba(140, 194, 255, 0.14);
      color: #8cc2ff;
    }
    [data-theme="dark"] .mpc-conf-badge--medium {
      border-color: rgba(251, 191, 36, 0.4);
      background: rgba(251, 191, 36, 0.14);
      color: #fcd34d;
    }
    [data-theme="dark"] .mpc-conf-badge--debated,
    [data-theme="dark"] .mpc-conf-badge--low {
      border-color: rgba(255, 155, 147, 0.4);
      background: rgba(255, 155, 147, 0.14);
      color: #ff9b93;
    }
    .mpc-modern-box {
      display: flex;
      flex-direction: column;
      gap: 3px;
      padding: 6px 9px;
      border-radius: 8px;
      border: 1px solid var(--border-color, rgba(0, 0, 0, 0.1));
      background: var(--bg-subtle, rgba(0, 0, 0, 0.035));
      font-size: 12px;
      line-height: 1.38;
    }
    .mpc-cand-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      flex-wrap: wrap;
    }
    .mpc-cand-toggle-btn {
      padding: 3px 9px;
      border-radius: 7px;
      border: 1px solid rgba(217, 119, 6, 0.45);
      background: rgba(217, 119, 6, 0.11);
      color: #9a4a06;
      font-size: 11.5px;
      font-weight: 700;
      cursor: pointer;
    }
    .mpc-cand-toggle-btn.is-active {
      background: #d97706;
      border-color: #d97706;
      color: #ffffff;
    }
    [data-theme="dark"] .mpc-cand-toggle-btn {
      border-color: rgba(251, 191, 36, 0.45);
      background: rgba(251, 191, 36, 0.14);
      color: #fcd34d;
    }
    [data-theme="dark"] .mpc-cand-toggle-btn.is-active {
      background: #d97706;
      color: #ffffff;
    }
    .mpc-cand-list {
      display: flex;
      flex-direction: column;
      gap: 4px;
    }
    .mpc-cand-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      width: 100%;
      padding: 5px 8px;
      border-radius: 7px;
      border: 1px solid var(--border-color, rgba(0, 0, 0, 0.11));
      background: var(--bg-main, #ffffff);
      color: var(--text-main, #1f242b);
      font-size: 12px;
      text-align: left;
      cursor: pointer;
    }
    .mpc-cand-pct {
      font-size: 11px;
      font-weight: 700;
      color: #b45309;
      white-space: nowrap;
    }
    [data-theme="dark"] .mpc-cand-pct {
      color: #fcd34d;
    }
    .mpc-aerial-strip {
      display: flex;
      gap: 7px;
      overflow-x: auto;
      padding: 2px 0 4px;
      -webkit-overflow-scrolling: touch;
    }
    .mpc-aerial-card {
      flex: 0 0 186px;
      display: flex;
      flex-direction: column;
      gap: 4px;
      padding: 7px 9px;
      border-radius: 9px;
      border: 1px solid rgba(37, 97, 160, 0.28);
      background: rgba(37, 97, 160, 0.05);
      color: var(--text-main, #1f242b);
      text-align: left;
      cursor: pointer;
    }
    .mpc-aerial-card:active {
      opacity: 0.82;
    }
    [data-theme="dark"] .mpc-aerial-card {
      border-color: rgba(140, 194, 255, 0.34);
      background: rgba(140, 194, 255, 0.09);
      color: #eef2f6;
    }
    .mpc-aerial-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 4px;
      font-size: 11px;
      font-weight: 700;
      color: #2561a0;
    }
    [data-theme="dark"] .mpc-aerial-head {
      color: #8cc2ff;
    }
    .mpc-aerial-title {
      font-size: 12px;
      font-weight: 600;
      line-height: 1.3;
      display: -webkit-box;
      -webkit-line-clamp: 2;
      -webkit-box-orient: vertical;
      overflow: hidden;
    }
    .mpc-aerial-foot {
      display: flex;
      align-items: center;
      gap: 5px;
      flex-wrap: wrap;
      margin-top: auto;
      font-size: 10.5px;
      color: var(--map-muted, #626d7a);
    }
    .mpc-aerial-saved-pill {
      padding: 1px 5px;
      border-radius: 999px;
      background: rgba(31, 122, 90, 0.14);
      color: #186349;
      font-weight: 700;
    }
    [data-theme="dark"] .mpc-aerial-saved-pill {
      background: rgba(123, 216, 180, 0.16);
      color: #7bd8b4;
    }
    .mpc-ob-photos-strip {
      display: flex;
      gap: 8px;
      overflow-x: auto;
      padding: 2px 0 4px;
      -webkit-overflow-scrolling: touch;
    }
    .mpc-ob-photo-card {
      flex: 0 0 162px;
      display: flex;
      flex-direction: column;
      gap: 4px;
      padding: 5px;
      border-radius: 9px;
      border: 1px solid var(--border-color, rgba(0, 0, 0, 0.12));
      background: var(--bg-main, #ffffff);
    }
    .mpc-ob-photo-thumb {
      width: 100%;
      height: 92px;
      object-fit: cover;
      border-radius: 6px;
      background: var(--bg-subtle, rgba(0, 0, 0, 0.06));
      cursor: pointer;
    }
    .mpc-ob-photo-fallback {
      width: 100%;
      height: 92px;
      border-radius: 6px;
      border: 1px dashed var(--border-color, rgba(0, 0, 0, 0.18));
      background: var(--bg-subtle, rgba(0, 0, 0, 0.04));
      color: var(--map-muted, #5f6a76);
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 5px;
      padding: 6px;
      text-align: center;
      font-size: 10.5px;
      line-height: 1.25;
    }
    .mpc-ob-retry-btn {
      padding: 2px 8px;
      border-radius: 999px;
      border: 1px solid rgba(37, 97, 160, 0.35);
      background: var(--bg-main, #ffffff);
      color: #2561a0;
      font-size: 10.5px;
      font-weight: 700;
      cursor: pointer;
    }
    [data-theme="dark"] .mpc-ob-retry-btn {
      color: #8cc2ff;
      border-color: rgba(140, 194, 255, 0.38);
    }
    .mpc-ob-photo-cap {
      font-size: 10.8px;
      line-height: 1.28;
      color: var(--map-muted, #5f6a76);
      display: -webkit-box;
      -webkit-line-clamp: 2;
      -webkit-box-orient: vertical;
      overflow: hidden;
    }
    .mpc-ob-photo-actions {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 4px;
      margin-top: auto;
    }
    .mpc-ob-save-btn {
      flex: 1;
      padding: 3px 6px;
      border-radius: 6px;
      border: 1px solid rgba(37, 97, 160, 0.34);
      background: rgba(37, 97, 160, 0.08);
      color: #2561a0;
      font-size: 10.8px;
      font-weight: 700;
      cursor: pointer;
    }
    .mpc-ob-save-btn.is-saved {
      border-color: rgba(31, 122, 90, 0.38);
      background: rgba(31, 122, 90, 0.12);
      color: #186349;
    }
    [data-theme="dark"] .mpc-ob-save-btn {
      color: #8cc2ff;
      border-color: rgba(140, 194, 255, 0.38);
      background: rgba(140, 194, 255, 0.12);
    }
    [data-theme="dark"] .mpc-ob-save-btn.is-saved {
      color: #7bd8b4;
      border-color: rgba(123, 216, 180, 0.4);
      background: rgba(123, 216, 180, 0.14);
    }
    .mpc-lightbox {
      position: fixed;
      inset: 0;
      z-index: 1650;
      background: rgba(8, 11, 16, 0.92);
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      padding: 16px;
      gap: 10px;
      color: #f3f5f7;
    }
    .mpc-lightbox-img {
      max-width: 96vw;
      max-height: 74vh;
      object-fit: contain;
      border-radius: 8px;
      box-shadow: 0 8px 28px rgba(0, 0, 0, 0.5);
    }
    .mpc-lightbox-meta {
      max-width: 680px;
      text-align: center;
      font-size: 12.5px;
      line-height: 1.4;
      color: #d8e0e8;
    }
    .mpc-lightbox-bar {
      display: flex;
      align-items: center;
      gap: 8px;
      flex-wrap: wrap;
      justify-content: center;
    }
    .mpc-verse-book {
      display: flex;
      flex-direction: column;
      gap: 4px;
    }
    .mpc-verse-book + .mpc-verse-book {
      margin-top: 7px;
    }
    .mpc-verse-book-name {
      font-size: 12px;
      font-weight: 700;
      color: var(--text-main, #1f242b);
    }
    .mpc-verse-book-count {
      font-weight: 600;
      color: var(--map-muted, #626d7a);
    }
    .mpc-verse-more-row {
      margin-top: 8px;
    }
    .mpc-credit {
      margin-top: 10px;
      padding-top: 7px;
      border-top: 1px solid var(--border-color, rgba(0, 0, 0, 0.1));
      font-size: 11px;
      line-height: 1.4;
      color: var(--map-muted, #626d7a);
    }
    .mpc-credit a {
      color: inherit;
      font-weight: 600;
    }
  `;
  document.head.appendChild(style);
}

function openPhotoLightbox(photo, placeName, resolvedSrc) {
  if (typeof document === 'undefined' || !photo) return;
  const existing = document.getElementById('mpc-photo-lightbox');
  if (existing) existing.remove();

  const endpoints = resolvePhotoEndpoints(photo);
  const src = resolvedSrc || endpoints.fullUrl || endpoints.thumbUrl;
  const captionPt = translatePhotoCaptionPt(photo.caption);
  const creditTxt = [photo.credit, photo.license].filter(Boolean).join(' • ');

  const overlay = document.createElement('div');
  overlay.id = 'mpc-photo-lightbox';
  overlay.className = 'mpc-lightbox';
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');

  overlay.innerHTML = `
    <img class="mpc-lightbox-img" id="mpc-lightbox-img" src="${escapeHtml(src)}" alt="${escapeHtml(placeName || 'Foto bíblica')}" />
    <div id="mpc-lightbox-err" class="hidden" style="padding:18px;border-radius:10px;border:1px dashed rgba(255,255,255,0.28);max-width:360px;text-align:center;font-size:13px;line-height:1.45;color:#dbe3ec;">
      Não foi possível carregar esta imagem agora. Verifique sua conexão ou abra a fonte original abaixo.
    </div>
    <div class="mpc-lightbox-meta">
      <div><strong>${escapeHtml(placeName || '')}</strong></div>
      ${captionPt ? `<div style="margin-top:3px;">${escapeHtml(captionPt)}</div>` : ''}
      ${creditTxt ? `<div style="margin-top:3px;opacity:0.78;font-size:11.5px;">${escapeHtml(creditTxt)}</div>` : ''}
    </div>
    <div class="mpc-lightbox-bar">
      ${photo.creditUrl
        ? `<a class="map-ext-link" href="${escapeHtml(photo.creditUrl)}" target="_blank" rel="noopener noreferrer" style="background:rgba(255,255,255,0.12);color:#ffffff;border-color:rgba(255,255,255,0.28);">Fonte Wikimedia &#8599;</a>`
        : ''}
      <button type="button" class="primary-btn" id="mpc-lightbox-close">Fechar</button>
    </div>
  `;

  const imgEl = overlay.querySelector('#mpc-lightbox-img');
  const errEl = overlay.querySelector('#mpc-lightbox-err');
  imgEl?.addEventListener('error', () => {
    imgEl.classList.add('hidden');
    errEl?.classList.remove('hidden');
    appLogger.warn('PLACE_PHOTO', `Falha ao abrir foto ampliada de ${placeName || 'local'}`, {
      src,
      creditUrl: photo.creditUrl || '',
      online: typeof navigator !== 'undefined' ? navigator.onLine : null
    });
  }, { once: true });

  const closeBox = () => {
    window.removeEventListener('keydown', onEsc);
    overlay.remove();
  };
  const onEsc = (ev) => {
    if (ev.key === 'Escape') closeBox();
  };
  window.addEventListener('keydown', onEsc);

  overlay.addEventListener('click', (ev) => {
    if (ev.target === overlay) closeBox();
  });
  overlay.querySelector('#mpc-lightbox-close')?.addEventListener('click', closeBox);

  document.body.appendChild(overlay);
}

async function hydrateOpenBiblePhotoCards(stripEl, obPhotos, placeName, seq) {
  if (!stripEl || !Array.isArray(obPhotos) || !obPhotos.length) return;

  for (let i = 0; i < obPhotos.length; i++) {
    if (!stripEl.isConnected || seq !== cardRenderSeq) return;
    const photo = obPhotos[i];
    const endpoints = resolvePhotoEndpoints(photo);
    const captionPt = translatePhotoCaptionPt(photo.caption);
    const cardEl = stripEl.querySelector(`[data-mpc-ob-idx="${i}"]`);
    if (!cardEl) continue;

    const imgEl = cardEl.querySelector('.mpc-ob-photo-thumb');
    const fallbackEl = cardEl.querySelector('[data-mpc-ob-fallback]');
    const retryBtn = cardEl.querySelector('[data-mpc-ob-retry]');
    const saveBtn = cardEl.querySelector('[data-mpc-ob-save]');
    const rmBtn = cardEl.querySelector('[data-mpc-ob-rm]');

    let cachedUrl = '';
    try {
      if (endpoints.fullUrl && await isPhotoCachedOffline(endpoints.fullUrl)) {
        cachedUrl = await getCachedPhotoUrl(endpoints.fullUrl);
      } else if (endpoints.rawUrl && endpoints.rawUrl !== endpoints.fullUrl && await isPhotoCachedOffline(endpoints.rawUrl)) {
        cachedUrl = await getCachedPhotoUrl(endpoints.rawUrl);
      }
    } catch (err) {
      cachedUrl = '';
    }

    if (!stripEl.isConnected || seq !== cardRenderSeq) return;

    const showImageEl = () => {
      imgEl?.classList.remove('hidden');
      fallbackEl?.classList.add('hidden');
    };

    const showFallbackEl = () => {
      imgEl?.classList.add('hidden');
      fallbackEl?.classList.remove('hidden');
    };

    const applySavedState = (localUrl) => {
      showImageEl();
      if (imgEl) {
        delete imgEl.dataset.triedFullUrl;
        if (localUrl) {
          imgEl.src = localUrl;
          imgEl.setAttribute('data-resolved-src', localUrl);
        } else {
          imgEl.removeAttribute('data-resolved-src');
          if (endpoints.thumbUrl) {
            imgEl.src = endpoints.thumbUrl;
          } else {
            showFallbackEl();
          }
        }
      }
      if (saveBtn) {
        saveBtn.textContent = localUrl ? 'Salvo offline ✓' : 'Salvar offline';
        saveBtn.classList.toggle('is-saved', Boolean(localUrl));
        saveBtn.disabled = Boolean(localUrl) || !endpoints.fullUrl;
      }
      if (rmBtn) {
        rmBtn.classList.toggle('hidden', !localUrl);
      }
    };

    let loggedCardError = false;

    if (imgEl) {
      imgEl.addEventListener('load', () => {
        if (!stripEl.isConnected || seq !== cardRenderSeq) return;
        showImageEl();
      });

      imgEl.addEventListener('error', async () => {
        if (!stripEl.isConnected || seq !== cardRenderSeq) return;
        const hadLocal = Boolean(imgEl.getAttribute('data-resolved-src'));
        if (hadLocal) {
          await removeCachedPhoto(endpoints.fullUrl);
          if (endpoints.rawUrl && endpoints.rawUrl !== endpoints.fullUrl) {
            await removeCachedPhoto(endpoints.rawUrl);
          }
          if (!stripEl.isConnected || seq !== cardRenderSeq) return;
          applySavedState('');
          return;
        }
        if (endpoints.fullUrl && imgEl.src !== endpoints.fullUrl && !imgEl.dataset.triedFullUrl) {
          imgEl.dataset.triedFullUrl = '1';
          imgEl.src = endpoints.fullUrl;
          return;
        }
        showFallbackEl();
        if (!loggedCardError) {
          loggedCardError = true;
          appLogger.warn('PLACE_PHOTO', `Miniatura não carregou para ${placeName}`, {
            caption: captionPt || photo.caption || '',
            thumbUrl: endpoints.thumbUrl,
            fullUrl: endpoints.fullUrl,
            rawUrl: endpoints.rawUrl,
            creditUrl: photo.creditUrl || '',
            online: typeof navigator !== 'undefined' ? navigator.onLine : null
          });
        }
      });
    }

    retryBtn?.addEventListener('click', () => {
      if (!imgEl || !endpoints.fullUrl) return;
      loggedCardError = false;
      delete imgEl.dataset.triedFullUrl;
      showImageEl();
      const sep = endpoints.fullUrl.includes('?') ? '&' : '?';
      imgEl.src = `${endpoints.fullUrl}${sep}_r=${Date.now()}`;
    });

    applySavedState(cachedUrl);

    imgEl?.addEventListener('click', () => {
      const src = imgEl.getAttribute('data-resolved-src') || endpoints.fullUrl || endpoints.thumbUrl;
      openPhotoLightbox(photo, placeName, src);
    });

    saveBtn?.addEventListener('click', async () => {
      if (saveBtn.disabled || !endpoints.fullUrl) return;
      saveBtn.disabled = true;
      saveBtn.textContent = 'Salvando...';
      try {
        const localUrl = await savePhotoOffline(
          endpoints.fullUrl,
          `${placeName} — ${captionPt || photo.credit || 'OpenBible'}`
        );
        if (!stripEl.isConnected || seq !== cardRenderSeq) return;
        applySavedState(localUrl);
        eventBus.emit(EVENTS.TOAST, `Foto de ${placeName} salva para uso offline.`);
      } catch (err) {
        if (!stripEl.isConnected || seq !== cardRenderSeq) return;
        saveBtn.disabled = false;
        saveBtn.textContent = 'Salvar offline';
        appLogger.warn('PLACE_PHOTO', `Falha ao salvar foto offline de ${placeName}`, {
          fullUrl: endpoints.fullUrl,
          rawUrl: endpoints.rawUrl,
          creditUrl: photo.creditUrl || '',
          error: err && err.message ? err.message : String(err)
        });
        eventBus.emit(EVENTS.TOAST, err && err.message ? err.message : 'Não foi possível baixar a foto.');
      }
    });

    rmBtn?.addEventListener('click', async () => {
      await removeCachedPhoto(endpoints.fullUrl);
      if (endpoints.rawUrl && endpoints.rawUrl !== endpoints.fullUrl) {
        await removeCachedPhoto(endpoints.rawUrl);
      }
      if (!stripEl.isConnected || seq !== cardRenderSeq) return;
      applySavedState('');
      eventBus.emit(EVENTS.TOAST, 'Foto removida do armazenamento offline.');
    });
  }
}

async function hydrateAerialPlateBadges(stripEl, aerialPlates, seq) {
  if (!stripEl || !Array.isArray(aerialPlates) || !aerialPlates.length) return;
  for (let i = 0; i < aerialPlates.length; i++) {
    if (!stripEl.isConnected || seq !== cardRenderSeq) return;
    const plate = aerialPlates[i];
    const badgeEl = stripEl.querySelector(`[data-mpc-aerial-saved="${i}"]`);
    if (!badgeEl) continue;
    try {
      const saved = await isAerialPlateCached(plate, 'restored');
      if (!stripEl.isConnected || seq !== cardRenderSeq) return;
      badgeEl.classList.toggle('hidden', !saved);
    } catch (err) {
      // Ignora erro de verificação
    }
  }
}

// ---------------------------------------------------------------------
// Ponto 6 (18/12/2026): identificações/confiança/fontes do OpenBible
// Geocoding Data (GeografiaBiblica v1.2) e fases de ocupação do módulo
// OcupacaoArqueologica. Confiança é a escala da fonte (pode passar de
// 1000 ou ser negativa); proximidade arqueológica não é identificação.
// ---------------------------------------------------------------------

function enrichmentSectionHtml(place) {
  const enrichment = place.enrichment || null;
  const meta = getPlaceEnrichmentMeta();
  if (!enrichment) {
    // Módulo v1.2 sem cruzamento seguro para este lugar (165 dos 1.503):
    // declara, sem inventar vínculo. Módulo antigo: silêncio, como antes.
    if (meta && Number.isInteger(place.datasetIndex) && place.datasetIndex >= 0) {
      return `
        <div class="map-place-section">
          <span class="map-place-sec-label">Identificações e confiança</span>
          <div class="map-aliases-text">Este lugar não teve cruzamento seguro com o OpenBible Geocoding Data, então a ficha não mostra identificações alternativas nem confiança dele. Nada foi inventado para preencher.</div>
        </div>`;
    }
    return '';
  }
  const identificacoes = (Array.isArray(enrichment.identificacoes)
    ? enrichment.identificacoes.slice() : [])
    .sort((a, b) => (Number(b.confianca) || 0) - (Number(a.confianca) || 0));
  const tipoDetalhado = Array.isArray(enrichment.tipoDetalhado)
    ? enrichment.tipoDetalhado.filter(Boolean) : [];
  const fontes = Array.isArray(enrichment.fontesDetalhadas)
    ? enrichment.fontesDetalhadas : [];
  const notaEscala = meta && meta.nota ? String(meta.nota) : '';
  return `
    <div class="map-place-section">
      <span class="map-place-sec-label">Identificações e confiança (${identificacoes.length})</span>
      ${tipoDetalhado.length ? `<div class="map-aliases-text"><strong>Tipo detalhado:</strong> ${escapeHtml(tipoDetalhado.join(', '))}</div>` : ''}
      <div class="mpc-cand-list">
        ${identificacoes.map((ident, idx) => {
          const votos = ident.votos || {};
          const marcas = (Array.isArray(ident.marcas) ? ident.marcas : [])
            .map((m) => `${m.rotulo} (${m.quantidade})`).join(', ');
          const metaBits = [
            ident.confiancaRotulo ? `confiança ${ident.confiancaRotulo}` : '',
            Number.isFinite(Number(ident.confianca)) ? `índice ${ident.confianca}` : '',
            votos.contagem ? `${votos.contagem} voto(s) de fontes` : '',
            Array.isArray(ident.tipos) && ident.tipos.length ? ident.tipos.join(', ') : '',
            ident.classe || '',
            ident.modificador || '',
            ident.raioMetros ? `raio de ~${ident.raioMetros} m` : ''
          ].filter(Boolean).join(' • ');
          const alvo = ident.alvoModerno && ident.alvoModerno !== ident.descricao
            ? `<div class="map-aliases-text">Sítio moderno: ${escapeHtml(ident.alvoModerno)}</div>` : '';
          const alvoAntigo = ident.alvoAntigo
            ? `<div class="map-aliases-text">Lugar antigo ligado: ${escapeHtml(ident.alvoAntigo)}</div>` : '';
          const panBtn = Number.isFinite(Number(ident.lat)) && Number.isFinite(Number(ident.lng))
            ? `<button type="button" class="map-mini-action" data-mpc-ident-pan="${idx}"
                data-lat="${Number(ident.lat)}" data-lng="${Number(ident.lng)}">Ver no mapa</button>` : '';
          return `
            <div style="border-top:1px solid var(--border, rgba(0,0,0,.09));padding:7px 2px;">
              <div style="display:flex;align-items:baseline;justify-content:space-between;gap:8px;">
                <strong>${idx + 1}. ${escapeHtml(ident.descricao || '')}</strong>
                ${panBtn}
              </div>
              ${metaBits ? `<div class="map-aliases-text">${escapeHtml(metaBits)}</div>` : ''}
              ${marcas ? `<div class="map-aliases-text">Marcas das fontes: ${escapeHtml(marcas)}</div>` : ''}
              ${alvo}${alvoAntigo}
            </div>`;
        }).join('')}
      </div>
      ${fontes.length ? `
        <details>
          <summary style="cursor:pointer;font-weight:700;font-size:13px;">Fontes deste lugar (${fontes.length})</summary>
          <div class="map-aliases-text">${fontes.map((fonte) => escapeHtml(
            [fonte.nome, fonte.ano, fonte.tipo, fonte.nota].filter(Boolean).join(' • ')
          )).join('<br>')}</div>
          <div class="map-aliases-text">A fonte não atribui cada obra a uma identificação individual; os votos são agregados por identificação.</div>
        </details>` : ''}
      ${notaEscala ? `<div class="map-aliases-text">${escapeHtml(notaEscala)}</div>` : ''}
    </div>`;
}

function occupationSectionHtml(ocupacao) {
  if (!ocupacao) return '';
  const faixa = ocupacao.faixaProximidade === 'alta'
    ? 'proximidade alta (até 250 m)' : 'proximidade média (250–500 m)';
  const ambiguidade = ocupacao.ambiguo
    ? `<div class="map-aliases-text"><strong>Cruzamento ambíguo:</strong> dois sítios estão praticamente à mesma distância; nenhum foi escolhido — os dois aparecem abaixo.</div>`
    : '';
  const nomeConfere = ocupacao.nomeAntigoConfere
    ? '<div class="map-aliases-text">O nome antigo do sítio confere com o nome do lugar bíblico.</div>' : '';
  return `
    <div class="map-place-section">
      <span class="map-place-sec-label">Fases de ocupação arqueológica (${ocupacao.candidatos.length === 1 ? '1 sítio' : `${ocupacao.candidatos.length} sítios`})</span>
      <div class="map-aliases-text">Sítio(s) a até ${ocupacao.limiarM} m da coordenada deste lugar (${escapeHtml(faixa)}). Proximidade não prova que o sítio seja este lugar bíblico.</div>
      ${ambiguidade}${nomeConfere}
      ${ocupacao.candidatos.map((cand) => `
        <div style="border-top:1px solid var(--border, rgba(0,0,0,.09));padding:7px 2px;">
          <strong>${escapeHtml(cand.nome || 'Sítio sem nome')}</strong>
          <span class="map-aliases-text">— a ${Math.round(cand.distanciaM)} m${cand.nomeAntigo ? ` • nome antigo: ${escapeHtml(cand.nomeAntigo)}` : ''}${cand.nomeAlt ? ` • também: ${escapeHtml(cand.nomeAlt)}` : ''}</span>
          ${cand.qualidadeLocalizacao ? `<div class="map-aliases-text">Localização do sítio: ${escapeHtml(cand.qualidadeLocalizacao)}</div>` : ''}
          ${cand.fases.length ? cand.fases.map((fase) => {
            const bits = [
              fase.tipo,
              fase.subtipos.length ? fase.subtipos.join(', ') : '',
              fase.morfologia,
              fase.estado,
              fase.tamanhoHa !== null && Number.isFinite(fase.tamanhoHa)
                ? `${String(fase.tamanhoHa).replace('.', ',')} ha` : '',
              fase.qualidadeTamanho ? `tamanho: ${fase.qualidadeTamanho}` : ''
            ].filter(Boolean).join(' • ');
            const fonteBits = [
              fase.fonte ? `Fonte: ${fase.fonte}${fase.fonteId ? ` ${fase.fonteId}` : ''}${fase.paginas ? `, p. ${fase.paginas}` : ''}` : '',
              fase.fonteAlt ? `também ${fase.fonteAlt}${fase.fonteAltId ? ` ${fase.fonteAltId}` : ''}${fase.fonteAltPaginas ? `, p. ${fase.fonteAltPaginas}` : ''}` : ''
            ].filter(Boolean).join(' • ');
            return `<div style="padding:4px 0 4px 10px;border-left:3px solid var(--border, rgba(0,0,0,.18));margin:4px 0;">
              <strong>${escapeHtml(fase.periodo || 'Período não informado')}</strong>
              ${fase.anos ? `<span class="map-aliases-text">(${escapeHtml(fase.anos)})</span>` : ''}
              ${bits ? `<div class="map-aliases-text">${escapeHtml(bits)}</div>` : ''}
              ${fonteBits ? `<div class="map-aliases-text">${escapeHtml(fonteBits)}</div>` : ''}
            </div>`;
          }).join('') : '<div class="map-aliases-text">Sem fases registradas para este sítio.</div>'}
        </div>`).join('')}
      ${ocupacao.cobertura ? `<div class="map-aliases-text"><strong>Cobertura da base:</strong> ${escapeHtml(ocupacao.cobertura)}${ocupacao.coberturaPeriodo ? ` (${escapeHtml(ocupacao.coberturaPeriodo)})` : ''}. Lugar fora dessa área não tem fases aqui.</div>` : ''}
      ${ocupacao.incerteza ? `<div class="map-aliases-text">${escapeHtml(ocupacao.incerteza)}</div>` : ''}
      ${ocupacao.atribuicao ? `<div class="map-aliases-text">${escapeHtml(ocupacao.atribuicao)}</div>` : ''}
    </div>`;
}

async function hydrateOccupationSection(slotEl, place, seq) {
  if (!slotEl || !Number.isInteger(place.datasetIndex) || place.datasetIndex < 0) return;
  const ok = await ensureOccupationLoaded();
  if (!slotEl.isConnected || seq !== cardRenderSeq) return;
  if (!ok) {
    const reason = getOccupationLoadError();
    slotEl.innerHTML = reason ? `
      <div class="map-place-section">
        <span class="map-place-sec-label">Fases de ocupação arqueológica</span>
        <div class="map-aliases-text">${escapeHtml(reason)}</div>
      </div>` : '';
    return;
  }
  slotEl.innerHTML = occupationSectionHtml(getOccupationForPlace(place.datasetIndex));
}

// ---------------------------------------------------------------------------
// Epigrafia e fotos históricas do lugar (fontes novas, 18/12/2026): módulos
// externos consultados pelo nome do lugar. As bases gravam o nome antigo/
// moderno em inglês (Jerusalem, Corinth), por isso a busca tenta primeiro o
// nome em inglês da ficha e só depois o nome em português e o sítio moderno.
// Sem módulo ou sem registros, a seção some ou mostra aviso discreto —
// nunca erro cru nem ficha quebrada. Rolagem infinita por sentinela.
// ---------------------------------------------------------------------------

const EPIGRAFIA_INITIAL = 10;
const EPIGRAFIA_STEP = 20;
const EPIGRAFIA_MAX = 210;
const FOTOS_HIST_PAGE = 12;

function placeSearchNames(place) {
  const raw = [place.nameEn, place.name, cleanXmlPlaceLabel(place.modernName || '')];
  const seen = new Set();
  const names = [];
  for (const candidate of raw) {
    const name = String(candidate || '').trim();
    const key = normalizeAscii(name);
    if (!name || seen.has(key)) continue;
    seen.add(key);
    names.push(name);
  }
  return names;
}

function epigrafiaItemHtml(item) {
  const locais = [item.local_antigo, item.local_moderno].filter(Boolean).join(' · ');
  const meta = [locais, item.data_rotulo_pt, item.lingua_pt].filter(Boolean).join(' · ');
  const fonteRotulo = item.fonte === 'IIP'
    ? 'IIP (Inscriptions of Israel/Palestine)'
    : item.fonte === 'EDH' ? 'EDH (Epigraphic Database Heidelberg)' : (item.fonte || 'fonte não informada');
  return `
    <div style="border-top:1px solid var(--border);padding:8px 0;">
      <div style="font-weight:700;">${escapeHtml(fonteRotulo)} ${escapeHtml(item.id || '')}</div>
      ${meta ? `<div style="color:var(--map-muted);font-size:11.5px;">${escapeHtml(meta)}</div>` : ''}
      ${item.texto ? `<div style="white-space:pre-wrap;line-height:1.4;margin-top:3px;">${escapeHtml(item.texto)}</div>` : ''}
      <div style="color:var(--map-muted);font-size:11.5px;margin-top:3px;">
        Licença deste item: ${escapeHtml(item.licenca || 'não informada na fonte')}
        ${item.url ? ` · <a href="${escapeHtml(item.url)}" target="_blank" rel="noopener noreferrer">registro na fonte &#8599;</a>` : ''}
      </div>
    </div>`;
}

async function hydrateEpigrafiaSection(slotEl, cardEl, place, seq) {
  if (!slotEl) return;
  const names = placeSearchNames(place);
  let limit = EPIGRAFIA_INITIAL;
  let usedName = '';
  let items = [];
  try {
    for (const name of names) {
      items = await epigrafiaDoLugar(name, limit);
      if (seq !== cardRenderSeq || !slotEl.isConnected) return;
      if (Array.isArray(items) && items.length) { usedName = name; break; }
    }
  } catch (err) {
    if (seq !== cardRenderSeq || !slotEl.isConnected) return;
    const detalhe = err && err.message ? err.message : '';
    slotEl.innerHTML = `
      <div class="map-place-section">
        <span class="map-place-sec-label">Epigrafia do lugar</span>
        <div class="map-aliases-text">${/falta o módulo|EpigrafiaAntiga\.ebapp/i.test(detalhe)
          ? 'Indisponível: falta o módulo EpigrafiaAntiga.ebapp no tablet.'
          : 'Não foi possível consultar a epigrafia agora.'}</div>
      </div>`;
    return;
  }
  if (!items.length) { slotEl.innerHTML = ''; return; }

  const render = () => {
    const mayHaveMore = items.length >= limit && limit < EPIGRAFIA_MAX;
    const capped = items.length >= limit && limit >= EPIGRAFIA_MAX;
    slotEl.innerHTML = `
      <div class="map-place-section">
        <span class="map-place-sec-label">Epigrafia do lugar (primeiras ${items.length}${mayHaveMore || capped ? ', há mais' : ''})</span>
        <div class="map-aliases-text">
          Inscrições antigas ligadas a “${escapeHtml(usedName)}” (busca pelo nome na base).
          IIP: CC BY-NC 4.0 (uso não comercial); EDH: CC BY-SA 4.0 — licença declarada em cada item.
          Texto na língua original da inscrição, como gravado na fonte.
        </div>
        ${items.map(epigrafiaItemHtml).join('')}
        ${mayHaveMore
          ? buildAutoLoadSentinelHtml({ id: 'mpc-epigrafia-more', text: 'Carregando mais inscrições…' })
          : capped
            ? `<div class="map-aliases-text">Limite desta ficha: ${EPIGRAFIA_MAX} inscrições. A base pode ter mais para este lugar.</div>`
            : ''}
      </div>`;
    bindAutoLoadSentinel(slotEl, '#mpc-epigrafia-more', async () => {
      if (seq !== cardRenderSeq) return;
      const prevScroll = cardEl ? cardEl.scrollTop : 0;
      limit = Math.min(EPIGRAFIA_MAX, limit + EPIGRAFIA_STEP);
      try {
        const more = await epigrafiaDoLugar(usedName, limit);
        if (seq !== cardRenderSeq || !slotEl.isConnected) return;
        if (Array.isArray(more) && more.length > items.length) items = more;
        else limit = EPIGRAFIA_MAX;
      } catch (err) {
        limit = EPIGRAFIA_MAX;
      }
      render();
      if (cardEl) cardEl.scrollTop = prevScroll;
    }, { root: cardEl || undefined });
  };
  render();
}

function fotoHistoricaItemHtml(item) {
  const meta = [item.lugar_pt, item.data, item.criador].filter(Boolean).join(' · ');
  const thumb = item.miniatura_url || item.imagem_url || '';
  const link = item.item_url || item.imagem_url || '';
  return `
    <div style="border:1px solid var(--border);border-radius:8px;overflow:hidden;background:var(--bg-app);">
      ${thumb ? `<img data-mpc-foto-thumb="${escapeHtml(thumb)}" alt="${escapeHtml(item.titulo || 'Foto histórica')}"
        loading="lazy" style="width:100%;height:110px;object-fit:cover;display:block;background:var(--bg-surface,#eee);"
        onerror="this.style.display='none'" />` : ''}
      <div style="padding:6px 8px;font-size:11.5px;line-height:1.35;">
        <div style="font-weight:600;">${escapeHtml(item.titulo || 'Foto histórica')}</div>
        ${meta ? `<div style="color:var(--map-muted);">${escapeHtml(meta)}</div>` : ''}
        <div style="color:var(--map-muted);">Direitos: ${escapeHtml(item.direitos || 'não informados na fonte')}</div>
        ${link ? `<a href="${escapeHtml(link)}" target="_blank" rel="noopener noreferrer">registro na Library of Congress &#8599;</a>` : ''}
      </div>
    </div>`;
}

function hydrateFotoThumbs(slotEl, cardEl) {
  const imgs = Array.from(slotEl.querySelectorAll('img[data-mpc-foto-thumb]'));
  const load = (img) => {
    if (!img.getAttribute('src')) img.src = img.getAttribute('data-mpc-foto-thumb') || '';
  };
  if (typeof IntersectionObserver === 'undefined') { imgs.forEach(load); return; }
  const observer = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (entry.isIntersecting) { load(entry.target); observer.unobserve(entry.target); }
    }
  }, { root: cardEl || null, rootMargin: '220px 0px' });
  imgs.forEach((img) => observer.observe(img));
}

async function hydrateFotosHistoricasSection(slotEl, cardEl, place, seq) {
  if (!slotEl) return;
  const names = placeSearchNames(place);
  let usedName = '';
  let total = 0;
  let items = [];
  try {
    for (const name of names) {
      const page = await fotosHistoricasBusca(name, FOTOS_HIST_PAGE, 0);
      if (seq !== cardRenderSeq || !slotEl.isConnected) return;
      if (page && page.total > 0) {
        usedName = name;
        total = Number(page.total) || 0;
        items = Array.isArray(page.items) ? page.items : [];
        break;
      }
    }
  } catch (err) {
    if (seq !== cardRenderSeq || !slotEl.isConnected) return;
    const detalhe = err && err.message ? err.message : '';
    slotEl.innerHTML = `
      <div class="map-place-section">
        <span class="map-place-sec-label">Fotos históricas do lugar</span>
        <div class="map-aliases-text">${/falta o módulo|MoedasFotosMuseus\.ebapp/i.test(detalhe)
          ? 'Indisponível: falta o módulo MoedasFotosMuseus.ebapp no tablet.'
          : 'Não foi possível consultar as fotos históricas agora.'}</div>
      </div>`;
    return;
  }
  if (!total || !items.length) { slotEl.innerHTML = ''; return; }

  const render = () => {
    slotEl.innerHTML = `
      <div class="map-place-section">
        <span class="map-place-sec-label">Fotos históricas do lugar (${items.length} de ${total})</span>
        <div class="map-aliases-text">
          Fotografias Matson (Library of Congress) encontradas por “${escapeHtml(usedName)}”;
          título original da foto, em inglês, como catalogado. Miniaturas carregam sob demanda (online);
          direitos declarados em cada foto.
        </div>
        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:8px;">
          ${items.map(fotoHistoricaItemHtml).join('')}
        </div>
        ${items.length < total
          ? buildAutoLoadSentinelHtml({ id: 'mpc-fotos-hist-more', text: `Carregando mais fotos (${total - items.length} restantes)…` })
          : ''}
      </div>`;
    hydrateFotoThumbs(slotEl, cardEl);
    bindAutoLoadSentinel(slotEl, '#mpc-fotos-hist-more', async () => {
      if (seq !== cardRenderSeq) return;
      const prevScroll = cardEl ? cardEl.scrollTop : 0;
      try {
        const page = await fotosHistoricasBusca(usedName, FOTOS_HIST_PAGE, items.length);
        if (seq !== cardRenderSeq || !slotEl.isConnected) return;
        const more = page && Array.isArray(page.items) ? page.items : [];
        if (!more.length) total = items.length;
        else items = items.concat(more);
      } catch (err) {
        total = items.length;
      }
      render();
      if (cardEl) cardEl.scrollTop = prevScroll;
    }, { root: cardEl || undefined });
  };
  render();
}

export function renderLocationInfoCard(cardEl, {
  place: rawPlace,
  relations = null,
  showAllEvents = false,
  showAllPeople = false,
  photoModulesCount = 0,
  localPhotoCount = 0,
  isShowingCandidates = false,
  onClose = () => {},
  onToggleCandidates = () => {},
  onPanToCoords = () => {},
  onOpenJourneyStop = () => {},
  onJumpPlace = () => {},
  onOpenEvent = null,
  onOpenPerson = null,
  onShowMoreEvents = () => {},
  onShowMorePeople = () => {},
  onOpenLocalPhotos = () => {},
  onOpenAerialPlate = null
} = {}) {
  if (!cardEl || !rawPlace) return;
  ensureMapPlaceCardStyles();

  const seq = ++cardRenderSeq;
  const place = resolveEnrichedPlace(rawPlace) || rawPlace;
  const ftMeta = getFeatureTypeMeta(place.featureType);
  const precLabel = getPrecisionLabel(place.precision);
  const confMeta = getConfidenceMeta(place.confidence, place.trend);
  const cleanModernRaw = /unknown location|unidentifiable/i.test(String(place.modernName || ''))
    ? ''
    : cleanXmlPlaceLabel(place.modernName);
  const modernDisplay = getModifierLabel(place.modifier, cleanModernRaw);
  const radiusLabel = formatRadiusLabel(place.radiusMeters);
  const aliases = formatDisplayAliases(place);
  const hierarchy = getPlaceHierarchy(place);
  const extLinks = getPlaceExternalLinks(place);
  const historicalVariants = getHistoricalNameVariants(place);
  const extMeta = getPlaceExtendedMetadata(place);
  const journeyHits = findJourneysForPlace(place);
  const aerialPlates = getAerialPlatesForPlace(place, { limit: 8 });
  const obPhotos = getOpenBiblePhotosForPlace(place.datasetIndex);
  const coordDms = formatCoord(place.lat, place.lng);
  const coordDec = formatDecimalCoord(place.lat, place.lng);

  const placeJumpTargets = [];
  const registerPlaceJump = (p) => {
    const idx = placeJumpTargets.length;
    placeJumpTargets.push(p);
    return idx;
  };
  const journeyStopTargets = [];

  const showEnName = Boolean(
    place.nameEn && normalizeAscii(place.nameEn) !== normalizeAscii(place.name)
  );

  const headingHtml = `
    <div class="map-place-title-row">
      <strong>${escapeHtml(place.name)}</strong>
      ${showEnName ? `<span class="map-place-en">(${escapeHtml(place.nameEn)})</span>` : ''}
    </div>
  `;

  const histSpan = extMeta ? formatHistoricSpan(extMeta.startYear, extMeta.endYear) : '';
  const confBadgeHtml = confMeta
    ? (
      `<span class="mpc-conf-badge mpc-conf-badge--${escapeHtml(confMeta.tier)}" title="Índice acadêmico OpenBible.info (${confMeta.score}/1000)${place.sourceCount ? ` baseado em ${place.sourceCount} fontes` : ''}">` +
        `${escapeHtml(confMeta.label)} • ${confMeta.percent}%` +
        (confMeta.trend > 0 ? ' &#8599;' : (confMeta.trend < 0 ? ' &#8600;' : '')) +
      '</span>'
    )
    : '';

  const badgesHtml = `
    <div class="map-place-badges">
      <span class="map-ft-badge">${escapeHtml(ftMeta.icon)} ${escapeHtml(ftMeta.label)}</span>
      ${confBadgeHtml}
      ${precLabel ? `<span class="map-prec-badge">${escapeHtml(precLabel)}</span>` : ''}
      ${histSpan ? `<span class="map-prec-badge">${escapeHtml(histSpan)}</span>` : ''}
      ${place.sourceCount > 0 ? `<span class="map-variant-chip">${place.sourceCount} ${place.sourceCount === 1 ? 'fonte' : 'fontes'}</span>` : ''}
    </div>
  `;

  const modernSiteHtml = (modernDisplay || radiusLabel || (confMeta && confMeta.trendLabel))
    ? `
      <div class="mpc-modern-box">
        ${modernDisplay ? `<div><strong>Sítio moderno / arqueológico:</strong> ${escapeHtml(modernDisplay)}</div>` : ''}
        ${radiusLabel ? `<div><strong>Área aproximada:</strong> raio de ~${escapeHtml(radiusLabel)} destacado no mapa</div>` : ''}
        ${confMeta && confMeta.trendLabel ? `<div style="font-size:11.2px;color:var(--map-muted);">Tendência acadêmica: ${escapeHtml(confMeta.trendLabel)}</div>` : ''}
      </div>
    `
    : '';

  const coordRowHtml = coordDms
    ? `
      <div class="map-coord-row">
        <span><strong>Coordenadas:</strong> ${escapeHtml(coordDms)} (${escapeHtml(coordDec)})</span>
        <button type="button" class="map-mini-action" id="map-copy-coords" data-copy-coord="${escapeHtml(coordDec)}">Copiar</button>
      </div>
    `
    : '';

  const candidates = Array.isArray(place.candidates) ? place.candidates : [];
  const candidatesHtml = candidates.length
    ? `
      <div class="map-place-section">
        <div class="mpc-cand-header">
          <span class="map-place-sec-label">Identificações alternativas (${candidates.length})</span>
          <button type="button" class="mpc-cand-toggle-btn${isShowingCandidates ? ' is-active' : ''}" id="mpc-toggle-candidates">
            ${isShowingCandidates ? 'Ocultar candidatas' : 'Ver candidatas no mapa'}
          </button>
        </div>
        <div class="mpc-cand-list">
          ${candidates.map((cand, idx) => {
            const cMeta = getConfidenceMeta(cand.confidence);
            const cleanCandName = cleanXmlPlaceLabel(cand.name);
            const cLabel = getModifierLabel(cand.modifier, cleanCandName) || cleanCandName;
            const pctStr = cMeta && cMeta.percent > 0 ? `${cMeta.percent}%` : `#${idx + 2}`;
            return `
              <button type="button" class="mpc-cand-row" data-mpc-cand-idx="${idx}">
                <span>#${idx + 2} ${escapeHtml(cLabel)}</span>
                <span class="mpc-cand-pct">${escapeHtml(pctStr)}</span>
              </button>
            `;
          }).join('')}
        </div>
      </div>
    `
    : '';

  const translatedComment = extMeta && extMeta.comment
    ? translateHistoricalCommentPt(extMeta.comment)
    : '';
  const extNoteHtml = translatedComment
    ? `
      <div class="map-place-section">
        <span class="map-place-sec-label">Nota histórica (acervo offline)</span>
        <div class="map-aliases-text">${escapeHtml(translatedComment)}</div>
      </div>
    `
    : '';

  const journeysHtml = journeyHits.length
    ? `
      <div class="map-place-section">
        <span class="map-place-sec-label">Rotas bíblicas neste local (${journeyHits.length})</span>
        <div class="map-chips-wrap">
          ${journeyHits.map((hit) => {
            const firstStop = hit.stops[0];
            const stopIndex = (hit.journey.stops || []).indexOf(firstStop);
            const tIdx = journeyStopTargets.length;
            journeyStopTargets.push({
              journeyId: hit.journey.id,
              stopIndex: stopIndex >= 0 ? stopIndex : 0
            });
            const refHint = firstStop && Array.isArray(firstStop.acts) && firstStop.acts[0]
              ? ` (${firstStop.acts[0].label})`
              : '';
            return `
              <button
                type="button"
                class="map-journey-chip"
                style="--mj-color:${escapeHtml(hit.journey.color || '#2561a0')};"
                data-map-open-journey="${tIdx}"
              >${escapeHtml(hit.journey.shortName)}${escapeHtml(refHint)}</button>
            `;
          }).join('')}
        </div>
      </div>
    `
    : '';

  const aerialHtml = aerialPlates.length
    ? `
      <div class="map-place-section">
        <span class="map-place-sec-label">Fotos Aéreas Históricas 1917–1925 (${aerialPlates.length})</span>
        <div class="mpc-aerial-strip" id="mpc-aerial-strip">
          ${aerialPlates.map((pl, idx) => `
            <button type="button" class="mpc-aerial-card" data-mpc-aerial-idx="${idx}">
              <div class="mpc-aerial-head">
                <span>Prancha ${escapeHtml(pl.plate)}</span>
                <span class="mpc-aerial-saved-pill hidden" data-mpc-aerial-saved="${idx}">Offline ✓</span>
              </div>
              <div class="mpc-aerial-title">${escapeHtml(pl.titlePt)}</div>
              <div class="mpc-aerial-foot">
                <span>Dalman 1925</span>
              </div>
            </button>
          `).join('')}
        </div>
      </div>
    `
    : '';

  const obPhotosHtml = obPhotos.length
    ? `
      <div class="map-place-section">
        <span class="map-place-sec-label">Fotos reais (OpenBible / Wikimedia) (${obPhotos.length})</span>
        <div class="mpc-ob-photos-strip" id="mpc-ob-photos-strip">
          ${obPhotos.map((ph, idx) => {
            const ep = resolvePhotoEndpoints(ph);
            const capPt = translatePhotoCaptionPt(ph.caption) || ph.credit || 'Wikimedia Commons';
            return `
              <div class="mpc-ob-photo-card" data-mpc-ob-idx="${idx}">
                <img
                  class="mpc-ob-photo-thumb"
                  src="${escapeHtml(ep.thumbUrl || ep.fullUrl)}"
                  alt="${escapeHtml(capPt || place.name)}"
                  loading="lazy"
                />
                <div class="mpc-ob-photo-fallback hidden" data-mpc-ob-fallback="1">
                  <span>Foto indisponível agora</span>
                  <button type="button" class="mpc-ob-retry-btn" data-mpc-ob-retry="1">Tentar novamente</button>
                </div>
                <div class="mpc-ob-photo-cap" title="${escapeHtml(capPt)}">
                  ${escapeHtml(capPt)}
                </div>
                <div class="mpc-ob-photo-actions">
                  <button type="button" class="mpc-ob-save-btn" data-mpc-ob-save="1">Salvar offline</button>
                  <button type="button" class="map-mini-action hidden" data-mpc-ob-rm="1" title="Remover do cache">&times;</button>
                </div>
              </div>
            `;
          }).join('')}
        </div>
      </div>
    `
    : '';

  const aliasesHtml = aliases.length
    ? `
      <div class="map-place-section">
        <span class="map-place-sec-label">Também conhecido como</span>
        <div class="map-aliases-text">${escapeHtml(aliases.join(', '))}</div>
      </div>
    `
    : '';

  const seenVariantKeys = new Set([normalizeAscii(place.name), normalizeAscii(place.nameEn || '')].filter(Boolean));
  const filteredVariants = [];
  for (const v of historicalVariants) {
    const rawName = String((v && v.name) || '').trim();
    if (!rawName || isInternalRecordId(rawName)) continue;
    const rawLangLow = String((v && v.lang) || '').trim().toLowerCase();
    const isEnglishOrEmpty = !rawLangLow || rawLangLow === 'en' || rawLangLow === 'eng';
    const displayName = isEnglishOrEmpty ? translateVariantToPt(rawName) : rawName;
    const norm = normalizeAscii(displayName);
    if (!norm || seenVariantKeys.has(norm)) continue;
    seenVariantKeys.add(norm);
    filteredVariants.push({
      name: displayName,
      langPt: translateLangCode(v && v.lang),
      source: v && v.source ? String(v.source).trim() : ''
    });
  }

  const variantsHtml = filteredVariants.length
    ? `
      <div class="map-place-section">
        <span class="map-place-sec-label">Variantes históricas (nomes antigos)</span>
        <div class="map-chips-wrap">
          ${filteredVariants.slice(0, 8).map((v) => {
            const meta = [v.langPt, v.source].filter(Boolean).join(' • ');
            return `
              <span class="map-variant-chip">
                <span>${escapeHtml(v.name)}</span>
                ${meta ? `<span class="map-variant-meta">${escapeHtml(meta)}</span>` : ''}
              </span>
            `;
          }).join('')}
        </div>
      </div>
    `
    : '';

  const hierarchyBlocks = [];
  if (hierarchy.ancestors.length) {
    const trailItems = [
      `<span class="map-hier-current">${escapeHtml(place.name)}</span>`,
      ...hierarchy.ancestors.map((anc) => {
        const jIdx = registerPlaceJump(anc);
        return `<button type="button" class="map-place-rel-chip" data-map-jump-place="${jIdx}">${escapeHtml(anc.name)}</button>`;
      })
    ];
    hierarchyBlocks.push(`
      <div class="map-place-section">
        <span class="map-place-sec-label">Localização hierárquica (parte de)</span>
        <div class="map-hier-trail">${trailItems.join('<span class="map-hier-sep">&rarr;</span>')}</div>
      </div>
    `);
  }

  if (hierarchy.children.length) {
    const shownChildren = hierarchy.children.slice(0, 12);
    hierarchyBlocks.push(`
      <div class="map-place-section">
        <span class="map-place-sec-label">Locais contidos aqui (${hierarchy.children.length})</span>
        <div class="map-chips-wrap">
          ${shownChildren.map((ch) => {
            const jIdx = registerPlaceJump(ch);
            const cIcon = getFeatureTypeMeta(ch.featureType).icon;
            return `<button type="button" class="map-place-rel-chip" data-map-jump-place="${jIdx}">${escapeHtml(cIcon)} ${escapeHtml(ch.name)}</button>`;
          }).join('')}
        </div>
      </div>
    `);
  }

  if (hierarchy.nearby.length) {
    hierarchyBlocks.push(`
      <div class="map-place-section">
        <span class="map-place-sec-label">Locais próximos (${hierarchy.nearby.length})</span>
        <div class="map-chips-wrap">
          ${hierarchy.nearby.slice(0, 8).map((np) => {
            const jIdx = registerPlaceJump(np);
            const nIcon = getFeatureTypeMeta(np.featureType).icon;
            return `<button type="button" class="map-place-rel-chip" data-map-jump-place="${jIdx}">${escapeHtml(nIcon)} ${escapeHtml(np.name)}</button>`;
          }).join('')}
        </div>
      </div>
    `);
  }

  const verseRefs = getPlaceVerseRefs(place);
  let shownVerseRefs = Math.min(INITIAL_VERSE_REFS_PREVIEW, verseRefs.total);
  const buildVerseRefsBodyHtml = (limit) => {
    let budget = limit;
    const blocks = [];
    for (const group of verseRefs.books) {
      if (budget <= 0) break;
      const shown = group.refs.slice(0, budget);
      budget -= shown.length;
      blocks.push(`
        <div class="mpc-verse-book">
          <span class="mpc-verse-book-name">${escapeHtml(getBookName(group.book))} <span class="mpc-verse-book-count">(${group.refs.length})</span></span>
          <div class="map-chips-wrap">
            ${shown.map((ref) => `
              <button
                type="button"
                class="map-place-rel-chip"
                data-bible-ref="${group.book}.${ref.chapter}.${ref.verse}"
                title="${escapeHtml(formatReference(group.book, ref.chapter, ref.verse))}"
              >${ref.chapter}:${ref.verse}</button>
            `).join('')}
          </div>
        </div>
      `);
    }
    return blocks.join('');
  };
  const buildVerseMoreRowHtml = () => {
    const remaining = verseRefs.total - shownVerseRefs;
    return remaining > 0
      ? buildAutoLoadSentinelHtml({ id: 'mpc-verse-more', text: `Carregando mais versículos (${remaining} restantes)…` })
      : '';
  };
  const verseRefsSectionHtml = verseRefs.total
    ? `
      <div class="map-place-section">
        <span class="map-place-sec-label">Versículos onde aparece (${verseRefs.total})</span>
        <div id="mpc-verse-refs-body">${buildVerseRefsBodyHtml(shownVerseRefs)}</div>
        <div class="mpc-verse-more-row" id="mpc-verse-more-row">${buildVerseMoreRowHtml()}</div>
      </div>
    `
    : '';

  const creditHtml = `
    <div class="mpc-credit">
      Dados geográficos: <a href="https://www.openbible.info/geo/" target="_blank" rel="noopener noreferrer">OpenBible.info (CC BY)</a> e <a href="https://github.com/robertrouse/theographic-bible-metadata" target="_blank" rel="noopener noreferrer">Theographic</a>${place.enrichment ? '; identificações e confiança: OpenBible Geocoding Data (CC BY 4.0)' : ''}; ocupação arqueológica: Titolo &amp; Palmisano, From Villages to Empires (CC BY 4.0)
    </div>
  `;

  let eventsSectionHtml = '';
  let peopleSectionHtml = '';

  if (relations && relations.loading) {
    eventsSectionHtml = `
      <div class="map-place-section">
        <span class="map-place-sec-label">Eventos e pessoas neste local</span>
        <div class="map-place-loading">Carregando vínculos históricos...</div>
      </div>
    `;
  } else if (relations) {
    const evList = Array.isArray(relations.events) ? relations.events : [];
    if (evList.length) {
      const shownEvs = showAllEvents ? evList : evList.slice(0, INITIAL_EVENTS_PREVIEW);
      const extraEvs = Math.max(0, evList.length - shownEvs.length);
      eventsSectionHtml = `
        <div class="map-place-section">
          <span class="map-place-sec-label">Eventos ocorridos aqui (${relations.totalEvents || evList.length})</span>
          <div class="map-linked-list">
            ${shownEvs.map((ev) => {
              const metaBits = [ev.yearLabel, ev.firstRangeLabel].filter(Boolean).join(' • ');
              return `
                <button type="button" class="map-linked-event" data-map-open-event="${ev.id}">
                  <span class="map-linked-ev-left">
                    <span class="map-linked-ev-dot" style="background:${escapeHtml(ev.eraColor || '#2561a0')};"></span>
                    <span class="map-linked-ev-text">
                      <span class="map-linked-ev-title">${escapeHtml(ev.title)}</span>
                      ${metaBits ? `<span class="map-linked-ev-meta">${escapeHtml(metaBits)}</span>` : ''}
                    </span>
                  </span>
                  <span style="color:var(--map-muted);">&rsaquo;</span>
                </button>
              `;
            }).join('')}
            ${extraEvs > 0
              ? buildAutoLoadSentinelHtml({ id: 'map-more-events', text: `Carregando mais eventos (${extraEvs} restantes)...` })
              : ''}
          </div>
        </div>
      `;
    }

    const bornList = Array.isArray(relations.born) ? relations.born : [];
    const diedList = Array.isArray(relations.died) ? relations.died : [];
    const peopleBlocks = [];
    if (bornList.length) {
      const shownBorn = showAllPeople ? bornList : bornList.slice(0, INITIAL_PEOPLE_PREVIEW);
      const extraBorn = Math.max(0, bornList.length - shownBorn.length);
      peopleBlocks.push(`
        <div class="map-place-section">
          <span class="map-place-sec-label">Nascidos aqui (${relations.totalBorn || bornList.length})</span>
          <div class="map-chips-wrap">
            ${shownBorn.map((p) => `
              <button type="button" class="map-person-chip map-person-chip--born" data-map-open-person="${p.id}">
                <span>${escapeHtml(p.name)}</span>
                ${p.lifespanLabel ? `<span class="map-person-chip-sub">• ${escapeHtml(p.lifespanLabel)}</span>` : ''}
              </button>
            `).join('')}
            ${extraBorn > 0
              ? buildAutoLoadSentinelHtml({ id: 'map-more-born', text: `Carregando mais pessoas (${extraBorn} restantes)…` })
              : ''}
          </div>
        </div>
      `);
    }
    if (diedList.length) {
      const shownDied = showAllPeople ? diedList : diedList.slice(0, INITIAL_PEOPLE_PREVIEW);
      const extraDied = Math.max(0, diedList.length - shownDied.length);
      peopleBlocks.push(`
        <div class="map-place-section">
          <span class="map-place-sec-label">Falecidos aqui (${relations.totalDied || diedList.length})</span>
          <div class="map-chips-wrap">
            ${shownDied.map((p) => `
              <button type="button" class="map-person-chip map-person-chip--died" data-map-open-person="${p.id}">
                <span>${escapeHtml(p.name)}</span>
                ${p.lifespanLabel ? `<span class="map-person-chip-sub">• ${escapeHtml(p.lifespanLabel)}</span>` : ''}
              </button>
            `).join('')}
            ${extraDied > 0
              ? buildAutoLoadSentinelHtml({ id: 'map-more-died', text: `Carregando mais pessoas (${extraDied} restantes)…` })
              : ''}
          </div>
        </div>
      `);
    }
    peopleSectionHtml = peopleBlocks.join('');
  }

  const gMapsLinks = (Number.isFinite(Number(place.lat)) && Number.isFinite(Number(place.lon)))
    ? buildGoogleMapsExternalLinks(place.lat, place.lon, place.name)
    : null;
  const gMapsSatImg = gMapsLinks ? buildGoogleMapsStaticSatelliteUrl(place.lat, place.lon, { zoom: 14, width: 420, height: 190 }) : '';
  const gMapsSvImg = gMapsLinks ? buildGoogleMapsStreetViewImageUrl(place.lat, place.lon, { width: 420, height: 190 }) : '';

  const googleMapsSectionHtml = gMapsLinks
    ? `
      <div class="map-place-section">
        <span class="map-place-sec-label">Google Maps HD &amp; Vídeos do Local (online)</span>
        ${gMapsSatImg ? `
          <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:8px;margin-bottom:8px;">
            <a href="${escapeHtml(gMapsLinks.satelliteUrl)}" target="_blank" rel="noopener noreferrer" style="display:block;border-radius:8px;overflow:hidden;border:1px solid var(--border);text-decoration:none;">
              <img src="${escapeHtml(gMapsSatImg)}" alt="Satélite HD de ${escapeHtml(place.name)}" loading="lazy" style="width:100%;height:110px;object-fit:cover;display:block;" onerror="this.parentElement.style.display='none'" />
              <div style="padding:4px 8px;font-size:11.5px;font-weight:600;color:var(--text-main);background:var(--bg-app);">Satélite / Relevo HD ↗</div>
            </a>
            ${gMapsSvImg ? `
              <a href="${escapeHtml(gMapsLinks.streetViewUrl)}" target="_blank" rel="noopener noreferrer" style="display:block;border-radius:8px;overflow:hidden;border:1px solid var(--border);text-decoration:none;">
                <img src="${escapeHtml(gMapsSvImg)}" alt="Street View de ${escapeHtml(place.name)}" loading="lazy" style="width:100%;height:110px;object-fit:cover;display:block;" onerror="this.parentElement.style.display='none'" />
                <div style="padding:4px 8px;font-size:11.5px;font-weight:600;color:var(--text-main);background:var(--bg-app);">Street View 360° ↗</div>
              </a>
            ` : ''}
          </div>
        ` : ''}
        <div class="map-chips-wrap">
          <a class="map-ext-link" href="${escapeHtml(gMapsLinks.satelliteUrl)}" target="_blank" rel="noopener noreferrer">Satélite HD &#8599;</a>
          <a class="map-ext-link" href="${escapeHtml(gMapsLinks.streetViewUrl)}" target="_blank" rel="noopener noreferrer">Street View 360° &#8599;</a>
          <button type="button" class="map-place-rel-chip" id="mpc-open-youtube">Vídeos / Arqueologia (YouTube)</button>
        </div>
      </div>
    `
    : '';

  const extLinksHtml = extLinks.length
    ? `
      <div class="map-place-section">
        <span class="map-place-sec-label">Fontes geográficas externas (online)</span>
        <div class="map-chips-wrap">
          ${extLinks.map((lnk) => (
            `<a class="map-ext-link" href="${escapeHtml(lnk.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(lnk.label)} &#8599;</a>`
          )).join('')}
        </div>
      </div>
    `
    : '';

  const localPhotosBtnHtml = photoModulesCount > 0
    ? `<div class="map-place-section"><button type="button" class="primary-btn" id="map-info-open-photos">Ver fotos locais${localPhotoCount > 0 ? ` (${localPhotoCount})` : ''}</button></div>`
    : '';

  cardEl.classList.remove('hidden');
  cardEl.innerHTML = `
    <div class="map-info-card-head">
      ${headingHtml}
      <button type="button" class="map-ctrl-btn" id="map-info-close">&times;</button>
    </div>
    ${badgesHtml}
    <div style="font-size:13px;line-height:1.45;">${escapeHtml(place.info || 'Localização bíblica cadastrada no atlas.')}</div>
    ${modernSiteHtml}
    ${coordRowHtml}
    ${candidatesHtml}
    ${enrichmentSectionHtml(place)}
    <div id="mpc-occupation-slot"></div>
    ${extNoteHtml}
    ${journeysHtml}
    ${aerialHtml}
    ${obPhotosHtml}
    <div id="mpc-epigrafia-slot"></div>
    <div id="mpc-fotos-historicas-slot"></div>
    ${googleMapsSectionHtml}
    ${aliasesHtml}
    ${variantsHtml}
    ${hierarchyBlocks.join('')}
    ${verseRefsSectionHtml}
    ${eventsSectionHtml}
    ${peopleSectionHtml}
    ${extLinksHtml}
    ${localPhotosBtnHtml}
    ${creditHtml}
  `;

  cardEl.querySelector('#mpc-open-youtube')?.addEventListener('click', () => {
    openYouTubeStudyVideosDialog({
      initialQuery: `arqueologia bíblica ${place.name}`,
      title: `Vídeos sobre ${place.name}`
    });
  });

  cardEl.querySelector('#map-info-close')?.addEventListener('click', onClose);

  cardEl.querySelector('#map-copy-coords')?.addEventListener('click', async (ev) => {
    const val = ev.currentTarget.getAttribute('data-copy-coord') || '';
    const ok = await copyTextToClipboard(val);
    eventBus.emit(EVENTS.TOAST, ok ? `Coordenadas copiadas: ${val}` : val);
  });

  cardEl.querySelector('#mpc-toggle-candidates')?.addEventListener('click', () => {
    onToggleCandidates(place);
  });

  cardEl.querySelectorAll('[data-mpc-cand-idx]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.getAttribute('data-mpc-cand-idx'));
      const cand = candidates[idx];
      if (!cand) return;
      if (!isShowingCandidates) {
        onToggleCandidates(place);
      }
      onPanToCoords(cand.lat, cand.lng, 10);
    });
  });

  cardEl.querySelectorAll('[data-map-open-journey]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.getAttribute('data-map-open-journey'));
      const target = journeyStopTargets[idx];
      if (target) onOpenJourneyStop(target.journeyId, target.stopIndex);
    });
  });

  cardEl.querySelectorAll('[data-mpc-aerial-idx]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.getAttribute('data-mpc-aerial-idx'));
      const plate = aerialPlates[idx];
      if (!plate) return;
      if (typeof onOpenAerialPlate === 'function') {
        onOpenAerialPlate(plate.id, place);
      } else {
        onOpenLocalPhotos();
      }
    });
  });

  cardEl.querySelectorAll('[data-map-jump-place]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.getAttribute('data-map-jump-place'));
      const target = placeJumpTargets[idx];
      if (target) onJumpPlace(target);
    });
  });

  cardEl.querySelectorAll('[data-map-open-event]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const eventId = Number(btn.getAttribute('data-map-open-event')) || 0;
      if (eventId && typeof onOpenEvent === 'function') onOpenEvent(eventId);
    });
  });

  cardEl.querySelectorAll('[data-map-open-person]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const personId = Number(btn.getAttribute('data-map-open-person')) || 0;
      if (personId && typeof onOpenPerson === 'function') onOpenPerson(personId);
    });
  });

  bindAutoLoadSentinel(cardEl, '#map-more-events', () => {
    const prevScroll = cardEl.scrollTop;
    if (typeof onShowMoreEvents === 'function') onShowMoreEvents();
    window.requestAnimationFrame(() => {
      if (cardEl) cardEl.scrollTop = prevScroll;
    });
  }, { root: cardEl });
  for (const sel of ['#map-more-born', '#map-more-died']) {
    bindAutoLoadSentinel(cardEl, sel, () => {
      const prevScroll = cardEl.scrollTop;
      if (typeof onShowMorePeople === 'function') onShowMorePeople();
      window.requestAnimationFrame(() => { if (cardEl) cardEl.scrollTop = prevScroll; });
    }, { root: cardEl });
  }
  // Chips de versículo usam data-bible-ref: o clique é tratado pelo mecanismo
  // global de referências (bible-refs.js), que abre a passagem no leitor.
  const bindVerseMoreSentinel = () => {
    bindAutoLoadSentinel(cardEl, '#mpc-verse-more', () => {
      const prevScroll = cardEl.scrollTop;
      shownVerseRefs = Math.min(verseRefs.total, shownVerseRefs + VERSE_REFS_PAGE_SIZE);
      const bodyEl = cardEl.querySelector('#mpc-verse-refs-body');
      if (bodyEl) bodyEl.innerHTML = buildVerseRefsBodyHtml(shownVerseRefs);
      const rowEl = cardEl.querySelector('#mpc-verse-more-row');
      if (rowEl) rowEl.innerHTML = buildVerseMoreRowHtml();
      cardEl.scrollTop = prevScroll;
      bindVerseMoreSentinel();
    }, { root: cardEl });
  };
  bindVerseMoreSentinel();
  cardEl.querySelector('#map-info-open-photos')?.addEventListener('click', onOpenLocalPhotos);

  const aerialStrip = cardEl.querySelector('#mpc-aerial-strip');
  if (aerialStrip && aerialPlates.length) {
    hydrateAerialPlateBadges(aerialStrip, aerialPlates, seq);
  }

  cardEl.querySelectorAll('[data-mpc-ident-pan]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const lat = Number(btn.getAttribute('data-lat'));
      const lng = Number(btn.getAttribute('data-lng'));
      if (Number.isFinite(lat) && Number.isFinite(lng)) onPanToCoords(lat, lng, 10);
    });
  });

  const occupationSlot = cardEl.querySelector('#mpc-occupation-slot');
  if (occupationSlot) hydrateOccupationSection(occupationSlot, place, seq);

  hydrateEpigrafiaSection(cardEl.querySelector('#mpc-epigrafia-slot'), cardEl, place, seq);
  hydrateFotosHistoricasSection(cardEl.querySelector('#mpc-fotos-historicas-slot'), cardEl, place, seq);

  const obStrip = cardEl.querySelector('#mpc-ob-photos-strip');
  if (obStrip && obPhotos.length) {
    hydrateOpenBiblePhotoCards(obStrip, obPhotos, place.name, seq);
  }
}

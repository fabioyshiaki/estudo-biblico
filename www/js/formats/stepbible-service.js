/**
 * Serviço SQLite off-line exclusivo para a base `stepbible_data.db` (v3).
 * Fonte única: STEPBible/STEPBible-Data (Tyndale House, Cambridge — CC BY 4.0).
 *
 * Melhorias desta versão v3:
 * - Reparo automático de tags truncadas no TIPNR (ex.: `<strong="H0836">Asher</stron` -> link válido).
 * - Coerência rigorosa na Crítica Textual Multi-Tradição (reconcilia `edition_tag` com `editions`,
 *   distinguindo `Ortografia`, `Leitura divergente`, `Colchetes / Alt.`, `Só texto crítico` e `Só TR/Byz`).
 * - Suporte integral à tradução PT-BR sob demanda no cache permanente (`longtext` para verbetes
 *   `TBESH`/`TBESG` e fichas `TIPNR`; `note` para notas curtas de variantes; nomes PT-BR no TIPNR).
 * - Resumo leve por capítulo (`getStepBibleChapterSummary`) para a etiqueta unificada `STEPBible`.
 */

import { getBookName, formatReference } from '../core/canon.js';
import { comparePtText } from '../core/text-order.js';
import {
  initMaculaPtCache,
  getAllMaculaPtDisplayModes,
  getCachedMaculaPt,
  getMaculaPtDisplayMode
} from './macula-pt-cache.js';
import {
  formatGlossByDisplayMode,
  formatConditionalNoteByDisplayMode,
  translateSpeakerNamePt
} from './macula-pt-labels.js';
import {
  getInstalledExternalDb,
  queryExternalDbByPath
} from './external-dbs-service.js';

const MAX_STEP_VERSE_CACHE = 160;
const MAX_STEP_LEX_CACHE = 240;
const MAX_STEP_CHAPTER_CACHE = 40;

const stepVerseCache = new Map();
const stepLexiconCache = new Map();
const stepChapterCache = new Map();

const KNOWN_EDITION_TOKENS = Object.freeze([
  'NA28', 'NA27', 'THGNT', 'TYN', 'SBLGNT', 'SBL', 'WH', 'TREG', 'TR', 'BYZ', 'KJV', 'UBS5', 'UBS4'
]);

const EDITION_DISPLAY_LABELS = Object.freeze({
  NA28: 'NA28',
  NA27: 'NA27',
  THGNT: 'THGNT',
  TYN: 'Tyndale',
  SBLGNT: 'SBLGNT',
  SBL: 'SBLGNT',
  WH: 'WH',
  TREG: 'Tregelles',
  TR: 'TR',
  BYZ: 'Bizantino',
  KJV: 'KJV',
  UBS5: 'UBS5',
  UBS4: 'UBS4'
});

const TIPNR_KIND_PT = Object.freeze({
  person: { id: 'person', label: 'Pessoa', color: '#2563eb' },
  place: { id: 'place', label: 'Lugar', color: '#059669' },
  group: { id: 'group', label: 'Grupo / Povo', color: '#d97706' },
  other: { id: 'other', label: 'Outro', color: '#64748b' }
});

const OSIS_BOOK_MAP = Object.freeze({
  gen: 1, ge: 1, gn: 1,
  exo: 2, exod: 2, ex: 2,
  lev: 3, le: 3, lv: 3,
  num: 4, nu: 4, nm: 4,
  deu: 5, deut: 5, dt: 5,
  jos: 6, josh: 6,
  jdg: 7, judg: 7, jg: 7,
  rut: 8, ruth: 8, rth: 8,
  '1sa': 9, '1sam': 9,
  '2sa': 10, '2sam': 10,
  '1ki': 11, '1kgs': 11, '1kg': 11,
  '2ki': 12, '2kgs': 12, '2kg': 12,
  '1ch': 13, '1chr': 13,
  '2ch': 14, '2chr': 14,
  ezr: 15, ezra: 15,
  neh: 16, ne: 16,
  est: 17, esth: 17,
  job: 18, jb: 18,
  psa: 19, ps: 19, pss: 19,
  pro: 20, prov: 20, pr: 20,
  ecc: 21, eccl: 21, qoh: 21,
  sng: 22, sol: 22, song: 22, sos: 22, cant: 22,
  isa: 23, is: 23,
  jer: 24, je: 24,
  lam: 25, la: 25,
  ezk: 26, eze: 26, ezek: 26,
  dan: 27, da: 27, dn: 27,
  hos: 28, ho: 28,
  jol: 29, joe: 29, joel: 29,
  amo: 30, amos: 30, am: 30,
  oba: 31, obad: 31, ob: 31,
  jon: 32, jonah: 32,
  mic: 33, mi: 33,
  nam: 34, nah: 34, na: 34,
  hab: 35,
  zep: 36, zeph: 36,
  hag: 37, hg: 37,
  zec: 38, zech: 38,
  mal: 39,
  mat: 40, matt: 40, mt: 40,
  mrk: 41, mar: 41, mark: 41, mk: 41,
  luk: 42, lk: 42, luke: 42,
  jhn: 43, joh: 43, john: 43, jn: 43,
  act: 44, acts: 44, ac: 44,
  rom: 45, ro: 45, rm: 45,
  '1co': 46, '1cor': 46,
  '2co': 47, '2cor': 47,
  gal: 48, ga: 48,
  eph: 49, ep: 49,
  php: 50, phi: 50, phil: 50,
  col: 51,
  '1th': 52, '1thess': 52, '1thes': 52,
  '2th': 53, '2thess': 53, '2thes': 53,
  '1ti': 54, '1tim': 54,
  '2ti': 55, '2tim': 55,
  tit: 56, titus: 56,
  phm: 57, phlm: 57, phile: 57,
  heb: 58,
  jas: 59, jam: 59, jm: 59,
  '1pe': 60, '1pet': 60, '1pt': 60,
  '2pe': 61, '2pet': 61, '2pt': 61,
  '1jn': 62, '1jo': 62, '1joh': 62, '1john': 62,
  '2jn': 63, '2jo': 63, '2joh': 63, '2john': 63,
  '3jn': 64, '3jo': 64, '3joh': 64, '3john': 64,
  jud: 65, jude: 65,
  rev: 66, re: 66, rv: 66
});

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function lruSet(map, key, value, maxSize) {
  if (map.has(key)) map.delete(key);
  map.set(key, value);
  while (map.size > maxSize) {
    const oldestKey = map.keys().next().value;
    if (oldestKey === undefined) break;
    map.delete(oldestKey);
  }
}

export function clearStepBibleCache() {
  stepVerseCache.clear();
  stepLexiconCache.clear();
  stepChapterCache.clear();
}

export function buildStepLexiconCacheKey(dstrongOrEstrong) {
  const code = normalizeExtendedStrongCode(dstrongOrEstrong);
  return code ? `step_lex::${code}` : '';
}

export function buildStepTipnrCacheKey(uniqueName) {
  const clean = String(uniqueName || '').trim();
  return clean ? `step_tipnr::${clean}` : '';
}

function stripHtmlTags(rawHtml) {
  return String(rawHtml || '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(?:p|div|li)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function normalizeBaseStrongCode(raw) {
  const m = /^([HG])0*(\d{1,5})[A-Z]?$/i.exec(String(raw || '').trim());
  if (!m) return '';
  const num = Number(m[2]);
  return num > 0 ? `${m[1].toUpperCase()}${num}` : '';
}

function normalizeExtendedStrongCode(raw) {
  const m = /^([HG])0*(\d{1,5})([A-Za-z]?)$/i.exec(String(raw || '').trim());
  if (!m) return String(raw || '').trim().toUpperCase();
  const num = Number(m[2]);
  if (num <= 0) return '';
  return `${m[1].toUpperCase()}${String(num).padStart(4, '0')}${(m[3] || '').toUpperCase()}`;
}

function parseStepOsisRef(rawRef) {
  const m = /^([1-3]?[A-Za-z]{2,6})[.\s]+(\d{1,3})[.:](\d{1,3})/.exec(String(rawRef || '').trim());
  if (!m) return null;
  const key = m[1].toLowerCase().replace(/[^a-z0-9]+/g, '');
  const book = OSIS_BOOK_MAP[key] || 0;
  if (book < 1 || book > 66) return null;
  const chapter = Math.max(1, Number(m[2]) || 1);
  const verse = Math.max(1, Number(m[3]) || 1);
  return {
    book,
    chapter,
    verse,
    refPt: formatReference(book, chapter, verse)
  };
}

/**
 * Repara tags truncadas pelo limite de caracteres do TIPNR (ex.: `<strong="H0836">Asher</stron`
 * ou fragmento `<strong="H083` no fim da linha) antes da renderização em HTML ou texto limpo.
 */
export function repairTruncatedTipnrTags(rawText) {
  let s = String(rawText || '').trim();
  if (!s) return '';

  // Remove fragmento de tag de abertura cortada no fim (ex.: `, <strong="H083` ou `<br`)
  s = s.replace(/,\s*<(?!\/)[^>]*$/g, '').replace(/<(?!\/)[^>]*$/g, '');

  // Fecha automaticamente `<strong="...">Texto` ou `<ref="...">Texto` com fechamento truncado (`</stron`) ou ausente
  s = s.replace(
    /<(strong|ref)\s*=\s*["']([^"']+)["']\s*>([^<>]+)(?:<\/[a-z]*>?)?$/i,
    (_, tag, attr, inner) => `<${tag.toLowerCase()}="${attr}">${inner.trim()}</${tag.toLowerCase()}>`
  );

  // Remove qualquer resto solto de fechamento truncado no final (ex.: `</stron`)
  s = s.replace(/<\/[a-z]*$/i, '');

  return s.trim();
}

function translateTipnrDisplayName(rawName) {
  const orig = String(rawName || '').trim();
  if (!orig) return { orig: '', pt: '', display: '' };

  const mode = getMaculaPtDisplayMode('gloss');
  const staticPt = translateSpeakerNamePt(orig, { ignoreDisplayMode: true });
  const hasStaticDiff = Boolean(staticPt && staticPt.toLowerCase() !== orig.toLowerCase());
  const cachedGloss = !hasStaticDiff ? getCachedMaculaPt('gloss', orig) : '';
  const pt = hasStaticDiff ? staticPt : (cachedGloss || '');

  if (mode === 'orig' || !pt) {
    return { orig, pt, display: orig };
  }
  if (mode === 'both' && pt.toLowerCase() !== orig.toLowerCase()) {
    return { orig, pt, display: `${pt} (${orig})` };
  }
  return { orig, pt, display: pt };
}

/**
 * Limpa a marcação interna do TIPNR (`<ref=...>`, `<strong=...>`, `<br>`, `#`)
 * devolvendo texto legível para resumos e grounding da IA.
 */
function cleanTipnrPlainText(rawText) {
  const repaired = repairTruncatedTipnrTags(rawText);
  return repaired
    .replace(/(^|\s*•\s*)#+\s*/g, '$1')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<ref\s*=\s*["']([^"']+)["']\s*>([\s\S]*?)<\/ref>/gi, (_, attrRef, inner) => {
      const parsed = parseStepOsisRef(attrRef) || parseStepOsisRef(inner);
      return parsed ? parsed.refPt : String(inner || attrRef || '').trim();
    })
    .replace(/<strong\s*=\s*["']([^"']+)["']\s*>([\s\S]*?)<\/strong>/gi, (_, _code, inner) => String(inner || '').trim())
    .replace(/<[^>]+>/g, '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n[ \t]+/g, '\n')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * Converte a descrição do TIPNR (original ou já traduzida em PT-BR) em HTML 100% seguro,
 * transformando `<ref="Mat.1.1">...` em botão de navegação bíblica, `<strong="G2424G">...`
 * em botão clicável para o dicionário Strong e `<br>` em quebras de linha reais.
 */
export function formatTipnrRichHtml(rawText) {
  const src = repairTruncatedTipnrTags(rawText)
    .replace(/(^|\s*•\s*)#+\s*/g, '$1')
    .trim();
  if (!src) return '';

  const tokenRe = /(<br\s*\/?>|<ref\s*=\s*["']([^"']+)["']\s*>([\s\S]*?)<\/ref>|<strong\s*=\s*["']([^"']+)["']\s*>([\s\S]*?)<\/strong>)/gi;
  let out = '';
  let lastIdx = 0;
  let match;

  while ((match = tokenRe.exec(src)) !== null) {
    if (match.index > lastIdx) {
      out += escapeHtml(src.slice(lastIdx, match.index));
    }

    const fullTag = match[1];
    if (/^<br/i.test(fullTag)) {
      out += '<br>';
    } else if (match[2] !== undefined) {
      const refAttr = String(match[2] || '').trim();
      const refInner = String(match[3] || refAttr).trim();
      const parsed = parseStepOsisRef(refAttr) || parseStepOsisRef(refInner);
      if (parsed) {
        out += `<button type="button" class="mac-step-inline-link" data-step-jump="${parsed.book}:${parsed.chapter}:${parsed.verse}" title="Abrir ${escapeHtml(parsed.refPt)}">${escapeHtml(parsed.refPt)}</button>`;
      } else {
        out += `<strong>${escapeHtml(refInner)}</strong>`;
      }
    } else if (match[4] !== undefined) {
      const rawStrong = String(match[4] || '').trim().toUpperCase();
      const innerLabel = String(match[5] || rawStrong).trim();
      const baseStrong = normalizeBaseStrongCode(rawStrong);
      if (baseStrong) {
        out += `<button type="button" class="mac-step-inline-link mac-step-inline-link--strong" data-step-dict="${escapeHtml(baseStrong)}" data-step-dict-hint="strong" title="Abrir dicionário Strong (${escapeHtml(rawStrong)})">${escapeHtml(innerLabel)}</button>`;
      } else {
        out += `<strong>${escapeHtml(innerLabel)}</strong>`;
      }
    }

    lastIdx = tokenRe.lastIndex;
  }

  if (lastIdx < src.length) {
    out += escapeHtml(src.slice(lastIdx));
  }

  return out
    .replace(/\r?\n/g, '<br>')
    .replace(/(?:<br>\s*){3,}/g, '<br><br>')
    .replace(/\s*•\s*<br>/g, '<br>');
}

function extractEditionSigils(rawText) {
  const text = String(rawText || '').trim();
  if (!text) return [];
  const up = text.toUpperCase();
  const found = [];
  for (const tok of KNOWN_EDITION_TOKENS) {
    const re = new RegExp(`(?:^|[^A-Z0-9])${tok}(?:[^A-Z0-9]|$)`);
    if (re.test(up)) {
      const label = EDITION_DISPLAY_LABELS[tok] || tok;
      if (!found.includes(label)) found.push(label);
    }
  }
  return found;
}

function formatVariantNotePt(rawNote) {
  const clean = String(rawNote || '').trim();
  if (!clean) return { orig: '', display: '', secondary: '' };
  const info = formatConditionalNoteByDisplayMode(clean);
  if (info.isTranslated) {
    return {
      orig: info.orig,
      display: info.display,
      secondary: info.secondary
    };
  }
  // Fallback leve de preposições técnicas quando ainda não traduzido via IA
  const lightPt = clean
    .replace(/\bin:\s*/gi, 'em: ')
    .replace(/\bfor:\s*/gi, 'por: ');
  return {
    orig: clean,
    display: info.mode === 'orig' ? clean : lightPt,
    secondary: ''
  };
}

/**
 * Decodifica o marcador de crítica textual do STEPBible (`edition_tag` + `editions` + notas),
 * garantindo 100% de coerência entre o resumo em português, o selo colorido e os selos de edição.
 */
function analyzeStepTextualStatus(row) {
  const testament = String(row.testament || 'NT').toUpperCase();
  const surface = String(row.surface || '').trim();
  const tag = String(row.edition_tag || '').trim();
  const tagUp = tag.toUpperCase();

  // Extrai siglas prioritariamente da coluna oficial `editions` (evita contaminação com notas de variantes)
  let editionsRaw = String(row.editions || '').trim();
  let editionsList = extractEditionSigils(editionsRaw);
  if (!editionsList.length && row.expanded_info) {
    editionsList = extractEditionSigils(row.expanded_info);
    if (editionsList.length) editionsRaw = String(row.expanded_info || '').trim();
  }

  const meaningNote = String(row.meaning_variants || '').trim();
  const spellingNote = String(row.spelling_variants || '').trim();
  const meaningFmt = formatVariantNotePt(meaningNote);
  const spellingFmt = formatVariantNotePt(spellingNote);

  if (testament === 'OT') {
    const isStandardL = !tagUp || tagUp === 'L' || tagUp === 'WLC';
    const isKetiv = /K/i.test(tag) && !/WLC/i.test(tagUp);
    const isQere = /Q/i.test(tag);
    let summaryPt = 'Texto Massorético padrão (Códice de Leningrado / WLC)';
    let badgePt = '';
    let badgeColor = '#c2410c';

    if (isKetiv && isQere) {
      summaryPt = `Variante Massorética Ketiv/Qere (${tag})`;
      badgePt = 'Ketiv/Qere';
    } else if (isKetiv) {
      summaryPt = `Leitura Ketiv — forma escrita nos manuscritos (${tag})`;
      badgePt = 'Ketiv';
    } else if (isQere) {
      summaryPt = `Leitura Qere — forma lida na margem massorética (${tag})`;
      badgePt = 'Qere';
    } else if (!isStandardL) {
      summaryPt = `Marcador textual do AT (${tag})`;
      badgePt = tag;
    }

    const isVariant = !isStandardL || Boolean(meaningNote || spellingNote);
    return {
      isVariant,
      editionTag: tag,
      editionsList: editionsList.length ? editionsList : ['WLC (Leningrado)'],
      editionsRaw: editionsRaw || 'WLC (Leningrado)',
      summaryPt,
      badgePt,
      badgeColor,
      meaningVariants: meaningNote,
      meaningVariantsDisplay: meaningFmt.display,
      meaningVariantsSecondary: meaningFmt.secondary,
      spellingVariants: spellingNote,
      spellingVariantsDisplay: spellingFmt.display,
      spellingVariantsSecondary: spellingFmt.secondary
    };
  }

  // Novo Testamento (`TAGNT`): reconcilia `N`/`K`/`O`, colchetes `[[...` e `editionsList`
  const isConsensusTag = tagUp === 'NKO' || tagUp === 'NKOT' || tagUp === '';
  const isBracketed = surface.startsWith('[[') || surface.startsWith('[');

  const hasNaInEd = editionsList.some((e) => e === 'NA28' || e === 'NA27' || e === 'UBS5' || e === 'UBS4');
  const hasTrInEd = editionsList.some((e) => e === 'TR' || e === 'Bizantino' || e === 'KJV');
  const hasCritOtherInEd = editionsList.some((e) => e === 'SBLGNT' || e === 'WH' || e === 'Tregelles' || e === 'Tyndale');

  const hasN = /N/.test(tagUp);
  const hasK = /K/.test(tagUp);
  const hasO = /O/.test(tagUp);
  const hasMinorN = /\(N\)|\[N\]/.test(tagUp);
  const hasMinorK = /\(K\)|\[K\]/.test(tagUp);
  const hasMinorO = /\(O\)|\[O\]/.test(tagUp);

  const isVariant = !isConsensusTag || Boolean(meaningNote || spellingNote);

  let summaryPt = 'Consenso entre tradições (NA28, TR/Bizantino e SBLGNT/WH)';
  let badgePt = '';
  let badgeColor = '#c2410c';

  if (isVariant) {
    if (isConsensusTag && !meaningNote && spellingNote) {
      badgePt = 'Ortografia';
      badgeColor = '#0284c7';
      summaryPt = 'Presente em todas as principais tradições (NA28, TR/Bizantino e SBLGNT/WH), com variação ortográfica.';
    } else if (isConsensusTag && meaningNote) {
      badgePt = 'Variante de sentido';
      badgeColor = '#d97706';
      summaryPt = 'Presente nas principais tradições, com variante de sentido anotada na margem.';
    } else if (editionsList.length > 0) {
      const absentGroups = [];
      if (!hasNaInEd && !hasN) absentGroups.push('NA28/UBS');
      if (!hasTrInEd && !hasK) absentGroups.push('TR/Bizantino');
      if (!hasCritOtherInEd && !hasO) absentGroups.push('SBLGNT/WH/Treg');

      const minorGroups = [];
      if (hasMinorN) minorGroups.push('NA28/UBS');
      if (hasMinorK) minorGroups.push('TR/Bizantino');
      if (hasMinorO) minorGroups.push('SBLGNT/WH/Treg');

      const presentPrefix = (tagUp === 'O' && (hasNaInEd || isBracketed))
        ? 'Entre colchetes / final alternativo em'
        : 'Presente em';

      const parts = [`${presentPrefix}: ${editionsList.join(', ')}`];
      if (minorGroups.length) {
        parts.push(`${meaningNote ? 'Leitura divergente em' : 'Diferença menor/grafia em'}: ${minorGroups.join(', ')}`);
      }
      if (absentGroups.length) {
        parts.push(`Ausente em: ${absentGroups.join(', ')}`);
      }
      summaryPt = parts.join(' • ');

      if (tagUp === 'O' && (hasNaInEd || isBracketed)) {
        badgePt = 'Colchetes / Alt.';
        badgeColor = '#7c3aed';
      } else if (hasTrInEd && !hasNaInEd && !hasCritOtherInEd) {
        badgePt = 'Só TR/Byz';
        badgeColor = '#c2410c';
      } else if (!hasTrInEd && !hasK && (hasNaInEd || hasCritOtherInEd)) {
        badgePt = 'Só texto crítico';
        badgeColor = '#2563eb';
      } else if (meaningNote) {
        badgePt = `Leitura (${tag})`;
        badgeColor = '#d97706';
      } else if (hasMinorN || hasMinorK || hasMinorO) {
        badgePt = `Grafia (${tag})`;
        badgeColor = '#0284c7';
      } else {
        badgePt = tag ? `Var. (${tag})` : 'Variante';
      }
    } else {
      const present = [];
      const minor = [];
      const absent = [];
      if (hasN) (hasMinorN ? minor : present).push('NA28/UBS');
      else if (tagUp) absent.push('NA28/UBS');
      if (hasK) (hasMinorK ? minor : present).push('TR/Bizantino');
      else if (tagUp) absent.push('TR/Bizantino');
      if (hasO) (hasMinorO ? minor : present).push('SBL/WH/Treg');
      else if (tagUp) absent.push('SBL/WH/Treg');

      const parts = [];
      if (present.length) parts.push(`Presente em: ${present.join(', ')}`);
      if (minor.length) parts.push(`${meaningNote ? 'Leitura divergente em' : 'Diferença menor/grafia em'}: ${minor.join(', ')}`);
      if (absent.length) parts.push(`Ausente em: ${absent.join(', ')}`);
      summaryPt = parts.join(' • ') || `Variante textual (${tag || 'ver notas'})`;

      if (!hasK && (hasN || hasO)) {
        badgePt = 'Só texto crítico';
        badgeColor = '#2563eb';
      } else if (hasK && !hasN && !hasO) {
        badgePt = 'Só TR/Byz';
        badgeColor = '#c2410c';
      } else if (meaningNote) {
        badgePt = `Leitura (${tag})`;
        badgeColor = '#d97706';
      } else if (hasMinorN || hasMinorK || hasMinorO) {
        badgePt = `Grafia (${tag})`;
        badgeColor = '#0284c7';
      } else {
        badgePt = tag ? `Var. (${tag})` : 'Variante';
      }
    }
  }

  return {
    isVariant,
    editionTag: tag,
    editionsList,
    editionsRaw,
    summaryPt,
    badgePt,
    badgeColor,
    meaningVariants: meaningNote,
    meaningVariantsDisplay: meaningFmt.display,
    meaningVariantsSecondary: meaningFmt.secondary,
    spellingVariants: spellingNote,
    spellingVariantsDisplay: spellingFmt.display,
    spellingVariantsSecondary: spellingFmt.secondary
  };
}

function enrichStepToken(row) {
  const testament = String(row.testament || 'OT').toUpperCase();
  let surface = String(row.surface || '').trim() || '—';
  if (testament === 'OT' && /[\\/]/.test(surface)) {
    surface = surface.replace(/\\:|\/:/g, '').replace(/[\\/]/g, '').replace(/\s*\|$/, '').trim() || surface;
  }

  const rawGloss = String(row.gloss_en || '')
    .replace(/\s*[/\\]+\s*/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const glossInfo = formatGlossByDisplayMode(rawGloss);
  const crit = analyzeStepTextualStatus(row);

  return {
    id: Number(row.id) || 0,
    testament,
    sourceFile: String(row.source_file || (testament === 'OT' ? 'TAHOT' : 'TAGNT')),
    book: Number(row.book) || 0,
    chapter: Number(row.chapter) || 0,
    verse: Number(row.verse) || 0,
    posIdx: Number(row.pos_idx) || 0,
    refCode: String(row.ref_code || ''),
    surface,
    translit: String(row.translit || '').trim(),
    lemma: String(row.lemma || '').trim(),
    dstrong: String(row.dstrong || '').trim().toUpperCase(),
    rawDstrong: String(row.raw_dstrong || '').trim(),
    baseStrong: String(row.base_strong || '').trim().toUpperCase() || normalizeBaseStrongCode(row.dstrong),
    grammar: String(row.grammar || '').trim(),
    glossEn: glossInfo.orig,
    glossPt: glossInfo.pt,
    glossDisplay: glossInfo.display,
    glossSecondary: glossInfo.secondary,
    glossCombined: glossInfo.combined,
    glossDisplayMode: glossInfo.mode,
    editionTag: crit.editionTag,
    editionsList: crit.editionsList,
    editionsRaw: crit.editionsRaw,
    isRealVariant: crit.isVariant,
    variantBadgePt: crit.badgePt,
    variantBadgeColor: crit.badgeColor,
    variantSummaryPt: crit.summaryPt,
    meaningVariants: crit.meaningVariants,
    meaningVariantsDisplay: crit.meaningVariantsDisplay,
    meaningVariantsSecondary: crit.meaningVariantsSecondary,
    spellingVariants: crit.spellingVariants,
    spellingVariantsDisplay: crit.spellingVariantsDisplay,
    spellingVariantsSecondary: crit.spellingVariantsSecondary,
    expandedInfo: String(row.expanded_info || '').trim()
  };
}

function enrichLexiconRow(row) {
  const dstrong = String(row.dstrong || row.estrong || '').trim().toUpperCase();
  const estrong = String(row.estrong || dstrong).trim().toUpperCase();
  const baseStrong = String(row.base_strong || '').trim().toUpperCase() || normalizeBaseStrongCode(dstrong);
  const glossInfo = formatGlossByDisplayMode(row.gloss_en);
  const meaningPlain = stripHtmlTags(row.meaning_html);

  const meaningCacheKey = buildStepLexiconCacheKey(dstrong || estrong);
  const meaningPt = meaningCacheKey ? getCachedMaculaPt('longtext', meaningCacheKey) : '';
  const longMode = getMaculaPtDisplayMode('longtext');

  let meaningDisplay = meaningPlain;
  let meaningSecondary = '';
  if (longMode !== 'orig' && meaningPt) {
    meaningDisplay = meaningPt;
    if (longMode === 'both') meaningSecondary = meaningPlain;
  }

  return {
    id: Number(row.id) || 0,
    estrong,
    dstrong,
    ustrong: String(row.ustrong || '').trim().toUpperCase(),
    baseStrong,
    lang: String(row.lang || '').trim(),
    lemma: String(row.lemma || '').trim(),
    translit: String(row.translit || '').trim(),
    morph: String(row.morph || '').trim(),
    glossEn: glossInfo.orig,
    glossPt: glossInfo.pt,
    glossDisplay: glossInfo.display,
    glossSecondary: glossInfo.secondary,
    glossCombined: glossInfo.combined,
    meaningHtml: String(row.meaning_html || '').trim(),
    meaningPlain,
    meaningCacheKey,
    meaningPt,
    meaningDisplay,
    meaningSecondary,
    meaningDisplayMode: longMode,
    isMeaningTranslated: Boolean(meaningPt)
  };
}

function enrichProperNameRow(row) {
  const kindKey = String(row.entity_kind || 'person').trim().toLowerCase();
  const kindMeta = TIPNR_KIND_PT[kindKey] || TIPNR_KIND_PT.other;
  const strongExt = String(row.strong || '').trim().toUpperCase();
  const uniqueName = String(row.unique_name || '').trim();
  const rawDisplayName = String(row.display_name || '').trim();
  const nameInfo = translateTipnrDisplayName(rawDisplayName);

  const rawFull = String(row.full_desc || '').trim();
  const rawBrief = String(row.brief_desc || '').trim();
  const repairedSource = repairTruncatedTipnrTags(rawFull || rawBrief);

  const descCacheKey = buildStepTipnrCacheKey(uniqueName);
  const descPtRaw = descCacheKey ? getCachedMaculaPt('longtext', descCacheKey) : '';
  const longMode = getMaculaPtDisplayMode('longtext');

  const fullDescOrigPlain = cleanTipnrPlainText(repairedSource);
  const fullDescOrigHtml = formatTipnrRichHtml(repairedSource);
  const fullDescPtPlain = descPtRaw ? cleanTipnrPlainText(descPtRaw) : '';
  const fullDescPtHtml = descPtRaw ? formatTipnrRichHtml(descPtRaw) : '';

  let displayDescHtml = fullDescOrigHtml;
  let secondaryDescHtml = '';
  let displayDescPlain = fullDescOrigPlain;
  if (longMode !== 'orig' && fullDescPtHtml) {
    displayDescHtml = fullDescPtHtml;
    displayDescPlain = fullDescPtPlain || fullDescOrigPlain;
    if (longMode === 'both') secondaryDescHtml = fullDescOrigHtml;
  }

  const firstRefRaw = String(row.first_ref || '').trim();
  const firstRefParsed = parseStepOsisRef(firstRefRaw);

  return {
    id: Number(row.id) || 0,
    uniqueName,
    displayNameRaw: rawDisplayName,
    displayName: nameInfo.display || rawDisplayName,
    displayNamePt: nameInfo.pt || rawDisplayName,
    entityKind: kindMeta.id,
    entityKindLabelPt: kindMeta.label,
    entityColor: kindMeta.color,
    strong: strongExt,
    baseStrong: normalizeBaseStrongCode(strongExt),
    rawSourceDesc: repairedSource,
    descCacheKey,
    briefDesc: cleanTipnrPlainText(rawBrief),
    fullDesc: displayDescPlain,
    fullDescOrig: fullDescOrigPlain,
    fullDescHtml: fullDescOrigHtml,
    fullDescPtHtml,
    displayDescHtml,
    secondaryDescHtml,
    descDisplayMode: longMode,
    isDescTranslated: Boolean(descPtRaw),
    firstRef: firstRefParsed ? firstRefParsed.refPt : firstRefRaw,
    firstRefCoords: firstRefParsed || null,
    refsCount: Number(row.refs_count) || 0
  };
}

/**
 * Resumo leve por capítulo do `stepbible_data.db` para a etiqueta unificada `STEPBible`
 * no Leitor Bíblico e na Mesa Exegética (2 consultas rápidas por capítulo).
 */
export async function getStepBibleChapterSummary(book, chapter) {
  const b = Number(book) || 0;
  const c = Math.max(1, Number(chapter) || 1);
  if (b < 1 || b > 66) return { available: false, byVerse: {} };

  await initMaculaPtCache();
  const dbInfo = await getInstalledExternalDb('stepbible_data');
  if (!dbInfo || !dbInfo.path) return { available: false, byVerse: {} };

  const modes = getAllMaculaPtDisplayModes();
  const cacheKey = `${modes.gloss}:${dbInfo.lastModified}:${b}:${c}`;
  if (stepChapterCache.has(cacheKey)) {
    return stepChapterCache.get(cacheKey);
  }

  const [tokRows, pnRows] = await Promise.all([
    queryExternalDbByPath(
      dbInfo.path,
      `SELECT verse,
              COUNT(*) AS tok_cnt,
              SUM(CASE WHEN has_variant = 1 THEN 1 ELSE 0 END) AS var_cnt
       FROM step_tokens
       WHERE book = ? AND chapter = ?
       GROUP BY verse`,
      [b, c]
    ),
    queryExternalDbByPath(
      dbInfo.path,
      `SELECT r.verse, p.entity_kind, p.display_name
       FROM step_proper_name_refs r
       JOIN step_proper_names p ON p.id = r.entity_id
       WHERE r.book = ? AND r.chapter = ?
       ORDER BY r.verse ASC, p.entity_kind ASC, p.display_name ASC`,
      [b, c]
    )
  ]);

  const byVerse = {};
  const ensureSlot = (vn) => {
    const num = Number(vn) || 0;
    if (!num) return null;
    if (!byVerse[num]) {
      byVerse[num] = {
        tokenCount: 0,
        variantCount: 0,
        properNamesCount: 0,
        sampleNames: []
      };
    }
    return byVerse[num];
  };

  for (const r of tokRows) {
    const slot = ensureSlot(r.verse);
    if (!slot) continue;
    slot.tokenCount = Number(r.tok_cnt) || 0;
    slot.variantCount = Number(r.var_cnt) || 0;
  }

  pnRows.sort((a, b) => (Number(a.verse) - Number(b.verse))
    || String(a.entity_kind || '').localeCompare(String(b.entity_kind || ''), 'pt-BR')
    || comparePtText(a.display_name, b.display_name));
  for (const r of pnRows) {
    const slot = ensureSlot(r.verse);
    if (!slot) continue;
    slot.properNamesCount++;
    if (slot.sampleNames.length < 4) {
      const lbl = translateTipnrDisplayName(r.display_name).display;
      if (lbl && !slot.sampleNames.includes(lbl)) {
        slot.sampleNames.push(lbl);
      }
    }
  }

  const summary = {
    available: true,
    projectId: 'stepbible_data',
    book: b,
    chapter: c,
    testament: b <= 39 ? 'OT' : 'NT',
    byVerse
  };

  lruSet(stepChapterCache, cacheKey, summary, MAX_STEP_CHAPTER_CACHE);
  return summary;
}

/**
 * Consulta o verbete exato de Strong's Estendido (`dstrong`) e todos os homónimos
 * irmãos que partilham o mesmo `base_strong` em `TBESH`/`TBESG`.
 */
export async function getStepExtendedStrongGroup({ dstrong = '', baseStrong = '' } = {}) {
  await initMaculaPtCache();
  const dbInfo = await getInstalledExternalDb('stepbible_data');
  if (!dbInfo || !dbInfo.path) {
    return { available: false, primary: null, homonyms: [] };
  }

  const normExt = normalizeExtendedStrongCode(dstrong);
  const normBase = normalizeBaseStrongCode(baseStrong || normExt);
  if (!normExt && !normBase) {
    return { available: true, primary: null, homonyms: [] };
  }

  const displayModes = getAllMaculaPtDisplayModes();
  const cacheKey = `${displayModes.gloss}:${displayModes.longtext}:${dbInfo.lastModified}:${normExt}:${normBase}`;
  if (stepLexiconCache.has(cacheKey)) {
    return stepLexiconCache.get(cacheKey);
  }

  let rows = [];
  if (normBase) {
    rows = await queryExternalDbByPath(
      dbInfo.path,
      `SELECT id, estrong, dstrong, ustrong, base_strong, lang, lemma, translit, morph, gloss_en, meaning_html
       FROM step_lexicon
       WHERE base_strong = ? OR dstrong = ? OR estrong = ?
       ORDER BY dstrong ASC, id ASC
       LIMIT 40`,
      [normBase, normExt || normBase, normExt || normBase]
    );
  } else {
    rows = await queryExternalDbByPath(
      dbInfo.path,
      `SELECT id, estrong, dstrong, ustrong, base_strong, lang, lemma, translit, morph, gloss_en, meaning_html
       FROM step_lexicon
       WHERE dstrong = ? OR estrong = ?
       ORDER BY dstrong ASC, id ASC
       LIMIT 20`,
      [normExt, normExt]
    );
  }

  const homonyms = rows.map(enrichLexiconRow);
  const primary = homonyms.find((h) => h.dstrong === normExt)
    || homonyms.find((h) => h.estrong === normExt)
    || homonyms[0]
    || null;

  const result = {
    available: true,
    requestedDstrong: normExt,
    baseStrong: normBase,
    primary,
    homonyms
  };

  lruSet(stepLexiconCache, cacheKey, result, MAX_STEP_LEX_CACHE);
  return result;
}

/**
 * Carrega o pacote completo do STEPBible (Tyndale House) para um versículo dos 66 livros.
 */
export async function getStepBibleVerseBundle(book, chapter, verse) {
  const b = Number(book) || 0;
  const c = Math.max(1, Number(chapter) || 1);
  const v = Math.max(1, Number(verse) || 1);

  await initMaculaPtCache();
  const displayModes = getAllMaculaPtDisplayModes();
  const dbInfo = await getInstalledExternalDb('stepbible_data');

  if (!dbInfo || !dbInfo.path || b < 1 || b > 66) {
    return {
      available: false,
      projectId: 'stepbible_data',
      book: b,
      chapter: c,
      verse: v,
      refPt: formatReference(b, c, v),
      tokens: [],
      variants: [],
      properNames: []
    };
  }

  const cacheKey = `${displayModes.gloss}:${displayModes.note}:${displayModes.longtext}:${dbInfo.lastModified}:${b}:${c}:${v}`;
  if (stepVerseCache.has(cacheKey)) {
    return stepVerseCache.get(cacheKey);
  }

  const [tokenRows, pnRows] = await Promise.all([
    queryExternalDbByPath(
      dbInfo.path,
      `SELECT *
       FROM step_tokens
       WHERE book = ? AND chapter = ? AND verse = ?
       ORDER BY pos_idx ASC, id ASC`,
      [b, c, v]
    ),
    queryExternalDbByPath(
      dbInfo.path,
      `SELECT p.id, p.unique_name, p.display_name, p.entity_kind, p.strong,
              p.brief_desc, p.full_desc, p.first_ref, p.refs_count
       FROM step_proper_name_refs r
       JOIN step_proper_names p ON p.id = r.entity_id
       WHERE r.book = ? AND r.chapter = ? AND r.verse = ?
       ORDER BY p.entity_kind ASC, p.display_name ASC`,
      [b, c, v]
    )
  ]);

  const tokens = tokenRows.map(enrichStepToken);
  pnRows.sort((a, b) => String(a.entity_kind || '').localeCompare(String(b.entity_kind || ''), 'pt-BR')
    || comparePtText(a.display_name, b.display_name));
  const properNames = pnRows.map(enrichProperNameRow);
  const variants = tokens.filter((t) => t.isRealVariant);
  const isOT = b <= 39;

  const uniqueDstrongs = Array.from(new Set(tokens.map((t) => t.dstrong).filter(Boolean))).slice(0, 40);
  const lexPreviewByDstrong = {};
  if (uniqueDstrongs.length) {
    const ph = uniqueDstrongs.map(() => '?').join(',');
    const lexRows = await queryExternalDbByPath(
      dbInfo.path,
      `SELECT id, estrong, dstrong, ustrong, base_strong, lang, lemma, translit, morph, gloss_en, meaning_html
       FROM step_lexicon
       WHERE dstrong IN (${ph}) OR estrong IN (${ph})`,
      [...uniqueDstrongs, ...uniqueDstrongs]
    );
    for (const lr of lexRows) {
      const enr = enrichLexiconRow(lr);
      if (enr.dstrong && !lexPreviewByDstrong[enr.dstrong]) {
        lexPreviewByDstrong[enr.dstrong] = enr;
      }
      if (enr.estrong && !lexPreviewByDstrong[enr.estrong]) {
        lexPreviewByDstrong[enr.estrong] = enr;
      }
    }
  }

  const uniqueBases = Array.from(new Set(tokens.map((t) => t.baseStrong).filter(Boolean))).slice(0, 40);
  const homonymCountByBase = {};
  if (uniqueBases.length) {
    const ph = uniqueBases.map(() => '?').join(',');
    const cntRows = await queryExternalDbByPath(
      dbInfo.path,
      `SELECT base_strong, COUNT(*) AS cnt
       FROM step_lexicon
       WHERE base_strong IN (${ph})
       GROUP BY base_strong`,
      uniqueBases
    );
    for (const cr of cntRows) {
      const bs = String(cr.base_strong || '').trim().toUpperCase();
      if (bs) homonymCountByBase[bs] = Number(cr.cnt) || 0;
    }
  }

  for (const tok of tokens) {
    const lex = lexPreviewByDstrong[tok.dstrong] || null;
    tok.lexiconEntry = lex;
    tok.homonymCount = homonymCountByBase[tok.baseStrong] || 0;
    if (!tok.lemma && lex && lex.lemma) {
      tok.lemma = lex.lemma;
    }
  }

  const bundle = {
    available: true,
    hasVerse: tokens.length > 0,
    projectId: 'stepbible_data',
    displayName: dbInfo.displayName || 'STEPBible (Tyndale House)',
    author: dbInfo.author || 'Tyndale House, Cambridge (STEPBible-Data)',
    license: dbInfo.license || 'CC BY 4.0',
    repoUrl: dbInfo.repoUrl || 'https://github.com/STEPBible/STEPBible-Data',
    edition: isOT ? 'TAHOT + TBESH + TIPNR' : 'TAGNT + TBESG + TIPNR',
    testament: isOT ? 'OT' : 'NT',
    isRtl: isOT,
    book: b,
    bookName: getBookName(b),
    chapter: c,
    verse: v,
    refPt: formatReference(b, c, v),
    originalText: tokens.map((t) => t.surface).join(' '),
    tokens,
    variants,
    properNames
  };

  lruSet(stepVerseCache, cacheKey, bundle, MAX_STEP_VERSE_CACHE);
  return bundle;
}

/**
 * Pesquisa ocorrências exatas de um Strong Estendido (`dstrong`) ou Strong Base (`baseStrong`).
 */
export async function searchStepBibleOccurrences({
  dstrong = '',
  baseStrong = '',
  book = 0,
  limit = 100
} = {}) {
  await initMaculaPtCache();
  const dbInfo = await getInstalledExternalDb('stepbible_data');
  if (!dbInfo || !dbInfo.path) return [];

  const clauses = [];
  const params = [];

  if (dstrong) {
    clauses.push('dstrong = ?');
    params.push(normalizeExtendedStrongCode(dstrong));
  } else if (baseStrong) {
    clauses.push('base_strong = ?');
    params.push(normalizeBaseStrongCode(baseStrong));
  } else {
    return [];
  }

  if (Number(book) > 0) {
    clauses.push('book = ?');
    params.push(Number(book));
  }

  const safeLimit = Math.max(1, Math.min(400, Number(limit) || 100));
  const rows = await queryExternalDbByPath(
    dbInfo.path,
    `SELECT *
     FROM step_tokens
     WHERE ${clauses.join(' AND ')}
     ORDER BY book ASC, chapter ASC, verse ASC, pos_idx ASC
     LIMIT ?`,
    [...params, safeLimit]
  );

  return rows.map((r) => {
    const tok = enrichStepToken(r);
    return {
      ...tok,
      refPt: formatReference(tok.book, tok.chapter, tok.verse)
    };
  });
}

/**
 * Pesquisa todas as referências bíblicas onde ocorre uma entidade individualizada do `TIPNR`.
 */
export async function getStepProperNameOccurrences(entityId, { limit = 120 } = {}) {
  const eid = Number(entityId) || 0;
  if (!eid) return [];
  const dbInfo = await getInstalledExternalDb('stepbible_data');
  if (!dbInfo || !dbInfo.path) return [];

  const safeLimit = Math.max(1, Math.min(400, Number(limit) || 120));
  const rows = await queryExternalDbByPath(
    dbInfo.path,
    `SELECT book, chapter, verse
     FROM step_proper_name_refs
     WHERE entity_id = ?
     ORDER BY book ASC, chapter ASC, verse ASC
     LIMIT ?`,
    [eid, safeLimit]
  );

  return rows.map((r) => {
    const book = Number(r.book) || 0;
    const chapter = Number(r.chapter) || 1;
    const verse = Number(r.verse) || 1;
    return {
      book,
      chapter,
      verse,
      refPt: formatReference(book, chapter, verse)
    };
  });
}

/**
 * Monta bloco estruturado de *grounding* exclusivo da Tyndale House (STEPBible-Data)
 * para envio à IA Gemini, com descrições do TIPNR higienizadas.
 */
export async function buildStepBibleAiGroundingText(book, chapter, verse, { maxTokens = 45 } = {}) {
  const bundle = await getStepBibleVerseBundle(book, chapter, verse);
  if (!bundle || !bundle.available || !bundle.tokens.length) return '';

  const lines = [
    `[DADOS ACADÊMICOS VERIFICADOS — STEPBIBLE / TYNDALE HOUSE (${bundle.edition}) | ${bundle.refPt}]`,
    `Fonte / Autoria: ${bundle.author} (${bundle.license})`,
    `Texto original: ${bundle.originalText}`
  ];

  if (bundle.variants.length) {
    lines.push(`Variantes textuais sinalizadas neste versículo (${bundle.variants.length}):`);
    for (const vr of bundle.variants.slice(0, 12)) {
      const edStr = vr.editionsList.length ? ` [${vr.editionsList.join('+')}]` : '';
      lines.push(`- ${vr.surface} (${vr.variantBadgePt || vr.editionTag}): ${vr.variantSummaryPt}${edStr}`);
    }
  } else {
    lines.push('Crítica textual: consenso entre as principais tradições catalogadas neste versículo.');
  }

  if (bundle.properNames.length) {
    lines.push('Nomes próprios individualizados (TIPNR — sem ambiguidade de homônimos):');
    for (const pn of bundle.properNames.slice(0, 12)) {
      const desc = (pn.fullDesc || pn.briefDesc || '').replace(/\n+/g, ' ; ');
      lines.push(
        `- ${pn.displayName} (${pn.uniqueName} • ${pn.entityKindLabelPt}${pn.strong ? ` • ${pn.strong}` : ''})` +
        (desc ? `: ${desc}` : '')
      );
    }
  }

  lines.push('Análise palavra por palavra com Strong Estendido (TBESH/TBESG):');
  const sliced = bundle.tokens.slice(0, Math.max(10, Number(maxTokens) || 45));
  for (const t of sliced) {
    const parts = [];
    if (t.translit) parts.push(`translit:${t.translit}`);
    if (t.dstrong) parts.push(`dStrong:${t.dstrong}`);
    if (t.grammar) parts.push(`gram:${t.grammar}`);
    const gOut = t.glossCombined || t.glossDisplay;
    if (gOut) parts.push(`glosa:"${gOut}"`);
    if (t.homonymCount > 1) parts.push(`${t.homonymCount} homônimos em ${t.baseStrong}`);
    if (t.isRealVariant) parts.push(`variante:${t.variantBadgePt}`);
    lines.push(`- ${t.surface} (${parts.join(' | ')})`);
  }

  if (bundle.tokens.length > sliced.length) {
    lines.push(`(... +${bundle.tokens.length - sliced.length} ${Number(bundle.tokens.length - sliced.length)===1?'palavra':'palavras'} omitida(s) por limite de contexto)`);
  }

  return lines.join('\n');
}

// FIM stepbible-service.js

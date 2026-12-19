/**
 * Formatadores de Pessoas e Genealogia (lote A25e): nomes, datas,
 * longevidade e subtítulos em pt-BR, extraídos de people-tree-modal.js
 * com corpos idênticos. Funções puras de apresentação.
 * Entrada: registros de pessoas. Saída: texto/HTML formatado.
 */

import { getBookName } from '../core/canon.js';

export const SHORT_BOOK_ABBR = [
  '',
  'Gn', 'Êx', 'Lv', 'Nm', 'Dt', 'Js', 'Jz', 'Rt', '1Sm', '2Sm',
  '1Rs', '2Rs', '1Cr', '2Cr', 'Ed', 'Ne', 'Et', 'Jó', 'Sl', 'Pv',
  'Ec', 'Ct', 'Is', 'Jr', 'Lm', 'Ez', 'Dn', 'Os', 'Jl', 'Am',
  'Ob', 'Jn', 'Mq', 'Na', 'Hc', 'Sf', 'Ag', 'Zc', 'Ml',
  'Mt', 'Mc', 'Lc', 'Jo', 'At', 'Rm', '1Co', '2Co', 'Gl', 'Ef',
  'Fp', 'Cl', '1Ts', '2Ts', '1Tm', '2Tm', 'Tt', 'Fm', 'Hb', 'Tg',
  '1Pe', '2Pe', '1Jo', '2Jo', '3Jo', 'Jd', 'Ap'
];

export const INITIAL_VERSES_LIMIT = 24;

export const INITIAL_GROUP_MEMBERS_LIMIT = 30;

export const MAX_HUMAN_LIFESPAN = 969;

export const VALID_PEOPLE_MODES = new Set(['family', 'groups', 'timeline', 'search']);

export const TIMELINE_ERA_SHORT = {
  all: 'Todas',
  patriarchs: 'Patriarcas',
  exodus_judges: 'Êxodo/Juízes',
  monarchy: 'Reis',
  exile: 'Exílio',
  nt: 'NT'
};

export function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function normalizeAscii(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

export function formatCompactRef(book, chapter, verse) {
  const abbr = SHORT_BOOK_ABBR[book] || getBookName(book) || String(book);
  return `${abbr} ${chapter}:${verse}`;
}

export function formatGenderLabel(gender) {
  if (gender === 'M') return 'Masculino';
  if (gender === 'F') return 'Feminino';
  return '';
}

export function getGenderAccent(gender) {
  if (gender === 'F') return '#b04a78';
  if (gender === 'M') return '#2f6f9f';
  return '#6e7b8b';
}

export function formatYearOnly(yearNum) {
  if (yearNum === null || yearNum === undefined || !Number.isFinite(Number(yearNum))) return '';
  const y = Math.trunc(Number(yearNum));
  if (y === 0) return '1 a.C.';
  return y < 0 ? `${Math.abs(y)} a.C.` : `${y} d.C.`;
}

export function getValidAgeYears(p) {
  if (!p || p.isNonMortal || p.isDivine) return null;
  const age = Number(p.ageYears);
  if (!Number.isFinite(age) || age <= 0 || age > MAX_HUMAN_LIFESPAN) return null;
  return Math.trunc(age);
}

export function getPersonDisplayName(p) {
  if (!p) return '';
  if (p.surname && !p.name.toLowerCase().includes(p.surname.toLowerCase())) {
    return `${p.name} ${p.surname}`;
  }
  return p.name;
}

export function getTimelinePersonLabel(p, duplicateNormNames) {
  const base = getPersonDisplayName(p);
  if (!p) return base;
  const normName = normalizeAscii(p.name);
  if (duplicateNormNames && duplicateNormNames.has(normName) && p.disambiguation) {
    const lowBase = base.toLowerCase();
    const lowDis = p.disambiguation.toLowerCase();
    if (!lowBase.includes(lowDis)) {
      return `${base} (${p.disambiguation})`;
    }
  }
  return base;
}

export function hasBothValidLifeYears(p) {
  if (!p || p.isNonMortal || p.isDivine) return false;
  const hasBirth = p.birthYear !== null && p.birthYear !== undefined && Number.isFinite(Number(p.birthYear));
  const hasDeath = p.deathYear !== null && p.deathYear !== undefined && Number.isFinite(Number(p.deathYear));
  return Boolean(hasBirth && hasDeath && getValidAgeYears(p) !== null);
}

export function personHasAnyTimelineDate(p) {
  if (!p || p.isNonMortal || p.isDivine) return false;
  const hasBirth = p.birthYear !== null && p.birthYear !== undefined && Number.isFinite(Number(p.birthYear));
  const hasDeath = p.deathYear !== null && p.deathYear !== undefined && Number.isFinite(Number(p.deathYear));
  return hasBirth || hasDeath;
}

export function getPersonLifeSpanYears(p) {
  if (!personHasAnyTimelineDate(p)) return null;
  const hasBirth = p.birthYear !== null && p.birthYear !== undefined && Number.isFinite(Number(p.birthYear));
  const hasDeath = p.deathYear !== null && p.deathYear !== undefined && Number.isFinite(Number(p.deathYear));
  const validAge = getValidAgeYears(p);
  const useDeath = hasDeath && (!hasBirth || validAge !== null);
  const s = hasBirth ? Number(p.birthYear) : Number(p.deathYear);
  const e = useDeath ? Number(p.deathYear) : s;
  return {
    start: Math.min(s, e),
    end: Math.max(s, e)
  };
}

export function arePeopleContemporaries(a, b) {
  const sa = getPersonLifeSpanYears(a);
  const sb = getPersonLifeSpanYears(b);
  if (!sa || !sb) return false;
  // Considera contemporâneos se as faixas de vida se sobrepõem (com margem de 10 anos quando só há 1 data)
  const padA = sa.start === sa.end ? 15 : 0;
  const padB = sb.start === sb.end ? 15 : 0;
  return (sa.start - padA) <= (sb.end + padB) && (sb.start - padB) <= (sa.end + padA);
}

export function formatPersonSubtitle(p) {
  const parts = [];
  const normName = normalizeAscii(p.name);
  const normSurname = normalizeAscii(p.surname);
  const normDis = normalizeAscii(p.disambiguation);
  if (p.disambiguation && normDis !== normName && normDis !== normSurname) {
    parts.push(p.disambiguation);
  }
  if (p.isDivine) {
    parts.push('Eterno');
  } else if (p.isNonMortal) {
    parts.push('Ser espiritual');
  } else if (p.lifespanLabel) {
    parts.push(p.lifespanLabel);
  }
  if (p.verseCount > 0) {
    parts.push(`${Number(p.verseCount).toLocaleString('pt-BR')} ${p.verseCount === 1 ? 'menção' : 'menções'}`);
  }
  if (!p.isProperName) {
    parts.push('anônimo');
  }
  return parts.join(' • ');
}

export function buildPlaceButtonHtml(place, kindLabel) {
  if (!place || !place.name) return '';
  const hasCoords = place.lat !== null && place.lon !== null &&
    Number.isFinite(Number(place.lat)) && Number.isFinite(Number(place.lon));

  return `
    <button
      type="button"
      class="pt-place-chip"
      data-pt-place-name="${escapeHtml(place.name)}"
      data-pt-place-orig="${escapeHtml(place.originalName || place.name)}"
      data-pt-place-lat="${hasCoords ? Number(place.lat) : ''}"
      data-pt-place-lon="${hasCoords ? Number(place.lon) : ''}"
      data-pt-place-kind="${escapeHtml(kindLabel || 'Local')}"
      title="Ver ${escapeHtml(place.name)} no mapa"
    >${escapeHtml(place.name)}</button>
  `;
}

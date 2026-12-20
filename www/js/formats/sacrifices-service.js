/**
 * Serviço SQLite off-line exclusivo para a base `biblical_sacrifices.db`
 * (Sistema Sacrificial Bíblico — Atlas, Consultor, Calculadora Prescritiva,
 * Relatos Históricos, 5 Períodos, Mishná aberta e Zooarqueologia/AOP).
 *
 * Princípios de rigor e isolamento:
 * - Consulta exclusivamente `EstudoBiblico/Bancos/Sacrificios/biblical_sacrifices.db`
 *   via `queryExternalDbByPath`, sem duplicar corpora hebraicos/gregos já existentes.
 * - Mantém separação estrita entre:
 *   1. Prescrição Legal do Texto Bíblico (`prescribed_rules`)
 *   2. Relato Histórico Narrado / Profecia / Cumprimento NT (`historical_records`)
 *   3. Tradição Judaica Posterior — Mishná (`jewish_tradition`, CC0 / Domínio Público)
 *   4. Evidência Zooarqueológica e Antigo Oriente Próximo (`archaeology_ane`)
 * - Regista-se automaticamente no motor unificado de etiquetas (`original-sources-badges.js`).
 */

import { getBookName, formatReference } from '../core/canon.js';
import {
  getInstalledExternalDb,
  queryExternalDbByPath
} from './external-dbs-service.js';
import { registerExternalSourceSummaryProvider } from './original-sources-badges.js';
import { sqlPtFoldedSource } from '../core/text-order.js';

const MAX_CHAPTER_CACHE = 45;
const MAX_VERSE_CACHE = 140;

const sacrificesChapterCache = new Map();
const sacrificesVerseCache = new Map();
let atlasSnapshotCache = null;
let atlasSnapshotSig = '';

export const OFFERER_ROLE_LABELS = Object.freeze({
  priest_high: 'Sumo Sacerdote',
  priests: 'Sacerdotes (Culto Público)',
  congregation: 'Toda a Congregação',
  ruler: 'Príncipe / Líder',
  individual: 'Indivíduo / Família',
  poor_tier1: 'Pessoa Pobre (1º nível — Aves)',
  poor_tier2: 'Extrema Pobreza (2º nível — Farinha)',
  nazirite: 'Nazireu (Voto)'
});

export const RECORD_KIND_LABELS = Object.freeze({
  narrative: { label: 'Relato Histórico Narrado', color: '#0369a1' },
  prophetic_critique: { label: 'Crítica Profética', color: '#b45309' },
  vision: { label: 'Visão / Profecia', color: '#7c3aed' },
  nt_fulfillment: { label: 'Cumprimento / Releitura NT', color: '#059669' }
});

export const SACRIFICE_CATEGORY_LABELS = Object.freeze({
  major_5: '5 Ofertas Principais (Lv 1–7)',
  general: 'Termos Gerais',
  ritual: 'Ritos & Complementos',
  special: 'Ritos Especiais (Lv 16 / Nm 19)'
});

export const ELEMENT_KIND_LABELS = Object.freeze({
  animal: 'Animal (Quadrúpede)',
  bird: 'Ave Limpa',
  grain: 'Cereal / Pão',
  oil: 'Azeite',
  wine: 'Vinho (Libação)',
  incense: 'Incenso',
  salt: 'Sal'
});

function lruSet(map, key, value, maxSize) {
  if (map.has(key)) map.delete(key);
  map.set(key, value);
  while (map.size > maxSize) {
    const oldestKey = map.keys().next().value;
    if (oldestKey === undefined) break;
    map.delete(oldestKey);
  }
}

export function clearSacrificesCache() {
  sacrificesChapterCache.clear();
  sacrificesVerseCache.clear();
  atlasSnapshotCache = null;
  atlasSnapshotSig = '';
}

function formatRangeRefPt(book, chapter, vStart, vEnd) {
  const b = Number(book) || 1;
  const c = Number(chapter) || 1;
  const v1 = Number(vStart) || 1;
  const v2 = Number(vEnd) || v1;
  const base = formatReference(b, c, v1);
  return v2 > v1 ? `${base}–${v2}` : base;
}

function safeJsonParse(raw, fallback) {
  if (!raw) return fallback;
  try {
    return JSON.parse(String(raw));
  } catch (err) {
    return fallback;
  }
}

export async function getSacrificesDbInfo({ forceRefresh = false } = {}) {
  return getInstalledExternalDb('biblical_sacrifices', { forceRefresh });
}

/**
 * Carrega em memória o atlas estrutural completo (`biblical_sacrifices.db` tem ~772 KB),
 * permitindo filtragem instantânea off-line nas 6 abas sem latência de disco.
 */
export async function loadSacrificesAtlasData({ forceRefresh = false } = {}) {
  const dbInfo = await getSacrificesDbInfo({ forceRefresh });
  if (!dbInfo || !dbInfo.path) {
    return {
      available: false,
      dbInfo: null,
      types: [],
      elements: [],
      occasions: [],
      rules: [],
      historicalRecords: [],
      periods: [],
      archaeology: [],
      sources: [],
      tractates: [],
      counts: {
        types: 0,
        elements: 0,
        occasions: 0,
        rules: 0,
        historical: 0,
        commandments: 0,
        topics: 0,
        crossrefs: 0,
        mishnah: 0,
        archaeology: 0,
        versesIndexed: 0
      }
    };
  }

  const sig = `${dbInfo.path}:${dbInfo.lastModified}:${dbInfo.sizeBytes}`;
  if (!forceRefresh && atlasSnapshotCache && atlasSnapshotSig === sig) {
    return atlasSnapshotCache;
  }

  const [
    types,
    elements,
    occasions,
    rulesRaw,
    histRaw,
    periods,
    archaeology,
    sources,
    tractateRows,
    metaRows
  ] = await Promise.all([
    queryExternalDbByPath(dbInfo.path, 'SELECT * FROM sacrifice_types ORDER BY id ASC'),
    queryExternalDbByPath(dbInfo.path, 'SELECT * FROM offering_elements ORDER BY id ASC'),
    queryExternalDbByPath(dbInfo.path, 'SELECT * FROM occasions ORDER BY id ASC'),
    queryExternalDbByPath(dbInfo.path, 'SELECT * FROM prescribed_rules ORDER BY id ASC'),
    queryExternalDbByPath(dbInfo.path, 'SELECT * FROM historical_records ORDER BY id ASC'),
    queryExternalDbByPath(dbInfo.path, 'SELECT * FROM historical_periods ORDER BY order_idx ASC'),
    queryExternalDbByPath(dbInfo.path, 'SELECT * FROM archaeology_ane ORDER BY id ASC'),
    queryExternalDbByPath(dbInfo.path, 'SELECT * FROM sources ORDER BY id ASC'),
    queryExternalDbByPath(
      dbInfo.path,
      'SELECT tractate, COUNT(*) AS cnt FROM jewish_tradition GROUP BY tractate ORDER BY tractate ASC'
    ),
    queryExternalDbByPath(dbInfo.path, 'SELECT key, value FROM source_meta')
  ]);

  const meta = {};
  for (const r of metaRows) {
    if (r && r.key) meta[String(r.key)] = String(r.value || '');
  }

  const typesByCode = new Map(types.map((t) => [t.code, t]));
  const elementsByCode = new Map(elements.map((e) => [e.code, e]));
  const occasionsByCode = new Map(occasions.map((o) => [o.code, o]));
  const periodsByCode = new Map(periods.map((p) => [p.code, p]));

  const rules = rulesRaw.map((r) => {
    const t = typesByCode.get(r.sacrifice_type_code) || null;
    const el = elementsByCode.get(r.element_code) || null;
    const occ = occasionsByCode.get(r.occasion_code) || null;
    return {
      ...r,
      id: Number(r.id) || 0,
      quantity_num: Number(r.quantity_num) || 0,
      is_poverty_alt: Number(r.is_poverty_alt) === 1,
      alt_tier: Number(r.alt_tier) || 0,
      book: Number(r.book) || 1,
      chapter: Number(r.chapter) || 1,
      verse_start: Number(r.verse_start) || 1,
      verse_end: Number(r.verse_end) || Number(r.verse_start) || 1,
      refPt: formatRangeRefPt(r.book, r.chapter, r.verse_start, r.verse_end),
      sacrificeTypeNamePt: t ? t.name_pt : r.sacrifice_type_code,
      sacrificeHebrew: t ? t.hebrew_term : '',
      sacrificeStrong: t ? t.strong_hebrew : '',
      elementNamePt: el ? el.species_pt : r.element_code,
      elementKind: el ? el.kind : '',
      elementStrong: el ? el.strong : '',
      occasionNamePt: occ ? occ.name_pt : r.occasion_code,
      occasionCycle: occ ? occ.cycle_type : '',
      offererRoleLabelPt: OFFERER_ROLE_LABELS[r.offerer_role] || r.offerer_role
    };
  });

  const historicalRecords = histRaw.map((h) => {
    const p = periodsByCode.get(h.period_code) || null;
    const kindMeta = RECORD_KIND_LABELS[h.record_kind] || { label: h.record_kind, color: '#475569' };
    return {
      ...h,
      id: Number(h.id) || 0,
      book: Number(h.book) || 1,
      chapter: Number(h.chapter) || 1,
      verse_start: Number(h.verse_start) || 1,
      verse_end: Number(h.verse_end) || Number(h.verse_start) || 1,
      refPt: formatRangeRefPt(h.book, h.chapter, h.verse_start, h.verse_end),
      periodNamePt: p ? p.name_pt : h.period_code,
      recordKindLabelPt: kindMeta.label,
      recordKindColor: kindMeta.color
    };
  });

  const tractates = tractateRows.map((tr) => ({
    name: String(tr.tractate || ''),
    count: Number(tr.cnt) || 0
  }));

  const snapshot = {
    available: true,
    dbInfo,
    meta,
    types,
    elements,
    occasions,
    rules,
    historicalRecords,
    periods,
    archaeology,
    sources,
    tractates,
    counts: {
      types: types.length,
      elements: elements.length,
      occasions: occasions.length,
      rules: rules.length,
      historical: historicalRecords.length,
      commandments: Number(meta.commandments_count) || 0,
      topics: Number(meta.topics_count) || 0,
      crossrefs: Number(meta.crossrefs_count) || 0,
      mishnah: Number(meta.mishnah_count) || 0,
      archaeology: archaeology.length,
      versesIndexed: Number(meta.verses_count) || 0
    }
  };

  atlasSnapshotCache = snapshot;
  atlasSnapshotSig = sig;
  return snapshot;
}

/**
 * Filtragem cruzada de regras prescritivas por Elemento/Animal, Ofertante, Tipo de Oferta,
 * Ocasião e alternativa de pobreza.
 */
export function filterPrescribedRules(rules, {
  elementCode = 'all',
  offererRole = 'all',
  sacrificeTypeCode = 'all',
  occasionCode = 'all',
  povertyOnly = false,
  query = ''
} = {}) {
  const list = Array.isArray(rules) ? rules : [];
  const q = String(query || '').trim().toLowerCase();

  return list.filter((r) => {
    if (elementCode && elementCode !== 'all' && r.element_code !== elementCode) return false;
    if (offererRole && offererRole !== 'all' && r.offerer_role !== offererRole) return false;
    if (sacrificeTypeCode && sacrificeTypeCode !== 'all' && r.sacrifice_type_code !== sacrificeTypeCode) return false;
    if (occasionCode && occasionCode !== 'all' && r.occasion_code !== occasionCode) return false;
    if (povertyOnly && !r.is_poverty_alt) return false;
    if (q) {
      const hay = [
        r.condition_pt,
        r.sacrificeTypeNamePt,
        r.elementNamePt,
        r.occasionNamePt,
        r.offererRoleLabelPt,
        r.refPt,
        r.parts_altar,
        r.parts_priest,
        r.parts_offerer,
        r.harmonic_note_pt
      ].join(' ').toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

/**
 * Motor da Calculadora Sacrificial Prescritiva (Nm 28–29, Lv 16, Lv 23, Êx 29).
 * Separa rigorosamente as prescrições públicas do altar dos sacrifícios familiares
 * (Páscoa) e voluntários, evidenciando as premissas de calendário lunar e a variação
 * textual clássica de Pentecostes (Nm 28:27 vs. Lv 23:18 vs. tradição combinada).
 */
export function computeSacrificialCalendar({
  scope = 'lunar_year_common', // 'daily' | 'sabbath' | 'new_moon' | 'unleavened_bread' | 'pentecost' | 'trumpets' | 'day_of_atonement' | 'tabernacles' | 'eighth_day' | 'lunar_year_common' | 'lunar_year_leap'
  pentecostMode = 'numbers28', // 'numbers28' | 'leviticus23' | 'combined'
  includeTamidInFeast = true
} = {}) {
  const lines = [];
  const addLine = (group, label, ref, {
    bulls = 0,
    rams = 0,
    lambs = 0,
    goats = 0,
    flourEphah = 0,
    oilHin = 0,
    wineHin = 0,
    note = ''
  }) => {
    lines.push({
      group,
      label,
      ref,
      bulls,
      rams,
      lambs,
      goats,
      totalAnimals: bulls + rams + lambs + goats,
      flourEphah: Number(flourEphah.toFixed(2)),
      oilHin: Number(oilHin.toFixed(2)),
      wineHin: Number(wineHin.toFixed(2)),
      note
    });
  };

  const getPentecostSpec = () => {
    if (pentecostMode === 'leviticus23') {
      return {
        label: 'Pentecostes / Shavuot (Lv 23:18–19)',
        ref: 'Lv 23:17-20',
        bulls: 1,
        rams: 2,
        lambs: 9, // 7 holocausto + 2 pacíficas
        goats: 1,
        flourEphah: 1.6, // 1.4 acompanhamento + 0.2 dois pães
        oilHin: 2.92,
        wineHin: 2.92,
        note: 'Segue Lv 23:18-19 (1 novilho, 2 carneiros, 7 cordeiros em holocausto + 1 bode + 2 cordeiros pacíficos + 2 pães).'
      };
    }
    if (pentecostMode === 'combined') {
      return {
        label: 'Pentecostes / Shavuot (Harmonização Rabínica: Nm 28 + Lv 23)',
        ref: 'Nm 28:26-31 + Lv 23:17-20',
        bulls: 3,
        rams: 3,
        lambs: 16,
        goats: 2,
        flourEphah: 3.1,
        oilHin: 6.0,
        wineHin: 6.0,
        note: 'Tradição da Mishná (Menachot 4:2): soma o Musaf de Nm 28 às ofertas vinculadas aos dois pães de Lv 23.'
      };
    }
    return {
      label: 'Pentecostes / Shavuot (Nm 28:27–30 + Pacíficas Lv 23:19)',
      ref: 'Nm 28:26-31; Lv 23:19',
      bulls: 2,
      rams: 1,
      lambs: 9, // 7 holocausto + 2 pacíficas
      goats: 1,
      flourEphah: 1.7, // 1.5 acompanhamento + 0.2 dois pães
      oilHin: 3.08,
      wineHin: 3.08,
      note: 'Segue o calendário público de Nm 28:27-30 (2 novilhos, 1 carneiro, 7 cordeiros + 1 bode) somado aos 2 cordeiros pacíficos de Lv 23:19.'
    };
  };

  let title = '';
  let daysCount = 1;
  let assumptions = [];

  if (scope === 'daily') {
    title = 'Dia Comum (Holocausto Contínuo — Tamid)';
    daysCount = 1;
    addLine('tamid', 'Tamid Diário (manhã e tarde)', 'Êx 29:38-42; Nm 28:3-8', {
      lambs: 2, flourEphah: 0.2, oilHin: 0.5, wineHin: 0.5
    });
    assumptions.push('Contabiliza apenas a prescrição pública fixa de 1 dia comum (sem ofertas individuais/voluntárias).');
  } else if (scope === 'sabbath') {
    title = 'Sábado (Tamid + Oferta Adicional)';
    daysCount = 1;
    if (includeTamidInFeast) {
      addLine('tamid', 'Tamid Diário (base obrigatória)', 'Nm 28:3-8', {
        lambs: 2, flourEphah: 0.2, oilHin: 0.5, wineHin: 0.5
      });
    }
    addLine('musaf', 'Adicional de Sábado (Musaf)', 'Nm 28:9-10', {
      lambs: 2, flourEphah: 0.4, oilHin: 0.5, wineHin: 0.5
    });
    assumptions.push('Em Nm 28:10, o adicional sabático é oferecido "além do holocausto contínuo".');
  } else if (scope === 'new_moon') {
    title = 'Lua Nova (Rosh Chodesh — 1 dia)';
    daysCount = 1;
    if (includeTamidInFeast) {
      addLine('tamid', 'Tamid Diário', 'Nm 28:3-8', {
        lambs: 2, flourEphah: 0.2, oilHin: 0.5, wineHin: 0.5
      });
    }
    addLine('musaf', 'Ofertas da Lua Nova', 'Nm 28:11-15', {
      bulls: 2, rams: 1, lambs: 7, goats: 1, flourEphah: 1.5, oilHin: 3.08, wineHin: 3.08
    });
    assumptions.push('Prescrição mensal para o 1º dia de cada mês lunar.');
  } else if (scope === 'unleavened_bread') {
    title = 'Festa dos Pães Asmos (7 dias: 15–21 de Nisã)';
    daysCount = 7;
    if (includeTamidInFeast) {
      addLine('tamid', 'Tamid dos 7 dias (2/dia)', 'Nm 28:23', {
        lambs: 14, flourEphah: 1.4, oilHin: 3.5, wineHin: 3.5
      });
    }
    addLine('feast', 'Pães Asmos — 7 dias (2 nov., 1 carn., 7 cord., 1 bode/dia)', 'Nm 28:19-24', {
      bulls: 14, rams: 7, lambs: 49, goats: 7, flourEphah: 10.5, oilHin: 21.58, wineHin: 21.58
    });
    addLine('feast', 'Primícias (Omer — dia seguinte ao sábado)', 'Lv 23:10-13', {
      lambs: 1, flourEphah: 0.2, oilHin: 0.25, wineHin: 0.25
    });
    assumptions.push('O Cordeiro Pascal (14 de Nisã — Êx 12:3-6) é 1 animal por família e varia conforme o número de casas; por isso não entra na soma fixa do altar público.');
  } else if (scope === 'pentecost') {
    title = 'Festa das Semanas / Pentecostes (1 dia)';
    daysCount = 1;
    if (includeTamidInFeast) {
      addLine('tamid', 'Tamid Diário', 'Nm 28:31', {
        lambs: 2, flourEphah: 0.2, oilHin: 0.5, wineHin: 0.5
      });
    }
    const p = getPentecostSpec();
    addLine('feast', p.label, p.ref, p);
    assumptions.push(p.note);
  } else if (scope === 'trumpets') {
    title = 'Festa das Trombetas (1º de Tishri)';
    daysCount = 1;
    if (includeTamidInFeast) {
      addLine('tamid', 'Tamid Diário', 'Nm 29:6', {
        lambs: 2, flourEphah: 0.2, oilHin: 0.5, wineHin: 0.5
      });
    }
    addLine('musaf', 'Lua Nova do 7º Mês (Nm 29:6)', 'Nm 28:11-15; 29:6', {
      bulls: 2, rams: 1, lambs: 7, goats: 1, flourEphah: 1.5, oilHin: 3.08, wineHin: 3.08
    });
    addLine('feast', 'Ofertas próprias das Trombetas', 'Nm 29:2-5', {
      bulls: 1, rams: 1, lambs: 7, goats: 1, flourEphah: 1.2, oilHin: 2.58, wineHin: 2.58
    });
    assumptions.push('Nm 29:6 especifica que as ofertas das Trombetas são acrescidas tanto ao Tamid quanto ao holocausto da Lua Nova.');
  } else if (scope === 'day_of_atonement') {
    title = 'Dia da Expiação — Yom Kippur (10 de Tishri)';
    daysCount = 1;
    if (includeTamidInFeast) {
      addLine('tamid', 'Tamid Diário', 'Nm 29:11', {
        lambs: 2, flourEphah: 0.2, oilHin: 0.5, wineHin: 0.5
      });
    }
    addLine('feast', 'Rito Sumo-Sacerdotal de Lv 16 (1 novilho, 2 carneiros, 2 bodes)', 'Lv 16:3-24', {
      bulls: 1, rams: 2, goats: 2, note: 'Um dos dois bodes é imolado "para o Senhor" e o outro é enviado vivo ao deserto ("para Azazel").'
    });
    addLine('musaf', 'Adicional da Festa (Nm 29:8-11)', 'Nm 29:8-11', {
      bulls: 1, rams: 1, lambs: 7, goats: 1, flourEphah: 1.2, oilHin: 2.58, wineHin: 2.58
    });
    assumptions.push('Combina o rito expiatório de Levítico 16 com o holocausto adicional prescrito em Números 29:8-11.');
  } else if (scope === 'tabernacles') {
    title = 'Festa dos Tabernáculos — Sukkot (7 dias + 8º dia)';
    daysCount = 8;
    if (includeTamidInFeast) {
      addLine('tamid', 'Tamid dos 8 dias (2/dia)', 'Nm 29:16-38', {
        lambs: 16, flourEphah: 1.6, oilHin: 4.0, wineHin: 4.0
      });
    }
    addLine('feast', 'Sukkot — 7 dias (novilhos 13→7 = 70; 2 carn./dia; 14 cord./dia; 1 bode/dia)', 'Nm 29:13-34', {
      bulls: 70, rams: 14, lambs: 98, goats: 7, flourEphah: 33.6, oilHin: 64.17, wineHin: 64.17
    });
    addLine('feast', '8º Dia — Assembleia Solene (Shemini Atzeret)', 'Nm 29:35-38', {
      bulls: 1, rams: 1, lambs: 7, goats: 1, flourEphah: 1.2, oilHin: 2.58, wineHin: 2.58
    });
    assumptions.push('Os 70 novilhos em regressão diária (13+12+11+10+9+8+7) representam o maior volume festivo do calendário mosaico.');
  } else {
    const isLeap = scope === 'lunar_year_leap';
    daysCount = isLeap ? 384 : 354;
    const monthsCount = isLeap ? 13 : 12;
    const sabbathsCount = isLeap ? 54 : 50;
    title = isLeap
      ? 'Ano Lunar Embolísmico Completo (13 meses • 384 dias)'
      : 'Ano Lunar Comum Completo (12 meses • 354 dias)';

    addLine('tamid', `Tamid Diário (${daysCount} dias × 2 cordeiros)`, 'Êx 29:38-42; Nm 28:3-8', {
      lambs: daysCount * 2,
      flourEphah: daysCount * 0.2,
      oilHin: daysCount * 0.5,
      wineHin: daysCount * 0.5
    });
    addLine('musaf', `Sábados (${sabbathsCount} sábados × 2 cordeiros)`, 'Nm 28:9-10', {
      lambs: sabbathsCount * 2,
      flourEphah: sabbathsCount * 0.4,
      oilHin: sabbathsCount * 0.5,
      wineHin: sabbathsCount * 0.5
    });
    addLine('musaf', `Luas Novas (${monthsCount} meses)`, 'Nm 28:11-15', {
      bulls: monthsCount * 2,
      rams: monthsCount * 1,
      lambs: monthsCount * 7,
      goats: monthsCount * 1,
      flourEphah: monthsCount * 1.5,
      oilHin: monthsCount * 3.0833,
      wineHin: monthsCount * 3.0833
    });
    addLine('feast', 'Pães Asmos (7 dias) + Primícias (Omer)', 'Lv 23:10-13; Nm 28:19-24', {
      bulls: 14, rams: 7, lambs: 50, goats: 7, flourEphah: 10.7, oilHin: 21.83, wineHin: 21.83
    });
    const p = getPentecostSpec();
    addLine('feast', p.label, p.ref, p);
    addLine('feast', 'Festa das Trombetas (1º de Tishri)', 'Nm 29:2-5', {
      bulls: 1, rams: 1, lambs: 7, goats: 1, flourEphah: 1.2, oilHin: 2.58, wineHin: 2.58
    });
    addLine('feast', 'Dia da Expiação (Lv 16 + Nm 29:8-11)', 'Lv 16; Nm 29:8-11', {
      bulls: 2, rams: 3, lambs: 7, goats: 3, flourEphah: 1.2, oilHin: 2.58, wineHin: 2.58,
      note: 'Inclui 1 bode imolado + 1 bode vivo para Azazel (Lv 16) + 1 bode do adicional (Nm 29).'
    });
    addLine('feast', 'Festa dos Tabernáculos (7 dias) + 8º Dia', 'Nm 29:13-38', {
      bulls: 71, rams: 15, lambs: 105, goats: 8, flourEphah: 34.8, oilHin: 66.75, wineHin: 66.75
    });

    assumptions.push(
      `Premissa calendária: ano lunar de ${monthsCount} meses (${daysCount} dias e ${sabbathsCount} sábados).`,
      'Soma exclusivamente o culto público obrigatório prescrito em Nm 28–29 e Lv 16/23; NÃO inclui cordeiros pascais familiares (Êx 12), ofertas voluntárias, votos nem purificações individuais.',
      'Valores expressam a norma ritual do texto bíblico, não um censo histórico dos animais efetivamente sacrificados em cada século.'
    );
  }

  const totals = lines.reduce(
    (acc, ln) => {
      acc.bulls += ln.bulls;
      acc.rams += ln.rams;
      acc.lambs += ln.lambs;
      acc.goats += ln.goats;
      acc.totalAnimals += ln.totalAnimals;
      acc.flourEphah += ln.flourEphah;
      acc.oilHin += ln.oilHin;
      acc.wineHin += ln.wineHin;
      return acc;
    },
    { bulls: 0, rams: 0, lambs: 0, goats: 0, totalAnimals: 0, flourEphah: 0, oilHin: 0, wineHin: 0 }
  );

  totals.flourEphah = Number(totals.flourEphah.toFixed(1));
  totals.oilHin = Number(totals.oilHin.toFixed(1));
  totals.wineHin = Number(totals.wineHin.toFixed(1));

  return {
    scope,
    title,
    daysCount,
    lines,
    totals,
    assumptions
  };
}

/**
 * Pesquisa nos 175 mandamentos do BibleData e nos 24 verbetes temáticos do Nave's.
 */
export async function searchSacrificesCommandmentsAndTopics({ query = '', limit = 60 } = {}) {
  const dbInfo = await getSacrificesDbInfo();
  if (!dbInfo || !dbInfo.path) return { commandments: [], topics: [] };

  const q = String(query || '').trim();
  const safeLim = Math.max(1, Math.min(200, Number(limit) || 60));

  const [cmdRows, topicRows] = await Promise.all([
    q
      ? queryExternalDbByPath(
          dbInfo.path,
          `SELECT * FROM commandments
           WHERE concept_en LIKE ? OR ref_str LIKE ? OR mishneh_torah_cat LIKE ? OR parashah LIKE ?
           ORDER BY cmd_number ASC LIMIT ?`,
          [`%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`, safeLim]
        )
      : queryExternalDbByPath(
          dbInfo.path,
          'SELECT * FROM commandments ORDER BY cmd_number ASC LIMIT ?',
          [safeLim]
        ),
    q
      ? queryExternalDbByPath(
          dbInfo.path,
          `SELECT * FROM ${sqlPtFoldedSource({ tableSql: 'topical_entries', textColumnSql: 'subject' })}
           WHERE subject LIKE ? OR entry_text LIKE ?
           ORDER BY __pt_sort ASC, subject COLLATE NOCASE ASC LIMIT 40`,
          [`%${q}%`, `%${q}%`]
        )
      : queryExternalDbByPath(
          dbInfo.path,
          `SELECT * FROM ${sqlPtFoldedSource({ tableSql: 'topical_entries', textColumnSql: 'subject' })} ORDER BY __pt_sort ASC, subject COLLATE NOCASE ASC LIMIT 40`
        )
  ]);

  return {
    commandments: cmdRows.map((c) => ({
      ...c,
      book: Number(c.book) || 1,
      chapter: Number(c.chapter) || 1,
      verse: Number(c.verse) || 1,
      refPt: formatReference(c.book, c.chapter, c.verse)
    })),
    topics: topicRows.map((t) => {
      const { __pt_sort, __pt_sort_1, __pt_sort_2, __pt_sort_3, __pt_sort_4, __pt_sort_5, ...topic } = t;
      return {
        ...topic,
        refs: safeJsonParse(t.refs_json, []).map((rf) => ({
          ...rf,
          label: formatReference(rf.book, rf.chapter, rf.verse)
        }))
      };
    })
  };
}

/**
 * Consulta os 138 trechos da Mishná (Sefaria — CC0 / Domínio Público) por tratado ou texto.
 */
export async function querySacrificesMishnah({ tractate = 'all', query = '', limit = 60 } = {}) {
  const dbInfo = await getSacrificesDbInfo();
  if (!dbInfo || !dbInfo.path) return [];

  const conds = [];
  const params = [];
  if (tractate && tractate !== 'all') {
    conds.push('tractate = ?');
    params.push(String(tractate));
  }
  const q = String(query || '').trim();
  if (q) {
    conds.push('(topic_pt LIKE ? OR text_en LIKE ? OR text_he LIKE ? OR ref_en LIKE ?)');
    params.push(`%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`);
  }

  const whereSql = conds.length ? `WHERE ${conds.join(' AND ')}` : '';
  const safeLim = Math.max(1, Math.min(200, Number(limit) || 60));

  const rows = await queryExternalDbByPath(
    dbInfo.path,
    `SELECT * FROM jewish_tradition
     ${whereSql}
     ORDER BY tractate ASC, chapter_num ASC, mishnah_num ASC
     LIMIT ?`,
    [...params, safeLim]
  );

  return rows.map((r) => ({
    ...r,
    book: Number(r.book) || 3,
    chapter: Number(r.chapter) || 1,
    verse: Number(r.verse) || 1,
    refPt: formatReference(r.book, r.chapter, r.verse)
  }));
}

/**
 * Resumo leve por capítulo para a etiqueta unificada `Sacrifícios` no Leitor e na Mesa Exegética.
 */
export async function getSacrificesChapterSummary(book, chapter) {
  const b = Number(book) || 0;
  const c = Math.max(1, Number(chapter) || 1);
  if (b < 1 || b > 66) return { available: false, byVerse: {} };

  const dbInfo = await getSacrificesDbInfo();
  if (!dbInfo || !dbInfo.path) return { available: false, byVerse: {} };

  const cacheKey = `${dbInfo.lastModified}:${b}:${c}`;
  if (sacrificesChapterCache.has(cacheKey)) {
    return sacrificesChapterCache.get(cacheKey);
  }

  const rows = await queryExternalDbByPath(
    dbInfo.path,
    `SELECT verse, entry_kind, badge_summary
     FROM verse_index
     WHERE book = ? AND chapter = ?
     ORDER BY verse ASC, id ASC`,
    [b, c]
  );

  const byVerse = {};
  for (const r of rows) {
    const vn = Number(r.verse) || 0;
    if (!vn) continue;
    if (!byVerse[vn]) {
      byVerse[vn] = {
        prescribed: 0,
        historical: 0,
        commandments: 0,
        mishnah: 0,
        crossrefs: 0,
        samples: []
      };
    }
    const slot = byVerse[vn];
    const kind = String(r.entry_kind || '');
    if (kind === 'prescribed') slot.prescribed++;
    else if (kind === 'commandment') slot.commandments++;
    else if (kind === 'mishnah') slot.mishnah++;
    else if (kind === 'nt_crossref') slot.crossrefs++;
    else slot.historical++;

    const sm = String(r.badge_summary || '').trim();
    if (sm && slot.samples.length < 3 && !slot.samples.includes(sm)) {
      slot.samples.push(sm);
    }
  }

  const summary = {
    available: true,
    projectId: 'biblical_sacrifices',
    book: b,
    chapter: c,
    byVerse,
    getResourcesForVerse(verseNum) {
      const slot = byVerse[Number(verseNum) || 0];
      if (!slot) return [];
      const res = [];
      if (slot.prescribed > 0) {
        res.push({
          id: 'sac_prescribed',
          label: `Prescrições Sacrificiais (${slot.prescribed})`,
          sub: 'Tipo de oferta, animal/elemento, quantidades e destino das partes',
          accentColor: '#b91c1c',
          sourceId: 'biblical_sacrifices',
          tab: 'interlinear',
          subTab: 'verse',
          focusSection: ''
        });
      }
      if (slot.historical > 0) {
        res.push({
          id: 'sac_historical',
          label: `Relato / Contexto Histórico (${slot.historical})`,
          sub: 'Separado das prescrições legais • período histórico e cumprimento',
          accentColor: '#0369a1',
          sourceId: 'biblical_sacrifices',
          tab: 'interlinear',
          subTab: 'history',
          focusSection: ''
        });
      }
      if (slot.commandments > 0) {
        res.push({
          id: 'sac_commandments',
          label: `Mandamentos da Torá (${slot.commandments})`,
          sub: 'Classificação dos 613 mandamentos (BibleData CC BY)',
          accentColor: '#b45309',
          sourceId: 'biblical_sacrifices',
          tab: 'interlinear',
          subTab: 'verse',
          focusSection: ''
        });
      }
      if (slot.mishnah > 0) {
        res.push({
          id: 'sac_mishnah',
          label: `Tradição Judaica — Mishná (${slot.mishnah})`,
          sub: 'Camada interpretativa do Segundo Templo (Sefaria CC0 / DP)',
          accentColor: '#7c3aed',
          sourceId: 'biblical_sacrifices',
          tab: 'interlinear',
          subTab: 'context',
          focusSection: ''
        });
      }
      if (slot.crossrefs > 0) {
        res.push({
          id: 'sac_crossrefs',
          label: `Conexões AT ↔ NT (${slot.crossrefs})`,
          sub: 'Referências cruzadas sacrificiais (OpenBible TSK)',
          accentColor: '#059669',
          sourceId: 'biblical_sacrifices',
          tab: 'interlinear',
          subTab: 'verse',
          focusSection: ''
        });
      }
      if (!res.length) {
        res.push({
          id: 'sac_open',
          label: 'Sistema Sacrificial Bíblico',
          sub: slot.samples[0] || 'Abrir análise sacrificial do versículo',
          accentColor: '#b91c1c',
          sourceId: 'biblical_sacrifices',
          tab: 'interlinear',
          subTab: 'verse',
          focusSection: ''
        });
      }
      return res;
    }
  };

  lruSet(sacrificesChapterCache, cacheKey, summary, MAX_CHAPTER_CACHE);
  return summary;
}

// Auto-registo no motor unificado de etiquetas do Leitor e da Mesa Exegética
registerExternalSourceSummaryProvider('biblical_sacrifices', (book, chapter) =>
  getSacrificesChapterSummary(book, chapter)
);

/**
 * Carrega todos os registos sacrificiais ligados a um versículo específico.
 */
export async function getSacrificesVerseBundle(book, chapter, verse) {
  const b = Number(book) || 1;
  const c = Math.max(1, Number(chapter) || 1);
  const v = Math.max(1, Number(verse) || 1);

  const atlas = await loadSacrificesAtlasData();
  if (!atlas.available || !atlas.dbInfo) {
    return {
      available: false,
      hasData: false,
      book: b,
      chapter: c,
      verse: v,
      refPt: formatReference(b, c, v),
      rules: [],
      historicalRecords: [],
      commandments: [],
      mishnah: [],
      crossrefs: []
    };
  }

  const cacheKey = `${atlas.dbInfo.lastModified}:${b}:${c}:${v}`;
  if (sacrificesVerseCache.has(cacheKey)) {
    return sacrificesVerseCache.get(cacheKey);
  }

  const rules = atlas.rules.filter(
    (r) => r.book === b && r.chapter === c && v >= r.verse_start && v <= r.verse_end
  );
  const historicalRecords = atlas.historicalRecords.filter(
    (h) => h.book === b && h.chapter === c && v >= h.verse_start && v <= h.verse_end
  );

  const [cmdRows, mishnahRows, xrefRows] = await Promise.all([
    queryExternalDbByPath(
      atlas.dbInfo.path,
      'SELECT * FROM commandments WHERE book = ? AND chapter = ? AND verse = ? ORDER BY cmd_number ASC',
      [b, c, v]
    ),
    queryExternalDbByPath(
      atlas.dbInfo.path,
      'SELECT * FROM jewish_tradition WHERE book = ? AND chapter = ? AND verse = ? ORDER BY tractate ASC, chapter_num ASC, mishnah_num ASC',
      [b, c, v]
    ),
    b <= 39
      ? queryExternalDbByPath(
          atlas.dbInfo.path,
          `SELECT * FROM nt_crossrefs
           WHERE ot_book = ? AND ot_chapter = ? AND ot_verse = ?
           ORDER BY votes DESC LIMIT 30`,
          [b, c, v]
        )
      : queryExternalDbByPath(
          atlas.dbInfo.path,
          `SELECT * FROM nt_crossrefs
           WHERE nt_book = ? AND nt_chapter = ? AND nt_verse = ?
           ORDER BY votes DESC LIMIT 30`,
          [b, c, v]
        )
  ]);

  const commandments = cmdRows.map((cm) => ({
    ...cm,
    refPt: formatReference(cm.book, cm.chapter, cm.verse)
  }));

  const mishnah = mishnahRows.map((ms) => ({
    ...ms,
    refPt: formatReference(ms.book, ms.chapter, ms.verse)
  }));

  const crossrefs = xrefRows.map((xr) => {
    const targetBook = b <= 39 ? Number(xr.nt_book) : Number(xr.ot_book);
    const targetChap = b <= 39 ? Number(xr.nt_chapter) : Number(xr.ot_chapter);
    const targetVerse = b <= 39 ? Number(xr.nt_verse) : Number(xr.ot_verse);
    return {
      id: Number(xr.id) || 0,
      direction: b <= 39 ? 'AT → NT' : 'NT → AT',
      book: targetBook,
      chapter: targetChap,
      verse: targetVerse,
      refPt: formatReference(targetBook, targetChap, targetVerse),
      votes: Number(xr.votes) || 0
    };
  });

  const hasData = Boolean(
    rules.length ||
    historicalRecords.length ||
    commandments.length ||
    mishnah.length ||
    crossrefs.length
  );

  const bundle = {
    available: true,
    hasData,
    projectId: 'biblical_sacrifices',
    displayName: atlas.dbInfo.displayName || 'Sistema Sacrificial Bíblico',
    author: atlas.dbInfo.author || 'Curadoria Bíblica + BibleData + OpenBible + Sefaria + Zooarqueologia',
    license: atlas.dbInfo.license || 'CC BY 4.0 / CC BY-SA 4.0 / Public Domain',
    book: b,
    bookNamePt: getBookName(b),
    chapter: c,
    verse: v,
    refPt: formatReference(b, c, v),
    rules,
    historicalRecords,
    commandments,
    mishnah,
    crossrefs
  };

  lruSet(sacrificesVerseCache, cacheKey, bundle, MAX_VERSE_CACHE);
  return bundle;
}

/**
 * Monta bloco estruturado de *grounding* para a IA Gemini, preservando rigorosamente
 * a distinção entre prescrição bíblica, relato histórico, tradição rabínica e arqueologia.
 */
export async function buildSacrificesAiGroundingText({
  book = 0,
  chapter = 0,
  verse = 0,
  calculatorResult = null,
  focusTypeCode = ''
} = {}) {
  const atlas = await loadSacrificesAtlasData();
  if (!atlas.available) return '';

  const lines = [
    '[DADOS VERIFICADOS — SISTEMA SACRIFICIAL BÍBLICO (biblical_sacrifices.db)]',
    `Fontes: ${atlas.dbInfo.author} (${atlas.dbInfo.license})`,
    'Regra epistemológica obrigatória: mantenha claramente separadas (1) Prescrição Legal Bíblica, (2) Relato Histórico Narrado, (3) Tradição Judaica Posterior (Mishná) e (4) Evidência Arqueológica.'
  ];

  if (focusTypeCode) {
    const t = atlas.types.find((x) => x.code === focusTypeCode);
    if (t) {
      lines.push(
        `\n[TIPO DE SACRIFÍCIO SELECIONADO] ${t.name_pt} (${t.hebrew_term} • ${t.translit} • ${t.strong_hebrew})`,
        `Equivalência LXX: ${t.lxx_greek} | NT: ${t.nt_greek}`,
        `Finalidade: ${t.purpose_pt}`,
        `Rito do sangue: ${t.blood_rite_pt}`,
        `Queima / Destino: ${t.burning_rite_pt}`
      );
    }
  }

  if (calculatorResult && Array.isArray(calculatorResult.lines)) {
    const tot = calculatorResult.totals;
    lines.push(
      `\n[CALCULADORA SACRIFICIAL PRESCRITIVA] ${calculatorResult.title}`,
      `Totais prescritos: ${tot.bulls} ${Number(tot.bulls)===1?'novilho':'novilhos'}, ${tot.rams} ${Number(tot.rams)===1?'carneiro':'carneiros'}, ${tot.lambs} ${Number(tot.lambs)===1?'cordeiro':'cordeiros'}, ${tot.goats} ${Number(tot.goats)===1?'bode':'bodes'} (Total: ${tot.totalAnimals} animais) | Farinha: ${tot.flourEphah} efas | Azeite: ${tot.oilHin} hins | Vinho: ${tot.wineHin} hins.`,
      'Detalhamento por ocasião:'
    );
    for (const ln of calculatorResult.lines) {
      lines.push(`- ${ln.label} (${ln.ref}): ${ln.bulls} nov., ${ln.rams} carn., ${ln.lambs} cord., ${ln.goats} bodes`);
    }
  }

  if (book > 0 && chapter > 0 && verse > 0) {
    const bnd = await getSacrificesVerseBundle(book, chapter, verse);
    lines.push(`\n[PASSAGEM ANALISADA] ${bnd.refPt}`);
    if (bnd.rules.length) {
      lines.push('1. Prescrições Legais (Texto Bíblico):');
      for (const r of bnd.rules) {
        lines.push(
          `- ${r.sacrificeTypeNamePt} (${r.sacrificeHebrew}) | ${r.occasionNamePt} | Ofertante: ${r.offererRoleLabelPt} | ` +
          `Elemento: ${r.quantity_num} ${r.quantity_unit} de ${r.elementNamePt} | Altar: ${r.parts_altar} | Sacerdote: ${r.parts_priest}` +
          (r.harmonic_note_pt ? ` | Nota: ${r.harmonic_note_pt}` : '')
        );
      }
    }
    if (bnd.historicalRecords.length) {
      lines.push('2. Relatos Históricos / Cumprimento:');
      for (const h of bnd.historicalRecords) {
        lines.push(`- [${h.recordKindLabelPt} • ${h.periodNamePt}] ${h.title_pt}: ${h.elements_summary_pt} (${h.stated_quantities_pt}) — ${h.purpose_pt}`);
      }
    }
    if (bnd.commandments.length) {
      lines.push('3. Mandamentos Bíblicos Relacionados (BibleData):');
      for (const cm of bnd.commandments.slice(0, 6)) {
        lines.push(`- #${cm.cmd_number} (${cm.polarity}): ${cm.concept_en} [${cm.mishneh_torah_cat}]`);
      }
    }
    if (bnd.mishnah.length) {
      lines.push('4. Tradição Judaica Posterior — Mishná (Sefaria CC0 / Domínio Público):');
      for (const ms of bnd.mishnah.slice(0, 4)) {
        lines.push(`- ${ms.ref_en} (${ms.topic_pt}): ${ms.text_en || ms.text_he}`);
      }
    }
    if (bnd.crossrefs.length) {
      lines.push(
        `5. Referências Cruzadas AT ↔ NT (OpenBible): ${bnd.crossrefs.slice(0, 10).map((x) => `${x.refPt} (${x.votes}v)`).join(', ')}`
      );
    }
  }

  return lines.join('\n');
}

// FIM sacrifices-service.js

/**
 * Motor de Pessoas e Lugares (N24 do Lote 13, Fase 2, 19/12/2026):
 * onde cada pessoa passou ↔ quem passou por cada lugar.
 *
 * Cruza três módulos já instalados no tablet, sem módulo novo:
 *  - PessoasTheographic.ebapp (people-service.js): ficha da pessoa,
 *    local de nascimento/morte e versículos onde ela aparece. A base
 *    NÃO traz campo de residência — quando a tela falar de moradia, é
 *    só pelo que os eventos/menções mostram, nunca inventado.
 *  - EventosTheographic.ebapp (events-service.js): eventos com ano,
 *    participantes, lugares e faixas de versículos.
 *  - GeografiaBiblica.ebapp (map-gazetteer.js): coordenadas, tipo do
 *    lugar, confiança da identificação e lugares por versículo.
 *    Distâncias por computeDistanceKm (geo-layers-service.js).
 *
 * Regras de honestidade:
 *  - Parada de evento/nascimento/morte = selo Fato (está na base).
 *  - Lugar que só co-ocorre no mesmo versículo da pessoa = selo
 *    Inferência: menção no mesmo versículo não prova presença
 *    (a pessoa pode estar falando do lugar, não nele).
 *  - Cada lugar aparece uma vez na jornada, na primeira passagem
 *    registrada (ordem da primeira referência canônica; nascimento
 *    primeiro, morte por último); voltas ao mesmo lugar ficam nas
 *    referências e nos eventos da parada. Nenhuma parada é inventada:
 *    se a base não liga a pessoa ao lugar, ele não entra. Evento
 *    datado fora dos anos de vida e menção fora dos livros principais
 *    da pessoa não viram parada (profecia/citação não é presença).
 *  - Participante de evento casa com a pessoa pelo nome exato
 *    (pt-BR, original ou "também chamado"). Havendo homônimos com o
 *    mesmo nome, o evento só entra se o ano couber na vida da pessoa
 *    ou se a faixa do evento tocar um versículo dela; sem nenhuma
 *    dessas provas, entra marcado como Inferência com o motivo.
 *  - Módulo ausente degrada só a parte afetada e é nomeado; vazio
 *    (pessoa sem lugares na base) é diferente de erro.
 */
import {
  ensureTheographicPeopleLoaded, isPeopleDbLoaded,
  searchPeople, getPersonFamilyContext, getChapterPeopleMap,
  getPersonVerseRefs,
  getPeopleForPlace, getPeopleDatasetInfo
} from './people-service.js';
import {
  ensureTheographicEventsLoaded, isEventsDatasetLoaded,
  listEvents, getEventById, getEventsDatasetInfo
} from './events-service.js';
import {
  ensureBiblePlacesLoaded, isBiblePlacesDatasetLoaded,
  getBiblePlacesLoadError, findPlaceByName, resolveEnrichedPlace,
  searchKnownPlaces, getDatasetLocationsForChapter, getPlaceVerseRefs,
  getConfidenceMeta, getBiblePlacesStats
} from './map-gazetteer.js';
import { computeDistanceKm, formatBiblicalDistanceInfo } from './geo-layers-service.js';
import { ebappMissingMessage } from './ebapp.js';
import { appLogger } from '../core/logger.js';

export const NOTABLE_PEOPLE = [
  'Abraão', 'Moisés', 'Davi', 'Elias', 'Jesus', 'Paulo', 'Pedro'
];

function normalizeAscii(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function stripQualifier(str) {
  return String(str || '')
    .replace(/\s*\([^)]*\)\s*$/g, '')
    .replace(/\s+\d+$/g, '')
    .trim();
}

function refKey(book, chapter, verse) {
  return (Number(book) || 0) * 1000000
    + (Number(chapter) || 0) * 1000 + (Number(verse) || 0);
}

function formatYear(year) {
  if (year === null || year === undefined || !Number.isFinite(Number(year))) return '';
  const y = Math.trunc(Number(year));
  if (y === 0) return '1 a.C.';
  return y < 0 ? `${Math.abs(y)} a.C.` : `${y} d.C.`;
}

/**
 * Carrega os três módulos e diz, por módulo, o que faltou — para a
 * tela degradar só a parte afetada, nomeando o arquivo.
 */
export async function ensurePeoplePlacesLoaded() {
  const [peopleOk, eventsOk, placesOk] = await Promise.all([
    ensureTheographicPeopleLoaded().catch(() => false),
    ensureTheographicEventsLoaded().catch(() => false),
    ensureBiblePlacesLoaded().catch(() => false)
  ]);
  const missing = [];
  if (!peopleOk || !isPeopleDbLoaded()) {
    missing.push({
      id: 'pessoas', file: 'PessoasTheographic.ebapp',
      message: ebappMissingMessage('pessoas')
    });
  }
  if (!eventsOk || !isEventsDatasetLoaded()) {
    missing.push({
      id: 'eventos', file: 'EventosTheographic.ebapp',
      message: ebappMissingMessage('eventos')
    });
  }
  if (!placesOk || !isBiblePlacesDatasetLoaded()) {
    missing.push({
      id: 'geografia', file: 'GeografiaBiblica.ebapp',
      message: getBiblePlacesLoadError() || ebappMissingMessage('geografia')
    });
  }
  return {
    people: !missing.some((m) => m.id === 'pessoas'),
    events: !missing.some((m) => m.id === 'eventos'),
    places: !missing.some((m) => m.id === 'geografia'),
    missing,
    counts: {
      people: getPeopleDatasetInfo().count || 0,
      events: getEventsDatasetInfo().count || 0,
      places: getBiblePlacesStats().totalPlaces || 0
    }
  };
}

// ---------------------------------------------------------------------
// Eventos detalhados (participantes + lugares), cacheados na sessão.
// listEvents só traz o resumo; o detalhe vem de getEventById.
// ---------------------------------------------------------------------

let detailedEventsPromise = null;

async function loadDetailedEvents() {
  if (detailedEventsPromise) return detailedEventsPromise;
  detailedEventsPromise = (async () => {
    const ok = await ensureTheographicEventsLoaded().catch(() => false);
    if (!ok || !isEventsDatasetLoaded()) return null;
    const summaries = await listEvents({ limit: 2000 });
    const detailed = await Promise.all(
      summaries.map((s) => getEventById(s.id).catch(() => null))
    );
    return detailed.filter(Boolean);
  })().catch((err) => {
    appLogger.warn('PEOPLE_PLACES', 'Falha ao detalhar eventos', err);
    return null;
  }).then((result) => {
    // Sem o módulo, não cacheia o vazio: instalar depois e reabrir
    // a tela tem que funcionar sem reiniciar o aplicativo.
    if (!result) detailedEventsPromise = null;
    return result;
  });
  return detailedEventsPromise;
}

function personNameKeys(person) {
  const primary = new Set();
  const alias = new Set();
  const add = (set, value) => {
    const norm = normalizeAscii(stripQualifier(value));
    if (norm) set.add(norm);
  };
  add(primary, person.name);
  add(primary, person.originalName);
  // A desambiguação às vezes é o nome pelo qual os eventos chamam a
  // pessoa (Simão, desambiguação "Pedro"; Jesus, "Cristo").
  if (person.disambiguation && !/^#\d+$/.test(person.disambiguation)) {
    add(alias, person.disambiguation);
  }
  for (const item of person.alsoCalled || []) {
    add(alias, item && item.name);
    add(alias, item && item.originalName);
  }
  for (const key of primary) alias.delete(key);
  return { primary, alias };
}

/** 'primary' | 'alias' | '' — alias exige prova extra (ver jornada). */
function participantMatchKind(participant, nameKeys) {
  if (!participant) return '';
  const keys = [
    normalizeAscii(stripQualifier(participant.name)),
    normalizeAscii(stripQualifier(participant.originalName))
  ].filter(Boolean);
  if (keys.some((k) => nameKeys.primary.has(k))) return 'primary';
  if (keys.some((k) => nameKeys.alias.has(k))) return 'alias';
  return '';
}

/** Resolve um nome de lugar da base de pessoas/eventos no gazetteer. */
function resolvePlace(rawPlace) {
  if (!rawPlace) return null;
  const name = typeof rawPlace === 'string' ? rawPlace : (rawPlace.name || '');
  const originalName = typeof rawPlace === 'string'
    ? '' : (rawPlace.originalName || '');
  let place = null;
  if (isBiblePlacesDatasetLoaded()) {
    place = (name ? findPlaceByName(name) : null)
      || (originalName ? findPlaceByName(originalName) : null)
      || resolveEnrichedPlace(
        typeof rawPlace === 'object' ? rawPlace : { name, originalName }
      );
  }
  if (place && place.name
    && (place.datasetIndex < 0 || place.confidence === null
      || place.confidence === undefined)) {
    // Lugar curado do catálogo pode vir sem índice da base completa
    // (ex.: Jerusalém): completa com o registro do gazetteer de mesmo
    // nome e coordenada próxima, para confiança e versículos do lugar.
    const candidates = searchKnownPlaces(place.name, { limit: 20 })
      .filter((c) => Number.isInteger(c.datasetIndex) && c.datasetIndex >= 0);
    const normName = normalizeAscii(stripQualifier(place.name));
    const normOrig = normalizeAscii(stripQualifier(
      place.nameEn || originalName || ''
    ));
    let best = null;
    let bestDist = Infinity;
    for (const cand of candidates) {
      const sameName = normalizeAscii(stripQualifier(cand.name)) === normName
        || (normOrig
          && normalizeAscii(stripQualifier(cand.nameEn || '')) === normOrig);
      if (!sameName) continue;
      const dist = Number.isFinite(Number(place.lat))
        && Number.isFinite(Number(cand.lat))
        ? Math.hypot(Number(cand.lat) - Number(place.lat),
          Number(cand.lng) - Number(place.lng))
        : 0;
      if (dist > 1.5) continue;
      // Entre homônimos próximos (Jerusalém × "Jerusalem's"), vence o
      // registro com confiança/versículos da base completa.
      const candConf = cand.confidence ?? -1;
      const bestConf = best ? (best.confidence ?? -1) : -2;
      if (candConf > bestConf || (candConf === bestConf && dist < bestDist)) {
        best = cand;
        bestDist = dist;
      }
    }
    if (best) {
      place = {
        ...place,
        datasetIndex: best.datasetIndex,
        confidence: place.confidence ?? best.confidence ?? null,
        trend: place.trend || best.trend || 0,
        modernName: place.modernName || best.modernName || '',
        featureTypeLabel: place.featureTypeLabel
          || best.featureTypeLabel || ''
      };
    }
  }
  if (place && place.name) {
    return {
      name: place.name,
      originalName: place.nameEn || originalName || place.name,
      lat: Number.isFinite(Number(place.lat)) ? Number(place.lat) : null,
      lng: Number.isFinite(Number(place.lng ?? place.lon))
        ? Number(place.lng ?? place.lon) : null,
      featureTypeLabel: place.featureTypeLabel || '',
      confidence: place.confidence ?? null,
      trend: place.trend || 0,
      modernName: place.modernName || '',
      datasetIndex: Number.isInteger(place.datasetIndex)
        ? place.datasetIndex : -1
    };
  }
  // Sem o módulo de Geografia (ou sem casamento), a parada continua
  // existindo pelo nome e pelas coordenadas da própria ficha, se houver.
  const lat = typeof rawPlace === 'object' && rawPlace.lat !== null
    && rawPlace.lat !== undefined && Number.isFinite(Number(rawPlace.lat))
    ? Number(rawPlace.lat) : null;
  const lngRaw = typeof rawPlace === 'object'
    ? (rawPlace.lng ?? rawPlace.lon) : null;
  const lng = lngRaw !== null && lngRaw !== undefined
    && Number.isFinite(Number(lngRaw)) ? Number(lngRaw) : null;
  if (!name && !originalName) return null;
  return {
    name: name || originalName,
    originalName: originalName || name,
    lat,
    lng,
    featureTypeLabel: (typeof rawPlace === 'object'
      && rawPlace.featureType) || '',
    confidence: null,
    trend: 0,
    modernName: '',
    datasetIndex: -1
  };
}

function placeKey(place) {
  return normalizeAscii(stripQualifier(place.name))
    || normalizeAscii(stripQualifier(place.originalName));
}

function confidenceInfo(place) {
  const meta = getConfidenceMeta(place.confidence, place.trend);
  if (!meta) return { label: '', percent: null, uncertain: false };
  return {
    label: meta.label,
    percent: meta.percent,
    uncertain: meta.score < 400
  };
}

// ---------------------------------------------------------------------
// Buscas (pessoa / lugar) e atalhos notáveis
// ---------------------------------------------------------------------

export async function searchJourneyPeople(query = '', limit = 30) {
  const ok = await ensureTheographicPeopleLoaded().catch(() => false);
  if (!ok) return [];
  return searchPeople(query, { limit, properFilter: 'proper' });
}

export async function searchJourneyPlaces(query = '', limit = 30) {
  const ok = await ensureBiblePlacesLoaded().catch(() => false);
  if (!ok || !isBiblePlacesDatasetLoaded()) return [];
  return searchKnownPlaces(query, { limit }).map((p) => ({
    name: p.name,
    originalName: p.nameEn || p.name,
    lat: Number.isFinite(Number(p.lat)) ? Number(p.lat) : null,
    lng: Number.isFinite(Number(p.lng)) ? Number(p.lng) : null,
    featureTypeLabel: p.featureTypeLabel || '',
    confidence: p.confidence ?? null,
    datasetIndex: Number.isInteger(p.datasetIndex) ? p.datasetIndex : -1
  }));
}

/** Atalhos Abraão/Moisés/... resolvidos na base real (nome exato). */
export async function resolveNotablePeople() {
  const out = [];
  for (const label of NOTABLE_PEOPLE) {
    const hits = await searchJourneyPeople(label, 40).catch(() => []);
    const norm = normalizeAscii(label);
    const exact = hits.filter(
      (p) => normalizeAscii(stripQualifier(p.name)) === norm
    );
    const pool = exact.length ? exact : hits;
    const best = pool.slice().sort(
      (a, b) => (b.verseCount - a.verseCount) || (a.id - b.id)
    )[0];
    if (best) {
      out.push({
        label,
        id: best.id,
        name: best.name,
        disambiguation: best.disambiguation || '',
        verseCount: best.verseCount || 0
      });
    }
  }
  return out;
}

// ---------------------------------------------------------------------
// Jornada da pessoa
// ---------------------------------------------------------------------

function emptyStop(place) {
  const conf = confidenceInfo(place);
  return {
    placeName: place.name,
    originalName: place.originalName,
    lat: place.lat,
    lng: place.lng,
    featureTypeLabel: place.featureTypeLabel || '',
    modernName: place.modernName || '',
    datasetIndex: place.datasetIndex,
    confidence: place.confidence,
    confidenceLabel: conf.label,
    confidencePercent: conf.percent,
    uncertainSite: conf.uncertain,
    roles: new Set(),
    eventTitles: [],
    yearLabel: '',
    sortYear: null,
    firstRefKey: Infinity,
    orderRefKey: Infinity,
    refs: new Map(), // refKey -> {book, chapter, verse}
    coTravelers: new Map(), // id -> {id, name}
    selo: 'Inferência',
    notes: []
  };
}

function addCompanion(stop, companion) {
  const norm = normalizeAscii(stripQualifier(companion.name));
  if (!norm) return;
  for (const existing of stop.coTravelers.values()) {
    if (normalizeAscii(stripQualifier(existing.name)) === norm) {
      if (!existing.id && companion.id) existing.id = companion.id;
      return;
    }
  }
  stop.coTravelers.set(norm, {
    id: companion.id || 0,
    name: companion.name,
    originalName: companion.originalName || ''
  });
}

function touchOrderRef(stop, book, chapter, verse) {
  const key = refKey(book, chapter, verse);
  if (key && key < stop.orderRefKey) stop.orderRefKey = key;
}

function addRef(stop, book, chapter, verse) {
  const b = Number(book) || 0;
  const c = Number(chapter) || 0;
  const v = Number(verse) || 0;
  if (!b || !c || !v) return;
  const key = refKey(b, c, v);
  if (!stop.refs.has(key)) stop.refs.set(key, { book: b, chapter: c, verse: v });
  if (key < stop.firstRefKey) stop.firstRefKey = key;
}

/**
 * Jornada completa da pessoa: nascimento, eventos, co-ocorrência no
 * versículo e morte, agregados por lugar e ordenados pela primeira
 * passagem (ano do evento quando a base traz; senão, posição da
 * primeira referência dentro da vida registrada da pessoa — ordem
 * total, sem comparador por tolerância).
 */
export async function getJourneyForPerson(personId) {
  const status = await ensurePeoplePlacesLoaded();
  if (!status.people) {
    return { person: null, stops: [], status, gaps: [] };
  }
  const ctx = await getPersonFamilyContext(personId).catch(() => null);
  if (!ctx || !ctx.person) {
    return { person: null, stops: [], status, gaps: [] };
  }
  const person = ctx.person;
  const gaps = [];
  if (!status.events) {
    gaps.push('Sem o módulo de Eventos, a jornada usa só nascimento, '
      + 'morte e os lugares mencionados nos mesmos versículos.');
  }
  if (!status.places) {
    gaps.push('Sem o módulo de Geografia, os lugares aparecem sem '
      + 'coordenada do gazetteer e o mini-mapa fica indisponível.');
  }
  gaps.push('A base de Pessoas não traz campo de residência: moradia '
    + 'só aparece quando um evento ou versículo a registra.');

  // Versículos completos pelo índice por capítulo (a lista da ficha
  // vem cortada em 80); sem índice, cai na lista da ficha.
  const fullVerses = await getPersonVerseRefs(person.id).catch(() => []);
  const verses = (fullVerses.length ? fullVerses : (person.verses || []))
    .slice().sort(
      (a, b) => refKey(a[0], a[1], a[2]) - refKey(b[0], b[1], b[2])
    );
  const verseKeySet = new Set(verses.map((v) => refKey(v[0], v[1], v[2])));
  const birthYear = Number.isFinite(Number(person.birthYear))
    && person.birthYear !== null ? Number(person.birthYear) : null;
  const deathYear = Number.isFinite(Number(person.deathYear))
    && person.deathYear !== null ? Number(person.deathYear) : null;

  const stopsByKey = new Map();
  const stopFor = (rawPlace) => {
    const place = resolvePlace(rawPlace);
    if (!place) return null;
    const key = placeKey(place);
    if (!key) return null;
    let stop = stopsByKey.get(key);
    if (!stop) {
      stop = emptyStop(place);
      stopsByKey.set(key, stop);
    } else {
      // Completa coordenada/confiança se a primeira evidência não tinha.
      if (stop.lat === null && place.lat !== null) {
        stop.lat = place.lat;
        stop.lng = place.lng;
      }
      if (stop.confidence === null && place.confidence !== null) {
        const conf = confidenceInfo(place);
        stop.confidence = place.confidence;
        stop.confidenceLabel = conf.label;
        stop.confidencePercent = conf.percent;
        stop.uncertainSite = conf.uncertain;
      }
      if (!stop.featureTypeLabel && place.featureTypeLabel) {
        stop.featureTypeLabel = place.featureTypeLabel;
      }
      if (!stop.modernName && place.modernName) {
        stop.modernName = place.modernName;
      }
    }
    return stop;
  };
  const touchYear = (stop, year) => {
    if (year === null || year === undefined || !Number.isFinite(Number(year))) {
      return;
    }
    const y = Number(year);
    if (stop.sortYear === null || y < stop.sortYear) stop.sortYear = y;
  };

  // (b) Nascimento e morte da ficha.
  if (person.birthPlace && person.birthPlace.name) {
    const stop = stopFor(person.birthPlace);
    if (stop) {
      stop.roles.add('nascimento');
      stop.selo = 'Fato';
      touchYear(stop, birthYear !== null ? birthYear - 0.5 : null);
      if (birthYear !== null) stop.yearLabel = formatYear(birthYear);
    }
  }
  if (person.deathPlace && person.deathPlace.name) {
    const stop = stopFor(person.deathPlace);
    if (stop) {
      stop.roles.add('morte');
      stop.selo = 'Fato';
      touchYear(stop, deathYear !== null ? deathYear + 0.5 : null);
      if (deathYear !== null && !stop.yearLabel) {
        stop.yearLabel = formatYear(deathYear);
      }
    }
  }

  // (a) Eventos em que a pessoa participa.
  const nameKeys = personNameKeys(person);
  // Apelido que é o nome principal de outra pessoa mais citada não
  // casa evento: "Saul" nos eventos é o rei Saul, não Paulo (cujo
  // "também chamado" traz Saul); "Deus"/"Senhor" idem para Jesus.
  if (nameKeys.alias.size) {
    const aliasList = Array.from(nameKeys.alias);
    await Promise.all(aliasList.map(async (aliasKey) => {
      const hits = await searchPeople(aliasKey, { limit: 20 }).catch(() => []);
      const stronger = hits.some((hit) => hit.id !== person.id
        && normalizeAscii(stripQualifier(hit.name)) === aliasKey
        && (hit.verseCount || 0) > (person.verseCount || 0));
      if (stronger) nameKeys.alias.delete(aliasKey);
    }));
  }
  const homonyms = (ctx.homonyms || []).length;
  let eventsUsed = 0;
  let eventsOutsideLife = 0;
  if (status.events) {
    const events = await loadDetailedEvents();
    for (const ev of events || []) {
      const matchKinds = ev.participants.map(
        (participant) => participantMatchKind(participant, nameKeys)
      );
      if (!matchKinds.some(Boolean)) continue;
      const matchedByAliasOnly = !matchKinds.includes('primary');
      // Faixas que tocam versículos da pessoa mandam nas referências
      // e na ordem: a base tem faixa errada (Morte de Moisés traz
      // Gn 34:1 além de Dt 34) e ela não pode virar referência da parada.
      const touchingRanges = [];
      for (const range of ev.ranges || []) {
        const from = refKey(range.book, range.startChapter, range.startVerse);
        const to = refKey(range.book, range.endChapter, range.endVerse);
        for (const key of verseKeySet) {
          if (key >= from && key <= to) { touchingRanges.push(range); break; }
        }
      }
      const rangeTouchesPerson = touchingRanges.length > 0;
      const effectiveRanges = rangeTouchesPerson
        ? touchingRanges : (ev.ranges || []);
      const rangeRefs = effectiveRanges.map(
        (range) => [range.book, range.startChapter, range.startVerse]
      );
      const hasYear = ev.startYear !== null && ev.startYear !== undefined;
      const yearInLife = hasYear
        && (birthYear === null || ev.startYear >= birthYear - 1)
        && (deathYear === null || ev.startYear <= deathYear + 1);
      // Evento datado fora dos anos de vida registrados é menção,
      // profecia ou homônimo — não é presença da pessoa no lugar.
      if (hasYear && (birthYear !== null || deathYear !== null)
        && !yearInLife) {
        eventsOutsideLife += 1;
        continue;
      }
      const proven = (!matchedByAliasOnly && homonyms === 0)
        || rangeTouchesPerson || yearInLife;
      if (!ev.locations || !ev.locations.length) continue;
      eventsUsed += 1;
      const companions = ev.participants.filter(
        (participant) => !participantMatchKind(participant, nameKeys)
      );
      for (const location of ev.locations) {
        const stop = stopFor(location);
        if (!stop) continue;
        stop.roles.add('evento');
        if (proven) stop.selo = 'Fato';
        if (!stop.eventTitles.includes(ev.title)) {
          stop.eventTitles.push(ev.title);
        }
        if (ev.yearLabel && !stop.yearLabel) stop.yearLabel = ev.yearLabel;
        touchYear(stop, hasYear ? ev.startYear : null);
        for (const [b, c, v] of rangeRefs) addRef(stop, b, c, v);
        for (const range of effectiveRanges) {
          touchOrderRef(stop, range.book, range.endChapter, range.endVerse);
        }
        for (const companion of companions) {
          addCompanion(stop, {
            id: 0, name: companion.name,
            originalName: companion.originalName || ''
          });
        }
        if (!proven && !stop.notes.some((n) => n.includes('homônimo'))) {
          stop.notes.push('Há homônimo ou apelido compartilhado e este '
            + 'evento não pôde ser confirmado pelo ano nem pelos '
            + 'versículos da ficha — confira a referência.');
        }
      }
    }
  }

  if (eventsOutsideLife > 0) {
    gaps.push(`${eventsOutsideLife} ${Number(eventsOutsideLife)===1?'evento':'eventos'} com este nome fora dos anos `
      + 'de vida registrados ficaram de fora da jornada (menção, '
      + 'profecia ou homônimo — não é presença no lugar).');
  }

  // (c) Co-ocorrência: lugares nos mesmos versículos da pessoa.
  // Companheiros = outras pessoas no mesmo versículo. Só nos livros
  // principais da pessoa (onde ela de fato aparece muito): menção em
  // profecia ou citação de outra época não vira parada — sem isso, a
  // jornada de Jesus começaria no Éden e a de Abraão ganharia lugares
  // de textos séculos depois dele.
  const bookCounts = Array.isArray(person.bookCounts)
    ? person.bookCounts : [];
  const mainBookThreshold = Math.max(
    4, Math.round((person.verseCount || 0) * 0.03)
  );
  let mainBooks = new Set(bookCounts
    .filter((bc) => bc.count >= mainBookThreshold)
    .map((bc) => bc.book));
  if (!mainBooks.size && bookCounts.length) {
    mainBooks = new Set([bookCounts[0].book]);
  }
  if (status.places && verses.length) {
    const chapters = new Map(); // "livro:cap" -> [versículos]
    for (const [b, c, v] of verses) {
      if (mainBooks.size && !mainBooks.has(b)) continue;
      const key = `${b}:${c}`;
      if (!chapters.has(key)) chapters.set(key, []);
      chapters.get(key).push(v);
    }
    for (const [chapKey, verseNums] of chapters) {
      const [book, chapter] = chapKey.split(':').map(Number);
      const placesByVerse = getDatasetLocationsForChapter(book, chapter);
      if (!placesByVerse.size) continue;
      const peopleByVerse = await getChapterPeopleMap(book, chapter)
        .catch(() => new Map());
      for (const verseNum of verseNums) {
        const places = placesByVerse.get(verseNum) || [];
        if (!places.length) continue;
        const companions = (peopleByVerse.get(verseNum) || [])
          .filter((p) => p.id !== person.id && !p.isDivine);
        for (const rawPlace of places) {
          const stop = stopFor(rawPlace);
          if (!stop) continue;
          stop.roles.add('mencao_versiculo');
          addRef(stop, book, chapter, verseNum);
          touchOrderRef(stop, book, chapter, verseNum);
          for (const companion of companions) {
            addCompanion(stop, {
              id: companion.id, name: companion.name, originalName: ''
            });
          }
        }
      }
    }
  }

  // Resolve o id dos companheiros vindos só pelo nome (eventos),
  // para o toque pular direto para a jornada daquela pessoa.
  const nameOnlyCompanions = new Map();
  for (const stop of stopsByKey.values()) {
    for (const companion of stop.coTravelers.values()) {
      if (!companion.id && companion.name) {
        nameOnlyCompanions.set(normalizeAscii(companion.name), companion);
      }
    }
  }
  await Promise.all(Array.from(nameOnlyCompanions.values()).map(
    async (companion) => {
      const hits = await searchPeople(companion.name, { limit: 20 })
        .catch(() => []);
      const norm = normalizeAscii(stripQualifier(companion.name));
      const exact = hits.filter(
        (p) => normalizeAscii(stripQualifier(p.name)) === norm
      );
      const best = (exact.length ? exact : hits).slice().sort(
        (a, b) => (b.verseCount - a.verseCount) || (a.id - b.id)
      )[0];
      if (best) companion.id = best.id;
    }
  ));

  const stops = Array.from(stopsByKey.values()).map((stop) => {
    const refs = Array.from(stop.refs.values()).sort(
      (a, b) => refKey(a.book, a.chapter, a.verse)
        - refKey(b.book, b.chapter, b.verse)
    );
    const roles = Array.from(stop.roles);
    const role = roles.includes('nascimento') ? 'nascimento'
      : roles.includes('morte') && roles.length === 1 ? 'morte'
        : roles.includes('evento') ? 'evento'
          : roles.includes('morte') ? 'morte' : 'mencao_versiculo';
    return {
      ...stop,
      roles,
      role,
      refs,
      coTravelers: Array.from(stop.coTravelers.values())
        .sort((a, b) => a.name.localeCompare(b.name, 'pt')),
      eventTitle: stop.eventTitles[0] || ''
    };
  }).sort((a, b) => {
    // Ordem total: nascimento primeiro, morte (só morte) por último,
    // o resto pela primeira referência canônica registrada — que, nas
    // narrativas, é a ordem da primeira passagem. Ano estimado não
    // ordena: misturar ano real de evento com ano projetado quebrava
    // a sequência (Betel caía depois de Dã na jornada de Abraão).
    const rank = (stop) => (stop.roles.includes('nascimento') ? 0
      : stop.roles.length === 1 && stop.roles[0] === 'morte' ? 2 : 1);
    return (rank(a) - rank(b))
      || ((a.orderRefKey === Infinity ? a.firstRefKey : a.orderRefKey)
        - (b.orderRefKey === Infinity ? b.firstRefKey : b.orderRefKey))
      || (a.firstRefKey - b.firstRefKey)
      || ((/região|país|território/i.test(a.featureTypeLabel || '') ? 1 : 0)
        - (/região|país|território/i.test(b.featureTypeLabel || '') ? 1 : 0))
      || ((a.sortYear ?? Number.MAX_SAFE_INTEGER)
        - (b.sortYear ?? Number.MAX_SAFE_INTEGER))
      || a.placeName.localeCompare(b.placeName, 'pt');
  });

  let prevWithCoords = null;
  stops.forEach((stop, idx) => {
    stop.order = idx + 1;
    stop.distanceFromPrevKm = null;
    stop.distanceLabel = '';
    if (prevWithCoords && stop.lat !== null && stop.lng !== null) {
      const km = computeDistanceKm(
        prevWithCoords.lat, prevWithCoords.lng, stop.lat, stop.lng
      );
      stop.distanceFromPrevKm = km;
      if (km >= 0.2) {
        const info = formatBiblicalDistanceInfo(km);
        stop.distanceLabel = `≈ ${info.kmLabel} em linha reta desde `
          + `${prevWithCoords.placeName} (${info.footLabel} a pé, estimativa)`;
      }
    }
    if (stop.lat !== null && stop.lng !== null) prevWithCoords = stop;
  });

  return {
    person: {
      id: person.id,
      name: person.name,
      originalName: person.originalName,
      disambiguation: person.disambiguation || '',
      lifespanLabel: person.lifespanLabel || '',
      verseCount: person.verseCount || 0
    },
    stops,
    eventsUsed,
    status,
    gaps
  };
}

// ---------------------------------------------------------------------
// Quem passou por um lugar (ordem cronológica/bíblica)
// ---------------------------------------------------------------------

/**
 * Linha do tempo de um lugar: eventos ali (com participantes),
 * nascimentos/mortes ali e, por co-ocorrência, pessoas nos mesmos
 * versículos em que o lugar aparece — estas últimas como Inferência
 * e em grupo separado na tela, porque a lista pode ser enorme
 * (Jerusalém) e menção não prova presença.
 */
export async function getPeopleTimelineForPlace(placeOrName) {
  const status = await ensurePeoplePlacesLoaded();
  const place = resolvePlace(
    typeof placeOrName === 'string' ? { name: placeOrName } : placeOrName
  );
  if (!place) {
    return { place: null, entries: [], coOccurrence: [], status, gaps: [] };
  }
  const gaps = [];
  if (!status.events) {
    gaps.push('Sem o módulo de Eventos, a lista usa só nascimento, '
      + 'morte e co-ocorrência nos versículos do lugar.');
  }
  if (!status.people) {
    gaps.push('Sem o módulo de Pessoas, só os eventos do lugar aparecem.');
  }

  const entriesByKey = new Map();
  const entryFor = (name, id = 0) => {
    const key = id ? `id:${id}` : `nome:${normalizeAscii(name)}`;
    let entry = entriesByKey.get(key);
    if (!entry) {
      entry = {
        id, name, roles: new Set(), eventTitles: [],
        yearLabel: '', sortYear: null, firstRefKey: Infinity,
        refs: new Map(), selo: 'Inferência'
      };
      entriesByKey.set(key, entry);
    }
    if (id && !entry.id) entry.id = id;
    return entry;
  };
  const touch = (entry, year, ref) => {
    if (year !== null && year !== undefined && Number.isFinite(Number(year))) {
      const y = Number(year);
      if (entry.sortYear === null || y < entry.sortYear) entry.sortYear = y;
    }
    if (ref) {
      const key = refKey(ref[0], ref[1], ref[2]);
      if (!entry.refs.has(key)) {
        entry.refs.set(key, { book: ref[0], chapter: ref[1], verse: ref[2] });
      }
      if (key < entry.firstRefKey) entry.firstRefKey = key;
    }
  };

  // Eventos no lugar.
  if (status.events) {
    const events = await loadDetailedEvents();
    const targetKeys = new Set([
      normalizeAscii(stripQualifier(place.name)),
      normalizeAscii(stripQualifier(place.originalName))
    ].filter(Boolean));
    for (const ev of events || []) {
      const here = (ev.locations || []).some((loc) => targetKeys.has(
        normalizeAscii(stripQualifier(loc.name))
      ) || targetKeys.has(normalizeAscii(stripQualifier(loc.originalName))));
      if (!here) continue;
      const firstRef = ev.ranges && ev.ranges[0]
        ? [ev.ranges[0].book, ev.ranges[0].startChapter,
          ev.ranges[0].startVerse]
        : null;
      for (const participant of ev.participants || []) {
        const entry = entryFor(participant.name);
        entry.roles.add('evento');
        entry.selo = 'Fato';
        if (!entry.eventTitles.includes(ev.title)) {
          entry.eventTitles.push(ev.title);
        }
        if (ev.yearLabel && !entry.yearLabel) entry.yearLabel = ev.yearLabel;
        touch(entry, ev.startYear, firstRef);
        for (const range of ev.ranges || []) {
          touch(entry, null,
            [range.book, range.startChapter, range.startVerse]);
        }
      }
    }
  }

  // Nascimento/morte no lugar (ficha das pessoas).
  if (status.people) {
    const bornDied = await getPeopleForPlace(place, { limit: 200 })
      .catch(() => ({ born: [], died: [] }));
    for (const p of bornDied.born || []) {
      const entry = entryFor(p.name, p.id);
      entry.roles.add('nascimento');
      entry.selo = 'Fato';
      touch(entry, p.birthYear, null);
      if (p.birthYear !== null && p.birthYear !== undefined
        && !entry.yearLabel) {
        entry.yearLabel = formatYear(p.birthYear);
      }
    }
    for (const p of bornDied.died || []) {
      const entry = entryFor(p.name, p.id);
      entry.roles.add('morte');
      entry.selo = 'Fato';
      touch(entry, p.deathYear, null);
      if (p.deathYear !== null && p.deathYear !== undefined
        && !entry.yearLabel) {
        entry.yearLabel = formatYear(p.deathYear);
      }
    }
  }

  // Resolve ids de quem veio só pelo nome (eventos).
  const nameOnly = Array.from(entriesByKey.values())
    .filter((e) => !e.id && e.name);
  await Promise.all(nameOnly.map(async (entry) => {
    const hits = await searchPeople(entry.name, { limit: 20 }).catch(() => []);
    const norm = normalizeAscii(stripQualifier(entry.name));
    const exact = hits.filter(
      (p) => normalizeAscii(stripQualifier(p.name)) === norm
    );
    const best = (exact.length ? exact : hits).slice().sort(
      (a, b) => (b.verseCount - a.verseCount) || (a.id - b.id)
    )[0];
    if (best) {
      entry.id = best.id;
      if (entry.sortYear === null) {
        entry.sortYear = best.birthYear ?? best.deathYear ?? null;
      }
    }
  }));

  // Co-ocorrência: pessoas nos versículos em que o lugar aparece.
  const coById = new Map();
  if (status.people && status.places) {
    const verseRefs = getPlaceVerseRefs(place);
    const chapters = new Map();
    for (const group of verseRefs.books || []) {
      for (const ref of group.refs || []) {
        const key = `${group.book}:${ref.chapter}`;
        if (!chapters.has(key)) chapters.set(key, []);
        chapters.get(key).push(ref.verse);
      }
    }
    for (const [chapKey, verseNums] of chapters) {
      const [book, chapter] = chapKey.split(':').map(Number);
      const peopleByVerse = await getChapterPeopleMap(book, chapter)
        .catch(() => new Map());
      for (const verseNum of verseNums) {
        for (const p of peopleByVerse.get(verseNum) || []) {
          if (p.isDivine) continue;
          let entry = coById.get(p.id);
          if (!entry) {
            entry = {
              id: p.id, name: p.name, roles: ['mencao_versiculo'],
              eventTitles: [], yearLabel: '',
              sortYear: p.birthYear ?? p.deathYear ?? null,
              firstRefKey: Infinity, refs: new Map(), selo: 'Inferência'
            };
            coById.set(p.id, entry);
          }
          touch(entry, null, [book, chapter, verseNum]);
        }
      }
    }
  }

  const finalize = (entry) => ({
    id: entry.id,
    name: entry.name,
    roles: Array.from(entry.roles),
    eventTitles: entry.eventTitles,
    eventTitle: entry.eventTitles[0] || '',
    yearLabel: entry.yearLabel,
    sortYear: entry.sortYear,
    refs: Array.from(entry.refs.values()).sort(
      (a, b) => refKey(a.book, a.chapter, a.verse)
        - refKey(b.book, b.chapter, b.verse)
    ),
    selo: entry.selo,
    firstRefKey: entry.firstRefKey
  });
  const byChrono = (a, b) => {
    const ay = a.sortYear === null ? Number.MAX_SAFE_INTEGER : a.sortYear;
    const by = b.sortYear === null ? Number.MAX_SAFE_INTEGER : b.sortYear;
    return (ay - by) || (a.firstRefKey - b.firstRefKey)
      || a.name.localeCompare(b.name, 'pt');
  };

  // A mesma pessoa pode ter entrado pelo nome (evento) e pelo id
  // (nascimento/morte): funde pelo nome normalizado, sem duplicar.
  const mergedByName = new Map();
  for (const entry of entriesByKey.values()) {
    const key = normalizeAscii(stripQualifier(entry.name));
    const existing = mergedByName.get(key);
    if (!existing) {
      mergedByName.set(key, entry);
      continue;
    }
    if (!existing.id && entry.id) existing.id = entry.id;
    for (const role of entry.roles) existing.roles.add(role);
    for (const title of entry.eventTitles) {
      if (!existing.eventTitles.includes(title)) {
        existing.eventTitles.push(title);
      }
    }
    if (!existing.yearLabel && entry.yearLabel) {
      existing.yearLabel = entry.yearLabel;
    }
    if (entry.sortYear !== null
      && (existing.sortYear === null || entry.sortYear < existing.sortYear)) {
      existing.sortYear = entry.sortYear;
    }
    if (entry.firstRefKey < existing.firstRefKey) {
      existing.firstRefKey = entry.firstRefKey;
    }
    for (const [refKeyValue, ref] of entry.refs) {
      if (!existing.refs.has(refKeyValue)) {
        existing.refs.set(refKeyValue, ref);
      }
    }
    if (entry.selo === 'Fato') existing.selo = 'Fato';
  }

  const entries = Array.from(mergedByName.values()).map(finalize).sort(byChrono);
  entries.forEach((entry, idx) => { entry.order = idx + 1; });
  const entryIds = new Set(entries.map((e) => e.id).filter(Boolean));
  const coOccurrence = Array.from(coById.values())
    .filter((e) => !entryIds.has(e.id))
    .map(finalize).sort(byChrono);
  coOccurrence.forEach((entry, idx) => { entry.order = idx + 1; });

  const conf = confidenceInfo(place);
  return {
    place: {
      ...place,
      confidenceLabel: conf.label,
      confidencePercent: conf.percent,
      uncertainSite: conf.uncertain
    },
    entries,
    coOccurrence,
    status,
    gaps
  };
}

// ---------------------------------------------------------------------
// Cruzamento entre duas pessoas
// ---------------------------------------------------------------------

/**
 * Lugares que as duas pessoas visitaram — juntos (mesmo evento ou
 * mesmo versículo, quando a base permite dizer) ou em épocas
 * diferentes. Reusa as duas jornadas; nada é recalculado por fora.
 */
export async function getSharedPlacesBetweenPeople(idA, idB) {
  const [journeyA, journeyB] = await Promise.all([
    getJourneyForPerson(idA),
    getJourneyForPerson(idB)
  ]);
  if (!journeyA.person || !journeyB.person) {
    return {
      personA: journeyA.person, personB: journeyB.person,
      shared: [], status: journeyA.status
    };
  }
  const byKeyB = new Map(journeyB.stops.map(
    (s) => [normalizeAscii(stripQualifier(s.placeName)), s]
  ));
  const shared = [];
  for (const stopA of journeyA.stops) {
    const stopB = byKeyB.get(
      normalizeAscii(stripQualifier(stopA.placeName))
    );
    if (!stopB) continue;
    const together = stopA.coTravelers.some((c) => c.id === journeyB.person.id)
      || stopB.coTravelers.some((c) => c.id === journeyA.person.id)
      || stopA.eventTitles.some((t) => stopB.eventTitles.includes(t));
    shared.push({
      placeName: stopA.placeName,
      lat: stopA.lat,
      lng: stopA.lng,
      uncertainSite: stopA.uncertainSite,
      confidenceLabel: stopA.confidenceLabel,
      confidencePercent: stopA.confidencePercent,
      together,
      selo: together ? 'Fato' : 'Inferência',
      stopA,
      stopB
    });
  }
  shared.sort((a, b) => (Number(b.together) - Number(a.together))
    || ((a.stopA.firstRefKey ?? 0) - (b.stopA.firstRefKey ?? 0))
    || a.placeName.localeCompare(b.placeName, 'pt'));
  return {
    personA: journeyA.person,
    personB: journeyB.person,
    shared,
    status: journeyA.status
  };
}

/**
 * Motor das Viagens e Rotas Guiadas (Fase 3, F3-11, 19/12/2026):
 * enriquece as paradas do catálogo com a coordenada da base de
 * lugares instalada (GeografiaBiblica.ebapp via map-gazetteer) quando
 * o lugar é encontrado, calcula distâncias de etapa/acumuladas e
 * estimativa de dias como Modelo declarado (fator de terreno e ritmo
 * de marcha/navegação), busca sem acento e vínculo com as 18 rotas
 * GeoJSON existentes quando houver correspondência. Sem o módulo, a
 * rota usa as aproximações de atlas do catálogo e a tela avisa.
 */
import {
  BIBLICAL_JOURNEYS,
  JOURNEY_ERAS,
  guidedJourneyById
} from '../domain/biblical-journeys-catalog.js';
import {
  ensureBiblePlacesLoaded,
  findPlaceByName,
  getBiblePlacesLoadError
} from './map-gazetteer.js';
import { getAllJourneys } from './geo-layers-service.js';

const TERRAIN_FACTOR = { terrestre: 1.25, maritima: 1.05 };
const KM_PER_DAY = { terrestre: 25, maritima: 100 };

export function normalizeJourneyText(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function haversineKm(a, b) {
  const toRad = (deg) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2
    + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function formatJourneyKm(km) {
  const value = Number(km) || 0;
  if (value < 1) return 'menos de 1 km';
  if (value < 10) return `${value.toFixed(1).replace('.', ',')} km`;
  return `${Math.round(value).toLocaleString('pt-BR')} km`;
}

export function formatJourneyDays(days) {
  const value = Number(days) || 0;
  if (value <= 0) return '—';
  if (value < 1) return 'menos de 1 dia';
  const rounded = Math.round(value * 2) / 2;
  const label = Number.isInteger(rounded)
    ? String(rounded)
    : rounded.toFixed(1).replace('.', ',');
  return `≈ ${label} ${rounded === 1 ? 'dia' : 'dias'}`;
}

// Enriquece uma viagem: coordenada da base quando o lugar existe nela
// (nome em inglês é a chave do gazetteer), etapa/acumulado/dias.
export function enrichGuidedJourney(journey, { placesReady = false } = {}) {
  if (!journey) return null;
  let accumulatedKm = 0;
  let accumulatedDays = 0;
  const stops = journey.stops.map((stop, index) => {
    let lat = stop.lat;
    let lng = stop.lng;
    let coordSource = 'atlas';
    if (placesReady) {
      const place = findPlaceByName(stop.nameEn);
      const plat = place ? Number(place.lat) : NaN;
      const plng = place ? Number(place.lng) : NaN;
      if (Number.isFinite(plat) && Number.isFinite(plng)
        && Math.abs(plat - stop.lat) < 3 && Math.abs(plng - stop.lng) < 3) {
        lat = plat;
        lng = plng;
        coordSource = 'base';
      }
    }
    return { ...stop, index, lat, lng, coordSource, legKm: 0, legDays: 0, accumulatedKm: 0, accumulatedDays: 0 };
  });
  stops.forEach((stop, index) => {
    if (index > 0) {
      const mode = stop.mode === 'maritima' ? 'maritima' : 'terrestre';
      const straight = haversineKm(stops[index - 1], stop);
      stop.legKm = straight * (TERRAIN_FACTOR[mode] || 1.25);
      stop.legDays = stop.legKm / (KM_PER_DAY[mode] || 25);
      accumulatedKm += stop.legKm;
      accumulatedDays += stop.legDays;
    }
    stop.accumulatedKm = accumulatedKm;
    stop.accumulatedDays = accumulatedDays;
  });
  return {
    ...journey,
    stops,
    totalKm: accumulatedKm,
    totalDays: accumulatedDays,
    placesReady
  };
}

export async function loadGuidedJourney(journeyId) {
  const journey = guidedJourneyById(journeyId);
  if (!journey) return null;
  const placesReady = await ensureBiblePlacesLoaded().catch(() => false);
  return {
    journey: enrichGuidedJourney(journey, { placesReady }),
    placesReady,
    placesError: placesReady ? '' : getBiblePlacesLoadError()
  };
}

export function guidedJourneySummaries({ eraId = 'todas', query = '' } = {}) {
  const term = normalizeJourneyText(query);
  return BIBLICAL_JOURNEYS
    .filter((journey) => eraId === 'todas' || journey.eraId === eraId)
    .filter((journey) => {
      if (!term) return true;
      const haystack = normalizeJourneyText([
        journey.title, journey.people, journey.refs, journey.summary,
        journey.stops.map((stop) => stop.name).join(' ')
      ].join(' '));
      return term.split(/\s+/).every((word) => haystack.includes(word));
    })
    .map((journey) => {
      const enriched = enrichGuidedJourney(journey);
      return {
        id: journey.id,
        eraId: journey.eraId,
        title: journey.title,
        color: journey.color,
        kind: journey.kind,
        refs: journey.refs,
        people: journey.people,
        evidence: journey.evidence,
        summary: journey.summary,
        stopCount: journey.stops.length,
        totalKm: enriched.totalKm,
        totalDays: enriched.totalDays,
        firstStop: journey.stops[0]?.name || '',
        lastStop: journey.stops[journey.stops.length - 1]?.name || ''
      };
    });
}

const LINK_TERMS = {
  'abraao-ur-canaa': ['abraao'],
  'exodo-deserto': ['exodo'],
  'conquista-josue': ['josue', 'conquista'],
  'paulo-1': ['primeira viagem', '1a viagem', 'paulo 1'],
  'paulo-2': ['segunda viagem', '2a viagem', 'paulo 2'],
  'paulo-3': ['terceira viagem', '3a viagem', 'paulo 3'],
  'paulo-roma': ['roma'],
  'ministerio-galileia': ['galileia'],
  'ultima-subida': ['jerusalem'],
  'via-maris': ['via maris'],
  'estrada-real': ['estrada real', 'caminho do rei']
};

// Vínculo com as 18 rotas GeoJSON existentes (aba Rotas), quando a
// base de rotas está carregada e há correspondência pelo nome.
export function linkedExistingJourney(journeyId) {
  const terms = LINK_TERMS[journeyId];
  if (!terms) return null;
  let existing = [];
  try { existing = getAllJourneys({ era: 'all' }) || []; } catch (err) { existing = []; }
  const found = existing.find((item) => {
    const name = normalizeJourneyText(item?.name || item?.shortName || '');
    return terms.some((term) => name.includes(term));
  });
  return found ? { id: found.id, name: found.name || found.shortName || '' } : null;
}

export function guidedJourneysSelfTest() {
  const checks = [];
  const check = (name, ok) => checks.push({ name, ok: Boolean(ok) });
  check('42 viagens', BIBLICAL_JOURNEYS.length === 42);
  check('8 épocas', JOURNEY_ERAS.length === 8);
  const eraCounts = JOURNEY_ERAS.map((era) => BIBLICAL_JOURNEYS.filter((j) => j.eraId === era.id).length);
  check('épocas 6/5/4/7/4/6/7/3', eraCounts.join('/') === '6/5/4/7/4/6/7/3');
  check('toda viagem tem ao menos 3 paradas', BIBLICAL_JOURNEYS.every((j) => j.stops.length >= 3));
  check('referências válidas', BIBLICAL_JOURNEYS.every((j) => j.stops.every((s) => (
    s.book >= 1 && s.book <= 66 && s.chapter >= 1 && s.verse >= 1 && s.refLabel
  ))));
  check('coordenadas em faixa plausível', BIBLICAL_JOURNEYS.every((j) => j.stops.every((s) => (
    s.lat >= -5 && s.lat <= 50 && s.lng >= 5 && s.lng <= 60
  ))));
  check('selos Fato/Inferência', BIBLICAL_JOURNEYS.every((j) => ['Fato', 'Inferência'].includes(j.evidence)));
  const enriched = enrichGuidedJourney(BIBLICAL_JOURNEYS[0]);
  check('distância acumulada cresce', enriched.totalKm > 0
    && enriched.stops[enriched.stops.length - 1].accumulatedKm === enriched.totalKm);
  check('busca sem acento encontra Paulo', guidedJourneySummaries({ query: 'paulo roma' }).length >= 1);
  return { ok: checks.every((item) => item.ok), checks };
}

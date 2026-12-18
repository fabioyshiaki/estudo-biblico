// Leveza (18/12/2026): dado de recurso vira modulo de Aplicacoes (.ebapp)
// no tablet, nao embutido no APK. Este script so gera dados quando chamado
// de proposito para montar o modulo: EBAPP_MODULES=1 node scripts/build-geo-layers.mjs
if (process.env.EBAPP_MODULES !== '1') {
  console.log('[leveza] Geracao embutida desativada; use EBAPP_MODULES=1 para gerar o modulo .ebapp.');
  process.exit(0);
}

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { OT_ROUTES } from './data-ot-routes.mjs';
import { NT_ROUTES } from './data-nt-routes.mjs';
import {
  ROUTE_ERAS,
  REFUGE_CITIES,
  POLITICAL_EPOCHS,
  ANCIENT_ROADS
} from './data-geo-epochs.mjs';

const THEOGRAPHIC_REPO_URL = 'https://github.com/robertrouse/theographic-bible-metadata.git';
const OUT_JOURNEYS_FILE = path.resolve(process.cwd(), 'www/data/paul-journeys.json');
const OUT_LINKED_PLACES_FILE = path.resolve(process.cwd(), 'www/data/geo-linked-places.json');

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

const VARIANT_EXACT_PT = {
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
  'daughter of zion': 'Filha de Sião',
  'daughter zion': 'Filha de Sião',
  'daughter of judah': 'Filha de Judá',
  'daughter judah': 'Filha de Judá',
  'holy city': 'Cidade Santa',
  'the lord is there': 'O Senhor Está Ali',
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
  'eden': 'Éden',
  'garden of eden': 'Jardim do Éden',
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

function isInternalRecordId(str) {
  const clean = String(str || '').trim();
  if (!clean) return true;
  if (/^rec[a-z0-9]{11,}$/i.test(clean)) return true;
  if (/^[a-z0-9]{15,}$/i.test(clean) && /\d/.test(clean) && /[a-z]/i.test(clean)) return true;
  return false;
}

function translateVariantToPt(rawName, depth = 0) {
  const clean = String(rawName || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
  if (!clean) return '';
  const low = clean.toLowerCase();
  if (VARIANT_EXACT_PT[low]) return VARIANT_EXACT_PT[low];
  if (depth > 3) return clean;

  const parenM = /^(.+?)\s*\(([^)]+)\)$/.exec(clean);
  if (parenM && parenM[1] && parenM[2]) {
    const qMap = {
      garden: 'Jardim', territory: 'Território', tribe: 'Tribo', region: 'Região',
      kingdom: 'Reino', city: 'Cidade', river: 'Rio', mount: 'Monte', valley: 'Vale'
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

function findGeoFiles(rootDir) {
  const geoDir = path.join(rootDir, 'geo');
  if (!fs.existsSync(geoDir)) return [];
  const results = [];
  const queue = [geoDir];
  while (queue.length) {
    const dir = queue.shift();
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch (err) {
      continue;
    }
    for (const ent of entries) {
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) {
        queue.push(full);
      } else if (ent.isFile() && /\.(?:geojson|json)$/i.test(ent.name)) {
        results.push(full);
      }
    }
  }
  return results;
}

function simplifyCoordsRing(coords, maxPts = 24) {
  if (!Array.isArray(coords) || coords.length <= maxPts) return coords;
  const step = Math.max(1, Math.floor(coords.length / maxPts));
  const out = [];
  for (let i = 0; i < coords.length; i += step) {
    out.push(coords[i]);
  }
  const last = coords[coords.length - 1];
  if (out[out.length - 1] !== last) out.push(last);
  return out;
}

function roundCoordPair(pair) {
  if (!Array.isArray(pair) || pair.length < 2) return null;
  const lon = Number(pair[0]);
  const lat = Number(pair[1]);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  return [Math.round(lon * 10000) / 10000, Math.round(lat * 10000) / 10000];
}

function compactGeometry(geom) {
  if (!geom || typeof geom !== 'object' || !geom.type) return null;
  if (geom.type === 'Point') {
    const pt = roundCoordPair(geom.coordinates);
    return pt ? { type: 'Point', coordinates: pt } : null;
  }
  if (geom.type === 'LineString' && Array.isArray(geom.coordinates)) {
    const line = simplifyCoordsRing(geom.coordinates, 36).map(roundCoordPair).filter(Boolean);
    return line.length >= 2 ? { type: 'LineString', coordinates: line } : null;
  }
  if (geom.type === 'Polygon' && Array.isArray(geom.coordinates) && Array.isArray(geom.coordinates[0])) {
    const ring = simplifyCoordsRing(geom.coordinates[0], 28).map(roundCoordPair).filter(Boolean);
    return ring.length >= 4 ? { type: 'Polygon', coordinates: [ring] } : null;
  }
  if (geom.type === 'MultiPolygon' && Array.isArray(geom.coordinates)) {
    const polys = [];
    for (const poly of geom.coordinates.slice(0, 4)) {
      if (Array.isArray(poly) && Array.isArray(poly[0])) {
        const ring = simplifyCoordsRing(poly[0], 22).map(roundCoordPair).filter(Boolean);
        if (ring.length >= 4) polys.push([ring]);
      }
    }
    return polys.length ? { type: 'MultiPolygon', coordinates: polys } : null;
  }
  return null;
}

function extractLinkedPlacesSummary(geojsonPath) {
  if (!geojsonPath || !fs.existsSync(geojsonPath)) {
    return {
      v: 2,
      source: 'Theographic Linked Places Format (fallback)',
      totalFeatures: 0,
      nonPointCount: 0,
      variantPlaceCount: 0,
      nonPointFeatures: [],
      historicalVariants: {}
    };
  }

  const parsed = JSON.parse(fs.readFileSync(geojsonPath, 'utf8'));
  const features = Array.isArray(parsed && parsed.features) ? parsed.features : [];
  const nonPointFeatures = [];
  const historicalVariants = {};

  for (const feat of features) {
    if (!feat || typeof feat !== 'object') continue;
    const props = feat.properties || {};
    const title = String(props.title || props.name || '').trim();
    if (!title || isInternalRecordId(title)) continue;

    const titlePt = translateVariantToPt(title);
    const rawNames = Array.isArray(feat.names) ? feat.names : (Array.isArray(props.names) ? props.names : []);
    const variants = [];
    const seenVar = new Set([title.toLowerCase(), titlePt.toLowerCase()]);

    for (const item of rawNames) {
      const rawNm = typeof item === 'string'
        ? item.trim()
        : (item && typeof item === 'object' ? String(item.toponym || item.name || '').trim() : '');
      if (!rawNm || isInternalRecordId(rawNm)) continue;

      const rawLang = (item && typeof item === 'object' && item.lang)
        ? String(item.lang).trim().toLowerCase()
        : '';
      const isEnglishOrEmpty = !rawLang || rawLang === 'en' || rawLang === 'eng';
      const finalName = isEnglishOrEmpty ? translateVariantToPt(rawNm) : rawNm;
      if (!finalName || seenVar.has(finalName.toLowerCase())) continue;
      seenVar.add(finalName.toLowerCase());

      const entry = { name: finalName };
      if (rawLang && !isEnglishOrEmpty) {
        entry.lang = LANG_LABEL_PT[rawLang] || rawLang;
      }
      if (item && typeof item === 'object' && item.citation && item.citation.label) {
        entry.source = String(item.citation.label).trim();
      }
      variants.push(entry);
    }

    if (variants.length) {
      historicalVariants[title.toLowerCase()] = variants.slice(0, 8);
    }

    const geom = feat.geometry;
    if (geom && geom.type && geom.type !== 'Point') {
      const compact = compactGeometry(geom);
      if (compact) {
        nonPointFeatures.push({
          title: titlePt || title,
          featureType: String(props.featureType || props.type || '').trim(),
          geometry: compact
        });
      }
    }
  }

  return {
    v: 2,
    source: 'Theographic Bible Metadata — Linked Places Format (CC BY-SA 4.0)',
    rawUrl: 'https://raw.githubusercontent.com/robertrouse/theographic-bible-metadata/master/geo/bible-places.geojson',
    totalFeatures: features.length,
    nonPointCount: nonPointFeatures.length,
    variantPlaceCount: Object.keys(historicalVariants).length,
    nonPointFeatures,
    historicalVariants
  };
}

function writeSafeJson(filePath, payload) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const text = JSON.stringify(payload);
  fs.writeFileSync(filePath, text, 'utf8');
  return (Buffer.byteLength(text, 'utf8') / 1024).toFixed(1);
}

function buildGeoLayers() {
  let tmpDir = '';
  let discoveredGeoFiles = [];
  let linkedPlacesPayload = {
    v: 2,
    source: 'Theographic Linked Places Format (fallback)',
    rawUrl: 'https://raw.githubusercontent.com/robertrouse/theographic-bible-metadata/master/geo/bible-places.geojson',
    totalFeatures: 0,
    nonPointCount: 0,
    variantPlaceCount: 0,
    nonPointFeatures: [],
    historicalVariants: {}
  };

  try {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'theographic-geo-'));
    console.log('[build-geo-layers] Clonando pasta geo/ de Theographic Bible Metadata...');
    execFileSync('git', ['clone', '--depth', '1', THEOGRAPHIC_REPO_URL, tmpDir], {
      stdio: 'pipe',
      timeout: 120000
    });

    discoveredGeoFiles = findGeoFiles(tmpDir);
    console.log(
      '[build-geo-layers] Arquivos encontrados em geo/:',
      discoveredGeoFiles.map((f) => path.relative(tmpDir, f)).join(', ') || 'nenhum'
    );

    const lpfPath = discoveredGeoFiles.find((f) => path.basename(f).toLowerCase() === 'bible-places.geojson');
    if (lpfPath) {
      linkedPlacesPayload = extractLinkedPlacesSummary(lpfPath);
    }
  } catch (err) {
    console.warn(
      `::warning::[build-geo-layers] Falha ao clonar Theographic geo/: ${err && err.message ? err.message : String(err)} — mantendo camadas curadas completas.`
    );
  } finally {
    if (tmpDir) {
      try {
        fs.rmSync(tmpDir, { recursive: true, force: true });
      } catch (err) {
        // Ignora erro na remoção do temporário
      }
    }
  }

  const allJourneys = [...OT_ROUTES, ...NT_ROUTES].sort((a, b) => (a.order || 0) - (b.order || 0));
  const romanEpoch = POLITICAL_EPOCHS.find((e) => e.id === 'roman_empire');
  const romanProvincesCompat = romanEpoch ? romanEpoch.territories : [];

  const journeysPayload = {
    v: 2,
    source: 'Escrituras (AT/NT) + OpenBible.info (CC-BY 4.0) + Theographic / Viz.Bible (CC BY-SA 4.0)',
    discoveredRepoGeoFiles: discoveredGeoFiles.map((f) => path.basename(f)),
    routeEras: ROUTE_ERAS,
    journeys: allJourneys,
    epochs: POLITICAL_EPOCHS,
    refugeCities: REFUGE_CITIES,
    provinces: romanProvincesCompat,
    roads: ANCIENT_ROADS
  };

  const routesKb = writeSafeJson(OUT_JOURNEYS_FILE, journeysPayload);
  const lpfKb = writeSafeJson(OUT_LINKED_PLACES_FILE, linkedPlacesPayload);

  const totalStops = allJourneys.reduce((acc, j) => acc + (Array.isArray(j.stops) ? j.stops.length : 0), 0);
  const totalTerritories = POLITICAL_EPOCHS.reduce((acc, e) => acc + (Array.isArray(e.territories) ? e.territories.length : 0), 0);

  console.log(
    `[build-geo-layers] Gerado ${OUT_JOURNEYS_FILE} v2 (${routesKb} KB): ` +
    `${allJourneys.length} rotas bíblicas (${OT_ROUTES.length} AT + ${NT_ROUTES.length} NT, ${totalStops} paradas), ` +
    `${POLITICAL_EPOCHS.length} épocas políticas (${totalTerritories} territórios), ` +
    `${REFUGE_CITIES.length} cidades de refúgio, ${ANCIENT_ROADS.length} estradas antigas.`
  );
  console.log(
    `[build-geo-layers] Gerado ${OUT_LINKED_PLACES_FILE} v2 (${lpfKb} KB): ` +
    `${linkedPlacesPayload.totalFeatures} feições LPF, ${linkedPlacesPayload.nonPointCount} geometrias de área/linha, ${linkedPlacesPayload.variantPlaceCount} locais com variantes históricas.`
  );
}

buildGeoLayers();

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
      v: 1,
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
    if (!title) continue;

    const rawNames = Array.isArray(feat.names) ? feat.names : (Array.isArray(props.names) ? props.names : []);
    const variants = [];
    const seenVar = new Set([title.toLowerCase()]);
    for (const item of rawNames) {
      if (typeof item === 'string') {
        const clean = item.trim();
        if (clean && !seenVar.has(clean.toLowerCase())) {
          seenVar.add(clean.toLowerCase());
          variants.push({ name: clean });
        }
      } else if (item && typeof item === 'object') {
        const nm = String(item.toponym || item.name || '').trim();
        if (!nm || seenVar.has(nm.toLowerCase())) continue;
        seenVar.add(nm.toLowerCase());
        const entry = { name: nm };
        if (item.lang) entry.lang = String(item.lang).trim();
        if (item.citation && item.citation.label) entry.source = String(item.citation.label).trim();
        variants.push(entry);
      }
    }

    if (variants.length) {
      historicalVariants[title.toLowerCase()] = variants.slice(0, 8);
    }

    const geom = feat.geometry;
    if (geom && geom.type && geom.type !== 'Point') {
      const compact = compactGeometry(geom);
      if (compact) {
        nonPointFeatures.push({
          title,
          featureType: String(props.featureType || props.type || '').trim(),
          geometry: compact
        });
      }
    }
  }

  return {
    v: 1,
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
    v: 1,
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
    `[build-geo-layers] Gerado ${OUT_LINKED_PLACES_FILE} (${lpfKb} KB): ` +
    `${linkedPlacesPayload.totalFeatures} feições LPF, ${linkedPlacesPayload.nonPointCount} geometrias de área/linha, ${linkedPlacesPayload.variantPlaceCount} locais com variantes históricas.`
  );
}

buildGeoLayers();

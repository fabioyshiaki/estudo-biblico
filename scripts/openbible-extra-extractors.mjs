import fs from 'node:fs';
import path from 'node:path';

const ALLOWED_MODIFIERS = new Set(['<', 'along', 'near', 'on', '>']);

// Corpos d'água bíblicos curados em GeoJSON ([lng, lat]) como base garantida
// complementada automaticamente pelas geometrias reais extraídas da pasta geometry/ do OpenBible.info.
const CURATED_WATER_FEATURES = [
  {
    type: 'Feature',
    properties: { title: 'Mar da Galileia (Genesaré / Quinerete)', nameEn: 'Sea of Galilee', featureType: 'sea', kind: 'water', note: 'Lago de água doce na Galileia (c. 21 km × 13 km), centro do ministério de Jesus.' },
    geometry: {
      type: 'Polygon',
      coordinates: [[[35.565, 32.893], [35.612, 32.891], [35.642, 32.852], [35.646, 32.796], [35.635, 32.742], [35.596, 32.705], [35.568, 32.708], [35.553, 32.749], [35.534, 32.796], [35.518, 32.838], [35.538, 32.874], [35.565, 32.893]]]
    }
  },
  {
    type: 'Feature',
    properties: { title: 'Mar Morto (Mar Salgado)', nameEn: 'Dead Sea', featureType: 'sea', kind: 'water', note: 'Ponto mais baixo da superfície terrestre (c. -430 m), limite oriental de Judá.' },
    geometry: {
      type: 'Polygon',
      coordinates: [[[35.485, 31.766], [35.566, 31.756], [35.588, 31.662], [35.576, 31.540], [35.552, 31.425], [35.536, 31.300], [35.472, 31.268], [35.488, 31.148], [35.424, 31.048], [35.366, 31.086], [35.374, 31.242], [35.388, 31.420], [35.412, 31.568], [35.448, 31.695], [35.485, 31.766]]]
    }
  },
  {
    type: 'Feature',
    properties: { title: 'Águas de Merom (Lago Hulé)', nameEn: 'Waters of Merom', featureType: 'sea', kind: 'water', note: 'Vale lacustre ao norte do Mar da Galileia ligado à campanha do norte de Josué (Js 11:5–7).' },
    geometry: {
      type: 'Polygon',
      coordinates: [[[35.592, 33.092], [35.626, 33.090], [35.632, 33.058], [35.608, 33.046], [35.586, 33.066], [35.592, 33.092]]]
    }
  },
  {
    type: 'Feature',
    properties: { title: 'Mar Vermelho (Golfos de Suez e Ácaba)', nameEn: 'Red Sea', featureType: 'sea', kind: 'water', note: 'Braços setentrionais do Mar Vermelho ladeando a Península do Sinai (Êx 14–15; 1Rs 9:26).' },
    geometry: {
      type: 'MultiPolygon',
      coordinates: [
        [[[32.51, 29.97], [32.60, 29.94], [32.78, 29.40], [33.14, 28.88], [33.55, 28.35], [34.15, 27.72], [34.55, 27.60], [34.48, 28.08], [34.68, 28.58], [34.86, 29.10], [34.98, 29.55], [34.92, 29.56], [34.72, 29.12], [34.50, 28.60], [34.34, 28.02], [34.04, 27.78], [33.70, 27.86], [33.24, 28.48], [32.82, 29.12], [32.52, 29.68], [32.51, 29.97]]]
      ]
    }
  },
  {
    type: 'Feature',
    properties: { title: 'Rio Jordão', nameEn: 'Jordan River', featureType: 'river', kind: 'water', note: 'Principal rio de Israel, das nascentes do Hermom até o Mar Morto (Js 3; 2Rs 5; Mt 3).' },
    geometry: {
      type: 'LineString',
      coordinates: [[35.652, 33.248], [35.616, 33.130], [35.612, 33.035], [35.622, 32.948], [35.605, 32.892], [35.572, 32.710], [35.565, 32.620], [35.558, 32.510], [35.552, 32.390], [35.564, 32.265], [35.554, 32.140], [35.542, 32.010], [35.548, 31.880], [35.546, 31.766]]
    }
  },
  {
    type: 'Feature',
    properties: { title: 'Rio Jarmuque', nameEn: 'Yarmouk River', featureType: 'river', kind: 'water', note: 'Principal afluente oriental do rio Jordão, entre Basã e Gileade.' },
    geometry: {
      type: 'LineString',
      coordinates: [[36.120, 32.735], [35.920, 32.720], [35.750, 32.695], [35.635, 32.665], [35.565, 32.638]]
    }
  },
  {
    type: 'Feature',
    properties: { title: 'Rio Jaboque', nameEn: 'Jabbok River', featureType: 'river', kind: 'water', note: 'Afluente oriental do Jordão onde Jacó lutou com o anjo em Peniel (Gn 32:22).' },
    geometry: {
      type: 'LineString',
      coordinates: [[35.980, 32.010], [35.995, 32.140], [35.850, 32.195], [35.680, 32.185], [35.556, 32.105]]
    }
  },
  {
    type: 'Feature',
    properties: { title: 'Rio Arnom', nameEn: 'Arnon River', featureType: 'river', kind: 'water', note: 'Profundo cânion a leste do Mar Morto que separava Moabe dos amorreus (Nm 21:13; Dt 2:24).' },
    geometry: {
      type: 'LineString',
      coordinates: [[36.020, 31.340], [35.860, 31.420], [35.720, 31.455], [35.566, 31.465]]
    }
  },
  {
    type: 'Feature',
    properties: { title: 'Rio Quisom', nameEn: 'Kishon River', featureType: 'river', kind: 'water', note: 'Atravessa o vale de Jezreel junto ao Monte Carmelo (Jz 4–5; 1Rs 18:40).' },
    geometry: {
      type: 'LineString',
      coordinates: [[35.340, 32.545], [35.230, 32.630], [35.125, 32.715], [35.035, 32.812]]
    }
  },
  {
    type: 'Feature',
    properties: { title: 'Ribeiro de Cedrom', nameEn: 'Kidron Valley', featureType: 'river', kind: 'water', note: 'Vale torrencial entre Jerusalém e o Monte das Oliveiras descendo até o Mar Morto (2Sm 15:23; Jo 18:1).' },
    geometry: {
      type: 'LineString',
      coordinates: [[35.238, 31.792], [35.241, 31.770], [35.275, 31.732], [35.355, 31.692], [35.432, 31.662]]
    }
  },
  {
    type: 'Feature',
    properties: { title: 'Ribeiro do Egito (Wadi el-Arish)', nameEn: 'Brook of Egypt', featureType: 'river', kind: 'water', note: 'Fronteira sudoeste tradicional da Terra Prometida (Nm 34:5; Js 15:4).' },
    geometry: {
      type: 'LineString',
      coordinates: [[34.220, 29.850], [34.110, 30.320], [33.940, 30.760], [33.802, 31.142]]
    }
  },
  {
    type: 'Feature',
    properties: { title: 'Rio Nilo (e Delta)', nameEn: 'Nile River', featureType: 'river', kind: 'water', note: 'Eixo vital do Egito bíblico (Gn 41; Êx 1–7; Is 19).' },
    geometry: {
      type: 'MultiLineString',
      coordinates: [
        [[32.890, 24.090], [32.640, 25.690], [31.690, 26.560], [31.180, 27.180], [30.760, 28.100], [31.110, 29.070], [31.235, 30.050], [31.130, 30.180]],
        [[31.130, 30.180], [30.820, 30.720], [30.420, 31.400]],
        [[31.130, 30.180], [31.250, 30.780], [31.810, 31.490]]
      ]
    }
  },
  {
    type: 'Feature',
    properties: { title: 'Rio Eufrates', nameEn: 'Euphrates River', featureType: 'river', kind: 'water', note: 'Grande rio da Mesopotâmia mencionado desde o Éden até o Apocalipse (Gn 2:14; 15:18; Jr 46; Ap 9:14).' },
    geometry: {
      type: 'LineString',
      coordinates: [[38.750, 38.200], [38.015, 36.829], [38.120, 36.020], [39.010, 35.940], [40.140, 35.330], [40.910, 34.450], [42.380, 34.120], [43.780, 33.350], [44.421, 32.542], [45.280, 31.320], [46.103, 30.963], [47.430, 31.000], [48.550, 29.950]]
    }
  },
  {
    type: 'Feature',
    properties: { title: 'Rio Tigre (Hidequel)', nameEn: 'Tigris River', featureType: 'river', kind: 'water', note: 'Rio oriental da Mesopotâmia junto a Nínive e Assur (Gn 2:14; Dn 10:4).' },
    geometry: {
      type: 'LineString',
      coordinates: [[40.220, 37.910], [41.780, 37.710], [42.360, 37.250], [43.153, 36.359], [43.260, 35.457], [43.880, 34.200], [44.366, 33.315], [45.820, 32.510], [47.150, 31.840], [47.430, 31.000]]
    }
  },
  {
    type: 'Feature',
    properties: { title: 'Rio Litani (Norte da Fenícia)', nameEn: 'Litani River', featureType: 'river', kind: 'water', note: 'Principal curso d\'água do sul do Líbano, ao norte de Tiro e da Alta Galileia.' },
    geometry: {
      type: 'LineString',
      coordinates: [[36.120, 33.950], [35.720, 33.540], [35.530, 33.330], [35.242, 33.335]]
    }
  }
];

function cleanName(raw) {
  return String(raw || '')
    .replace(/\s+\d+$/, '')
    .replace(/_/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeAscii(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function asArray(val) {
  if (Array.isArray(val)) return val;
  if (val === undefined || val === null || val === '') return [];
  return [val];
}

function round4(n) {
  return Math.round(Number(n) * 10000) / 10000;
}

function parseLonLatSimple(val) {
  if (!val) return null;
  if (typeof val === 'string') {
    const parts = val.split(',').map((s) => Number(s.trim()));
    if (parts.length >= 2 && Number.isFinite(parts[0]) && Number.isFinite(parts[1])) {
      const lng = parts[0];
      const lat = parts[1];
      if (lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180) {
        return { lat, lng };
      }
    }
    return null;
  }
  if (Array.isArray(val) && val.length >= 2) {
    const lng = Number(val[0]);
    const lat = Number(val[1]);
    if (Number.isFinite(lat) && Number.isFinite(lng) && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180) {
      return { lat, lng };
    }
  }
  return null;
}

function getModernLabel(modernRec) {
  if (!modernRec || typeof modernRec !== 'object') return '';
  return cleanName(
    modernRec.friendly_id ||
    modernRec.name ||
    modernRec.title ||
    (Array.isArray(modernRec.names) && modernRec.names[0] && (modernRec.names[0].name || modernRec.names[0])) ||
    ''
  );
}

function extractScoreMetrics(ident) {
  if (!ident || typeof ident !== 'object') {
    return { confidence: null, trend: 0, sortScore: 0 };
  }

  let confidence = null;
  let trend = 0;
  let sortScore = 0;

  if (typeof ident.score === 'number' && Number.isFinite(ident.score)) {
    sortScore = ident.score;
    confidence = Math.max(0, Math.min(1000, Math.round(ident.score)));
  } else if (ident.score && typeof ident.score === 'object') {
    const tt = Number(ident.score.time_total);
    const vt = Number(ident.score.vote_total);
    const slope = Number(ident.score.time_slope);

    if (Number.isFinite(tt)) {
      confidence = Math.max(0, Math.min(1000, Math.round(tt)));
      sortScore = tt;
    } else if (Number.isFinite(vt)) {
      sortScore = vt;
      confidence = vt >= 500
        ? Math.min(960, 720 + Math.round((vt - 500) / 4))
        : Math.max(40, Math.min(720, Math.round((vt / 500) * 720)));
    }

    if (Number.isFinite(slope)) {
      if (slope >= 2.5) trend = 1;
      else if (slope <= -2.5) trend = -1;
    } else if (Array.isArray(ident.score.time_values) && ident.score.time_values.length >= 2) {
      const vals = ident.score.time_values.map(Number).filter(Number.isFinite);
      if (vals.length >= 2) {
        const diff = vals[vals.length - 1] - vals[0];
        if (diff >= 60) trend = 1;
        else if (diff <= -60) trend = -1;
      }
    }
  }

  return { confidence, trend, sortScore };
}

function collectGeometryIdsFromObj(obj, outArr) {
  if (!obj || typeof obj !== 'object') return;
  for (const field of ['geometry_id', 'precise_geometry_id', 'radius_geometry_id', 'approximate_geometry_id']) {
    if (obj[field]) outArr.push(String(obj[field]));
  }
  for (const g of asArray(obj.geometries)) {
    if (typeof g === 'string') outArr.push(g);
    else if (g && typeof g === 'object' && g.id) outArr.push(String(g.id));
  }
}

function resolveIdentificationTarget(ident, modernById, ancientById, modernCoordsById, geomCoordsById, resolveAncientGeo) {
  if (!ident || typeof ident !== 'object') return null;

  let pt = parseLonLatSimple(ident.lonlat) ||
    (ident.modern_id ? modernCoordsById.get(ident.modern_id) : null) ||
    (ident.geometry_id ? geomCoordsById.get(ident.geometry_id) : null);

  let modernId = ident.modern_id || (ident.id_source === 'modern' ? ident.id : '') || '';
  const geometryIds = [];
  collectGeometryIdsFromObj(ident, geometryIds);

  let radiusMeters = Number(ident.geometry_radius_meters);
  if (!Number.isFinite(radiusMeters) || radiusMeters <= 0) radiusMeters = 0;

  if (!pt && ident.id_source === 'modern' && ident.id && modernCoordsById.has(ident.id)) {
    pt = modernCoordsById.get(ident.id);
    modernId = ident.id;
  }

  if (Array.isArray(ident.resolutions)) {
    for (const res of ident.resolutions) {
      if (!res || typeof res !== 'object') continue;
      collectGeometryIdsFromObj(res, geometryIds);
      if (!radiusMeters && Number.isFinite(Number(res.geometry_radius_meters)) && Number(res.geometry_radius_meters) > 0) {
        radiusMeters = Math.round(Number(res.geometry_radius_meters));
      }
      if (!modernId && res.modern_id) modernId = String(res.modern_id);

      if (!pt) {
        pt =
          parseLonLatSimple(res.lonlat) ||
          (res.modern_id ? modernCoordsById.get(res.modern_id) : null) ||
          (res.geometry_id ? geomCoordsById.get(res.geometry_id) : null);
        if (!pt && res.ancient_id && ancientById.has(res.ancient_id)) {
          const sub = resolveAncientGeo(ancientById.get(res.ancient_id));
          if (sub && sub.pt) {
            pt = sub.pt;
            if (!modernId && sub.modernId) modernId = sub.modernId;
          }
        }
      }
    }
  }

  const modernRec = modernId ? modernById.get(modernId) : null;
  collectGeometryIdsFromObj(modernRec, geometryIds);

  const modernName = getModernLabel(modernRec) || cleanName(ident.description || '');
  const rawMod = String(ident.modifier || '').trim().toLowerCase();
  const modifier = ALLOWED_MODIFIERS.has(rawMod) ? rawMod : '';

  return {
    pt,
    modernId,
    modernName,
    modifier,
    radiusMeters: Math.round(radiusMeters),
    geometryIds: Array.from(new Set(geometryIds))
  };
}

export function extractIdentificationDetails(
  ancientRec,
  { modernById, ancientById, modernCoordsById, geomCoordsById, resolveAncientGeo, primaryCoords, primaryModernId }
) {
  const idents = Array.isArray(ancientRec && ancientRec.identifications)
    ? ancientRec.identifications
    : [];

  const sourceSet = new Set();
  for (const ident of idents) {
    if (ident && ident.votes && Array.isArray(ident.votes.sources)) {
      for (const s of ident.votes.sources) {
        const clean = String(s || '').trim();
        if (clean) sourceSet.add(clean);
      }
    }
  }

  const ranked = idents
    .map((ident) => ({
      ident,
      metrics: extractScoreMetrics(ident)
    }))
    .sort((a, b) => b.metrics.sortScore - a.metrics.sortScore);

  const primaryModernRec = primaryModernId ? modernById.get(primaryModernId) : null;
  let confidence = null;
  let trend = 0;
  let modernName = getModernLabel(primaryModernRec);
  let modifier = '';
  let radiusMeters = 0;
  const primaryGeometryIds = [];
  const allModernIds = new Set();
  if (primaryModernId) allModernIds.add(String(primaryModernId));
  collectGeometryIdsFromObj(ancientRec, primaryGeometryIds);
  collectGeometryIdsFromObj(primaryModernRec, primaryGeometryIds);

  const candidates = [];
  const seenCand = new Set();
  const pLat = primaryCoords ? Number(primaryCoords.lat) : NaN;
  const pLng = primaryCoords ? Number(primaryCoords.lng) : NaN;

  ranked.forEach((item, idx) => {
    const resolved = resolveIdentificationTarget(
      item.ident,
      modernById,
      ancientById,
      modernCoordsById,
      geomCoordsById,
      resolveAncientGeo
    );
    if (!resolved) return;
    if (resolved.modernId) allModernIds.add(String(resolved.modernId));

    if (idx === 0) {
      confidence = item.metrics.confidence;
      trend = item.metrics.trend;
      if (resolved.modernName) modernName = resolved.modernName;
      modifier = resolved.modifier;
      radiusMeters = resolved.radiusMeters;
      for (const gid of resolved.geometryIds) {
        if (!primaryGeometryIds.includes(gid)) primaryGeometryIds.push(gid);
      }
      return;
    }

    if (!resolved.pt || candidates.length >= 4) return;
    if (item.metrics.confidence !== null && item.metrics.confidence < 30) return;

    const cLat = round4(resolved.pt.lat);
    const cLng = round4(resolved.pt.lng);
    const distFromPrimary = Number.isFinite(pLat) && Number.isFinite(pLng)
      ? Math.hypot(cLat - pLat, cLng - pLng)
      : 999;

    const candLabel = resolved.modernName || `Hipótese #${candidates.length + 2}`;
    if (distFromPrimary < 0.015 && candLabel.toLowerCase() === modernName.toLowerCase()) {
      return;
    }

    const sig = `${cLat.toFixed(2)}|${cLng.toFixed(2)}|${candLabel.toLowerCase()}`;
    if (seenCand.has(sig)) return;
    seenCand.add(sig);

    candidates.push([
      candLabel,
      cLat,
      cLng,
      item.metrics.confidence !== null ? item.metrics.confidence : 0,
      resolved.modifier || '',
      resolved.radiusMeters || 0
    ]);
  });

  if (confidence === null && ancientRec && ancientRec.modern_associations && typeof ancientRec.modern_associations === 'object') {
    const vals = Object.values(ancientRec.modern_associations);
    if (vals.length) {
      const first = vals[0];
      const raw = typeof first === 'number'
        ? first
        : Number(first && (first.time_total ?? first.score ?? 0));
      if (Number.isFinite(raw) && raw > 0) {
        confidence = Math.max(0, Math.min(1000, Math.round(raw)));
      }
    }
  }

  return {
    confidence,
    trend,
    modernName,
    modifier,
    radiusMeters,
    sourceCount: sourceSet.size,
    candidates,
    primaryGeometryIds: Array.from(new Set(primaryGeometryIds)),
    allModernIds: Array.from(allModernIds)
  };
}

// ============================================================================
// EXTRAÇÃO DE CORPOS D'ÁGUA REAIS DA PASTA geometry/ DO OPENBIBLE + CURADOS
// ============================================================================

function collectGeoJsonFilesMap(rootDir) {
  const map = new Map();
  const geoDir = path.join(rootDir, 'geometry');
  if (!fs.existsSync(geoDir)) return map;

  const queue = [geoDir];
  while (queue.length) {
    const cur = queue.shift();
    let ents;
    try {
      ents = fs.readdirSync(cur, { withFileTypes: true });
    } catch (err) {
      continue;
    }
    for (const ent of ents) {
      const full = path.join(cur, ent.name);
      if (ent.isDirectory()) {
        queue.push(full);
      } else if (ent.isFile() && /\.(?:geojson|json)$/i.test(ent.name)) {
        const base = ent.name.replace(/\.(?:geojson|json)$/i, '').toLowerCase();
        const relFromGeo = path.relative(geoDir, full).replace(/\\/g, '/').toLowerCase();
        if (!map.has(base)) map.set(base, full);
        if (!map.has(relFromGeo)) map.set(relFromGeo, full);
      }
    }
  }
  return map;
}

function simplifyLineCoords(coords, maxPts = 36) {
  if (!Array.isArray(coords) || coords.length <= maxPts) {
    return (Array.isArray(coords) ? coords : [])
      .filter((p) => Array.isArray(p) && p.length >= 2 && Number.isFinite(Number(p[0])) && Number.isFinite(Number(p[1])))
      .map((p) => [round4(p[0]), round4(p[1])]);
  }
  const step = Math.max(1, (coords.length - 1) / (maxPts - 1));
  const out = [];
  for (let i = 0; i < maxPts; i++) {
    const idx = Math.min(coords.length - 1, Math.round(i * step));
    const p = coords[idx];
    if (Array.isArray(p) && p.length >= 2 && Number.isFinite(Number(p[0])) && Number.isFinite(Number(p[1]))) {
      out.push([round4(p[0]), round4(p[1])]);
    }
  }
  return out;
}

function simplifyGeoJsonGeometry(geom) {
  if (!geom || typeof geom !== 'object' || !geom.type) return null;

  if (geom.type === 'LineString' && Array.isArray(geom.coordinates)) {
    const line = simplifyLineCoords(geom.coordinates, 44);
    return line.length >= 2 ? { type: 'LineString', coordinates: line } : null;
  }
  if (geom.type === 'MultiLineString' && Array.isArray(geom.coordinates)) {
    const lines = geom.coordinates
      .slice(0, 8)
      .map((l) => simplifyLineCoords(l, 30))
      .filter((l) => l.length >= 2);
    return lines.length ? { type: 'MultiLineString', coordinates: lines } : null;
  }
  if (geom.type === 'Polygon' && Array.isArray(geom.coordinates) && Array.isArray(geom.coordinates[0])) {
    const ring = simplifyLineCoords(geom.coordinates[0], 36);
    if (ring.length < 4) return null;
    if (ring[0][0] !== ring[ring.length - 1][0] || ring[0][1] !== ring[ring.length - 1][1]) {
      ring.push(ring[0]);
    }
    return { type: 'Polygon', coordinates: [ring] };
  }
  if (geom.type === 'MultiPolygon' && Array.isArray(geom.coordinates)) {
    const polys = [];
    for (const poly of geom.coordinates.slice(0, 4)) {
      if (!Array.isArray(poly) || !Array.isArray(poly[0])) continue;
      const ring = simplifyLineCoords(poly[0], 26);
      if (ring.length < 4) continue;
      if (ring[0][0] !== ring[ring.length - 1][0] || ring[0][1] !== ring[ring.length - 1][1]) {
        ring.push(ring[0]);
      }
      polys.push([ring]);
    }
    return polys.length ? { type: 'MultiPolygon', coordinates: polys } : null;
  }
  return null;
}

function readGeometryFromFile(filePath) {
  try {
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    if (!parsed || typeof parsed !== 'object') return null;

    if (parsed.type === 'FeatureCollection' && Array.isArray(parsed.features)) {
      for (const f of parsed.features) {
        if (f && f.geometry && f.geometry.type !== 'Point') {
          const g = simplifyGeoJsonGeometry(f.geometry);
          if (g) return g;
        }
      }
      return null;
    }
    if (parsed.type === 'Feature' && parsed.geometry) {
      return simplifyGeoJsonGeometry(parsed.geometry);
    }
    return simplifyGeoJsonGeometry(parsed);
  } catch (err) {
    return null;
  }
}

function resolveCandidateGeoPath(tmpDir, relPath, fileMap) {
  if (!relPath) return '';
  const clean = String(relPath).replace(/^\/+/, '').trim();
  const candidates = [
    path.join(tmpDir, clean),
    path.join(tmpDir, 'geometry', clean)
  ];
  for (const c of candidates) {
    if (fs.existsSync(c) && fs.statSync(c).isFile()) return c;
  }
  const base = path.basename(clean).replace(/\.(?:geojson|json)$/i, '').toLowerCase();
  return fileMap.get(clean.toLowerCase()) || fileMap.get(base) || '';
}

export function buildWaterAndRegionGeometries(tmpDir, entries, geometryRows, outFile) {
  const fileMap = collectGeoJsonFilesMap(tmpDir);
  const geomPathById = new Map();

  if (Array.isArray(geometryRows) && geometryRows.length) {
    console.log('[build-bible-places] Chaves geometry[0]:', Object.keys(geometryRows[0]).join(', '));
  }

  for (const g of Array.isArray(geometryRows) ? geometryRows : []) {
    if (!g || !g.id) continue;
    const idLow = String(g.id).toLowerCase();
    const rawFile = g.geojson_file || (g.formats && g.formats.geojson) || g.file || '';
    const resolved = resolveCandidateGeoPath(tmpDir, rawFile, fileMap) || fileMap.get(idLow) || '';
    if (resolved) {
      geomPathById.set(idLow, resolved);
    }
  }
  for (const [baseId, fullPath] of fileMap.entries()) {
    if (!geomPathById.has(baseId)) geomPathById.set(baseId, fullPath);
  }

  const waterTypes = new Set(['sea', 'river', 'water']);
  const waterNameRe = /\b(?:sea|river|lake|brook|wadi|stream|waters|jordan|galilee|dead sea|red sea|euphrates|tigris|nile|arnon|jabbok|kishon|kidron|yarmouk|merom|mar|rio|ribeiro)\b/i;

  const prioritized = entries
    .filter((ent) => ent && (waterTypes.has(ent.featureType) || waterNameRe.test(`${ent.nameEn} ${ent.namePt}`)))
    .sort((a, b) => (b.verseCount || 0) - (a.verseCount || 0));

  const features = [];
  const seenGeomId = new Set();
  const seenNames = new Set();

  for (const ent of prioritized) {
    if (features.length >= 90) break;
    const gids = [
      ...(Array.isArray(ent.primaryGeometryIds) ? ent.primaryGeometryIds : []),
      ent.ancientId,
      ...(Array.isArray(ent.allModernIds) ? ent.allModernIds : [])
    ].filter(Boolean);

    for (const gid of gids) {
      const low = String(gid).toLowerCase();
      if (!low || seenGeomId.has(low)) continue;
      const geoFile = geomPathById.get(low);
      if (!geoFile) continue;

      const geom = readGeometryFromFile(geoFile);
      if (!geom) continue;

      seenGeomId.add(low);
      seenNames.add(normalizeAscii(ent.nameEn));
      seenNames.add(normalizeAscii(ent.namePt));

      features.push({
        type: 'Feature',
        properties: {
          title: ent.namePt,
          nameEn: ent.nameEn,
          featureType: waterTypes.has(ent.featureType) ? ent.featureType : 'river',
          kind: 'water',
          placeIdx: ent.idx
        },
        geometry: geom
      });
      break;
    }
  }

  // Complementa com os 15 principais corpos d'água bíblicos curados quando não tiverem sido extraídos acima
  let curatedAdded = 0;
  for (const feat of CURATED_WATER_FEATURES) {
    const enNorm = normalizeAscii(feat.properties.nameEn);
    const ptNorm = normalizeAscii(feat.properties.title.replace(/\s*\([^)]*\)/g, ''));
    if (seenNames.has(enNorm) || seenNames.has(ptNorm)) continue;
    seenNames.add(enNorm);
    seenNames.add(ptNorm);
    features.push(feat);
    curatedAdded++;
  }

  const payload = {
    type: 'FeatureCollection',
    source: 'OpenBible.info Bible Geocoding Data (CC-BY 4.0) + Hidrografia Bíblica',
    waterCount: features.length,
    regionCount: 0,
    openBibleExtracted: features.length - curatedAdded,
    curatedFallback: curatedAdded,
    features
  };

  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  const text = JSON.stringify(payload);
  fs.writeFileSync(outFile, text, 'utf8');

  return {
    count: features.length,
    waterCount: features.length,
    regionCount: 0,
    geoFilesFound: fileMap.size,
    sizeKb: (Buffer.byteLength(text, 'utf8') / 1024).toFixed(1)
  };
}

// ============================================================================
// EXTRAÇÃO DO ÍNDICE LEVE DE FOTOS CURADAS DO OPENBIBLE (data/image.jsonl)
// ============================================================================

function normalizePhotoRecord(imgRec) {
  if (!imgRec || typeof imgRec !== 'object') return null;

  let file = String(imgRec.file || imgRec.filename || imgRec.wikimedia_file || '').trim();
  file = file.replace(/^File:/i, '').trim();

  let url = String(imgRec.url || imgRec.image_url || imgRec.src || '').trim();
  let thumbUrl = String(imgRec.thumbnail_url || imgRec.thumb || '').trim();

  if (!url && file) {
    const encoded = encodeURIComponent(file.replace(/ /g, '_'));
    url = `https://commons.wikimedia.org/wiki/Special:FilePath/${encoded}?width=960`;
    if (!thumbUrl) {
      thumbUrl = `https://commons.wikimedia.org/wiki/Special:FilePath/${encoded}?width=420`;
    }
  }
  if (!url && imgRec.id && /^[a-z0-9_-]+$/i.test(String(imgRec.id))) {
    thumbUrl = thumbUrl || `https://a.openbible.info/geo/thumbnails/${imgRec.id}.jpg`;
    url = thumbUrl;
  }
  if (!url) return null;
  if (!thumbUrl) thumbUrl = url;

  const credit = String(imgRec.credit || imgRec.author || imgRec.creator || 'Wikimedia Commons').trim();
  const license = String(imgRec.license || 'CC-BY-SA').trim();
  const creditUrl = String(
    imgRec.credit_url ||
    imgRec.source_url ||
    (file ? `https://commons.wikimedia.org/wiki/File:${encodeURIComponent(file.replace(/ /g, '_'))}` : '')
  ).trim();

  let caption = '';
  if (typeof imgRec.description === 'string') {
    caption = imgRec.description.trim();
  } else if (imgRec.descriptions && typeof imgRec.descriptions === 'object') {
    const vals = Object.values(imgRec.descriptions).filter((v) => typeof v === 'string' && v.trim());
    if (vals.length) caption = String(vals[0]).trim();
  }
  caption = caption.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 160);

  return [url, thumbUrl, credit.slice(0, 80), license.slice(0, 40), caption, creditUrl];
}

function collectMediaIdsFromObject(obj) {
  const ids = [];
  if (!obj || typeof obj !== 'object') return ids;

  const media = obj.media;
  if (media && typeof media === 'object') {
    if (media.thumbnail && typeof media.thumbnail === 'object' && media.thumbnail.id) {
      ids.push(String(media.thumbnail.id));
    } else if (typeof media.thumbnail === 'string') {
      ids.push(media.thumbnail);
    }
    for (const listField of [media.images, media.photos, media.other]) {
      for (const item of asArray(listField)) {
        if (typeof item === 'string') ids.push(item);
        else if (item && typeof item === 'object' && item.id) ids.push(String(item.id));
      }
    }
  }

  for (const directField of [obj.image_ids, obj.images]) {
    for (const item of asArray(directField)) {
      if (typeof item === 'string') ids.push(item);
      else if (item && typeof item === 'object' && item.id) ids.push(String(item.id));
    }
  }

  return ids;
}

export function buildOpenBiblePhotosIndex(imageRows, entries, ancientById, modernById, outFile) {
  const rows = Array.isArray(imageRows) ? imageRows : [];
  if (rows.length) {
    console.log('[build-bible-places] Chaves image[0]:', Object.keys(rows[0]).join(', '));
  }

  const photoTupleById = new Map();
  const photosByTargetId = new Map();

  const registerTargetPhoto = (targetId, photoTuple) => {
    const key = String(targetId || '').trim();
    if (!key || !photoTuple) return;
    let arr = photosByTargetId.get(key);
    if (!arr) {
      arr = [];
      photosByTargetId.set(key, arr);
    }
    if (arr.length < 4 && !arr.some((p) => p[0] === photoTuple[0])) {
      arr.push(photoTuple);
    }
  };

  for (const row of rows) {
    const tuple = normalizePhotoRecord(row);
    if (!tuple) continue;
    if (row.id) photoTupleById.set(String(row.id), tuple);

    const directTargets = [
      ...asArray(row.ancient_id),
      ...asArray(row.ancient_ids),
      ...asArray(row.modern_id),
      ...asArray(row.modern_ids),
      ...asArray(row.place_ids),
      ...asArray(row.location_ids)
    ];
    for (const t of directTargets) {
      registerTargetPhoto(t, tuple);
    }

    if (row.descriptions && typeof row.descriptions === 'object') {
      for (const tKey of Object.keys(row.descriptions)) {
        registerTargetPhoto(tKey, tuple);
      }
    }
  }

  const byPlaceIdx = {};
  let totalPhotos = 0;
  let placeCount = 0;

  for (const ent of entries) {
    const collected = [];
    const seenUrls = new Set();
    const pushPhoto = (tuple) => {
      if (!tuple || seenUrls.has(tuple[0]) || collected.length >= 4) return;
      seenUrls.add(tuple[0]);
      collected.push(tuple);
    };

    const lookupIds = [ent.ancientId, ...(ent.allModernIds || [])].filter(Boolean);
    for (const tid of lookupIds) {
      const direct = photosByTargetId.get(String(tid));
      if (direct) {
        for (const t of direct) pushPhoto(t);
      }
    }

    const aRec = ent.ancientId ? ancientById.get(ent.ancientId) : null;
    for (const mid of collectMediaIdsFromObject(aRec)) {
      pushPhoto(photoTupleById.get(mid));
    }
    for (const mId of ent.allModernIds || []) {
      const mRec = modernById.get(mId);
      for (const imgId of collectMediaIdsFromObject(mRec)) {
        pushPhoto(photoTupleById.get(imgId));
      }
    }

    if (collected.length) {
      byPlaceIdx[String(ent.idx)] = collected;
      ent.photoCount = collected.length;
      totalPhotos += collected.length;
      placeCount++;
    } else {
      ent.photoCount = 0;
    }
  }

  const payload = {
    v: 1,
    source: 'OpenBible.info / Wikimedia Commons (CC-BY 4.0)',
    totalPhotos,
    placeCount,
    byPlaceIdx
  };

  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  const text = JSON.stringify(payload);
  fs.writeFileSync(outFile, text, 'utf8');

  return {
    totalPhotos,
    placeCount,
    sizeKb: (Buffer.byteLength(text, 'utf8') / 1024).toFixed(1)
  };
}

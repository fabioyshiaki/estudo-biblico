import fs from 'node:fs';
import path from 'node:path';

const ALLOWED_MODIFIERS = new Set(['<', 'along', 'near', 'on', '>']);

function cleanName(raw) {
  return String(raw || '')
    .replace(/\s+\d+$/, '')
    .replace(/_/g, ' ')
    .replace(/\s+/g, ' ')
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

function resolveIdentificationTarget(ident, modernById, ancientById, modernCoordsById, geomCoordsById, resolveAncientGeo) {
  if (!ident || typeof ident !== 'object') return null;

  let pt = parseLonLatSimple(ident.lonlat) ||
    (ident.modern_id ? modernCoordsById.get(ident.modern_id) : null) ||
    (ident.geometry_id ? geomCoordsById.get(ident.geometry_id) : null);

  let modernId = ident.modern_id || (ident.id_source === 'modern' ? ident.id : '') || '';
  let geometryIds = [];
  if (ident.geometry_id) geometryIds.push(String(ident.geometry_id));

  let radiusMeters = Number(ident.geometry_radius_meters);
  if (!Number.isFinite(radiusMeters) || radiusMeters <= 0) radiusMeters = 0;

  if (!pt && ident.id_source === 'modern' && ident.id && modernCoordsById.has(ident.id)) {
    pt = modernCoordsById.get(ident.id);
    modernId = ident.id;
  }

  if (Array.isArray(ident.resolutions)) {
    for (const res of ident.resolutions) {
      if (!res || typeof res !== 'object') continue;
      if (res.geometry_id) geometryIds.push(String(res.geometry_id));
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
  if (modernRec && modernRec.geometry_id) {
    geometryIds.push(String(modernRec.geometry_id));
  }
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

/**
 * Extrai confiança acadêmica, tendência, nome moderno/arqueológico, modificador espacial,
 * raio aproximado, contagem de fontes e até 4 identificações candidatas alternativas.
 */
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
  if (ancientRec && ancientRec.geometry_id) primaryGeometryIds.push(String(ancientRec.geometry_id));
  if (primaryModernRec && primaryModernRec.geometry_id) primaryGeometryIds.push(String(primaryModernRec.geometry_id));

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

    // Candidatas alternativas (exige coordenadas distintas ou nome moderno diferente, e score mínimo)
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

  // Se houver apenas um score no objeto modern_associations (casos sem identifications)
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
// EXTRAÇÃO DE CORPOS D'ÁGUA E REGIÕES REAIS DA PASTA geometry/ DO OPENBIBLE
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
      } else if (ent.isFile() && /\.geojson$/i.test(ent.name)) {
        const base = ent.name.replace(/\.geojson$/i, '').toLowerCase();
        if (!map.has(base)) map.set(base, full);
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
    const line = simplifyLineCoords(geom.coordinates, 40);
    return line.length >= 2 ? { type: 'LineString', coordinates: line } : null;
  }
  if (geom.type === 'MultiLineString' && Array.isArray(geom.coordinates)) {
    const lines = geom.coordinates
      .slice(0, 6)
      .map((l) => simplifyLineCoords(l, 28))
      .filter((l) => l.length >= 2);
    return lines.length ? { type: 'MultiLineString', coordinates: lines } : null;
  }
  if (geom.type === 'Polygon' && Array.isArray(geom.coordinates) && Array.isArray(geom.coordinates[0])) {
    const ring = simplifyLineCoords(geom.coordinates[0], 34);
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

export function buildWaterAndRegionGeometries(tmpDir, entries, geometryRows, outFile) {
  const fileMap = collectGeoJsonFilesMap(tmpDir);
  const geomPathById = new Map();

  for (const g of Array.isArray(geometryRows) ? geometryRows : []) {
    if (!g || !g.id) continue;
    const idLow = String(g.id).toLowerCase();
    const explicitFile =
      (g.geojson_file && path.join(tmpDir, String(g.geojson_file))) ||
      (g.formats && g.formats.geojson && path.join(tmpDir, String(g.formats.geojson))) ||
      '';
    if (explicitFile && fs.existsSync(explicitFile)) {
      geomPathById.set(idLow, explicitFile);
    } else if (fileMap.has(idLow)) {
      geomPathById.set(idLow, fileMap.get(idLow));
    }
  }
  for (const [baseId, fullPath] of fileMap.entries()) {
    if (!geomPathById.has(baseId)) geomPathById.set(baseId, fullPath);
  }

  // Prioriza corpos d'água (mares, rios, lagos) e depois regiões/vales/desertos
  const waterTypes = new Set(['sea', 'river', 'water']);
  const areaTypes = new Set(['region', 'desert', 'valley', 'island']);

  const prioritized = entries
    .filter((ent) => ent && (waterTypes.has(ent.featureType) || areaTypes.has(ent.featureType)))
    .sort((a, b) => {
      const aw = waterTypes.has(a.featureType) ? 0 : 1;
      const bw = waterTypes.has(b.featureType) ? 0 : 1;
      if (aw !== bw) return aw - bw;
      return (b.verseCount || 0) - (a.verseCount || 0);
    });

  const features = [];
  const seenGeomId = new Set();
  let waterCount = 0;
  let regionCount = 0;

  for (const ent of prioritized) {
    if (features.length >= 160) break;
    const gids = Array.isArray(ent.primaryGeometryIds) ? ent.primaryGeometryIds : [];
    for (const gid of gids) {
      const low = String(gid || '').toLowerCase();
      if (!low || seenGeomId.has(low)) continue;
      const geoFile = geomPathById.get(low);
      if (!geoFile) continue;

      const geom = readGeometryFromFile(geoFile);
      if (!geom) continue;

      seenGeomId.add(low);
      const isWater = waterTypes.has(ent.featureType);
      if (isWater) waterCount++;
      else regionCount++;

      features.push({
        type: 'Feature',
        properties: {
          title: ent.namePt,
          nameEn: ent.nameEn,
          featureType: ent.featureType,
          kind: isWater ? 'water' : 'region',
          placeIdx: ent.idx
        },
        geometry: geom
      });
      break;
    }
  }

  const payload = {
    type: 'FeatureCollection',
    source: 'OpenBible.info Bible Geocoding Data (CC-BY 4.0)',
    waterCount,
    regionCount,
    features
  };

  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  const text = JSON.stringify(payload);
  fs.writeFileSync(outFile, text, 'utf8');

  return {
    count: features.length,
    waterCount,
    regionCount,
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
    // Fallback para miniaturas oficiais 512x512 do OpenBible.info quando não houver URL direta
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

    // Referências inversas dentro de ancient.jsonl e modern.jsonl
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

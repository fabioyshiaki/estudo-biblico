/**
 * Camada de pinos dos Mapas (lote A25c): pinos ativos/alternativos, rótulos permanentes e possibilidades, extraídos de
 * map-viewer-modal.js com corpos idênticos. O estado compartilhado
 * entra pelo objeto `host` (getters/setters sobre as mesmas variáveis).
 * Entrada: host do modal. Saída: funções da camada. Erro: tratado nas
 * próprias funções, em pt-BR, como antes.
 */

import { EVENTS, eventBus } from '../core/events.js';
import { escapeHtml, normalizeAscii } from './map-engine-controller.js';

export function createMapPinsLayer(host) {
  function alternativeCandidatesOf(place) {
    const cands = place && Array.isArray(place.candidates) ? place.candidates : [];
    const pLat = Number(place && place.lat);
    const pLng = Number(place && place.lng);
    const seen = new Set();
    return cands
      .filter((c) => c && Number.isFinite(Number(c.lat)) && Number.isFinite(Number(c.lng)))
      .filter((c) => {
        if (Number.isFinite(pLat) && Number.isFinite(pLng)
          && Math.hypot(Number(c.lat) - pLat, Number(c.lng) - pLng) < 0.001) return false;
        const sig = `${Number(c.lat).toFixed(4)}|${Number(c.lng).toFixed(4)}`;
        if (seen.has(sig)) return false;
        seen.add(sig);
        return true;
      })
      .slice()
      .sort((a, b) => (Number(b.confidence) || 0) - (Number(a.confidence) || 0));
  }

  function collectAlternativePins() {
    if (!host.showAllPossibilities) return { entries: [], total: 0, truncated: false };
    const groups = [];
    const seenPlaces = new Set();
    for (const place of host.activePins) {
      if (!place || !place.name) continue;
      const sig = `${normalizeAscii(place.name)}|${Number(place.lat).toFixed(2)}|${Number(place.lng).toFixed(2)}`;
      if (seenPlaces.has(sig)) continue;
      seenPlaces.add(sig);
      const cands = alternativeCandidatesOf(place);
      if (cands.length) groups.push({ place, cands });
    }
    const total = groups.reduce((sum, g) => sum + g.cands.length, 0);
    const entries = [];
    const maxRank = groups.reduce((max, g) => Math.max(max, g.cands.length), 0);
    for (let rank = 0; rank < maxRank && entries.length < host.ALT_PIN_LIMIT; rank++) {
      for (const g of groups) {
        if (entries.length >= host.ALT_PIN_LIMIT) break;
        if (g.cands[rank]) entries.push({ place: g.place, candidate: g.cands[rank] });
      }
    }
    return { entries, total, truncated: total > entries.length };
  }

  function alternativePinTitle(entry) {
    const candName = String((entry.candidate && entry.candidate.name) || '').trim();
    const conf = Math.round((Number(entry.candidate && entry.candidate.confidence) || 0) / 10);
    const altBit = candName && normalizeAscii(candName) !== normalizeAscii(entry.place.name)
      ? `alternativa: ${candName}`
      : 'identificação alternativa';
    return `${entry.place.name} — ${altBit} • confiança ${conf}%`;
  }

  function maybeWarnAlternativeTruncation(result) {
    if (!result || !result.truncated) {
      host.altTruncationNoticeKey = '';
      return;
    }
    const key = `${host.pinScopeMode}:${host.scopeBook}:${host.scopeChapter}:${host.activePins.length}:${result.total}`;
    if (key === host.altTruncationNoticeKey) return;
    host.altTruncationNoticeKey = key;
    eventBus.emit(EVENTS.TOAST,
      `Todas as possibilidades: mostrando ${result.entries.length} de ${result.total} pinos alternativos `
      + `(limite de ${host.ALT_PIN_LIMIT} para não travar o mapa). Reduza o escopo para ver todos.`);
  }

  async function openAlternativePlace(entry) {
    if (!entry || !entry.place || !entry.candidate) return;
    const zoomBefore = host.currentCamera().zoom;
    await host.focusPlaceOnMap(entry.place, {
      openCard: true,
      resolveOverlays: false,
      replacePinsIfMissing: false
    });
    if (host.isClosed) return;
    const lat = Number(entry.candidate.lat);
    const lng = Number(entry.candidate.lng);
    if (host.viewMode === 'geo' && Number.isFinite(lat) && Number.isFinite(lng)) {
      const zoom = Number.isFinite(Number(zoomBefore)) ? Number(zoomBefore) : 6;
      if (host.googleActive && host.googleEngine) host.googleEngine.setView(lat, lng, zoom);
      else if (host.leafletMap) host.leafletMap.setView([lat, lng], zoom, { animate: true });
    }
    eventBus.emit(EVENTS.TOAST, alternativePinTitle(entry));
  }

  function setShowAllPossibilities(next) {
    const value = Boolean(next);
    if (value === host.showAllPossibilities) return;
    host.showAllPossibilities = value;
    host.altTruncationNoticeKey = '';
    try { window.localStorage.setItem(host.ALT_PREF_KEY, value ? '1' : '0'); } catch (err) { /* sem persistência */ }
    const result = collectAlternativePins();
    renderActivePinsOnLeaflet(result);
    host.renderLayersPopover();
    if (value && !result.truncated) {
      eventBus.emit(EVENTS.TOAST, result.total
        ? `Todas as possibilidades: ${result.total} ${Number(result.total)===1?'pino':'pinos'} alternativo(s) dos lugares do escopo atual.`
        : 'Todas as possibilidades: nenhuma identificação alternativa nos lugares do escopo atual.');
    }
  }

  function syncGooglePins(altResult) {
    if (!host.googleEngine) return;
    // labelPriority alimenta o declutter de nomes do motor Google:
    // escopo 2 > todos os lugares 1 > candidato alternativo 0
    // (o focado sempre vence dentro do motor).
    const pins = host.activePins.map((pin) => ({ ...pin, labelPriority: 2 }));
    if (host.uiPrefs.showAllPins) {
      for (const pl of host.allPlaces) {
        if (!host.activePins.some((a) => normalizeAscii(a.name) === normalizeAscii(pl.name))) {
          pins.push({ ...pl, labelPriority: 1 });
        }
      }
    }
    const result = altResult || collectAlternativePins();
    for (const entry of result.entries) {
      pins.push({
        name: entry.place.name,
        lat: Number(entry.candidate.lat),
        lng: Number(entry.candidate.lng),
        labelPriority: 0,
        isAlternativeCandidate: true,
        alternativeTitle: alternativePinTitle(entry),
        alternativePlace: entry.place,
        alternativeCandidate: entry.candidate
      });
    }
    host.googleEngine.setPins(pins, host.focusedPin ? host.focusedPin.name : '');
  }

  function createPinIcon(isSecondary = false) {
    if (!window.L) return null;
    return window.L.divIcon({
      className: 'map-bible-pin',
      html: `<div class="map-bible-pin-dot${isSecondary ? ' map-bible-pin-dot--secondary' : ''}"></div>`,
      iconSize: isSecondary ? [11, 11] : [15, 15],
      iconAnchor: isSecondary ? [5.5, 5.5] : [7.5, 7.5]
    });
  }

  function createAlternativePinIcon() {
    if (!window.L) return null;
    return window.L.divIcon({
      className: 'map-bible-pin',
      html: '<div class="map-bible-pin-dot map-bible-pin-dot--alternative"></div>',
      iconSize: [10, 10],
      iconAnchor: [5, 5]
    });
  }

  function bindPinNameLabel(marker, name, lat, lng, priority, extraClass = '') {
    const label = String(name || '').trim();
    if (!label) return;
    marker.bindTooltip(escapeHtml(label), {
      permanent: true,
      direction: 'bottom',
      offset: [0, 8],
      className: `map-pin-tooltip${extraClass ? ` ${extraClass}` : ''}`
    });
    host.pinLabelEntries.push({ marker, name: label, lat: Number(lat), lng: Number(lng), priority });
  }

  function dropPinNameLabels(predicate) {
    host.pinLabelEntries = host.pinLabelEntries.filter((entry) => !predicate(entry));
  }

  function refreshPinLabels() {
    if (!host.leafletMap || !host.pinLabelEntries.length) return;
    const ranked = host.pinLabelEntries
      .map((entry, index) => ({ entry, index }))
      .sort((a, b) => (b.entry.priority - a.entry.priority) || (a.index - b.index));
    const cell = 96;
    const grid = new Map();
    for (const { entry } of ranked) {
      const tooltip = typeof entry.marker.getTooltip === 'function'
        ? entry.marker.getTooltip()
        : null;
      const el = tooltip && typeof tooltip.getElement === 'function'
        ? tooltip.getElement()
        : null;
      if (!el) continue;
      let point = null;
      try {
        point = host.leafletMap.latLngToContainerPoint([entry.lat, entry.lng]);
      } catch (err) { point = null; }
      if (!point || !Number.isFinite(point.x) || !Number.isFinite(point.y)) {
        el.style.display = '';
        continue;
      }
      const width = Math.min(200, entry.name.length * 7 + 14);
      const box = {
        left: point.x - width / 2,
        right: point.x + width / 2,
        top: point.y + 9,
        bottom: point.y + 9 + 20
      };
      const cellX = Math.floor(point.x / cell);
      const cellY = Math.floor(point.y / cell);
      let collides = false;
      for (let dx = -2; dx <= 2 && !collides; dx += 1) {
        for (let dy = -2; dy <= 2 && !collides; dy += 1) {
          const placed = grid.get(`${cellX + dx}:${cellY + dy}`) || [];
          for (const other of placed) {
            if (box.left < other.right + 2 && box.right > other.left - 2
              && box.top < other.bottom + 2 && box.bottom > other.top - 2) {
              collides = true;
              break;
            }
          }
        }
      }
      el.style.display = collides ? 'none' : '';
      if (collides) continue;
      const key = `${cellX}:${cellY}`;
      if (!grid.has(key)) grid.set(key, []);
      grid.get(key).push(box);
    }
  }

  function renderAlternativePinsOnLeaflet(result) {
    if (!host.leafletMap || !window.L) return;
    if (host.altPinsLayer) {
      host.altPinsLayer.clearLayers();
    } else {
      host.altPinsLayer = window.L.layerGroup().addTo(host.leafletMap);
    }
    dropPinNameLabels((entry) => entry.priority === 0);
    if (!host.showAllPossibilities || !result) {
      refreshPinLabels();
      return;
    }
    for (const entry of result.entries) {
      const lat = Number(entry.candidate.lat);
      const lng = Number(entry.candidate.lng);
      const marker = window.L.marker([lat, lng], {
        icon: createAlternativePinIcon(),
        zIndexOffset: 320,
        opacity: 0.85,
        title: alternativePinTitle(entry)
      });
      // Nome permanente também no candidato (menor/âmbar, menor
      // prioridade no declutter); a confiança segue no título/toque.
      bindPinNameLabel(marker, entry.place && entry.place.name, lat, lng, 0,
        'map-pin-tooltip--alternative');
      marker.on('click', () => {
        if (host.toolsCtrl.isRulerActive()) {
          host.toolsCtrl.handleMapClick({ lat, lng });
          return;
        }
        openAlternativePlace(entry);
      });
      marker.addTo(host.altPinsLayer);
    }
    refreshPinLabels();
  }

  function renderActivePinsOnLeaflet(altResult) {
    const result = altResult || collectAlternativePins();
    maybeWarnAlternativeTruncation(result);
    if (!host.leafletMap || !window.L) {
      syncGooglePins(result);
      return;
    }
    if (host.activePinsLayer) {
      host.activePinsLayer.clearLayers();
    } else {
      host.activePinsLayer = window.L.layerGroup().addTo(host.leafletMap);
    }

    const denseMode = host.activePins.length > 12;
    dropPinNameLabels((entry) => entry.priority >= 2);

    for (const loc of host.activePins) {
      if (!Number.isFinite(Number(loc.lat)) || !Number.isFinite(Number(loc.lng))) continue;
      const isFocused = Boolean(host.focusedPin && normalizeAscii(host.focusedPin.name) === normalizeAscii(loc.name));
      const marker = window.L.marker([loc.lat, loc.lng], {
        icon: createPinIcon(denseMode && !isFocused),
        zIndexOffset: isFocused ? 560 : 500
      });
      // Nome permanente em todos (não só no focado nem só até 12 pinos);
      // quem colidir com nome de maior prioridade some até aproximar.
      bindPinNameLabel(marker, loc.name, loc.lat, loc.lng, isFocused ? 100 : 2,
        isFocused ? 'map-pin-tooltip--focused' : '');
      marker.on('click', () => {
        if (host.toolsCtrl.isRulerActive()) {
          host.toolsCtrl.handleMapClick({ lat: loc.lat, lng: loc.lng });
          return;
        }
        host.focusPlaceOnMap(loc, {
          openCard: true,
          resolveOverlays: false,
          replacePinsIfMissing: false
        });
      });
      marker.addTo(host.activePinsLayer);
    }
    renderAlternativePinsOnLeaflet(result);
    syncGooglePins(result);
  }

  function renderAllPlacesLayer() {
    if (!host.leafletMap || !window.L) {
      syncGooglePins();
      return;
    }
    if (host.allPinsLayer) {
      host.allPinsLayer.clearLayers();
    } else {
      host.allPinsLayer = window.L.layerGroup().addTo(host.leafletMap);
    }

    dropPinNameLabels((entry) => entry.priority === 1);
    if (!host.uiPrefs.showAllPins) {
      refreshPinLabels();
      return;
    }

    const activeNames = new Set(host.activePins.map((p) => normalizeAscii(p.name)));
    for (const place of host.allPlaces) {
      if (activeNames.has(normalizeAscii(place.name))) continue;
      const m = window.L.marker([place.lat, place.lng], {
        icon: createPinIcon(true),
        zIndexOffset: 100
      });
      // Nome permanente também em "todos os lugares" (prioridade abaixo
      // do escopo; o declutter mantém só os que cabem no zoom atual).
      bindPinNameLabel(m, place.name, place.lat, place.lng, 1);
      m.on('click', () => {
        if (host.toolsCtrl.isRulerActive()) {
          host.toolsCtrl.handleMapClick({ lat: place.lat, lng: place.lng });
          return;
        }
        host.focusPlaceOnMap(place, {
          openCard: true,
          resolveOverlays: false,
          replacePinsIfMissing: false
        });
      });
      m.addTo(host.allPinsLayer);
    }
    refreshPinLabels();
    syncGooglePins();
  }

  return { alternativeCandidatesOf, collectAlternativePins, alternativePinTitle, maybeWarnAlternativeTruncation, openAlternativePlace, setShowAllPossibilities, syncGooglePins, createPinIcon, createAlternativePinIcon, bindPinNameLabel, dropPinNameLabels, refreshPinLabels, renderAlternativePinsOnLeaflet, renderActivePinsOnLeaflet, renderAllPlacesLayer };
}

/**
 * Camada da viagem guiada no mapa (Fase 3, F3-11/F3-12, 19/12/2026):
 * trecho já percorrido sólido, etapa ativa destacada com seta de
 * direção, futuro tracejado e pinos numerados 1..N clicáveis (nome
 * permanente no pino ativo). Rotas bíblicas históricas são camadas
 * Leaflet (regra do AGENTS.md): com o motor Google ativo, a camada
 * centraliza a câmera e a tela avisa que o desenho fica no Leaflet.
 */
function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function createGuidedJourneyLayer({ getLeafletMap, getGoogleEngine, isGoogleActive, onStopClick } = {}) {
  let layerGroup = null;
  let currentJourney = null;
  let currentStop = 0;

  function leaflet() {
    return typeof window !== 'undefined' ? window.L : null;
  }

  function clear() {
    const map = typeof getLeafletMap === 'function' ? getLeafletMap() : null;
    if (layerGroup && map && typeof map.removeLayer === 'function') {
      try { map.removeLayer(layerGroup); } catch (err) { /* já removida */ }
    }
    if (layerGroup && typeof layerGroup.clearLayers === 'function') {
      try { layerGroup.clearLayers(); } catch (err) { /* noop */ }
    }
    layerGroup = null;
    currentJourney = null;
  }

  function pinIcon(L, stop, state) {
    const size = state === 'active' ? 34 : 26;
    const bg = state === 'active' ? '#1457d9' : (state === 'done' ? '#1e9e3a' : '#5b6b7c');
    return L.divIcon({
      className: 'guided-journey-pin-wrap',
      html: `<span class="guided-journey-pin${state === 'active' ? ' is-active' : ''}" `
        + `style="width:${size}px;height:${size}px;background:${bg};" `
        + `title="${escapeHtml(stop.name)}">${stop.index + 1}</span>`,
      iconSize: [size, size],
      iconAnchor: [size / 2, size / 2]
    });
  }

  function arrowIcon(L, from, to) {
    const angle = Math.atan2(to.lng - from.lng, to.lat - from.lat) * 180 / Math.PI;
    return L.divIcon({
      className: 'guided-journey-arrow-wrap',
      html: `<span class="guided-journey-arrow" style="transform:rotate(${angle.toFixed(1)}deg);">▲</span>`,
      iconSize: [22, 22],
      iconAnchor: [11, 11]
    });
  }

  // Desenha a viagem enriquecida com a etapa ativa; devolve false se o
  // Leaflet ainda não existe (a tela mostra o aviso honesto).
  function draw(journey, stopIndex = 0) {
    const L = leaflet();
    const map = typeof getLeafletMap === 'function' ? getLeafletMap() : null;
    if (!L || !map || !journey || !Array.isArray(journey.stops) || !journey.stops.length) return false;
    clear();
    currentJourney = journey;
    currentStop = Math.max(0, Math.min(stopIndex, journey.stops.length - 1));
    layerGroup = L.layerGroup();
    const color = journey.color || '#1457d9';
    const latLngs = journey.stops.map((stop) => [stop.lat, stop.lng]);

    if (currentStop > 0) {
      L.polyline(latLngs.slice(0, currentStop + 1), {
        color, weight: 5, opacity: 0.95, lineJoin: 'round'
      }).addTo(layerGroup);
    }
    if (currentStop < latLngs.length - 1) {
      L.polyline(latLngs.slice(currentStop), {
        color, weight: 4, opacity: 0.65, dashArray: '8 8', lineJoin: 'round'
      }).addTo(layerGroup);
    }
    if (currentStop > 0) {
      const from = journey.stops[currentStop - 1];
      const to = journey.stops[currentStop];
      L.polyline([[from.lat, from.lng], [to.lat, to.lng]], {
        color: '#1457d9', weight: 7, opacity: 0.9, lineJoin: 'round'
      }).addTo(layerGroup);
      const mid = [(from.lat + to.lat) / 2, (from.lng + to.lng) / 2];
      L.marker(mid, { icon: arrowIcon(L, from, to), interactive: false }).addTo(layerGroup);
    }

    journey.stops.forEach((stop) => {
      const state = stop.index === currentStop ? 'active' : (stop.index < currentStop ? 'done' : 'todo');
      const marker = L.marker([stop.lat, stop.lng], {
        icon: pinIcon(L, stop, state),
        zIndexOffset: state === 'active' ? 1000 : 0
      });
      marker.bindTooltip(
        `${stop.index + 1}. ${escapeHtml(stop.name)}`,
        { permanent: state === 'active', direction: 'top', offset: [0, -14], className: 'guided-journey-tip' }
      );
      marker.on('click', () => {
        if (typeof onStopClick === 'function') onStopClick(stop.index);
      });
      marker.addTo(layerGroup);
    });

    layerGroup.addTo(map);
    return true;
  }

  function focusStop(journey, stopIndex, { zoom = 7 } = {}) {
    const stop = journey?.stops?.[stopIndex];
    if (!stop) return false;
    if (typeof isGoogleActive === 'function' && isGoogleActive()) {
      const engine = typeof getGoogleEngine === 'function' ? getGoogleEngine() : null;
      if (engine && typeof engine.setView === 'function') {
        engine.setView(stop.lat, stop.lng, zoom);
        return true;
      }
      return false;
    }
    const map = typeof getLeafletMap === 'function' ? getLeafletMap() : null;
    if (map && typeof map.flyTo === 'function') {
      map.flyTo([stop.lat, stop.lng], Math.max(map.getZoom?.() || zoom, zoom), { duration: 0.8 });
      return true;
    }
    return false;
  }

  function fitJourney(journey) {
    const L = leaflet();
    const map = typeof getLeafletMap === 'function' ? getLeafletMap() : null;
    if (!journey?.stops?.length) return false;
    if (typeof isGoogleActive === 'function' && isGoogleActive()) {
      const mid = journey.stops[Math.floor(journey.stops.length / 2)];
      const engine = typeof getGoogleEngine === 'function' ? getGoogleEngine() : null;
      if (engine && typeof engine.setView === 'function') {
        engine.setView(mid.lat, mid.lng, 5);
        return true;
      }
      return false;
    }
    if (!L || !map || typeof map.flyToBounds !== 'function') return false;
    const bounds = L.latLngBounds(journey.stops.map((stop) => [stop.lat, stop.lng]));
    map.flyToBounds(bounds.pad(0.12), { duration: 0.8 });
    return true;
  }

  return {
    draw,
    clear,
    focusStop,
    fitJourney,
    get journey() { return currentJourney; },
    get stopIndex() { return currentStop; }
  };
}

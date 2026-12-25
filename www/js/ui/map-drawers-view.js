/**
 * Gavetas e ficha dos Mapas (lote A25c): cabeçalho, faixa do versículo, gavetas, camadas e ficha do lugar, extraídos de
 * map-viewer-modal.js com corpos idênticos. O estado compartilhado
 * entra pelo objeto `host` (getters/setters sobre as mesmas variáveis).
 * Entrada: host do modal. Saída: funções da camada. Erro: tratado nas
 * próprias funções, em pt-BR, como antes.
 */

import { bindAutoLoadSentinel, buildAutoLoadSentinelHtml } from '../core/auto-load-more.js';
import { formatReference, getBookName } from '../core/canon.js';
import { EVENTS, eventBus } from '../core/events.js';
import { userErrorMessage } from '../core/user-facing-error.js';
import { getBooksWithPlaceCounts, getFeatureTypeMeta, getPlaceFeatureTypes, getPlaceInitialLetters, searchKnownPlaces } from '../formats/map-gazetteer.js';
import { BASE_MAP_LAYERS, getMapModuleIndex, isTocTitle, isValidGeoBounds, pickMapDirectory, saveMapUiPrefs, searchMaps, setMapDirectory, setSavedActiveMapModulePath } from '../formats/map-service.js';
import { escapeHtml, formatCleanOverlayAttribution, formatCoord, getModuleDisplayName, normalizeAscii, stripHtmlToPlainText } from './map-engine-controller.js';
import { renderLocationInfoCard } from './map-place-card.js';
import { renderTravelReachView } from './map-travel-reach-view.js';
import { renderGuidedJourneysView } from './map-guided-journey-view.js';
import { renderViewshedView } from './map-viewshed-view.js';
import { renderWaterSurvivalView } from './map-water-survival-view.js';
import { renderPeoplePlacesView } from './people-places-map-view.js';
import { renderUiIcon } from './ui-icons.js';

export function createMapDrawersView(host) {
  // Botão "Abrir no modo guiado" da aba Rotas troca para esta gaveta.
  window.addEventListener('app:open-guided-journeys', () => {
    if (host.isClosed || !document.getElementById('map-drawer')) return;
    host.openDrawer = 'viagens-guiadas';
    renderDrawersAndResize();
  });

  function updateHeader() {
    const titleEl = document.getElementById('map-hdr-title');
    const subEl = document.getElementById('map-hdr-sub');
    const photosBtn = document.getElementById('map-btn-photos');
    const routesBtn = document.getElementById('map-btn-routes');
    const placesBtn = document.getElementById('map-btn-places');
    const idxBtn = document.getElementById('map-btn-index');
    const dirBtn = document.getElementById('map-btn-folder');
    const cleanOverlayTitle = host.currentOverlayEntry ? stripHtmlToPlainText(host.currentOverlayEntry.title) : '';
    const rSum = host.routesCtrl.getActiveSummary();
    const activeBadgeCount = host.getActiveRoutesBadgeCount();

    if (titleEl) {
      if (host.pinScopeMode === 'book') {
        titleEl.textContent = `${getBookName(host.scopeBook)} (${host.activePins.length} locais)`;
      } else if (host.pinScopeMode === 'chapter') {
        titleEl.textContent = `${formatReference(host.scopeBook, host.scopeChapter)} (${host.activePins.length} locais)`;
      } else if (host.focusedPin && host.focusedPin.name) {
        titleEl.textContent = host.focusedPin.name;
      } else if (cleanOverlayTitle) {
        titleEl.textContent = cleanOverlayTitle;
      } else {
        titleEl.textContent = 'Mapas Bíblicos';
      }
    }

    const stripEl = document.getElementById('map-context-strip');
    if (stripEl) {
      const place = host.focusedPin && host.focusedPin.name ? host.focusedPin.name : (titleEl ? titleEl.textContent : 'Mapas');
      const ref = host.markerInfo && host.markerInfo.book ? formatReference(host.markerInfo.book, host.markerInfo.chapter || 1, host.markerInfo.verse || 1) : '';
      stripEl.textContent = `${place}${ref ? ` · ${ref}` : ''} · ${host.activePins.length} ${host.activePins.length === 1 ? 'local' : 'locais'} no mapa. Sem rede, o desenho pode não carregar; pinos e fichas continuam.`;
      const summaryEl = document.getElementById('map-legend-summary');
      if (summaryEl) summaryEl.textContent = `${place}${ref ? ` · ${ref}` : ''} · ${host.activePins.length} ${host.activePins.length === 1 ? 'local' : 'locais'}`;
    }
    if (subEl) {
      const parts = [];
      if (host.markerInfo && host.markerInfo.book && host.pinScopeMode === 'verse') {
        parts.push(formatReference(host.markerInfo.book, host.markerInfo.chapter, host.markerInfo.verse));
      }
      if (host.focusedPin && host.focusedPin.featureType) {
        const ft = getFeatureTypeMeta(host.focusedPin.featureType);
        if (ft && ft.label) parts.push(ft.label);
      }
      if (rSum.activeJourneyCount > 0) {
        parts.push(`${rSum.activeJourneyCount} ${rSum.activeJourneyCount === 1 ? 'rota bíblica' : 'rotas bíblicas'}`);
      }
      if (cleanOverlayTitle) {
        parts.push(cleanOverlayTitle);
      } else if (host.modules.length) {
        parts.push(`${host.modules.length} atlas disponíveis`);
      } else if (!parts.length) {
        parts.push('Mapa base OpenStreetMap');
      }
      subEl.textContent = parts.join(' • ');
    }

    if (photosBtn) {
      const totalPhotosHere = host.focusedPlacePhotoCount + host.focusedPlaceAerialCount;
      photosBtn.classList.remove('hidden');
      photosBtn.innerHTML = `${renderUiIcon('photos', { size: 15 })}<span>${totalPhotosHere > 0 ? `Fotos (${totalPhotosHere})` : 'Fotos'}</span>`;
    }
    if (routesBtn) {
      routesBtn.innerHTML = `${renderUiIcon('maps', { size: 15 })}<span>${activeBadgeCount > 0 ? `Rotas (${activeBadgeCount})` : 'Rotas'}</span>`;
      routesBtn.classList.toggle('is-active', host.openDrawer === 'routes');
    }
    if (placesBtn) placesBtn.classList.toggle('is-active', host.openDrawer === 'places');
    if (idxBtn) idxBtn.classList.toggle('is-active', host.openDrawer === 'maps');
    if (dirBtn) dirBtn.classList.toggle('is-active', host.openDrawer === 'folder');
    host.syncRulerButtonState();
    host.syncUnifiedTopbar();
  }

  function renderVerseStrip() {
    const strip = document.getElementById('map-verse-strip');
    if (!strip) return;

    // No modo encaixado, Camada / Locais ficam nos três pontos e Mapas na 2ª caixa (sem poluir o mapa)
    if (host.docked) {
      strip.classList.add('hidden');
      strip.innerHTML = '';
      host.syncUnifiedTopbar();
      return;
    }

    const hasMarkerBook = Boolean(host.markerInfo && host.markerInfo.book);
    const booksStats = getBooksWithPlaceCounts();
    const bookOptionsHtml = booksStats.map((bItem) => {
      const bName = getBookName(bItem.book) || `Livro ${bItem.book}`;
      const countTxt = bItem.count > 0 ? ` (${bItem.count})` : ' (sem locais)';
      return `<option value="${bItem.book}"${bItem.book === host.scopeBook ? ' selected' : ''}>${escapeHtml(bName)}${escapeHtml(countTxt)}</option>`;
    }).join('');

    const scopeRowHtml = `
      <div class="map-verse-row">
        <span class="map-verse-tag">Camada:</span>
        <button type="button" class="map-rec-chip${host.pinScopeMode === 'verse' ? ' is-active' : ''}" data-scope-mode="verse">
          ${hasMarkerBook ? escapeHtml(formatReference(host.markerInfo.book, host.markerInfo.chapter, host.markerInfo.verse)) : 'Local'}
        </button>
        ${hasMarkerBook ? `
          <button type="button" class="map-rec-chip${host.pinScopeMode === 'chapter' ? ' is-active' : ''}" data-scope-mode="chapter">
            Capítulo ${host.markerInfo.chapter}
          </button>
        ` : ''}
        <button type="button" class="map-rec-chip${host.pinScopeMode === 'book' ? ' is-active' : ''}" data-scope-mode="book">
          Por Livro
        </button>
        ${host.pinScopeMode === 'book' ? `
          <select class="map-scope-select" id="map-scope-book-select" aria-label="Escolher livro bíblico">
            ${bookOptionsHtml}
          </select>
        ` : ''}
      </div>
    `;

    const shownPins = host.activePins.slice(0, 18);
    const extraPinsCount = Math.max(0, host.activePins.length - shownPins.length);
    const pinsHtml = shownPins.length
      ? (
        '<div class="map-verse-row">' +
          `<span class="map-verse-tag">${host.pinScopeMode === 'book' ? escapeHtml(getBookName(host.scopeBook)) : (host.pinScopeMode === 'chapter' ? `Cap. ${host.scopeChapter}` : 'Locais')}:</span>` +
          shownPins.map((loc, idx) => {
            const isCur = host.focusedPin && normalizeAscii(host.focusedPin.name) === normalizeAscii(loc.name);
            return (
              `<button type="button" class="map-loc-pill${isCur ? ' is-active' : ''}" data-pin-idx="${idx}">` +
                escapeHtml(loc.name) +
              '</button>'
            );
          }).join('') +
          (extraPinsCount > 0 ? `<span class="map-verse-tag">+${extraPinsCount} no mapa</span>` : '') +
        '</div>'
      )
      : '';

    const recsHtml = host.recommendedMaps.length > 0
      ? (
        '<div class="map-verse-row">' +
          '<span class="map-verse-tag">Sobreposição:</span>' +
          `<button type="button" class="map-rec-chip${!host.currentOverlayEntry ? ' is-active' : ''}" data-map-rec-clear="1">Nenhuma</button>` +
          host.recommendedMaps.map((m, idx) => {
            const isCur = Boolean(
              host.currentOverlayEntry &&
              host.currentOverlayEntry.modulePath === m.modulePath &&
              (
                (Number(m.rowid) > 0 && Number(host.currentOverlayEntry.rowid) === Number(m.rowid)) ||
                (m.title && host.currentOverlayEntry.title && m.title.toLowerCase() === host.currentOverlayEntry.title.toLowerCase())
              )
            );
            const cleanTitle = stripHtmlToPlainText(m.title);
            const cleanModTitle = stripHtmlToPlainText(m.moduleTitle);
            const titleTooltip = cleanModTitle ? `${cleanTitle} (${cleanModTitle})` : cleanTitle;
            return (
              `<button type="button" class="map-rec-chip${isCur ? ' is-active' : ''}" data-map-rec-idx="${idx}" title="${escapeHtml(titleTooltip)}">` +
                escapeHtml(cleanTitle) +
              '</button>'
            );
          }).join('') +
        '</div>'
      )
      : '';

    strip.classList.remove('hidden');
    strip.innerHTML = `${scopeRowHtml}${pinsHtml}${recsHtml}`;

    strip.querySelectorAll('[data-scope-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const nextScope = btn.getAttribute('data-scope-mode') || 'verse';
        host.applyPinScope(nextScope, { book: host.scopeBook, chapter: host.scopeChapter, fitBounds: true });
      });
    });

    strip.querySelector('#map-scope-book-select')?.addEventListener('change', (ev) => {
      const bNum = Number(ev.target.value) || 1;
      host.applyPinScope('book', { book: bNum, chapter: 1, fitBounds: true });
    });

    strip.querySelectorAll('[data-pin-idx]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.getAttribute('data-pin-idx'));
        const loc = shownPins[idx];
        if (!loc) return;
        host.focusPlaceOnMap(loc, {
          openCard: true,
          resolveOverlays: false,
          replacePinsIfMissing: false
        });
      });
    });

    strip.querySelector('[data-map-rec-clear]')?.addEventListener('click', () => {
      host.clearOverlay();
    });

    strip.querySelectorAll('[data-map-rec-idx]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.getAttribute('data-map-rec-idx'));
        const item = host.recommendedMaps[idx];
        if (!item) return;
        host.loadOverlayEntry({
          modulePath: item.modulePath,
          id: item.id,
          rowid: item.rowid,
          title: item.title
        });
      });
    });
  }

  function renderDrawer() {
    const drawer = document.getElementById('map-drawer');
    if (!drawer) return;
    // Pessoas e Lugares carrega de forma assíncrona: ao trocar de
    // gaveta, encerra a tela para ela não redesenhar por cima da outra.
    if (host.openDrawer !== 'pessoas-lugares'
      && typeof drawer.__peoplePlacesCleanup === 'function') {
      drawer.__peoplePlacesCleanup();
      drawer.__peoplePlacesCleanup = null;
    }
    // Viagens Guiadas desenha camada no mapa: ao trocar de gaveta,
    // encerra a tela para limpar linha e pinos numerados.
    if (host.openDrawer !== 'viagens-guiadas'
      && typeof drawer.__guidedJourneysCleanup === 'function') {
      drawer.__guidedJourneysCleanup();
      drawer.__guidedJourneysCleanup = null;
    }

    if (!host.openDrawer) {
      drawer.classList.add('hidden');
      drawer.innerHTML = '';
      delete drawer.dataset.closeOutside;
      return;
    }

    drawer.classList.remove('hidden');
    // Toque fora fecha só gaveta de opções (Fabio, 20/12/2026);
    // gaveta-aplicação (viagens, pessoas e lugares, alcance, água,
    // campo de visão) usa o mapa e não fecha ao tocar nele.
    if (['camadas-do-mapa', 'routes', 'places', 'maps', 'folder']
      .includes(host.openDrawer)) {
      drawer.dataset.closeOutside = '1';
    } else {
      delete drawer.dataset.closeOutside;
    }

    if (host.openDrawer === 'camadas-do-mapa') {
      drawer.innerHTML = `
        <div class="map-verse-tag"><strong>Camadas do Mapa</strong> — identificações, marcadores, água, estradas, época e camadas históricas. O mapa base fica no botão Camadas.</div>
        <div id="map-layers-app"></div>
      `;
      renderLayersExtrasInto(drawer.querySelector('#map-layers-app'), {
        rerender: () => renderDrawer(),
        closePanel: () => { host.openDrawer = ''; renderDrawersAndResize(); }
      });
      return;
    }

    if (host.openDrawer === 'routes') {
      host.routesCtrl.renderRoutesDrawer(drawer);
      return;
    }

    if (host.openDrawer === 'viagens-guiadas') {
      if (typeof drawer.__guidedJourneysCleanup === 'function') drawer.__guidedJourneysCleanup();
      drawer.__guidedJourneysCleanup = renderGuidedJourneysView(drawer, {
        host,
        onNavigateVerse: (ref) => {
          window.dispatchEvent(new CustomEvent('app:open-bible', { detail: ref }));
        },
        onOpenTravelReach: ({ from, to }) => {
          host.openDrawer = 'viagem-alcance';
          renderDrawersAndResize();
          eventBus.emit(EVENTS.TOAST, `Viagem e Alcance: selecione ${from} → ${to} para ver o relevo da etapa.`);
        },
        onToast: (message) => eventBus.emit(EVENTS.TOAST, message),
        onResize: () => renderDrawersAndResize()
      });
      return;
    }

    if (host.openDrawer === 'viagem-alcance') {
      if (typeof drawer.__travelCleanup === 'function') drawer.__travelCleanup();
      drawer.__travelCleanup = renderTravelReachView(drawer, {
        onNavigateVerse: (ref) => {
          window.dispatchEvent(new CustomEvent('app:open-bible', { detail: ref }));
        }
      });
      return;
    }

    if (host.openDrawer === 'agua-sobrevivencia') {
      if (typeof drawer.__waterCleanup === 'function') drawer.__waterCleanup();
      drawer.__waterCleanup = renderWaterSurvivalView(drawer, {
        onNavigateVerse: (ref) => {
          window.dispatchEvent(new CustomEvent('app:open-bible', { detail: ref }));
        }
      });
      return;
    }

    if (host.openDrawer === 'campo-visao') {
      if (typeof drawer.__viewshedCleanup === 'function') drawer.__viewshedCleanup();
      drawer.__viewshedCleanup = renderViewshedView(drawer, {
        onNavigateVerse: (ref) => {
          window.dispatchEvent(new CustomEvent('app:open-bible', { detail: ref }));
        }
      });
      return;
    }

    if (host.openDrawer === 'pessoas-lugares') {
      if (typeof drawer.__peoplePlacesCleanup === 'function') drawer.__peoplePlacesCleanup();
      drawer.__peoplePlacesCleanup = renderPeoplePlacesView(drawer, {
        onNavigateVerse: (ref) => {
          window.dispatchEvent(new CustomEvent('app:open-bible', { detail: ref }));
        },
        onOpenMainMap: (place) => {
          host.openDrawer = '';
          renderDrawersAndResize();
          host.focusPlaceOnMap({
            name: place.placeName || place.name || '',
            originalName: place.originalName || '',
            nameEn: place.originalName || '',
            lat: place.lat,
            lng: place.lng,
            lon: place.lng,
            datasetIndex: place.datasetIndex
          }, { openCard: true, resolveOverlays: false });
        }
      });
      return;
    }

    if (host.openDrawer === 'folder') {
      drawer.innerHTML = `
        <div class="map-verse-tag">Configurações de Mapas — Pasta dos módulos visuais (mapas e fotos são separados automaticamente):</div>
        <div class="map-path-box">${escapeHtml(host.dirPath || 'Nenhuma pasta configurada')}</div>
        <div class="map-drawer-row">
          <button type="button" class="primary-btn" id="map-pick-dir-btn">Escolher pasta (Android)</button>
          <button type="button" class="secondary-btn" id="map-refresh-dir-btn">Reverificar (${host.modules.length} atlas • ${host.photoModules.length} fotos)</button>
        </div>
        <form class="map-drawer-row" id="map-manual-dir-form">
          <input
            type="text"
            class="map-text-input"
            id="map-manual-dir-input"
            value="${escapeHtml(host.dirPath)}"
            placeholder="/storage/emulated/0/mysword/books"
            autocomplete="off"
            spellcheck="false"
          />
          <button type="submit" class="secondary-btn">Salvar caminho</button>
        </form>
      `;

      drawer.querySelector('#map-pick-dir-btn')?.addEventListener('click', async () => {
        try {
          const res = await pickMapDirectory();
          if (res && res.path) {
            host.dirPath = res.path;
            eventBus.emit(EVENTS.TOAST, `Pasta de mapas definida: ${host.dirPath}`);
            await host.reloadModules({ notifyParent: true });
          }
        } catch (err) {
          eventBus.emit(EVENTS.TOAST, userErrorMessage(err, 'Não foi possível selecionar a pasta de mapas.'));
        }
      });

      drawer.querySelector('#map-refresh-dir-btn')?.addEventListener('click', async () => {
        await host.reloadModules({ notifyParent: true });
        eventBus.emit(EVENTS.TOAST, `${host.modules.length} atlas e ${host.photoModules.length} coleção(ões) de fotos.`);
      });

      drawer.querySelector('#map-manual-dir-form')?.addEventListener('submit', async (ev) => {
        ev.preventDefault();
        const inp = drawer.querySelector('#map-manual-dir-input');
        const nextPath = inp ? inp.value.trim() : '';
        if (!nextPath) return;
        try {
          const res = await setMapDirectory(nextPath);
          host.dirPath = (res && res.path) || nextPath;
          eventBus.emit(EVENTS.TOAST, 'Pasta atualizada.');
          await host.reloadModules({ notifyParent: true });
        } catch (err) {
          eventBus.emit(EVENTS.TOAST, userErrorMessage(err, 'Caminho de pasta inválido. Confira e tente de novo.'));
        }
      });
      return;
    }

    if (host.openDrawer === 'places') {
      const isAtlas = host.placesDrawerMode === 'atlas';
      const featureTypes = getPlaceFeatureTypes();
      const lettersList = getPlaceInitialLetters({ featureType: host.placeTypeFilter });
      let currentFilteredPlaces = [];

      // Busca existente (relevância/filtros) ou atlas (alfabético, todos os
      // lugares, busca pt/en + filtro por livro). Nos dois modos a lista
      // desenha só o lote visível e carrega mais ao rolar.
      const queryPlacesSlice = () => {
        if (isAtlas) {
          const all = host.atlasFilteredPlaces();
          return {
            items: all.slice(0, host.visiblePlacesLimit),
            hasMore: all.length > host.visiblePlacesLimit,
            total: all.length
          };
        }
        const raw = searchKnownPlaces(host.placeFilterText, {
          featureType: host.placeTypeFilter,
          letter: host.placeLetterFilter,
          limit: host.visiblePlacesLimit + 1
        });
        const hasMore = raw.length > host.visiblePlacesLimit;
        return {
          items: hasMore ? raw.slice(0, host.visiblePlacesLimit) : raw,
          hasMore,
          total: null
        };
      };

      const buildPlacesItemsHtml = (list, hasMore, total = null) => (
        list.length
          ? list.map((p, idx) => {
              const isCur = host.focusedPin && normalizeAscii(host.focusedPin.name) === normalizeAscii(p.name);
              const ftMeta = getFeatureTypeMeta(p.featureType);
              const modernBit = (p.modernName && normalizeAscii(p.modernName) !== normalizeAscii(p.name))
                ? `${p.modernName} • `
                : '';
              const confBit = (p.confidence !== null && p.confidence !== undefined)
                ? `${Math.round(p.confidence / 10)}% • `
                : '';
              const enBit = (isAtlas && p.nameEn && normalizeAscii(p.nameEn) !== normalizeAscii(p.name))
                ? `${p.nameEn} • `
                : '';
              const chaptersBit = (isAtlas && Array.isArray(p.atlasChapters) && p.atlasChapters.length)
                ? `cap. ${p.atlasChapters.slice(0, 6).join(', ')}${p.atlasChapters.length > 6 ? '…' : ''} • `
                : '';
              const subText = `${enBit}${ftMeta.shortLabel} • ${chaptersBit}${modernBit}${confBit}${formatCoord(p.lat, p.lng)}`;
              return (
                `<button type="button" class="map-index-item${isCur ? ' is-active' : ''}" data-place-pos="${idx}">` +
                  `<span>${escapeHtml(p.name)}</span>` +
                  `<span class="map-index-sub">${escapeHtml(subText)}</span>` +
                '</button>'
              );
            }).join('') + (hasMore ? buildAutoLoadSentinelHtml({
              id: 'map-places-more',
              text: total !== null
                ? `Carregando mais lugares (${total - list.length} restantes)...`
                : 'Carregando mais locais...'
            }) : '')
          : '<div style="font-size:14.5px;color:var(--text-muted);padding:8px;">Nenhum local encontrado para este filtro.</div>'
      );

      const typeChipsHtml = [
        `<button type="button" class="map-type-chip${host.placeTypeFilter === 'all' ? ' is-active' : ''}" data-place-ftype="all">Todos (${host.allPlaces.length})</button>`,
        ...featureTypes.map((ft) => (
          `<button type="button" class="map-type-chip${host.placeTypeFilter === ft.code ? ' is-active' : ''}" data-place-ftype="${escapeHtml(ft.code)}">` +
            `<span>${escapeHtml(ft.shortLabel)} (${ft.count})</span>` +
          '</button>'
        ))
      ].join('');

      const alphaChipsHtml = [
        `<button type="button" class="map-alpha-chip${!host.placeLetterFilter ? ' is-active' : ''}" data-place-letter="">A–Z</button>`,
        ...lettersList.map((item) => (
          `<button type="button" class="map-alpha-chip${host.placeLetterFilter === item.letter ? ' is-active' : ''}" data-place-letter="${item.letter}" title="${item.count} locais com ${item.letter}">${item.letter}</button>`
        ))
      ].join('');

      const bookCounts = isAtlas ? getBooksWithPlaceCounts() : [];
      const atlasBookOptionsHtml = isAtlas ? [
        `<option value="0"${host.atlasBookFilter === 0 ? ' selected' : ''}>Todos os livros (${host.allPlaces.length} lugares)</option>`,
        ...bookCounts.map((item) => (
          `<option value="${item.book}"${host.atlasBookFilter === item.book ? ' selected' : ''}>`
          + `${escapeHtml(getBookName(item.book) || `Livro ${item.book}`)} (${item.count})</option>`
        ))
      ].join('') : '';

      drawer.innerHTML = `
        <div class="map-places-mode-bar" role="group" aria-label="Modo da lista de lugares">
          <button type="button" class="map-places-mode-btn${!isAtlas ? ' is-active' : ''}" data-places-mode="search" aria-pressed="${!isAtlas}">Buscar locais</button>
          <button type="button" class="map-places-mode-btn${isAtlas ? ' is-active' : ''}" data-places-mode="atlas" aria-pressed="${isAtlas}">Atlas de lugares</button>
        </div>
        <div class="map-drawer-row">
          <input
            type="search"
            class="map-text-input"
            id="map-place-search-input"
            value="${escapeHtml(host.placeFilterText)}"
            placeholder="${isAtlas
              ? 'Buscar por nome em português ou inglês...'
              : 'Buscar cidade, monte, rio, sítio arqueológico ou alias...'}"
            autocomplete="off"
          />
        </div>
        ${isAtlas ? `
        <select class="map-select" id="map-atlas-book-select" aria-label="Filtrar lugares por livro">
          ${atlasBookOptionsHtml}
        </select>
        <div class="map-atlas-count" id="map-atlas-count" aria-live="polite"></div>
        ` : `
        <div class="map-type-filter-bar" id="map-type-filter-bar">
          ${typeChipsHtml}
        </div>
        <div class="map-alpha-bar" id="map-alpha-bar">
          ${alphaChipsHtml}
        </div>
        `}
        <div class="map-index-list" id="map-places-list"></div>
      `;

      const placeInput = drawer.querySelector('#map-place-search-input');
      const placesListEl = drawer.querySelector('#map-places-list');
      const typeBar = drawer.querySelector('#map-type-filter-bar');
      const alphaBar = drawer.querySelector('#map-alpha-bar');
      const atlasCountEl = drawer.querySelector('#map-atlas-count');

      const paintPlacesList = ({ preserveScroll = false } = {}) => {
        if (!placesListEl) return;
        const prevScroll = preserveScroll ? placesListEl.scrollTop : 0;
        const { items, hasMore, total } = queryPlacesSlice();
        currentFilteredPlaces = items;
        placesListEl.innerHTML = buildPlacesItemsHtml(currentFilteredPlaces, hasMore, total);
        placesListEl.scrollTop = preserveScroll ? prevScroll : 0;
        if (isAtlas) {
          if (!preserveScroll) drawer.scrollTop = 0;
          if (atlasCountEl && total !== null) {
            const scopeBit = host.atlasBookFilter
              ? ` em ${getBookName(host.atlasBookFilter) || ''}`
              : '';
            atlasCountEl.textContent = total
              ? `${total} lugar(es)${scopeBit}, em ordem alfabética — mostrando ${currentFilteredPlaces.length}. Toque num lugar para abrir a ficha e centrar no mapa.`
              : `Nenhum lugar${scopeBit} para esta busca.`;
          }
        }
        if (hasMore) {
          bindAutoLoadSentinel(placesListEl, '#map-places-more', () => {
            host.visiblePlacesLimit += 100;
            paintPlacesList({ preserveScroll: true });
          }, { root: isAtlas ? drawer : placesListEl });
        }
      };

      paintPlacesList({ preserveScroll: false });

      drawer.querySelectorAll('[data-places-mode]').forEach((modeBtn) => {
        modeBtn.addEventListener('click', () => {
          const nextMode = modeBtn.getAttribute('data-places-mode') === 'atlas' ? 'atlas' : 'search';
          if (nextMode === host.placesDrawerMode) return;
          host.placesDrawerMode = nextMode;
          host.visiblePlacesLimit = 100;
          renderDrawer();
        });
      });

      drawer.querySelector('#map-atlas-book-select')?.addEventListener('change', (ev) => {
        host.atlasBookFilter = Number(ev.target.value) || 0;
        host.visiblePlacesLimit = 100;
        paintPlacesList({ preserveScroll: false });
      });

      placeInput?.addEventListener('input', () => {
        host.placeFilterText = placeInput.value || '';
        host.visiblePlacesLimit = 100;
        paintPlacesList({ preserveScroll: false });
      });

      if (typeBar) {
        if (host.placeTypeBarScrollLeft > 0) typeBar.scrollLeft = host.placeTypeBarScrollLeft;
        typeBar.addEventListener('scroll', () => {
          host.placeTypeBarScrollLeft = typeBar.scrollLeft;
        }, { passive: true });
        typeBar.addEventListener('click', (ev) => {
          const chip = ev.target.closest('[data-place-ftype]');
          if (!chip) return;
          host.placeTypeBarScrollLeft = typeBar.scrollLeft;
          host.placeTypeFilter = chip.getAttribute('data-place-ftype') || 'all';
          host.visiblePlacesLimit = 100;
          renderDrawer();
        });
      }

      if (alphaBar) {
        if (host.placeLetterBarScrollLeft > 0) alphaBar.scrollLeft = host.placeLetterBarScrollLeft;
        alphaBar.addEventListener('scroll', () => {
          host.placeLetterBarScrollLeft = alphaBar.scrollLeft;
        }, { passive: true });
        alphaBar.addEventListener('click', (ev) => {
          const chip = ev.target.closest('[data-place-letter]');
          if (!chip) return;
          host.placeLetterBarScrollLeft = alphaBar.scrollLeft;
          const nextLtr = chip.getAttribute('data-place-letter') || '';
          host.placeLetterFilter = host.placeLetterFilter === nextLtr ? '' : nextLtr;
          host.visiblePlacesLimit = 100;
          renderDrawer();
        });
      }

      placesListEl?.addEventListener('click', async (ev) => {
        const btn = ev.target.closest('[data-place-pos]');
        if (!btn) return;
        const pos = Number(btn.getAttribute('data-place-pos'));
        const place = currentFilteredPlaces[pos];
        if (!place) return;

        host.openDrawer = '';
        renderDrawersAndResize();
        await host.focusPlaceOnMap(place, {
          openCard: true,
          resolveOverlays: true,
          zoom: 6,
          replacePinsIfMissing: true
        });
      });
      return;
    }

    // Drawer de mapas (usado apenas no modo não-encaixado)
    if (!host.modules.length) {
      drawer.innerHTML = `
        <div class="map-verse-tag">Nenhum atlas cartográfico próprio encontrado. O mapa continua funcionando; para usar um atlas seu, escolha a pasta dele.</div>
        <div class="map-drawer-row">
          <button type="button" class="primary-btn" id="map-no-mod-folder">Escolher pasta de mapas</button>
          <button type="button" class="secondary-btn" id="map-go-photos-btn">Abrir Fotos e Aéreas 1917–1925</button>
        </div>
      `;
      drawer.querySelector('#map-no-mod-folder')?.addEventListener('click', () => {
        host.openDrawer = 'folder';
        renderDrawersAndResize();
      });
      drawer.querySelector('#map-go-photos-btn')?.addEventListener('click', host.openPhotosForFocusedPin);
      return;
    }

    const atlasOptionsHtml = host.modules.map((m) => {
      const geoTag = m.hasGeoBounds ? ' • Geo' : '';
      const label = `${getModuleDisplayName(m)} (${m.mapCount || 0}${geoTag})`;
      return `<option value="${escapeHtml(m.path)}"${m.path === host.activeModulePath ? ' selected' : ''}>${escapeHtml(label)}</option>`;
    }).join('');

    const cleanQ = normalizeAscii(host.mapFilterText).trim();
    const allFiltered = Array.isArray(host.globalSearchResults)
      ? host.globalSearchResults
      : host.activeIndex
          .filter((it) => it.hasImage !== false && !isTocTitle(it.title))
          .filter((it) => !cleanQ || normalizeAscii(`${it.title} ${it.tags || ''}`).includes(cleanQ))
          .map((it) => ({
            ...it,
            modulePath: host.activeModulePath,
            moduleTitle: ''
          }));

    const listItems = allFiltered.slice(0, host.visibleMapListLimit);
    const remainingCount = Math.max(0, allFiltered.length - listItems.length);

    const itemsHtml = listItems.length
      ? listItems.map((it, idx) => {
          const isCur = Boolean(
            host.currentOverlayEntry &&
            host.currentOverlayEntry.modulePath === it.modulePath &&
            Number(host.currentOverlayEntry.rowid) === Number(it.rowid)
          );
          const subTag = stripHtmlToPlainText(it.moduleTitle) || (isValidGeoBounds(it.bounds) ? 'Georreferenciado' : 'Atlas');
          const cleanLabel = stripHtmlToPlainText(it.title || it.id || `Mapa ${it.rowid}`);
          return (
            `<button type="button" class="map-index-item${isCur ? ' is-active' : ''}" data-map-idx-pos="${idx}">` +
              `<span>${escapeHtml(cleanLabel)}</span>` +
              `<span class="map-index-sub">${escapeHtml(subTag)}</span>` +
            '</button>'
          );
        }).join('')
      : '<div style="font-size:14.5px;color:var(--text-muted);padding:10px 4px;">Nenhum mapa de imagem encontrado para este filtro.</div>';

    drawer.innerHTML = `
      <select class="map-select" id="map-atlas-select" aria-label="Escolher módulo de atlas">
        ${atlasOptionsHtml}
      </select>
      <form class="map-drawer-row" id="map-idx-search-form">
        <input
          type="search"
          class="map-text-input"
          id="map-idx-search-input"
          value="${escapeHtml(host.mapFilterText)}"
          placeholder="Filtrar mapas ou buscar em todos os atlas..."
          autocomplete="off"
        />
        <button type="submit" class="secondary-btn">Todos</button>
        ${host.currentOverlayEntry ? '<button type="button" class="secondary-btn" id="map-clear-overlay-btn">Remover</button>' : ''}
      </form>
      <div class="map-index-list" id="map-index-list">${itemsHtml}${remainingCount > 0 ? buildAutoLoadSentinelHtml({ id: 'map-load-more-btn', text: `Carregando mais mapas (${remainingCount} restantes)...` }) : ''}</div>
    `;

    drawer.querySelector('#map-atlas-select')?.addEventListener('change', async (ev) => {
      const nextPath = ev.target.value;
      if (!nextPath || nextPath === host.activeModulePath) return;
      host.activeModulePath = nextPath;
      setSavedActiveMapModulePath(nextPath);
      host.globalSearchResults = null;
      host.visibleMapListLimit = host.MAP_LIST_PAGE_SIZE;
      host.activeIndex = await getMapModuleIndex(nextPath);
      if (!host.isClosed) {
        host.persistMapState();
        renderDrawer();
      }
    });

    const mapIndexListEl = drawer.querySelector('#map-index-list');
    let drawerVisibleItems = listItems;

    const repaintDrawerMapList = ({ preserveScroll = false } = {}) => {
      if (!mapIndexListEl) return;
      const prevScroll = preserveScroll ? mapIndexListEl.scrollTop : 0;
      const nextCleanQ = normalizeAscii(host.mapFilterText).trim();
      const nextFiltered = Array.isArray(host.globalSearchResults)
        ? host.globalSearchResults
        : host.activeIndex
            .filter((it) => it.hasImage !== false && !isTocTitle(it.title))
            .filter((it) => !nextCleanQ || normalizeAscii(`${it.title} ${it.tags || ''}`).includes(nextCleanQ))
            .map((it) => ({
              ...it,
              modulePath: host.activeModulePath,
              moduleTitle: ''
            }));
      drawerVisibleItems = nextFiltered.slice(0, host.visibleMapListLimit);
      const nextRem = Math.max(0, nextFiltered.length - drawerVisibleItems.length);
      const nextHtml = drawerVisibleItems.length
        ? drawerVisibleItems.map((it, idx) => {
            const isCur = Boolean(
              host.currentOverlayEntry &&
              host.currentOverlayEntry.modulePath === it.modulePath &&
              Number(host.currentOverlayEntry.rowid) === Number(it.rowid)
            );
            const subTag = stripHtmlToPlainText(it.moduleTitle) || (isValidGeoBounds(it.bounds) ? 'Georreferenciado' : 'Atlas');
            const cleanLabel = stripHtmlToPlainText(it.title || it.id || `Mapa ${it.rowid}`);
            return (
              `<button type="button" class="map-index-item${isCur ? ' is-active' : ''}" data-map-idx-pos="${idx}">` +
                `<span>${escapeHtml(cleanLabel)}</span>` +
                `<span class="map-index-sub">${escapeHtml(subTag)}</span>` +
              '</button>'
            );
          }).join('')
        : '<div style="font-size:14.5px;color:var(--text-muted);padding:10px 4px;">Nenhum mapa de imagem encontrado para este filtro.</div>';
      mapIndexListEl.innerHTML = `${nextHtml}${nextRem > 0 ? buildAutoLoadSentinelHtml({ id: 'map-load-more-btn', text: `Carregando mais mapas (${nextRem} restantes)...` }) : ''}`;
      mapIndexListEl.scrollTop = preserveScroll ? prevScroll : 0;
      if (nextRem > 0) {
        bindAutoLoadSentinel(mapIndexListEl, '#map-load-more-btn', () => {
          host.visibleMapListLimit += host.MAP_LIST_PAGE_SIZE;
          repaintDrawerMapList({ preserveScroll: true });
        }, { root: mapIndexListEl });
      }
    };

    const searchInput = drawer.querySelector('#map-idx-search-input');
    searchInput?.addEventListener('input', () => {
      host.mapFilterText = searchInput.value || '';
      host.globalSearchResults = null;
      host.visibleMapListLimit = host.MAP_LIST_PAGE_SIZE;
      repaintDrawerMapList({ preserveScroll: false });
    });

    drawer.querySelector('#map-idx-search-form')?.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const q = searchInput ? searchInput.value.trim() : '';
      host.mapFilterText = q;
      host.visibleMapListLimit = host.MAP_LIST_PAGE_SIZE;
      if (!q) {
        host.globalSearchResults = null;
        repaintDrawerMapList({ preserveScroll: false });
        return;
      }
      host.globalSearchResults = await searchMaps(q, { limit: 60, kind: 'map' });
      if (!host.isClosed) repaintDrawerMapList({ preserveScroll: false });
    });

    drawer.querySelector('#map-clear-overlay-btn')?.addEventListener('click', () => {
      host.openDrawer = '';
      host.clearOverlay();
      renderDrawersAndResize();
    });

    if (remainingCount > 0 && mapIndexListEl) {
      bindAutoLoadSentinel(mapIndexListEl, '#map-load-more-btn', () => {
        host.visibleMapListLimit += host.MAP_LIST_PAGE_SIZE;
        repaintDrawerMapList({ preserveScroll: true });
      }, { root: mapIndexListEl });
    }

    mapIndexListEl?.addEventListener('click', (ev) => {
      const btn = ev.target.closest('[data-map-idx-pos]');
      if (!btn) return;
      const pos = Number(btn.getAttribute('data-map-idx-pos'));
      const chosen = drawerVisibleItems[pos];
      if (!chosen) return;
      host.openDrawer = '';
      renderDrawersAndResize();
      host.loadOverlayEntry({
        modulePath: chosen.modulePath || host.activeModulePath,
        id: chosen.id,
        rowid: chosen.rowid,
        title: chosen.title,
        userSelected: true
      });
    });
  }

  function renderDrawersAndResize() {
    updateHeader();
    renderVerseStrip();
    renderDrawer();
    renderLayersPopover();
    const mapAtSchedule = host.leafletMap;
    window.requestAnimationFrame(() => {
      if (mapAtSchedule && host.leafletMap === mapAtSchedule) mapAtSchedule.invalidateSize();
    });
  }

  function renderLayersPopover() {
    const pop = document.getElementById('map-layers-popover');
    const btn = document.getElementById('map-layers-btn');
    if (btn) btn.classList.toggle('is-active', host.showLayersPopover);
    host.syncUnifiedTopbar();
    if (!pop) return;

    if (!host.showLayersPopover) {
      pop.classList.add('hidden');
      pop.innerHTML = '';
      return;
    }

    pop.classList.remove('hidden');
    const baseBtns = BASE_MAP_LAYERS.map((layer) => (
      `<button type="button" class="map-layer-opt${layer.id === host.uiPrefs.baseLayerId ? ' is-active' : ''}" data-base-layer="${layer.id}">` +
        `<span>${escapeHtml(layer.name)}</span>` +
      '</button>'
    )).join('');

    pop.innerHTML = `
      <div class="map-layers-heading">Mapa Base</div>
      ${baseBtns}
    `;

    pop.querySelectorAll('[data-base-layer]').forEach((optBtn) => {
      optBtn.addEventListener('click', () => {
        const nextId = optBtn.getAttribute('data-base-layer');
        host.uiPrefs = saveMapUiPrefs({ baseLayerId: nextId });
        host.applyBaseLayerToLeaflet();
        updateAttributionBar();
        renderLayersPopover();
      });
    });

    // Só mapa base aqui (ordem do Fabio, 19/12/2026): o resto vive
    // na aplicação Camadas do Mapa, pelo menu ⋮ dos Mapas.
  }

  // Opções que saíram do painel Camadas (ordem do Fabio, 19/12/2026):
  // vivem na aplicação Camadas do Mapa (gaveta), mesmo estado e funções.
  function renderLayersExtrasInto(container, { rerender, closePanel }) {
    if (!container) return;
    const waterOn = host.toolsCtrl.isWaterBodiesVisible();
    const waterCats = host.toolsCtrl.getWaterCategoriesMeta();
    const activeCatsCount = waterCats.filter((c) => c.enabled).length;

    const waterSubBtns = waterCats.map((cat) => {
      const lbl = cat.id === 'other' ? 'Outros (Ribeiros/Fontes)' : cat.shortLabel;
      return (
        `<button type="button" class="map-layer-opt map-layer-subopt${cat.enabled ? ' is-active' : ''}" data-water-cat="${escapeHtml(cat.id)}" title="${escapeHtml(cat.label)}">` +
          `<span>${cat.enabled ? '&#9745;' : '&#9744;'}</span>` +
          `<span class="map-water-dot" style="background:${escapeHtml(cat.color)};"></span>` +
          `<span>${escapeHtml(lbl)} (${cat.count})</span>` +
        '</button>'
      );
    }).join('');

    const roadsOn = host.toolsCtrl.isRomanRoadsVisible();
    const roadsStatus = host.toolsCtrl.getRomanRoadsStatus();
    const roadsNoteHtml = roadsOn ? `
      <div class="map-layer-note">
        <div><span style="display:inline-block;width:22px;border-top:3px solid #92400e;vertical-align:middle;"></span>
          Traçado certo</div>
        <div><span style="display:inline-block;width:22px;border-top:3px dashed #d97706;vertical-align:middle;"></span>
          Traçado conjecturado (a maioria dos segmentos da fonte)</div>
        <div><span style="display:inline-block;width:22px;border-top:3px dotted #6b7280;vertical-align:middle;"></span>
          Traçado hipotético</div>
        <div>Estradas romanas: Itiner-e (CC BY 4.0), só nas camadas OpenStreetMap/Esri/DARE (Leaflet).
        ${host.googleActive ? '<strong>No Google a camada fica ligada, mas só aparece ao voltar a uma camada Leaflet.</strong>' : ''}
        ${roadsStatus.loading ? 'Carregando segmentos da área visível…'
          : roadsStatus.error ? `<strong>${escapeHtml(roadsStatus.error)}</strong>`
          : `${roadsStatus.count} ${Number(roadsStatus.count)===1?'segmento':'segmentos'} desenhado(s) na área visível${roadsStatus.truncated
              ? ` — <strong>limite de ${roadsStatus.limit} segmentos atingido: aproxime o mapa para ver o restante da área</strong>`
              : ''}. Ao mover ou ampliar o mapa, a camada recarrega a nova área.`}
        </div>
      </div>
    ` : '';

    const googleExtrasHtml = host.googleActive ? `
      <div class="map-layers-heading" style="margin-top:6px;">Google Maps</div>
      <button type="button" class="map-layer-opt" id="map-google-streetview"><span>Street View no local focado</span></button>
      <button type="button" class="map-layer-opt" id="map-google-route"><span>Rota e distância entre pinos</span></button>
      <button type="button" class="map-layer-opt" id="map-google-nearby"><span>Lugares atuais próximos</span></button>
      <button type="button" class="map-layer-opt" id="map-google-address"><span>Endereço moderno do local</span></button>
    ` : '';

    const altResult = host.showAllPossibilities ? host.collectAlternativePins() : null;
    const possibilitiesNoteHtml = host.showAllPossibilities ? `
      <div class="map-layer-note">
        Pinos menores e translúcidos são identificações alternativas dos lugares do escopo atual
        (versículo, capítulo ou livro). Toque num deles para ver a confiança e abrir a ficha do lugar.
        ${altResult && altResult.truncated
          ? `<strong>Mostrando ${altResult.entries.length} de ${altResult.total} pinos alternativos (limite de ${host.ALT_PIN_LIMIT}).</strong>`
          : `${altResult ? altResult.total : 0} pino(s) alternativo(s) neste escopo.`}
      </div>
    ` : '';

    const section = document.createElement('div');
    section.innerHTML = `
      ${googleExtrasHtml}
      <div class="map-layers-heading" style="margin-top:6px;">Identificações dos Lugares</div>
      <button type="button" class="map-layer-opt${!host.showAllPossibilities ? ' is-active' : ''}" id="map-possibilities-most-likely" aria-pressed="${!host.showAllPossibilities}">
        <span>${!host.showAllPossibilities ? '&#9679;' : '&#9675;'}</span>
        <span>Localização mais provável</span>
      </button>
      <button type="button" class="map-layer-opt${host.showAllPossibilities ? ' is-active' : ''}" id="map-possibilities-all" aria-pressed="${host.showAllPossibilities}">
        <span>${host.showAllPossibilities ? '&#9679;' : '&#9675;'}</span>
        <span>Todas as possibilidades</span>
      </button>
      ${possibilitiesNoteHtml}
      <div class="map-layers-heading" style="margin-top:6px;">Marcadores e Água</div>
      <button type="button" class="map-layer-opt${host.uiPrefs.showAllPins ? ' is-active' : ''}" id="map-toggle-all-pins">
        <span>${host.uiPrefs.showAllPins ? '&#9745;' : '&#9744;'}</span>
        <span>Mostrar todos os locais (${host.allPlaces.length})</span>
      </button>
      <button type="button" class="map-layer-opt${waterOn ? ' is-active' : ''}" id="map-toggle-water-bodies">
        <span>${waterOn ? '&#9745;' : '&#9744;'}</span>
        <span>Corpos d'Água bíblicos${waterOn ? ` (${activeCatsCount}/${waterCats.length})` : ''}</span>
      </button>
      <div class="map-water-sublist" id="map-water-sublist">
        ${waterSubBtns}
      </div>
      <button type="button" class="map-layer-opt${roadsOn ? ' is-active' : ''}" id="map-toggle-roman-roads">
        <span>${roadsOn ? '&#9745;' : '&#9744;'}</span>
        <span>Estradas romanas (Itiner-e)</span>
      </button>
      ${roadsNoteHtml}
    `;
    container.appendChild(section);

    section.querySelector('#map-google-streetview')?.addEventListener('click', () => {
      host.enterStreetView();
    });

    section.querySelector('#map-google-route')?.addEventListener('click', async () => {
      if (!host.googleEngine) return;
      const pts = host.activePins.filter((pl) => Number.isFinite(Number(pl.lat)) && Number.isFinite(Number(pl.lng)));
      const dest = host.focusedPin && Number.isFinite(Number(host.focusedPin.lat)) ? host.focusedPin : pts[pts.length - 1];
      const orig = pts.find((pl) => dest && normalizeAscii(pl.name) !== normalizeAscii(dest.name));
      if (!orig || !dest) {
        eventBus.emit(EVENTS.TOAST, 'Mostre pelo menos dois pinos (capítulo/livro) para traçar a rota.');
        return;
      }
      closePanel();
      eventBus.emit(EVENTS.TOAST, `Traçando rota de ${orig.name} até ${dest.name}...`);
      const res = await host.googleEngine.directionsBetween(
        { lat: Number(orig.lat), lng: Number(orig.lng) },
        { lat: Number(dest.lat), lng: Number(dest.lng) },
        { incluirCarro: true }
      );
      if (host.isClosed) return;
      if (!res || !res.ok) {
        eventBus.emit(EVENTS.TOAST, (res && res.reason) || 'Rota indisponível entre estes locais.');
        return;
      }
      host.googleRouteCard = {
        origem: orig.name,
        destino: dest.name,
        aPe: res.aPe || null,
        deCarro: res.deCarro || null,
        erroAPe: res.erroAPe || '',
        erroDeCarro: res.erroDeCarro || '',
        recolhido: false
      };
      host.renderGoogleRouteCard();
    });

    section.querySelector('#map-google-nearby')?.addEventListener('click', async () => {
      if (!host.googleEngine || !host.focusedPin) return;
      closePanel();
      const res = await host.googleEngine.searchNearbyPlaces(host.focusedPin.lat, host.focusedPin.lng, 2000);
      if (host.isClosed) return;
      if (!res || !res.ok) {
        eventBus.emit(EVENTS.TOAST, (res && res.reason) || 'Busca de lugares indisponível.');
        return;
      }
      const names = (res.lugares || []).slice(0, 5).map((l) => l.nome).filter(Boolean);
      eventBus.emit(EVENTS.TOAST, names.length
        ? `Perto de ${host.focusedPin.name}: ${names.join(', ')}`
        : `Nenhum lugar atual encontrado perto de ${host.focusedPin.name}.`);
    });

    section.querySelector('#map-google-address')?.addEventListener('click', async () => {
      if (!host.googleEngine || !host.focusedPin) return;
      closePanel();
      const res = await host.googleEngine.reverseGeocode(host.focusedPin.lat, host.focusedPin.lng);
      if (host.isClosed) return;
      eventBus.emit(EVENTS.TOAST, res && res.ok
        ? `${host.focusedPin.name} hoje: ${res.enderecoFormatado}`
        : ((res && res.reason) || 'Endereço moderno indisponível.'));
    });

    section.querySelector('#map-possibilities-most-likely')?.addEventListener('click', () => {
      host.setShowAllPossibilities(false);
      rerender();
    });

    section.querySelector('#map-possibilities-all')?.addEventListener('click', () => {
      host.setShowAllPossibilities(true);
      rerender();
    });

    section.querySelector('#map-toggle-all-pins')?.addEventListener('click', () => {
      host.uiPrefs = saveMapUiPrefs({ showAllPins: !host.uiPrefs.showAllPins });
      host.renderAllPlacesLayer();
      rerender();
    });

    section.querySelector('#map-toggle-water-bodies')?.addEventListener('click', () => {
      host.toolsCtrl.toggleWaterBodies();
    });

    section.querySelector('#map-toggle-roman-roads')?.addEventListener('click', () => {
      host.toolsCtrl.toggleRomanRoads();
    });

    section.querySelectorAll('[data-water-cat]').forEach((catBtn) => {
      catBtn.addEventListener('click', () => {
        const catId = catBtn.getAttribute('data-water-cat') || '';
        if (catId) host.toolsCtrl.toggleWaterCategory(catId);
      });
    });

    host.routesCtrl.renderLayersMenuExtras(section);
  }

  function syncOpacityBar() {
    const bar = document.getElementById('map-opacity-bar');
    const toggleBtn = document.getElementById('map-overlay-toggle');
    const slider = document.getElementById('map-opacity-slider');
    const valEl = document.getElementById('map-opacity-val');

    const hasImg = Boolean(
      host.currentOverlayEntry &&
      Array.isArray(host.currentOverlayEntry.images) &&
      host.currentOverlayEntry.images.length > 0
    );

    if (!bar) return;
    bar.classList.toggle('hidden', !hasImg || host.viewMode !== 'geo' || host.streetViewActive);

    const pct = Math.round(host.uiPrefs.overlayOpacity * 100);
    if (toggleBtn) {
      toggleBtn.textContent = host.uiPrefs.overlayVisible ? 'Mapa ON' : 'Mapa OFF';
      toggleBtn.classList.toggle('is-active', host.uiPrefs.overlayVisible);
    }
    if (slider) slider.value = String(pct);
    if (valEl) valEl.textContent = `${pct}%`;
  }

  function updateAttributionBar() {
    const attribEl = document.getElementById('map-attrib-text');
    const modeBtn = document.getElementById('map-mode-toggle');
    const hasImg = Boolean(
      host.currentOverlayEntry &&
      Array.isArray(host.currentOverlayEntry.images) &&
      host.currentOverlayEntry.images.length > 0
    );

    if (modeBtn) {
      modeBtn.classList.toggle('hidden', !hasImg);
      modeBtn.textContent = host.viewMode === 'geo' ? 'Imagem' : 'Mapa';
      modeBtn.classList.toggle('is-active', host.viewMode === 'image');
    }

    if (!attribEl) return;

    const baseCfg = host.getActiveBaseLayerConfig();
    const parts = [];
    const actions = [];
    if (host.currentOverlayEntry) {
      const cleanAttrib = formatCleanOverlayAttribution(host.currentOverlayEntry.attribution);
      const cleanTitle = stripHtmlToPlainText(host.currentOverlayEntry.title);
      const srcLabel = cleanAttrib || cleanTitle || 'Sobreposição';
      parts.push(`Sobreposição: ${escapeHtml(srcLabel)}`);
      actions.push('<button type="button" class="map-attrib-link" data-info-open="map">Mapa Info</button>');
    }
    if (host.focusedPin) {
      actions.push('<button type="button" class="map-attrib-link" data-info-open="location">Ficha do local</button>');
    }
    if (!host.leafletUnavailable && host.viewMode === 'geo' && baseCfg && baseCfg.attribution) {
      parts.push(baseCfg.attribution);
    }

    attribEl.innerHTML = parts.join(' &bull; ');
    const actionsEl = document.getElementById('map-legend-actions');
    if (actionsEl) actionsEl.innerHTML = actions.join('');
    (actionsEl || attribEl).querySelectorAll('[data-info-open]').forEach((b) => {
      b.addEventListener('click', () => {
        const nextMode = b.getAttribute('data-info-open');
        host.infoCardMode = host.infoCardMode === nextMode ? '' : nextMode;
        if (host.infoCardMode === 'location') {
          host.loadFocusedPinRelations(false);
        }
        renderInfoCard();
      });
    });
  }

  function renderInfoCard() {
    const card = document.getElementById('map-info-card');
    if (!card) return;

    if (!host.infoCardMode) {
      card.classList.add('hidden');
      card.innerHTML = '';
      return;
    }

    if (host.infoCardMode === 'location' && host.focusedPin) {
      const relKey = host.getPlaceRelationKey(host.focusedPin);
      const activeRel = host.focusedRelations.key === relKey ? host.focusedRelations : null;

      renderLocationInfoCard(card, {
        place: host.focusedPin,
        relations: activeRel,
        showAllEvents: host.showAllPlaceEvents,
        showAllPeople: host.showAllPlacePeople,
        photoModulesCount: host.photoModules.length,
        localPhotoCount: host.focusedPlacePhotoCount,
        isShowingCandidates: host.toolsCtrl.isShowingCandidatesFor(host.focusedPin),
        onClose: () => {
          host.infoCardMode = '';
          renderInfoCard();
        },
        onToggleCandidates: (place) => {
          host.toolsCtrl.toggleCandidatesForPlace(place);
          renderInfoCard();
        },
        onPanToCoords: (lat, lng, zoom) => {
          if (host.leafletMap && host.viewMode === 'geo' && Number.isFinite(lat) && Number.isFinite(lng)) {
            host.leafletMap.setView([lat, lng], Math.max(host.leafletMap.getZoom(), zoom || 10), { animate: true });
          }
        },
        onOpenJourneyStop: (journeyId, stopIndex) => {
          host.infoCardMode = '';
          renderInfoCard();
          host.routesCtrl.activateJourneyStop(journeyId, stopIndex, { fitStop: true });
          host.openDrawer = 'routes';
          renderDrawersAndResize();
        },
        onJumpPlace: (target) => {
          host.focusPlaceOnMap(target, {
            openCard: true,
            resolveOverlays: true,
            zoom: 6,
            replacePinsIfMissing: true
          });
        },
        onOpenEvent: (eventId) => {
          if (typeof host.onOpenEvent === 'function') {
            host.cleanupAndClose();
            host.onOpenEvent({ eventId });
          }
        },
        onOpenPerson: (personId) => {
          if (typeof host.onOpenPerson === 'function') {
            host.cleanupAndClose();
            host.onOpenPerson({ personId });
          }
        },
        onShowMoreEvents: () => {
          host.showAllPlaceEvents = true;
          renderInfoCard();
        },
        onShowMorePeople: () => {
          host.showAllPlacePeople = true;
          renderInfoCard();
        },
        onOpenLocalPhotos: () => host.openPhotosFromMap({ tab: 'local', place: host.focusedPin }),
        onOpenAerialPlate: (plateId, placeObj) => host.openPhotosFromMap({
          tab: 'aerial',
          plateId,
          place: placeObj || host.focusedPin
        })
      });
      return;
    }

    if (host.infoCardMode === 'map' && host.currentOverlayEntry) {
      const b = host.currentOverlayEntry.resolvedBounds;
      const geoStatus = b && b.exact
        ? 'Coordenadas geográficas exatas (tabela map do módulo)'
        : 'Enquadramento estimado automaticamente pelo título do mapa';
      const cleanAttrib = formatCleanOverlayAttribution(host.currentOverlayEntry.attribution);

      card.classList.remove('hidden');
      card.innerHTML = `
        <div class="map-info-card-head">
          <strong>${escapeHtml(stripHtmlToPlainText(host.currentOverlayEntry.title) || 'Informações do Mapa')}</strong>
          <button type="button" class="map-ctrl-btn" id="map-info-close">&times;</button>
        </div>
        ${cleanAttrib ? `<div style="margin-bottom:4px;">${escapeHtml(cleanAttrib)}</div>` : ''}
        <div style="font-size:13px;color:var(--text-muted);">${escapeHtml(geoStatus)}</div>
        ${b ? `<div style="margin-top:4px;font-size:12.5px;color:var(--text-muted);">Limites: S ${b.south.toFixed(2)}° • O ${b.west.toFixed(2)}° • N ${b.north.toFixed(2)}° • L ${b.east.toFixed(2)}°</div>` : ''}
      `;
      card.querySelector('#map-info-close')?.addEventListener('click', () => {
        host.infoCardMode = '';
        renderInfoCard();
      });
      return;
    }

    card.classList.add('hidden');
  }

  return { updateHeader, renderVerseStrip, renderDrawer, renderDrawersAndResize, renderLayersPopover, syncOpacityBar, updateAttributionBar, renderInfoCard };
}

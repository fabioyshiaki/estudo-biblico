/**
 * Controlador do Street View dos Mapas (lote A25c): entrada/saída, retorno de câmera e cartão de rota, extraídos de
 * map-viewer-modal.js com corpos idênticos. O estado compartilhado
 * entra pelo objeto `host` (getters/setters sobre as mesmas variáveis).
 * Entrada: host do modal. Saída: funções da camada. Erro: tratado nas
 * próprias funções, em pt-BR, como antes.
 */

import { EVENTS, eventBus } from '../core/events.js';
import { escapeHtml } from './map-engine-controller.js';

export function createMapStreetViewController(host) {
  function renderGoogleRouteCard() {
    const card = document.getElementById('map-google-route-card');
    if (!card) return;
    if (!host.googleRouteCard || !host.googleActive || host.viewMode !== 'geo') {
      card.classList.add('hidden');
      card.innerHTML = '';
      return;
    }
    const r = host.googleRouteCard;
    const linhaModo = (rotulo, dados, erro) => {
      if (dados) {
        return `<div class="map-route-card-mode"><span>${rotulo}</span>`
          + `<strong>${escapeHtml(dados.distanciaTexto || '')}</strong>`
          + `<span>${escapeHtml(dados.duracaoTexto || '')}</span></div>`;
      }
      return erro
        ? `<div class="map-route-card-mode is-error"><span>${rotulo}</span><span>${escapeHtml(erro)}</span></div>`
        : '';
    };
    const resumoRecolhido = r.aPe
      ? `a pé ${r.aPe.distanciaTexto}`
      : (r.deCarro ? `de carro ${r.deCarro.distanciaTexto}` : '');
    card.classList.remove('hidden');
    card.classList.toggle('is-collapsed', Boolean(r.recolhido));
    card.innerHTML = `
      <div class="map-route-card-head">
        <span class="map-route-card-swatch" aria-hidden="true"></span>
        <strong>Rota atual (Google Maps)</strong>
        <button type="button" class="map-route-card-btn" id="map-route-card-toggle"
          aria-expanded="${r.recolhido ? 'false' : 'true'}"
          aria-label="${r.recolhido ? 'Expandir detalhes da rota' : 'Recolher detalhes da rota'}"
          title="${r.recolhido ? 'Expandir' : 'Recolher'}">${r.recolhido ? 'Expandir' : 'Recolher'}</button>
        <button type="button" class="map-route-card-btn is-clear" id="map-route-card-clear"
          aria-label="Limpar rota atual do mapa" title="Remover a linha e este cartão">Limpar rota</button>
      </div>
      <div class="map-route-card-path">${escapeHtml(r.origem)} &rarr; ${escapeHtml(r.destino)}${r.recolhido && resumoRecolhido ? ` <span class="map-route-card-summary">(${escapeHtml(resumoRecolhido)})</span>` : ''}</div>
      ${r.recolhido ? '' : `<div class="map-route-card-modes">${linhaModo('A pé', r.aPe, r.erroAPe)}${linhaModo('De carro', r.deCarro, r.erroDeCarro)}</div>`}
    `;
    card.querySelector('#map-route-card-toggle')?.addEventListener('click', () => {
      if (!host.googleRouteCard) return;
      host.googleRouteCard.recolhido = !host.googleRouteCard.recolhido;
      renderGoogleRouteCard();
    });
    card.querySelector('#map-route-card-clear')?.addEventListener('click', () => {
      clearGoogleRoute();
    });
  }

  function clearGoogleRoute() {
    const had = Boolean(host.googleRouteCard);
    host.googleRouteCard = null;
    if (host.googleEngine) {
      try { host.googleEngine.clearDirections(); } catch (err) { /* noop */ }
    }
    renderGoogleRouteCard();
    return had;
  }

  function captureStreetViewReturnState() {
    host.streetViewReturnState = {
      camera: host.currentCamera(),
      pinName: host.focusedPin ? host.focusedPin.name : '',
      baseLayerId: host.uiPrefs.baseLayerId
    };
  }

  function syncStreetViewUi() {
    const mainArea = document.getElementById('map-main-area');
    if (mainArea) mainArea.classList.toggle('is-streetview', host.streetViewActive);
    const backBtn = document.getElementById('map-streetview-back');
    if (backBtn) backBtn.classList.toggle('hidden', !host.streetViewActive);
    host.syncOpacityBar();
  }

  function restoreAfterStreetView() {
    const saved = host.streetViewReturnState;
    host.streetViewReturnState = null;
    if (host.googleEngine) {
      if (saved && saved.camera) {
        host.googleEngine.setView(saved.camera.lat, saved.camera.lng, saved.camera.zoom || 6);
      }
      host.googleEngine.setFocusedPin(saved && saved.pinName ? saved.pinName : (host.focusedPin ? host.focusedPin.name : ''));
      host.googleEngine.resize();
    }
    host.syncOpacityBar();
    if (host.infoCardMode) host.renderInfoCard();
    host.persistMapState();
  }

  function enterStreetView() {
    if (!host.googleEngine || !host.focusedPin || host.streetViewActive) return;
    captureStreetViewReturnState();
    host.closeTopDropdowns();
    host.showLayersPopover = false;
    host.renderLayersPopover();
    host.openDrawer = '';
    host.renderDrawer();
    const res = host.googleEngine.openStreetView(host.focusedPin.lat, host.focusedPin.lng);
    if (res && res.ok === false) {
      host.streetViewActive = false;
      host.streetViewReturnState = null;
      syncStreetViewUi();
      eventBus.emit(EVENTS.TOAST, res.reason || 'Street View indisponível aqui.');
      return;
    }
    host.streetViewActive = true;
    syncStreetViewUi();
  }

  function exitStreetView() {
    if (!host.streetViewActive && !(host.googleEngine && host.googleEngine.isStreetViewOpen())) return false;
    host.streetViewActive = false;
    if (host.googleEngine) host.googleEngine.closeStreetView();
    syncStreetViewUi();
    restoreAfterStreetView();
    return true;
  }

  function handleStreetViewChanged(visible) {
    if (host.isClosed) return;
    if (visible) {
      if (host.streetViewActive) return;
      captureStreetViewReturnState();
      host.closeTopDropdowns();
      host.showLayersPopover = false;
      host.renderLayersPopover();
      host.openDrawer = '';
      host.renderDrawer();
      host.streetViewActive = true;
      syncStreetViewUi();
      return;
    }
    if (!host.streetViewActive) return;
    host.streetViewActive = false;
    syncStreetViewUi();
    restoreAfterStreetView();
  }

  return { renderGoogleRouteCard, clearGoogleRoute, captureStreetViewReturnState, syncStreetViewUi, restoreAfterStreetView, enterStreetView, exitStreetView, handleStreetViewChanged };
}

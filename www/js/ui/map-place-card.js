import { eventBus, EVENTS } from '../core/events.js';
import { appLogger } from '../core/logger.js';
import {
  getFeatureTypeMeta,
  getPrecisionLabel,
  getConfidenceMeta,
  getModifierLabel,
  getPlaceExternalLinks,
  getPlaceHierarchy,
  resolveEnrichedPlace
} from '../formats/map-gazetteer.js';
import {
  getHistoricalNameVariants,
  getPlaceExtendedMetadata,
  findJourneysForPlace,
  getOpenBiblePhotosForPlace,
  isPhotoCachedOffline,
  getCachedPhotoUrl,
  savePhotoOffline,
  removeCachedPhoto
} from '../formats/geo-layers-service.js';
import {
  getAerialPlatesForPlace,
  isAerialPlateCached
} from '../formats/aerial-photos-service.js';

const INITIAL_EVENTS_PREVIEW = 6;
const INITIAL_PEOPLE_PREVIEW = 10;

let cardRenderSeq = 0;

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function cleanXmlPlaceLabel(raw) {
  return String(raw || '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+\d+$/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeAscii(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

function isInternalRecordId(str) {
  const clean = String(str || '').trim();
  if (!clean) return true;
  // Descarta IDs internos do Airtable/Theographic (ex.: rec49TXccUxr6Dnhe, Rec3SLjiyY0ddRB03)
  if (/^rec[a-z0-9]{11,}$/i.test(clean)) return true;
  if (/^[a-z0-9]{15,}$/i.test(clean) && /\d/.test(clean) && /[a-z]/i.test(clean)) return true;
  return false;
}

function normalizeWikimediaPhotoUrl(rawUrl, width = 960) {
  const clean = String(rawUrl || '').trim();
  if (!clean) return '';

  const wikiFileMatch =
    /wikimedia\.org\/wiki\/(?:File|Image):([^?#]+)/i.exec(clean) ||
    /wikipedia\.org\/wiki\/(?:File|Image):([^?#]+)/i.exec(clean);

  if (wikiFileMatch && wikiFileMatch[1]) {
    let fileName = wikiFileMatch[1].trim();
    try {
      fileName = decodeURIComponent(fileName);
    } catch (err) {
      // Mantém valor original
    }
    const normalizedFile = fileName.replace(/^File:/i, '').replace(/ /g, '_').trim();
    if (normalizedFile) {
      return `https://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(normalizedFile)}?width=${width}`;
    }
  }
  return clean;
}

function isLegacyBrokenPhotoUrl(url) {
  const s = String(url || '').trim();
  if (!s) return true;
  return (
    /a\.openbible\.info\/geo\/thumbnails\//i.test(s) ||
    /\/wiki\/(?:File|Image):/i.test(s) ||
    /flickr\.com\/photos\//i.test(s)
  );
}

function resolvePhotoEndpoints(photo) {
  if (!photo || typeof photo !== 'object') {
    return { rawUrl: '', fullUrl: '', thumbUrl: '' };
  }
  const rawUrl = String(photo.url || '').trim();
  const rawThumb = String(photo.thumbUrl || '').trim();
  const rawCredit = String(photo.creditUrl || '').trim();

  const fromUrl = normalizeWikimediaPhotoUrl(rawUrl, 960);
  const fromCredit = normalizeWikimediaPhotoUrl(rawCredit, 960);

  let fullUrl = !isLegacyBrokenPhotoUrl(fromUrl) ? fromUrl : '';
  if (!fullUrl && !isLegacyBrokenPhotoUrl(fromCredit)) {
    fullUrl = fromCredit;
  }
  if (!fullUrl) {
    fullUrl = fromUrl || rawUrl || rawThumb;
  }

  let thumbUrl = normalizeWikimediaPhotoUrl(rawThumb, 420);
  if (isLegacyBrokenPhotoUrl(thumbUrl)) {
    const thumbFromCredit = normalizeWikimediaPhotoUrl(rawCredit, 420);
    if (!isLegacyBrokenPhotoUrl(thumbFromCredit)) {
      thumbUrl = thumbFromCredit;
    } else if (/Special:FilePath\//i.test(fullUrl)) {
      thumbUrl = fullUrl.replace(/width=\d+/i, 'width=420');
    } else {
      thumbUrl = fullUrl;
    }
  }

  return {
    rawUrl,
    fullUrl,
    thumbUrl: thumbUrl || fullUrl
  };
}

function formatCoord(lat, lng) {
  const la = Number(lat);
  const ln = Number(lng);
  if (!Number.isFinite(la) || !Number.isFinite(ln)) return '';
  const ns = la >= 0 ? 'N' : 'S';
  const ew = ln >= 0 ? 'E' : 'O';
  return `${Math.abs(la).toFixed(4)}°${ns}, ${Math.abs(ln).toFixed(4)}°${ew}`;
}

function formatDecimalCoord(lat, lng) {
  const la = Number(lat);
  const ln = Number(lng);
  if (!Number.isFinite(la) || !Number.isFinite(ln)) return '';
  return `${la.toFixed(4)}, ${ln.toFixed(4)}`;
}

function formatHistoricSpan(startYear, endYear) {
  const fmt = (y) => {
    if (y === null || y === undefined || y === '') return '';
    const n = Math.trunc(Number(y));
    if (!Number.isFinite(n) || n === 0) return '';
    return n < 0 ? `${Math.abs(n)} a.C.` : `${n} d.C.`;
  };
  const s = fmt(startYear);
  const e = fmt(endYear);
  if (s && e && s !== e) return `${s} – ${e}`;
  return s || e || '';
}

function formatRadiusLabel(meters) {
  const m = Number(meters) || 0;
  if (m <= 0) return '';
  if (m >= 1000) {
    const km = m / 1000;
    return km >= 10 ? `${Math.round(km)} km` : `${km.toFixed(1).replace('.', ',')} km`;
  }
  return `${Math.round(m)} m`;
}

function formatDisplayAliases(place) {
  if (!place || !Array.isArray(place.aliases)) return [];
  const mainNorm = normalizeAscii(place.name);
  const enNorm = normalizeAscii(place.nameEn || '');
  const out = [];
  const seen = new Set([mainNorm, enNorm].filter(Boolean));
  for (const al of place.aliases) {
    const clean = cleanXmlPlaceLabel(al);
    if (!clean || isInternalRecordId(clean)) continue;
    const norm = normalizeAscii(clean);
    if (!norm || seen.has(norm)) continue;
    seen.add(norm);
    out.push(clean);
  }
  return out.slice(0, 10);
}

async function copyTextToClipboard(text) {
  const val = String(text || '').trim();
  if (!val) return false;
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(val);
      return true;
    }
  } catch (err) {
    // Segue para fallback
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = val;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return Boolean(ok);
  } catch (err) {
    return false;
  }
}

export function ensureMapPlaceCardStyles() {
  if (typeof document === 'undefined') return;
  if (document.getElementById('map-place-card-styles')) return;

  const style = document.createElement('style');
  style.id = 'map-place-card-styles';
  style.textContent = `
    .mpc-conf-badge {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      padding: 2px 8px;
      border-radius: 999px;
      font-size: 11px;
      font-weight: 700;
      border: 1px solid rgba(31, 122, 90, 0.34);
      background: rgba(31, 122, 90, 0.1);
      color: #186349;
    }
    .mpc-conf-badge--high {
      border-color: rgba(37, 97, 160, 0.34);
      background: rgba(37, 97, 160, 0.1);
      color: #2561a0;
    }
    .mpc-conf-badge--medium {
      border-color: rgba(180, 106, 20, 0.36);
      background: rgba(180, 106, 20, 0.1);
      color: #9a5408;
    }
    .mpc-conf-badge--debated,
    .mpc-conf-badge--low {
      border-color: rgba(185, 45, 38, 0.36);
      background: rgba(185, 45, 38, 0.1);
      color: #a12922;
    }
    [data-theme="dark"] .mpc-conf-badge {
      border-color: rgba(123, 216, 180, 0.4);
      background: rgba(123, 216, 180, 0.14);
      color: #7bd8b4;
    }
    [data-theme="dark"] .mpc-conf-badge--high {
      border-color: rgba(140, 194, 255, 0.4);
      background: rgba(140, 194, 255, 0.14);
      color: #8cc2ff;
    }
    [data-theme="dark"] .mpc-conf-badge--medium {
      border-color: rgba(251, 191, 36, 0.4);
      background: rgba(251, 191, 36, 0.14);
      color: #fcd34d;
    }
    [data-theme="dark"] .mpc-conf-badge--debated,
    [data-theme="dark"] .mpc-conf-badge--low {
      border-color: rgba(255, 155, 147, 0.4);
      background: rgba(255, 155, 147, 0.14);
      color: #ff9b93;
    }
    .mpc-modern-box {
      display: flex;
      flex-direction: column;
      gap: 3px;
      padding: 6px 9px;
      border-radius: 8px;
      border: 1px solid var(--border-color, rgba(0, 0, 0, 0.1));
      background: var(--bg-subtle, rgba(0, 0, 0, 0.035));
      font-size: 12px;
      line-height: 1.38;
    }
    .mpc-cand-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      flex-wrap: wrap;
    }
    .mpc-cand-toggle-btn {
      padding: 3px 9px;
      border-radius: 7px;
      border: 1px solid rgba(217, 119, 6, 0.45);
      background: rgba(217, 119, 6, 0.11);
      color: #9a4a06;
      font-size: 11.5px;
      font-weight: 700;
      cursor: pointer;
    }
    .mpc-cand-toggle-btn.is-active {
      background: #d97706;
      border-color: #d97706;
      color: #ffffff;
    }
    [data-theme="dark"] .mpc-cand-toggle-btn {
      border-color: rgba(251, 191, 36, 0.45);
      background: rgba(251, 191, 36, 0.14);
      color: #fcd34d;
    }
    [data-theme="dark"] .mpc-cand-toggle-btn.is-active {
      background: #d97706;
      color: #ffffff;
    }
    .mpc-cand-list {
      display: flex;
      flex-direction: column;
      gap: 4px;
    }
    .mpc-cand-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      width: 100%;
      padding: 5px 8px;
      border-radius: 7px;
      border: 1px solid var(--border-color, rgba(0, 0, 0, 0.11));
      background: var(--bg-main, #ffffff);
      color: var(--text-main, #1f242b);
      font-size: 12px;
      text-align: left;
      cursor: pointer;
    }
    .mpc-cand-pct {
      font-size: 11px;
      font-weight: 700;
      color: #b45309;
      white-space: nowrap;
    }
    [data-theme="dark"] .mpc-cand-pct {
      color: #fcd34d;
    }
    .mpc-aerial-strip {
      display: flex;
      gap: 7px;
      overflow-x: auto;
      padding: 2px 0 4px;
      -webkit-overflow-scrolling: touch;
    }
    .mpc-aerial-card {
      flex: 0 0 186px;
      display: flex;
      flex-direction: column;
      gap: 4px;
      padding: 7px 9px;
      border-radius: 9px;
      border: 1px solid rgba(37, 97, 160, 0.28);
      background: rgba(37, 97, 160, 0.05);
      color: var(--text-main, #1f242b);
      text-align: left;
      cursor: pointer;
    }
    .mpc-aerial-card:active {
      opacity: 0.82;
    }
    [data-theme="dark"] .mpc-aerial-card {
      border-color: rgba(140, 194, 255, 0.34);
      background: rgba(140, 194, 255, 0.09);
      color: #eef2f6;
    }
    .mpc-aerial-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 4px;
      font-size: 11px;
      font-weight: 700;
      color: #2561a0;
    }
    [data-theme="dark"] .mpc-aerial-head {
      color: #8cc2ff;
    }
    .mpc-aerial-title {
      font-size: 12px;
      font-weight: 600;
      line-height: 1.3;
      display: -webkit-box;
      -webkit-line-clamp: 2;
      -webkit-box-orient: vertical;
      overflow: hidden;
    }
    .mpc-aerial-foot {
      display: flex;
      align-items: center;
      gap: 5px;
      flex-wrap: wrap;
      margin-top: auto;
      font-size: 10.5px;
      color: var(--map-muted, #626d7a);
    }
    .mpc-aerial-saved-pill {
      padding: 1px 5px;
      border-radius: 999px;
      background: rgba(31, 122, 90, 0.14);
      color: #186349;
      font-weight: 700;
    }
    [data-theme="dark"] .mpc-aerial-saved-pill {
      background: rgba(123, 216, 180, 0.16);
      color: #7bd8b4;
    }
    .mpc-ob-photos-strip {
      display: flex;
      gap: 8px;
      overflow-x: auto;
      padding: 2px 0 4px;
      -webkit-overflow-scrolling: touch;
    }
    .mpc-ob-photo-card {
      flex: 0 0 162px;
      display: flex;
      flex-direction: column;
      gap: 4px;
      padding: 5px;
      border-radius: 9px;
      border: 1px solid var(--border-color, rgba(0, 0, 0, 0.12));
      background: var(--bg-main, #ffffff);
    }
    .mpc-ob-photo-thumb {
      width: 100%;
      height: 92px;
      object-fit: cover;
      border-radius: 6px;
      background: var(--bg-subtle, rgba(0, 0, 0, 0.06));
      cursor: pointer;
    }
    .mpc-ob-photo-fallback {
      width: 100%;
      height: 92px;
      border-radius: 6px;
      border: 1px dashed var(--border-color, rgba(0, 0, 0, 0.18));
      background: var(--bg-subtle, rgba(0, 0, 0, 0.04));
      color: var(--map-muted, #5f6a76);
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 5px;
      padding: 6px;
      text-align: center;
      font-size: 10.5px;
      line-height: 1.25;
    }
    .mpc-ob-retry-btn {
      padding: 2px 8px;
      border-radius: 999px;
      border: 1px solid rgba(37, 97, 160, 0.35);
      background: var(--bg-main, #ffffff);
      color: #2561a0;
      font-size: 10.5px;
      font-weight: 700;
      cursor: pointer;
    }
    [data-theme="dark"] .mpc-ob-retry-btn {
      color: #8cc2ff;
      border-color: rgba(140, 194, 255, 0.38);
    }
    .mpc-ob-photo-cap {
      font-size: 10.8px;
      line-height: 1.28;
      color: var(--map-muted, #5f6a76);
      display: -webkit-box;
      -webkit-line-clamp: 2;
      -webkit-box-orient: vertical;
      overflow: hidden;
    }
    .mpc-ob-photo-actions {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 4px;
      margin-top: auto;
    }
    .mpc-ob-save-btn {
      flex: 1;
      padding: 3px 6px;
      border-radius: 6px;
      border: 1px solid rgba(37, 97, 160, 0.34);
      background: rgba(37, 97, 160, 0.08);
      color: #2561a0;
      font-size: 10.8px;
      font-weight: 700;
      cursor: pointer;
    }
    .mpc-ob-save-btn.is-saved {
      border-color: rgba(31, 122, 90, 0.38);
      background: rgba(31, 122, 90, 0.12);
      color: #186349;
    }
    [data-theme="dark"] .mpc-ob-save-btn {
      color: #8cc2ff;
      border-color: rgba(140, 194, 255, 0.38);
      background: rgba(140, 194, 255, 0.12);
    }
    [data-theme="dark"] .mpc-ob-save-btn.is-saved {
      color: #7bd8b4;
      border-color: rgba(123, 216, 180, 0.4);
      background: rgba(123, 216, 180, 0.14);
    }
    .mpc-lightbox {
      position: fixed;
      inset: 0;
      z-index: 1650;
      background: rgba(8, 11, 16, 0.92);
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      padding: 16px;
      gap: 10px;
      color: #f3f5f7;
    }
    .mpc-lightbox-img {
      max-width: 96vw;
      max-height: 74vh;
      object-fit: contain;
      border-radius: 8px;
      box-shadow: 0 8px 28px rgba(0, 0, 0, 0.5);
    }
    .mpc-lightbox-meta {
      max-width: 680px;
      text-align: center;
      font-size: 12.5px;
      line-height: 1.4;
      color: #d8e0e8;
    }
    .mpc-lightbox-bar {
      display: flex;
      align-items: center;
      gap: 8px;
      flex-wrap: wrap;
      justify-content: center;
    }
  `;
  document.head.appendChild(style);
}

function openPhotoLightbox(photo, placeName, resolvedSrc) {
  if (typeof document === 'undefined' || !photo) return;
  const existing = document.getElementById('mpc-photo-lightbox');
  if (existing) existing.remove();

  const endpoints = resolvePhotoEndpoints(photo);
  const src = resolvedSrc || endpoints.fullUrl || endpoints.thumbUrl;
  const creditTxt = [photo.credit, photo.license].filter(Boolean).join(' • ');

  const overlay = document.createElement('div');
  overlay.id = 'mpc-photo-lightbox';
  overlay.className = 'mpc-lightbox';
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');

  overlay.innerHTML = `
    <img class="mpc-lightbox-img" id="mpc-lightbox-img" src="${escapeHtml(src)}" alt="${escapeHtml(placeName || 'Foto bíblica')}" />
    <div id="mpc-lightbox-err" class="hidden" style="padding:18px;border-radius:10px;border:1px dashed rgba(255,255,255,0.28);max-width:360px;text-align:center;font-size:13px;line-height:1.45;color:#dbe3ec;">
      Não foi possível carregar esta imagem agora. Verifique sua conexão ou abra a fonte original abaixo.
    </div>
    <div class="mpc-lightbox-meta">
      <div><strong>${escapeHtml(placeName || '')}</strong></div>
      ${photo.caption ? `<div style="margin-top:3px;">${escapeHtml(photo.caption)}</div>` : ''}
      ${creditTxt ? `<div style="margin-top:3px;opacity:0.78;font-size:11.5px;">${escapeHtml(creditTxt)}</div>` : ''}
    </div>
    <div class="mpc-lightbox-bar">
      ${photo.creditUrl
        ? `<a class="map-ext-link" href="${escapeHtml(photo.creditUrl)}" target="_blank" rel="noopener noreferrer" style="background:rgba(255,255,255,0.12);color:#ffffff;border-color:rgba(255,255,255,0.28);">Fonte Wikimedia &#8599;</a>`
        : ''}
      <button type="button" class="primary-btn" id="mpc-lightbox-close">Fechar</button>
    </div>
  `;

  const imgEl = overlay.querySelector('#mpc-lightbox-img');
  const errEl = overlay.querySelector('#mpc-lightbox-err');
  imgEl?.addEventListener('error', () => {
    imgEl.classList.add('hidden');
    errEl?.classList.remove('hidden');
    appLogger.warn('PLACE_PHOTO', `Falha ao abrir foto ampliada de ${placeName || 'local'}`, {
      src,
      creditUrl: photo.creditUrl || '',
      online: typeof navigator !== 'undefined' ? navigator.onLine : null
    });
  }, { once: true });

  const closeBox = () => {
    window.removeEventListener('keydown', onEsc);
    overlay.remove();
  };
  const onEsc = (ev) => {
    if (ev.key === 'Escape') closeBox();
  };
  window.addEventListener('keydown', onEsc);

  overlay.addEventListener('click', (ev) => {
    if (ev.target === overlay) closeBox();
  });
  overlay.querySelector('#mpc-lightbox-close')?.addEventListener('click', closeBox);

  document.body.appendChild(overlay);
}

async function hydrateOpenBiblePhotoCards(stripEl, obPhotos, placeName, seq) {
  if (!stripEl || !Array.isArray(obPhotos) || !obPhotos.length) return;

  for (let i = 0; i < obPhotos.length; i++) {
    if (!stripEl.isConnected || seq !== cardRenderSeq) return;
    const photo = obPhotos[i];
    const endpoints = resolvePhotoEndpoints(photo);
    const cardEl = stripEl.querySelector(`[data-mpc-ob-idx="${i}"]`);
    if (!cardEl) continue;

    const imgEl = cardEl.querySelector('.mpc-ob-photo-thumb');
    const fallbackEl = cardEl.querySelector('[data-mpc-ob-fallback]');
    const retryBtn = cardEl.querySelector('[data-mpc-ob-retry]');
    const saveBtn = cardEl.querySelector('[data-mpc-ob-save]');
    const rmBtn = cardEl.querySelector('[data-mpc-ob-rm]');

    let cachedUrl = '';
    try {
      if (endpoints.fullUrl && await isPhotoCachedOffline(endpoints.fullUrl)) {
        cachedUrl = await getCachedPhotoUrl(endpoints.fullUrl);
      } else if (endpoints.rawUrl && endpoints.rawUrl !== endpoints.fullUrl && await isPhotoCachedOffline(endpoints.rawUrl)) {
        cachedUrl = await getCachedPhotoUrl(endpoints.rawUrl);
      }
    } catch (err) {
      cachedUrl = '';
    }

    if (!stripEl.isConnected || seq !== cardRenderSeq) return;

    const showImageEl = () => {
      imgEl?.classList.remove('hidden');
      fallbackEl?.classList.add('hidden');
    };

    const showFallbackEl = () => {
      imgEl?.classList.add('hidden');
      fallbackEl?.classList.remove('hidden');
    };

    const applySavedState = (localUrl) => {
      showImageEl();
      if (imgEl) {
        delete imgEl.dataset.triedFullUrl;
        if (localUrl) {
          imgEl.src = localUrl;
          imgEl.setAttribute('data-resolved-src', localUrl);
        } else {
          imgEl.removeAttribute('data-resolved-src');
          if (endpoints.thumbUrl) {
            imgEl.src = endpoints.thumbUrl;
          } else {
            showFallbackEl();
          }
        }
      }
      if (saveBtn) {
        saveBtn.textContent = localUrl ? 'Salvo offline ✓' : 'Salvar offline';
        saveBtn.classList.toggle('is-saved', Boolean(localUrl));
        saveBtn.disabled = Boolean(localUrl) || !endpoints.fullUrl;
      }
      if (rmBtn) {
        rmBtn.classList.toggle('hidden', !localUrl);
      }
    };

    let loggedCardError = false;

    if (imgEl) {
      imgEl.addEventListener('load', () => {
        if (!stripEl.isConnected || seq !== cardRenderSeq) return;
        showImageEl();
      });

      imgEl.addEventListener('error', async () => {
        if (!stripEl.isConnected || seq !== cardRenderSeq) return;
        const hadLocal = Boolean(imgEl.getAttribute('data-resolved-src'));
        if (hadLocal) {
          await removeCachedPhoto(endpoints.fullUrl);
          if (endpoints.rawUrl && endpoints.rawUrl !== endpoints.fullUrl) {
            await removeCachedPhoto(endpoints.rawUrl);
          }
          if (!stripEl.isConnected || seq !== cardRenderSeq) return;
          applySavedState('');
          return;
        }
        if (endpoints.fullUrl && imgEl.src !== endpoints.fullUrl && !imgEl.dataset.triedFullUrl) {
          imgEl.dataset.triedFullUrl = '1';
          imgEl.src = endpoints.fullUrl;
          return;
        }
        showFallbackEl();
        if (!loggedCardError) {
          loggedCardError = true;
          appLogger.warn('PLACE_PHOTO', `Miniatura não carregou para ${placeName}`, {
            caption: photo.caption || '',
            thumbUrl: endpoints.thumbUrl,
            fullUrl: endpoints.fullUrl,
            rawUrl: endpoints.rawUrl,
            creditUrl: photo.creditUrl || '',
            online: typeof navigator !== 'undefined' ? navigator.onLine : null
          });
        }
      });
    }

    retryBtn?.addEventListener('click', () => {
      if (!imgEl || !endpoints.fullUrl) return;
      loggedCardError = false;
      delete imgEl.dataset.triedFullUrl;
      showImageEl();
      const sep = endpoints.fullUrl.includes('?') ? '&' : '?';
      imgEl.src = `${endpoints.fullUrl}${sep}_r=${Date.now()}`;
    });

    applySavedState(cachedUrl);

    imgEl?.addEventListener('click', () => {
      const src = imgEl.getAttribute('data-resolved-src') || endpoints.fullUrl || endpoints.thumbUrl;
      openPhotoLightbox(photo, placeName, src);
    });

    saveBtn?.addEventListener('click', async () => {
      if (saveBtn.disabled || !endpoints.fullUrl) return;
      saveBtn.disabled = true;
      saveBtn.textContent = 'Salvando...';
      try {
        const localUrl = await savePhotoOffline(
          endpoints.fullUrl,
          `${placeName} — ${photo.caption || photo.credit || 'OpenBible'}`
        );
        if (!stripEl.isConnected || seq !== cardRenderSeq) return;
        applySavedState(localUrl);
        eventBus.emit(EVENTS.TOAST, `Foto de ${placeName} salva para uso offline.`);
      } catch (err) {
        if (!stripEl.isConnected || seq !== cardRenderSeq) return;
        saveBtn.disabled = false;
        saveBtn.textContent = 'Salvar offline';
        appLogger.warn('PLACE_PHOTO', `Falha ao salvar foto offline de ${placeName}`, {
          fullUrl: endpoints.fullUrl,
          rawUrl: endpoints.rawUrl,
          creditUrl: photo.creditUrl || '',
          error: err && err.message ? err.message : String(err)
        });
        eventBus.emit(EVENTS.TOAST, err && err.message ? err.message : 'Não foi possível baixar a foto.');
      }
    });

    rmBtn?.addEventListener('click', async () => {
      await removeCachedPhoto(endpoints.fullUrl);
      if (endpoints.rawUrl && endpoints.rawUrl !== endpoints.fullUrl) {
        await removeCachedPhoto(endpoints.rawUrl);
      }
      if (!stripEl.isConnected || seq !== cardRenderSeq) return;
      applySavedState('');
      eventBus.emit(EVENTS.TOAST, 'Foto removida do armazenamento offline.');
    });
  }
}

async function hydrateAerialPlateBadges(stripEl, aerialPlates, seq) {
  if (!stripEl || !Array.isArray(aerialPlates) || !aerialPlates.length) return;
  for (let i = 0; i < aerialPlates.length; i++) {
    if (!stripEl.isConnected || seq !== cardRenderSeq) return;
    const plate = aerialPlates[i];
    const badgeEl = stripEl.querySelector(`[data-mpc-aerial-saved="${i}"]`);
    if (!badgeEl) continue;
    try {
      const saved = await isAerialPlateCached(plate, 'restored');
      if (!stripEl.isConnected || seq !== cardRenderSeq) return;
      badgeEl.classList.toggle('hidden', !saved);
    } catch (err) {
      // Ignora erro de verificação
    }
  }
}

export function renderLocationInfoCard(cardEl, {
  place: rawPlace,
  relations = null,
  showAllEvents = false,
  showAllPeople = false,
  photoModulesCount = 0,
  localPhotoCount = 0,
  isShowingCandidates = false,
  onClose = () => {},
  onToggleCandidates = () => {},
  onPanToCoords = () => {},
  onOpenJourneyStop = () => {},
  onJumpPlace = () => {},
  onOpenEvent = null,
  onOpenPerson = null,
  onShowMoreEvents = () => {},
  onShowMorePeople = () => {},
  onOpenLocalPhotos = () => {},
  onOpenAerialPlate = null
} = {}) {
  if (!cardEl || !rawPlace) return;
  ensureMapPlaceCardStyles();

  const seq = ++cardRenderSeq;
  const place = resolveEnrichedPlace(rawPlace) || rawPlace;
  const ftMeta = getFeatureTypeMeta(place.featureType);
  const precLabel = getPrecisionLabel(place.precision);
  const confMeta = getConfidenceMeta(place.confidence, place.trend);
  const cleanModernRaw = /unknown location|unidentifiable/i.test(String(place.modernName || ''))
    ? ''
    : cleanXmlPlaceLabel(place.modernName);
  const modernDisplay = getModifierLabel(place.modifier, cleanModernRaw);
  const radiusLabel = formatRadiusLabel(place.radiusMeters);
  const aliases = formatDisplayAliases(place);
  const hierarchy = getPlaceHierarchy(place);
  const extLinks = getPlaceExternalLinks(place);
  const historicalVariants = getHistoricalNameVariants(place);
  const extMeta = getPlaceExtendedMetadata(place);
  const journeyHits = findJourneysForPlace(place);
  const aerialPlates = getAerialPlatesForPlace(place, { limit: 8 });
  const obPhotos = getOpenBiblePhotosForPlace(place.datasetIndex);
  const coordDms = formatCoord(place.lat, place.lng);
  const coordDec = formatDecimalCoord(place.lat, place.lng);

  const placeJumpTargets = [];
  const registerPlaceJump = (p) => {
    const idx = placeJumpTargets.length;
    placeJumpTargets.push(p);
    return idx;
  };
  const journeyStopTargets = [];

  const showEnName = Boolean(
    place.nameEn && normalizeAscii(place.nameEn) !== normalizeAscii(place.name)
  );

  const headingHtml = `
    <div class="map-place-title-row">
      <strong>${escapeHtml(place.name)}</strong>
      ${showEnName ? `<span class="map-place-en">(${escapeHtml(place.nameEn)})</span>` : ''}
    </div>
  `;

  const histSpan = extMeta ? formatHistoricSpan(extMeta.startYear, extMeta.endYear) : '';
  const confBadgeHtml = confMeta
    ? (
      `<span class="mpc-conf-badge mpc-conf-badge--${escapeHtml(confMeta.tier)}" title="Índice acadêmico OpenBible.info (${confMeta.score}/1000)${place.sourceCount ? ` baseado em ${place.sourceCount} fontes` : ''}">` +
        `${escapeHtml(confMeta.label)} • ${confMeta.percent}%` +
        (confMeta.trend > 0 ? ' &#8599;' : (confMeta.trend < 0 ? ' &#8600;' : '')) +
      '</span>'
    )
    : '';

  const badgesHtml = `
    <div class="map-place-badges">
      <span class="map-ft-badge">${escapeHtml(ftMeta.icon)} ${escapeHtml(ftMeta.label)}</span>
      ${confBadgeHtml}
      ${precLabel ? `<span class="map-prec-badge">${escapeHtml(precLabel)}</span>` : ''}
      ${histSpan ? `<span class="map-prec-badge">${escapeHtml(histSpan)}</span>` : ''}
      ${place.sourceCount > 0 ? `<span class="map-variant-chip">${place.sourceCount} ${place.sourceCount === 1 ? 'fonte' : 'fontes'}</span>` : ''}
    </div>
  `;

  const modernSiteHtml = (modernDisplay || radiusLabel || (confMeta && confMeta.trendLabel))
    ? `
      <div class="mpc-modern-box">
        ${modernDisplay ? `<div><strong>Sítio moderno / arqueológico:</strong> ${escapeHtml(modernDisplay)}</div>` : ''}
        ${radiusLabel ? `<div><strong>Área aproximada:</strong> raio de ~${escapeHtml(radiusLabel)} destacado no mapa</div>` : ''}
        ${confMeta && confMeta.trendLabel ? `<div style="font-size:11.2px;color:var(--map-muted);">Tendência acadêmica: ${escapeHtml(confMeta.trendLabel)}</div>` : ''}
      </div>
    `
    : '';

  const coordRowHtml = coordDms
    ? `
      <div class="map-coord-row">
        <span><strong>Coordenadas:</strong> ${escapeHtml(coordDms)} (${escapeHtml(coordDec)})</span>
        <button type="button" class="map-mini-action" id="map-copy-coords" data-copy-coord="${escapeHtml(coordDec)}">Copiar</button>
      </div>
    `
    : '';

  const candidates = Array.isArray(place.candidates) ? place.candidates : [];
  const candidatesHtml = candidates.length
    ? `
      <div class="map-place-section">
        <div class="mpc-cand-header">
          <span class="map-place-sec-label">Identificações alternativas (${candidates.length})</span>
          <button type="button" class="mpc-cand-toggle-btn${isShowingCandidates ? ' is-active' : ''}" id="mpc-toggle-candidates">
            ${isShowingCandidates ? 'Ocultar candidatas' : 'Ver candidatas no mapa'}
          </button>
        </div>
        <div class="mpc-cand-list">
          ${candidates.map((cand, idx) => {
            const cMeta = getConfidenceMeta(cand.confidence);
            const cleanCandName = cleanXmlPlaceLabel(cand.name);
            const cLabel = cleanXmlPlaceLabel(getModifierLabel(cand.modifier, cleanCandName)) || cleanCandName;
            const pctStr = cMeta && cMeta.percent > 0 ? `${cMeta.percent}%` : `#${idx + 2}`;
            return `
              <button type="button" class="mpc-cand-row" data-mpc-cand-idx="${idx}">
                <span>#${idx + 2} ${escapeHtml(cLabel)}</span>
                <span class="mpc-cand-pct">${escapeHtml(pctStr)}</span>
              </button>
            `;
          }).join('')}
        </div>
      </div>
    `
    : '';

  const extNoteHtml = extMeta && extMeta.comment
    ? `
      <div class="map-place-section">
        <span class="map-place-sec-label">Nota histórica (Theographic offline)</span>
        <div class="map-aliases-text">${escapeHtml(extMeta.comment)}</div>
      </div>
    `
    : '';

  const journeysHtml = journeyHits.length
    ? `
      <div class="map-place-section">
        <span class="map-place-sec-label">Rotas bíblicas neste local (${journeyHits.length})</span>
        <div class="map-chips-wrap">
          ${journeyHits.map((hit) => {
            const firstStop = hit.stops[0];
            const stopIndex = (hit.journey.stops || []).indexOf(firstStop);
            const tIdx = journeyStopTargets.length;
            journeyStopTargets.push({
              journeyId: hit.journey.id,
              stopIndex: stopIndex >= 0 ? stopIndex : 0
            });
            const refHint = firstStop && Array.isArray(firstStop.acts) && firstStop.acts[0]
              ? ` (${firstStop.acts[0].label})`
              : '';
            return `
              <button
                type="button"
                class="map-journey-chip"
                style="--mj-color:${escapeHtml(hit.journey.color || '#2561a0')};"
                data-map-open-journey="${tIdx}"
              >&#128506; ${escapeHtml(hit.journey.shortName)}${escapeHtml(refHint)}</button>
            `;
          }).join('')}
        </div>
      </div>
    `
    : '';

  const aerialHtml = aerialPlates.length
    ? `
      <div class="map-place-section">
        <span class="map-place-sec-label">&#9992; Fotos Aéreas Históricas 1917–1925 (${aerialPlates.length})</span>
        <div class="mpc-aerial-strip" id="mpc-aerial-strip">
          ${aerialPlates.map((pl, idx) => `
            <button type="button" class="mpc-aerial-card" data-mpc-aerial-idx="${idx}">
              <div class="mpc-aerial-head">
                <span>&#9992; Prancha ${escapeHtml(pl.plate)}</span>
                <span class="mpc-aerial-saved-pill hidden" data-mpc-aerial-saved="${idx}">Offline ✓</span>
              </div>
              <div class="mpc-aerial-title">${escapeHtml(pl.titlePt)}</div>
              <div class="mpc-aerial-foot">
                <span>Dalman 1925</span>
              </div>
            </button>
          `).join('')}
        </div>
      </div>
    `
    : '';

  const obPhotosHtml = obPhotos.length
    ? `
      <div class="map-place-section">
        <span class="map-place-sec-label">Fotos reais OpenBible / Wikimedia (${obPhotos.length})</span>
        <div class="mpc-ob-photos-strip" id="mpc-ob-photos-strip">
          ${obPhotos.map((ph, idx) => {
            const ep = resolvePhotoEndpoints(ph);
            return `
              <div class="mpc-ob-photo-card" data-mpc-ob-idx="${idx}">
                <img
                  class="mpc-ob-photo-thumb"
                  src="${escapeHtml(ep.thumbUrl || ep.fullUrl)}"
                  alt="${escapeHtml(ph.caption || place.name)}"
                  loading="lazy"
                />
                <div class="mpc-ob-photo-fallback hidden" data-mpc-ob-fallback="1">
                  <span>&#128247; Foto indisponível agora</span>
                  <button type="button" class="mpc-ob-retry-btn" data-mpc-ob-retry="1">Tentar novamente</button>
                </div>
                <div class="mpc-ob-photo-cap" title="${escapeHtml(ph.caption || ph.credit)}">
                  ${escapeHtml(ph.caption || ph.credit || 'Wikimedia Commons')}
                </div>
                <div class="mpc-ob-photo-actions">
                  <button type="button" class="mpc-ob-save-btn" data-mpc-ob-save="1">Salvar offline</button>
                  <button type="button" class="map-mini-action hidden" data-mpc-ob-rm="1" title="Remover do cache">&times;</button>
                </div>
              </div>
            `;
          }).join('')}
        </div>
      </div>
    `
    : '';

  const aliasesHtml = aliases.length
    ? `
      <div class="map-place-section">
        <span class="map-place-sec-label">Também conhecido como</span>
        <div class="map-aliases-text">${escapeHtml(aliases.join(', '))}</div>
      </div>
    `
    : '';

  const filteredVariants = historicalVariants.filter((v) => {
    const rawName = String((v && v.name) || '').trim();
    if (!rawName || isInternalRecordId(rawName)) return false;
    const norm = normalizeAscii(rawName);
    if (!norm || norm === normalizeAscii(place.name) || norm === normalizeAscii(place.nameEn || '')) {
      return false;
    }
    return true;
  });
  const variantsHtml = filteredVariants.length
    ? `
      <div class="map-place-section">
        <span class="map-place-sec-label">Variantes históricas (Linked Places)</span>
        <div class="map-chips-wrap">
          ${filteredVariants.slice(0, 8).map((v) => {
            const meta = [v.lang, v.source].filter(Boolean).join(' • ');
            return `
              <span class="map-variant-chip">
                <span>${escapeHtml(v.name)}</span>
                ${meta ? `<span class="map-variant-meta">${escapeHtml(meta)}</span>` : ''}
              </span>
            `;
          }).join('')}
        </div>
      </div>
    `
    : '';

  const hierarchyBlocks = [];
  if (hierarchy.ancestors.length) {
    const trailItems = [
      `<span class="map-hier-current">${escapeHtml(place.name)}</span>`,
      ...hierarchy.ancestors.map((anc) => {
        const jIdx = registerPlaceJump(anc);
        return `<button type="button" class="map-place-rel-chip" data-map-jump-place="${jIdx}">${escapeHtml(anc.name)}</button>`;
      })
    ];
    hierarchyBlocks.push(`
      <div class="map-place-section">
        <span class="map-place-sec-label">Localização hierárquica (parte de)</span>
        <div class="map-hier-trail">${trailItems.join('<span class="map-hier-sep">&rarr;</span>')}</div>
      </div>
    `);
  }

  if (hierarchy.children.length) {
    const shownChildren = hierarchy.children.slice(0, 12);
    hierarchyBlocks.push(`
      <div class="map-place-section">
        <span class="map-place-sec-label">Locais contidos aqui (${hierarchy.children.length})</span>
        <div class="map-chips-wrap">
          ${shownChildren.map((ch) => {
            const jIdx = registerPlaceJump(ch);
            const cIcon = getFeatureTypeMeta(ch.featureType).icon;
            return `<button type="button" class="map-place-rel-chip" data-map-jump-place="${jIdx}">${escapeHtml(cIcon)} ${escapeHtml(ch.name)}</button>`;
          }).join('')}
        </div>
      </div>
    `);
  }

  if (hierarchy.nearby.length) {
    hierarchyBlocks.push(`
      <div class="map-place-section">
        <span class="map-place-sec-label">Locais próximos (${hierarchy.nearby.length})</span>
        <div class="map-chips-wrap">
          ${hierarchy.nearby.slice(0, 8).map((np) => {
            const jIdx = registerPlaceJump(np);
            const nIcon = getFeatureTypeMeta(np.featureType).icon;
            return `<button type="button" class="map-place-rel-chip" data-map-jump-place="${jIdx}">${escapeHtml(nIcon)} ${escapeHtml(np.name)}</button>`;
          }).join('')}
        </div>
      </div>
    `);
  }

  let eventsSectionHtml = '';
  let peopleSectionHtml = '';

  if (relations && relations.loading) {
    eventsSectionHtml = `
      <div class="map-place-section">
        <span class="map-place-sec-label">Eventos e pessoas neste local</span>
        <div class="map-place-loading">Carregando vínculos históricos...</div>
      </div>
    `;
  } else if (relations) {
    const evList = Array.isArray(relations.events) ? relations.events : [];
    if (evList.length) {
      const shownEvs = showAllEvents ? evList : evList.slice(0, INITIAL_EVENTS_PREVIEW);
      const extraEvs = Math.max(0, evList.length - shownEvs.length);
      eventsSectionHtml = `
        <div class="map-place-section">
          <span class="map-place-sec-label">Eventos ocorridos aqui (${relations.totalEvents || evList.length})</span>
          <div class="map-linked-list">
            ${shownEvs.map((ev) => {
              const metaBits = [ev.yearLabel, ev.firstRangeLabel].filter(Boolean).join(' • ');
              return `
                <button type="button" class="map-linked-event" data-map-open-event="${ev.id}">
                  <span class="map-linked-ev-left">
                    <span class="map-linked-ev-dot" style="background:${escapeHtml(ev.eraColor || '#2561a0')};"></span>
                    <span class="map-linked-ev-text">
                      <span class="map-linked-ev-title">${escapeHtml(ev.title)}</span>
                      ${metaBits ? `<span class="map-linked-ev-meta">${escapeHtml(metaBits)}</span>` : ''}
                    </span>
                  </span>
                  <span style="color:var(--map-muted);">&rsaquo;</span>
                </button>
              `;
            }).join('')}
            ${extraEvs > 0
              ? `<button type="button" class="map-mini-action" id="map-more-events">Mostrar mais eventos (+${extraEvs})</button>`
              : ''}
          </div>
        </div>
      `;
    }

    const bornList = Array.isArray(relations.born) ? relations.born : [];
    const diedList = Array.isArray(relations.died) ? relations.died : [];
    const peopleBlocks = [];
    if (bornList.length) {
      const shownBorn = showAllPeople ? bornList : bornList.slice(0, INITIAL_PEOPLE_PREVIEW);
      const extraBorn = Math.max(0, bornList.length - shownBorn.length);
      peopleBlocks.push(`
        <div class="map-place-section">
          <span class="map-place-sec-label">Nascidos aqui (${relations.totalBorn || bornList.length})</span>
          <div class="map-chips-wrap">
            ${shownBorn.map((p) => `
              <button type="button" class="map-person-chip map-person-chip--born" data-map-open-person="${p.id}">
                <span>${escapeHtml(p.name)}</span>
                ${p.lifespanLabel ? `<span class="map-person-chip-sub">• ${escapeHtml(p.lifespanLabel)}</span>` : ''}
              </button>
            `).join('')}
            ${extraBorn > 0
              ? `<button type="button" class="map-mini-action" data-map-more-people="1">+${extraBorn}</button>`
              : ''}
          </div>
        </div>
      `);
    }
    if (diedList.length) {
      const shownDied = showAllPeople ? diedList : diedList.slice(0, INITIAL_PEOPLE_PREVIEW);
      const extraDied = Math.max(0, diedList.length - shownDied.length);
      peopleBlocks.push(`
        <div class="map-place-section">
          <span class="map-place-sec-label">Falecidos aqui (${relations.totalDied || diedList.length})</span>
          <div class="map-chips-wrap">
            ${shownDied.map((p) => `
              <button type="button" class="map-person-chip map-person-chip--died" data-map-open-person="${p.id}">
                <span>${escapeHtml(p.name)}</span>
                ${p.lifespanLabel ? `<span class="map-person-chip-sub">• ${escapeHtml(p.lifespanLabel)}</span>` : ''}
              </button>
            `).join('')}
            ${extraDied > 0
              ? `<button type="button" class="map-mini-action" data-map-more-people="1">+${extraDied}</button>`
              : ''}
          </div>
        </div>
      `);
    }
    peopleSectionHtml = peopleBlocks.join('');
  }

  const extLinksHtml = extLinks.length
    ? `
      <div class="map-place-section">
        <span class="map-place-sec-label">Gazetteers externos (online)</span>
        <div class="map-chips-wrap">
          ${extLinks.map((lnk) => (
            `<a class="map-ext-link" href="${escapeHtml(lnk.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(lnk.label)} &#8599;</a>`
          )).join('')}
        </div>
      </div>
    `
    : '';

  const localPhotosBtnHtml = photoModulesCount > 0
    ? `<div class="map-place-section"><button type="button" class="primary-btn" id="map-info-open-photos">&#128247; Ver fotos locais${localPhotoCount > 0 ? ` (${localPhotoCount})` : ''}</button></div>`
    : '';

  cardEl.classList.remove('hidden');
  cardEl.innerHTML = `
    <div class="map-info-card-head">
      ${headingHtml}
      <button type="button" class="map-ctrl-btn" id="map-info-close">&times;</button>
    </div>
    ${badgesHtml}
    <div style="font-size:13px;line-height:1.45;">${escapeHtml(place.info || 'Localização bíblica cadastrada no atlas.')}</div>
    ${modernSiteHtml}
    ${coordRowHtml}
    ${candidatesHtml}
    ${extNoteHtml}
    ${journeysHtml}
    ${aerialHtml}
    ${obPhotosHtml}
    ${aliasesHtml}
    ${variantsHtml}
    ${hierarchyBlocks.join('')}
    ${eventsSectionHtml}
    ${peopleSectionHtml}
    ${extLinksHtml}
    ${localPhotosBtnHtml}
  `;

  cardEl.querySelector('#map-info-close')?.addEventListener('click', onClose);

  cardEl.querySelector('#map-copy-coords')?.addEventListener('click', async (ev) => {
    const val = ev.currentTarget.getAttribute('data-copy-coord') || '';
    const ok = await copyTextToClipboard(val);
    eventBus.emit(EVENTS.TOAST, ok ? `Coordenadas copiadas: ${val}` : val);
  });

  cardEl.querySelector('#mpc-toggle-candidates')?.addEventListener('click', () => {
    onToggleCandidates(place);
  });

  cardEl.querySelectorAll('[data-mpc-cand-idx]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.getAttribute('data-mpc-cand-idx'));
      const cand = candidates[idx];
      if (!cand) return;
      if (!isShowingCandidates) {
        onToggleCandidates(place);
      }
      onPanToCoords(cand.lat, cand.lng, 10);
    });
  });

  cardEl.querySelectorAll('[data-map-open-journey]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.getAttribute('data-map-open-journey'));
      const target = journeyStopTargets[idx];
      if (target) onOpenJourneyStop(target.journeyId, target.stopIndex);
    });
  });

  cardEl.querySelectorAll('[data-mpc-aerial-idx]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.getAttribute('data-mpc-aerial-idx'));
      const plate = aerialPlates[idx];
      if (!plate) return;
      if (typeof onOpenAerialPlate === 'function') {
        onOpenAerialPlate(plate.id, place);
      } else {
        onOpenLocalPhotos();
      }
    });
  });

  cardEl.querySelectorAll('[data-map-jump-place]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.getAttribute('data-map-jump-place'));
      const target = placeJumpTargets[idx];
      if (target) onJumpPlace(target);
    });
  });

  cardEl.querySelectorAll('[data-map-open-event]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const eventId = Number(btn.getAttribute('data-map-open-event')) || 0;
      if (eventId && typeof onOpenEvent === 'function') onOpenEvent(eventId);
    });
  });

  cardEl.querySelectorAll('[data-map-open-person]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const personId = Number(btn.getAttribute('data-map-open-person')) || 0;
      if (personId && typeof onOpenPerson === 'function') onOpenPerson(personId);
    });
  });

  cardEl.querySelector('#map-more-events')?.addEventListener('click', onShowMoreEvents);
  cardEl.querySelectorAll('[data-map-more-people]').forEach((btn) => {
    btn.addEventListener('click', onShowMorePeople);
  });
  cardEl.querySelector('#map-info-open-photos')?.addEventListener('click', onOpenLocalPhotos);

  const aerialStrip = cardEl.querySelector('#mpc-aerial-strip');
  if (aerialStrip && aerialPlates.length) {
    hydrateAerialPlateBadges(aerialStrip, aerialPlates, seq);
  }

  const obStrip = cardEl.querySelector('#mpc-ob-photos-strip');
  if (obStrip && obPhotos.length) {
    hydrateOpenBiblePhotoCards(obStrip, obPhotos, place.name, seq);
  }
}

/**
 * Aba dedicada "Google Cloud" de Configurações.
 * Reúne em um único lugar organizado:
 * - Autenticação OAuth 2.0 via Conta de Serviço (.json)
 * - Leitura em Voz Alta (Google Cloud Text-to-Speech — 4M/1M grátis/mês, 0 requisições Gemini)
 * - Franquias Gratuitas Mensais dos 7 serviços Google (trava 95% = R$ 0,00)
 * - Chave opcional para Google Maps, YouTube e Google Books
 * - Guia passo a passo completo em português com links diretos do Google Cloud Console
 */

import { eventBus, EVENTS } from '../core/events.js';
import { getGeminiConfig } from '../ai/gemini-config.js';
import {
  getCloudTtsConfig,
  updateCloudTtsConfig,
  getCloudTtsStatusSnapshot,
  resetCloudTtsMonthlyPause,
  testCloudTtsConnection
} from '../ai/cloud-tts-client.js';
import {
  checkGoogleCloudServiceQuota,
  getGoogleCloudConfig,
  getGoogleCloudStatusSummary,
  googleResourceApiKeyMeta,
  hasGoogleResourceApiKey,
  recordGoogleCloudServiceUsage,
  removeGoogleCloudServiceAccount,
  resolveGoogleResourceApiKey,
  saveGoogleCloudServiceAccount,
  testGoogleCloudServiceAccount,
  updateGoogleCloudConfig
} from '../ai/google-cloud-auth.js';
import { fetchGoogleMapsRestJson } from '../ai/google-maps-rest.js';
import { claimMenu, registerMenuCloser, markMenuPanelNested } from './menu-coordinator.js';

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

const API_ENABLE_LINKS = Object.freeze([
  { label: 'Maps JavaScript API (mapa interativo Google — 10.000 grátis/mês)', id: 'maps-backend.googleapis.com' },
  { label: 'Places API (lugares atuais próximos — 10.000 grátis/mês)', id: 'places-backend.googleapis.com' },
  { label: 'Directions API (rota e distância entre pinos — 10.000 grátis/mês)', id: 'directions-backend.googleapis.com' },
  { label: 'Geocoding API (endereço moderno do local — 10.000 grátis/mês)', id: 'geocoding-backend.googleapis.com' },
  { label: 'Cloud Text-to-Speech API (4M WaveNet/Std + 1M Neural2/Chirp3 grátis/mês)', id: 'texttospeech.googleapis.com' },
  { label: 'Cloud Speech-to-Text API (60 min/mês grátis — Ditado e Áudio)', id: 'speech.googleapis.com' },
  { label: 'Cloud Translation API (500.000 car./mês grátis — Tradução rápida)', id: 'translate.googleapis.com' },
  { label: 'Cloud Vision API (1.000 páginas/mês grátis — OCR livros e fotos)', id: 'vision.googleapis.com' },
  { label: 'Cloud Natural Language API (5.000 unid./mês grátis — Etiquetas)', id: 'language.googleapis.com' },
  { label: 'Maps Static API (Satélite HD no cartão do local — 10.000 grátis/mês)', id: 'static-maps-backend.googleapis.com' },
  { label: 'Street View Static API (Panoramas 360° — 10.000 grátis/mês)', id: 'street-view-image-backend.googleapis.com' },
  { label: 'Elevation API (Perfil de relevo real das rotas — 10.000 grátis/mês)', id: 'elevation-backend.googleapis.com' },
  { label: 'YouTube Data API v3 (Vídeos e documentários — 100% gratuito)', id: 'youtube.googleapis.com' },
  { label: 'Books API (Capas e metadados da Biblioteca — 100% gratuito)', id: 'books.googleapis.com' }
]);

// Chave própria por recurso (opcional): uma chave restrita a uma API não serve
// para outra. Campo vazio = chave geral -> chave Pro (reserva); campo
// preenchido = só aquele recurso usa aquela chave.
const RESOURCE_KEY_GROUPS = Object.freeze([
  { id: 'mapas', title: 'Mapas', resourceIds: ['mapsJs', 'places', 'directions', 'geocoding', 'mapsStatic', 'streetView', 'elevation'] },
  { id: 'voz-texto', title: 'Voz e texto', resourceIds: ['vision', 'translation', 'naturalLanguage', 'stt', 'tts'] },
  { id: 'videos-livros', title: 'Vídeos e livros', resourceIds: ['youtube', 'books'] }
]);

function resourceKeySourceLabel(source) {
  if (source === 'resource_key') return 'chave específica deste recurso';
  if (source === 'gcloud_key') return 'chave geral (reserva)';
  if (source === 'pro') return 'chave Pro (reserva)';
  if (source === 'free') return 'chave Free (reserva)';
  return '';
}

// Nunca deixar o valor da chave vazar para mensagem/log.
function sanitizeKeyTestDetail(text, apiKey) {
  let out = String(text || '');
  if (apiKey) out = out.split(apiKey).join('(chave oculta)');
  return out.replace(/([?&]key=)[^&\s"']+/gi, '$1(chave oculta)').slice(0, 300);
}

async function fetchKeyTest(url, options = {}) {
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), 15000) : null;
  try {
    return await fetch(url, { ...options, signal: controller ? controller.signal : undefined });
  } finally {
    if (timer) clearTimeout(timer);
  }
}

// Teste leve por recurso: 1 chamada mínima real ao endpoint do recurso com a
// chave resolvida (específica > geral > Pro), conferindo a franquia antes e
// registrando o consumo local quando a chamada é aceita. Maps JavaScript e
// Speech-to-Text não têm teste leve seguro/barato: conferem só a resolução.
async function testGoogleResourceApiKey(meta) {
  const resolved = resolveGoogleResourceApiKey(meta.id, { allowFreeFallback: meta.id === 'youtube' });
  const apiKey = resolved.apiKey;
  if (!apiKey) {
    return {
      ok: false,
      message: `Erro: sem chave para testar ${meta.label}. Preencha a chave específica deste recurso, a chave geral ou a chave Pro.`
    };
  }
  const sourceTxt = resourceKeySourceLabel(resolved.source);

  if (meta.id === 'mapsJs' || meta.id === 'stt') {
    const orient = meta.id === 'mapsJs'
      ? 'Para conferir de verdade, ative a Maps JavaScript API no projeto da chave e abra uma camada Google no mapa (o carregamento conta na franquia de Mapas).'
      : 'Para conferir de verdade, ative a Cloud Speech-to-Text API no projeto da chave e use o ditado por voz (o áudio conta na franquia de Voz para Texto).';
    return {
      ok: true,
      message: `${meta.label}: chave resolvida (${sourceTxt}), sem chamada de teste — este recurso não tem teste leve seguro. Resolução não prova aceitação pelo Google. ${orient}`
    };
  }

  const units = meta.id === 'translation' ? 3 : 1;
  if (meta.quotaService) {
    const quota = checkGoogleCloudServiceQuota(meta.quotaService, units);
    // NO_SERVICE_ACCOUNT/NO_API_KEY olham a Conta de Serviço ou outro recurso;
    // aqui já há chave resolvida para ESTE recurso, então não bloqueiam o teste.
    if (!quota.allowed && quota.code !== 'NO_SERVICE_ACCOUNT' && quota.code !== 'NO_API_KEY') {
      return { ok: false, message: `Erro: teste de ${meta.label} não feito. ${quota.reason}` };
    }
  }

  const keyParam = encodeURIComponent(apiKey);
  const jsonHeaders = { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey };
  let resp;
  let preloadedJson = null;
  let ok = false;
  let detail = '';
  // Web services REST do Maps (Places/Directions/Elevation sem CORS para a
  // WebView): testar pelo MESMO caminho nativo sem CORS do uso real, senão
  // o teste condena por CORS uma chave válida ("falha de rede" com internet
  // funcionando, como o Fabio viu). Recusa volta no JSON e nomeia o recurso.
  const mapsRestTestUrls = {
    places: `https://maps.googleapis.com/maps/api/place/nearbysearch/json?location=31.7683,35.2137&radius=500&key=${keyParam}`,
    directions: `https://maps.googleapis.com/maps/api/directions/json?origin=Jerusalem&destination=Bethlehem&key=${keyParam}`,
    geocoding: `https://maps.googleapis.com/maps/api/geocode/json?address=Jerusalem&key=${keyParam}`,
    elevation: `https://maps.googleapis.com/maps/api/elevation/json?locations=31.7683,35.2137&key=${keyParam}`,
    streetView: `https://maps.googleapis.com/maps/api/streetview/metadata?location=31.7767,35.2345&source=outdoor&key=${keyParam}`
  };
  try {
    if (mapsRestTestUrls[meta.id]) {
      const result = await fetchGoogleMapsRestJson(mapsRestTestUrls[meta.id], { timeoutMs: 15000 });
      preloadedJson = result.json;
      resp = { ok: result.httpStatus >= 200 && result.httpStatus < 300, status: result.httpStatus };
    } else if (meta.id === 'mapsStatic') {
      resp = await fetchKeyTest(`https://maps.googleapis.com/maps/api/staticmap?center=Jerusalem&zoom=10&size=16x16&maptype=roadmap&key=${keyParam}`);
      const type = resp.headers && resp.headers.get ? String(resp.headers.get('content-type') || '') : '';
      ok = resp.ok && type.startsWith('image/');
      detail = ok ? '' : `HTTP ${resp.status}`;
    } else if (meta.id === 'vision') {
      resp = await fetchKeyTest('https://vision.googleapis.com/v1/images:annotate', {
        method: 'POST',
        headers: jsonHeaders,
        body: JSON.stringify({
          requests: [{
            // PNG transparente de 1x1: chamada mínima, sem conteúdo do usuário.
            image: { content: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8Xw8AAwMCAO+ip1sAAAAASUVORK5CYII=' },
            features: [{ type: 'TEXT_DETECTION', maxResults: 1 }]
          }]
        })
      });
    } else if (meta.id === 'translation') {
      resp = await fetchKeyTest('https://translation.googleapis.com/language/translate/v2', {
        method: 'POST',
        headers: jsonHeaders,
        body: JSON.stringify({ q: 'paz', target: 'en', format: 'text' })
      });
    } else if (meta.id === 'naturalLanguage') {
      resp = await fetchKeyTest('https://language.googleapis.com/v1/documents:analyzeEntities', {
        method: 'POST',
        headers: jsonHeaders,
        body: JSON.stringify({
          document: { type: 'PLAIN_TEXT', content: 'Jerusalém' },
          encodingType: 'UTF8'
        })
      });
    } else if (meta.id === 'tts') {
      resp = await fetchKeyTest('https://texttospeech.googleapis.com/v1/text:synthesize', {
        method: 'POST',
        headers: jsonHeaders,
        body: JSON.stringify({
          input: { text: 'paz' },
          voice: { languageCode: 'pt-BR' },
          audioConfig: { audioEncoding: 'MP3' }
        })
      });
    } else if (meta.id === 'youtube') {
      resp = await fetchKeyTest(`https://www.googleapis.com/youtube/v3/videos?part=id&chart=mostPopular&maxResults=1&key=${keyParam}`);
    } else if (meta.id === 'books') {
      resp = await fetchKeyTest(`https://www.googleapis.com/books/v1/volumes?q=Biblia&maxResults=1&key=${keyParam}`);
    } else {
      return { ok: false, message: `Erro: teste não disponível para ${meta.label}.` };
    }

    if (meta.id !== 'mapsStatic') {
      const json = preloadedJson || await resp.json().catch(() => null);
      if (json && typeof json.status === 'string') {
        // Web services do Maps: OK/ZERO_RESULTS = chave aceita.
        ok = json.status === 'OK' || json.status === 'ZERO_RESULTS';
        detail = ok ? '' : (json.error_message || json.status);
      } else if (meta.id === 'vision') {
        const first = json && Array.isArray(json.responses) ? json.responses[0] : null;
        ok = resp.ok && !(first && first.error);
        detail = ok ? '' : ((first && first.error && first.error.message) || (json && json.error && json.error.message) || `HTTP ${resp.status}`);
      } else if (meta.id === 'tts') {
        ok = resp.ok && Boolean(json && json.audioContent);
        detail = ok ? '' : ((json && json.error && json.error.message) || `HTTP ${resp.status}`);
      } else {
        ok = resp.ok;
        detail = ok ? '' : ((json && json.error && json.error.message) || `HTTP ${resp.status}`);
      }
    }
  } catch (err) {
    // Transporte não é recusa de chave: recusa volta no JSON e cai na
    // mensagem abaixo nomeando o recurso e a API a ativar.
    const timedOut = err && (err.code === 'TIMEOUT' || err.name === 'AbortError');
    return {
      ok: false,
      message: timedOut
        ? `Erro: tempo esgotado ao testar ${meta.label} (${sourceTxt}). Verifique a conexão e tente de novo — isso não é recusa da chave.`
        : `Erro: falha de rede ao testar ${meta.label} (${sourceTxt}). Verifique a conexão e tente de novo — isso não é recusa da chave.`
    };
  }

  if (!ok) {
    const cleanDetail = sanitizeKeyTestDetail(detail, apiKey);
    return {
      ok: false,
      message: `Erro: ${meta.label} recusou a chave (${sourceTxt})${cleanDetail ? `: ${cleanDetail}` : ''}. Confira se a API ${meta.apiId} está ativada no projeto dessa chave e se a restrição da chave inclui esta API — chave restrita a uma API não serve para outra.`
    };
  }

  if (meta.quotaService) {
    recordGoogleCloudServiceUsage(meta.quotaService, units);
  }
  return {
    ok: true,
    message: meta.quotaService
      ? `${meta.label}: chave aceita (${sourceTxt}). Teste mínimo registrado na franquia local.`
      : `${meta.label}: chave aceita (${sourceTxt}). Teste mínimo de 3 caracteres.`
  };
}

export function createGoogleCloudSettingsTab({ modal, isModalOpen, isTabActive }) {
  let saStatusMsg = '';
  let ttsTestMsg = '';
  let testingOAuth = false;
  let testingTts = false;
  let showGuide = false;
  let showPaste = false;
  let showPublicKeyPlain = false;
  // Opção A (Fabio, 2026-12-18): grupos recolhíveis, um aberto por vez;
  // estado preservado em redesenho.
  let openGroup = ''; // nasce tudo fechado (Fabio, 18/12/2026)
  let selectedResourceId = '';
  let gcMenuPanel = null;

  function closeGcMenu() {
    if (gcMenuPanel) { gcMenuPanel.remove(); gcMenuPanel = null; }
  }
  registerMenuCloser('settings-gcloud', closeGcMenu, () => gcMenuPanel);

  // Menu ⋮ aninhado na folha: um por vez (coordenador), toque fora fecha,
  // sem fechar Configurações — mesmo padrão da aba Fontes.
  function openGcMenu(anchor, items) {
    const wasOpen = Boolean(gcMenuPanel);
    closeGcMenu();
    if (wasOpen && anchor.dataset.gcMenuOpen === '1') {
      anchor.dataset.gcMenuOpen = '';
      return;
    }
    claimMenu('settings-gcloud', anchor);
    const panel = document.createElement('div');
    panel.setAttribute('role', 'menu');
    panel.style.cssText = 'position:fixed;z-index:10000;min-width:220px;max-width:min(320px,90vw);'
      + 'background:var(--bg-app);border:1px solid var(--border);border-radius:12px;'
      + 'box-shadow:0 12px 32px rgba(0,0,0,.22);padding:6px;';
    items.forEach((item) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.textContent = item.label;
      btn.disabled = Boolean(item.disabled);
      btn.style.cssText = 'display:block;width:100%;text-align:left;background:none;border:none;'
        + 'padding:11px 12px;border-radius:8px;font-size:14.5px;cursor:pointer;'
        + `color:${item.danger ? '#dc2626' : 'var(--text-main)'};`;
      btn.addEventListener('click', () => {
        closeGcMenu();
        anchor.dataset.gcMenuOpen = '';
        if (item.action) item.action();
      });
      panel.appendChild(btn);
    });
    document.body.appendChild(panel);
    markMenuPanelNested(panel, anchor);
    const rect = anchor.getBoundingClientRect();
    const pw = panel.offsetWidth;
    const ph = panel.offsetHeight;
    panel.style.left = `${Math.max(8, Math.min(rect.right - pw, window.innerWidth - pw - 8))}px`;
    panel.style.top = `${rect.bottom + ph + 8 > window.innerHeight
      ? Math.max(8, rect.top - ph - 6) : rect.bottom + 6}px`;
    gcMenuPanel = panel;
    anchor.dataset.gcMenuOpen = '1';
  }
  const resourceTestMsg = {};
  let testingResourceId = '';
  // Texto digitado e ainda não salvo sobrevive às re-renderizações da aba.
  const keyDrafts = {};
  const skipHarvestOnce = new Set();

  function harvestKeyDrafts() {
    const pub = modal.body.querySelector('#cfg-gc-pub-key');
    if (pub && !skipHarvestOnce.delete('__general')) keyDrafts.__general = pub.value;
    modal.body.querySelectorAll('[data-gc-res-input]').forEach((inp) => {
      const id = inp.getAttribute('data-gc-res-input');
      if (!skipHarvestOnce.delete(id)) keyDrafts[id] = inp.value;
    });
  }

  function renderResourceKeyField(meta, gcfg) {
    const hasSpecific = hasGoogleResourceApiKey(meta.id);
    const resolved = resolveGoogleResourceApiKey(meta.id, { allowFreeFallback: meta.id === 'youtube' });
    const statusTxt = hasSpecific
      ? 'Chave específica salva: só este recurso usa esta chave.'
      : (resolved.apiKey
        ? `Sem chave específica: usando a ${resourceKeySourceLabel(resolved.source)}.`
        : 'Sem chave específica e sem reserva: preencha este campo, a chave geral ou a chave Pro.');
    const draft = Object.prototype.hasOwnProperty.call(keyDrafts, meta.id)
      ? keyDrafts[meta.id]
      : (gcfg.resourceApiKeys[meta.id] || '');
    const msg = resourceTestMsg[meta.id] || '';
    return `
      <div style="padding:8px 0;border-top:1px solid var(--border);">
        <div style="font-size:12.6px;font-weight:700;">${escapeHtml(meta.label)}</div>
        <div class="row-sub" style="margin:2px 0 6px;">
          ${escapeHtml(statusTxt)}
          API a ativar no projeto da chave:
          <a href="https://console.cloud.google.com/apis/library/${escapeHtml(meta.apiId)}" target="_blank" rel="noopener noreferrer" style="color:var(--accent);font-weight:600;">${escapeHtml(meta.apiId)} ↗</a>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
          <input
            type="password"
            data-gc-res-input="${escapeHtml(meta.id)}"
            class="cfg-input"
            value="${escapeHtml(draft)}"
            placeholder="Opcional: AIza... (vazio usa geral/Pro)"
            autocomplete="off"
            spellcheck="false"
            aria-label="Chave de API de ${escapeHtml(meta.label)}"
            style="flex:1;min-width:180px;"
          />
          <button type="button" class="secondary-btn" data-gc-res-eye="${escapeHtml(meta.id)}">Mostrar</button>
          <button type="button" class="primary-btn" data-gc-res-save="${escapeHtml(meta.id)}">Salvar</button>
          ${hasSpecific ? `<button type="button" class="danger-btn" data-gc-res-remove="${escapeHtml(meta.id)}">Remover</button>` : ''}
          <button type="button" class="secondary-btn" data-gc-res-test="${escapeHtml(meta.id)}" ${testingResourceId ? 'disabled' : ''}>
            ${testingResourceId === meta.id ? 'Testando...' : 'Testar'}
          </button>
        </div>
        ${msg ? `
          <div style="margin-top:6px;font-size:12.5px;font-weight:600;line-height:1.45;word-break:break-word;color:${msg.startsWith('Erro') ? '#c62828' : 'var(--accent)'};">
            ${escapeHtml(msg)}
          </div>
        ` : ''}
      </div>
    `;
  }

  function render() {
    harvestKeyDrafts();
    const gemCfg = getGeminiConfig();
    const gcfg = getGoogleCloudConfig();
    const summary = getGoogleCloudStatusSummary();
    const ttsCfg = getCloudTtsConfig();
    const ttsStatus = getCloudTtsStatusSnapshot();

    // Opção A (Fabio, 2026-12-18): alerta de franquia cheia no topo e
    // grupos recolhíveis, um aberto por vez, igual à aba Fontes.
    const monthNames = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho',
      'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
    const monthIdx = Number(String(summary.month || '').slice(5, 7)) - 1;
    const monthName = monthNames[monthIdx] || summary.month;
    const fullServices = summary.items.filter((it) => it.pct >= 95);
    const alertHtml = fullServices.length ? `
      <div role="alert" style="border:1px solid #f59e0b;background:#fffbeb;color:#92400e;
        border-radius:12px;padding:13px 16px;margin-bottom:10px;font-weight:600;font-size:14px;">
        ${fullServices.map((it) => `${escapeHtml(String(it.label).split(' (')[0])} em ${it.pct}% da franquia de ${escapeHtml(monthName)}`).join('<br/>')}
      </div>` : '';

    const groupHtml = (id, title, summaryLabel, bodyHtml) => {
      const open = openGroup === id;
      return `
      <div style="border:1px solid var(--border);border-radius:14px;margin-bottom:10px;overflow:hidden;
        ${open ? 'background:var(--bg-soft);border-left:4px solid var(--accent);' : 'background:var(--bg-app);'}">
        <button type="button" data-gc-group="${id}" aria-expanded="${open}"
          style="display:flex;align-items:center;gap:10px;width:100%;background:none;border:none;cursor:pointer;
          padding:16px;text-align:left;">
          <span style="flex:1;font-weight:800;letter-spacing:.02em;font-size:14.5px;
            color:${open ? 'var(--accent)' : 'var(--text-main)'};">${title}</span>
          <span class="row-sub" style="font-size:13.5px;">${summaryLabel}</span>
          <span style="color:var(--text-muted);font-size:15px;">${open ? '&#8743;' : '&#8744;'}</span>
        </button>
        ${open ? `<div style="padding:0 16px 14px;">${bodyHtml}</div>` : ''}
      </div>`;
    };
    const dotsBtn = (attrs, label) => `<button type="button" ${attrs} aria-label="${label}"
      style="border:none;background:none;box-shadow:none;padding:6px 10px;font-size:18px;line-height:1;color:var(--text-muted);cursor:pointer;">&#8942;</button>`;

    // ---- Conta Google Cloud ----
    const contaBody = `
        <div style="display:flex;align-items:flex-start;gap:8px;">
          <p class="row-sub" style="margin:0 0 10px;flex:1;">
            Um único arquivo <strong>Conta de Serviço (.json)</strong> do Projeto A libera o <strong>Google Cloud Text-to-Speech</strong>, <strong>Voz para Texto</strong>, <strong>Tradução Rápida</strong>, <strong>OCR Vision</strong> e <strong>Etiquetas</strong> usando as franquias mensais gratuitas — sem gastar requisições do Gemini.
          </p>
          ${dotsBtn('id="cfg-gc-conta-menu"', 'Opções da conta Google Cloud')}
        </div>
        <div class="cfg-status-banner ${summary.hasServiceAccount ? 'is-ok' : 'is-warn'}" style="margin-bottom:10px;">
          <div>
            <strong>Status OAuth 2.0:</strong>
            <span style="font-weight:700;color:${summary.hasServiceAccount ? '#15803d' : '#b45309'};">
              ${summary.hasServiceAccount ? 'Conta de Serviço conectada' : 'Conta de Serviço não importada'}
            </span>
          </div>
          ${summary.hasServiceAccount ? `
            <div class="row-sub" style="margin-top:2px;word-break:break-all;">
              Projeto: <strong>${escapeHtml(summary.serviceAccountProjectId || '—')}</strong> • ${escapeHtml(summary.serviceAccountEmail)}
            </div>
          ` : ''}
        </div>
        <input type="file" id="cfg-gc-sa-file" accept=".json,application/json" style="display:none;" />
        ${showPaste ? `
          <div style="margin-bottom:6px;display:flex;flex-direction:column;gap:6px;">
            <textarea
              id="cfg-gc-sa-paste"
              class="map-text-input"
              rows="4"
              placeholder='Cole aqui o JSON completo da Conta de Serviço ({ "type": "service_account", "project_id": "...", "private_key": "...", "client_email": "..." })'
              style="width:100%;font-family:monospace;font-size:11.5px;min-height:86px;flex:none;"
            ></textarea>
            <div>
              <button type="button" class="secondary-btn" id="cfg-gc-sa-save-paste">Salvar JSON colado</button>
            </div>
          </div>
        ` : ''}
        ${saStatusMsg ? `
          <div style="margin-top:6px;font-size:12.5px;font-weight:600;line-height:1.45;word-break:break-word;color:${saStatusMsg.startsWith('Erro') ? '#c62828' : 'var(--accent)'};">
            ${escapeHtml(saStatusMsg)}
          </div>
        ` : ''}
        ${showGuide ? `
          <div style="margin-top:12px;padding:12px 14px;border-radius:10px;border:1px solid var(--border);background:var(--bg-app);font-size:12.5px;line-height:1.55;">
            <div style="font-size:13.6px;font-weight:700;margin-bottom:8px;">Passo a Passo: Configuração no Google Cloud (1 vez só)</div>

            <div style="margin-bottom:9px;">
              <strong>1. Abra seu Projeto A no Google Cloud Console</strong><br/>
              Acesse <a href="https://console.cloud.google.com/" target="_blank" rel="noopener noreferrer" style="color:var(--accent);font-weight:600;">console.cloud.google.com ↗</a> e selecione o projeto vinculado à sua conta Google AI Pro.
            </div>

            <div style="margin-bottom:9px;">
              <strong>2. Ative as APIs gratuitas (clique e toque em "Ativar")</strong>
              <ul style="margin:5px 0 0 18px;padding:0;display:flex;flex-direction:column;gap:4px;">
                ${API_ENABLE_LINKS.map((api) => `
                  <li>
                    <a href="https://console.cloud.google.com/apis/library/${api.id}" target="_blank" rel="noopener noreferrer" style="color:var(--accent);font-weight:600;">
                      ${escapeHtml(api.label)} ↗
                    </a>
                  </li>
                `).join('')}
              </ul>
            </div>

            <div style="margin-bottom:9px;">
              <strong>3. Crie a Conta de Serviço e baixe o JSON</strong><br/>
              Em <a href="https://console.cloud.google.com/iam-admin/serviceaccounts" target="_blank" rel="noopener noreferrer" style="color:var(--accent);font-weight:600;">IAM → Contas de serviço ↗</a>, crie <code>biblia-estudo-app</code> com papel <strong>Editor</strong>, abra a aba <strong>Chaves → Adicionar chave → JSON</strong> e importe o arquivo pelo menu de opções acima.
            </div>

            <div style="margin-bottom:9px;">
              <strong>4. Alerta de orçamento (R$ 0 extra)</strong><br/>
              Crie um alerta em <a href="https://console.cloud.google.com/billing/budgets" target="_blank" rel="noopener noreferrer" style="color:var(--accent);font-weight:600;">Faturamento → Orçamentos ↗</a>. O próprio app já trava cada serviço em <strong>95% da franquia gratuita</strong>.
            </div>

            <div>
              <strong>5. Chave por recurso (opcional, recomendado se o Maps for recusado)</strong><br/>
              Em <a href="https://console.cloud.google.com/apis/credentials" target="_blank" rel="noopener noreferrer" style="color:var(--accent);font-weight:600;">APIs e serviços → Credenciais ↗</a>, você pode criar uma chave para cada recurso, restrita só à API dele (por exemplo, uma só para Maps JavaScript, outra só para Places). Cole cada uma no campo do recurso em <strong>Chaves de API</strong>, no grupo abaixo: toque no menu de três pontos do grupo (Mapas, Voz e texto ou Vídeos e livros) e escolha o recurso. Campo vazio continua usando a chave geral e, sem ela, a chave Pro. Lembre: a API precisa estar <strong>ativada no mesmo projeto da chave</strong> (passo 2) — chave restrita a uma API não serve para outra.
            </div>
          </div>
        ` : ''}`;

    // ---- Leitura em Voz Alta ----
    const vozBody = `
        <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:6px;">
          <div class="row-title" style="font-size:14px;">Google Cloud Text-to-Speech</div>
          <label style="display:inline-flex;align-items:center;gap:8px;font-size:12.6px;font-weight:600;cursor:pointer;">
            <span>${ttsCfg.enabled ? 'Ativo' : 'Desativado'}</span>
            <input type="checkbox" class="cfg-switch" id="cfg-tts-cloud-enabled" ${ttsCfg.enabled ? 'checked' : ''} />
          </label>
        </div>
        <p class="row-sub" style="margin:0 0 10px;">
          Franquia mensal gratuita: <strong>4M caracteres (Standard e WaveNet)</strong> e <strong>1M (Neural2 e Chirp 3 HD)</strong>, sem gastar do Gemini. Se atingir o limite ou ficar offline, alterna para a <strong>voz local do Android</strong>.
        </p>
        <div class="cfg-status-banner ${ttsStatus.availableNow ? 'is-ok' : 'is-warn'}" style="margin-bottom:10px;">
          <div>
            <strong>Status:</strong>
            <span style="color:${ttsStatus.availableNow ? '#15803d' : '#b45309'};font-weight:700;">
              ${ttsStatus.availableNow ? 'Google Cloud TTS pronto (OAuth 2.0)' : 'Contingência Android Local ativa'}
            </span>
          </div>
          ${!ttsStatus.availableNow && ttsStatus.reason ? `<div class="row-sub" style="margin-top:2px;">${escapeHtml(ttsStatus.reason)}</div>` : ''}
          <div class="row-sub" style="margin-top:3px;">
            Mês ${escapeHtml(ttsStatus.month)}: <strong>${ttsStatus.totalBytes.toLocaleString('pt-BR')}</strong> car. (${ttsStatus.requests.toLocaleString('pt-BR')} req.) •
            Franquia (${escapeHtml(ttsStatus.tierLabel)}): <strong>${ttsStatus.freeTierPct}%</strong> •
            Custo: <strong>US$ ${ttsStatus.cloudTtsUsd.toFixed(3)}</strong>
          </div>
        </div>
        ${ttsStatus.pausedThisMonth ? `
          <div class="cfg-status-banner is-warn" style="margin-bottom:10px;display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
            <span><strong>Cloud TTS pausado:</strong> ${escapeHtml(ttsStatus.pausedReason || 'Limite atingido.')}</span>
            <button type="button" class="secondary-btn" id="cfg-tts-unpause">Reativar</button>
          </div>
        ` : ''}
        <div class="browser-actions" style="margin-bottom:0;">
          <button type="button" class="primary-btn" id="cfg-tts-test" ${testingTts ? 'disabled' : ''}>
            ${testingTts ? 'Testando Cloud TTS...' : 'Testar Cloud TTS'}
          </button>
        </div>
        ${ttsTestMsg ? `
          <div style="margin-top:8px;font-size:12.5px;font-weight:600;line-height:1.45;word-break:break-word;color:${ttsTestMsg.startsWith('Erro') ? '#c62828' : 'var(--accent)'};">
            ${escapeHtml(ttsTestMsg)}
          </div>
        ` : ''}`;

    // ---- Serviços e Franquias ----
    const servicosBody = `
        <p class="row-sub" style="margin:0 0 4px;">
          Franquias gratuitas mensais (${escapeHtml(summary.month)}), controle individual de cada API.
          Trava automática em <strong>95% da franquia grátis</strong>.
        </p>
        ${summary.items.map((it) => `
          <div style="padding:10px 0 4px;border-top:1px solid var(--border);">
            <div style="display:flex;align-items:center;gap:10px;">
              <strong style="flex:1;min-width:0;line-height:1.25;font-size:14px;">${escapeHtml(String(it.label).split(' (')[0])}</strong>
              <span class="row-sub" style="font-size:12.6px;${it.pct >= 95 ? 'color:#c62828;font-weight:700;' : ''}">
                ${Math.round(it.used).toLocaleString('pt-BR')} / ${it.safeFree.toLocaleString('pt-BR')} ${escapeHtml(it.unit)}${it.pct >= 95 ? ` (${it.pct}%)` : ''}
              </span>
              <input type="checkbox" class="cfg-switch" data-gc-svc-toggle="${escapeHtml(it.id)}" ${it.enabled ? 'checked' : ''} aria-label="Ativar ${escapeHtml(it.label)}" />
            </div>
            <div style="height:5px;border-radius:999px;background:rgba(100,116,139,0.2);margin-top:7px;overflow:hidden;">
              <div style="height:100%;width:${it.pct}%;background:${it.pct >= 95 ? '#c62828' : 'var(--accent)'};"></div>
            </div>
          </div>
        `).join('')}`;

    // ---- Chaves de API ----
    const selectedMeta = selectedResourceId ? googleResourceApiKeyMeta(selectedResourceId) : null;
    const chavesBody = `
        <div class="row-sub" style="margin-bottom:8px;">
          Uma chave <strong>restrita a uma API não serve para outra</strong> — é a causa provável quando o Google recusa o Maps mesmo com chave salva.
          Por isso cada recurso pode ter a <strong>sua própria chave</strong>: campo <strong>vazio</strong> usa a <strong>chave geral</strong> abaixo e, sem ela, a <strong>chave Pro</strong>;
          campo <strong>preenchido</strong> é usado <strong>só por aquele recurso</strong>. Remover a chave específica volta a usar a geral/Pro.
          O botão <strong>Testar</strong> faz 1 chamada mínima real ao recurso (contada na franquia local), exceto Maps JavaScript e Voz para Texto, que só conferem a resolução da chave.
        </div>
        <div style="display:flex;align-items:center;gap:8px;">
          <div style="flex:1;">
            <div style="font-size:13px;font-weight:700;margin-bottom:3px;">Chave geral de API (reserva de todos os recursos)</div>
            <div class="row-sub" style="margin-bottom:6px;">
              ${gcfg.publicApiKey
                ? 'Chave geral salva: é a reserva de todo recurso sem chave específica.'
                : 'Sem chave geral: recurso sem chave específica usa a chave Pro (Projeto A).'}
            </div>
          </div>
          ${gcfg.publicApiKey ? dotsBtn('id="cfg-gc-geral-menu"', 'Opções da chave geral') : ''}
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
          <input
            type="${showPublicKeyPlain ? 'text' : 'password'}"
            id="cfg-gc-pub-key"
            class="cfg-input"
            value="${escapeHtml(Object.prototype.hasOwnProperty.call(keyDrafts, '__general') ? keyDrafts.__general : gcfg.publicApiKey)}"
            placeholder="Opcional: AIza... (vazio usa chave Pro)"
            autocomplete="off"
            spellcheck="false"
            aria-label="Chave geral de API do Google Cloud"
            style="flex:1;min-width:180px;"
          />
          <button type="button" class="secondary-btn" id="cfg-gc-pub-eye">${showPublicKeyPlain ? 'Ocultar' : 'Mostrar'}</button>
          <button type="button" class="primary-btn" id="cfg-gc-pub-save">Salvar</button>
        </div>
        ${RESOURCE_KEY_GROUPS.map((group) => {
          const metas = group.resourceIds.map((id) => googleResourceApiKeyMeta(id)).filter(Boolean);
          const ownCount = metas.filter((m) => hasGoogleResourceApiKey(m.id)).length;
          return `
          <div style="display:flex;align-items:center;gap:8px;padding:11px 2px;border-top:1px solid var(--border);margin-top:10px;">
            <div style="flex:1;min-width:0;">
              <div class="row-title">Chaves próprias — ${escapeHtml(group.title)}</div>
              <div class="row-sub">${ownCount} de ${metas.length} com chave própria; o resto usa geral/Pro</div>
            </div>
            ${dotsBtn(`data-gc-res-group-menu="${escapeHtml(group.id)}"`, `Escolher recurso de ${escapeHtml(group.title)}`)}
          </div>`;
        }).join('')}
        ${selectedMeta ? renderResourceKeyField(selectedMeta, gcfg) : ''}`;

    // ---- Créditos Pro ----
    const creditosBody = `
        <div class="cfg-switch-row" style="margin-bottom:10px;">
          <label for="cfg-gc-allow-pro" style="font-size:12.5px;">
            Permitir créditos Pro (até US$ ${gemCfg.proMonthlyBudgetUsd.toFixed(2)}) se algum serviço passar da franquia grátis. <strong>Desligado = custo R$ 0,00 garantido.</strong>
          </label>
          <input type="checkbox" class="cfg-switch" id="cfg-gc-allow-pro" ${gcfg.allowProCreditsAfterFreeTier ? 'checked' : ''} />
        </div>
        <div class="cfg-switch-row">
          <label for="cfg-tts-allow-pro" style="font-size:12.5px;">
            Usar créditos Pro (até US$ ${gemCfg.proMonthlyBudgetUsd.toFixed(2)}) após 95% da franquia gratuita do Cloud TTS
          </label>
          <input type="checkbox" class="cfg-switch" id="cfg-tts-allow-pro" ${ttsCfg.allowProCreditsAfterFreeTier ? 'checked' : ''} />
        </div>`;

    modal.body.innerHTML = alertHtml
      + groupHtml('conta', 'CONTA GOOGLE CLOUD',
        summary.hasServiceAccount ? 'conectada' : 'não importada', contaBody)
      + groupHtml('voz', 'LEITURA EM VOZ ALTA',
        `${ttsCfg.enabled ? 'ativa' : 'desativada'} · ${ttsStatus.freeTierPct}%`, vozBody)
      + groupHtml('servicos', 'SERVIÇOS E FRANQUIAS',
        `${summary.items.length} serviços`, servicosBody)
      + groupHtml('chaves', 'CHAVES DE API',
        gcfg.publicApiKey ? 'geral salva' : 'sem chave geral', chavesBody)
      + groupHtml('creditos', 'CRÉDITOS PRO',
        (gcfg.allowProCreditsAfterFreeTier || ttsCfg.allowProCreditsAfterFreeTier) ? 'ligados' : 'desligados',
        creditosBody);

    bindEvents();
  }

  function bindEvents() {
    const rootEl = modal.body;

    rootEl.querySelectorAll('[data-gc-group]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-gc-group');
        openGroup = openGroup === id ? '' : id;
        render();
      });
    });

    rootEl.querySelector('#cfg-gc-conta-menu')?.addEventListener('click', (ev) => {
      const summary = getGoogleCloudStatusSummary();
      openGcMenu(ev.currentTarget, [
        { label: 'Importar arquivo .json', action: () => rootEl.querySelector('#cfg-gc-sa-file')?.click() },
        { label: showPaste ? 'Ocultar colar JSON' : 'Colar o conteúdo do JSON manualmente',
          action: () => { showPaste = !showPaste; render(); } },
        { label: testingOAuth ? 'Testando OAuth2...' : 'Testar OAuth2',
          disabled: testingOAuth || !summary.hasServiceAccount, action: () => testOAuth() },
        { label: showGuide ? 'Ocultar passo a passo' : 'Ver passo a passo',
          action: () => { showGuide = !showGuide; render(); } },
        ...(summary.hasServiceAccount ? [{ label: 'Remover JSON', danger: true, action: () => {
          if (!window.confirm('Remover a Conta de Serviço (JSON) deste aparelho? Os serviços OAuth param até importar de novo.')) return;
          removeGoogleCloudServiceAccount();
          saStatusMsg = 'Conta de Serviço removida deste aparelho.';
          eventBus.emit(EVENTS.TOAST, saStatusMsg);
          render();
        } }] : [])
      ]);
    });

    rootEl.querySelector('#cfg-gc-geral-menu')?.addEventListener('click', (ev) => {
      openGcMenu(ev.currentTarget, [
        { label: 'Remover chave geral', danger: true, action: () => {
          if (!window.confirm('Remover a chave geral de API? Recursos sem chave própria voltam a usar a chave Pro.')) return;
          updateGoogleCloudConfig({ publicApiKey: '' });
          delete keyDrafts.__general;
          skipHarvestOnce.add('__general');
          eventBus.emit(EVENTS.TOAST, 'Chave geral removida: recursos sem chave própria voltam a usar a chave Pro.');
          render();
        } }
      ]);
    });

    rootEl.querySelectorAll('[data-gc-res-group-menu]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const group = RESOURCE_KEY_GROUPS.find((g) => g.id === btn.getAttribute('data-gc-res-group-menu'));
        if (!group) return;
        const metas = group.resourceIds.map((id) => googleResourceApiKeyMeta(id)).filter(Boolean);
        openGcMenu(btn, metas.map((meta) => ({
          label: `${meta.label}${hasGoogleResourceApiKey(meta.id) ? ' · chave própria' : ''}`,
          action: () => { selectedResourceId = meta.id; render(); }
        })));
      });
    });

    async function testOAuth() {
      testingOAuth = true;
      saStatusMsg = 'Gerando token OAuth 2.0 (RS256) e validando no Google Cloud...';
      render();
      const res = await testGoogleCloudServiceAccount();
      if (!isModalOpen()) return;
      testingOAuth = false;
      saStatusMsg = res.ok ? res.message : `Erro: ${res.message}`;
      if (isTabActive('gcloud')) render();
    }

    rootEl.querySelector('#cfg-gc-sa-file')?.addEventListener('change', async (ev) => {
      const inp = ev.target;
      const file = inp.files && inp.files[0];
      if (!file) return;
      try {
        const text = await file.text();
        const res = saveGoogleCloudServiceAccount(text);
        if (res.ok) {
          saStatusMsg = `Conta de Serviço importada (${res.serviceAccount.client_email}).`;
          eventBus.emit(EVENTS.TOAST, 'Conta de Serviço JSON importada com sucesso.');
        } else {
          saStatusMsg = `Erro: ${res.error}`;
        }
      } catch (err) {
        saStatusMsg = `Erro ao ler JSON: ${(err && err.message) || 'falha'}`;
      }
      inp.value = '';
      render();
    });

    rootEl.querySelector('#cfg-gc-sa-save-paste')?.addEventListener('click', () => {
      const ta = rootEl.querySelector('#cfg-gc-sa-paste');
      const res = saveGoogleCloudServiceAccount(ta ? ta.value : '');
      if (res.ok) {
        saStatusMsg = `Conta de Serviço salva (${res.serviceAccount.client_email}).`;
        eventBus.emit(EVENTS.TOAST, 'Conta de Serviço salva.');
      } else {
        saStatusMsg = `Erro: ${res.error}`;
      }
      render();
    });

    rootEl.querySelector('#cfg-tts-cloud-enabled')?.addEventListener('change', (ev) => {
      updateCloudTtsConfig({ enabled: Boolean(ev.target.checked) });
      eventBus.emit(EVENTS.TOAST, ev.target.checked ? 'Google Cloud TTS ativado.' : 'Cloud TTS desativado (Android local).');
      render();
    });

    rootEl.querySelector('#cfg-tts-allow-pro')?.addEventListener('change', (ev) => {
      updateCloudTtsConfig({ allowProCreditsAfterFreeTier: Boolean(ev.target.checked) });
      render();
    });

    rootEl.querySelector('#cfg-tts-unpause')?.addEventListener('click', () => {
      resetCloudTtsMonthlyPause();
      ttsTestMsg = 'Cloud TTS reativado para este mês.';
      eventBus.emit(EVENTS.TOAST, ttsTestMsg);
      render();
    });

    rootEl.querySelector('#cfg-tts-test')?.addEventListener('click', async () => {
      testingTts = true;
      ttsTestMsg = 'Testando Google Cloud Text-to-Speech via OAuth 2.0...';
      render();
      try {
        const res = await testCloudTtsConnection();
        if (!isModalOpen()) return;
        testingTts = false;
        if (res.ok) {
          ttsTestMsg = res.message;
          if (res.blob) {
            try {
              const url = URL.createObjectURL(res.blob);
              const audio = new Audio(url);
              audio.onended = () => { try { URL.revokeObjectURL(url); } catch (e) { /* noop */ } };
              audio.play().catch(() => {});
            } catch (e) { /* noop */ }
          }
        } else {
          ttsTestMsg = `Erro: ${res.message}`;
        }
      } catch (err) {
        if (!isModalOpen()) return;
        testingTts = false;
        ttsTestMsg = `Erro: ${(err && err.message) || 'Falha ao testar Cloud TTS.'}`;
      }
      if (isModalOpen() && isTabActive('gcloud')) render();
    });

    rootEl.querySelector('#cfg-gc-pub-eye')?.addEventListener('click', (ev) => {
      // Sem re-renderizar: não perde o texto digitado e ainda não salvo.
      showPublicKeyPlain = !showPublicKeyPlain;
      const inp = rootEl.querySelector('#cfg-gc-pub-key');
      if (inp) inp.type = showPublicKeyPlain ? 'text' : 'password';
      ev.currentTarget.textContent = showPublicKeyPlain ? 'Ocultar' : 'Mostrar';
    });

    rootEl.querySelector('#cfg-gc-pub-save')?.addEventListener('click', () => {
      const inp = rootEl.querySelector('#cfg-gc-pub-key');
      const val = inp ? inp.value.trim() : '';
      updateGoogleCloudConfig({ publicApiKey: val });
      delete keyDrafts.__general;
      skipHarvestOnce.add('__general');
      eventBus.emit(EVENTS.TOAST, val ? 'Chave geral de API salva (reserva dos recursos sem chave própria).' : 'Chave geral vazia: recursos sem chave própria usam a chave Pro (Projeto A).');
      render();
    });

    rootEl.querySelectorAll('[data-gc-res-eye]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-gc-res-eye');
        const inp = rootEl.querySelector(`[data-gc-res-input="${id}"]`);
        if (!inp) return;
        inp.type = inp.type === 'password' ? 'text' : 'password';
        btn.textContent = inp.type === 'password' ? 'Mostrar' : 'Ocultar';
      });
    });

    rootEl.querySelectorAll('[data-gc-res-save]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-gc-res-save');
        const meta = googleResourceApiKeyMeta(id);
        const inp = rootEl.querySelector(`[data-gc-res-input="${id}"]`);
        if (!meta || !inp) return;
        const val = inp.value.trim();
        updateGoogleCloudConfig({ resourceApiKeys: { [id]: val } });
        delete keyDrafts[id];
        skipHarvestOnce.add(id);
        delete resourceTestMsg[id];
        eventBus.emit(EVENTS.TOAST, val
          ? `Chave específica de ${meta.label} salva (só este recurso usa esta chave).`
          : `Campo de ${meta.label} vazio: este recurso usa a chave geral/Pro.`);
        render();
      });
    });

    rootEl.querySelectorAll('[data-gc-res-remove]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-gc-res-remove');
        const meta = googleResourceApiKeyMeta(id);
        if (!meta) return;
        if (!window.confirm(`Remover a chave específica de ${meta.label}? Este recurso volta a usar a chave geral/Pro.`)) return;
        updateGoogleCloudConfig({ resourceApiKeys: { [id]: '' } });
        delete keyDrafts[id];
        skipHarvestOnce.add(id);
        delete resourceTestMsg[id];
        eventBus.emit(EVENTS.TOAST, `Chave específica de ${meta.label} removida: este recurso volta a usar a chave geral/Pro.`);
        render();
      });
    });

    rootEl.querySelectorAll('[data-gc-res-test]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.getAttribute('data-gc-res-test');
        const meta = googleResourceApiKeyMeta(id);
        if (!meta || testingResourceId) return;
        testingResourceId = id;
        resourceTestMsg[id] = `Testando ${meta.label}...`;
        render();
        const res = await testGoogleResourceApiKey(meta);
        if (!isModalOpen()) return;
        testingResourceId = '';
        resourceTestMsg[id] = res.message;
        if (isTabActive('gcloud')) render();
      });
    });

    rootEl.querySelector('#cfg-gc-allow-pro')?.addEventListener('change', (ev) => {
      updateGoogleCloudConfig({ allowProCreditsAfterFreeTier: Boolean(ev.target.checked) });
      render();
    });

    rootEl.querySelectorAll('[data-gc-svc-toggle]').forEach((chk) => {
      chk.addEventListener('change', () => {
        const svcId = chk.getAttribute('data-gc-svc-toggle');
        if (!svcId) return;
        updateGoogleCloudConfig({ enabledServices: { [svcId]: Boolean(chk.checked) } });
        render();
      });
    });
  }

  return { render };
}

// FIM settings-google-cloud-section.js

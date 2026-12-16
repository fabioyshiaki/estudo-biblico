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
  let showPublicKeyPlain = false;
  const openResourceGroups = new Set();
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
          <div style="margin-top:6px;font-size:12.5px;font-weight:600;line-height:1.45;word-break:break-word;color:${msg.startsWith('Erro') ? 'var(--danger)' : 'var(--accent)'};">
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

    modal.body.innerHTML = `
      <div class="settings-card">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;margin-bottom:6px;">
          <div class="row-title">Autenticação Google Cloud (OAuth 2.0)</div>
          <button type="button" class="secondary-btn" id="cfg-gc-toggle-guide" style="font-size:12px;padding:4px 10px;">
            ${showGuide ? 'Ocultar passo a passo' : 'Ver passo a passo'}
          </button>
        </div>
        <p class="row-sub" style="margin:0 0 10px;">
          Um único arquivo <strong>Conta de Serviço (.json)</strong> do Projeto A libera o <strong>Google Cloud Text-to-Speech</strong>, <strong>Voz para Texto</strong>, <strong>Tradução Rápida</strong>, <strong>OCR Vision</strong> e <strong>Etiquetas</strong> usando as franquias mensais gratuitas — sem gastar requisições do Gemini.
        </p>

        <div class="cfg-status-banner ${summary.hasServiceAccount ? 'is-ok' : 'is-warn'}" style="margin-bottom:10px;">
          <div>
            <strong>Status OAuth 2.0:</strong>
            <span style="font-weight:700;color:${summary.hasServiceAccount ? 'var(--accent)' : 'var(--text-muted)'};">
              ${summary.hasServiceAccount ? 'Conta de Serviço conectada' : 'Conta de Serviço não importada'}
            </span>
          </div>
          ${summary.hasServiceAccount ? `
            <div class="row-sub" style="margin-top:2px;word-break:break-all;">
              Projeto: <strong>${escapeHtml(summary.serviceAccountProjectId || '—')}</strong> • ${escapeHtml(summary.serviceAccountEmail)}
            </div>
          ` : ''}
        </div>

        <div class="browser-actions" style="margin-bottom:8px;">
          <label class="primary-btn" style="display:inline-flex;align-items:center;cursor:pointer;">
            <span>Importar arquivo .json</span>
            <input type="file" id="cfg-gc-sa-file" accept=".json,application/json" style="display:none;" />
          </label>
          <button type="button" class="secondary-btn" id="cfg-gc-sa-test" ${testingOAuth || !summary.hasServiceAccount ? 'disabled' : ''}>
            ${testingOAuth ? 'Testando OAuth2...' : 'Testar OAuth2'}
          </button>
          ${summary.hasServiceAccount ? '<button type="button" class="danger-btn" id="cfg-gc-sa-remove">Remover JSON</button>' : ''}
        </div>

        <details style="margin-bottom:6px;">
          <summary style="font-size:12.4px;font-weight:600;cursor:pointer;color:var(--accent);">Ou colar o conteúdo do JSON manualmente</summary>
          <div style="margin-top:6px;display:flex;flex-direction:column;gap:6px;">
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
        </details>

        ${saStatusMsg ? `
          <div style="margin-top:6px;font-size:12.5px;font-weight:600;line-height:1.45;word-break:break-word;color:${saStatusMsg.startsWith('Erro') ? 'var(--danger)' : 'var(--accent)'};">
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
              Em <a href="https://console.cloud.google.com/iam-admin/serviceaccounts" target="_blank" rel="noopener noreferrer" style="color:var(--accent);font-weight:600;">IAM → Contas de serviço ↗</a>, crie <code>biblia-estudo-app</code> com papel <strong>Editor</strong>, abra a aba <strong>Chaves → Adicionar chave → JSON</strong> e importe o arquivo acima.
            </div>

            <div style="margin-bottom:9px;">
              <strong>4. Alerta de orçamento (R$ 0 extra)</strong><br/>
              Crie um alerta em <a href="https://console.cloud.google.com/billing/budgets" target="_blank" rel="noopener noreferrer" style="color:var(--accent);font-weight:600;">Faturamento → Orçamentos ↗</a>. O próprio app já trava cada serviço em <strong>95% da franquia gratuita</strong>.
            </div>

            <div>
              <strong>5. Chave por recurso (opcional, recomendado se o Maps for recusado)</strong><br/>
              Em <a href="https://console.cloud.google.com/apis/credentials" target="_blank" rel="noopener noreferrer" style="color:var(--accent);font-weight:600;">APIs e serviços → Credenciais ↗</a>, você pode criar uma chave para cada recurso, restrita só à API dele (por exemplo, uma só para Maps JavaScript, outra só para Places). Cole cada uma no campo do recurso em <strong>Serviços e Franquias → Chaves próprias</strong>, mais abaixo nesta aba. Campo vazio continua usando a chave geral e, sem ela, a chave Pro. Lembre: a API precisa estar <strong>ativada no mesmo projeto da chave</strong> (passo 2) — chave restrita a uma API não serve para outra.
            </div>
          </div>
        ` : ''}
      </div>

      <div class="settings-card">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:6px;">
          <div class="row-title">Leitura em Voz Alta — Google Cloud Text-to-Speech</div>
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
            <span style="color:${ttsStatus.availableNow ? 'var(--accent)' : 'var(--text-muted)'};font-weight:700;">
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

        <div class="cfg-switch-row" style="margin-bottom:10px;">
          <label for="cfg-tts-allow-pro" style="font-size:12.5px;">
            Usar créditos Pro (até US$ ${gemCfg.proMonthlyBudgetUsd.toFixed(2)}) após 95% da franquia gratuita do Cloud TTS
          </label>
          <input type="checkbox" class="cfg-switch" id="cfg-tts-allow-pro" ${ttsCfg.allowProCreditsAfterFreeTier ? 'checked' : ''} />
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
          <div style="margin-top:8px;font-size:12.5px;font-weight:600;line-height:1.45;word-break:break-word;color:${ttsTestMsg.startsWith('Erro') ? 'var(--danger)' : 'var(--accent)'};">
            ${escapeHtml(ttsTestMsg)}
          </div>
        ` : ''}
      </div>

      <div class="settings-card">
        <div class="row-title" style="margin-bottom:4px;">Serviços e Franquias Gratuitas Mensais (${escapeHtml(summary.month)})</div>
        <p class="row-sub" style="margin:0 0 10px;">
          Controle individual de cada API integrada ao aplicativo. Trava automática em <strong>95% da franquia grátis</strong>.
        </p>

        <div class="cfg-grid-2" style="margin-bottom:12px;">
          ${summary.items.map((it) => `
            <div class="cfg-stat-tile">
              <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
                <strong style="margin:0;line-height:1.25;font-size:12.6px;">${escapeHtml(it.label)}</strong>
                <input type="checkbox" class="cfg-switch" data-gc-svc-toggle="${escapeHtml(it.id)}" ${it.enabled ? 'checked' : ''} aria-label="Ativar ${escapeHtml(it.label)}" />
              </div>
              <div class="row-sub" style="margin-top:5px;">
                Uso: <strong>${Math.round(it.used).toLocaleString('pt-BR')}</strong> / ${it.safeFree.toLocaleString('pt-BR')} ${escapeHtml(it.unit)} (${it.pct}%)
              </div>
              <div style="height:4px;border-radius:999px;background:rgba(100,116,139,0.2);margin-top:6px;overflow:hidden;">
                <div style="height:100%;width:${it.pct}%;background:${it.pct >= 95 ? 'var(--danger)' : 'var(--accent)'};"></div>
              </div>
            </div>
          `).join('')}
        </div>

        <div class="cfg-switch-row" style="margin-bottom:12px;">
          <label for="cfg-gc-allow-pro" style="font-size:12.5px;">
            Permitir créditos Pro (até US$ ${gemCfg.proMonthlyBudgetUsd.toFixed(2)}) se algum serviço passar da franquia grátis. <strong>Desligado = custo R$ 0,00 garantido.</strong>
          </label>
          <input type="checkbox" class="cfg-switch" id="cfg-gc-allow-pro" ${gcfg.allowProCreditsAfterFreeTier ? 'checked' : ''} />
        </div>

        <div style="padding:10px 12px;border-radius:10px;border:1px solid var(--border);background:var(--bg-app);">
          <div style="font-size:12.8px;font-weight:700;margin-bottom:3px;">Chaves de API por recurso (opcional) e chave geral de reserva</div>
          <div class="row-sub" style="margin-bottom:8px;">
            Uma chave <strong>restrita a uma API não serve para outra</strong> — é a causa provável quando o Google recusa o Maps mesmo com chave salva.
            Por isso cada recurso pode ter a <strong>sua própria chave</strong>: campo <strong>vazio</strong> usa a <strong>chave geral</strong> abaixo e, sem ela, a <strong>chave Pro</strong>;
            campo <strong>preenchido</strong> é usado <strong>só por aquele recurso</strong>. Remover a chave específica volta a usar a geral/Pro.
            O botão <strong>Testar</strong> faz 1 chamada mínima real ao recurso (contada na franquia local), exceto Maps JavaScript e Voz para Texto, que só conferem a resolução da chave.
          </div>
          <div style="font-size:12.6px;font-weight:700;margin-bottom:3px;">Chave geral de API (reserva de todos os recursos)</div>
          <div class="row-sub" style="margin-bottom:6px;">
            ${gcfg.publicApiKey
              ? 'Chave geral salva: é a reserva de todo recurso sem chave específica.'
              : 'Sem chave geral: recurso sem chave específica usa a chave Pro (Projeto A).'}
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
            ${gcfg.publicApiKey ? '<button type="button" class="danger-btn" id="cfg-gc-pub-remove">Remover</button>' : ''}
          </div>

          ${RESOURCE_KEY_GROUPS.map((group) => {
            const metas = group.resourceIds.map((id) => googleResourceApiKeyMeta(id)).filter(Boolean);
            const ownCount = metas.filter((m) => hasGoogleResourceApiKey(m.id)).length;
            return `
              <details data-gc-res-group="${escapeHtml(group.id)}" ${openResourceGroups.has(group.id) ? 'open' : ''} style="margin-top:10px;">
                <summary style="font-size:12.8px;font-weight:700;cursor:pointer;color:var(--accent);">
                  Chaves próprias — ${escapeHtml(group.title)} (${ownCount} de ${metas.length} com chave própria; o resto usa geral/Pro)
                </summary>
                <div style="margin-top:4px;">
                  ${metas.map((meta) => renderResourceKeyField(meta, gcfg)).join('')}
                </div>
              </details>
            `;
          }).join('')}
        </div>
      </div>
    `;

    bindEvents();
  }

  function bindEvents() {
    const rootEl = modal.body;

    rootEl.querySelector('#cfg-gc-toggle-guide')?.addEventListener('click', () => {
      showGuide = !showGuide;
      render();
    });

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

    rootEl.querySelector('#cfg-gc-sa-remove')?.addEventListener('click', () => {
      removeGoogleCloudServiceAccount();
      saStatusMsg = 'Conta de Serviço removida deste aparelho.';
      eventBus.emit(EVENTS.TOAST, saStatusMsg);
      render();
    });

    rootEl.querySelector('#cfg-gc-sa-test')?.addEventListener('click', async () => {
      testingOAuth = true;
      saStatusMsg = 'Gerando token OAuth 2.0 (RS256) e validando no Google Cloud...';
      render();
      const res = await testGoogleCloudServiceAccount();
      if (!isModalOpen()) return;
      testingOAuth = false;
      saStatusMsg = res.ok ? res.message : `Erro: ${res.message}`;
      if (isTabActive('gcloud')) render();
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

    rootEl.querySelector('#cfg-gc-pub-remove')?.addEventListener('click', () => {
      updateGoogleCloudConfig({ publicApiKey: '' });
      delete keyDrafts.__general;
      skipHarvestOnce.add('__general');
      eventBus.emit(EVENTS.TOAST, 'Chave geral removida: recursos sem chave própria voltam a usar a chave Pro.');
      render();
    });

    rootEl.querySelectorAll('[data-gc-res-group]').forEach((detailsEl) => {
      detailsEl.addEventListener('toggle', () => {
        const groupId = detailsEl.getAttribute('data-gc-res-group');
        if (!groupId) return;
        if (detailsEl.open) openResourceGroups.add(groupId);
        else openResourceGroups.delete(groupId);
      });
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

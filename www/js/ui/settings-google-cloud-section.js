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
  getGoogleCloudConfig,
  getGoogleCloudStatusSummary,
  removeGoogleCloudServiceAccount,
  saveGoogleCloudServiceAccount,
  testGoogleCloudServiceAccount,
  updateGoogleCloudConfig
} from '../ai/google-cloud-auth.js';

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

const API_ENABLE_LINKS = Object.freeze([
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

export function createGoogleCloudSettingsTab({ modal, isModalOpen, isTabActive }) {
  let saStatusMsg = '';
  let ttsTestMsg = '';
  let testingOAuth = false;
  let testingTts = false;
  let showGuide = false;
  let showPublicKeyPlain = false;

  function render() {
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
              Em <a href="https://console.cloud.google.com/iam-admin/serviceaccounts" target="_blank" rel="noopener noreferrer" style="color:var(--accent);font-weight:600;">IAM → Contas de serviço ↗</a>, crie <code>biblia-estudo-app</code> com papel <strong>Editor</strong>, abra a aba <strong>Chaves → Adicionar chave → JSON</strong> e importe o arquivo acima.
            </div>

            <div>
              <strong>4. Alerta de orçamento (R$ 0 extra)</strong><br/>
              Crie um alerta em <a href="https://console.cloud.google.com/billing/budgets" target="_blank" rel="noopener noreferrer" style="color:var(--accent);font-weight:600;">Faturamento → Orçamentos ↗</a>. O próprio app já trava cada serviço em <strong>95% da franquia gratuita</strong>.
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
          <div style="margin-top:8px;font-size:12.5px;font-weight:600;line-height:1.45;word-break:break-word;color:${ttsTestMsg.startsWith('Erro') ? '#c62828' : 'var(--accent)'};">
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
                <div style="height:100%;width:${it.pct}%;background:${it.pct >= 95 ? '#c62828' : 'var(--accent)'};"></div>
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
          <div style="font-size:12.8px;font-weight:700;margin-bottom:3px;">Chave de API para Maps, YouTube e Google Books (opcional)</div>
          <div class="row-sub" style="margin-bottom:8px;">
            Se ficar vazia, o app reutiliza automaticamente a sua <strong>chave Pro (Projeto A)</strong>.
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
            <input
              type="${showPublicKeyPlain ? 'text' : 'password'}"
              id="cfg-gc-pub-key"
              class="cfg-input"
              value="${escapeHtml(gcfg.publicApiKey)}"
              placeholder="Opcional: AIza... (vazio usa chave Pro)"
              autocomplete="off"
              spellcheck="false"
              style="flex:1;min-width:180px;"
            />
            <button type="button" class="secondary-btn" id="cfg-gc-pub-eye">${showPublicKeyPlain ? 'Ocultar' : 'Mostrar'}</button>
            <button type="button" class="primary-btn" id="cfg-gc-pub-save">Salvar</button>
          </div>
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

    rootEl.querySelector('#cfg-gc-pub-eye')?.addEventListener('click', () => {
      showPublicKeyPlain = !showPublicKeyPlain;
      render();
    });

    rootEl.querySelector('#cfg-gc-pub-save')?.addEventListener('click', () => {
      const inp = rootEl.querySelector('#cfg-gc-pub-key');
      const val = inp ? inp.value.trim() : '';
      updateGoogleCloudConfig({ publicApiKey: val });
      eventBus.emit(EVENTS.TOAST, val ? 'Chave de API do Google Cloud salva.' : 'Usando chave Pro (Projeto A) para Maps/YouTube/Books.');
      render();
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

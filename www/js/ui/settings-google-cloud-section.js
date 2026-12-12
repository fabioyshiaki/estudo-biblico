/**
 * Seção de Configurações "Google Cloud — Serviços Gratuitos & Conta de Serviço (OAuth 2.0)".
 * Renderizada dentro da aba IA em `settings-ai-tab.js`, mantendo o código modular.
 * Inclui:
 * - Importação de arquivo .json (ou colagem) da Conta de Serviço do Projeto A
 * - Chave de API opcional para Maps / Books / YouTube
 * - Monitor de franquias gratuitas mensais (trava 95% = R$ 0,00) + toggles individuais
 * - Guia passo a passo completo em português com links diretos do Google Cloud Console
 */

import { eventBus, EVENTS } from '../core/events.js';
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

export function createGoogleCloudSettingsSection({ onRerender }) {
  let saStatusMsg = '';
  let testingOAuth = false;
  let showGuide = false;
  let showPublicKeyPlain = false;

  function renderHtml(gemCfg) {
    const gcfg = getGoogleCloudConfig();
    const summary = getGoogleCloudStatusSummary();

    return `
      <div class="settings-card">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;margin-bottom:4px;">
          <div class="row-title">Google Cloud — Conta de Serviço (OAuth 2.0) e Franquias Gratuitas</div>
          <button type="button" class="secondary-btn" id="cfg-gc-toggle-guide" style="font-size:12px;padding:4px 10px;">
            ${showGuide ? 'Ocultar passo a passo' : 'Ver passo a passo completo'}
          </button>
        </div>
        <p class="row-sub" style="margin:0 0 10px;">
          Um único arquivo <strong>Conta de Serviço (.json)</strong> do seu Projeto A destrava o <strong>Google Cloud Text-to-Speech</strong> (corrigindo o erro 401 sem gastar requisições do Gemini), além de <strong>Voz para Texto</strong>, <strong>Tradução Rápida</strong>, <strong>OCR Vision</strong> e <strong>Etiquetas</strong> usando as franquias mensais gratuitas.
        </p>

        <div style="padding:9px 11px;border-radius:8px;border:1px solid var(--border);background:var(--bg-app);font-size:12.6px;margin-bottom:10px;">
          <div>
            <strong>Autenticação OAuth 2.0:</strong>
            <span style="font-weight:700;color:${summary.hasServiceAccount ? '#15803d' : '#b45309'};">
              ${summary.hasServiceAccount ? 'Conta de Serviço configurada' : 'Não configurada'}
            </span>
          </div>
          ${summary.hasServiceAccount ? `
            <div class="row-sub" style="margin-top:3px;word-break:break-all;">
              Projeto: <strong>${escapeHtml(summary.serviceAccountProjectId || '—')}</strong> • ${escapeHtml(summary.serviceAccountEmail)}
            </div>
          ` : ''}
        </div>

        <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:8px;">
          <label class="primary-btn" style="display:inline-flex;align-items:center;cursor:pointer;">
            <span>Importar arquivo .json</span>
            <input type="file" id="cfg-gc-sa-file" accept=".json,application/json" style="display:none;" />
          </label>
          <button type="button" class="secondary-btn" id="cfg-gc-sa-test" ${testingOAuth || !summary.hasServiceAccount ? 'disabled' : ''}>
            ${testingOAuth ? 'Testando OAuth2...' : 'Testar OAuth2'}
          </button>
          ${summary.hasServiceAccount ? '<button type="button" class="danger-btn" id="cfg-gc-sa-remove">Remover JSON</button>' : ''}
        </div>

        <details style="margin-bottom:10px;">
          <summary style="font-size:12.4px;font-weight:600;cursor:pointer;color:var(--accent);">Ou colar o conteúdo do JSON manualmente</summary>
          <div style="margin-top:6px;display:flex;flex-direction:column;gap:6px;">
            <textarea
              id="cfg-gc-sa-paste"
              class="map-text-input"
              rows="4"
              placeholder='Cole aqui o JSON completo da Conta de Serviço ({ "type": "service_account", "project_id": "...", "private_key": "...", "client_email": "..." })'
              style="width:100%;font-family:monospace;font-size:11.5px;"
            ></textarea>
            <div>
              <button type="button" class="secondary-btn" id="cfg-gc-sa-save-paste">Salvar JSON colado</button>
            </div>
          </div>
        </details>

        ${saStatusMsg ? `
          <div style="margin-bottom:10px;font-size:12.6px;font-weight:600;line-height:1.45;word-break:break-word;color:${saStatusMsg.startsWith('Erro') ? '#c62828' : 'var(--accent)'};">
            ${escapeHtml(saStatusMsg)}
          </div>
        ` : ''}

        <div style="margin-bottom:10px;padding:9px 10px;border-radius:8px;border:1px solid var(--border);background:var(--bg-app);">
          <div style="font-size:12.8px;font-weight:700;margin-bottom:4px;">Chave de API para Maps, YouTube e Google Books (opcional)</div>
          <div class="row-sub" style="margin-bottom:6px;">
            Se deixar em branco, o app usa automaticamente a sua <strong>chave Pro (Projeto A)</strong>. Preencha aqui apenas se quiser usar uma chave separada para Mapas/YouTube.
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
            <input
              type="${showPublicKeyPlain ? 'text' : 'password'}"
              id="cfg-gc-pub-key"
              class="map-text-input"
              value="${escapeHtml(gcfg.publicApiKey)}"
              placeholder="Opcional: AIza... (deixe vazio para usar chave Pro)"
              autocomplete="off"
              spellcheck="false"
              style="flex:1;min-width:180px;"
            />
            <button type="button" class="secondary-btn" id="cfg-gc-pub-eye">${showPublicKeyPlain ? 'Ocultar' : 'Mostrar'}</button>
            <button type="button" class="secondary-btn" id="cfg-gc-pub-save">Salvar</button>
          </div>
        </div>

        <label style="display:flex;align-items:flex-start;gap:8px;font-size:12.6px;margin-bottom:10px;cursor:pointer;">
          <input type="checkbox" id="cfg-gc-allow-pro" ${gcfg.allowProCreditsAfterFreeTier ? 'checked' : ''} style="margin-top:2px;" />
          <span>Permitir usar os créditos Pro (até o teto de US$ ${gemCfg.proMonthlyBudgetUsd.toFixed(2)}) se algum serviço abaixo ultrapassar a franquia gratuita mensal. <strong>Desmarcado = trava rígida em R$ 0,00 (95% da franquia grátis).</strong></span>
        </label>

        <div style="font-size:12.8px;font-weight:700;margin-bottom:6px;">Franquias Gratuitas Mensais (${escapeHtml(summary.month)})</div>
        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:8px;margin-bottom:8px;">
          ${summary.items.map((it) => `
            <div style="padding:8px 10px;border-radius:8px;border:1px solid var(--border);background:var(--bg-app);font-size:12.2px;">
              <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;">
                <strong style="line-height:1.25;">${escapeHtml(it.label)}</strong>
                <input type="checkbox" data-gc-svc-toggle="${escapeHtml(it.id)}" ${it.enabled ? 'checked' : ''} aria-label="Ativar ${escapeHtml(it.label)}" />
              </div>
              <div class="row-sub" style="margin-top:4px;font-variant-numeric:tabular-nums;">
                Uso: <strong>${Math.round(it.used).toLocaleString('pt-BR')}</strong> / ${it.safeFree.toLocaleString('pt-BR')} ${escapeHtml(it.unit)} (${it.pct}%)
              </div>
              <div style="height:4px;border-radius:999px;background:rgba(100,116,139,0.2);margin-top:5px;overflow:hidden;">
                <div style="height:100%;width:${it.pct}%;background:${it.pct >= 95 ? '#c62828' : 'var(--accent)'};"></div>
              </div>
            </div>
          `).join('')}
        </div>

        <div class="row-sub" style="margin-bottom:4px;">
          <strong>Backup no Google Drive (2 TB da sua conta Google AI Pro):</strong> já integrado ao app em <em>Configurações → Fontes / Backup</em> (usa login seguro da sua conta Google, sem consumir créditos Cloud).
        </div>

        ${showGuide ? `
          <div style="margin-top:12px;padding:12px 14px;border-radius:10px;border:1px solid var(--border);background:var(--bg-app);font-size:12.6px;line-height:1.55;">
            <div style="font-size:13.8px;font-weight:700;margin-bottom:8px;">Passo a Passo: Como Configurar Tudo no Google Cloud (1 vez só)</div>

            <div style="margin-bottom:10px;">
              <strong>Passo 1 — Abra o Projeto A no Google Cloud Console</strong><br/>
              Acesse <a href="https://console.cloud.google.com/" target="_blank" rel="noopener noreferrer" style="color:var(--accent);font-weight:600;">console.cloud.google.com ↗</a> com a sua conta Google AI Pro e selecione no topo o mesmo projeto onde você tem os US$ 10/mês de créditos.
            </div>

            <div style="margin-bottom:10px;">
              <strong>Passo 2 — Ative as APIs gratuitas com 1 clique</strong><br/>
              Toque em cada link abaixo e clique no botão azul <strong>"Ativar"</strong> (Enable):
              <ul style="margin:6px 0 0 18px;padding:0;display:flex;flex-direction:column;gap:4px;">
                ${API_ENABLE_LINKS.map((api) => `
                  <li>
                    <a href="https://console.cloud.google.com/apis/library/${api.id}" target="_blank" rel="noopener noreferrer" style="color:var(--accent);font-weight:600;">
                      ${escapeHtml(api.label)} ↗
                    </a>
                  </li>
                `).join('')}
              </ul>
            </div>

            <div style="margin-bottom:10px;">
              <strong>Passo 3 — Crie a Conta de Serviço e baixe o arquivo .json</strong><br/>
              1. Abra <a href="https://console.cloud.google.com/iam-admin/serviceaccounts" target="_blank" rel="noopener noreferrer" style="color:var(--accent);font-weight:600;">IAM e administrador → Contas de serviço ↗</a>.<br/>
              2. Clique em <strong>"+ Criar conta de serviço"</strong>, dê o nome <code>biblia-estudo-app</code> e clique em <strong>Criar e continuar</strong>.<br/>
              3. Em <em>Conceder acesso ao projeto</em>, escolha o papel <strong>Editor</strong> (ou <em>Usuário de Serviços / Service Usage Consumer</em> + <em>Cloud Translation API User</em>) e clique em <strong>Concluir</strong>.<br/>
              4. Clique na conta criada → aba <strong>Chaves</strong> → <strong>Adicionar chave</strong> → <strong>Criar nova chave</strong> → escolha <strong>JSON</strong> → <strong>Criar</strong>.<br/>
              5. O arquivo <code>.json</code> será baixado no tablet. Volte aqui no app, toque em <strong>"Importar arquivo .json"</strong> e depois em <strong>"Testar OAuth2"</strong>!
            </div>

            <div>
              <strong>Passo 4 — Proteção Extra contra Cobrança (Orçamento R$ 0)</strong><br/>
              Abra <a href="https://console.cloud.google.com/billing/budgets" target="_blank" rel="noopener noreferrer" style="color:var(--accent);font-weight:600;">Faturamento → Orçamentos e alertas ↗</a> e crie um alerta para <strong>US$ 1,00</strong> (ou <strong>US$ 9,00</strong>). Além disso, mantendo desmarcada a opção de créditos Pro acima, o próprio aplicativo bloqueia cada serviço automaticamente em <strong>95% da franquia gratuita</strong>.
            </div>
          </div>
        ` : ''}
      </div>
    `;
  }

  function bindEvents(rootEl) {
    rootEl.querySelector('#cfg-gc-toggle-guide')?.addEventListener('click', () => {
      showGuide = !showGuide;
      onRerender();
    });

    rootEl.querySelector('#cfg-gc-sa-file')?.addEventListener('change', async (ev) => {
      const inp = ev.target;
      const file = inp.files && inp.files[0];
      if (!file) return;
      try {
        const text = await file.text();
        const res = saveGoogleCloudServiceAccount(text);
        if (res.ok) {
          saStatusMsg = `Conta de Serviço importada (${res.serviceAccount.client_email}). Toque em "Testar OAuth2" ou "Testar Cloud TTS".`;
          eventBus.emit(EVENTS.TOAST, 'Conta de Serviço JSON importada com sucesso.');
        } else {
          saStatusMsg = `Erro: ${res.error}`;
        }
      } catch (err) {
        saStatusMsg = `Erro ao ler arquivo JSON: ${(err && err.message) || 'falha'}`;
      }
      inp.value = '';
      onRerender();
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
      onRerender();
    });

    rootEl.querySelector('#cfg-gc-sa-remove')?.addEventListener('click', () => {
      removeGoogleCloudServiceAccount();
      saStatusMsg = 'Conta de Serviço removida deste aparelho.';
      eventBus.emit(EVENTS.TOAST, saStatusMsg);
      onRerender();
    });

    rootEl.querySelector('#cfg-gc-sa-test')?.addEventListener('click', async () => {
      testingOAuth = true;
      saStatusMsg = 'Gerando token OAuth 2.0 (RS256) e validando no Google Cloud...';
      onRerender();
      const res = await testGoogleCloudServiceAccount();
      testingOAuth = false;
      saStatusMsg = res.ok ? res.message : `Erro: ${res.message}`;
      onRerender();
    });

    rootEl.querySelector('#cfg-gc-pub-eye')?.addEventListener('click', () => {
      showPublicKeyPlain = !showPublicKeyPlain;
      onRerender();
    });

    rootEl.querySelector('#cfg-gc-pub-save')?.addEventListener('click', () => {
      const inp = rootEl.querySelector('#cfg-gc-pub-key');
      const val = inp ? inp.value.trim() : '';
      updateGoogleCloudConfig({ publicApiKey: val });
      eventBus.emit(EVENTS.TOAST, val ? 'Chave de API do Google Cloud salva.' : 'Usando chave Pro (Projeto A) para Maps/YouTube/Books.');
      onRerender();
    });

    rootEl.querySelector('#cfg-gc-allow-pro')?.addEventListener('change', (ev) => {
      updateGoogleCloudConfig({ allowProCreditsAfterFreeTier: Boolean(ev.target.checked) });
      onRerender();
    });

    rootEl.querySelectorAll('[data-gc-svc-toggle]').forEach((chk) => {
      chk.addEventListener('change', () => {
        const svcId = chk.getAttribute('data-gc-svc-toggle');
        if (!svcId) return;
        updateGoogleCloudConfig({ enabledServices: { [svcId]: Boolean(chk.checked) } });
        onRerender();
      });
    });
  }

  return { renderHtml, bindEvents };
}

// FIM settings-google-cloud-section.js

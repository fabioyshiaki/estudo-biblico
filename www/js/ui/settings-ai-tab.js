/**
 * Aba "IA" de Configurações — Arquitetura Dual-Instance (Pro Créditos + Free Tier).
 * Gerencia:
 * - Prioridade de roteamento (Pro -> Free automático, Economia inteligente, Somente Pro, Somente Free)
 * - Instância 1 (Pro / Projeto A / US$ 10/mês) com trava mensal local em USD e teste individual
 * - Instância 2 (Free Tier / Projeto B / Gratuita) como reserva automática e teste individual
 * - Ritmo seguro de segundo plano (RPM máximo + reserva manual da cota gratuita)
 * - Consumo diário separado por instância e limpeza de estudos salvos
 */

import { eventBus, EVENTS } from '../core/events.js';
import {
  patchWorkspaceState,
  flushWorkspaceState
} from '../core/workspace-state.js';
import {
  FREE_TIER_MODELS,
  INSTANCE_PRIORITY_MODES,
  getGeminiConfig,
  updateGeminiConfig,
  getDailyUsageSnapshot,
  getDualInstanceStatusSnapshot,
  resetMonthlyProPause
} from '../ai/gemini-config.js';
import { testGeminiConnection } from '../ai/gemini-client.js';
import {
  listSavedAiSessions,
  deleteSavedAiSession
} from '../ai/gemini-orchestrator.js';
import {
  getCloudTtsConfig,
  updateCloudTtsConfig,
  getCloudTtsStatusSnapshot,
  resetCloudTtsMonthlyPause,
  testCloudTtsConnection
} from '../ai/cloud-tts-client.js';
import { createGoogleCloudSettingsSection } from './settings-google-cloud-section.js';

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function logInstanceTestError(instance, err) {
  const rawMsg = (err && err.raw && err.raw.error && err.raw.error.message) || '';
  console.error(`[SettingsAI] Falha ao testar instância ${instance}:`, {
    status: (err && err.status) || 0,
    code: (err && err.code) || '',
    message: (err && err.message) || String(err || ''),
    rawMessage: rawMsg
  });
}

export function createAiSettingsTab({ modal, isModalOpen, isTabActive }) {
  let showProKeyPlain = false;
  let showFreeKeyPlain = false;
  let testingInstance = ''; // '' | 'pro' | 'free' | 'tts'
  let proTestMsg = '';
  let freeTestMsg = '';
  let ttsTestMsg = '';
  const googleCloudSection = createGoogleCloudSettingsSection({
    onRerender: () => {
      if (isModalOpen() && isTabActive('gemini')) render();
    }
  });

  function render() {
    const cfg = getGeminiConfig();
    const status = getDualInstanceStatusSnapshot();
    const ttsCfg = getCloudTtsConfig();
    const ttsStatus = getCloudTtsStatusSnapshot();
    const usage = getDailyUsageSnapshot();
    const sessions = listSavedAiSessions();
    const proDaily = (usage.byInstance && usage.byInstance.pro) || { requests: 0, totalTokens: 0, byModel: {} };
    const freeDaily = (usage.byInstance && usage.byInstance.free) || { requests: 0, totalTokens: 0, byModel: {} };
    const budgetPct = cfg.proMonthlyBudgetUsd > 0
      ? Math.min(100, Math.round((status.proSpentUsd / cfg.proMonthlyBudgetUsd) * 100))
      : 0;

    let activeBadgeText = 'Nenhuma chave configurada';
    let activeBadgeColor = '#b91c1c';
    if (status.activePrimary === 'pro') {
      activeBadgeText = 'Ativa agora: Instância Pro (Créditos Tier 1)';
      activeBadgeColor = '#b45309';
    } else if (status.activePrimary === 'free') {
      activeBadgeText = status.isUsingFailoverToFree
        ? 'Failover ativo: Instância Free Tier (Pro pausada/indisponível)'
        : 'Ativa agora: Instância Free Tier (Gratuita)';
      activeBadgeColor = '#15803d';
    }

    modal.body.innerHTML = `
      <div class="settings-card">
        <div class="row-title">Status das Duas Instâncias de IA</div>
        <div style="margin:6px 0 10px;padding:8px 10px;border-radius:var(--v3-radius-ctrl, 8px);border:1px solid var(--border);background:var(--bg-app);font-size:13px;font-weight:700;color:${activeBadgeColor};">
          ${escapeHtml(activeBadgeText)}
        </div>
        <p class="row-sub" style="margin:0 0 10px;">
          Mantenha <strong>duas chaves de projetos separados</strong> (um Projeto A com seus US$ 10/mês Pro e um Projeto B no Free Tier). Quando a Pro atingir o teto mensal ou retornar erro de créditos, o app alterna sozinho para a Free Tier sem precisar reconfigurar.
        </p>

        <div class="section-label" style="margin-bottom:6px;">Prioridade de Roteamento</div>
        <div style="display:flex;flex-direction:column;gap:6px;">
          ${INSTANCE_PRIORITY_MODES.map((m) => `
            <button
              type="button"
              data-cfg-ai-prio="${escapeHtml(m.id)}"
              style="width:100%;text-align:left;padding:9px 12px;border-radius:var(--ds-radius-sm, 8px);border:1px solid ${cfg.instancePriority === m.id ? 'rgba(44,95,138,0.28)' : 'var(--border)'};border-left:3px solid ${cfg.instancePriority === m.id ? 'var(--accent)' : 'transparent'};background:${cfg.instancePriority === m.id ? 'var(--accent-soft)' : 'var(--bg-app)'};color:var(--text-main);cursor:pointer;"
            >
              <div style="font-size:13.5px;font-weight:${cfg.instancePriority === m.id ? '700' : '600'};color:${cfg.instancePriority === m.id ? 'var(--accent)' : 'var(--text-main)'};">
                ${escapeHtml(m.label)}
              </div>
              <div class="row-sub" style="margin-top:2px;">${escapeHtml(m.desc)}</div>
            </button>
          `).join('')}
        </div>
      </div>

      <div class="settings-card">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;margin-bottom:4px;">
          <div class="row-title">Instância 1 — Pro (Créditos US$ 10/mês • Projeto A)</div>
          <label style="display:inline-flex;align-items:center;gap:6px;font-size:13px;font-weight:600;cursor:pointer;">
            <input type="checkbox" id="cfg-ai-pro-enabled" ${cfg.proEnabled ? 'checked' : ''} />
            <span>Ativa</span>
          </label>
        </div>
        <p class="row-sub" style="margin: 0 0 10px;">
          Chave do projeto vinculado aos créditos mensais da conta Google AI Pro (Tier 1). Protegida por teto local mensal para nunca ultrapassar seus US$ 10 de crédito.
        </p>

        <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:10px;">
          <input
            type="${showProKeyPlain ? 'text' : 'password'}"
            class="map-text-input"
            id="cfg-ai-pro-key"
            value="${escapeHtml(cfg.proApiKey)}"
            placeholder="Cole aqui a chave Pro (AIza...)"
            autocomplete="off"
            spellcheck="false"
            style="flex:1;min-width:190px;"
          />
          <button type="button" class="secondary-btn" id="cfg-ai-pro-eye">${showProKeyPlain ? 'Ocultar' : 'Mostrar'}</button>
        </div>

        <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;margin-bottom:10px;padding:9px 10px;border-radius:8px;border:1px solid var(--border);background:var(--bg-app);">
          <div style="min-width:0;flex:1;">
            <div style="font-size:12.8px;font-weight:700;">Trava mensal local (mês ${escapeHtml(status.proMonth)})</div>
            <div class="row-sub">
              Estimativa usada: <strong>US$ ${status.proSpentUsd.toFixed(2)}</strong> de <strong>US$ ${cfg.proMonthlyBudgetUsd.toFixed(2)}</strong> (${budgetPct}% • ${status.proMonthlyRequests} req.)
            </div>
          </div>
          <label style="display:inline-flex;align-items:center;gap:6px;font-size:12.5px;font-weight:600;">
            <span>Teto US$:</span>
            <input
              type="number"
              id="cfg-ai-pro-budget"
              class="map-text-input"
              min="0.5"
              max="10"
              step="0.5"
              value="${cfg.proMonthlyBudgetUsd.toFixed(2)}"
              style="width:82px;min-height:32px;"
            />
          </label>
        </div>

        ${status.proPausedThisMonth ? `
          <div style="margin-bottom:10px;padding:8px 10px;border-radius:8px;border:1px solid rgba(217,119,6,0.45);background:rgba(245,158,11,0.12);font-size:12.6px;display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
            <span><strong>Pro estacionada neste mês:</strong> ${escapeHtml(status.proPausedReason || 'Limite atingido.')}</span>
            <button type="button" class="secondary-btn" id="cfg-ai-pro-unpause">Reativar Pro</button>
          </div>
        ` : ''}

        <div class="browser-actions" style="margin-bottom:0;">
          <button type="button" class="primary-btn" id="cfg-ai-pro-save">Salvar Pro</button>
          <button type="button" class="secondary-btn" id="cfg-ai-pro-test" ${testingInstance ? 'disabled' : ''}>
            ${testingInstance === 'pro' ? 'Testando Pro...' : 'Testar Pro'}
          </button>
          ${cfg.proApiKey ? '<button type="button" class="danger-btn" id="cfg-ai-pro-remove">Remover</button>' : ''}
        </div>
        ${proTestMsg ? `
          <div style="margin-top:8px;font-size:12.8px;font-weight:600;line-height:1.45;word-break:break-word;color:${proTestMsg.startsWith('Erro') ? '#c62828' : 'var(--accent)'};">
            ${escapeHtml(proTestMsg)}
          </div>
        ` : ''}
      </div>

      <div class="settings-card">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;margin-bottom:4px;">
          <div class="row-title">Instância 2 — Free Tier (Gratuita • Projeto B)</div>
          <label style="display:inline-flex;align-items:center;gap:6px;font-size:13px;font-weight:600;cursor:pointer;">
            <input type="checkbox" id="cfg-ai-free-enabled" ${cfg.freeEnabled ? 'checked' : ''} />
            <span>Ativa</span>
          </label>
        </div>
        <p class="row-sub" style="margin: 0 0 10px;">
          Chave de um projeto <strong>sem faturamento vinculado</strong> no Google AI Studio. Assume automaticamente como reserva gratuita se a Instância Pro pausar ou acabar os créditos.
        </p>

        <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:10px;">
          <input
            type="${showFreeKeyPlain ? 'text' : 'password'}"
            class="map-text-input"
            id="cfg-ai-free-key"
            value="${escapeHtml(cfg.freeApiKey)}"
            placeholder="Cole aqui a chave Free Tier (AIza...)"
            autocomplete="off"
            spellcheck="false"
            style="flex:1;min-width:190px;"
          />
          <button type="button" class="secondary-btn" id="cfg-ai-free-eye">${showFreeKeyPlain ? 'Ocultar' : 'Mostrar'}</button>
        </div>

        <div class="browser-actions" style="margin-bottom:0;">
          <button type="button" class="primary-btn" id="cfg-ai-free-save">Salvar Free</button>
          <button type="button" class="secondary-btn" id="cfg-ai-free-test" ${testingInstance ? 'disabled' : ''}>
            ${testingInstance === 'free' ? 'Testando Free...' : 'Testar Free'}
          </button>
          ${cfg.freeApiKey ? '<button type="button" class="danger-btn" id="cfg-ai-free-remove">Remover</button>' : ''}
        </div>
        ${freeTestMsg ? `
          <div style="margin-top:8px;font-size:12.8px;font-weight:600;line-height:1.45;word-break:break-word;color:${freeTestMsg.startsWith('Erro') ? '#c62828' : 'var(--accent)'};">
            ${escapeHtml(freeTestMsg)}
          </div>
        ` : ''}
      </div>

      <div class="settings-card">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;margin-bottom:4px;">
          <div class="row-title">Leitura em Voz Alta — Gemini TTS (Vozes Neurais IA)</div>
          <label style="display:inline-flex;align-items:center;gap:6px;font-size:13px;font-weight:600;cursor:pointer;">
            <input type="checkbox" id="cfg-tts-cloud-enabled" ${ttsCfg.enabled ? 'checked' : ''} />
            <span>Ativo</span>
          </label>
        </div>
        <p class="row-sub" style="margin:0 0 8px;">
          Usa diretamente a <strong>API nativa do Gemini TTS</strong> (<code>gemini-3.8-flash-lite-tts</code> e <code>gemini-3.8-flash-tts</code>) com as mesmas chaves <strong>Free Tier</strong> e <strong>Pro</strong> configuradas acima — sem precisar de OAuth2 do Google Cloud. Se ficar sem internet ou sem cota, alterna sozinho para a <strong>voz local do Android</strong>.
        </p>

        <div style="padding:8px 10px;border-radius:8px;border:1px solid var(--border);background:var(--bg-app);font-size:12.6px;margin-bottom:10px;display:flex;flex-direction:column;gap:4px;">
          <div>
            <strong>Status atual:</strong>
            <span style="color:${ttsStatus.availableNow ? '#15803d' : '#b45309'};font-weight:700;">
              ${ttsStatus.availableNow
                ? (ttsStatus.keySource === 'free'
                  ? 'Gemini TTS pronto (Instância Free • Gratuita)'
                  : (ttsStatus.keySource === 'pro'
                    ? 'Gemini TTS pronto (Instância Pro • Créditos)'
                    : 'Gemini TTS pronto'))
                : 'Contingência Android Local ativa'}
            </span>
          </div>
          ${!ttsStatus.availableNow && ttsStatus.reason ? `<div class="row-sub">${escapeHtml(ttsStatus.reason)}</div>` : ''}
          <div class="row-sub">
            Mês ${escapeHtml(ttsStatus.month)}: <strong>${ttsStatus.totalBytes.toLocaleString('pt-BR')}</strong> caracteres (${ttsStatus.requests} req. • Free: ${ttsStatus.freeRequests || 0} • Pro: ${ttsStatus.proRequests || 0}) •
            Custo Pro TTS: <strong>US$ ${ttsStatus.cloudTtsUsd.toFixed(3)}</strong>
          </div>
        </div>

        <label style="display:flex;align-items:flex-start;gap:8px;font-size:12.8px;margin-bottom:10px;cursor:pointer;">
          <input type="checkbox" id="cfg-tts-allow-pro" ${ttsCfg.allowProCreditsAfterFreeTier ? 'checked' : ''} style="margin-top:2px;" />
          <span>Permitir uso da Instância Pro (até o teto mensal de US$ ${cfg.proMonthlyBudgetUsd.toFixed(2)}) na leitura em voz alta. Se desmarcado, usa apenas a Instância Free Tier gratuita (US$ 0,00) com contingência Android local.</span>
        </label>

        ${ttsStatus.pausedThisMonth ? `
          <div style="margin-bottom:10px;padding:8px 10px;border-radius:8px;border:1px solid rgba(217,119,6,0.45);background:rgba(245,158,11,0.12);font-size:12.5px;display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
            <span><strong>Gemini TTS pausado neste mês:</strong> ${escapeHtml(ttsStatus.pausedReason || 'Limite atingido.')}</span>
            <button type="button" class="secondary-btn" id="cfg-tts-unpause">Reativar Gemini TTS</button>
          </div>
        ` : ''}

        <div class="browser-actions" style="margin-bottom:0;">
          <button type="button" class="secondary-btn" id="cfg-tts-test" ${testingInstance ? 'disabled' : ''}>
            ${testingInstance === 'tts' ? 'Testando Gemini TTS...' : 'Testar Gemini TTS'}
          </button>
        </div>
        ${ttsTestMsg ? `
          <div style="margin-top:8px;font-size:12.6px;font-weight:600;line-height:1.45;word-break:break-word;color:${ttsTestMsg.startsWith('Erro') ? '#c62828' : 'var(--accent)'};">
            ${escapeHtml(ttsTestMsg)}
          </div>
        ` : ''}
      </div>

      <div class="settings-card">
        <div class="row-title">Ritmo de Segundo Plano (Proteção Anti-429)</div>
        <p class="row-sub" style="margin: 4px 0 10px;">
          Define o ritmo máximo de requisições por minuto (RPM) para tarefas automáticas e reserva uma fatia da cota diária gratuita para o seu uso manual.
        </p>
        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(145px,1fr));gap:8px;margin-bottom:10px;">
          <label style="display:flex;flex-direction:column;gap:4px;font-size:12.5px;">
            <span class="row-sub">Máx. RPM (Pro)</span>
            <input type="number" id="cfg-ai-bg-rpm-pro" class="map-text-input" min="1" max="60" value="${cfg.bgMaxRpmPro}" />
          </label>
          <label style="display:flex;flex-direction:column;gap:4px;font-size:12.5px;">
            <span class="row-sub">Máx. RPM (Free)</span>
            <input type="number" id="cfg-ai-bg-rpm-free" class="map-text-input" min="1" max="15" value="${cfg.bgMaxRpmFree}" />
          </label>
          <label style="display:flex;flex-direction:column;gap:4px;font-size:12.5px;">
            <span class="row-sub">Reserva manual Free (%)</span>
            <input type="number" id="cfg-ai-bg-reserve" class="map-text-input" min="0" max="80" value="${cfg.bgReserveFreePct}" />
          </label>
        </div>
        <button type="button" class="secondary-btn" id="cfg-ai-bg-save">Salvar ritmo de segundo plano</button>
      </div>

      <div class="settings-card">
        <div class="row-title">Consumo Hoje (${escapeHtml(usage.date)} • Reset 05:00 BRT)</div>
        <p class="row-sub" style="margin: 4px 0 10px;">
          Pro hoje: <strong>${proDaily.requests}</strong> req. (${proDaily.totalTokens.toLocaleString('pt-BR')} tokens) •
          Free hoje: <strong>${freeDaily.requests}</strong> req. (${freeDaily.totalTokens.toLocaleString('pt-BR')} tokens).
        </p>
        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:8px;">
          ${FREE_TIER_MODELS.map((m) => {
            const u = usage.byModel[m.id] || { requests: 0, inputTokens: 0, outputTokens: 0, cachedTokens: 0 };
            const uPro = (proDaily.byModel && proDaily.byModel[m.id]) ? proDaily.byModel[m.id].requests : 0;
            const uFree = (freeDaily.byModel && freeDaily.byModel[m.id]) ? freeDaily.byModel[m.id].requests : 0;
            return `
              <div style="padding:10px 12px;border-radius:var(--v3-radius-card, 10px);border:1px solid var(--border);background:var(--bg-app);font-size:13px;">
                <strong style="color:var(--accent);">${escapeHtml(m.id)}</strong>
                <div style="margin-top:4px;">Total: <strong>${u.requests}</strong> (Pro: ${uPro} • Free: ${uFree})</div>
                <div class="row-sub">Tokens: ${(u.inputTokens + u.outputTokens).toLocaleString('pt-BR')}${u.cachedTokens ? ` • Cache: ${u.cachedTokens.toLocaleString('pt-BR')}` : ''}</div>
              </div>
            `;
          }).join('')}
        </div>
      </div>

      <div class="settings-card">
        <div class="setting-row" style="padding:0;">
          <div>
            <div class="row-title">Estudos salvos da IA</div>
            <div class="row-sub">${sessions.length} conversa(s) salva(s) neste aparelho</div>
          </div>
          <button type="button" class="danger-btn" id="cfg-ai-clear-sessions" ${sessions.length ? '' : 'disabled'}>
            Limpar salvos
          </button>
        </div>
      </div>
    `;

    bindEvents(cfg);
  }

  function bindEvents(cfg) {
    modal.body.querySelectorAll('[data-cfg-ai-prio]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const nextPrio = btn.getAttribute('data-cfg-ai-prio') || 'pro_first';
        updateGeminiConfig({ instancePriority: nextPrio });
        eventBus.emit(EVENTS.TOAST, 'Prioridade entre instâncias atualizada.');
        render();
      });
    });

    modal.body.querySelector('#cfg-ai-pro-enabled')?.addEventListener('change', (ev) => {
      updateGeminiConfig({ proEnabled: Boolean(ev.target.checked) });
      render();
    });

    modal.body.querySelector('#cfg-ai-free-enabled')?.addEventListener('change', (ev) => {
      updateGeminiConfig({ freeEnabled: Boolean(ev.target.checked) });
      render();
    });

    modal.body.querySelector('#cfg-ai-pro-eye')?.addEventListener('click', () => {
      const inp = modal.body.querySelector('#cfg-ai-pro-key');
      if (inp) updateGeminiConfig({ proApiKey: inp.value });
      showProKeyPlain = !showProKeyPlain;
      render();
    });

    modal.body.querySelector('#cfg-ai-free-eye')?.addEventListener('click', () => {
      const inp = modal.body.querySelector('#cfg-ai-free-key');
      if (inp) updateGeminiConfig({ freeApiKey: inp.value });
      showFreeKeyPlain = !showFreeKeyPlain;
      render();
    });

    modal.body.querySelector('#cfg-ai-pro-save')?.addEventListener('click', () => {
      const inp = modal.body.querySelector('#cfg-ai-pro-key');
      const budInp = modal.body.querySelector('#cfg-ai-pro-budget');
      const val = inp ? inp.value.trim() : '';
      const budget = budInp ? Number(budInp.value) : cfg.proMonthlyBudgetUsd;
      const savedCfg = updateGeminiConfig({ proApiKey: val, proMonthlyBudgetUsd: budget });
      proTestMsg = val
        ? `Instância Pro salva (teto local US$ ${savedCfg.proMonthlyBudgetUsd.toFixed(2)}).`
        : 'Chave Pro removida.';
      eventBus.emit(EVENTS.TOAST, proTestMsg);
      render();
    });

    modal.body.querySelector('#cfg-ai-pro-remove')?.addEventListener('click', () => {
      updateGeminiConfig({ proApiKey: '' });
      proTestMsg = 'Chave Pro removida deste aparelho.';
      eventBus.emit(EVENTS.TOAST, proTestMsg);
      render();
    });

    modal.body.querySelector('#cfg-ai-pro-unpause')?.addEventListener('click', () => {
      resetMonthlyProPause();
      proTestMsg = 'Instância Pro reativada para este mês.';
      eventBus.emit(EVENTS.TOAST, proTestMsg);
      render();
    });

    modal.body.querySelector('#cfg-ai-pro-test')?.addEventListener('click', async () => {
      const inp = modal.body.querySelector('#cfg-ai-pro-key');
      const budInp = modal.body.querySelector('#cfg-ai-pro-budget');
      if (inp) {
        updateGeminiConfig({
          proApiKey: inp.value.trim(),
          proMonthlyBudgetUsd: Number(budInp?.value) || cfg.proMonthlyBudgetUsd
        });
      }
      testingInstance = 'pro';
      proTestMsg = 'Testando Instância Pro com gemini-3.5-flash-lite...';
      render();
      try {
        const res = await testGeminiConnection({ instance: 'pro' });
        resetMonthlyProPause();
        if (!isModalOpen()) return;
        testingInstance = '';
        proTestMsg = `Instância Pro OK (${res.modelId}): resposta "${res.reply}".`;
      } catch (err) {
        logInstanceTestError('pro', err);
        if (!isModalOpen()) return;
        testingInstance = '';
        proTestMsg = `Erro na Pro: ${(err && err.message) || 'Falha na conexão.'}`;
      }
      if (isModalOpen() && isTabActive('gemini')) render();
    });

    modal.body.querySelector('#cfg-ai-free-save')?.addEventListener('click', () => {
      const inp = modal.body.querySelector('#cfg-ai-free-key');
      const val = inp ? inp.value.trim() : '';
      updateGeminiConfig({ freeApiKey: val });
      freeTestMsg = val ? 'Chave Free Tier salva localmente.' : 'Chave Free Tier removida.';
      eventBus.emit(EVENTS.TOAST, freeTestMsg);
      render();
    });

    modal.body.querySelector('#cfg-ai-free-remove')?.addEventListener('click', () => {
      updateGeminiConfig({ freeApiKey: '' });
      freeTestMsg = 'Chave Free Tier removida deste aparelho.';
      eventBus.emit(EVENTS.TOAST, freeTestMsg);
      render();
    });

    modal.body.querySelector('#cfg-ai-free-test')?.addEventListener('click', async () => {
      const inp = modal.body.querySelector('#cfg-ai-free-key');
      if (inp) updateGeminiConfig({ freeApiKey: inp.value.trim() });
      testingInstance = 'free';
      freeTestMsg = 'Testando Instância Free Tier com gemini-3.5-flash-lite...';
      render();
      try {
        const res = await testGeminiConnection({ instance: 'free' });
        if (!isModalOpen()) return;
        testingInstance = '';
        freeTestMsg = `Instância Free OK (${res.modelId}): resposta "${res.reply}".`;
      } catch (err) {
        logInstanceTestError('free', err);
        if (!isModalOpen()) return;
        testingInstance = '';
        freeTestMsg = `Erro na Free: ${(err && err.message) || 'Falha na conexão.'}`;
      }
      if (isModalOpen() && isTabActive('gemini')) render();
    });

    googleCloudSection.bindEvents(modal.body);

    modal.body.querySelector('#cfg-tts-cloud-enabled')?.addEventListener('change', (ev) => {
      updateCloudTtsConfig({ enabled: Boolean(ev.target.checked) });
      eventBus.emit(EVENTS.TOAST, ev.target.checked ? 'Google Cloud TTS ativado.' : 'Cloud TTS desativado (usando Android local).');
      render();
    });

    modal.body.querySelector('#cfg-tts-allow-pro')?.addEventListener('change', (ev) => {
      updateCloudTtsConfig({ allowProCreditsAfterFreeTier: Boolean(ev.target.checked) });
      render();
    });

    modal.body.querySelector('#cfg-tts-unpause')?.addEventListener('click', () => {
      resetCloudTtsMonthlyPause();
      ttsTestMsg = 'Cloud TTS reativado para este mês.';
      eventBus.emit(EVENTS.TOAST, ttsTestMsg);
      render();
    });

    modal.body.querySelector('#cfg-tts-test')?.addEventListener('click', async () => {
      testingInstance = 'tts';
      ttsTestMsg = 'Testando Google Cloud Text-to-Speech via OAuth 2.0 (pt-BR-Neural2-A)...';
      render();
      try {
        const res = await testCloudTtsConnection();
        if (!isModalOpen()) return;
        testingInstance = '';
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
        testingInstance = '';
        ttsTestMsg = `Erro: ${(err && err.message) || 'Falha ao testar Cloud TTS.'}`;
      }
      if (isModalOpen() && isTabActive('gemini')) render();
    });

    modal.body.querySelector('#cfg-ai-bg-save')?.addEventListener('click', () => {
      const rpmPro = Number(modal.body.querySelector('#cfg-ai-bg-rpm-pro')?.value) || 12;
      const rpmFree = Number(modal.body.querySelector('#cfg-ai-bg-rpm-free')?.value) || 4;
      const reserve = Number(modal.body.querySelector('#cfg-ai-bg-reserve')?.value);
      updateGeminiConfig({
        bgMaxRpmPro: rpmPro,
        bgMaxRpmFree: rpmFree,
        bgReserveFreePct: Number.isFinite(reserve) ? reserve : 30
      });
      eventBus.emit(EVENTS.TOAST, 'Ritmo de segundo plano salvo.');
      render();
    });

    modal.body.querySelector('#cfg-ai-clear-sessions')?.addEventListener('click', () => {
      const all = listSavedAiSessions();
      for (const s of all) {
        if (s && s.id) deleteSavedAiSession(s.id);
      }
      patchWorkspaceState('gemini_ai', { sessionId: '', view: 'chat', scrollTop: 0 });
      flushWorkspaceState();
      eventBus.emit(EVENTS.TOAST, `${all.length} estudo(s) da IA removido(s).`);
      render();
    });
  }

  return { render };
}

// FIM settings-ai-tab.js

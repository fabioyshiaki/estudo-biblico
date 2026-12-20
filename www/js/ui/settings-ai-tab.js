/**
 * Aba "Assistente IA" de Configurações — Focada no Gemini Dual-Instance (Pro + Free Tier).
 * Os serviços do Google Cloud (OAuth 2.0, Cloud TTS, STT, Tradução, Vision, Maps) foram
 * organizados na aba dedicada "Google Cloud" para manter cada tela limpa e rápida.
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

export function createAiSettingsTab({ modal, isModalOpen, isTabActive, switchToTab }) {
  let showProKeyPlain = false;
  let showFreeKeyPlain = false;
  let testingInstance = ''; // '' | 'pro' | 'free'
  let proTestMsg = '';
  let freeTestMsg = '';
  // Assistente IA opção C (Fabio, 19/12/2026): lista única compacta,
  // grupos nascendo fechados (§4.23), um aberto por vez.
  let openAiGroup = '';

  function aiGroupHtml(id, title, summary, bodyHtml) {
    const open = openAiGroup === id;
    return `
      <div class="cfg-row-group${open ? ' is-open' : '' }">
        <button type="button" data-ai-group="${id}" aria-expanded="${open}" class="cfg-row-group-head">
          <span class="cfg-row-group-title">${escapeHtml(title)}</span>
          <span class="cfg-row-group-summary">${escapeHtml(summary)}</span>
          <span class="cfg-row-group-chev">${open ? '&#8743;' : '&#8744;'}</span>
        </button>
        ${open ? `<div class="cfg-row-group-body">${bodyHtml}</div>` : ''}
      </div>`;
  }

  function render() {
    const cfg = getGeminiConfig();
    const status = getDualInstanceStatusSnapshot();
    const usage = getDailyUsageSnapshot();
    const sessions = listSavedAiSessions();
    const proDaily = (usage.byInstance && usage.byInstance.pro) || { requests: 0, totalTokens: 0, byModel: {} };
    const freeDaily = (usage.byInstance && usage.byInstance.free) || { requests: 0, totalTokens: 0, byModel: {} };
    const budgetPct = cfg.proMonthlyBudgetUsd > 0
      ? Math.min(100, Math.round((status.proSpentUsd / cfg.proMonthlyBudgetUsd) * 100))
      : 0;

    let activeBadgeText = 'Nenhuma chave Gemini configurada';
    let activeBannerClass = 'is-err';
    let activeBadgeColor = '#b91c1c';
    if (status.activePrimary === 'pro') {
      activeBadgeText = 'Ativa agora: Instância Pro (Créditos Tier 1)';
      activeBannerClass = 'is-warn';
      activeBadgeColor = '#b45309';
    } else if (status.activePrimary === 'free') {
      activeBadgeText = status.isUsingFailoverToFree
        ? 'Failover ativo: Instância Free Tier (Pro pausada/indisponível)'
        : 'Ativa agora: Instância Free Tier (Gratuita)';
      activeBannerClass = 'is-ok';
      activeBadgeColor = '#15803d';
    }

    const prioMode = INSTANCE_PRIORITY_MODES.find((m) => m.id === cfg.instancePriority);
    const prioShort = {
      pro_first: 'Pro primeiro',
      smart_economy: 'Economia inteligente',
      pro_only: 'Somente Pro',
      free_only: 'Somente Free'
    }[cfg.instancePriority] || 'Pro primeiro';
    const ativaShort = status.activePrimary === 'pro' ? 'Pro'
      : status.activePrimary === 'free' ? 'Free Tier' : 'nenhuma';
    const roteamentoSummary = `${prioShort} \u00b7 ativa: ${ativaShort}`;
    const proSummary = cfg.proApiKey
      ? `US$ ${status.proSpentUsd.toFixed(2).replace('.', ',')} de US$ ${cfg.proMonthlyBudgetUsd.toFixed(2).replace('.', ',')} no mês \u00b7 ${status.proMonthlyRequests.toLocaleString('pt-BR')} requisições${cfg.proEnabled ? '' : ' \u00b7 desligada'}`
      : 'Sem chave configurada';
    const freeSummary = cfg.freeApiKey
      ? (cfg.freeEnabled ? 'Reserva gratuita automática' : 'Desligada')
      : 'Sem chave configurada';
    const ritmoSummary = `Pro ${cfg.bgMaxRpmPro} RPM \u00b7 Free ${cfg.bgMaxRpmFree} RPM \u00b7 reserva manual ${cfg.bgReserveFreePct}%`;
    const consumoSummary = `${(proDaily.requests + freeDaily.requests).toLocaleString('pt-BR')} requisições \u00b7 reset 05:00 BRT`;
    const estudosSummary = `${sessions.length.toLocaleString('pt-BR')} ${Number(sessions.length)===1?'conversa':'conversas'} neste aparelho`;

    const roteamentoBody = `
        <div style="display:flex;justify-content:flex-end;margin-bottom:8px;">
          <button type="button" class="secondary-btn" id="cfg-ai-goto-gcloud" style="font-size:12px;padding:4px 10px;">
            Voz e Google Cloud &rsaquo;
          </button>
        </div>

        <div class="cfg-status-banner ${activeBannerClass}" style="margin-bottom:10px;font-weight:700;color:${activeBadgeColor};">
          ${escapeHtml(activeBadgeText)}
        </div>

        <div class="section-label" style="margin-bottom:6px;">Prioridade de roteamento</div>
        <div class="cfg-grid-2">
          ${INSTANCE_PRIORITY_MODES.map((m) => `
            <button
              type="button"
              class="cfg-prio-btn${cfg.instancePriority === m.id ? ' is-active' : ''}"
              data-cfg-ai-prio="${escapeHtml(m.id)}"
            >
              <span class="cfg-prio-btn-title">${escapeHtml(m.label)}</span>
              <span class="row-sub">${escapeHtml(m.desc)}</span>
            </button>
          `).join('')}
        </div>
    `;

    const proBody = `
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:4px;">
            <div class="row-title">Instância 1 — Pro (Projeto A)</div>
            <input type="checkbox" class="cfg-switch" id="cfg-ai-pro-enabled" ${cfg.proEnabled ? 'checked' : ''} aria-label="Ativar Instância Pro" />
          </div>
          <p class="row-sub" style="margin:0 0 10px;">
            Créditos mensais da conta Google AI Pro (US$ 10/mês) com trava local de segurança.
          </p>

          <div style="display:flex;gap:6px;align-items:center;margin-bottom:10px;">
            <input
              type="${showProKeyPlain ? 'text' : 'password'}"
              class="cfg-input"
              id="cfg-ai-pro-key"
              value="${escapeHtml(cfg.proApiKey)}"
              placeholder="Chave Pro (AIza...)"
              autocomplete="off"
              spellcheck="false"
              style="flex:1;min-width:0;"
            />
            <button type="button" class="secondary-btn" id="cfg-ai-pro-eye" style="padding:0 10px;height:38px;">${showProKeyPlain ? 'Ocultar' : 'Mostrar'}</button>
          </div>

          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;margin-bottom:10px;padding:8px 10px;border-radius:8px;border:1px solid var(--border);background:var(--bg-app);">
            <div style="min-width:0;flex:1;">
              <div style="font-size:12.2px;font-weight:700;">Trava mensal (${escapeHtml(status.proMonth)})</div>
              <div class="row-sub" style="font-variant-numeric:tabular-nums;">
                <strong>US$ ${status.proSpentUsd.toFixed(2)}</strong> / US$ ${cfg.proMonthlyBudgetUsd.toFixed(2)} (${budgetPct}% • ${status.proMonthlyRequests.toLocaleString('pt-BR')} req.)
              </div>
            </div>
            <label style="display:inline-flex;align-items:center;gap:5px;font-size:12px;font-weight:600;">
              <span>Teto US$</span>
              <input
                type="number"
                id="cfg-ai-pro-budget"
                class="cfg-input"
                min="0.5"
                max="10"
                step="0.5"
                value="${cfg.proMonthlyBudgetUsd.toFixed(2)}"
                style="width:74px;height:32px;min-height:32px;max-height:32px;padding:4px 8px;"
              />
            </label>
          </div>

          ${status.proPausedThisMonth ? `
            <div class="cfg-status-banner is-warn" style="margin-bottom:10px;display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
              <span><strong>Pro pausada:</strong> ${escapeHtml(status.proPausedReason || 'Limite atingido.')}</span>
              <button type="button" class="secondary-btn" id="cfg-ai-pro-unpause">Reativar</button>
            </div>
          ` : ''}

          <div class="browser-actions" style="margin-bottom:0;">
            <button type="button" class="primary-btn" id="cfg-ai-pro-save">Salvar Pro</button>
            <button type="button" class="secondary-btn" id="cfg-ai-pro-test" ${testingInstance ? 'disabled' : ''}>
              ${testingInstance === 'pro' ? 'Testando...' : 'Testar'}
            </button>
            ${cfg.proApiKey ? '<button type="button" class="danger-btn" id="cfg-ai-pro-remove">Remover</button>' : ''}
          </div>
          ${proTestMsg ? `
            <div style="margin-top:8px;font-size:12.4px;font-weight:600;line-height:1.4;word-break:break-word;color:${proTestMsg.startsWith('Erro') ? '#c62828' : 'var(--accent)'};">
              ${escapeHtml(proTestMsg)}
            </div>
          ` : ''}
    `;

    const freeBody = `
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:4px;">
            <div class="row-title">Instância 2 — Free Tier (Projeto B)</div>
            <input type="checkbox" class="cfg-switch" id="cfg-ai-free-enabled" ${cfg.freeEnabled ? 'checked' : ''} aria-label="Ativar Instância Free Tier" />
          </div>
          <p class="row-sub" style="margin:0 0 10px;">
            Chave sem faturamento no Google AI Studio. Assume automaticamente como reserva gratuita.
          </p>

          <div style="display:flex;gap:6px;align-items:center;margin-bottom:10px;">
            <input
              type="${showFreeKeyPlain ? 'text' : 'password'}"
              class="cfg-input"
              id="cfg-ai-free-key"
              value="${escapeHtml(cfg.freeApiKey)}"
              placeholder="Chave Free Tier (AIza...)"
              autocomplete="off"
              spellcheck="false"
              style="flex:1;min-width:0;"
            />
            <button type="button" class="secondary-btn" id="cfg-ai-free-eye" style="padding:0 10px;height:38px;">${showFreeKeyPlain ? 'Ocultar' : 'Mostrar'}</button>
          </div>

          <div class="browser-actions" style="margin-bottom:0;">
            <button type="button" class="primary-btn" id="cfg-ai-free-save">Salvar Free</button>
            <button type="button" class="secondary-btn" id="cfg-ai-free-test" ${testingInstance ? 'disabled' : ''}>
              ${testingInstance === 'free' ? 'Testando...' : 'Testar'}
            </button>
            ${cfg.freeApiKey ? '<button type="button" class="danger-btn" id="cfg-ai-free-remove">Remover</button>' : ''}
          </div>
          ${freeTestMsg ? `
            <div style="margin-top:8px;font-size:12.4px;font-weight:600;line-height:1.4;word-break:break-word;color:${freeTestMsg.startsWith('Erro') ? '#c62828' : 'var(--accent)'};">
              ${escapeHtml(freeTestMsg)}
            </div>
          ` : ''}
    `;

    const ritmoBody = `
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;margin-bottom:6px;">
          <div class="row-title">Proteção Anti-429</div>
          <button type="button" class="secondary-btn" id="cfg-ai-bg-save" style="font-size:12.2px;padding:4px 12px;">Salvar ritmo</button>
        </div>
        <p class="row-sub" style="margin:0 0 10px;">
          Limita requisições por minuto (RPM) em tarefas automáticas e reserva uma fatia da cota gratuita para uso manual.
        </p>
        <div class="cfg-grid-3">
          <label class="cfg-field">
            <span class="cfg-field-lbl">Máx. RPM (Pro)</span>
            <input type="number" id="cfg-ai-bg-rpm-pro" class="cfg-input" min="1" max="60" value="${cfg.bgMaxRpmPro}" />
          </label>
          <label class="cfg-field">
            <span class="cfg-field-lbl">Máx. RPM (Free)</span>
            <input type="number" id="cfg-ai-bg-rpm-free" class="cfg-input" min="1" max="15" value="${cfg.bgMaxRpmFree}" />
          </label>
          <label class="cfg-field">
            <span class="cfg-field-lbl">Reserva manual Free (%)</span>
            <input type="number" id="cfg-ai-bg-reserve" class="cfg-input" min="0" max="80" value="${cfg.bgReserveFreePct}" />
          </label>
        </div>
    `;

    const consumoBody = `
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;margin-bottom:6px;">
          <div class="row-title">Consumo Hoje (${escapeHtml(usage.date)} • Reset 05:00 BRT)</div>
          <span class="row-sub" style="font-variant-numeric:tabular-nums;">
            Pro: <strong>${proDaily.requests.toLocaleString('pt-BR')}</strong> req. (${proDaily.totalTokens.toLocaleString('pt-BR')} tok.) •
            Free: <strong>${freeDaily.requests.toLocaleString('pt-BR')}</strong> req. (${freeDaily.totalTokens.toLocaleString('pt-BR')} tok.)
          </span>
        </div>
        <div class="cfg-grid-3">
          ${FREE_TIER_MODELS.map((m) => {
            const u = usage.byModel[m.id] || { requests: 0, inputTokens: 0, outputTokens: 0, cachedTokens: 0 };
            const uPro = (proDaily.byModel && proDaily.byModel[m.id]) ? proDaily.byModel[m.id].requests : 0;
            const uFree = (freeDaily.byModel && freeDaily.byModel[m.id]) ? freeDaily.byModel[m.id].requests : 0;
            return `
              <div class="cfg-stat-tile">
                <strong style="color:var(--accent);">${escapeHtml(m.id)}</strong>
                <div>Total: <strong>${u.requests.toLocaleString('pt-BR')}</strong> (Pro: ${uPro.toLocaleString('pt-BR')} • Free: ${uFree.toLocaleString('pt-BR')})</div>
                <div class="row-sub">Tokens: ${(u.inputTokens + u.outputTokens).toLocaleString('pt-BR')}${u.cachedTokens ? ` • Cache: ${u.cachedTokens.toLocaleString('pt-BR')}` : ''}</div>
              </div>
            `;
          }).join('')}
        </div>
    `;

    const estudosBody = `
        <div class="setting-row" style="padding:0;">
          <div>
            <div class="row-title">Estudos salvos da IA</div>
            <div class="row-sub">${sessions.length.toLocaleString('pt-BR')} ${Number(sessions.length)===1?'conversa':'conversas'} salva(s) neste aparelho</div>
          </div>
          <button type="button" class="danger-btn" id="cfg-ai-clear-sessions" ${sessions.length ? '' : 'disabled'}>
            Limpar salvos
          </button>
        </div>
    `;

    modal.body.innerHTML = `
      ${aiGroupHtml('roteamento', 'Roteamento', roteamentoSummary, roteamentoBody)}
      ${aiGroupHtml('pro', 'Instância Pro', proSummary, proBody)}
      ${aiGroupHtml('free', 'Instância Free Tier', freeSummary, freeBody)}
      ${aiGroupHtml('ritmo', 'Ritmo de segundo plano', ritmoSummary, ritmoBody)}
      ${aiGroupHtml('consumo', 'Consumo hoje', consumoSummary, consumoBody)}
      ${aiGroupHtml('estudos', 'Estudos salvos', estudosSummary, estudosBody)}
    `;

    modal.body.querySelectorAll('[data-ai-group]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const gid = btn.getAttribute('data-ai-group');
        openAiGroup = openAiGroup === gid ? '' : gid;
        render();
      });
    });

    bindEvents(cfg);
  }

  function bindEvents(cfg) {
    modal.body.querySelector('#cfg-ai-goto-gcloud')?.addEventListener('click', () => {
      if (typeof switchToTab === 'function') switchToTab('gcloud');
    });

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

    // Mostrar/Ocultar só alterna a visibilidade: não salva a chave
    // (salvar é o botão Salvar) nem re-renderiza perdendo o digitado.
    modal.body.querySelector('#cfg-ai-pro-eye')?.addEventListener('click', (ev) => {
      const inp = modal.body.querySelector('#cfg-ai-pro-key');
      if (!inp) return;
      showProKeyPlain = !showProKeyPlain;
      inp.type = showProKeyPlain ? 'text' : 'password';
      ev.currentTarget.textContent = showProKeyPlain ? 'Ocultar' : 'Mostrar';
    });

    modal.body.querySelector('#cfg-ai-free-eye')?.addEventListener('click', (ev) => {
      const inp = modal.body.querySelector('#cfg-ai-free-key');
      if (!inp) return;
      showFreeKeyPlain = !showFreeKeyPlain;
      inp.type = showFreeKeyPlain ? 'text' : 'password';
      ev.currentTarget.textContent = showFreeKeyPlain ? 'Ocultar' : 'Mostrar';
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
      if (!window.confirm('Remover a chave da Instância Pro deste aparelho?')) return;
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
        // Testar a chave NÃO reabre a pausa mensal/teto: reativar é o
        // botão explícito "Reativar" (proteção financeira).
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
      if (!window.confirm('Remover a chave da Instância Free Tier deste aparelho?')) return;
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
      if (!window.confirm(`Limpar os ${all.length.toLocaleString('pt-BR')} ${Number(all.length)===1?'estudo':'estudos'} salvo(s) da IA neste aparelho?`)) return;
      for (const s of all) {
        if (s && s.id) deleteSavedAiSession(s.id);
      }
      patchWorkspaceState('gemini_ai', { sessionId: '', view: 'chat', scrollTop: 0 });
      flushWorkspaceState();
      eventBus.emit(EVENTS.TOAST, `${all.length} ${Number(all.length)===1?'estudo':'estudos'} da IA removido(s).`);
      render();
    });
  }

  return { render };
}

// FIM settings-ai-tab.js

/**
 * Portão de carregamento de módulo de aplicação (.ebapp) — camada ui,
 * lote A21c. Extraído de formats/ebapp.js (que fica só com dados/
 * adaptador): mostra "carregando", carrega o dado e chama render();
 * sem módulo, aviso honesto em pt-BR com "Como instalar" e Tentar de
 * novo. Entrada: elemento, id do módulo, loadFn e renderFn.
 * Saída: função de limpeza (contrato das abas do Estúdio Visual).
 */

import { EBAPP_SPECS, ebappMissingMessage, clearEbAppCache } from '../formats/ebapp.js';
import { sanitizeUserMessage } from '../core/user-facing-error.js';

/**
 * Portão de carregamento para abas: mostra "carregando", carrega o dado do
 * módulo e chama render(); sem módulo, aviso honesto com Tentar de novo.
 * Devolve função de limpeza (contrato das abas do Estúdio Visual).
 */
export function mountEbAppGate(containerEl, id, loadFn, renderFn) {
  let cancelled = false;
  let cleanup = null;
  const spec = EBAPP_SPECS[id] || { rotulo: 'o módulo' };
  const esc = (s) => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  function showLoading() {
    containerEl.innerHTML = `<section class="vs-card"><div class="vs-card-title">Carregando ${esc(spec.rotulo)}…</div></section>`;
  }
  function showError(err) {
    // Proposta 2 da auditoria de frontend (19/12/2026): uma linha +
    // "Como instalar" expansível; Tentar de novo continua visível.
    // Rodada 2, proposta 1 (Fabio aprovou em 19/12/2026): tela inteira
    // vazia sem módulo vira convite centrado — uma frase, uma ação e o
    // detalhe técnico atrás de "Como instalar". (Aviso parcial continua
    // de uma linha, proposta 2 da rodada 1.)
    containerEl.innerHTML = `
      <section class="ebapp-empty-screen" role="alert" style="min-height:55vh;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;gap:12px;padding:32px 24px;box-sizing:border-box;">
        <div style="font-size:28px;" aria-hidden="true">◷</div>
        <div style="font-size:var(--fs-5,20px);font-weight:800;">Falta ${esc(spec.rotulo)}</div>
        <p style="margin:0;max-width:480px;color:var(--text-muted);line-height:1.55;">Com ele, esta tela mostra o conteúdo completo. Sem ele, nada mais aqui funciona.</p>
        <details style="font-weight:600;">
          <summary style="cursor:pointer;color:var(--accent);list-style:none;">Como instalar ▾</summary>
          <p style="margin:8px 0;font-weight:400;max-width:520px;color:var(--text-muted);line-height:1.55;">${esc(sanitizeUserMessage(err, { fallback: ebappMissingMessage(id) }))}</p>
        </details>
        <button type="button" class="vs-chip-btn" data-ebapp-retry="1" style="min-height:44px;padding:10px 22px;">Depois de instalar, tentar de novo</button>
      </section>`;
    containerEl.querySelector('[data-ebapp-retry]')?.addEventListener('click', () => {
      clearEbAppCache(id);
      start();
    });
  }
  async function start() {
    showLoading();
    try {
      await loadFn();
      if (cancelled) return;
      cleanup = renderFn() || null;
    } catch (err) {
      if (!cancelled) showError(err);
    }
  }
  start();
  return () => {
    cancelled = true;
    if (typeof cleanup === 'function') cleanup();
  };
}

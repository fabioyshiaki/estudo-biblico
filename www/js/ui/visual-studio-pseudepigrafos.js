/**
 * EXCLUSÃO PENDENTE (lote A22b, 19/12/2026): arquivo órfão confirmado —
 * 0 importadores ativos (estático, dinâmico e por string) no aplicativo.
 * A publicação por snapshot não exclui arquivo, então ele fica marcado
 * aqui e no registro do lote até haver rota de exclusão; não religar
 * nem importar sem o Fabio pedir. Aba removida a pedido do Fabio em 18/12/2026; não reintroduzir sem ele pedir.
 */
import { mountEbAppGate } from './ebapp-gate.js';
import { loadPseudepigrafos } from '../formats/pseudepigrafos-service.js';
import { buildAutoLoadSentinelHtml, bindAutoLoadSentinel } from '../core/auto-load-more.js';

function esc(s) {
  return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
const FIELD_PT = { introduction: 'Introdução', provenance: 'Origem e data', status: 'Estado do texto', bibliography: 'Bibliografia' };

export function renderPseudepigrafosTab(container) {
  if (!container) return () => {};
  let data = null;
  let selected = null;
  let limit = 60;
  function render() {
    if (!data) return;
    const works = data.obras || [];
    if (!selected) {
      container.innerHTML = `<section class="vs-card"><div class="vs-card-head"><span class="vs-card-title">Pseudoepígrafos (OCP)</span></div>
        <p>${works.length} obras das edições críticas do Online Critical Pseudepigrapha (CC BY 4.0), nos idiomas originais. Títulos e introduções em português; obras curtas com tradução inglesa na fonte também traduzidas — o restante fica no original, declarado em cada obra. Não são texto bíblico nem ARC.</p>
        <input type="search" data-ocp-search placeholder="Buscar obra…" style="width:100%;margin:8px 0;" aria-label="Buscar obra">
        <div data-ocp-list>${works.map((w, i) => `<button type="button" class="vs-chip-btn" data-ocp-work="${i}" style="display:block;width:100%;text-align:left;margin:4px 0;">${esc(w.titulo_pt)} <small>· ${esc(w.lingua || '')} · ${w.unidades.length} unidades${w.traduzida ? ' · tradução pt-BR' : ''}</small></button>`).join('')}</div></section>`;
      container.querySelector('[data-ocp-search]')?.addEventListener('input', (e) => {
        const q = e.target.value.toLowerCase();
        container.querySelectorAll('[data-ocp-work]').forEach((b) => {
          b.style.display = b.textContent.toLowerCase().includes(q) ? '' : 'none';
        });
      });
      container.querySelectorAll('[data-ocp-work]').forEach((b) => b.addEventListener('click', () => {
        selected = works[Number(b.dataset.ocpWork)]; limit = 60; render();
      }));
      return;
    }
    const w = selected;
    const intros = Object.entries(w.intros_pt || {}).map(([k, v]) =>
      `<details style="margin:6px 0;"><summary>${esc(FIELD_PT[k] || k)}</summary><p>${esc(v)}</p></details>`).join('');
    const units = w.unidades.slice(0, limit).map((u) => `<div style="margin:10px 0;">
      <strong>${esc(u.ref)}</strong>
      ${u.pt ? `<p>${esc(u.pt)}</p>` : ''}
      ${u.leituras.map((r) => `<p><small>${esc(r.mss)}</small> ${esc(r.text)}</p>`).join('')}
    </div>`).join('');
    container.innerHTML = `<section class="vs-card"><div class="vs-card-head"><span class="vs-card-title">${esc(w.titulo_pt)}</span></div>
      <p><small>${esc(w.titulo_original || '')} · ${esc(w.lingua || '')} · fonte: Online Critical Pseudepigrapha, CC BY 4.0${w.traduzida ? ' · tradução pt-BR a partir da tradução inglesa da fonte' : ' · texto no original, sem tradução pt-BR nesta obra'}</small></p>
      ${intros}${units}
      ${w.unidades.length > limit ? buildAutoLoadSentinelHtml({ attrs: 'data-ocp-more="1"', text: `Carregando mais unidades (${w.unidades.length - limit} restantes)…` }) : ''}
      <button type="button" class="vs-chip-btn" data-ocp-back="1">← Todas as obras</button></section>`;
    bindAutoLoadSentinel(container, '[data-ocp-more]', () => { const y = container.scrollTop; limit += 120; render(); container.scrollTop = y; });
    container.querySelector('[data-ocp-back]')?.addEventListener('click', () => { selected = null; render(); });
  }
  return mountEbAppGate(container, 'pseudepigrafos-ocp',
    async () => { data = await loadPseudepigrafos(); },
    () => { render(); return () => {}; });
}

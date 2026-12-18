import { CANON_BOOKS } from '../core/canon.js';
import { getAlinhamentosDoVersiculo, getConsultaDoVersiculo } from '../formats/consulta-ponto14-service.js';

function esc(s) {
  return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
const LABEL = { 'ULB-PT': 'ULB pt-BR v6.9 (literal, 2019)', 'ULT-EN': 'ULT inglês (original — sem pt-BR)', 'UST-EN': 'UST inglês (original — sem pt-BR)' };

export function renderConsultaTab(container, opts = {}) {
  if (!container) return () => {};
  const state = { book: opts.initialBook || 43, chapter: opts.initialChapter || 1, verse: opts.initialVerse || 1 };
  let destroyed = false;
  function render(result = null, error = '') {
    if (destroyed) return;
    const options = CANON_BOOKS.map((b) => `<option value="${b.id}"${b.id === state.book ? ' selected' : ''}>${esc(b.name)}</option>`).join('');
    let body = '';
    if (error) body = `<section class="vs-card"><div class="vs-card-title">Módulo não instalado</div><p>${esc(error)}</p></section>`;
    else if (result) {
      const alinh = result.alinh.length
        ? `<div style="display:flex;flex-wrap:wrap;gap:8px;">${result.alinh.map((r) => `<span title="${esc(r.lemma)} ${esc(r.strong)} ${esc(r.morph)}" style="border:1px solid var(--border);border-radius:999px;padding:4px 10px;">${esc(r.greek)} → <strong>${esc(r.portugues)}</strong></span>`).join('')}</div>`
        : '<p>Sem alinhamento neste versículo (a fonte cobre só o Novo Testamento).</p>';
      const consulta = result.consulta.length
        ? result.consulta.map((r) => `<p><strong>${esc(LABEL[r.texto] || r.texto)}${r.faixa && String(r.faixa) !== String(state.verse) ? ` (${esc(r.faixa)})` : ''}:</strong> ${esc(r.conteudo)}</p>`).join('')
        : '<p>Sem texto de consulta neste versículo.</p>';
      body = `<section class="vs-card"><div class="vs-card-head"><span class="vs-card-title">Alinhamento SBLGNT → Almeida 1911 (JFA11)</span></div>
        <p>Edição de 1911 em domínio público, só NT, transfer do espanhol — <strong>não é a ARC moderna</strong>. CC BY 4.0.</p>${alinh}</section>
        <section class="vs-card"><div class="vs-card-head"><span class="vs-card-title">Consulta unfoldingWord (ULT/UST/ULB)</span></div>
        <p>Texto de <strong>consulta</strong>, nunca citação padrão — a ARC é o padrão. CC BY-SA 4.0. Não existe ULT/UST em pt-BR.</p>${consulta}</section>`;
    }
    container.innerHTML = `<section class="vs-card"><div class="vs-card-head"><span class="vs-card-title">Consulta e Alinhamentos</span></div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
        <select data-consulta-book>${options}</select>
        <input data-consulta-chapter type="number" min="1" value="${state.chapter}" style="width:70px;" aria-label="Capítulo">
        <input data-consulta-verse type="number" min="1" value="${state.verse}" style="width:70px;" aria-label="Versículo">
        <button type="button" class="vs-chip-btn" data-consulta-go="1">Consultar</button>
      </div></section>${body}`;
    container.querySelector('[data-consulta-go]')?.addEventListener('click', () => {
      state.book = Number(container.querySelector('[data-consulta-book]')?.value) || 43;
      state.chapter = Math.max(1, Number(container.querySelector('[data-consulta-chapter]')?.value) || 1);
      state.verse = Math.max(1, Number(container.querySelector('[data-consulta-verse]')?.value) || 1);
      load();
    });
  }
  async function load() {
    render();
    try {
      const [alinh, consulta] = await Promise.all([
        getAlinhamentosDoVersiculo(state.book, state.chapter, state.verse).catch((e) => { throw e; }),
        getConsultaDoVersiculo(state.book, state.chapter, state.verse)
      ]);
      render({ alinh, consulta });
    } catch (err) {
      render(null, (err && err.message) || 'Não foi possível ler os módulos instalados no tablet.');
    }
  }
  load();
  return () => { destroyed = true; };
}

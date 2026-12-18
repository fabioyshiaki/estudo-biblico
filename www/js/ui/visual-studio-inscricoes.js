/**
 * Estúdio Visual → Inscrições Antigas (ponto 6, 18/12/2026): 24
 * inscrições (Siloé, Ketef Hinnom, Laquis, Arad, Gezer, Kuntillet
 * Ajrud, estela de Mesa, Deir Alla...) do módulo externo
 * InscricoesAntigas.ebapp — texto diplomático com sinais
 * danificados/restaurados, transliteração, tradução corrida pt-BR no
 * padrão ARC, morfologia por palavra, sintaxe quando a fonte tem e
 * referências da ARC tocáveis pela regra do painel, sem popup.
 * Fonte CC BY-NC 4.0 (uso não comercial, com atribuição) — a licença
 * aparece na tela e fica registrada no AGENTS.md §4.14. Sem módulo,
 * aviso honesto em pt-BR com arquivo e pasta.
 */

import { escapeHtml, formatIntBr, ensureVisualStudioStyles } from './visual-studio-renderers.js';
import { loadInscricoes, ponto6SearchKey } from '../formats/ponto6-bancos.js';
import { clearEbAppCache } from '../formats/ebapp.js';
import { CANON_BOOKS } from '../core/canon.js';

function livroIdDe(ref) {
  const abrev = ponto6SearchKey(ref && ref.livroAbrev);
  const nome = ponto6SearchKey(ref && ref.livro);
  const livro = CANON_BOOKS.find((b) => ponto6SearchKey(b.abbr) === abrev)
    || CANON_BOOKS.find((b) => ponto6SearchKey(b.name) === nome);
  return livro ? livro.id : 0;
}

function ensureInscricoesStyles() {
  if (typeof document === 'undefined' || document.getElementById('vs-inscricoes-styles')) return;
  const style = document.createElement('style');
  style.id = 'vs-inscricoes-styles';
  style.textContent = `
    .ins-muted { color: var(--text-muted, #626d7a); font-size: 12.5px; line-height: 1.5; }
    .ins-search {
      width: 100%; box-sizing: border-box; padding: 9px 12px; border-radius: 999px;
      border: 1px solid var(--border, rgba(0,0,0,.18)); background: var(--bg-app, #f7f5f0);
      color: var(--text-main, #1f242b); font-size: 13.5px; font-family: inherit;
    }
    .ins-rtl {
      direction: rtl; text-align: right; font-size: 17px; line-height: 1.9;
      overflow-wrap: anywhere; unicode-bidi: plaintext;
    }
    .ins-translit { font-size: 12.5px; line-height: 1.6; overflow-wrap: anywhere; letter-spacing: .02em; }
    .ins-traducao { font-size: 14px; line-height: 1.65; overflow-wrap: anywhere; }
    .ins-linha { border-top: 1px solid var(--border, rgba(0,0,0,.09)); padding: 8px 2px; }
    .ins-linha:first-of-type { border-top: 0; }
    .ins-palavra {
      display: inline-flex; flex-direction: column; align-items: center; gap: 1px;
      margin: 2px; padding: 5px 8px; border-radius: 8px;
      border: 1px solid var(--border, rgba(0,0,0,.14)); background: var(--bg-app, #f7f5f0);
      max-width: 100%;
    }
    .ins-palavra-forma { direction: rtl; font-size: 16px; line-height: 1.4; }
    .ins-palavra-glosa { font-size: 11.5px; color: var(--text-muted, #626d7a); text-align: center; overflow-wrap: anywhere; }
    .ins-details summary { cursor: pointer; font-weight: 700; font-size: 13px; padding: 4px 0; }
    .ins-credit { font-size: 11.5px; color: var(--text-muted, #626d7a); line-height: 1.55; overflow-wrap: anywhere; }
    .ins-arc { font-style: italic; font-size: 13.5px; line-height: 1.6; color: var(--text-muted, #626d7a); }
  `;
  document.head.appendChild(style);
}

function searchControlsHtml(query) {
  return `<section class="vs-card">
    <input type="search" class="ins-search" data-ins-search="1"
      placeholder="Buscar inscrição (ex.: Siloé, Laquis, Mesa, Ezequias)…"
      value="${escapeHtml(query)}" autocomplete="off">
  </section>`;
}

function creditHtml(meta) {
  const partes = [];
  if (meta.atribuicao) partes.push(escapeHtml(meta.atribuicao));
  if (meta.licenca) partes.push(`Licença: ${escapeHtml(meta.licenca)}`);
  if (meta.fonte) partes.push(`Fonte: ${escapeHtml(meta.fonte)}`);
  if (meta.traducao) partes.push(escapeHtml(meta.traducao));
  if (!partes.length) return '';
  return `<section class="vs-card"><div class="vs-card-title">Fonte e licença</div>
    <div class="ins-credit">${partes.join('<br>')}</div></section>`;
}

function metaLineHtml(insc) {
  const bits = [insc.sitio, insc.objeto, insc.lingua, insc.data].filter(Boolean);
  const refs = [];
  if (insc.referenciaKAI) refs.push(`KAI ${insc.referenciaKAI}`);
  if (insc.paginaAhituv) refs.push(`Aḥituv p. ${insc.paginaAhituv}`);
  if (insc.anotacao) refs.push(insc.anotacao);
  return `<div class="ins-muted">${escapeHtml(bits.join(' • '))}${refs.length ? `<br>${escapeHtml(refs.join(' • '))}` : ''}</div>`;
}

function referenciasHtml(insc) {
  const refs = Array.isArray(insc.referenciasBiblicas) ? insc.referenciasBiblicas : [];
  if (!refs.length) return '';
  return `<section class="vs-card">
    <div class="vs-card-head"><span class="vs-card-title">Referências na ARC (${refs.length})</span>
    <span style="color:var(--text-muted);">toque para abrir na Bíblia</span></div>
    ${refs.map((ref) => `
      <div class="ins-linha">
        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
          <button type="button" class="app-open-ref-btn" data-ins-ref="${livroIdDe(ref)}.${Number(ref.capitulo) || ''}.${Number(ref.versiculoInicial) || 1}"
            ${livroIdDe(ref) ? '' : 'disabled'} title="Abrir na Bíblia">${escapeHtml(ref.referencia || '')}</button>
          ${ref.relacao ? `<span class="ins-muted">${escapeHtml(ref.relacao)}</span>` : ''}
        </div>
        ${ref.textoARC ? `<div class="ins-arc">"${escapeHtml(ref.textoARC)}"</div>` : ''}
        ${ref.motivo ? `<div class="ins-muted">${escapeHtml(ref.motivo)}</div>` : ''}
      </div>`).join('')}
  </section>`;
}

function palavrasHtml(insc) {
  const palavras = Array.isArray(insc.palavras) ? insc.palavras : [];
  if (!palavras.length) return '';
  return `<section class="vs-card">
    <details class="ins-details">
      <summary>Morfologia palavra a palavra (${formatIntBr(palavras.length)})</summary>
      <div class="ins-muted">Forma no texto, glosa em português e análise morfológica da fonte traduzida.</div>
      <div>${palavras.map((p) => `
        <span class="ins-palavra" title="${escapeHtml([p.transliteracao, p.lema ? `lema ${p.lema}` : '', p.morfologiaPt].filter(Boolean).join(' • '))}">
          <span class="ins-palavra-forma">${escapeHtml(p.forma || '')}</span>
          <span class="ins-palavra-glosa">${escapeHtml(p.glosaPt || p.classePt || '')}</span>
        </span>`).join('')}
      </div>
      <div>${palavras.map((p) => `
        <div class="ins-linha ins-muted"><strong>${escapeHtml(p.forma || '')}</strong>
          ${p.transliteracao ? `(${escapeHtml(p.transliteracao)})` : ''}
          ${p.glosaPt ? `— ${escapeHtml(p.glosaPt)}` : ''}
          ${p.morfologiaPt ? `• ${escapeHtml(p.morfologiaPt)}` : ''}
          ${p.lema ? `• lema ${escapeHtml(p.lema)}` : ''}</div>`).join('')}
      </div>
    </details>
  </section>`;
}

function sintaxeHtml(insc) {
  const sintaxe = insc.sintaxe || {};
  if (!sintaxe.disponivel) {
    return `<section class="vs-card"><div class="vs-card-title">Sintaxe</div>
      <div class="ins-muted">A fonte traz só morfologia nesta inscrição, sem árvore sintática.</div></section>`;
  }
  const contagens = sintaxe.contagens || {};
  const nos = Array.isArray(sintaxe.nos) ? sintaxe.nos : [];
  const frases = nos.filter((no) => no.nivel === 'frase');
  return `<section class="vs-card">
    <div class="vs-card-title">Sintaxe</div>
    <div class="ins-muted">${escapeHtml(Object.entries(contagens)
      .map(([nivel, total]) => `${nivel}: ${formatIntBr(total)}`).join(' • '))}</div>
    ${frases.length ? `<details class="ins-details">
      <summary>Frases (${frases.length})</summary>
      ${frases.map((no, idx) => `
        <div class="ins-linha">
          <div class="ins-muted">Frase ${idx + 1} — palavras ${(no.palavras || []).join(', ')}</div>
          <div class="ins-rtl">${escapeHtml(no.textoOriginal || '')}</div>
        </div>`).join('')}
    </details>` : ''}
  </section>`;
}

function detailHtml(banco, insc) {
  const contagens = insc.contagens || {};
  const linhas = Array.isArray(insc.linhas) ? insc.linhas : [];
  return `
    <section class="vs-card">
      <div class="vs-card-head">
        <span class="vs-card-title">${escapeHtml(insc.titulo || '')}</span>
        <button type="button" class="vs-chip-btn" data-ins-back="1">Voltar à lista</button>
      </div>
      ${metaLineHtml(insc)}
      <div class="ins-muted">${formatIntBr(contagens.palavras || 0)} palavras •
        ${formatIntBr(contagens.linhas || 0)} linhas •
        ${formatIntBr(contagens.sinaisDanificados || 0)} sinais danificados •
        ${formatIntBr(contagens.sinaisRestaurados || 0)} restaurados</div>
    </section>
    <section class="vs-card">
      <div class="vs-card-title">Tradução em português (padrão ARC)</div>
      <div class="ins-traducao">${escapeHtml(insc.traducaoPtBR || '')}</div>
      ${insc.notaTraducao ? `<div class="ins-muted">${escapeHtml(insc.notaTraducao)}</div>` : ''}
      ${insc.procedenciaTraducao ? `<div class="ins-credit">${escapeHtml(insc.procedenciaTraducao)}</div>` : ''}
    </section>
    ${referenciasHtml(insc)}
    <section class="vs-card">
      <div class="vs-card-title">Texto diplomático</div>
      <div class="ins-muted">${escapeHtml(banco.meta.legendaDiplomatica || '[letra] = perdida e restaurada; letra com ponto acima = danificada.')}</div>
      <div class="ins-rtl">${escapeHtml(insc.textoDiplomatico || insc.textoOriginal || '')}</div>
      ${insc.transliteracao ? `<div class="vs-card-title" style="margin-top:10px;">Transliteração</div>
        <div class="ins-translit">${escapeHtml(insc.transliteracao)}</div>` : ''}
    </section>
    ${linhas.length ? `<section class="vs-card">
      <details class="ins-details">
        <summary>Linha a linha (${linhas.length})</summary>
        ${linhas.map((linha) => `
          <div class="ins-linha">
            <div class="ins-muted">Linha ${escapeHtml(linha.numero)}</div>
            <div class="ins-rtl">${escapeHtml(linha.textoDiplomatico || linha.textoOriginal || '')}</div>
            ${linha.transliteracao ? `<div class="ins-translit">${escapeHtml(linha.transliteracao)}</div>` : ''}
          </div>`).join('')}
      </details>
    </section>` : ''}
    ${palavrasHtml(insc)}
    ${sintaxeHtml(insc)}
    ${creditHtml(banco.meta)}`;
}

function listHtml(banco, state) {
  const key = ponto6SearchKey(state.query);
  const list = banco.inscricoes.filter((insc) => !key || insc._buscaKey.includes(key));
  // Grade no padrão Festas: cartão padding:12px/radius:10px/barra
  // esquerda 4px, categoria 12px/700 maiúsculas colorida.
  const cor = '#b87333';
  return `
    <section class="vs-card">
      <div class="vs-card-head">
        <span class="vs-card-title">Inscrições Antigas — ${formatIntBr(list.length)} encontrada(s)</span>
        <span style="color:var(--text-muted);">toque numa inscrição para abrir</span>
      </div>
      <div class="ins-muted">Textos da Idade do Ferro em hebraico, moabita e Deir Alla, traduzidos em português no padrão ARC, com morfologia e sintaxe da fonte. Uso não comercial (CC BY-NC 4.0).</div>
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(255px,1fr));gap:9px;">
      ${list.map((insc) => {
        const contagens = insc.contagens || {};
        const refs = Array.isArray(insc.referenciasBiblicas) ? insc.referenciasBiblicas : [];
        return `
        <button type="button" data-ins-open="${escapeHtml(insc.id)}"
          style="text-align:left;cursor:pointer;font-family:inherit;color:inherit;padding:12px;border-radius:10px;border:1px solid var(--border);border-left:4px solid ${cor};background:var(--bg-app);display:flex;flex-direction:column;gap:5px;">
          <span style="font-size:12px;font-weight:700;text-transform:uppercase;color:${cor};">${escapeHtml(insc.lingua || 'Inscrição')}${insc.sintaxe && insc.sintaxe.disponivel ? ' · com sintaxe' : ' · só morfologia'}</span>
          <strong>${escapeHtml(insc.titulo || '')}</strong>
          <span class="ins-muted">${escapeHtml([insc.sitio, insc.data].filter(Boolean).join(' • '))}</span>
          <span class="ins-muted" style="margin-top:auto;">${formatIntBr(contagens.palavras || 0)} palavras${refs.length ? ` • ${refs.map((r) => escapeHtml(r.referencia)).join(', ')}` : ''}</span>
        </button>`;
      }).join('') || '<div class="ins-muted">Nenhuma inscrição encontrada para esta busca.</div>'}
      </div>
    </section>
    ${creditHtml(banco.meta)}`;
}

export function renderInscricoesTab(container, opts = {}) {
  if (!container) return () => {};
  ensureVisualStudioStyles();
  ensureInscricoesStyles();
  const {
    onNavigateVerse = null,
    docked = false,
    registerTopControls = null,
    syncTopControls = null
  } = opts || {};
  const state = { query: '', selectedId: '' };
  let destroyed = false;
  let banco = null;
  let loadError = null;
  let loading = true;

  function notifyTopControls() {
    if (docked && typeof syncTopControls === 'function') {
      syncTopControls({ rebuildDropdown: true });
    }
  }

  function bindSearch(root) {
    const input = root.querySelector('[data-ins-search]');
    if (!input) return;
    input.addEventListener('input', () => {
      state.query = input.value;
      state.selectedId = '';
      render();
    });
  }

  function render() {
    if (destroyed) return;
    container.setAttribute('data-ai-no-translate', '1');
    if (loading) {
      container.innerHTML = `<section class="vs-card"><div class="vs-card-title">Inscrições Antigas</div>
        <div class="ins-muted">Carregando as 24 inscrições traduzidas (padrão ARC)…</div></section>`;
      return;
    }
    if (loadError || !banco) {
      container.innerHTML = `<section class="vs-card"><div class="vs-card-title">Módulo não instalado</div>
        <div class="ins-muted">${escapeHtml((loadError && loadError.message) || 'Não foi possível ler o módulo instalado no tablet.')}</div>
        <div><button type="button" class="vs-chip-btn" data-ins-retry="1">Tentar de novo</button></div></section>`;
      container.querySelector('[data-ins-retry]')?.addEventListener('click', () => load());
      return;
    }
    const selected = banco.inscricoes.find((insc) => insc.id === state.selectedId) || null;
    container.innerHTML = `
      ${docked ? '' : searchControlsHtml(state.query)}
      ${selected ? detailHtml(banco, selected) : listHtml(banco, state)}`;
    bindSearch(container);
    container.querySelectorAll('[data-ins-open]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.selectedId = btn.getAttribute('data-ins-open') || '';
        render();
        notifyTopControls();
      });
    });
    container.querySelector('[data-ins-back]')?.addEventListener('click', () => {
      state.selectedId = '';
      render();
      notifyTopControls();
    });
    container.querySelectorAll('[data-ins-ref]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const [book, chapter, verse] = String(btn.getAttribute('data-ins-ref') || '')
          .split('.').map(Number);
        if (book && chapter && typeof onNavigateVerse === 'function') {
          onNavigateVerse({ book, chapter, verse: verse || 1 });
        }
      });
    });
  }

  function load() {
    loading = true;
    loadError = null;
    render();
    loadInscricoes()
      .then((value) => {
        if (destroyed) return;
        banco = value;
        loading = false;
        render();
        notifyTopControls();
      })
      .catch((err) => {
        if (destroyed) return;
        loading = false;
        loadError = err;
        render();
        notifyTopControls();
      });
  }

  if (docked && typeof registerTopControls === 'function') {
    registerTopControls({
      getLabel: () => {
        const selected = banco
          ? banco.inscricoes.find((insc) => insc.id === state.selectedId) : null;
        if (selected) return selected.titulo;
        return state.query.trim() ? `"${state.query.trim()}"` : '24 inscrições';
      },
      hasDot: () => Boolean(state.query.trim() || state.selectedId),
      buildHtml: () => (loading
        ? `<section class="vs-card"><div class="ins-muted">Carregando as inscrições…</div></section>`
        : (loadError || !banco)
          ? `<section class="vs-card"><div class="ins-muted">${escapeHtml((loadError && loadError.message) || 'Módulo indisponível.')}</div>
              <div><button type="button" class="vs-chip-btn" data-ins-retry="1">Tentar de novo</button></div></section>`
          : searchControlsHtml(state.query)),
      bind: (slotEl) => {
        slotEl.querySelector('[data-ins-retry]')?.addEventListener('click', () => {
          clearEbAppCache('inscricoes-antigas');
          load();
        });
        bindSearch(slotEl);
      }
    });
  }

  load();
  return () => { destroyed = true; };
}

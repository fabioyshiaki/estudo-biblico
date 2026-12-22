/**
 * Estúdio Visual → 613 Mandamentos (dicionário MySword
 * Mandamentos613_PT_ARC_v1.1.dct.mybible instalado; ver
 * formats/ponto5-bancos.js) + HTML dos referentes/falas ACAI usado na
 * seção de Frase e Discurso. Aquifer e ACAI são módulos de dicionário
 * comuns: acesso pelo Dicionário, sem tela própria no Estúdio Visual
 * (decisão do Fabio, 18/12/2026). Sem tradução em tempo de execução;
 * passagem tocável pela regra do painel, sem popup.
 */

import { escapeHtml, formatIntBr, ensureVisualStudioStyles } from './visual-studio-renderers.js';
import { buildAutoLoadSentinelHtml, bindAutoLoadSentinel } from '../core/auto-load-more.js';
import {
  loadMandamentos,
  acaiDadosDoVersiculo,
  parsePonto5Code,
  parsePonto5Range,
  ponto5Code,
  ponto5RefLabel,
  ponto5BookName,
  ponto5SearchKey
} from '../formats/ponto5-bancos.js';

const PAGE_SIZE = 60;

function ensurePonto5Styles() {
  if (typeof document === 'undefined' || document.getElementById('vs-ponto5-styles')) return;
  const style = document.createElement('style');
  style.id = 'vs-ponto5-styles';
  style.textContent = `
    .p5-muted { color: var(--text-muted, #626d7a); font-size: 12.5px; line-height: 1.5; }
    .p5-search {
      width: 100%; box-sizing: border-box; padding: 9px 12px; border-radius: 999px; min-height: 44px;
      border: 1px solid var(--border, rgba(0,0,0,.18)); background: var(--bg-app, #f7f5f0);
      color: var(--text-main, #1f242b); font-size: 13.5px; font-family: inherit;
    }
    .p5-row {
      width: 100%; text-align: left; cursor: pointer; border: 0; background: none;
      border-top: 1px solid var(--border, rgba(0,0,0,.09)); padding: 9px 2px;
      color: var(--text-main, #1f242b); font-family: inherit;
      display: flex; flex-direction: column; gap: 3px;
    }
    .p5-row:first-of-type { border-top: 0; }
    .p5-row-head { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; }
    .p5-row-name { font-weight: 800; font-size: 13.5px; overflow-wrap: anywhere; }
    .p5-row-meta { font-size: 12px; color: var(--text-muted, #626d7a); white-space: nowrap; }
    .p5-row-sub { font-size: 12.5px; color: var(--text-muted, #626d7a); line-height: 1.45; overflow-wrap: anywhere; }
    .p5-chip {
      display: inline-block; margin: 2px; padding: 3px 9px; border-radius: 999px;
      border: 1px solid var(--border, rgba(0,0,0,.2)); background: transparent;
      color: inherit; cursor: pointer; font-size: 12px; font-family: inherit;
    }
    .p5-chip--static { cursor: default; }
    .p5-link {
      border: 0; background: none; padding: 0; cursor: pointer; font: inherit;
      color: var(--accent, #2561a0); text-decoration: underline; text-underline-offset: 2px;
    }
    .p5-texto { font-size: 14px; line-height: 1.65; overflow-wrap: anywhere; }
    .p5-texto p { margin: 0 0 10px; }
    .p5-texto h3 { font-size: 14.5px; margin: 14px 0 6px; }
    .p5-texto ul, .p5-texto ol { margin: 0 0 10px; padding-left: 20px; }
    .p5-credit { font-size: 12px; color: var(--text-muted, #626d7a); line-height: 1.55; }
    .p5-arc { font-style: italic; font-size: 13.5px; line-height: 1.6; }
  `;
  document.head.appendChild(style);
}

function refChipHtml(code) {
  const parsed = parsePonto5Code(code);
  const label = ponto5RefLabel(code);
  if (!parsed || parsed.book < 1 || parsed.book > 66) {
    // Deuterocanônico: sem texto ARC, referência só de leitura.
    return `<span class="app-open-ref-btn" title="Livro deuterocanônico, sem texto na ARC">${escapeHtml(label)}</span>`;
  }
  const verse = parsed.verse || 1;
  return `<button type="button" class="app-open-ref-btn" data-p5-ref="${parsed.book}.${parsed.chapter}.${verse}" title="Abrir na Bíblia">${escapeHtml(label)}</button>`;
}

function bindRefChips(root, onNavigateVerse) {
  root.querySelectorAll('[data-p5-ref]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const [book, chapter, verse] = String(btn.getAttribute('data-p5-ref') || '').split('.').map(Number);
      if (book && chapter && typeof onNavigateVerse === 'function') {
        onNavigateVerse({ book, chapter, verse: verse || 1 });
      }
    });
  });
}

function loadingHtml(titulo, texto) {
  return `<section class="vs-card"><div class="vs-card-title">${escapeHtml(titulo)}</div>
    <div class="p5-muted">${escapeHtml(texto)}</div></section>`;
}

function errorHtml(titulo, err) {
  return `<section class="vs-card"><div class="vs-card-title">${escapeHtml(titulo)}</div>
    <div class="p5-muted">${escapeHtml((err && err.message) || 'Não foi possível ler o módulo instalado no tablet.')}</div>
    <div><button type="button" class="vs-chip-btn" data-p5-retry="1">Tentar de novo</button></div></section>`;
}

function creditHtml(meta) {
  if (!meta || (!meta.atribuicao && !meta.licenca && !meta.fonte)) return '';
  const partes = [];
  if (meta.atribuicao) partes.push(escapeHtml(meta.atribuicao));
  if (meta.licenca) partes.push(`Licença: ${escapeHtml(meta.licenca)}`);
  if (meta.fonte) partes.push(`Fonte: ${escapeHtml(meta.fonte)}`);
  return `<section class="vs-card"><div class="vs-card-title">Fonte e licença</div>
    <div class="p5-credit">${partes.join('<br>')}</div></section>`;
}

function controlsCardHtml(inner) {
  return `<section class="vs-card">${inner}</section>`;
}

/** Casca comum das três abas: estado, carga preguiçosa e 2.ª caixa. */
function createPonto5Tab(container, opts, spec) {
  if (!container) return () => {};
  ensureVisualStudioStyles();
  ensurePonto5Styles();
  const {
    onNavigateVerse = null,
    docked = false,
    registerTopControls = null,
    syncTopControls = null
  } = opts || {};
  let destroyed = false;
  let banco = null;
  let loadError = null;
  let loading = true;

  const api = {
    get banco() { return banco; },
    get destroyed() { return destroyed; },
    onNavigateVerse,
    notifyTopControls(rebuild = true) {
      if (docked && typeof syncTopControls === 'function') {
        syncTopControls({ rebuildDropdown: rebuild });
      }
    },
    render() {
      if (destroyed) return;
      container.setAttribute('data-ai-no-translate', '1');
      if (loading) {
        container.innerHTML = loadingHtml(spec.titulo, spec.carregando);
        return;
      }
      if (loadError || !banco) {
        container.innerHTML = errorHtml(spec.titulo, loadError);
        container.querySelector('[data-p5-retry]')?.addEventListener('click', () => load());
        return;
      }
      container.innerHTML = spec.bodyHtml(banco, api);
      spec.bindBody(container, banco, api);
      bindRefChips(container, onNavigateVerse);
    }
  };

  function load() {
    loading = true;
    loadError = null;
    api.render();
    spec.load()
      .then((value) => {
        if (destroyed) return;
        banco = value;
        loading = false;
        if (spec.onLoaded) spec.onLoaded(banco, api);
        api.render();
        api.notifyTopControls(true);
      })
      .catch((err) => {
        if (destroyed) return;
        loading = false;
        loadError = err;
        api.render();
        api.notifyTopControls(true);
      });
  }

  if (docked && typeof registerTopControls === 'function') {
    registerTopControls({
      getLabel: () => spec.controlsLabel(banco, api),
      hasDot: () => spec.hasActiveFilters(api),
      buildHtml: () => (loading
        ? controlsCardHtml(`<div class="p5-muted">${escapeHtml(spec.carregando)}</div>`)
        : (loadError || !banco)
          ? controlsCardHtml(`<div class="p5-muted">${escapeHtml((loadError && loadError.message) || 'Banco local indisponível.')}</div>
              <div><button type="button" class="vs-chip-btn" data-p5-retry="1">Tentar de novo</button></div>`)
          : spec.controlsHtml(banco, api)),
      bind: (slotEl) => {
        slotEl.querySelector('[data-p5-retry]')?.addEventListener('click', () => load());
        if (banco && !loading && !loadError) spec.bindControls(slotEl, banco, api);
      }
    });
  }

  load();
  return () => { destroyed = true; };
}

function searchControlsHtml({ placeholder, query, extraHtml = '' }) {
  return controlsCardHtml(`
    <input type="search" class="p5-search" data-p5-search="1" placeholder="${escapeHtml(placeholder)}"
      value="${escapeHtml(query)}" autocomplete="off">
    ${extraHtml}`);
}

function bindSearchInput(root, api, onQuery) {
  const input = root.querySelector('[data-p5-search]');
  if (!input) return;
  input.addEventListener('input', () => {
    onQuery(input.value);
    api.render();
  });
}

// ---------------------------------------------------------------------

export const ACAI_TIPO_LABELS = {
  fauna: 'Fauna',
  flora: 'Flora',
  realia: 'Objetos e costumes',
  deidade: 'Deidades',
  'termo-chave': 'Termos-chave',
  pessoa: 'Pessoa (complemento)',
  lugar: 'Lugar (complemento)',
  grupo: 'Grupo (complemento)'
};

/**
 * HTML dos referentes e falas de um versículo (seção ACAI de Frase e
 * Discurso; entidades completas ficam no Dicionário). `nomeDe(id)` devolve { nome, tipo,
 * complemento } ou null; entidade completa vira botão data-p5-entidade
 * quando `entidadeTocavel` — quem chama liga o clique.
 */
export function acaiVersiculoHtml(dados, { nomeDe, entidadeTocavel = false } = {}) {
  if (!dados) {
    return '<div class="p5-muted">O ACAI não registra referente nem fala atribuída neste versículo.</div>';
  }
  const nomeHtml = (id) => {
    const info = typeof nomeDe === 'function' ? nomeDe(id) : null;
    const nome = (info && info.nome) || id;
    const tipo = info && info.tipo ? (ACAI_TIPO_LABELS[info.tipo] || info.tipo) : '';
    const complemento = info && info.complemento ? ' — complemento (sem duplicar a base atual)' : '';
    const rotulo = `${escapeHtml(nome)}${tipo ? ` <span class="p5-muted">(${escapeHtml(tipo)}${complemento})</span>` : ''}`;
    if (entidadeTocavel && info && !info.complemento) {
      return `<button type="button" class="p5-link" data-p5-entidade="${escapeHtml(id)}">${rotulo}</button>`;
    }
    return rotulo;
  };
  const linha = (titulo, itens, formato) => (itens.length
    ? `<div><div class="p5-muted">${titulo}:</div>${itens.map((item) => `<div>• ${formato(item)}</div>`).join('')}</div>`
    : '');
  const palavras = (item) => (Array.isArray(item.palavras) && item.palavras.length
    ? ` <span class="p5-muted">(palavra ${item.palavras.map(escapeHtml).join(', ')} no texto original)</span>`
    : '');
  return `
    ${linha('Referente pronominal (a quem o pronome se refere)', dados.pronominais,
      (item) => `${nomeHtml(item.entidade)}${palavras(item)}`)}
    ${linha('Referente de sujeito (quem é o sujeito do verbo)', dados.sujeitos,
      (item) => `${nomeHtml(item.entidade)}${palavras(item)}`)}
    ${linha('Falas atribuídas', dados.falas, (fala) => {
      const trecho = fala.de === fala.ate
        ? ponto5RefLabel(fala.de)
        : `${ponto5RefLabel(fala.de)} – ${ponto5RefLabel(fala.ate)}`;
      const modo = fala.modo ? `, ${escapeHtml(fala.modo)}` : '';
      return `${nomeHtml(fala.falante)} <span class="p5-muted">— fala ${escapeHtml(fala.tipo || '')}${modo} (${escapeHtml(trecho)})</span>`;
    })}`;
}

// ---------------------------------------------------------------------
// 613 Mandamentos
// ---------------------------------------------------------------------

export function renderMandamentosTab(container, opts = {}) {
  const state = { query: '', polaridade: 'all', livro: 'all', visible: PAGE_SIZE };

  function filtered(banco) {
    const key = ponto5SearchKey(state.query);
    return banco.mandamentos.filter((m) => {
      if (state.polaridade !== 'all' && m.polaridade !== state.polaridade) return false;
      if (state.livro !== 'all' && m.livro !== state.livro) return false;
      if (key && !m._buscaKey.includes(key)) return false;
      return true;
    });
  }

  function filterChipsHtml(banco) {
    const livros = [...new Set(banco.mandamentos.map((m) => m.livro))];
    const pol = [
      ['all', `Todos (${formatIntBr(banco.mandamentos.length)})`],
      ['positivo', 'Positivos — fazer (248)'],
      ['negativo', 'Negativos — não fazer (365)']
    ];
    return `
      <div class="vs-seg-row">${pol.map(([id, label]) => `
        <button type="button" class="vs-chip-btn${state.polaridade === id ? ' is-active' : ''}" data-p5-pol="${id}">${label}</button>`).join('')}</div>
      <div class="vs-seg-row">
        <button type="button" class="vs-chip-btn${state.livro === 'all' ? ' is-active' : ''}" data-p5-livro="all">Todos os livros</button>
        ${livros.map((livro) => `<button type="button" class="vs-chip-btn${state.livro === livro ? ' is-active' : ''}" data-p5-livro="${escapeHtml(livro)}">${escapeHtml(livro)}</button>`).join('')}
      </div>`;
  }

  function bindFilters(root, api) {
    root.querySelectorAll('[data-p5-pol]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.polaridade = btn.getAttribute('data-p5-pol') || 'all';
        state.visible = PAGE_SIZE;
        api.render();
        api.notifyTopControls(true);
      });
    });
    root.querySelectorAll('[data-p5-livro]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.livro = btn.getAttribute('data-p5-livro') || 'all';
        state.visible = PAGE_SIZE;
        api.render();
        api.notifyTopControls(true);
      });
    });
  }

  return createPonto5Tab(container, opts, {
    titulo: '613 Mandamentos',
    carregando: 'Carregando os 613 Mandamentos traduzidos (texto da ARC)…',
    load: loadMandamentos,
    hasActiveFilters: () => Boolean(state.query.trim())
      || state.polaridade !== 'all' || state.livro !== 'all',
    controlsLabel: () => {
      const parts = [];
      if (state.polaridade !== 'all') parts.push(state.polaridade === 'positivo' ? 'Positivos' : 'Negativos');
      if (state.livro !== 'all') parts.push(state.livro);
      if (state.query.trim()) parts.push(`"${state.query.trim()}"`);
      return parts.length ? parts.join(' • ') : 'Todos os 613';
    },
    controlsHtml: (banco) => searchControlsHtml({
      placeholder: 'Buscar mandamento (ex.: sábado, matar, primícias)…',
      query: state.query,
      extraHtml: filterChipsHtml(banco)
    }),
    bindControls: (root, banco, api) => {
      bindSearchInput(root, api, (value) => {
        state.query = value;
        state.visible = PAGE_SIZE;
      });
      bindFilters(root, api);
    },
    bodyHtml: (banco) => {
      const list = filtered(banco);
      const shown = list.slice(0, state.visible);
      const totalPos = banco.mandamentos.filter((m) => m.polaridade === 'positivo').length;
      const totalNeg = banco.mandamentos.length - totalPos;
      // Padrão Festas (visual-studio-feasts.js), replicado com exatidão:
      // painel de detalhe padding:13px/radius:10px/borda 1.5px colorida/
      // fundo var(--bg-app); grade minmax(255px,1fr) gap:9px; cartão
      // padding:12px/radius:10px/borda var(--border)/barra esquerda 4px;
      // categoria 12px/700 maiúsculas colorida; referência app-open-ref-btn.
      // Verde #059669 e vermelho #e11d48 são cores das próprias Festas.
      const painel = (pol, cor, titulo, total, descricao, rotulo) => `
          <div style="flex:1;min-width:250px;display:flex;flex-direction:column;gap:6px;padding:13px;border-radius:10px;border:1.5px solid ${cor};background:var(--bg-app);">
            <strong style="font-size:16px;color:${cor};">${titulo}</strong>
            <div style="font-size:34px;font-weight:800;line-height:1.1;color:${cor};">${formatIntBr(total)}</div>
            <div>${descricao}</div>
            <div class="vs-seg-row" style="margin-top:4px;">
              <button type="button" class="vs-q-badge" data-p5-pol="${state.polaridade === pol ? 'all' : pol}"
                style="background:var(--bg-surface);border:1px solid ${cor};color:${cor};cursor:pointer;font-family:inherit;min-height:36px;padding:6px 12px;">${state.polaridade === pol ? 'Ver todos' : rotulo}</button>
            </div>
          </div>`;
      return `
        ${opts.docked ? '' : searchControlsHtml({
          placeholder: 'Buscar mandamento (ex.: sábado, matar, primícias)…',
          query: state.query,
          extraHtml: filterChipsHtml(banco)
        })}
        <section class="vs-card">
          <div class="vs-card-head">
            <span class="vs-card-title">Filtrar por tipo</span>
            <span style="color:var(--text-muted);">toque num painel para filtrar</span>
          </div>
          <div style="display:flex;flex-wrap:wrap;gap:14px;align-items:stretch;justify-content:center;">
            ${painel('positivo', '#059669', 'POSITIVOS', totalPos, 'Mandamentos de fazer: crer, amar, guardar e cumprir.', 'Ver positivos')}
            ${painel('negativo', '#e11d48', 'NEGATIVOS', totalNeg, 'Mandamentos de não fazer: proibições que guardam a aliança.', 'Ver negativos')}
          </div>
        </section>
        <section class="vs-card">
          <div class="vs-card-head">
            <span class="vs-card-title">${formatIntBr(list.length)} ${list.length === 1 ? 'mandamento encontrado' : 'mandamentos encontrados'}</span>
            <span style="color:var(--text-muted);">toque na referência para abrir na Bíblia</span>
          </div>
          <div class="p5-muted">Enumeração tradicional (${formatIntBr(totalPos)} positivos e ${formatIntBr(totalNeg)} negativos), conceitos em português e texto exato da ARC na referência citada.</div>
          <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(255px,1fr));gap:9px;">
          ${shown.map((m) => {
            const bookId = { 'Gênesis': 1, 'Êxodo': 2, 'Levítico': 3, 'Números': 4, 'Deuteronômio': 5 }[m.livro] || 0;
            const cor = m.polaridade === 'positivo' ? '#059669' : '#e11d48';
            const meta1 = [m.livro, m.categoriaTematica, m.parasha ? `Parashá ${m.parasha}` : ''].filter(Boolean).join(' • ');
            const meta2 = [m.seferHaChinuch ? `Sefer HaChinuch ${m.seferHaChinuch}` : '', m.mishnehTorah ? `Mishneh Torah: ${m.mishnehTorah.livro} — ${m.mishnehTorah.categoria}` : ''].filter(Boolean).join(' • ');
            return `
              <article style="padding:12px;border-radius:10px;border:1px solid var(--border);border-left:4px solid ${cor};background:var(--bg-app);display:flex;flex-direction:column;gap:5px;">
                <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
                  <span style="font-size:12px;font-weight:700;text-transform:uppercase;color:${cor};">${m.polaridade === 'positivo' ? 'Positivo' : 'Negativo'} · Nº ${m.n}</span>
                  ${bookId ? refChipHtml(ponto5Code(bookId, m.capitulo, m.versiculo)) : `<span class="app-open-ref-btn">${escapeHtml(m.ref)}</span>`}
                </div>
                <strong>${escapeHtml(m.conceito)}</strong>
                <div class="p5-arc" style="color:var(--text-muted);">"${escapeHtml(m.textoARC)}"</div>
                <div style="font-size:12.5px;font-weight:600;color:var(--text-muted);margin-top:auto;">${escapeHtml(meta1)}${meta2 ? `<br>${escapeHtml(meta2)}` : ''}</div>
              </article>`;
          }).join('') || '<div class="p5-muted">Nenhum mandamento encontrado para esta busca/filtro.</div>'}
          </div>
          ${list.length > shown.length ? buildAutoLoadSentinelHtml({ attrs: 'data-p5-more="1"', text: `Carregando mais mandamentos (${formatIntBr(list.length - shown.length)} restantes)…` }) : ''}
        </section>
        ${creditHtml(banco.meta)}`;
    },
    bindBody: (root, banco, api) => {
      bindSearchInput(root, api, (value) => {
        state.query = value;
        state.visible = PAGE_SIZE;
      });
      bindFilters(root, api);
      bindAutoLoadSentinel(root, '[data-p5-more]', () => {
        const scrollTop = root.scrollTop;
        state.visible += PAGE_SIZE * 3;
        api.render();
        root.scrollTop = scrollTop;
      });
    }
  });
}

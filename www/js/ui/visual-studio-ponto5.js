/**
 * Estúdio Visual → bancos locais do ponto 5 (18/12/2026):
 * - "Dicionário Aquifer": busca e leitura dos 6.130 verbetes do Aquifer
 *   Open Bible Dictionary em português (padrão ARC, CC BY-SA 4.0),
 *   passagens tocáveis e remissivas entre verbetes.
 * - "Entidades ACAI": 1.493 entidades novas buscáveis (fauna, flora,
 *   objetos e costumes, deidades, termos-chave) + referentes e falas
 *   do versículo atual (CC BY-SA 4.0). Pessoas/lugares/grupos não são
 *   duplicados: aparecem só como complemento marcado quando são
 *   referente/falante.
 * - "613 Mandamentos": consulta com busca e filtro por
 *   polaridade/livro, texto da ARC exibido (CC BY 4.0).
 *
 * Módulos externos .dct.mybible no tablet (ver formats/ponto5-bancos.js),
 * carregamento preguiçoso ao abrir a aba, erro em pt-BR com
 * "Tentar de novo", sem tradução em tempo de execução (container com
 * data-ai-no-translate). Passagem tocável chama onNavigateVerse, que o
 * Estúdio Visual liga em openBibleFromApp — regra do painel, sem
 * popup (sem divisão abre nela mesma; cima/esquerda abre no outro
 * painel; baixo/direita muda ela mesma). Sem caixas aninhadas: seções
 * planas, linhas separadas por fio, pílulas de contorno.
 */

import { escapeHtml, formatIntBr, ensureVisualStudioStyles } from './visual-studio-renderers.js';
import {
  loadAquifer,
  loadAcaiEntidades,
  loadAcaiVersiculos,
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
      width: 100%; box-sizing: border-box; padding: 9px 12px; border-radius: 999px;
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
    .p5-row-meta { font-size: 11.5px; color: var(--text-muted, #626d7a); white-space: nowrap; }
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
    .p5-credit { font-size: 11.5px; color: var(--text-muted, #626d7a); line-height: 1.55; }
    .p5-arc { font-style: italic; font-size: 13.5px; line-height: 1.6; }
  `;
  document.head.appendChild(style);
}

function refChipHtml(code) {
  const parsed = parsePonto5Code(code);
  const label = ponto5RefLabel(code);
  if (!parsed || parsed.book < 1 || parsed.book > 66) {
    // Deuterocanônico: sem texto ARC, referência só de leitura.
    return `<span class="p5-chip p5-chip--static" title="Livro deuterocanônico, sem texto na ARC">${escapeHtml(label)}</span>`;
  }
  const verse = parsed.verse || 1;
  return `<button type="button" class="p5-chip" data-p5-ref="${parsed.book}.${parsed.chapter}.${verse}" title="Abrir na Bíblia">${escapeHtml(label)}</button>`;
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
// Dicionário Aquifer
// ---------------------------------------------------------------------

/** Markdown do verbete -> HTML seguro, com passagens/remissivas tocáveis. */
export function aquiferTextoHtml(texto) {
  const inline = (raw) => {
    let html = escapeHtml(raw);
    html = html.replace(/\[([^\]]+)\]\(([^)]+)\)/g, (todo, label, target) => {
      const destino = String(target).trim();
      if (destino.startsWith('verbete:')) {
        const id = destino.slice('verbete:'.length);
        return `<button type="button" class="p5-link" data-p5-verbete="${escapeHtml(id)}">${label}</button>`;
      }
      const primeiro = destino.split(';')[0];
      const range = parsePonto5Range(primeiro);
      if (range) {
        const parsed = parsePonto5Code(range.start);
        if (parsed && parsed.book >= 1 && parsed.book <= 66) {
          return `<button type="button" class="p5-link" data-p5-ref="${parsed.book}.${parsed.chapter}.${parsed.verse || 1}" title="Abrir na Bíblia">${label}</button>`;
        }
        return `<span title="Livro deuterocanônico, sem texto na ARC">${label}</span>`;
      }
      return label;
    });
    html = html.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    html = html.replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<em>$2</em>');
    return html;
  };

  const blocks = String(texto || '').split(/\n{2,}/);
  return blocks.map((block) => {
    const lines = block.split('\n').filter((l) => l.trim());
    if (!lines.length) return '';
    if (lines.length === 1 && /^#{1,6}\s+/.test(lines[0])) {
      return `<h3>${inline(lines[0].replace(/^#{1,6}\s+/, ''))}</h3>`;
    }
    if (lines.every((l) => /^\s*[-•]\s+/.test(l))) {
      return `<ul>${lines.map((l) => `<li>${inline(l.replace(/^\s*[-•]\s+/, ''))}</li>`).join('')}</ul>`;
    }
    if (lines.every((l) => /^\s*\d+[.)]\s+/.test(l))) {
      return `<ol>${lines.map((l) => `<li>${inline(l.replace(/^\s*\d+[.)]\s+/, ''))}</li>`).join('')}</ol>`;
    }
    return `<p>${lines.map((l) => inline(l.replace(/^#{1,6}\s+/, ''))).join('<br>')}</p>`;
  }).join('');
}

export function renderAquiferTab(container, opts = {}) {
  const state = { query: '', verbeteId: 0, history: [], visible: PAGE_SIZE };

  function filtered(banco) {
    const key = ponto5SearchKey(state.query);
    if (!key) return banco.verbetes;
    const scored = [];
    banco.verbetes.forEach((v) => {
      let rank = -1;
      if (v._tituloKey === key) rank = 0;
      else if (v._tituloKey.startsWith(key)) rank = 1;
      else if (v._tituloKey.includes(key)) rank = 2;
      else if (v._textoKey.includes(key)) rank = 3;
      if (rank >= 0) scored.push({ v, rank });
    });
    scored.sort((a, b) => (a.rank - b.rank)
      || String(a.v.titulo).localeCompare(String(b.v.titulo), 'pt-BR'));
    return scored.map((x) => x.v);
  }

  function openVerbete(id, api) {
    if (state.verbeteId) state.history.push(state.verbeteId);
    state.verbeteId = Number(id) || 0;
    api.render();
    api.notifyTopControls(true);
    container.scrollTop = 0;
  }

  return createPonto5Tab(container, opts, {
    titulo: 'Dicionário Aquifer',
    carregando: 'Carregando o Dicionário Aquifer traduzido (6.130 verbetes, padrão ARC)…',
    load: loadAquifer,
    hasActiveFilters: () => Boolean(state.query.trim()),
    controlsLabel: (banco) => {
      if (banco && state.verbeteId) {
        const v = banco.byId.get(state.verbeteId);
        if (v) return v.titulo;
      }
      return state.query.trim() ? `"${state.query.trim()}"` : 'Todos os verbetes (A–Z)';
    },
    controlsHtml: () => searchControlsHtml({
      placeholder: 'Buscar verbete (ex.: aliança, Abraão, sábado)…',
      query: state.query,
      extraHtml: state.query.trim()
        ? '<div><button type="button" class="vs-chip-btn" data-p5-clear="1">Limpar busca</button></div>'
        : ''
    }),
    bindControls: (root, banco, api) => {
      bindSearchInput(root, api, (value) => {
        state.query = value;
        state.verbeteId = 0;
        state.history = [];
        state.visible = PAGE_SIZE;
      });
      root.querySelector('[data-p5-clear]')?.addEventListener('click', () => {
        state.query = '';
        state.visible = PAGE_SIZE;
        api.render();
        api.notifyTopControls(true);
      });
    },
    bodyHtml: (banco, api) => {
      if (state.verbeteId) {
        const v = banco.byId.get(state.verbeteId);
        if (v) {
          const passagens = Array.isArray(v.passagens) ? v.passagens : [];
          const categorias = Array.isArray(v.categorias) ? v.categorias : [];
          const remissivas = categorias
            .map((c) => /^remissiva:(\d+):(.+)$/.exec(String(c)))
            .filter(Boolean);
          const outrasCategorias = categorias.filter((c) => !String(c).startsWith('remissiva:'));
          return `
            <section class="vs-card">
              <div class="vs-card-head">
                <div class="vs-card-title">${escapeHtml(v.titulo)}</div>
                <button type="button" class="vs-chip-btn" data-p5-back="1">Voltar</button>
              </div>
              <div class="p5-texto">${aquiferTextoHtml(v.texto)}</div>
              ${passagens.length ? `<div><div class="p5-muted">Passagens (${formatIntBr(passagens.length)}) — toque para abrir na Bíblia:</div>
                <div>${passagens.slice(0, 120).map(refChipHtml).join('')}</div>
                ${passagens.length > 120 ? `<div class="p5-muted">…e mais ${formatIntBr(passagens.length - 120)} passagens citadas no texto do verbete.</div>` : ''}</div>` : ''}
              ${remissivas.length ? `<div><div class="p5-muted">Ver também:</div>
                <div>${remissivas.map((m) => `<button type="button" class="p5-chip" data-p5-verbete="${m[1]}">${escapeHtml(m[2])}</button>`).join('')}</div></div>` : ''}
              ${outrasCategorias.length ? `<div class="p5-muted">Categorias: ${outrasCategorias.map((c) => escapeHtml(String(c).replace(':', ': '))).join(' • ')}</div>` : ''}
            </section>
            ${creditHtml(banco.meta)}`;
        }
      }
      const list = filtered(banco);
      const shown = list.slice(0, state.visible);
      return `
        ${opts.docked ? '' : searchControlsHtml({ placeholder: 'Buscar verbete (ex.: aliança, Abraão, sábado)…', query: state.query })}
        <section class="vs-card">
          <div class="vs-card-title">Dicionário Aquifer — ${formatIntBr(list.length)} verbete(s)</div>
          <div class="p5-muted">Dicionário bíblico completo em português (padrão ARC), embutido no aplicativo. Toque num verbete para ler; passagens e remissivas dentro do texto são tocáveis.</div>
          <div>${shown.map((v) => `
            <button type="button" class="p5-row" data-p5-open="${v.id}">
              <span class="p5-row-head"><span class="p5-row-name">${escapeHtml(v.titulo)}</span>
              <span class="p5-row-meta">${formatIntBr((v.passagens || []).length)} passagem(ns)</span></span>
              <span class="p5-row-sub">${escapeHtml(String(v.texto || '').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').slice(0, 160))}…</span>
            </button>`).join('') || '<div class="p5-muted">Nenhum verbete encontrado para esta busca.</div>'}</div>
          ${list.length > shown.length ? `<div><button type="button" class="vs-chip-btn" data-p5-more="1">Mostrar mais (${formatIntBr(list.length - shown.length)} restantes)</button></div>` : ''}
        </section>
        ${creditHtml(banco.meta)}`;
    },
    bindBody: (root, banco, api) => {
      bindSearchInput(root, api, (value) => {
        state.query = value;
        state.visible = PAGE_SIZE;
      });
      root.querySelectorAll('[data-p5-open]').forEach((btn) => {
        btn.addEventListener('click', () => openVerbete(btn.getAttribute('data-p5-open'), api));
      });
      root.querySelectorAll('[data-p5-verbete]').forEach((btn) => {
        btn.addEventListener('click', () => openVerbete(btn.getAttribute('data-p5-verbete'), api));
      });
      root.querySelector('[data-p5-back]')?.addEventListener('click', () => {
        state.verbeteId = state.history.pop() || 0;
        api.render();
        api.notifyTopControls(true);
      });
      root.querySelector('[data-p5-more]')?.addEventListener('click', () => {
        state.visible += PAGE_SIZE * 3;
        api.render();
      });
    }
  });
}

// ---------------------------------------------------------------------
// Entidades ACAI + referentes/falas do versículo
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
 * HTML dos referentes e falas de um versículo (usado na aba ACAI e na
 * seção ACAI de Frase e Discurso). `nomeDe(id)` devolve { nome, tipo,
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

export function renderAcaiTab(container, opts = {}) {
  const book = Number(opts.book) || 1;
  const chapter = Number(opts.chapter) || 1;
  const verse = Number(opts.verse) || 1;
  const state = {
    query: '', tipo: 'all', entidadeId: '', history: [], visible: PAGE_SIZE,
    versiculo: null, versiculoErro: null, versiculoCarregando: true
  };

  function filtered(banco) {
    const key = ponto5SearchKey(state.query);
    let list = banco.entidades;
    if (state.tipo !== 'all') list = list.filter((e) => e.tipo === state.tipo);
    if (!key) return list;
    const scored = [];
    list.forEach((e) => {
      let rank = -1;
      if (e._nomeKey.startsWith(key)) rank = 0;
      else if (e._nomeKey.includes(key)) rank = 1;
      else if (e._buscaKey.includes(key)) rank = 2;
      if (rank >= 0) scored.push({ e, rank });
    });
    scored.sort((a, b) => (a.rank - b.rank)
      || String(a.e.nome).localeCompare(String(b.e.nome), 'pt-BR'));
    return scored.map((x) => x.e);
  }

  function tipoChipsHtml(banco) {
    const counts = {};
    banco.entidades.forEach((e) => { counts[e.tipo] = (counts[e.tipo] || 0) + 1; });
    const tipos = ['all', 'fauna', 'flora', 'realia', 'deidade', 'termo-chave'];
    return `<div class="vs-seg-row">${tipos.map((tipo) => `
      <button type="button" class="vs-chip-btn${state.tipo === tipo ? ' is-active' : ''}" data-p5-tipo="${tipo}">
        ${tipo === 'all' ? `Todas (${formatIntBr(banco.entidades.length)})` : `${ACAI_TIPO_LABELS[tipo]} (${formatIntBr(counts[tipo] || 0)})`}
      </button>`).join('')}</div>`;
  }

  function openEntidade(id, api) {
    if (state.entidadeId) state.history.push(state.entidadeId);
    state.entidadeId = String(id || '');
    api.render();
    api.notifyTopControls(true);
    container.scrollTop = 0;
  }

  return createPonto5Tab(container, opts, {
    titulo: 'Entidades ACAI',
    carregando: 'Carregando as entidades do ACAI traduzidas (padrão ARC)…',
    load: loadAcaiEntidades,
    onLoaded: (banco, api) => {
      // Referentes/falas do versículo atual: leitura preguiçosa própria,
      // sem travar a busca de entidades se ela falhar.
      loadAcaiVersiculos()
        .then((versiculos) => {
          if (api.destroyed) return;
          state.versiculo = versiculos;
          state.versiculoCarregando = false;
          api.render();
        })
        .catch((err) => {
          if (api.destroyed) return;
          state.versiculoErro = err;
          state.versiculoCarregando = false;
          api.render();
        });
    },
    hasActiveFilters: () => Boolean(state.query.trim()) || state.tipo !== 'all',
    controlsLabel: (banco) => {
      if (banco && state.entidadeId) {
        const e = banco.byId.get(state.entidadeId);
        if (e) return e.nome;
      }
      const parts = [];
      if (state.tipo !== 'all') parts.push(ACAI_TIPO_LABELS[state.tipo]);
      if (state.query.trim()) parts.push(`"${state.query.trim()}"`);
      return parts.length ? parts.join(' • ') : 'Todas as entidades';
    },
    controlsHtml: (banco) => searchControlsHtml({
      placeholder: 'Buscar entidade (ex.: acácia, jumento, meio siclo, aliança)…',
      query: state.query,
      extraHtml: tipoChipsHtml(banco)
    }),
    bindControls: (root, banco, api) => {
      bindSearchInput(root, api, (value) => {
        state.query = value;
        state.entidadeId = '';
        state.history = [];
        state.visible = PAGE_SIZE;
      });
      root.querySelectorAll('[data-p5-tipo]').forEach((btn) => {
        btn.addEventListener('click', () => {
          state.tipo = btn.getAttribute('data-p5-tipo') || 'all';
          state.entidadeId = '';
          state.visible = PAGE_SIZE;
          api.render();
          api.notifyTopControls(true);
        });
      });
    },
    bodyHtml: (banco, api) => {
      const nomeDe = (id) => banco.byId.get(id) || null;
      const code = ponto5Code(book, chapter, verse);
      const versiculoHtml = `
        <section class="vs-card">
          <div class="vs-card-title">Referentes e falas — ${escapeHtml(ponto5RefLabel(code))} (ACAI)</div>
          ${state.versiculoCarregando
            ? '<div class="p5-muted">Carregando referentes e falas do versículo…</div>'
            : state.versiculoErro
              ? `<div class="p5-muted">${escapeHtml(state.versiculoErro.message || 'Não foi possível ler referentes e falas do ACAI.')}</div>
                 <div><button type="button" class="vs-chip-btn" data-p5-retry-versiculo="1">Tentar de novo</button></div>`
              : acaiVersiculoHtml(acaiDadosDoVersiculo(state.versiculo, code), { nomeDe, entidadeTocavel: true })}
          <div class="p5-muted">Também em Frase e Discurso → seção "Referentes e falas (ACAI)", no versículo que você estiver estudando. Pessoas, lugares e grupos aparecem só como complemento marcado, sem duplicar as bases atuais.</div>
        </section>`;

      if (state.entidadeId) {
        const e = banco.byId.get(state.entidadeId);
        if (e && !e.complemento) {
          const refs = Array.isArray(e.referencias) ? e.referencias : [];
          const chave = Array.isArray(e.referencias_chave) ? e.referencias_chave : [];
          const lemas = e.lemas && typeof e.lemas === 'object'
            ? Object.entries(e.lemas).map(([lingua, formas]) =>
              `${lingua === 'he' ? 'Hebraico' : lingua === 'el' ? 'Grego' : lingua}: ${(formas || []).join(', ')}`)
            : [];
          const principal = e.principal ? banco.byId.get(e.principal) : null;
          return `
            <section class="vs-card">
              <div class="vs-card-head">
                <div class="vs-card-title">${escapeHtml(e.nome)}</div>
                <button type="button" class="vs-chip-btn" data-p5-back="1">Voltar</button>
              </div>
              <div class="p5-muted">${escapeHtml(ACAI_TIPO_LABELS[e.tipo] || e.tipo)}${e.subtipo ? ` • ${escapeHtml(e.subtipo)}` : ''}${principal ? ` • forma de <button type="button" class="p5-link" data-p5-entidade="${escapeHtml(principal.id)}">${escapeHtml(principal.nome)}</button>` : ''}</div>
              ${e.descricao ? `<div class="p5-texto"><p>${escapeHtml(e.descricao)}</p></div>` : ''}
              ${lemas.length ? `<div class="p5-muted">Lemas no original — ${lemas.map(escapeHtml).join(' • ')}</div>` : ''}
              ${chave.length ? `<div><div class="p5-muted">Referências-chave — toque para abrir na Bíblia:</div>
                <div>${chave.map(refChipHtml).join('')}</div></div>` : ''}
              ${refs.length ? `<div><div class="p5-muted">Todas as referências (${formatIntBr(refs.length)}):</div>
                <div>${refs.slice(0, 240).map(refChipHtml).join('')}</div>
                ${refs.length > 240 ? `<div class="p5-muted">…e mais ${formatIntBr(refs.length - 240)} referências no banco.</div>` : ''}</div>` : ''}
            </section>
            ${versiculoHtml}
            ${creditHtml(banco.meta)}`;
        }
      }

      const list = filtered(banco);
      const shown = list.slice(0, state.visible);
      return `
        ${opts.docked ? '' : searchControlsHtml({
          placeholder: 'Buscar entidade (ex.: acácia, jumento, meio siclo, aliança)…',
          query: state.query,
          extraHtml: tipoChipsHtml(banco)
        })}
        <section class="vs-card">
          <div class="vs-card-title">Entidades ACAI — ${formatIntBr(list.length)} encontrada(s)</div>
          <div class="p5-muted">Fauna, flora, objetos e costumes, deidades e termos-chave em português (padrão ARC), embutidos no aplicativo. Pessoas, lugares e grupos não são duplicados aqui.</div>
          <div>${shown.map((e) => `
            <button type="button" class="p5-row" data-p5-open="${escapeHtml(e.id)}">
              <span class="p5-row-head"><span class="p5-row-name">${escapeHtml(e.nome)}</span>
              <span class="p5-row-meta">${escapeHtml(ACAI_TIPO_LABELS[e.tipo] || e.tipo)} • ${formatIntBr((e.referencias || []).length)} ref.</span></span>
              <span class="p5-row-sub">${escapeHtml(String(e.descricao || '').slice(0, 160))}</span>
            </button>`).join('') || '<div class="p5-muted">Nenhuma entidade encontrada para esta busca.</div>'}</div>
          ${list.length > shown.length ? `<div><button type="button" class="vs-chip-btn" data-p5-more="1">Mostrar mais (${formatIntBr(list.length - shown.length)} restantes)</button></div>` : ''}
        </section>
        ${versiculoHtml}
        ${creditHtml(banco.meta)}`;
    },
    bindBody: (root, banco, api) => {
      bindSearchInput(root, api, (value) => {
        state.query = value;
        state.visible = PAGE_SIZE;
      });
      root.querySelectorAll('[data-p5-tipo]').forEach((btn) => {
        btn.addEventListener('click', () => {
          state.tipo = btn.getAttribute('data-p5-tipo') || 'all';
          state.visible = PAGE_SIZE;
          api.render();
        });
      });
      root.querySelectorAll('[data-p5-open]').forEach((btn) => {
        btn.addEventListener('click', () => openEntidade(btn.getAttribute('data-p5-open'), api));
      });
      root.querySelectorAll('[data-p5-entidade]').forEach((btn) => {
        btn.addEventListener('click', () => openEntidade(btn.getAttribute('data-p5-entidade'), api));
      });
      root.querySelector('[data-p5-back]')?.addEventListener('click', () => {
        state.entidadeId = state.history.pop() || '';
        api.render();
        api.notifyTopControls(true);
      });
      root.querySelector('[data-p5-more]')?.addEventListener('click', () => {
        state.visible += PAGE_SIZE * 3;
        api.render();
      });
      root.querySelector('[data-p5-retry-versiculo]')?.addEventListener('click', () => {
        state.versiculoCarregando = true;
        state.versiculoErro = null;
        api.render();
        loadAcaiVersiculos()
          .then((versiculos) => {
            if (api.destroyed) return;
            state.versiculo = versiculos;
            state.versiculoCarregando = false;
            api.render();
          })
          .catch((err) => {
            if (api.destroyed) return;
            state.versiculoErro = err;
            state.versiculoCarregando = false;
            api.render();
          });
      });
    }
  });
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
      return `
        ${opts.docked ? '' : searchControlsHtml({
          placeholder: 'Buscar mandamento (ex.: sábado, matar, primícias)…',
          query: state.query,
          extraHtml: filterChipsHtml(banco)
        })}
        <section class="vs-card">
          <div class="vs-card-title">Os 613 Mandamentos — ${formatIntBr(list.length)} encontrado(s)</div>
          <div class="p5-muted">Enumeração tradicional (248 positivos e 365 negativos), conceitos em português e texto exato da ARC na referência citada. Toque na referência para abrir na Bíblia.</div>
          <div>${shown.map((m) => {
            const bookId = { 'Gênesis': 1, 'Êxodo': 2, 'Levítico': 3, 'Números': 4, 'Deuteronômio': 5 }[m.livro] || 0;
            return `
            <div class="p5-row" style="cursor:default">
              <span class="p5-row-head">
                <span class="p5-row-name">${m.n}. ${escapeHtml(m.conceito)}</span>
                <span class="p5-row-meta">${m.polaridade === 'positivo' ? 'Positivo' : 'Negativo'}</span>
              </span>
              <span class="p5-arc">"${escapeHtml(m.textoARC)}"</span>
              <span>${bookId ? refChipHtml(ponto5Code(bookId, m.capitulo, m.versiculo)) : `<span class="p5-chip p5-chip--static">${escapeHtml(m.ref)}</span>`}
                <span class="p5-muted">${escapeHtml(m.livro)} • ${escapeHtml(m.categoriaTematica || '')}${m.parasha ? ` • Parashá ${escapeHtml(m.parasha)}` : ''}${m.seferHaChinuch ? ` • Sefer HaChinuch ${m.seferHaChinuch}` : ''}${m.mishnehTorah ? ` • Mishneh Torah: ${escapeHtml(m.mishnehTorah.livro)} — ${escapeHtml(m.mishnehTorah.categoria)}` : ''}</span></span>
            </div>`;
          }).join('') || '<div class="p5-muted">Nenhum mandamento encontrado para esta busca/filtro.</div>'}</div>
          ${list.length > shown.length ? `<div><button type="button" class="vs-chip-btn" data-p5-more="1">Mostrar mais (${formatIntBr(list.length - shown.length)} restantes)</button></div>` : ''}
        </section>
        ${creditHtml(banco.meta)}`;
    },
    bindBody: (root, banco, api) => {
      bindSearchInput(root, api, (value) => {
        state.query = value;
        state.visible = PAGE_SIZE;
      });
      bindFilters(root, api);
      root.querySelector('[data-p5-more]')?.addEventListener('click', () => {
        state.visible += PAGE_SIZE * 3;
        api.render();
      });
    }
  });
}

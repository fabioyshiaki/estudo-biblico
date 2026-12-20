/**
 * Estúdio Visual → Todos os Dicionários (N9 do Lote 11, Fase 2,
 * 19/12/2026).
 *
 * Busca unificada nos dicionários instalados reaproveitando
 * integralmente dictionary-lookup.js (índice nativo quando
 * pronto, varredura em lotes com progresso e cancelar como
 * contingência — nunca varre tudo a cada tecla: só ao buscar).
 * Aceita palavra em português, grego, hebraico, transliteração
 * ou código Strong. Resultados agrupados por categoria em
 * grupos nascendo fechados; prévia do verbete só carrega ao
 * abrir o grupo (lotes), leitura completa ali mesmo ou abertura
 * no Dicionário pela regra do painel, sem popup. Rolagem
 * infinita por grupo; histórico recente salvo.
 */
import { store } from '../core/store.js';
import { sanitizeHtmlAllowlist } from './word-editor/word-engine.js';
import {
  findDictionariesWithTerm, detectLookupKind
} from '../formats/dictionary-lookup.js';
import { myswordDictionaryAdapter } from '../formats/mysword-dictionary.js';
import {
  buildAutoLoadSentinelHtml, bindAutoLoadSentinel
} from '../core/auto-load-more.js';
import {
  ensureEvidenceUiStyles, escapeEvidenceHtml as esc,
  renderCollapsibleGroup, renderStatusBox,
  renderSourceLicenseFooter, renderEndOfList,
  captureEvScroll, restoreEvScroll
} from './evidence-ui.js';

const HISTORY_KEY = 'gobible_dict_hub_history_v1';
const PAGE_SIZE = 12;

const RECIPES = ['graça', 'G5485', 'Jerusalém', 'H2617', 'aliança'];

const CATEGORIES = [
  ['lexicos', 'Léxicos originais e Strong'],
  ['enciclopedias', 'Enciclopédias e dicionários bíblicos'],
  ['aquifer-acai', 'Aquifer e ACAI'],
  ['outros', 'Outros módulos']
];

const KIND_LABEL = {
  strong: 'código Strong',
  morph: 'código de morfologia',
  louwnida: 'domínio semântico',
  term: 'palavra/termo'
};

function moduleLabel(mod) {
  if (!mod) return 'Dicionário';
  const abbr = String(mod.abbr || '').trim();
  const title = String(mod.title || mod.fileName || '').trim();
  if (abbr && title && abbr.toLowerCase() !== title.toLowerCase()) {
    return `${abbr} — ${title}`;
  }
  return abbr || title || 'Dicionário';
}

function categoryOf(mod) {
  const hay = `${mod.abbr || ''} ${mod.title || ''} ${mod.fileName || ''}`
    .normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  if (/aquifer|acai/.test(hay)) return 'aquifer-acai';
  if (/strong|lexico|lexicon|grego|greek|hebraico|hebrew|bdb|thayer|lsj|liddell|lewis|gesenius|twot|tdnt|louw|nida|morfolog|morph|bdag|mounce/.test(hay)) {
    return 'lexicos';
  }
  if (/enciclop|dicionario biblico|biblical dictionary|champlin|vine|wycliffe|teolog|theological|atlas|concordancia/.test(hay)) {
    return 'enciclopedias';
  }
  return 'outros';
}

function plainPreview(html, max = 220) {
  const text = String(html || '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/\s+/g, ' ')
    .trim();
  return text.length > max ? `${text.slice(0, max)}…` : text;
}

function loadHistory() {
  try {
    const saved = JSON.parse(window.localStorage.getItem(HISTORY_KEY) || '[]');
    return Array.isArray(saved) ? saved.filter(Boolean).slice(0, 12) : [];
  } catch (err) { return []; }
}

export function renderDictionaryHubTab(container, opts = {}) {
  if (!container) return () => {};
  ensureEvidenceUiStyles();
  const all = store.getDictionaries()
    .filter((m) => m && m.path && !m.isWikipedia && !m.isVirtualDictionary);
  const state = {
    query: String(opts.initialQuery || ''),
    history: loadHistory(),
    busy: false, progress: '', error: '', errorDetail: '',
    matches: null, searchedTerm: '', cancelled: false,
    openGroups: new Set(), visibleByGroup: new Map(),
    previews: new Map(), previewLoading: new Set(),
    expanded: new Set()
  };
  let destroyed = false;
  let runSeq = 0;
  let abortCtrl = null;

  function saveHistory(term) {
    state.history = [term, ...state.history.filter((h) => h !== term)].slice(0, 12);
    try {
      window.localStorage.setItem(HISTORY_KEY, JSON.stringify(state.history));
    } catch (err) { /* vale na sessão */ }
  }

  function controlsHtml() {
    return `
      <div class="ev-row" style="margin-bottom:8px;">
        ${RECIPES.map((r) => `<button type="button" class="ev-chip${state.query === r ? ' is-active' : ''}" data-dh-recipe="${esc(r)}">${esc(r)}</button>`).join('')}
      </div>
      <div class="ev-row">
        <label class="ev-field" style="flex:1;min-width:220px;"><span>Palavra, grego, hebraico ou Strong</span>
          <input class="ev-input" data-dh-query="1" type="search" value="${esc(state.query)}"
            placeholder="Ex.: graça, G5485, Jerusalém, ḥesed" aria-label="Termo de busca"></label>
        <button type="button" class="ev-btn" data-dh-run="1" ${state.busy || !all.length ? 'disabled' : ''}>
          ${state.busy ? 'Buscando…' : `Buscar em ${all.length} ${all.length === 1 ? 'dicionário' : 'dicionários'}`}</button>
        ${state.busy ? '<button type="button" class="ev-btn ghost" data-dh-cancel="1">Cancelar</button>' : ''}
      </div>
      ${state.history.length ? `<div class="ev-row" style="margin-top:8px;">
        <span class="ev-muted">Recentes:</span>
        ${state.history.map((h) => `<button type="button" class="ev-chip" data-dh-history="${esc(h)}">${esc(h)}</button>`).join('')}
      </div>` : ''}
      <p class="ev-muted" data-dh-progress="1" style="margin-top:8px;">${esc(state.busy
        ? state.progress
        : 'A busca só roda ao tocar em Buscar (ou Enter) — nada é varrido a cada tecla.')}</p>`;
  }

  function bindControls(root) {
    if (!root) return;
    const input = root.querySelector('[data-dh-query]');
    if (input) {
      input.addEventListener('input', () => { state.query = input.value; });
      input.addEventListener('keydown', (ev) => {
        if (ev.key === 'Enter') {
          ev.preventDefault();
          state.query = input.value;
          runSearch();
        }
      });
    }
    root.querySelector('[data-dh-run]')?.addEventListener('click', () => {
      if (input) state.query = input.value;
      runSearch();
    });
    root.querySelector('[data-dh-cancel]')?.addEventListener('click', () => {
      if (abortCtrl) abortCtrl.abort();
    });
    root.querySelectorAll('[data-dh-recipe], [data-dh-history]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.query = btn.getAttribute('data-dh-recipe')
          || btn.getAttribute('data-dh-history') || '';
        runSearch();
      });
    });
  }

  async function runSearch() {
    const term = state.query.trim();
    if (state.busy || !term) return;
    const seq = ++runSeq;
    abortCtrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    state.busy = true;
    state.cancelled = false;
    state.error = '';
    state.errorDetail = '';
    state.progress = `Verificando 0 de ${all.length} ${all.length === 1 ? 'dicionário' : 'dicionários'}…`;
    state.openGroups = new Set();
    state.visibleByGroup = new Map();
    state.expanded = new Set();
    // Lote A13b: prévia da busca anterior não vaza para a nova
    // (mesma chave módulo|palavra mostraria verbete velho).
    state.previews = new Map();
    state.previewLoading = new Set();
    render();
    try {
      const matches = await findDictionariesWithTerm(all, term, {
        signal: abortCtrl ? abortCtrl.signal : null,
        activePath: (store.getActiveDictionary() || {}).path || '',
        onProgress: (done, total, partial) => {
          if (destroyed || seq !== runSeq) return;
          state.progress = `Verificando ${done} de ${total} ${total === 1 ? 'dicionário' : 'dicionários'} — ${Array.isArray(partial) ? partial.length : 0} com verbete até aqui…`;
          document.querySelectorAll('[data-dh-progress]').forEach((el) => {
            el.textContent = state.progress;
          });
        }
      });
      if (destroyed || seq !== runSeq) return;
      if (abortCtrl && abortCtrl.signal.aborted) {
        state.cancelled = true;
        state.matches = null;
        return;
      }
      state.matches = Array.isArray(matches) ? matches : [];
      state.searchedTerm = term;
      saveHistory(term);
    } catch (err) {
      if (destroyed || seq !== runSeq) return;
      state.matches = null;
      state.error = 'Não foi possível buscar nos dicionários agora. Tente de novo; se continuar, copie o detalhe abaixo.';
      state.errorDetail = String((err && err.message) || err || '');
    } finally {
      if (!destroyed && seq === runSeq) {
        state.busy = false;
        render();
      }
    }
  }

  function groupedMatches() {
    const groups = new Map(CATEGORIES.map(([id]) => [id, []]));
    for (const match of state.matches || []) {
      groups.get(categoryOf(match.module)).push(match);
    }
    return CATEGORIES
      .map(([id, label]) => ({ id, label, items: groups.get(id) }))
      .filter((g) => g.items.length);
  }

  function previewKey(match) {
    return `${match.module.path}|${match.word}`;
  }

  async function loadPreviews(items) {
    // Lote A13b: prévia pedida numa busca não redesenha nem grava
    // por cima da busca seguinte.
    const seq = runSeq;
    const pending = items.filter((m) => !state.previews.has(previewKey(m))
      && !state.previewLoading.has(previewKey(m)));
    if (!pending.length) return;
    pending.forEach((m) => state.previewLoading.add(previewKey(m)));
    let cursor = 0;
    async function next() {
      while (cursor < pending.length) {
        const match = pending[cursor];
        cursor += 1;
        try {
          const entry = await myswordDictionaryAdapter.getEntry(
            match.module.path, match.word
          );
          if (seq === runSeq) state.previews.set(previewKey(match), entry || null);
        } catch (err) {
          if (seq === runSeq) state.previews.set(previewKey(match), null);
        } finally {
          state.previewLoading.delete(previewKey(match));
        }
      }
    }
    await Promise.all([next(), next(), next()]);
    if (!destroyed && seq === runSeq) render();
  }

  function matchCard(match) {
    const key = previewKey(match);
    const entry = state.previews.get(key);
    const expanded = state.expanded.has(key);
    let preview = '<span class="ev-muted">Prévia carrega ao abrir o grupo…</span>';
    if (state.previewLoading.has(key)) {
      preview = '<span class="ev-muted">Lendo a prévia do verbete…</span>';
    } else if (entry) {
      preview = esc(plainPreview(entry.html));
    } else if (state.previews.has(key)) {
      preview = '<span class="ev-muted">Sem prévia legível aqui — abra o verbete no Dicionário.</span>';
    }
    return `<article class="ev-card">
      <div class="ev-card-head">
        <span class="ev-title">${esc(moduleLabel(match.module))}</span>
        <span class="ev-badge">${esc(match.word || state.searchedTerm)}</span>
      </div>
      <div class="ev-verse" style="display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden;line-height:1.5;">${preview}</div>
      ${expanded && entry ? `<div class="ev-verse"${entry.isRtl ? ' dir="rtl"' : ''}>${sanitizeHtmlAllowlist(entry.html || '')}</div>` : ''}
      <div class="ev-row">
        <button type="button" class="ev-btn ghost small" data-dh-expand="${esc(key)}" style="min-height:44px;" ${entry ? '' : 'disabled'}>
          ${expanded ? 'Recolher verbete' : 'Ler verbete aqui'}</button>
        <button type="button" class="ev-btn ghost small" data-dh-open="${esc(key)}" style="min-height:44px;">Abrir no Dicionário</button>
      </div>
    </article>`;
  }

  function bodyHtml() {
    if (!all.length) {
      return renderStatusBox({
        kind: 'empty', title: 'Nenhum dicionário instalado',
        message: 'Instale dicionários no aparelho para buscar em todos de uma vez aqui.'
      });
    }
    if (state.busy) {
      return renderStatusBox({
        kind: 'loading', title: `Buscando “${state.query.trim()}”`,
        message: state.progress || 'Verificando os dicionários instalados…'
      });
    }
    if (state.error) {
      return renderStatusBox({
        kind: 'error', title: 'Não foi possível buscar',
        message: state.error, copyableDetail: state.errorDetail
      });
    }
    if (state.cancelled) {
      return renderStatusBox({
        kind: 'empty', title: 'Busca cancelada',
        message: 'Nada foi alterado nos módulos. Toque em Buscar para tentar de novo.'
      });
    }
    if (!state.matches) {
      return renderStatusBox({
        kind: 'empty', title: 'Um termo, todos os dicionários',
        message: `Digite uma palavra em português, grego, hebraico, transliteração ou código Strong e veja quais dos ${all.length} ${all.length === 1 ? 'dicionário instalado tem' : 'dicionários instalados têm'} o verbete, agrupados por categoria.`
      });
    }
    if (!state.matches.length) {
      return renderStatusBox({
        kind: 'empty', title: `Nenhum verbete para “${state.searchedTerm}”`,
        message: 'Nenhum dicionário instalado trouxe esse termo. Confira a grafia, tente sem acento ou pelo código Strong (ex.: G5485).'
      });
    }
    const groups = groupedMatches();
    const groupsHtml = groups.map((group) => {
      const visible = state.visibleByGroup.get(group.id) || PAGE_SIZE;
      const shown = group.items.slice(0, visible);
      const body = `<div class="ev-grid">${shown.map(matchCard).join('')}</div>
        ${visible < group.items.length
          ? buildAutoLoadSentinelHtml({ id: `dh-sentinel-${group.id}` })
          : renderEndOfList(`Fim da lista — ${group.items.length} ${group.items.length === 1 ? 'dicionário' : 'dicionários'} nesta categoria.`)}`;
      return renderCollapsibleGroup({
        id: `dh-group-${group.id}`,
        title: group.label,
        summary: `${group.items.length} ${group.items.length === 1 ? 'dicionário' : 'dicionários'}`,
        bodyHtml: body,
        open: state.openGroups.has(group.id)
      });
    }).join('');
    return `
      <div style="display:flex;flex-wrap:wrap;align-items:baseline;gap:8px;margin:2px 2px 12px;">
        <span style="font-size:22px;font-weight:800;line-height:1;color:var(--accent);">${state.matches.length}</span>
        <span style="font-size:15px;">de ${all.length} ${all.length === 1 ? 'dicionário tem' : 'dicionários têm'} verbete para
          <strong>“${esc(state.searchedTerm)}”</strong>
          <span class="ev-muted">(${esc(KIND_LABEL[detectLookupKind(state.searchedTerm)] || 'termo')})</span></span>
      </div>
      <p class="ev-muted" style="margin:0 2px 12px;">Abra uma categoria para ler as prévias; o verbete completo abre aqui ou no Dicionário.</p>
      <div data-accordion-group="dict-hub" style="display:flex;flex-direction:column;gap:10px;">
        ${groupsHtml}
      </div>
      ${renderSourceLicenseFooter([
        { label: 'Verbetes', license: 'dicionários instalados no aparelho, somente leitura' },
        { label: 'Busca', license: 'índice local dos módulos; nada sai do aparelho' }
      ])}`;
  }

  function render() {
    if (destroyed) return;
    const prevScrollTop = captureEvScroll(container);
    container.innerHTML = `<div class="ev-wrap" style="overflow-y:auto;max-height:100%;box-sizing:border-box;">
              ${opts.docked ? '' : controlsHtml()}
      
      ${bodyHtml()}
    </div>`;
    restoreEvScroll(container, prevScrollTop);
    if (!opts.docked) bindControls(container);
    bindBody(container);
    // A caixa de controles acompanha o clique na hora (20/12/2026):
    // o mecanismo compartilhado preserva foco, seleção e rolagem de
    // quem está digitando a busca.
    if (typeof opts.syncTopControls === 'function') opts.syncTopControls();
  }

  function bindBody(root) {
    const byKey = new Map((state.matches || []).map((m) => [previewKey(m), m]));
    root.querySelectorAll('details.ev-group[id^="dh-group-"]').forEach((details) => {
      details.addEventListener('toggle', () => {
        const groupId = details.id.replace('dh-group-', '');
        if (details.open) {
          state.openGroups.add(groupId);
          const group = groupedMatches().find((g) => g.id === groupId);
          if (group) {
            const visible = state.visibleByGroup.get(groupId) || PAGE_SIZE;
            loadPreviews(group.items.slice(0, visible));
          }
        } else {
          state.openGroups.delete(groupId);
        }
      });
    });
    for (const group of groupedMatches()) {
      const sentinel = root.querySelector(`#dh-sentinel-${group.id}`);
      if (sentinel) {
        bindAutoLoadSentinel(root, `#dh-sentinel-${group.id}`, () => {
          const visible = (state.visibleByGroup.get(group.id) || PAGE_SIZE) + PAGE_SIZE;
          state.visibleByGroup.set(group.id, visible);
          render();
          loadPreviews(group.items.slice(0, visible));
        });
      }
    }
    root.querySelectorAll('[data-dh-expand]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const key = btn.getAttribute('data-dh-expand');
        if (state.expanded.has(key)) state.expanded.delete(key);
        else state.expanded.add(key);
        render();
      });
    });
    root.querySelectorAll('[data-dh-open]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const match = byKey.get(btn.getAttribute('data-dh-open'));
        if (!match) return;
        window.dispatchEvent(new CustomEvent('app:open-dictionary', {
          detail: {
            term: match.word || state.searchedTerm,
            modulePath: match.module.path
          }
        }));
      });
    });
  }

  if (opts.docked && typeof opts.registerTopControls === 'function') {
    opts.registerTopControls({
      getLabel: () => (state.searchedTerm
        ? `“${state.searchedTerm}” · Dicionários` : 'Todos os Dicionários'),
      hasDot: () => false,
      buildHtml: () => `<section class="vs-card">${controlsHtml()}</section>`,
      bind: (slot) => bindControls(slot),
      onRefresh: () => runSearch()
    });
  }
  render();
  if (state.query.trim()) runSearch();
  return () => {
    destroyed = true;
    runSeq += 1;
    if (abortCtrl) abortCtrl.abort();
  };
}

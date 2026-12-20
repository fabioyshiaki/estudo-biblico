/**
 * Estúdio Visual → Alianças e Promessas (Fase 3, lote F3-5,
 * 19/12/2026): progressão das 6 grandes alianças + outras
 * alianças e renovações, no padrão Festas. Referências e
 * sinal são Fato; condicional/incondicional é Modelo,
 * declarado no cartão. Leitura na versão de comparação
 * escolhida, profecias ligadas sob demanda (módulo
 * Profecias, degradação independente), pontes para Bíblia,
 * Pessoas e Genealogia e Linha Teológica — sem popup.
 */
import {
  buildAutoLoadSentinelHtml, bindAutoLoadSentinel, createSentinelTracker
} from '../core/auto-load-more.js';
import {
  COVENANTS, COVENANT_FILTERS, listCovenants, matchCovenantProphecies
} from '../domain/covenants-catalog.js';
import { loadEbAppJson } from '../formats/ebapp.js';
import {
  getSelectedComparisonBiblePath, getComparisonBibleLabel,
  renderComparisonBibleSelectHtml, bindComparisonBibleSelect,
  createVerseTextLoader
} from './comparison-version-picker.js';
import {
  ensureEvidenceUiStyles, escapeEvidenceHtml as esc,
  renderEvidenceBadge, renderStatusBox, renderSourceLicenseFooter,
  renderEndOfList, captureEvScroll, restoreEvScroll
} from './evidence-ui.js';
import { preservedViewState } from './preserved-view-state.js';

const SCOPE_KEY = 'aliancas-promessas';
const PAGE_SIZE = 8;
const MAX_PREVIEW_VERSES = 12;
const STYLE_ID = 'vs-covenants-styles';

function ensureStyles() {
  if (typeof document === 'undefined' || document.getElementById(STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = `
    .cv-grid { display:grid; gap:9px; grid-template-columns:1fr; }
    @media (min-width: 901px) {
      .cv-grid { grid-template-columns:1fr 1fr; align-items:start; }
    }
    .cv-verse { font-size:var(--fs-3); line-height:1.55; margin:0 0 5px; }
    .cv-verse sup { color:var(--text-muted); font-size:var(--fs-1);
      font-weight:700; margin-right:3px; }
    .cv-list { margin:4px 0 0; padding-left:18px;
      color:var(--text-muted); font-size:var(--fs-2); line-height:1.5; }
    .cv-note { font-size:var(--fs-2); color:var(--text-muted); line-height:1.5; }
  `;
  document.head.appendChild(style);
}

export function renderCovenantsTab(container, opts = {}) {
  if (!container) return () => {};
  ensureEvidenceUiStyles();
  ensureStyles();
  const state = {
    filter: 'todas', query: '', visible: PAGE_SIZE, readingId: '',
    comparisonPath: getSelectedComparisonBiblePath(SCOPE_KEY),
    comparisonLabel: getComparisonBibleLabel(SCOPE_KEY)
  };
  const preserved = preservedViewState('vs-aliancas-promessas');
  if (preserved.snapshot) Object.assign(state, preserved.snapshot);
  state.comparisonPath = getSelectedComparisonBiblePath(SCOPE_KEY);
  state.comparisonLabel = getComparisonBibleLabel(SCOPE_KEY);
  function savePreserved() {
    preserved.snapshot = {
      filter: state.filter, query: state.query,
      visible: state.visible, readingId: state.readingId
    };
  }
  let destroyed = false;
  const sentinels = createSentinelTracker();
  const verseLoader = createVerseTextLoader({
    getPath: () => state.comparisonPath,
    onBatchReady: () => { if (!destroyed) render(); }
  });
  // Profecias ligadas: carregadas sob demanda, uma vez por visita.
  let propheciesState = 'idle'; // idle|loading|ready|missing
  let propheciesList = null;
  const openGroups = new Set(); // grupos abertos pelo usuário (nascem fechados)

  function controlsHtml() {
    return `
      <div class="ev-row" style="margin-bottom:8px;" role="group" aria-label="Progressão das alianças">
        ${COVENANT_FILTERS.map((f) => `<button type="button"
          class="ev-chip${state.filter === f.id ? ' is-active' : ''}"
          data-cv-filter="${f.id}">${esc(f.label)}</button>`).join('')}
      </div>
      <div class="ev-grid" style="grid-template-columns:repeat(auto-fit,minmax(190px,1fr));">
        <label class="ev-field"><span>Buscar aliança, mediador, sinal ou promessa</span>
          <input class="ev-input" type="search" data-cv-query value="${esc(state.query)}"
            placeholder="Ex.: arco-íris, Davi, coração novo…" autocomplete="off"></label>
        ${renderComparisonBibleSelectHtml(SCOPE_KEY)}
      </div>`;
  }

  function bindControls(root) {
    if (!root) return;
    root.querySelectorAll('[data-cv-filter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.filter = btn.getAttribute('data-cv-filter') || 'todas';
        state.visible = PAGE_SIZE;
        render();
      });
    });
    const query = root.querySelector('[data-cv-query]');
    if (query) {
      query.addEventListener('input', () => {
        state.query = query.value || '';
        state.visible = PAGE_SIZE;
        const inDropdown = !container.contains(query);
        render();
        if (!inDropdown) {
          const inp = container.querySelector('[data-cv-query]');
          if (inp) { inp.focus(); inp.setSelectionRange(inp.value.length, inp.value.length); }
        } else if (typeof opts.syncTopControls === 'function') {
          opts.syncTopControls();
        }
      });
    }
    bindComparisonBibleSelect(root, SCOPE_KEY, (path) => {
      state.comparisonPath = path;
      state.comparisonLabel = getComparisonBibleLabel(SCOPE_KEY);
      verseLoader.clear();
      render();
    });
  }

  function refPill(r) {
    return `<button type="button" class="ev-ref-pill"
      data-cv-open="${r.book}:${r.chapter}:${r.startVerse}">${esc(r.label)}</button>`;
  }

  function readingHtml(entry) {
    const r = entry.keyRefs[0];
    if (!r) return '';
    const total = r.endVerse - r.startVerse + 1;
    const shown = Math.min(total, MAX_PREVIEW_VERSES);
    const verses = [];
    let loading = false;
    for (let i = 0; i < shown; i += 1) {
      const verse = r.startVerse + i;
      const text = verseLoader.textFor(r.book, r.chapter, verse);
      if (text === null) loading = true;
      verses.push({ verse, text });
    }
    if (loading && verses.every((v) => !v.text)) {
      return `<p class="ev-muted">Lendo ${esc(r.label)} na versão escolhida (${esc(state.comparisonLabel || 'Bíblia instalada')})…</p>`;
    }
    const body = verses.filter((v) => v.text).map((v) => (
      `<p class="cv-verse"><sup>${v.verse}</sup>${esc(v.text)}</p>`)).join('');
    return `<p class="cv-note"><strong>${esc(r.label)}</strong> · ${esc(state.comparisonLabel || 'versão escolhida')}</p>
      ${body || '<p class="ev-muted">Sem texto deste trecho na versão escolhida.</p>'}
      ${total > shown
        ? `<p class="ev-muted">Trecho longo (${total} versículos): mostrando os primeiros ${shown}; abra na Bíblia para ler tudo.</p>`
        : ''}`;
  }

  function propheciesHtml(entry) {
    if (propheciesState === 'loading') {
      return '<p class="ev-muted">Procurando no módulo Profecias…</p>';
    }
    if (propheciesState === 'missing') {
      return `<p class="ev-muted">Módulo Profecias não localizado neste aparelho.
        Baixe Profecias_PT_ARC.ebapp na conversa, mova para EstudoBiblico/Download
        e abra o aplicativo; o restante desta tela funciona sem ele.</p>`;
    }
    if (propheciesState !== 'ready') {
      return '<p class="ev-muted">Abra de novo para carregar as profecias ligadas.</p>';
    }
    const matches = matchCovenantProphecies(propheciesList, entry);
    if (!matches.length) {
      return '<p class="ev-muted">Nenhuma profecia do módulo casou com os termos desta aliança.</p>';
    }
    return `<p class="cv-note">Cruzamento por termo ${renderEvidenceBadge('Modelo')} — confira cada referência.</p>
      <ul class="cv-list">${matches.map((m) => `<li><strong>${esc(m.refLabel)}</strong>${m.prophet ? ` · ${esc(m.prophet)}` : ''}${m.status ? ` · ${esc(m.status)}` : ''}<br>${esc(m.desc)}</li>`).join('')}</ul>`;
  }

  function groupHtml(entry, key, title, bodyHtml) {
    const gid = `${entry.id}:${key}`;
    return `<details class="ev-about" data-cv-group="${esc(gid)}"${openGroups.has(gid) ? ' open' : ''}>
      <summary>${esc(title)} ▾</summary>
      ${bodyHtml}
    </details>`;
  }

  function entryCard(entry) {
    const reading = state.readingId === entry.id;
    const first = entry.keyRefs[0];
    return `<article class="ev-card" style="border-left:4px solid ${entry.color};">
      <div class="ev-card-head">
        <span class="ev-cat" style="color:${entry.color};">
          ${entry.group === 'grande' ? `Grande aliança ${entry.order} de 6` : 'Outra aliança / renovação'}</span>
        <span>${renderEvidenceBadge('Fato')}${first ? ` ${refPill(first)}` : ''}</span>
      </div>
      <div class="ev-title">${esc(entry.title)}</div>
      <p class="ev-muted" style="margin:0;">
        Classificação: ${esc(entry.classification)} ${renderEvidenceBadge('Modelo')}
        <br>Mediador: <strong>${esc(entry.mediator)}</strong>
        <br>Beneficiário: ${esc(entry.beneficiary)}
        <br>Sinal: ${esc(entry.sign)}</p>
      <p class="cv-note" style="margin:0;">${esc(entry.summary)}</p>
      <div class="ev-row" aria-label="Passagens-chave">
        <span class="cv-note">Passagens-chave:</span>
        ${entry.keyRefs.map(refPill).join('')}
      </div>
      ${groupHtml(entry, 'promessas', `Promessas e termos centrais (${entry.promises.length})`,
        `<ul class="cv-list">${entry.promises.map((p) => `<li>${esc(p)}</li>`).join('')}</ul>`)}
      ${entry.ntEchoes.length
        ? groupHtml(entry, 'nt', `Cumprimento e ecos no NT (${entry.ntEchoes.length})`,
          `<div class="ev-row">${entry.ntEchoes.map(refPill).join('')}</div>`)
        : ''}
      ${groupHtml(entry, 'profecias', 'Profecias ligadas no módulo Profecias',
        propheciesHtml(entry))}
      ${reading ? readingHtml(entry) : ''}
      <p class="cv-note" data-cv-people-note="${esc(entry.id)}" hidden></p>
      <div class="ev-row">
        <button type="button" class="ev-btn ghost small" data-cv-read="${esc(entry.id)}"
          aria-expanded="${reading ? 'true' : 'false'}">
          ${reading ? 'Fechar leitura' : 'Ler texto principal'}</button>
        ${first ? `<button type="button" class="ev-btn ghost small"
          data-cv-open="${first.book}:${first.chapter}:${first.startVerse}">Abrir texto na Bíblia</button>` : ''}
        ${entry.personQuery
          ? `<button type="button" class="ev-btn ghost small"
              data-cv-people="${esc(entry.id)}">Ver ${esc(entry.personQuery)} na Genealogia</button>`
          : ''}
        ${opts.onOpenTab
          ? `<button type="button" class="ev-btn ghost small"
              data-cv-timeline="${esc(entry.id)}">Linha Teológica: Aliança</button>`
          : ''}
      </div>
    </article>`;
  }

  async function loadProphecies() {
    if (propheciesState === 'loading' || propheciesState === 'ready') return;
    propheciesState = 'loading';
    render();
    try {
      const json = await loadEbAppJson('profecias', 'dados');
      const arr = Array.isArray(json) ? json
        : (Array.isArray(json && json.profecias) ? json.profecias : null);
      if (!arr) throw new Error('sem dados');
      propheciesList = arr;
      propheciesState = 'ready';
    } catch (err) {
      propheciesState = 'missing';
    }
    if (!destroyed) render();
  }

  async function openInGenealogy(entry, noteEl) {
    const showNote = (msg) => {
      if (noteEl) { noteEl.hidden = false; noteEl.textContent = msg; }
    };
    try {
      const [{ searchPeople }, peopleMod] = await Promise.all([
        import('../formats/people-service.js'),
        import('./people-tree-modal.js')
      ]);
      const found = await searchPeople(entry.personQuery, 12).catch(() => []);
      const list = Array.isArray(found) ? found : [];
      const norm = (s) => String(s || '').normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
      const exact = list.find((p) => norm(p.name) === norm(entry.personQuery))
        || list.find((p) => norm(p.name).startsWith(norm(entry.personQuery)));
      if (!exact || !exact.id) {
        showNote(`Não localizei "${entry.personQuery}" na base de Pessoas deste aparelho.`);
        return;
      }
      const first = entry.keyRefs[0] || {};
      peopleMod.openPeopleTreeModal({
        book: first.book || 0, chapter: first.chapter || 0,
        verse: first.startVerse || 0,
        initialPersonId: Number(exact.id) || 0,
        initialMode: 'family',
        docked: Boolean(opts.docked),
        restoreMemory: false,
        onNavigateBible: (parsed) => {
          if (typeof opts.onNavigateVerse === 'function') opts.onNavigateVerse(parsed);
        }
      });
    } catch (err) {
      showNote('Não foi possível abrir Pessoas e Genealogia agora. Tente de novo.');
    }
  }

  function render() {
    sentinels.clearAll();
    if (destroyed) return;
    const prevScrollTop = captureEvScroll(container);
    const filtered = listCovenants({ filter: state.filter, query: state.query });
    const shown = filtered.slice(0, state.visible);
    container.innerHTML = `<div class="ev-wrap" style="box-sizing:border-box;">
      ${opts.docked ? '' : `<section class="vs-card">${controlsHtml()}</section>`}
      <p class="ev-intro">A progressão das alianças, da promessa no jardim à Nova Aliança —
        mediador, sinal, promessas e cumprimento, com leitura na versão escolhida.
        Referências são fato do texto; chamar uma aliança de condicional ou
        incondicional é classificação teológica (Modelo).</p>
      <p class="ev-muted">Exibindo <strong>${shown.length}</strong> de ${filtered.length} aliança(s)
        de ${COVENANTS.length} no catálogo.</p>
      ${filtered.length
        ? `<div class="cv-grid">${shown.map(entryCard).join('')}</div>`
        : renderStatusBox({
          kind: 'empty', title: 'Nenhuma aliança neste filtro',
          message: 'Troque a pílula da progressão ou limpe a busca para ver o catálogo completo.'
        })}
      ${state.visible < filtered.length
        ? buildAutoLoadSentinelHtml({ id: 'cv-sentinel' })
        : (filtered.length ? renderEndOfList(`Fim da lista — ${filtered.length} aliança(s).`) : '')}
      ${renderSourceLicenseFooter([
        { label: 'Catálogo de alianças e promessas', license: 'curadoria do aplicativo, referências conferíveis na Bíblia' },
        { label: 'Profecias ligadas', license: 'módulo Profecias instalado no aparelho, cruzamento por termo' },
        { label: 'Texto da passagem', license: 'versão escolhida por você entre as Bíblias instaladas' }
      ])}
    </div>`;
    restoreEvScroll(container, prevScrollTop);
    if (!opts.docked) bindControls(container);
    container.querySelectorAll('[data-cv-group]').forEach((det) => {
      det.addEventListener('toggle', () => {
        const gid = det.getAttribute('data-cv-group') || '';
        if (det.open) {
          openGroups.add(gid);
          if (gid.endsWith(':profecias')) loadProphecies();
        } else {
          openGroups.delete(gid);
        }
      });
    });
    container.querySelectorAll('[data-cv-read]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-cv-read');
        state.readingId = state.readingId === id ? '' : id;
        render();
      });
    });
    container.querySelectorAll('[data-cv-open]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const [book, chapter, verse] = String(btn.getAttribute('data-cv-open') || '')
          .split(':').map(Number);
        if (book > 0 && chapter > 0 && typeof opts.onNavigateVerse === 'function') {
          opts.onNavigateVerse({ book, chapter, verse: verse || 1 });
        }
      });
    });
    container.querySelectorAll('[data-cv-people]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const entry = COVENANTS.find((c) => c.id === btn.getAttribute('data-cv-people'));
        if (!entry) return;
        const noteEl = container.querySelector(
          `[data-cv-people-note="${entry.id}"]`);
        openInGenealogy(entry, noteEl);
      });
    });
    container.querySelectorAll('[data-cv-timeline]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (typeof opts.onOpenTab !== 'function') return;
        // Ponte com tema pronto: a Linha Teológica abre em "Aliança"
        // e cruza sozinha (sem resultado restaurado de outro tema).
        preservedViewState('vs-linha-teologica').snapshot = {
          themeId: 'alianca', query: '', activeEra: '', visible: 24, result: null
        };
        const entry = COVENANTS.find((c) => c.id === btn.getAttribute('data-cv-timeline'));
        const first = (entry && entry.keyRefs[0]) || {};
        opts.onOpenTab('linha-teologica', {
          book: first.book, chapter: first.chapter, verse: first.startVerse
        });
      });
    });
    const sentinel = container.querySelector('#cv-sentinel');
    if (sentinel) {
      sentinels.track(bindAutoLoadSentinel(container, '#cv-sentinel', () => {
        state.visible += PAGE_SIZE;
        render();
      }));
    }
    savePreserved();
    if (typeof opts.syncTopControls === 'function') opts.syncTopControls();
  }

  if (opts.docked && typeof opts.registerTopControls === 'function') {
    opts.registerTopControls({
      getLabel: () => {
        const found = COVENANT_FILTERS.find((f) => f.id === state.filter);
        const parts = [found ? found.label : 'Todas'];
        if (state.comparisonLabel) parts.push(state.comparisonLabel);
        if (state.query.trim()) parts.push(`"${state.query.trim()}"`);
        return parts.join(' · ');
      },
      hasDot: () => state.filter !== 'todas' || Boolean(state.query.trim()),
      buildHtml: () => `<section class="vs-card">${controlsHtml()}</section>`,
      bind: (slot) => bindControls(slot)
    });
  }
  render();
  return () => {
    savePreserved();
    destroyed = true;
    verseLoader.dispose();
    sentinels.clearAll();
  };
}

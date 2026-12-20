/**
 * Estúdio Visual → Realia do Capítulo (N25, Fase 2 Lote 13,
 * 19/12/2026): plantas, animais, minerais/pedras, objetos/vestes e
 * alimentos do capítulo atual, cruzando os léxicos temáticos UBS
 * (UBSOpenLicense) com os tokens do Texto Original.
 *
 * Cartões no padrão Festas (borda esquerda por categoria), filtros em
 * pílulas .is-active, versículos clicáveis pela regra do painel (sem
 * popup), texto do versículo na versão de comparação escolhida
 * (nunca ARC fixa), selos Fato/Inferência (identificação debatida ou
 * candidato só do Texto Original), grupos recolhíveis nascendo
 * fechados (explicação UBS, dicionário UBS por Strong, dicionários
 * instalados, foto de museu). Foto só aparece se carregar dentro do
 * app — se não carregar, sem foto e sem lista de links.
 */
import {
  REALIA_CATEGORIES, loadChapterRealia,
  loadRealiaDictionaryEntry, loadRealiaMuseumPhoto
} from '../formats/chapter-realia-service.js';
import { CANON_BOOKS, formatReference } from '../core/canon.js';
import { store } from '../core/store.js';
import { findDictionariesWithTerm, lookupExactAcrossDictionaries } from '../formats/dictionary-lookup.js';
import {
  getSelectedComparisonBiblePath, renderComparisonBibleSelectHtml,
  bindComparisonBibleSelect, createVerseTextLoader
} from './comparison-version-picker.js';
import {
  ensureEvidenceUiStyles, escapeEvidenceHtml as esc,
  renderCollapsibleGroup, renderStatusBox,
  renderSourceLicenseFooter, renderPassagePill, bindPassagePills,
  renderEndOfList, captureEvScroll, restoreEvScroll
} from './evidence-ui.js';
import { renderUiIcon } from './ui-icons.js';
import { renderLexicosUbsTab } from './visual-studio-fontes-novas.js';
import { buildAutoLoadSentinelHtml, bindAutoLoadSentinel, createSentinelTracker } from '../core/auto-load-more.js';

const SCOPE_KEY = 'realia-capitulo';
const PAGE_SIZE = 24;
const STYLE_ID = 'rl-realia-styles';

function ensureStyles() {
  if (typeof document === 'undefined' || document.getElementById(STYLE_ID)) return;
  const st = document.createElement('style');
  st.id = STYLE_ID;
  st.textContent = `
    .rl-grid { display:grid; grid-template-columns:repeat(auto-fit,minmax(255px,1fr)); gap:9px; }
    .rl-original { font-size:15px; font-weight:700; color:var(--text-main); }
    .rl-photo { max-width:100%; border-radius:10px; border:1px solid var(--border);
      display:block; margin-top:8px; }
    .rl-nav { display:flex; gap:6px; align-items:center; flex-wrap:wrap; }
    .rl-nav select, .rl-nav input { font:inherit; }
  `;
  document.head.appendChild(st);
}

function categoryMeta(id) {
  return REALIA_CATEGORIES.find((c) => c.id === id) || REALIA_CATEGORIES[3];
}

export function renderRealiaTab(container, opts = {}) {
  if (!container) return () => {};
  ensureEvidenceUiStyles();
  ensureStyles();
  const cur = store.getState() || {};
  const state = {
    book: Number(opts.initialBook) || Number(cur.book) || 3,
    chapter: Number(opts.initialChapter) || Number(cur.chapter) || 1,
    category: 'todas',
    area: opts.initialArea === 'verbetes' ? 'verbetes' : 'capitulo',
    data: undefined,
    error: '',
    shown: PAGE_SIZE,
    verseTexts: new Map(),
    comparisonPath: getSelectedComparisonBiblePath(SCOPE_KEY),
    dictUbs: new Map(),
    dictInstalled: new Map(),
    photos: new Map()
  };
  let destroyed = false;
  let verbetesCleanup = null;
  const sentinels = createSentinelTracker();
  let sentinelCleanup = null;
  let loadSeq = 0;

  function bookMeta() {
    return CANON_BOOKS.find((b) => b.id === state.book) || CANON_BOOKS[0];
  }
  function chapterLabel() {
    return `${bookMeta().name} ${state.chapter}`;
  }

  async function load() {
    const seq = ++loadSeq;
    state.data = undefined;
    state.error = '';
    state.shown = PAGE_SIZE;
    render();
    try {
      const data = await loadChapterRealia(state.book, state.chapter);
      if (destroyed || seq !== loadSeq) return;
      state.data = data;
    } catch (err) {
      if (destroyed || seq !== loadSeq) return;
      state.error = err && err.message ? err.message : String(err);
      state.data = null;
    }
    if (!destroyed) render();
  }

  // UX-5: pedidos de texto coalescidos — 1 redesenho por lote.
  const verseLoader = createVerseTextLoader({
    getPath: () => state.comparisonPath,
    onBatchReady: () => { if (!destroyed) render(); }
  });

  function verseTextFor(verse) {
    return verseLoader.textFor(state.book, state.chapter, verse);
  }

  function versesHtml(item) {
    const first = item.verses[0];
    const text = first ? verseTextFor(first) : null;
    const pills = item.verses.map((v) => renderPassagePill(state.book, state.chapter, v)).join(' ');
    return `<div>
      <div class="ev-row">${pills}</div>
      ${first ? `<div class="ev-verse" style="margin-top:6px;">${!state.comparisonPath
        ? '<span class="ev-muted">(escolha uma Bíblia instalada para ver o texto do versículo)</span>'
        : text === null ? '<span class="ev-muted">carregando o texto…</span>'
          : text ? esc(text) : '<span class="ev-muted">(sem texto nesta versão)</span>'}</div>` : ''}
    </div>`;
  }

  function dictUbsHtml(item) {
    if (!item.strongs.length) return '';
    const key = item.id;
    const entry = state.dictUbs.get(key);
    let body;
    if (!entry) {
      body = `<button type="button" class="ev-btn ghost small" data-rl-dict-ubs="${esc(key)}">
        Ver verbete do dicionário UBS (${esc(item.strongs.join(', '))})</button>`;
    } else if (entry.loading) {
      body = '<p class="ev-muted" style="margin:0;">Consultando o dicionário UBS…</p>';
    } else if (entry.error) {
      body = `<p class="ev-muted" style="margin:0;">Não foi possível consultar: ${esc(entry.error)}</p>`;
    } else if (!entry.rows.length) {
      body = '<p class="ev-muted" style="margin:0;">O dicionário UBS não traz verbete para este Strong.</p>';
    } else {
      body = entry.rows.map((row) => `
        <div style="margin:4px 0;">
          <strong>${esc(row.lema)}</strong> <span class="ev-muted">(${esc(row.lingua)})</span>
          ${row.definitions.map((d) => `<p class="ev-muted" style="margin:4px 0;">${esc(d.text)}${d.lang && d.lang !== 'pt' ? ` <em>(definição em ${esc(d.lang)}, como está na fonte)</em>` : ''}</p>`).join('')}
        </div>`).join('');
    }
    return renderCollapsibleGroup({
      title: 'Dicionário semântico UBS',
      summary: item.strongs.join(', '),
      bodyHtml: body
    });
  }

  function dictInstalledHtml(item) {
    const term = item.namePt.split(/[,;(]/)[0].trim();
    if (!term) return '';
    const entry = state.dictInstalled.get(item.id);
    let body;
    if (!entry) {
      body = `<button type="button" class="ev-btn ghost small" data-rl-dict-inst="${esc(item.id)}">
        Buscar “${esc(term)}” nos dicionários instalados</button>
        <p class="ev-muted" style="margin:6px 0 0;">A busca só roda ao tocar — nada é varrido sozinho.</p>`;
    } else if (entry.loading) {
      body = `<p class="ev-muted" style="margin:0;">Buscando “${esc(term)}” nos dicionários instalados…</p>`;
    } else if (entry.error) {
      body = `<p class="ev-muted" style="margin:0;">Não foi possível buscar: ${esc(entry.error)}</p>`;
    } else if (!entry.matches.length) {
      body = `<p class="ev-muted" style="margin:0;">Nenhum dicionário instalado traz verbete para “${esc(term)}” — vazio, não erro.</p>`;
    } else {
      const withText = entry.matches.filter((m) => m.text);
      body = `<p class="ev-muted" style="margin:0 0 6px;">${entry.matches.length} ${entry.matches.length === 1 ? 'dicionário instalado traz' : 'dicionários instalados trazem'} verbete para “${esc(term)}”${withText.length ? `; texto de ${withText.length} deles aqui, com a fonte de cada um (verbete igual em mais de um dicionário aparece uma vez só)` : ''}:</p>`
        + entry.matches.slice(0, 12).map((m) => m.text
          ? `<div style="margin:8px 0;"><strong style="color:var(--text-main);">${esc(m.label)}</strong>
              <span class="ev-muted">· verbete “${esc(m.word)}”</span>
              <p class="ev-muted" style="margin:4px 0;line-height:1.6;">${esc(m.text)}</p></div>`
          : `<div class="ev-muted" style="margin:2px 0;">
              <strong style="color:var(--text-main);">${esc(m.label)}</strong> · ${esc(m.word)}</div>`).join('')
        + (entry.matches.length > 12 ? `<p class="ev-muted" style="margin:6px 0 0;">e mais ${entry.matches.length - 12} dicionário(s) com o verbete…</p>` : '');
    }
    return renderCollapsibleGroup({
      title: 'Nos dicionários instalados',
      summary: `“${term}”`,
      bodyHtml: body
    });
  }

  function photoHtml(item) {
    if (item.category !== 'objetos' && item.category !== 'minerais') return '';
    if (!item.nameEn) return '';
    const entry = state.photos.get(item.id);
    let body;
    if (!entry) {
      body = `<button type="button" class="ev-btn ghost small" data-rl-photo="${esc(item.id)}">
        ${renderUiIcon('photos', { size: 14 })} Foto de objeto semelhante em museu</button>
        <p class="ev-muted" style="margin:6px 0 0;">Busca no MoedasFotosMuseus pelo nome em inglês
        (“${esc(item.nameEn)}”); a imagem é buscada na internet só ao tocar e só aparece se carregar dentro do app.</p>`;
    } else if (entry.loading) {
      body = '<p class="ev-muted" style="margin:0;">Procurando foto no módulo de museus…</p>';
    } else if (entry.error) {
      body = `<p class="ev-muted" style="margin:0;">Sem foto: ${esc(entry.error)}</p>`;
    } else if (!entry.photo) {
      body = '<p class="ev-muted" style="margin:0;">Sem foto: o módulo de museus não traz objeto com imagem para este nome.</p>';
    } else if (entry.failed) {
      body = '<p class="ev-muted" style="margin:0;">Sem foto: a imagem não carregou dentro do app (sem internet ou endereço fora do ar).</p>';
    } else {
      const p = entry.photo;
      body = `<img class="rl-photo" src="${esc(p.imageUrl)}" alt="${esc(p.title)}"
          data-rl-photo-img="${esc(item.id)}" loading="lazy">
        <p class="ev-muted" style="margin:6px 0 0;">Objeto semelhante (busca pelo nome em inglês
        “${esc(p.term)}”, ): ${esc(p.title)} ·
        ${esc(p.museum)} · licença ${esc(p.license)}${p.credit ? ` · ${esc(p.credit)}` : ''}.</p>`;
    }
    return renderCollapsibleGroup({
      title: 'Foto de museu',
      summary: 'só se carregar no app',
      bodyHtml: body
    });
  }

  function cardHtml(item) {
    const meta = categoryMeta(item.category);
    const original = [
      item.lemas.join(', '),
      item.translits.length ? `(${item.translits.join(', ')})` : '',
      item.strongs.length ? `· ${item.strongs.join(', ')}` : ''
    ].filter(Boolean).join(' ');
    const sourceNote = item.source === 'ubs'
      ? `Verbete UBS ${esc(item.colecao)} ${esc(item.chave)}${item.nameEn && !item.untranslated ? ` · na fonte: ${esc(item.nameEn)}` : ''}${item.untranslated ? ' · título ainda transliterado na fonte: identificação não assentada' : ''}${item.debated && !item.untranslated ? ' · identificação debatida na discussão da UBS' : ''}${item.tokenMatched ? '' : ' · sem token casado pelo lema neste capítulo (Strong/glosa não mostrados)'}`
      : 'Candidato do Texto Original pelo domínio semântico, sem verbete UBS citando este capítulo: a palavra ocorre aqui, a categoria vem do domínio.';
    const explanation = item.explanation.length
      ? renderCollapsibleGroup({
        title: 'Explicação da UBS',
        summary: 'discussão do verbete',
        bodyHtml: item.explanation.map((p) => `<p class="ev-muted" style="margin:4px 0;line-height:1.65;">${esc(p)}</p>`).join('')
      })
      : '';
    return `<section class="ev-card" style="border-left-color:${meta.color};">
      <div class="ev-cat" style="color:${meta.color};">${esc(meta.label)}</div>
      <div class="ev-card-head">
        <span class="ev-title">${esc(item.namePt)}</span>
      </div>
      ${original ? `<div class="rl-original">${esc(original)}</div>` : ''}
      ${item.glosses.length ? `<p class="ev-muted" style="margin:0;">Glosa no capítulo: ${esc(item.glosses.join(' · '))}${item.domains.length ? ` · domínio: ${esc(item.domains.join(' · '))}` : ''}</p>` : ''}
      ${versesHtml(item)}
      <p class="ev-muted" style="margin:0;">${sourceNote}</p>
      ${explanation}
      ${dictUbsHtml(item)}
      ${dictInstalledHtml(item)}
      ${photoHtml(item)}
    </section>`;
  }

  function filteredItems() {
    const items = (state.data && state.data.items) || [];
    return state.category === 'todas' ? items : items.filter((i) => i.category === state.category);
  }

  function bodyHtml() {
    if (state.data === undefined) {
      return renderStatusBox({
        kind: 'loading', title: `Lendo plantas, animais e objetos de ${chapterLabel()}…`,
        message: 'Cruzando os dicionários UBS de animais, plantas e objetos com as palavras do Texto Original deste capítulo.'
      });
    }
    if (!state.data) {
      return renderStatusBox({
        kind: 'error', title: 'Não foi possível ler as plantas, animais e objetos do capítulo',
        message: state.error, copyableDetail: state.error
      }) + '<button type="button" class="ev-btn" data-rl-retry="1">Tentar de novo</button>';
    }
    const data = state.data;
    const degraded = data.degraded.length
      ? renderStatusBox({
        kind: 'empty', title: 'Parte das fontes não está no aparelho (declarado)',
        message: data.degraded.join(' ')
      }) + '<button type="button" class="ev-btn ghost small" data-rl-retry="1">Tentar de novo</button>'
      : '';
    const items = filteredItems();
    let list;
    if (!data.items.length) {
      list = renderStatusBox({
        kind: 'empty', title: `Nenhuma planta, animal ou objeto encontrado em ${chapterLabel()}`,
        message: data.ubsAvailable
          ? 'Os léxicos UBS não citam este capítulo e nenhum token caiu nos domínios de plantas, animais, minerais, objetos ou alimentos. Vazio não é erro: troque o capítulo acima para conferir outro.'
          : 'Sem o UBSOpenLicense.ebapp e sem candidatos do Texto Original neste capítulo, não há o que listar. Instale o módulo nomeado acima e tente de novo.'
      });
    } else if (!items.length) {
      list = renderStatusBox({
        kind: 'empty', title: 'Nada nesta categoria neste capítulo',
        message: `Em ${chapterLabel()} não há item de ${categoryMeta(state.category).label}. As outras categorias têm ${data.items.length} item(ns) — toque em Todas.`
      });
    } else {
      const shownItems = items.slice(0, state.shown);
      const tail = items.length > shownItems.length
        ? buildAutoLoadSentinelHtml({ id: 'rl-list-sentinel', text: `Carregando mais… (${shownItems.length} de ${items.length})` })
        : renderEndOfList(`Fim da lista · ${items.length} ${items.length === 1 ? 'item' : 'itens'} em ${chapterLabel()}`);
      list = `<div class="rl-grid">${shownItems.map(cardHtml).join('')}</div>${tail}`;
    }
    const gaps = [];
    REALIA_CATEGORIES.forEach((cat) => {
      if (!data.counts[cat.id]) gaps.push(cat.label);
    });
    return `
      ${degraded}
      <p class="ev-muted" style="margin:0;">${data.ubsCount} ${data.ubsCount === 1 ? 'verbete' : 'verbetes'} UBS citando ${esc(chapterLabel())}
        + ${data.candidateCount} ${data.candidateCount === 1 ? 'candidato' : 'candidatos'} só do Texto Original
        (${data.tokenCount} ${data.tokenCount === 1 ? 'token lido' : 'tokens lidos'}${data.edition ? `, edição ${esc(data.edition)}` : ''}).
        ${gaps.length ? `Sem item neste capítulo: ${esc(gaps.join(', '))} — lacuna declarada, nada inventado.` : ''}
        Cada cartão junta o verbete UBS, a palavra no Texto Original e, ao tocar, o verbete dos dicionários instalados — fonte declarada em cada dado.</p>
      ${list}
      ${renderSourceLicenseFooter([
        { label: 'UBSOpenLicense.ebapp (dicionários UBS de animais, plantas e objetos e dicionário semântico)', license: 'UBS Open License, CC BY-SA; português da UBS, não necessariamente a forma da ARC' },
        { label: 'Texto Original (macula_bible.db)', license: 'tokens, Strong, glosa e domínio do capítulo' },
        { label: 'MoedasFotosMuseus.ebapp (foto sob demanda)', license: 'Met, Cleveland e Smithsonian, CC0-1.0; imagem buscada na internet ao tocar' },
        { label: 'Texto do versículo', license: 'versão de comparação escolhida por você' }
      ])}`;
  }

  function areaHtml() {
    return `<div class="ev-row" role="group" aria-label="Área" style="margin-bottom:10px;">
        <button type="button" class="ev-chip${state.area === 'capitulo' ? ' is-active' : ''}"
          data-rl-area="capitulo">Por capítulo</button>
        <button type="button" class="ev-chip${state.area === 'verbetes' ? ' is-active' : ''}"
          data-rl-area="verbetes">Verbetes de animais, plantas e objetos</button>
      </div>`;
  }

  function controlsHtml() {
    if (state.area === 'verbetes') return areaHtml();
    const counts = (state.data && state.data.counts) || {};
    const total = state.data ? state.data.items.length : 0;
    const bookOptions = CANON_BOOKS.map((b) => `
      <option value="${b.id}"${b.id === state.book ? ' selected' : ''}>${esc(b.name)}</option>`).join('');
    return `
      ${areaHtml()}
      <div class="rl-nav">
        <label class="ev-field" style="flex:1;min-width:170px;"><span>Livro</span>
          <select class="ev-select" data-rl-book="1">${bookOptions}</select></label>
        <label class="ev-field" style="width:110px;"><span>Capítulo</span>
          <input class="ev-input" type="number" min="1" max="${bookMeta().chapters}"
            value="${state.chapter}" data-rl-chapter="1"></label>
        <button type="button" class="ev-btn ghost small" data-rl-prev="1" aria-label="Capítulo anterior">${renderUiIcon('chevronLeft', { size: 15 })}</button>
        <button type="button" class="ev-btn ghost small" data-rl-next="1" aria-label="Capítulo seguinte">${renderUiIcon('chevronRight', { size: 15 })}</button>
        <button type="button" class="ev-btn small" data-rl-go="1">Ver capítulo</button>
      </div>
      <div class="ev-row" role="group" aria-label="Categoria" style="margin-top:10px;">
        <button type="button" class="ev-chip${state.category === 'todas' ? ' is-active' : ''}"
          data-rl-cat="todas">Todas (${total})</button>
        ${REALIA_CATEGORIES.map((cat) => `
          <button type="button" class="ev-chip${state.category === cat.id ? ' is-active' : ''}"
            data-rl-cat="${cat.id}" style="border-color:${cat.color};">${esc(cat.label)} (${counts[cat.id] || 0})</button>`).join('')}
      </div>
      <div style="margin-top:10px;">
        ${renderComparisonBibleSelectHtml(SCOPE_KEY, { label: 'Versão do texto do versículo' })}
      </div>`;
  }

  function gotoChapter(book, chapter) {
    const meta = CANON_BOOKS.find((b) => b.id === Number(book)) || CANON_BOOKS[0];
    state.book = meta.id;
    state.chapter = Math.min(meta.chapters, Math.max(1, Number(chapter) || 1));
    state.category = 'todas';
    verseLoader.clear();
    load();
  }

  function findItem(id) {
    return ((state.data && state.data.items) || []).find((i) => i.id === id) || null;
  }

  async function runDictUbs(item) {
    state.dictUbs.set(item.id, { loading: true });
    render();
    try {
      const rows = [];
      for (const strong of item.strongs.slice(0, 3)) {
        rows.push(...await loadRealiaDictionaryEntry(strong));
      }
      state.dictUbs.set(item.id, { rows });
    } catch (err) {
      state.dictUbs.set(item.id, {
        error: err && err.message ? err.message : String(err)
      });
    }
    if (!destroyed) render();
  }

  async function runDictInstalled(item) {
    const term = item.namePt.split(/[,;(]/)[0].trim();
    state.dictInstalled.set(item.id, { loading: true });
    render();
    try {
      const all = store.getDictionaries()
        .filter((m) => m && m.path && !m.isWikipedia && !m.isVirtualDictionary);
      if (!all.length) {
        state.dictInstalled.set(item.id, {
          error: 'nenhum dicionário instalado foi encontrado no aparelho.'
        });
      } else {
        const matches = await findDictionariesWithTerm(all, term, {
          activePath: (store.getActiveDictionary() || {}).path || ''
        });
        const list = (Array.isArray(matches) ? matches : []).map((m) => ({
          module: m.module || null,
          label: (m.module && (m.module.title || m.module.abbr || m.module.fileName)) || 'Dicionário',
          word: m.word || term,
          text: ''
        }));
        // Junta o texto do verbete no próprio cartão (20/12/2026):
        // até 8 dicionários, verbete repetido aparece uma vez só.
        const seenTexts = new Set();
        for (const m of list.slice(0, 8)) {
          if (!m.module) continue;
          try {
            const hit = await lookupExactAcrossDictionaries([m.module], term);
            const raw = hit && hit.entry ? String(hit.entry.html || hit.entry.text || '') : '';
            const text = raw.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
            if (!text) continue;
            const key = text.slice(0, 160).toLowerCase();
            if (seenTexts.has(key)) continue;
            seenTexts.add(key);
            m.word = String((hit.entry && hit.entry.word) || m.word);
            m.text = text.length > 900 ? `${text.slice(0, 900)}…` : text;
          } catch (err) { /* sem texto deste dicionário; o nome fica */ }
        }
        state.dictInstalled.set(item.id, {
          matches: list.map(({ label, word, text }) => ({ label, word, text }))
        });
      }
    } catch (err) {
      state.dictInstalled.set(item.id, {
        error: err && err.message ? err.message : String(err)
      });
    }
    if (!destroyed) render();
  }

  async function runPhoto(item) {
    state.photos.set(item.id, { loading: true });
    render();
    try {
      const photo = await loadRealiaMuseumPhoto(item.nameEn);
      state.photos.set(item.id, { photo });
    } catch (err) {
      state.photos.set(item.id, {
        error: err && err.message ? err.message : String(err)
      });
    }
    if (!destroyed) render();
  }

  function bindControls(root) {
    root.querySelectorAll('[data-rl-area]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const area = btn.getAttribute('data-rl-area');
        if (area && area !== state.area) { state.area = area; render(); }
      });
    });
    const bookSel = root.querySelector('[data-rl-book]');
    const chapInput = root.querySelector('[data-rl-chapter]');
    const go = () => gotoChapter(
      bookSel ? Number(bookSel.value) : state.book,
      chapInput ? Number(chapInput.value) : state.chapter
    );
    const goBtn = root.querySelector('[data-rl-go]');
    if (goBtn) goBtn.addEventListener('click', go);
    if (chapInput) {
      chapInput.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') go(); });
    }
    const prev = root.querySelector('[data-rl-prev]');
    if (prev) prev.addEventListener('click', () => gotoChapter(state.book, state.chapter - 1));
    const next = root.querySelector('[data-rl-next]');
    if (next) next.addEventListener('click', () => gotoChapter(state.book, state.chapter + 1));
    root.querySelectorAll('[data-rl-cat]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.category = btn.getAttribute('data-rl-cat') || 'todas';
        state.shown = PAGE_SIZE;
        render();
      });
    });
    bindComparisonBibleSelect(root, SCOPE_KEY, (path) => {
      state.comparisonPath = path;
      verseLoader.clear();
      render();
    });
  }

  function bindBody(root) {
    bindPassagePills(root, (ref) => {
      if (typeof opts.onNavigateVerse === 'function') opts.onNavigateVerse(ref);
    });
    root.querySelectorAll('[data-rl-retry]').forEach((btn) => {
      btn.addEventListener('click', load);
    });
    root.querySelectorAll('[data-rl-dict-ubs]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const item = findItem(btn.getAttribute('data-rl-dict-ubs'));
        if (item) runDictUbs(item);
      });
    });
    root.querySelectorAll('[data-rl-dict-inst]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const item = findItem(btn.getAttribute('data-rl-dict-inst'));
        if (item) runDictInstalled(item);
      });
    });
    root.querySelectorAll('[data-rl-photo]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const item = findItem(btn.getAttribute('data-rl-photo'));
        if (item) runPhoto(item);
      });
    });
    root.querySelectorAll('[data-rl-photo-img]').forEach((img) => {
      img.addEventListener('error', () => {
        const id = img.getAttribute('data-rl-photo-img');
        const entry = state.photos.get(id);
        if (entry && !entry.failed) {
          entry.failed = true;
          render();
        }
      });
    });
    if (sentinelCleanup) { sentinelCleanup(); sentinelCleanup = null; }
    sentinelCleanup = sentinels.track(bindAutoLoadSentinel(root, '#rl-list-sentinel', () => {
      state.shown += PAGE_SIZE;
      render();
    }));
  }

  function render() {
    sentinels.clearAll();
    if (destroyed) return;
    if (verbetesCleanup) { verbetesCleanup(); verbetesCleanup = null; }
    const prevScrollTop = captureEvScroll(container);
    if (state.area === 'verbetes') {
      container.innerHTML = `<div class="ev-wrap" style="padding:12px;overflow-y:auto;max-height:100%;box-sizing:border-box;">
              ${opts.docked ? '' : controlsHtml()}
        <p class="ev-intro">Verbetes dos dicionários UBS de animais, plantas e objetos: termos hebraicos/gregos, passagens e discussão de identificação.</p>
        <div data-rl-verbetes="1"></div>
      </div>`;
      restoreEvScroll(container, prevScrollTop);
      if (!opts.docked) bindControls(container);
      const host = container.querySelector('[data-rl-verbetes]');
      if (host) {
        verbetesCleanup = renderLexicosUbsTab(host, {
          onNavigateVerse: opts.onNavigateVerse
        }) || null;
      }
      if (typeof opts.syncTopControls === 'function') opts.syncTopControls();
      return;
    }
    container.innerHTML = `<div class="ev-wrap" style="padding:12px;overflow-y:auto;max-height:100%;box-sizing:border-box;">
              ${opts.docked ? '' : controlsHtml()}
        <p class="ev-intro">Plantas, animais, minerais e pedras, objetos e vestes e alimentos de <strong>${esc(chapterLabel())}</strong> (${esc(formatReference(state.book, state.chapter))}): verbetes UBS que citam o capítulo, cruzados com o Texto Original.</p>
        <details class="ev-about"><summary>Sobre esta tela ▾</summary><p class="ev-muted" style="margin-top:6px;">Plantas, animais, minerais e pedras, objetos e vestes
          e alimentos de <strong>${esc(chapterLabel())}</strong>
          (${esc(formatReference(state.book, state.chapter))}):
          verbetes UBS que citam o capítulo, cruzados com o Texto Original.
          Na área Verbetes ficam os dicionários UBS de animais, plantas e objetos.
          Versículo clicável abre na Bíblia pela regra do painel.</p></details>

      ${bodyHtml()}
    </div>`;
    restoreEvScroll(container, prevScrollTop);
    if (!opts.docked) bindControls(container);
    bindBody(container);
    if (typeof opts.syncTopControls === 'function') opts.syncTopControls();
  }

  if (opts.docked && typeof opts.registerTopControls === 'function') {
    opts.registerTopControls({
      getLabel: () => state.area === 'verbetes'
        ? 'Verbetes · animais, plantas e objetos'
        : `Plantas e animais · ${chapterLabel()}`,
      hasDot: () => false,
      buildHtml: () => `<section class="vs-card">${controlsHtml()}</section>`,
      bind: (slot) => bindControls(slot),
      onRefresh: () => load()
    });
  }
  render();
  load();
  return () => {
    destroyed = true;
    if (verbetesCleanup) verbetesCleanup();
    if (sentinelCleanup) sentinelCleanup(); verseLoader.dispose(); sentinels.clearAll(); };
}

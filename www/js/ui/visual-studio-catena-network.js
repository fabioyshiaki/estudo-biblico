/**
 * Estúdio Visual → Rede da Catena (Item 24 do plano das 24
 * ferramentas, 19/12/2026).
 *
 * Grafo patrística × versículo × autor × século sobre o
 * comentário MySword Catena Patrística PT instalado: modo
 * Versículo (autores ao redor, filtro por século, passagens
 * associadas e citação completa já em português), modo Autor (passagens mais
 * citadas, co-citações, autores-ponte) e modo Caminho (BFS entre
 * dois autores via passagens compartilhadas). Zoom/arrastar no grafo.
 * Selos: citações/fontes = Fato; atenção histórica = Inferência;
 * agrupamento/centralidade/caminho = Modelo. Sem popup; rolagem
 * infinita com "Fim da lista"; versão de comparação escolhível.
 */
import { CANON_BOOKS, formatReference } from '../core/canon.js';
import { buildAutoLoadSentinelHtml, bindAutoLoadSentinel, createSentinelTracker } from '../core/auto-load-more.js';
import {
  getCatenaVerseNetwork, getCatenaAssociatedPassages,
  resolveCatenaAuthorId, searchCatenaAuthors, getCatenaAuthorNetwork,
  getCatenaAuthorVerseCitations, findCatenaAuthorPath,
  centuryLabel, centuryOfYear
} from '../formats/catena-network-service.js';
import {
  CATENA_PROVENANCE, getCatenaCitationById
} from '../formats/catena-service.js';
import {
  getSelectedComparisonBiblePath, renderComparisonBibleSelectHtml,
  bindComparisonBibleSelect, readVersePlainText
} from './comparison-version-picker.js';
import {
  ensureEvidenceUiStyles, escapeEvidenceHtml as esc,
  renderCollapsibleGroup, renderStatusBox,
  renderSourceLicenseFooter, renderPassagePill, bindPassagePills,
  renderEndOfList, captureEvScroll, restoreEvScroll
} from './evidence-ui.js';
import { preservedViewState } from './preserved-view-state.js';
import { entityListPickerHtml, bindEntityListPicker } from './entity-list-picker.js';

const SCOPE_KEY = 'rede-catena';
const PAGE_SIZE = 15;
const MODES = [
  ['versiculo', 'Versículo'],
  ['autor', 'Autor'],
  ['caminho', 'Caminho entre autores']
];

export function renderCatenaNetworkTab(container, opts = {}) {
  if (!container) return () => {};
  ensureEvidenceUiStyles();
  const state = {
    mode: 'versiculo',
    book: Number(opts.initialBook) || 43,
    chapter: Number(opts.initialChapter) || 1,
    verse: Number(opts.initialVerse) || 1,
    century: 0, // 0 = todos
    busy: false, error: '', errorDetail: '',
    network: null, visible: PAGE_SIZE,
    associatedLoading: false, associatedError: '',
    selectedAuthor: null, authorCitations: null, citation: null,
    citationError: '',
    authorTerm: '', authorResults: [], authorNetwork: null,
    pathFrom: null, pathTo: null, pathResult: null,
    pathTermFrom: '', pathTermTo: '', pathResultsFrom: [], pathResultsTo: [],
    zoom: 1, panX: 0, panY: 0,
    comparisonPath: getSelectedComparisonBiblePath(SCOPE_KEY),
    verseText: null
  };
  // EE-7b: modo/passagem/século/autor/rede preservados ao sair e
  // voltar na mesma abertura; passagem nova explícita recarrega.
  const preserved = preservedViewState('vs-rede-catena');
  const incomingKey = `${Number(opts.initialBook) || 0}:${Number(opts.initialChapter) || 0}:${Number(opts.initialVerse) || 0}`;
  const canRestore = Boolean(preserved.snapshot
    && preserved.snapshot.sourceVersion === 'mysword-pt-v1'
    && preserved.incomingKey === incomingKey);
  if (canRestore) Object.assign(state, preserved.snapshot);
  state.busy = false;
  state.comparisonPath = getSelectedComparisonBiblePath(SCOPE_KEY);
  const restoredResult = canRestore && Boolean(state.network || state.authorNetwork || state.pathResult);
  function savePreserved() {
    preserved.incomingKey = incomingKey;
    preserved.snapshot = {
      sourceVersion: 'mysword-pt-v1',
      mode: state.mode, book: state.book, chapter: state.chapter,
      verse: state.verse, century: state.century, network: state.network,
      visible: state.visible, selectedAuthor: state.selectedAuthor,
      authorCitations: state.authorCitations, citation: state.citation,
      authorTerm: state.authorTerm,
      authorResults: state.authorResults, authorNetwork: state.authorNetwork,
      pathFrom: state.pathFrom, pathTo: state.pathTo,
      pathResult: state.pathResult, pathTermFrom: state.pathTermFrom,
      pathTermTo: state.pathTermTo, pathResultsFrom: state.pathResultsFrom,
      pathResultsTo: state.pathResultsTo, zoom: state.zoom,
      panX: state.panX, panY: state.panY, verseText: state.verseText
    };
  }
  let destroyed = false;
  const sentinels = createSentinelTracker();
  let runSeq = 0;

  async function loadVerseText() {
    state.verseText = null;
    if (!state.comparisonPath) return;
    const text = await readVersePlainText(
      state.comparisonPath, state.book, state.chapter, state.verse
    ).catch(() => '');
    if (!destroyed) { state.verseText = text || ''; render(); }
  }

  async function runVerse() {
    const seq = ++runSeq;
    state.busy = true; state.error = ''; state.errorDetail = '';
    state.selectedAuthor = null; state.authorCitations = null;
    state.citation = null; state.citationError = '';
    render();
    try {
      const network = await getCatenaVerseNetwork(state.book, state.chapter, state.verse);
      if (destroyed || seq !== runSeq) return;
      state.network = network;
      state.visible = PAGE_SIZE;
      loadAssociated(seq);
    } catch (err) {
      if (destroyed || seq !== runSeq) return;
      state.network = null;
      state.error = String((err && err.message) || 'Não foi possível ler a catena agora.');
      state.errorDetail = state.error;
    } finally {
      if (!destroyed && seq === runSeq) { state.busy = false; render(); }
    }
    loadVerseText();
  }

  async function loadAssociated(seq) {
    if (!state.network || state.network.associatedLoaded) return;
    state.associatedLoading = true; state.associatedError = '';
    render();
    try {
      const associated = await getCatenaAssociatedPassages(
        state.book, state.chapter, state.verse);
      if (destroyed || seq !== runSeq || !state.network) return;
      state.network = { ...state.network, associated, associatedLoaded: true };
    } catch (err) {
      if (destroyed || seq !== runSeq) return;
      state.associatedError = String((err && err.message)
        || 'Não foi possível carregar as passagens associadas.');
    } finally {
      if (!destroyed && seq === runSeq) {
        state.associatedLoading = false;
        render();
      }
    }
  }

  async function openAuthor(author) {
    state.selectedAuthor = author;
    state.authorCitations = null;
    state.citation = null; state.citationError = '';
    render();
    try {
      const authorId = author.id > 0
        ? author.id
        : await resolveCatenaAuthorId(author.name);
      if (authorId > 0 && state.selectedAuthor) {
        state.selectedAuthor = { ...state.selectedAuthor, id: authorId };
      }
      state.authorCitations = authorId > 0
        ? await getCatenaAuthorVerseCitations(
          authorId, state.book, state.chapter, state.verse)
        : [];
    } catch (err) {
      state.authorCitations = [];
    }
    if (!destroyed) render();
  }

  async function openCitation(id) {
    state.citation = null; state.citationError = '';
    render();
    try {
      state.citation = await getCatenaCitationById(id);
      if (!state.citation) {
        state.citationError = 'Não foi possível abrir esta citação agora.';
      }
    } catch (err) {
      state.citationError = 'Não foi possível abrir esta citação agora.';
    }
    if (!destroyed) render();
  }

  async function openAuthorNetwork(author) {
    state.busy = true; state.error = ''; render();
    try {
      state.authorNetwork = await getCatenaAuthorNetwork(author.id);
      state.visible = PAGE_SIZE;
    } catch (err) {
      state.authorNetwork = null;
      state.error = String((err && err.message) || 'Não foi possível ler a catena agora.');
      state.errorDetail = state.error;
    } finally {
      state.busy = false;
      if (!destroyed) render();
    }
  }

  async function runPath() {
    if (!state.pathFrom || !state.pathTo) return;
    state.busy = true; state.error = ''; state.pathResult = null; render();
    try {
      state.pathResult = await findCatenaAuthorPath(state.pathFrom.id, state.pathTo.id);
    } catch (err) {
      state.error = String((err && err.message) || 'Não foi possível calcular o caminho agora.');
      state.errorDetail = state.error;
    } finally {
      state.busy = false;
      if (!destroyed) render();
    }
  }

  function filteredAuthors() {
    if (!state.network) return [];
    if (!state.century) return state.network.authors;
    return state.network.authors.filter((a) => a.century === state.century);
  }

  function graphHtml(authors) {
    const top = authors.slice(0, 18);
    if (!top.length) return '';
    const cx = 400; const cy = 230;
    const maxCit = Math.max(...top.map((a) => a.citations), 1);
    const nodes = top.map((a, i) => {
      const angle = (i / top.length) * Math.PI * 2 - Math.PI / 2;
      const radius = 150 + (i % 2) * 42;
      const x = cx + Math.cos(angle) * radius * 1.55;
      const y = cy + Math.sin(angle) * radius * 0.82;
      const r = 13 + Math.round((a.citations / maxCit) * 15);
      const selected = state.selectedAuthor && state.selectedAuthor.id === a.id;
      return `<g data-cn-node="${a.id}" style="cursor:pointer;">
        <line x1="${cx}" y1="${cy}" x2="${x.toFixed(1)}" y2="${y.toFixed(1)}"
          stroke="var(--border)" stroke-width="${1 + Math.round((a.citations / maxCit) * 3)}"/>
        <circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${r}"
          fill="${selected ? 'var(--accent)' : 'var(--accent-soft)'}"
          stroke="var(--accent)" stroke-width="1.5"/>
        <text x="${x.toFixed(1)}" y="${(y + r + 13).toFixed(1)}" text-anchor="middle"
          font-size="12" fill="var(--text-main)">${esc(a.name.split(' of ')[0])}</text>
        <text x="${x.toFixed(1)}" y="${(y + 4).toFixed(1)}" text-anchor="middle"
          font-size="12" font-weight="800" fill="${selected ? 'var(--accent-text, #fff)' : 'var(--accent)'}">${a.citations}</text>
      </g>`;
    }).join('');
    return `<section class="ev-card">
      <div class="ev-card-head">
        <span class="ev-title">Rede em torno de ${esc(formatReference(state.book, state.chapter, state.verse))}</span>
        <span>${authors.length > top.length ? `${top.length} de ${authors.length} autores no grafo · ` : ''}tamanho = citações</span>
      </div>
      <div class="ev-row">
        <button type="button" class="ev-chip" data-cn-zoom="in">Ampliar</button>
        <button type="button" class="ev-chip" data-cn-zoom="out">Reduzir</button>
        <button type="button" class="ev-chip" data-cn-zoom="reset">Recentrar</button>
        <span class="ev-muted">Arraste o grafo para mover; toque num autor para ver as citações dele neste versículo.</span>
      </div>
      <svg data-cn-graph viewBox="0 0 800 460" role="img"
        aria-label="Grafo de autores que citaram o versículo"
        style="width:100%;height:auto;touch-action:none;background:var(--bg-surface);border:1px solid var(--border);border-radius:10px;">
        <g transform="translate(${state.panX} ${state.panY}) scale(${state.zoom})">
          ${nodes}
          <circle cx="${cx}" cy="${cy}" r="34" fill="var(--accent)"/>
          <text x="${cx}" y="${cy + 4}" text-anchor="middle" font-size="12"
            font-weight="800" fill="var(--accent-text, #fff)">${esc(formatReference(state.book, state.chapter, state.verse))}</text>
        </g>
      </svg>
    </section>`;
  }

  function citationHtml() {
    if (state.citationError && !state.citation) {
      return renderStatusBox({ kind: 'error', title: 'Citação', message: state.citationError });
    }
    if (!state.citation) return '';
    const c = state.citation;
    const yearLabel = c.ano
      ? `${Math.abs(c.ano)} ${c.ano < 0 ? 'a.C.' : 'd.C.'} · ${esc(centuryLabel(centuryOfYear(c.ano)))}`
      : 'sem ano na fonte';
    return `<section class="ev-card" style="border-left-color:#047857;">
      <div class="ev-card-head">
        <span class="ev-cat">Citação completa </span>
        <span class="ev-muted">${yearLabel}</span>
      </div>
      <div class="ev-title">${esc(c.autor)}</div>
      <p class="ev-muted" style="margin:0;">Obra: ${esc(c.obra || 'não informada')}</p>
      <p class="ev-verse" style="white-space:pre-wrap;">${esc(c.textoPt)}</p>
      <p class="ev-muted" style="margin:0;">${esc(CATENA_PROVENANCE)}</p>
    </section>`;
  }

  function verseBodyHtml() {
    if (state.busy && !state.network) {
      return renderStatusBox({
        kind: 'loading', title: 'Montando a rede…',
        message: 'Lendo as citações patrísticas ligadas ao versículo no módulo instalado.'
      });
    }
    if (state.error) {
      return renderStatusBox({
        kind: 'error', title: 'Não foi possível montar a rede',
        message: state.error, copyableDetail: state.errorDetail
      }) + '<div><button type="button" class="ev-btn ghost" data-cn-run="1">Tentar de novo</button></div>';
    }
    const net = state.network;
    if (!net) return '';
    const authors = filteredAuthors();
    if (!net.authors.length) {
      return renderStatusBox({
        kind: 'empty', title: 'Nenhuma citação patrística neste versículo',
        message: 'A catena instalada não traz citação ligada a este versículo. '
          + 'Tente um versículo vizinho ou um texto muito citado, como Jo 1:1 ou Sl 22:1.'
      });
    }
    const visible = authors.slice(0, state.visible);
    const centuryChips = [
      `<button type="button" class="ev-chip${!state.century ? ' is-active' : ''}" data-cn-century="0">Todos os séculos</button>`,
      ...net.centuries.filter((c) => c.century > 0).map((c) => `
        <button type="button" class="ev-chip${state.century === c.century ? ' is-active' : ''}"
          data-cn-century="${c.century}">${esc(centuryLabel(c.century))} · ${c.authors} ${c.authors === 1 ? 'autor' : 'autores'}</button>`)
    ].join('');
    return `
      <p class="ev-note"><strong>Aviso:</strong> citações patrísticas mostram história da
        recepção/interpretação — não funcionam como testemunha textual de manuscrito.
        Concentração num século mostra atenção histórica naquele período.</p>
      ${state.verseText ? `<section class="ev-card"><div class="ev-verse">
        <strong>${esc(formatReference(state.book, state.chapter, state.verse))}</strong>
        ${esc(state.verseText)}</div></section>` : ''}
      <div class="ev-row" role="group" aria-label="Filtrar por século">${centuryChips}</div>
      ${graphHtml(authors)}
      <section class="ev-card">
        <div class="ev-card-head">
          <span class="ev-title">${authors.length} ${authors.length === 1 ? 'autor' : 'autores'} · ${authors.reduce((s, a) => s + a.citations, 0)} ${authors.reduce((s, a) => s + a.citations, 0) === 1 ? 'citação' : 'citações'}${state.century ? ` no ${esc(centuryLabel(state.century))}` : ''}</span>
          <span></span>
        </div>
        <p class="ev-muted" style="margin:0;">Nomes em português, como no comentário MySword. Toque num autor para abrir as citações dele neste versículo.</p>
      </section>
      <div class="ev-grid">
        ${visible.map((a) => `
          <button type="button" class="ev-card" data-cn-author="${a.id}"
            style="cursor:pointer;font:inherit;${state.selectedAuthor && state.selectedAuthor.id === a.id ? 'outline:2px solid var(--accent);' : ''}">
            <span class="ev-card-head">
              <span class="ev-cat">${esc(a.century ? centuryLabel(a.century) : 'sem ano')}</span>
              <span class="ev-muted">${a.citations} ${a.citations === 1 ? 'citação' : 'citações'}</span>
            </span>
            <span class="ev-title">${esc(a.name)}</span>
            <span class="ev-muted">${a.yearMin ? `${a.yearMin}${a.yearMax && a.yearMax !== a.yearMin ? `–${a.yearMax}` : ''} d.C.` : 'ano não informado na fonte'}${a.category ? ` · ${esc(a.category)}` : ''}</span>
          </button>`).join('')}
      </div>
      ${state.visible < authors.length
        ? buildAutoLoadSentinelHtml({ id: 'cn-sentinel', text: 'Carregando mais autores…' })
        : renderEndOfList(`Fim da lista — ${authors.length} ${authors.length === 1 ? 'autor' : 'autores'}.`)}
      ${state.selectedAuthor ? `
        <section class="ev-card">
          <div class="ev-card-head">
            <span class="ev-title">Citações de ${esc(state.selectedAuthor.name)} em ${esc(formatReference(state.book, state.chapter, state.verse))}</span>
            <span></span>
          </div>
          ${state.authorCitations === null
            ? '<p class="ev-muted" style="margin:0;">Carregando…</p>'
            : state.authorCitations.length
              ? state.authorCitations.map((c) => `
                <div class="ev-row" style="align-items:center;">
                  <button type="button" class="ev-chip" data-cn-citation="${esc(c.id)}">
                    Abrir citação${c.year ? ` (${Math.abs(c.year)} ${c.year < 0 ? 'a.C.' : 'd.C.'})` : ''}</button>
                  <span class="ev-muted">${esc(c.work || 'obra não informada na fonte')}</span>
                </div>`).join('')
              : '<p class="ev-muted" style="margin:0;">Nenhuma citação listada para este autor neste versículo.</p>'}
        </section>
        ${citationHtml()}` : ''}
      <div data-accordion-group="rede-catena" style="display:flex;flex-direction:column;gap:9px;">
        ${renderCollapsibleGroup({
          title: 'Passagens associadas pelos mesmos autores',
          summary: net.associatedLoaded
            ? `${net.associated.length} ${net.associated.length === 1 ? 'passagem' : 'passagens'}`
            : 'carregando…',
          bodyHtml: state.associatedLoading && !net.associatedLoaded
            ? '<p class="ev-muted" style="margin:0;">Carregando passagens associadas do comentário MySword…</p>'
            : state.associatedError && !net.associatedLoaded
              ? `<p class="ev-muted" style="margin:0;">${esc(state.associatedError)}</p>`
              : net.associated.length
            ? `<p class="ev-muted" style="margin:0;">Outras passagens ligadas às <strong>mesmas citações</strong>
               que citam este versículo — o autor juntou os textos no mesmo trecho.</p>
               <div class="ev-row">${net.associated.map((a) =>
                 `${renderPassagePill(a.book, a.chapter, a.verse)}<span class="ev-muted">×${a.times}</span>`).join(' ')}</div>`
            : '<p class="ev-muted" style="margin:0;">Nenhuma passagem associada nas mesmas citações.</p>'
        })}
        ${renderCollapsibleGroup({
          title: 'Distribuição por século',
          summary: `${net.centuries.length} ${net.centuries.length === 1 ? 'século' : 'séculos'}`,
          bodyHtml: net.centuries.map((c) => `
            <div class="ev-kv"><span>${esc(c.century ? centuryLabel(c.century) : 'Sem ano na fonte')}</span>
            <span>${c.authors} ${c.authors === 1 ? 'autor' : 'autores'} · ${c.citations} ${c.citations === 1 ? 'citação' : 'citações'}</span></div>`).join('')
            + `<p class="ev-muted" style="margin:0;">Concentração num século mostra atenção histórica
               naquele período, não prova de leitura original.</p>`
        })}
      </div>
      ${renderSourceLicenseFooter([
        { label: 'Comentário Catena Patrística (MySword) — HistoricalChristianFaith/Commentaries-Database', license: 'texto-fonte em inglês em domínio público; português por tradução automática offline, sem revisão humana integral' },
        { label: 'Texto do versículo', license: 'versão de comparação escolhida por você' }
      ])}`;
  }

  function authorRowHtml(author) {
    const meta = [`${author.citations} ${author.citations === 1 ? 'citação' : 'citações'}`];
    if (author.year) meta.push(`${author.year} d.C.`);
    else if (author.century) meta.push(centuryLabel(author.century));
    return `<span class="elp-name">${esc(author.name)}</span>
      <span class="elp-meta">${esc(meta.join(' · '))}</span>`;
  }

  // Autor se escolhe da lista da base (mais citados primeiro, filtro
  // tolerante a acento/caixa e a nome em português) — nunca digitando
  // o nome exato da fonte no escuro (Fabio, 20/12/2026).
  function authorPickerHtml(slot, term, results, selected) {
    return entityListPickerHtml({
      slot: `cn-${slot}`,
      label: slot === 'autor' ? 'Autor (escolha da lista)'
        : slot === 'from' ? 'Autor de partida (escolha da lista)'
          : 'Autor de chegada (escolha da lista)',
      term, items: results,
      selectedId: selected ? selected.id : null,
      selectedLabel: selected
        ? `${selected.name}${selected.year ? ` (${selected.year} d.C.)` : ''}` : '',
      placeholder: 'Filtrar a lista — ex.: Atanásio, Agostinho, Origen',
      renderItem: authorRowHtml
    });
  }

  function authorBodyHtml() {
    if (state.busy) {
      return renderStatusBox({ kind: 'loading', title: 'Montando a rede do autor…', message: 'Lendo passagens e co-citações no módulo instalado.' });
    }
    if (state.error) {
      return renderStatusBox({ kind: 'error', title: 'Não foi possível montar a rede', message: state.error, copyableDetail: state.errorDetail });
    }
    const net = state.authorNetwork;
    if (!net) {
      return renderStatusBox({
        kind: 'empty', title: 'Escolha um autor',
        message: 'Escolha o autor na lista dos controles (dá para filtrar por Atanásio, Agostinho…) para ver '
          + 'as passagens que ele mais citou, quem cita as mesmas passagens e se ele é autor-ponte entre séculos.'
      });
    }
    const visibleCo = net.coAuthors.slice(0, state.visible);
    return `
      <section class="ev-card">
        <div class="ev-card-head">
          <span class="ev-title">${esc(net.author.name)}</span>
          <span>${net.author.citations} ${net.author.citations === 1 ? 'citação' : 'citações'}</span>
        </div>
        <p class="ev-muted" style="margin:0;">${net.author.year ? `${net.author.year} d.C. · ${esc(centuryLabel(net.author.century))}` : 'Ano não informado na fonte'}
          ${net.author.category ? ` · ${esc(net.author.category)}` : ''}.
          Autor-ponte: a co-citação dele alcança
          ${net.bridgeScore} ${net.bridgeScore === 1 ? 'século' : 'séculos'}${net.bridgeCenturies.length ? ` (${net.bridgeCenturies.map((c) => esc(centuryLabel(c))).join(', ')})` : ''}.</p>
      </section>
      <div data-accordion-group="rede-catena-autor" style="display:flex;flex-direction:column;gap:9px;">
        ${renderCollapsibleGroup({
          title: 'Passagens mais citadas por este autor',
          summary: `${net.passages.length} ${net.passages.length === 1 ? 'passagem' : 'passagens'}`,
          bodyHtml: `<div class="ev-row">${net.passages.map((p) =>
            `${renderPassagePill(p.book, p.chapter, p.verse)}<span class="ev-muted">×${p.times}</span>`).join(' ')}</div>`
        })}
      </div>
      <section class="ev-card">
        <div class="ev-card-head">
          <span class="ev-title">Quem cita as mesmas passagens</span>
          <span>passagens em comum</span>
        </div>
        <p class="ev-muted" style="margin:0;">Co-citação mostra repertório compartilhado; não prova que um leu o outro.</p>
      </section>
      <div class="ev-grid">
        ${visibleCo.map((a) => `
          <button type="button" class="ev-card" data-cn-coauthor="${a.id}" style="cursor:pointer;font:inherit;">
            <span class="ev-card-head">
              <span class="ev-cat">${esc(a.century ? centuryLabel(a.century) : 'sem ano')}</span>
              <span class="ev-muted">${a.sharedPassages} ${a.sharedPassages === 1 ? 'passagem' : 'passagens'} em comum</span>
            </span>
            <span class="ev-title">${esc(a.name)}</span>
            <span class="ev-muted">${a.year ? `${a.year} d.C.` : 'ano não informado'} · toque para abrir a rede dele</span>
          </button>`).join('')}
      </div>
      ${state.visible < net.coAuthors.length
        ? buildAutoLoadSentinelHtml({ id: 'cn-sentinel', text: 'Carregando mais autores…' })
        : renderEndOfList(`Fim da lista — ${net.coAuthors.length} ${net.coAuthors.length === 1 ? 'autor' : 'autores'} que citam as mesmas passagens.`)}
      ${renderSourceLicenseFooter([
        { label: 'Comentário Catena Patrística (MySword) — HistoricalChristianFaith/Commentaries-Database', license: 'texto-fonte em inglês em domínio público; português por tradução automática offline, sem revisão humana integral' }
      ])}`;
  }

  function pathBodyHtml() {
    if (state.busy) {
      return renderStatusBox({ kind: 'loading', title: 'Procurando o caminho…', message: 'Busca em largura autor → passagem → autor, até 3 elos.' });
    }
    if (state.error) {
      return renderStatusBox({ kind: 'error', title: 'Não foi possível montar a rede', message: state.error, copyableDetail: state.errorDetail });
    }
    const res = state.pathResult;
    if (!res) {
      return renderStatusBox({
        kind: 'empty', title: 'Escolha dois autores',
        message: 'O caminho mais curto liga os autores por passagens que ambos citaram. '
          + 'Exemplo: Athanasius of Alexandria → Augustine of Hippo, escolhidos da lista.'
      });
    }
    if (!res.found) {
      return renderStatusBox({
        kind: 'empty', title: 'Sem caminho em até 3 elos',
        message: 'Não há ligação autor → passagem → autor entre os dois nesse limite. '
          + 'Isso não prova ausência de relação histórica — só que a catena instalada não a mostra assim.'
      });
    }
    return `
      <section class="ev-card">
        <div class="ev-card-head">
          <span class="ev-title">Caminho mais curto (${res.steps.length - 1} ${res.steps.length - 1 === 1 ? 'elo' : 'elos'})</span>
          <span></span>
        </div>
        <p class="ev-muted" style="margin:0;">Cada elo é uma passagem citada pelos dois autores vizinhos;
          influência direta de um sobre o outro não fica provada.</p>
      </section>
      <div style="display:flex;flex-direction:column;gap:0;">
        ${res.steps.map((step, i) => `
          ${i > 0 ? `<div style="display:flex;align-items:center;gap:8px;padding:2px 0 2px 26px;color:var(--text-muted);font-size:12px;font-weight:700;">
            <span aria-hidden="true">↓</span><span>ambos citaram</span>
            ${step.viaPassage ? renderPassagePill(step.viaPassage.book, step.viaPassage.chapter, step.viaPassage.verse) : ''}
          </div>` : ''}
          <section class="ev-card" style="margin:6px 0;">
            <span class="ev-cat">${step.year ? `${Math.abs(step.year)} ${step.year < 0 ? 'a.C.' : 'd.C.'} · ${esc(centuryLabel(centuryOfYear(step.year)))}` : 'sem ano na fonte'}</span>
            <span class="ev-title">${esc(step.name || 'Autor')}</span>
          </section>`).join('')}
      </div>
      ${renderEndOfList(`Fim do caminho — ${res.steps.length} autores ligados.`)}
      ${renderSourceLicenseFooter([
        { label: 'Comentário Catena Patrística (MySword) — HistoricalChristianFaith/Commentaries-Database', license: 'texto-fonte em inglês em domínio público; português por tradução automática offline, sem revisão humana integral' }
      ])}`;
  }

  function controlsHtml() {
    const modeChips = `<div class="ev-row" role="group" aria-label="Modo da rede">
      ${MODES.map(([id, label]) => `
        <button type="button" class="ev-chip${state.mode === id ? ' is-active' : ''}"
          data-cn-mode="${id}">${esc(label)}</button>`).join('')}
    </div>`;
    if (state.mode === 'autor') {
      return `${modeChips}<div style="margin-top:10px;display:flex;flex-direction:column;gap:8px;">
        ${authorPickerHtml('autor', state.authorTerm, state.authorResults,
          state.authorNetwork ? state.authorNetwork.author : null)}
      </div>`;
    }
    if (state.mode === 'caminho') {
      return `${modeChips}<div style="margin-top:10px;display:flex;flex-direction:column;gap:8px;">
        ${authorPickerHtml('from', state.pathTermFrom, state.pathResultsFrom, state.pathFrom)}
        ${authorPickerHtml('to', state.pathTermTo, state.pathResultsTo, state.pathTo)}
        <div><button type="button" class="ev-btn" data-cn-path="1"
          ${state.pathFrom && state.pathTo && !state.busy ? '' : 'disabled'}>
          ${state.busy ? 'Procurando…' : 'Achar caminho mais curto'}</button></div>
      </div>`;
    }
    return `${modeChips}
      <div class="ev-row" style="margin-top:10px;">
        <button type="button" class="ev-chip" data-cn-recipe="jo11">Jo 1:1 — século IV (Atanásio e capadócios)</button>
        <button type="button" class="ev-chip" data-cn-recipe="sl221">Sl 22:1</button>
        <button type="button" class="ev-chip" data-cn-recipe="rm828">Rm 8:28</button>
      </div>
      <div class="ev-grid" style="grid-template-columns:repeat(auto-fit,minmax(150px,1fr));margin-top:10px;">
        <label class="ev-field"><span>Livro</span>
          <select class="ev-select" data-cn="book" aria-label="Livro">
            ${CANON_BOOKS.filter((b) => b.id <= 66).map((b) => `<option value="${b.id}"${b.id === state.book ? ' selected' : ''}>${esc(b.name)}</option>`).join('')}
          </select></label>
        <label class="ev-field"><span>Capítulo</span>
          <input class="ev-input" type="number" min="1" data-cn="chapter" value="${state.chapter}"></label>
        <label class="ev-field"><span>Versículo</span>
          <input class="ev-input" type="number" min="1" data-cn="verse" value="${state.verse}"></label>
        ${renderComparisonBibleSelectHtml(SCOPE_KEY, { label: 'Versão do versículo' })}
      </div>
      <div class="ev-row" style="margin-top:10px;">
        <button type="button" class="ev-btn" data-cn-run="1" ${state.busy ? 'disabled' : ''}>
          ${state.busy ? 'Montando…' : 'Montar rede'}</button>
      </div>`;
  }

  function render() {
    sentinels.clearAll();
    if (destroyed) return;
    const prevScrollTop = captureEvScroll(container);
    const body = state.mode === 'autor' ? authorBodyHtml()
      : state.mode === 'caminho' ? pathBodyHtml() : verseBodyHtml();
    container.innerHTML = `<div class="ev-wrap" style="padding:12px;overflow-y:auto;max-height:100%;box-sizing:border-box;">
              ${opts.docked ? '' : controlsHtml()}
        <p class="ev-intro">Quem citou este texto, em que século, e que passagens esses autores associam.</p>
        <details class="ev-about"><summary>Sobre esta tela ▾</summary><p class="ev-muted" style="margin-top:6px;">As citações vêm do comentário MySword Catena Patrística instalado, já em português por tradução automática offline (Argos en→pt), sem revisão humana integral; a fonte é HistoricalChristianFaith/Commentaries-Database e o texto-fonte é a tradução inglesa em domínio público dessas obras, não o original grego/latim. Autor-ponte e caminho entre autores são agrupamentos calculados das passagens citadas em comum — mostram repertório compartilhado, não provam que um autor leu o outro.</p></details>
      
      ${body}
    </div>`;
    restoreEvScroll(container, prevScrollTop);
    if (!opts.docked) bindControls(container);
    bindBody(container);
    if (typeof opts.syncTopControls === 'function') opts.syncTopControls();
  }

  function bindControls(root) {
    root.querySelectorAll('[data-cn-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.mode = btn.getAttribute('data-cn-mode') || 'versiculo';
        state.error = '';
        render();
      });
    });
    root.querySelectorAll('[data-cn-recipe]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const recipe = btn.getAttribute('data-cn-recipe');
        if (recipe === 'sl221') { state.book = 19; state.chapter = 22; state.verse = 1; state.century = 0; }
        else if (recipe === 'rm828') { state.book = 45; state.chapter = 8; state.verse = 28; state.century = 0; }
        else { state.book = 43; state.chapter = 1; state.verse = 1; state.century = 4; }
        runVerse();
      });
    });
    root.querySelector('[data-cn="book"]')?.addEventListener('change', (ev) => {
      state.book = Math.max(1, Number(ev.target.value) || 43);
    });
    root.querySelector('[data-cn="chapter"]')?.addEventListener('change', (ev) => {
      state.chapter = Math.max(1, Number(ev.target.value) || 1);
    });
    root.querySelector('[data-cn="verse"]')?.addEventListener('change', (ev) => {
      state.verse = Math.max(1, Number(ev.target.value) || 1);
    });
    root.querySelectorAll('[data-cn-run]').forEach((btn) => {
      btn.addEventListener('click', runVerse);
    });
    const pickerSlots = [
      ['autor', () => state.authorResults, (items) => { state.authorResults = items; },
        (term) => { state.authorTerm = term; },
        () => (state.authorNetwork ? state.authorNetwork.author.id : null),
        (author) => openAuthorNetwork(author)],
      ['from', () => state.pathResultsFrom, (items) => { state.pathResultsFrom = items; },
        (term) => { state.pathTermFrom = term; },
        () => (state.pathFrom ? state.pathFrom.id : null),
        (author) => { state.pathFrom = author; state.pathResult = null; render(); }],
      ['to', () => state.pathResultsTo, (items) => { state.pathResultsTo = items; },
        (term) => { state.pathTermTo = term; },
        () => (state.pathTo ? state.pathTo.id : null),
        (author) => { state.pathTo = author; state.pathResult = null; render(); }]
    ];
    pickerSlots.forEach(([slot, getItems, setItems, setTerm, getSelectedId, onPick]) => {
      bindEntityListPicker(root, {
        slot: `cn-${slot}`,
        search: (term) => searchCatenaAuthors(term, 30),
        onPick, onItems: setItems, onTerm: setTerm,
        getItems, getSelectedId, renderItem: authorRowHtml,
        emptyText: 'Nenhum autor com esse filtro. Apague o filtro para ver a lista toda.',
        errorText: 'Não foi possível carregar a lista de autores. Confira se o módulo da catena está instalado.'
      });
    });
    root.querySelector('[data-cn-path]')?.addEventListener('click', runPath);
    bindComparisonBibleSelect(root, SCOPE_KEY, (path) => {
      state.comparisonPath = path;
      loadVerseText();
      render();
    });
  }

  function bindBody(root) {
    root.querySelectorAll('[data-cn-run]').forEach((btn) => {
      btn.addEventListener('click', runVerse);
    });
    root.querySelectorAll('[data-cn-century]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.century = Number(btn.getAttribute('data-cn-century')) || 0;
        state.visible = PAGE_SIZE;
        render();
      });
    });
    root.querySelectorAll('[data-cn-author]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = Number(btn.getAttribute('data-cn-author'));
        const author = filteredAuthors().find((a) => a.id === id);
        if (author) openAuthor(author);
      });
    });
    root.querySelectorAll('[data-cn-node]').forEach((node) => {
      node.addEventListener('click', () => {
        const id = Number(node.getAttribute('data-cn-node'));
        const author = filteredAuthors().find((a) => a.id === id);
        if (author) openAuthor(author);
      });
    });
    root.querySelectorAll('[data-cn-zoom]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const action = btn.getAttribute('data-cn-zoom');
        if (action === 'in') state.zoom = Math.min(2.5, state.zoom * 1.25);
        else if (action === 'out') state.zoom = Math.max(0.5, state.zoom / 1.25);
        else { state.zoom = 1; state.panX = 0; state.panY = 0; }
        render();
      });
    });
    const graph = root.querySelector('[data-cn-graph]');
    if (graph) {
      let drag = null;
      graph.addEventListener('pointerdown', (ev) => {
        drag = { x: ev.clientX, y: ev.clientY, panX: state.panX, panY: state.panY };
      });
      graph.addEventListener('pointermove', (ev) => {
        if (!drag) return;
        const rect = graph.getBoundingClientRect();
        const scale = 800 / Math.max(rect.width, 1);
        state.panX = drag.panX + (ev.clientX - drag.x) * scale;
        state.panY = drag.panY + (ev.clientY - drag.y) * scale;
        const g = graph.querySelector('g');
        if (g) g.setAttribute('transform', `translate(${state.panX} ${state.panY}) scale(${state.zoom})`);
      });
      const endDrag = () => { drag = null; };
      graph.addEventListener('pointerup', endDrag);
      graph.addEventListener('pointercancel', endDrag);
      graph.addEventListener('pointerleave', endDrag);
    }
    root.querySelectorAll('[data-cn-citation]').forEach((btn) => {
      btn.addEventListener('click', () => openCitation(btn.getAttribute('data-cn-citation')));
    });
    root.querySelectorAll('[data-cn-coauthor]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = Number(btn.getAttribute('data-cn-coauthor'));
        const author = state.authorNetwork
          && state.authorNetwork.coAuthors.find((a) => a.id === id);
        if (author) openAuthorNetwork(author);
      });
    });
    const sentinel = root.querySelector('#cn-sentinel');
    if (sentinel) {
      sentinels.track(bindAutoLoadSentinel(container, '#cn-sentinel', () => {
        state.visible += PAGE_SIZE;
        render();
      }));
    }
    bindPassagePills(root, (ref) => {
      if (typeof opts.onNavigateVerse === 'function') opts.onNavigateVerse(ref);
    });
  }

  if (opts.docked && typeof opts.registerTopControls === 'function') {
    opts.registerTopControls({
      getLabel: () => (state.mode === 'autor'
        ? (state.authorNetwork ? state.authorNetwork.author.name : 'Autor')
        : state.mode === 'caminho'
          ? `Caminho${state.pathFrom && state.pathTo ? ` · ${state.pathFrom.name.split(' of ')[0]} ↔ ${state.pathTo.name.split(' of ')[0]}` : ' entre autores'}`
          : formatReference(state.book, state.chapter, state.verse)),
      hasDot: () => false,
      buildHtml: () => `<section class="vs-card">${controlsHtml()}</section>`,
      bind: (slot) => bindControls(slot),
      onRefresh: () => { if (state.mode === 'versiculo') runVerse(); }
    });
  }
  render();
  if (!restoredResult) runVerse();
  else if (state.mode === 'versiculo' && state.network
      && !state.network.associatedLoaded) loadAssociated(runSeq);
  return () => { savePreserved(); destroyed = true; runSeq += 1; sentinels.clearAll(); };
}

/**
 * Estúdio Visual → Rede de Pessoas (Item 32 do plano das 24
 * ferramentas, 19/12/2026). Também abre de Pessoas e Genealogia
 * (botão "Rede" no cabeçalho).
 *
 * Pessoas, eventos e caminhos sobre PessoasTheographic +
 * EventosTheographic: vizinhança de 1 pessoa (família, mesmo evento,
 * mesmo versículo) com grafo SVG zoom/arrastar, caminho mais curto
 * entre 2 pessoas com os versículos de cada elo (+ alternativa de
 * 2 elos mais forte), e desambiguação de homônimos (Tiagos, Marias,
 * Josés, Judas) com critérios e certeza declarada. Filtros por tipo
 * de relação e livro. Selos: relação explícita = Fato; mudança de
 * relacionamento = Inferência; datas/identificação = Modelo.
 * Sem popup; rolagem infinita com "Fim da lista"; versão de
 * comparação escolhível para o texto do versículo do elo.
 */
import { CANON_BOOKS, formatReference } from '../core/canon.js';
import { buildAutoLoadSentinelHtml, bindAutoLoadSentinel } from '../core/auto-load-more.js';
import {
  searchNetworkPeople, getPersonNeighborhood, findPeoplePath, getHomonymGroup,
  listHomonymNames
} from '../formats/people-network-service.js';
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

const SCOPE_KEY = 'rede-pessoas';
const PAGE_SIZE = 15;
const MODES = [
  ['pessoa', 'Uma pessoa'],
  ['caminho', 'Caminho entre duas'],
  ['homonimos', 'Homônimos']
];
const KIND_FILTERS = [
  ['', 'Todas as relações'],
  ['familia', 'Família'],
  ['evento', 'Mesmo evento'],
  ['versiculo', 'Mesmo versículo']
];

function plural(n, singular, pluralForm) {
  return `${n} ${n === 1 ? singular : pluralForm}`;
}

function yearLabel(person) {
  if (person.birthYear === null && person.deathYear === null) {
    return 'datas não informadas na base';
  }
  const fmt = (y) => (y === null ? '?' : y < 0 ? `${Math.abs(y)} a.C.` : `${y} d.C.`);
  return `${fmt(person.birthYear)} – ${fmt(person.deathYear)} (aproximado)`;
}

export function renderPeopleNetworkTab(container, opts = {}) {
  if (!container) return () => {};
  ensureEvidenceUiStyles();
  const state = {
    mode: 'pessoa',
    term: '', results: [], selected: null, neighborhood: null,
    kindFilter: '', bookFilter: 0, visible: PAGE_SIZE,
    selectedNeighborId: 0, edgeVerseText: null,
    fromTerm: '', toTerm: '', fromResults: [], toResults: [],
    pathFrom: null, pathTo: null, pathResult: null,
    homonymTerm: 'Tiago', homonymGroup: null,
    homonymFilter: '', homonymNames: [],
    busy: false, error: '', errorDetail: '',
    zoom: 1, panX: 0, panY: 0,
    comparisonPath: getSelectedComparisonBiblePath(SCOPE_KEY)
  };
  // EE-7b: pessoa/caminho/homônimos/filtros preservados ao sair e
  // voltar; a abertura padrão (Paulo) só vale na primeira vez.
  const preserved = preservedViewState('vs-rede-pessoas');
  const canRestore = Boolean(preserved.snapshot);
  if (canRestore) Object.assign(state, preserved.snapshot);
  state.busy = false;
  state.comparisonPath = getSelectedComparisonBiblePath(SCOPE_KEY);
  function savePreserved() {
    preserved.snapshot = {
      mode: state.mode, term: state.term, results: state.results,
      selected: state.selected, neighborhood: state.neighborhood,
      kindFilter: state.kindFilter, bookFilter: state.bookFilter,
      visible: state.visible, selectedNeighborId: state.selectedNeighborId,
      edgeVerseText: state.edgeVerseText, fromTerm: state.fromTerm,
      toTerm: state.toTerm, fromResults: state.fromResults,
      toResults: state.toResults, pathFrom: state.pathFrom,
      pathTo: state.pathTo, pathResult: state.pathResult,
      homonymTerm: state.homonymTerm, homonymGroup: state.homonymGroup,
      homonymFilter: state.homonymFilter, homonymNames: state.homonymNames,
      zoom: state.zoom, panX: state.panX, panY: state.panY
    };
  }
  let destroyed = false;

  async function openPerson(person) {
    state.selected = person;
    state.busy = true; state.error = '';
    state.selectedNeighborId = 0; state.edgeVerseText = null;
    render();
    try {
      state.neighborhood = await getPersonNeighborhood(person.id, {
        kindFilter: state.kindFilter, bookFilter: state.bookFilter
      });
      state.visible = PAGE_SIZE;
    } catch (err) {
      state.neighborhood = null;
      state.error = String((err && err.message) || 'Não foi possível montar a rede.');
      state.errorDetail = state.error;
    } finally {
      state.busy = false;
      if (!destroyed) render();
    }
  }

  async function reloadNeighborhood() {
    if (!state.selected) return;
    try {
      state.neighborhood = await getPersonNeighborhood(state.selected.id, {
        kindFilter: state.kindFilter, bookFilter: state.bookFilter
      });
      state.visible = PAGE_SIZE;
    } catch (err) {
      state.error = String((err && err.message) || 'Não foi possível filtrar a rede.');
      state.errorDetail = state.error;
    }
    if (!destroyed) render();
  }

  async function runPath() {
    if (!state.pathFrom || !state.pathTo) return;
    state.busy = true; state.error = ''; state.pathResult = null; render();
    try {
      state.pathResult = await findPeoplePath(state.pathFrom.id, state.pathTo.id);
    } catch (err) {
      state.error = String((err && err.message) || 'Não foi possível calcular o caminho.');
      state.errorDetail = state.error;
    } finally {
      state.busy = false;
      if (!destroyed) render();
    }
  }

  async function runHomonyms(name) {
    state.busy = true; state.error = ''; render();
    try {
      state.homonymGroup = await getHomonymGroup(name);
    } catch (err) {
      state.homonymGroup = null;
      state.error = String((err && err.message) || 'Não foi possível ler o módulo de pessoas.');
      state.errorDetail = state.error;
    } finally {
      state.busy = false;
      if (!destroyed) render();
    }
  }

  async function loadEdgeVerseText(verse) {
    state.edgeVerseText = null;
    if (!state.comparisonPath || !verse) { render(); return; }
    const text = await readVersePlainText(
      state.comparisonPath, verse[0], verse[1], verse[2]).catch(() => '');
    if (!destroyed) {
      state.edgeVerseText = { verse, text: text || '' };
      render();
    }
  }

  function personRowHtml(person) {
    const meta = [plural(person.verseCount, 'menção', 'menções')];
    if (person.homonyms) meta.push(plural(person.homonyms, 'homônimo', 'homônimos'));
    return `<span class="elp-name">${esc(person.label || person.name)}</span>
      <span class="elp-meta">${esc(meta.join(' · '))}</span>`;
  }

  // Pessoa se escolhe da lista da base (mais mencionadas primeiro,
  // filtro tolerante a acento/caixa e a "também chamado") — nunca
  // digitando o nome exato no escuro (Fabio, 20/12/2026).
  function personPickerHtml(slot, term, results, selected, label) {
    return entityListPickerHtml({
      slot: `pn-${slot}`, label: `${label} (escolha da lista)`,
      term, items: results,
      selectedId: selected ? selected.id : null,
      selectedLabel: selected
        ? `${selected.label || selected.name} · ${yearLabel(selected)}` : '',
      placeholder: 'Filtrar a lista — ex.: Paulo, Marcos, Maria',
      renderItem: personRowHtml
    });
  }

  function graphHtml(hood) {
    const top = hood.neighbors.slice(0, 16);
    if (!top.length) return '';
    const cx = 400; const cy = 230;
    const maxStrength = Math.max(...top.map((n) => n.strength), 1);
    const nodes = top.map((n, i) => {
      const angle = (i / top.length) * Math.PI * 2 - Math.PI / 2;
      const radius = 150 + (i % 2) * 42;
      const x = cx + Math.cos(angle) * radius * 1.55;
      const y = cy + Math.sin(angle) * radius * 0.82;
      const r = 13 + Math.round((n.strength / maxStrength) * 15);
      const selected = state.selectedNeighborId === n.person.id;
      const family = n.kinds.some((k) => k !== 'mesmo versículo' && k !== 'mesmo evento');
      return `<g data-pn-node="${n.person.id}" style="cursor:pointer;">
        <line x1="${cx}" y1="${cy}" x2="${x.toFixed(1)}" y2="${y.toFixed(1)}"
          stroke="${family ? 'var(--accent)' : 'var(--border)'}"
          stroke-width="${1 + Math.round((n.strength / maxStrength) * 3)}"/>
        <circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${r}"
          fill="${selected ? 'var(--accent)' : 'var(--accent-soft)'}"
          stroke="var(--accent)" stroke-width="1.5"/>
        <text x="${x.toFixed(1)}" y="${(y + r + 13).toFixed(1)}" text-anchor="middle"
          font-size="12" fill="var(--text-main)">${esc(n.label.split(' (')[0])}</text>
      </g>`;
    }).join('');
    return `<section class="ev-card">
      <div class="ev-card-head">
        <span class="ev-title">Vizinhança de ${esc(hood.person.label)}</span>
        <span>${hood.neighbors.length > top.length ? `${top.length} de ${hood.neighbors.length} pessoas no grafo · ` : ''}tamanho = força do elo</span>
      </div>
      <div class="ev-row">
        <button type="button" class="ev-chip" data-pn-zoom="in">Ampliar</button>
        <button type="button" class="ev-chip" data-pn-zoom="out">Reduzir</button>
        <button type="button" class="ev-chip" data-pn-zoom="reset">Recentrar</button>
        <span class="ev-muted">Linha na cor de destaque = família; cinza = evento/versículo. Arraste para mover; toque num nome para ver o elo.</span>
      </div>
      <svg data-pn-graph viewBox="0 0 800 460" role="img" aria-label="Grafo de pessoas ligadas"
        style="width:100%;height:auto;touch-action:none;background:var(--bg-surface);border:1px solid var(--border);border-radius:10px;">
        <g transform="translate(${state.panX} ${state.panY}) scale(${state.zoom})">
          ${nodes}
          <circle cx="${cx}" cy="${cy}" r="36" fill="var(--accent)"/>
          <text x="${cx}" y="${cy + 4}" text-anchor="middle" font-size="12" font-weight="800"
            fill="var(--accent-text, #fff)">${esc(hood.person.label.split(' (')[0])}</text>
        </g>
      </svg>
    </section>`;
  }

  function edgeDetailHtml(hood, neighbor) {
    const firstVerse = neighbor.verses[0] || null;
    return `<section class="ev-card" style="border-left-color:#047857;">
      <div class="ev-card-head">
        <span class="ev-title">${esc(hood.person.label)} — ${esc(neighbor.label)}</span>
        <span></span>
      </div>
      <p class="ev-muted" style="margin:0;">Relação: ${esc(neighbor.kinds.join(' · '))}.
        ${neighbor.events.length ? `Eventos: ${esc(neighbor.events.join('; '))}.` : ''}
        A relação e os versículos vêm da base instalada; como o relacionamento mudou ao longo do tempo, quem lê é você, nos textos de cada elo.</p>
      ${neighbor.verses.length ? `<div class="ev-row">${neighbor.verses.slice(0, 18)
        .map((v) => renderPassagePill(v[0], v[1], v[2])).join(' ')}${neighbor.verses.length > 18 ? `<span class="ev-muted">mostrando 18 de ${neighbor.verses.length} versículos em comum</span>` : ''}</div>` : ''}
      ${firstVerse && state.edgeVerseText && state.edgeVerseText.text ? `
        <div class="ev-verse"><strong>${esc(formatReference(firstVerse[0], firstVerse[1], firstVerse[2]))}</strong>
        ${esc(state.edgeVerseText.text)}</div>` : ''}
      <div><button type="button" class="ev-btn ghost small" data-pn-open-person="${neighbor.person.id}">
        Abrir a rede de ${esc(neighbor.label)}</button></div>
    </section>`;
  }

  function personBodyHtml() {
    if (state.busy && !state.neighborhood) {
      return renderStatusBox({ kind: 'loading', title: 'Montando a rede…', message: 'Lendo pessoas, eventos e versículos dos módulos instalados.' });
    }
    if (state.error) {
      return renderStatusBox({ kind: 'error', title: 'Não foi possível montar a rede', message: state.error, copyableDetail: state.errorDetail })
        + '<div><button type="button" class="ev-btn ghost" data-pn-retry="1">Tentar de novo</button></div>';
    }
    const hood = state.neighborhood;
    if (!hood) {
      return renderStatusBox({
        kind: 'empty', title: 'Escolha uma pessoa',
        message: 'Escolha na lista dos controles (o filtro aceita também chamado: "Marcos" acha João Marcos) '
          + 'para ver família, eventos, lugares e quem aparece nos mesmos versículos.'
      });
    }
    const visible = hood.neighbors.slice(0, state.visible);
    const selectedNeighbor = hood.neighbors.find((n) => n.person.id === state.selectedNeighborId);
    const places = [hood.person.birthPlace, hood.person.deathPlace].filter(Boolean);
    return `
      <section class="ev-card">
        <div class="ev-card-head">
          <span class="ev-title">${esc(hood.person.label)}</span>
          <span>${plural(hood.person.verseCount, 'menção', 'menções')}</span>
        </div>
        <p class="ev-muted" style="margin:0;">${esc(yearLabel(hood.person))} 
          ${hood.person.alsoCalled ? `· também chamado ${esc(hood.person.alsoCalled)}` : ''}
          ${places.length ? `· lugares: ${esc(places.map((p) => p.name).join(', '))}` : ''}
          ${hood.homonyms.length ? `· ${plural(hood.homonyms.length, 'homônimo', 'homônimos')} na base — veja o modo Homônimos` : ''}</p>
        <div class="ev-row" role="group" aria-label="Filtrar por tipo de relação">
          ${KIND_FILTERS.map(([id, label]) => `
            <button type="button" class="ev-chip${state.kindFilter === id ? ' is-active' : ''}"
              data-pn-kind="${id}">${esc(label)}</button>`).join('')}
          <label class="ev-field" style="min-width:170px;"><span>Filtrar por livro do elo</span>
            <select class="ev-select" data-pn-book aria-label="Livro do elo">
              <option value="0"${!state.bookFilter ? ' selected' : ''}>Todos os livros</option>
              ${CANON_BOOKS.filter((b) => b.id <= 66).map((b) => `<option value="${b.id}"${b.id === state.bookFilter ? ' selected' : ''}>${esc(b.name)}</option>`).join('')}
            </select></label>
        </div>
      </section>
      ${graphHtml(hood)}
      ${selectedNeighbor ? edgeDetailHtml(hood, selectedNeighbor) : ''}
      <div class="ev-grid">
        ${visible.map((n) => `
          <button type="button" class="ev-card" data-pn-neighbor="${n.person.id}"
            style="cursor:pointer;font:inherit;${state.selectedNeighborId === n.person.id ? 'outline:2px solid var(--accent);' : ''}">
            <span class="ev-card-head">
              <span class="ev-cat">${esc(n.kinds.join(' · '))}</span>
              <span class="ev-muted">${plural(n.verses.length, 'versículo', 'versículos')} em comum</span>
            </span>
            <span class="ev-title">${esc(n.label)}</span>
            <span class="ev-muted">${esc(yearLabel(n.person))}${n.events.length ? ` · ${esc(n.events[0])}` : ''}</span>
          </button>`).join('')}
      </div>
      ${state.visible < hood.neighbors.length
        ? buildAutoLoadSentinelHtml({ id: 'pn-sentinel', text: 'Carregando mais pessoas…' })
        : renderEndOfList(`Fim da lista — ${plural(hood.neighbors.length, 'pessoa ligada', 'pessoas ligadas')}.`)}
      <div data-accordion-group="rede-pessoas" style="display:flex;flex-direction:column;gap:9px;">
        ${renderCollapsibleGroup({
          title: 'Eventos com esta pessoa',
          summary: hood.eventsAvailable ? plural(hood.events.length, 'evento', 'eventos') : 'módulo de eventos ausente',
          bodyHtml: hood.events.length
            ? hood.events.map((ev) => `
              <div class="ev-kv"><span>${esc(ev.title)}${ev.year !== null ? ` (${ev.year < 0 ? `${Math.abs(ev.year)} a.C.` : `${ev.year} d.C.`}, aproximado)` : ''}</span>
              <span>${ev.ranges[0] ? renderPassagePill(ev.ranges[0][0], ev.ranges[0][1], ev.ranges[0][2]) : ''}</span></div>
              <p class="ev-muted" style="margin:0;">Participantes: ${esc(ev.participantNames.join(', ') || '—')}
              ${ev.places.length ? `· Lugares: ${esc(ev.places.join(', '))}` : ''}
              ${ev.unresolved.length ? `· Não resolvidos por homonímia: ${esc(ev.unresolved.join(', '))}` : ''}</p>`).join('')
            : '<p class="ev-muted" style="margin:0;">Nenhum evento da base lista esta pessoa como participante resolvido.</p>'
        })}
      </div>
      ${renderSourceLicenseFooter([
        { label: 'PessoasTheographic + EventosTheographic (Theographic Bible Metadata)', license: 'CC BY-SA 4.0' },
        { label: 'Texto do versículo do elo', license: 'versão de comparação escolhida por você' }
      ])}`;
  }

  function stepsHtml(steps, title) {
    return `
      <section class="ev-card">
        <div class="ev-card-head"><span class="ev-title">${esc(title)}</span>
        <span></span></div>
      </section>
      <div style="display:flex;flex-direction:column;gap:0;">
        ${steps.map((step, i) => `
          ${i > 0 ? `<div style="padding:4px 0 4px 26px;color:var(--text-muted);font-size:12px;font-weight:700;">
            <span aria-hidden="true">↓</span> ${esc(step.edgeFromPrevious.kinds.join(' · '))}
            ${step.edgeFromPrevious.events.length ? `· ${esc(step.edgeFromPrevious.events.join('; '))}` : ''}
            <span class="ev-row" style="margin-top:4px;">${step.edgeFromPrevious.verses.slice(0, 14)
              .map((v) => renderPassagePill(v[0], v[1], v[2])).join(' ')}${step.edgeFromPrevious.verses.length > 14 ? `<span class="ev-muted">mostrando 14 de ${step.edgeFromPrevious.verses.length} versículos deste elo</span>` : ''}</span>
          </div>` : ''}
          <section class="ev-card" style="margin:6px 0;">
            <span class="ev-cat">${esc(yearLabel(step.person))}</span>
            <span class="ev-title">${esc(step.person.label)}</span>
          </section>`).join('')}
      </div>`;
  }

  function pathBodyHtml() {
    if (state.busy) {
      return renderStatusBox({ kind: 'loading', title: 'Procurando o caminho…', message: 'Busca em largura sobre família, eventos e versículos em comum.' });
    }
    if (state.error) {
      return renderStatusBox({ kind: 'error', title: 'Não foi possível montar a rede', message: state.error, copyableDetail: state.errorDetail });
    }
    const res = state.pathResult;
    if (!res) {
      return renderStatusBox({
        kind: 'empty', title: 'Escolha duas pessoas',
        message: 'Exemplo: Paulo → Marcos. O caminho mais curto vem com os versículos de cada elo; '
          + 'se houver ligação direta, mostro também o intermediário mais forte (Paulo — Barnabé — Marcos).'
      });
    }
    if (!res.found) {
      return renderStatusBox({
        kind: 'empty', title: 'Sem caminho na base instalada',
        message: 'Família, eventos e versículos em comum não ligam as duas pessoas nesta base. '
          + 'Isso não prova ausência de relação — só que a base não a registra assim.'
      });
    }
    return `
      ${stepsHtml(res.steps, `Caminho mais curto (${plural(res.steps.length - 1, 'elo', 'elos')})`)}
      ${res.alternative ? stepsHtml(res.alternative,
        'Alternativa de 2 elos mais forte (intermediário mais ligado aos dois)') : ''}
      <p class="ev-note">Cada elo traz os versículos que o sustentam;
        o caminho em si é organização da base.</p>
      ${renderEndOfList(`Fim do caminho — ${plural(res.steps.length - 1, 'elo', 'elos')} no caminho mais curto.` )}
      ${renderSourceLicenseFooter([
        { label: 'PessoasTheographic + EventosTheographic (Theographic Bible Metadata)', license: 'CC BY-SA 4.0' }
      ])}`;
  }

  function homonymBodyHtml() {
    if (state.busy && !state.homonymGroup) {
      return renderStatusBox({ kind: 'loading', title: 'Separando homônimos…', message: 'Lendo a base de pessoas instalada.' });
    }
    if (state.error) {
      return renderStatusBox({ kind: 'error', title: 'Não foi possível montar a rede', message: state.error, copyableDetail: state.errorDetail });
    }
    const group = state.homonymGroup;
    if (!group) return '';
    if (!group.length) {
      return renderStatusBox({
        kind: 'empty', title: 'Nenhuma pessoa com esse nome exato',
        message: 'Escolha outro nome na lista dos controles (Tiago, Maria, José, Judas…) ou veja o modo Uma pessoa.'
      });
    }
    return `
      <section class="ev-card">
        <div class="ev-card-head">
          <span class="ev-title">${group.length === 1 ? '1 pessoa chamada' : `${group.length} pessoas chamadas`} ${esc(state.homonymTerm)}</span>
          <span>identificação</span>
        </div>
        <p class="ev-muted" style="margin:0;">Critérios de distinção como vêm na base; onde a base não nomeia a distinção,
          confira pelos versículos antes de concluir quem é quem.</p>
      </section>
      <div class="ev-grid">
        ${group.map((p) => `
          <section class="ev-card">
            <span class="ev-card-head">
              <span class="ev-cat">${esc(p.certainty)}</span>
              <span class="ev-muted">${plural(p.verseCount, 'menção', 'menções')}</span>
            </span>
            <span class="ev-title">${esc(p.label)}</span>
            ${p.criteria.length ? `<span class="ev-muted">${esc(p.criteria.join(' · '))}</span>` : ''}
            <span class="ev-row">${p.verses.slice(0, 6).map((v) => renderPassagePill(v[0], v[1], v[2])).join(' ')}${p.verses.length > 6 ? `<span class="ev-muted">mostrando 6 de ${p.verses.length} versículos</span>` : ''}</span>
            <span><button type="button" class="ev-btn ghost small" data-pn-homonym-open="${p.id}">
              Abrir a rede de ${esc(p.label)}</button></span>
          </section>`).join('')}
      </div>
      ${renderEndOfList(`Fim da lista — ${plural(group.length, 'pessoa', 'pessoas')} com esse nome.`)}
      ${renderSourceLicenseFooter([
        { label: 'PessoasTheographic (Theographic Bible Metadata)', license: 'CC BY-SA 4.0' }
      ])}`;
  }

  function controlsHtml() {
    const modeChips = `<div class="ev-row" role="group" aria-label="Modo da rede">
      ${MODES.map(([id, label]) => `
        <button type="button" class="ev-chip${state.mode === id ? ' is-active' : ''}"
          data-pn-mode="${id}">${esc(label)}</button>`).join('')}
    </div>`;
    if (state.mode === 'caminho') {
      return `${modeChips}
        <div class="ev-row" style="margin-top:10px;">
          <button type="button" class="ev-chip" data-pn-recipe="paulo-marcos">Paulo ↔ Marcos (via Barnabé)</button>
          <button type="button" class="ev-chip" data-pn-recipe="pedro-paulo">Pedro ↔ Paulo</button>
        </div>
        <div style="margin-top:10px;display:flex;flex-direction:column;gap:8px;">
          ${personPickerHtml('from', state.fromTerm, state.fromResults, state.pathFrom, 'Pessoa de partida')}
          ${personPickerHtml('to', state.toTerm, state.toResults, state.pathTo, 'Pessoa de chegada')}
          <div><button type="button" class="ev-btn" data-pn-path="1"
            ${state.pathFrom && state.pathTo && !state.busy ? '' : 'disabled'}>
            ${state.busy ? 'Procurando…' : 'Achar caminho mais curto'}</button></div>
        </div>`;
    }
    if (state.mode === 'homonimos') {
      return `${modeChips}
        <div class="ev-row" style="margin-top:10px;">
          ${['Tiago', 'Maria', 'José', 'Judas'].map((name) => `
            <button type="button" class="ev-chip${state.homonymTerm === name ? ' is-active' : ''}"
              data-pn-homonym="${name}">${name}</button>`).join('')}
        </div>
        <div style="margin-top:10px;">
          ${entityListPickerHtml({
            slot: 'pn-homonimos', label: 'Nome com homônimos (escolha da lista)',
            term: state.homonymFilter, items: state.homonymNames,
            selectedId: state.homonymTerm, selectedLabel: state.homonymTerm,
            placeholder: 'Filtrar a lista — ex.: Tiago, Maria, José',
            renderItem: (group) => `<span class="elp-name">${esc(group.name)}</span>
              <span class="elp-meta">${plural(group.count, 'pessoa', 'pessoas')} · ${plural(group.mentions, 'menção', 'menções')}</span>`
          })}
        </div>`;
    }
    return `${modeChips}
      <div class="ev-row" style="margin-top:10px;">
        <button type="button" class="ev-chip" data-pn-recipe-person="Paulo">Paulo</button>
        <button type="button" class="ev-chip" data-pn-recipe-person="Marcos">Marcos (João Marcos)</button>
        <button type="button" class="ev-chip" data-pn-recipe-person="Maria">Maria</button>
      </div>
      <div style="margin-top:10px;display:flex;flex-direction:column;gap:8px;">
        ${personPickerHtml('pessoa', state.term, state.results, state.selected, 'Buscar pessoa')}
        ${renderComparisonBibleSelectHtml(SCOPE_KEY, { label: 'Versão do versículo do elo' })}
      </div>`;
  }

  function render() {
    if (destroyed) return;
    const prevScrollTop = captureEvScroll(container);
    const body = state.mode === 'caminho' ? pathBodyHtml()
      : state.mode === 'homonimos' ? homonymBodyHtml() : personBodyHtml();
    container.innerHTML = `<style>.pn-wrap .ev-chip{min-height:44px}.pn-wrap .ev-ref-pill{min-height:36px}</style><div class="ev-wrap pn-wrap" style="padding:12px;overflow-y:auto;max-height:100%;box-sizing:border-box;">
              ${opts.docked ? '' : controlsHtml()}
        <p class="ev-intro">Pessoas, eventos e caminhos com os versículos de cada elo.</p>
        <details class="ev-about"><summary>Sobre esta tela ▾</summary><p class="ev-muted" style="margin-top:6px;">Família, eventos, lugares e versículos em comum vêm dos módulos PessoasTheographic e EventosTheographic instalados; datas são aproximadas e homônimos vêm separados pelos critérios da base, para conferir nos versículos. O caminho entre duas pessoas é calculado dos elos registrados — organização da base, não prova de encontro nem de relação direta.</p></details>
      
      ${body}
    </div>`;
    restoreEvScroll(container, prevScrollTop);
    if (!opts.docked) bindControls(container);
    bindBody(container);
    if (typeof opts.syncTopControls === 'function') opts.syncTopControls();
  }

  function bindControls(root) {
    root.querySelectorAll('[data-pn-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.mode = btn.getAttribute('data-pn-mode') || 'pessoa';
        state.error = '';
        render();
        if (state.mode === 'homonimos' && !state.homonymGroup) runHomonyms(state.homonymTerm);
      });
    });
    const pickerSlots = [
      ['pessoa', () => state.results, (items) => { state.results = items; },
        (term) => { state.term = term; },
        () => (state.selected ? state.selected.id : null),
        (person) => openPerson(person)],
      ['from', () => state.fromResults, (items) => { state.fromResults = items; },
        (term) => { state.fromTerm = term; },
        () => (state.pathFrom ? state.pathFrom.id : null),
        (person) => { state.pathFrom = person; state.pathResult = null; render(); }],
      ['to', () => state.toResults, (items) => { state.toResults = items; },
        (term) => { state.toTerm = term; },
        () => (state.pathTo ? state.pathTo.id : null),
        (person) => { state.pathTo = person; state.pathResult = null; render(); }]
    ];
    pickerSlots.forEach(([slot, getItems, setItems, setTerm, getSelectedId, onPick]) => {
      bindEntityListPicker(root, {
        slot: `pn-${slot}`,
        search: (term) => searchNetworkPeople(term, 30),
        onPick, onItems: setItems, onTerm: setTerm,
        getItems, getSelectedId, renderItem: personRowHtml,
        emptyText: 'Nenhuma pessoa com esse filtro. Apague o filtro para ver a lista toda.',
        errorText: 'Não foi possível carregar a lista de pessoas. Confira se o módulo de pessoas está instalado.'
      });
    });
    bindEntityListPicker(root, {
      slot: 'pn-homonimos',
      search: (term) => listHomonymNames(term, 30),
      onPick: (group) => {
        state.homonymTerm = group.name;
        runHomonyms(group.name);
      },
      onItems: (items) => { state.homonymNames = items; },
      onTerm: (term) => { state.homonymFilter = term; },
      getItems: () => state.homonymNames,
      getSelectedId: () => state.homonymTerm,
      renderItem: (group) => `<span class="elp-name">${esc(group.name)}</span>
        <span class="elp-meta">${plural(group.count, 'pessoa', 'pessoas')} · ${plural(group.mentions, 'menção', 'menções')}</span>`,
      emptyText: 'Nenhum nome com homônimos nesse filtro. Apague o filtro para ver a lista toda.',
      errorText: 'Não foi possível carregar a lista de nomes. Confira se o módulo de pessoas está instalado.'
    });
    root.querySelectorAll('[data-pn-recipe-person]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const name = btn.getAttribute('data-pn-recipe-person');
        state.term = name;
        const results = await searchNetworkPeople(name, 14).catch(() => []);
        state.results = results;
        if (results[0]) openPerson(results[0]);
        else render();
      });
    });
    root.querySelectorAll('[data-pn-recipe]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const recipe = btn.getAttribute('data-pn-recipe');
        const [fromName, toName] = recipe === 'pedro-paulo' ? ['Pedro', 'Paulo'] : ['Paulo', 'Marcos'];
        const [fromResults, toResults] = await Promise.all([
          searchNetworkPeople(fromName, 5).catch(() => []),
          searchNetworkPeople(toName, 5).catch(() => [])
        ]);
        state.fromTerm = fromName; state.toTerm = toName;
        state.fromResults = fromResults; state.toResults = toResults;
        state.pathFrom = fromResults[0] || null;
        state.pathTo = toResults[0] || null;
        if (state.pathFrom && state.pathTo) runPath();
        else render();
      });
    });
    root.querySelector('[data-pn-path]')?.addEventListener('click', runPath);
    root.querySelectorAll('[data-pn-homonym]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.homonymTerm = btn.getAttribute('data-pn-homonym') || 'Tiago';
        runHomonyms(state.homonymTerm);
      });
    });
    bindComparisonBibleSelect(root, SCOPE_KEY, (path) => {
      state.comparisonPath = path;
      render();
    });
  }

  function bindBody(root) {
    root.querySelector('[data-pn-retry]')?.addEventListener('click', () => {
      state.error = '';
      if (state.selected) openPerson(state.selected);
      else render();
    });
    root.querySelectorAll('[data-pn-kind]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.kindFilter = btn.getAttribute('data-pn-kind') || '';
        reloadNeighborhood();
      });
    });
    root.querySelector('[data-pn-book]')?.addEventListener('change', (ev) => {
      state.bookFilter = Number(ev.target.value) || 0;
      reloadNeighborhood();
    });
    const selectNeighbor = (id) => {
      state.selectedNeighborId = state.selectedNeighborId === id ? 0 : id;
      const neighbor = state.neighborhood
        && state.neighborhood.neighbors.find((n) => n.person.id === id);
      render();
      if (neighbor && state.selectedNeighborId) loadEdgeVerseText(neighbor.verses[0]);
    };
    root.querySelectorAll('[data-pn-neighbor]').forEach((btn) => {
      btn.addEventListener('click', () => selectNeighbor(Number(btn.getAttribute('data-pn-neighbor'))));
    });
    root.querySelectorAll('[data-pn-node]').forEach((node) => {
      node.addEventListener('click', () => selectNeighbor(Number(node.getAttribute('data-pn-node'))));
    });
    root.querySelectorAll('[data-pn-open-person]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = Number(btn.getAttribute('data-pn-open-person'));
        const neighbor = state.neighborhood
          && state.neighborhood.neighbors.find((n) => n.person.id === id);
        if (neighbor) openPerson({ ...neighbor.person, label: neighbor.label });
      });
    });
    root.querySelectorAll('[data-pn-homonym-open]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = Number(btn.getAttribute('data-pn-homonym-open'));
        const person = (state.homonymGroup || []).find((p) => p.id === id);
        if (person) {
          state.mode = 'pessoa';
          openPerson(person);
        }
      });
    });
    root.querySelectorAll('[data-pn-zoom]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const action = btn.getAttribute('data-pn-zoom');
        if (action === 'in') state.zoom = Math.min(2.5, state.zoom * 1.25);
        else if (action === 'out') state.zoom = Math.max(0.5, state.zoom / 1.25);
        else { state.zoom = 1; state.panX = 0; state.panY = 0; }
        render();
      });
    });
    const graph = root.querySelector('[data-pn-graph]');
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
    const sentinel = root.querySelector('#pn-sentinel');
    if (sentinel) {
      bindAutoLoadSentinel(container, '#pn-sentinel', () => {
        state.visible += PAGE_SIZE;
        render();
      });
    }
    bindPassagePills(root, (ref) => {
      if (typeof opts.onNavigateVerse === 'function') opts.onNavigateVerse(ref);
    });
  }

  if (opts.docked && typeof opts.registerTopControls === 'function') {
    opts.registerTopControls({
      getLabel: () => (state.mode === 'caminho'
        ? `Caminho${state.pathFrom && state.pathTo ? ` · ${state.pathFrom.label || state.pathFrom.name} ↔ ${state.pathTo.label || state.pathTo.name}` : ''}`
        : state.mode === 'homonimos'
          ? `Homônimos · ${state.homonymTerm}`
          : (state.selected ? (state.selected.label || state.selected.name) : 'Uma pessoa')),
      hasDot: () => false,
      buildHtml: () => `<section class="vs-card">${controlsHtml()}</section>`,
      bind: (slot) => bindControls(slot),
      onRefresh: () => { if (state.selected) openPerson(state.selected); }
    });
  }
  render();
  // Abertura padrão: Paulo (receita do critério de aceite fica a um toque).
  if (!canRestore) searchNetworkPeople('Paulo', 5)
    .then((results) => {
      if (destroyed || state.selected || !results[0]) return;
      state.term = 'Paulo';
      state.results = results;
      openPerson(results[0]);
    })
    .catch((err) => {
      if (destroyed) return;
      state.error = String((err && err.message) || 'Não foi possível ler o módulo de pessoas.');
      state.errorDetail = state.error;
      render();
    });
  return () => { savePreserved(); destroyed = true; };
}

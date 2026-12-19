/**
 * Estúdio Visual → Cronologia Paralela (N21, Fase 2 Lote 13,
 * 19/12/2026): Reis de Israel (Norte) × Judá (Sul) × Profetas ×
 * Impérios em 4 trilhas nomeadas na mesma régua de anos a.C./d.C.
 *
 * Diagrama em HTML (não SVG): a regra global de legibilidade
 * `#vs-body svg text { font-size:13.8px !important }` (lição da Casa
 * e Cotidiano, 19/12/2026) não alcança rótulo HTML, então o que a
 * captura headless mostra é o que o tablet mostra. Zoom por pinça e
 * botões + arrastar (ergonomia do Sankey): o zoom muda a janela de
 * anos, o arrastar desloca a janela. Tocar numa barra destaca os
 * contemporâneos nas outras trilhas (faixa vertical + esmaecimento
 * dos demais) e abre a ficha abaixo: período aproximado com margem,
 * outro reino, profetas, império e passagens clicáveis na versão de
 * comparação escolhida (regra do painel, sem popup).
 * Selos: Fato (sincronismo explícito) / Modelo (datas absolutas).
 */
import {
  CHRONOLOGY_TRACKS, CHRONOLOGY_PERIODS,
  CHRONOLOGY_MIN_YEAR, CHRONOLOGY_MAX_YEAR,
  loadParallelChronology, chronologyContemporaries,
  formatChronologyYear, formatChronologyRange
} from '../formats/parallel-chronology-service.js';
import {
  getSelectedComparisonBiblePath, renderComparisonBibleSelectHtml,
  bindComparisonBibleSelect, createVerseTextLoader
} from './comparison-version-picker.js';
import {
  ensureEvidenceUiStyles, escapeEvidenceHtml as esc,
  renderEvidenceBadge, renderCollapsibleGroup, renderStatusBox,
  renderSourceLicenseFooter, renderPassagePill, bindPassagePills,
  renderEndOfList, captureEvScroll, restoreEvScroll
} from './evidence-ui.js';
import { preservedViewState } from './preserved-view-state.js';
import { renderUiIcon } from './ui-icons.js';
import { buildAutoLoadSentinelHtml, bindAutoLoadSentinel, createSentinelTracker } from '../core/auto-load-more.js';

const SCOPE_KEY = 'cronologia-paralela';
const PAGE_SIZE = 30;
const STYLE_ID = 'pc-parallel-chronology-styles';

function ensureStyles() {
  if (typeof document === 'undefined' || document.getElementById(STYLE_ID)) return;
  const st = document.createElement('style');
  st.id = STYLE_ID;
  st.textContent = `
    .pc-diagram { display:grid; grid-template-columns:92px 1fr; gap:0;
      border:1px solid var(--border); border-radius:12px; overflow:hidden;
      background:var(--bg-app); }
    @media (max-width:560px) { .pc-diagram { grid-template-columns:72px 1fr; } }
    .pc-track-label { display:flex; align-items:center; gap:6px; padding:6px 8px;
      font-size:11.5px; font-weight:800; line-height:1.25; color:var(--text-main);
      border-right:1px solid var(--border); border-top:1px solid var(--border);
      background:var(--bg-surface); box-sizing:border-box; }
    .pc-track-dot { width:10px; height:10px; border-radius:50%; flex:0 0 auto; }
    .pc-ruler-label { border-top:none; color:var(--text-muted); font-weight:700; }
    .pc-stage { position:relative; overflow:hidden; touch-action:none;
      border-top:1px solid var(--border); box-sizing:border-box; }
    .pc-ruler { position:relative; height:24px; overflow:hidden;
      border-top:none; background:var(--bg-surface); }
    .pc-tick { position:absolute; top:0; bottom:0; width:0;
      border-left:1px solid var(--border); }
    .pc-tick span { position:absolute; top:5px; transform:translateX(-50%);
      font-size:10.5px; font-weight:700; color:var(--text-muted);
      white-space:nowrap; font-variant-numeric:tabular-nums; }
    .pc-band { position:absolute; top:0; bottom:0; z-index:0;
      background:var(--accent-soft); border-left:2px solid var(--accent);
      border-right:2px solid var(--accent); box-sizing:border-box; }
    .pc-bar { position:absolute; z-index:1; height:20px; min-width:6px;
      border-radius:999px; border:2px solid transparent; padding:0;
      cursor:pointer; font:inherit; box-sizing:border-box; }
    .pc-bar-label { position:absolute; top:50%; transform:translateY(-50%);
      left:8px; font-size:11px; font-weight:800; white-space:nowrap;
      pointer-events:none; }
    .pc-bar.is-outside .pc-bar-label { left:calc(100% + 5px); }
    .pc-bar.is-label-left .pc-bar-label { left:auto; right:calc(100% + 5px); }
    .pc-bar.is-evento { background:transparent !important; border-style:dashed; }
    .pc-bar.is-dim { opacity:.25; }
    .pc-bar.is-contemporary { z-index:2; box-shadow:0 0 0 1.5px var(--bg-app), 0 0 0 3px currentColor; }
    .pc-bar.is-outside .pc-bar-label { background:var(--bg-surface); border:1px solid currentColor;
      border-radius:999px; padding:0 6px; line-height:16px; }
    .pc-bar.is-selected { box-shadow:0 0 0 2px var(--bg-app), 0 0 0 5px var(--text-main); z-index:3; }
    .pc-zoom { display:flex; gap:6px; align-items:center; }
    .pc-zoom button { width:36px; height:36px; border-radius:999px;
      border:1px solid var(--border); background:var(--bg-surface);
      color:var(--text-main); font:inherit; font-size:17px; font-weight:800;
      cursor:pointer; display:inline-flex; align-items:center; justify-content:center; }
    .pc-legend { display:flex; gap:12px; flex-wrap:wrap; font-size:12px;
      font-weight:700; color:var(--text-main); }
    .pc-legend span { display:inline-flex; align-items:center; gap:6px; }
    .pc-list-row { display:flex; justify-content:space-between; gap:10px;
      align-items:baseline; width:100%; text-align:left; font:inherit;
      background:transparent; border:none; border-bottom:1px solid var(--border);
      padding:9px 2px; cursor:pointer; color:var(--text-main); box-sizing:border-box; }
    .pc-list-row.is-active { background:var(--accent-soft); }
  `;
  document.head.appendChild(st);
}

export function renderParallelChronologyTab(container, opts = {}) {
  if (!container) return () => {};
  ensureEvidenceUiStyles();
  ensureStyles();
  const period0 = CHRONOLOGY_PERIODS.find((p) => p.id === 'dividido');
  const state = {
    data: undefined, error: '',
    periodId: 'dividido',
    view: { start: period0.start, end: period0.end },
    selectedId: 'isaias',
    query: '',
    listShown: PAGE_SIZE,
    verseTexts: new Map(),
    comparisonPath: getSelectedComparisonBiblePath(SCOPE_KEY)
  };
  // EE-7b: período/janela/busca/evento selecionado/dados
  // preservados ao sair e voltar (sem recarregar os módulos).
  const preserved = preservedViewState('vs-cronologia-paralela');
  const canRestore = Boolean(preserved.snapshot);
  if (canRestore) Object.assign(state, preserved.snapshot);
  state.comparisonPath = getSelectedComparisonBiblePath(SCOPE_KEY);
  const restoredData = canRestore && Boolean(state.data);
  function savePreserved() {
    preserved.snapshot = {
      data: state.data, periodId: state.periodId, view: state.view,
      selectedId: state.selectedId, query: state.query,
      listShown: state.listShown
    };
  }
  let destroyed = false;
  const sentinels = createSentinelTracker();
  let sentinelCleanup = null;

  async function load() {
    state.data = undefined; state.error = '';
    render();
    try {
      state.data = await loadParallelChronology();
    } catch (err) {
      // O motor degrada por módulo e não deveria rejeitar; se rejeitar,
      // erro honesto em pt-BR com detalhe copiável, nunca tela vazia.
      state.error = err && err.message ? err.message : String(err);
      state.data = null;
    }
    if (!destroyed) render();
  }

  function entries() { return (state.data && state.data.entries) || []; }
  function selected() { return entries().find((e) => e.id === state.selectedId) || null; }
  function trackMeta(trackId) { return CHRONOLOGY_TRACKS.find((t) => t.id === trackId); }

  // UX-5: pedidos de texto coalescidos — 1 redesenho por lote.
  const verseLoader = createVerseTextLoader({
    getPath: () => state.comparisonPath,
    onBatchReady: () => { if (!destroyed) render(); }
  });

  function verseTextFor(book, chapter, verse) {
    return verseLoader.textFor(book, chapter, verse);
  }

  function passagesHtml(refs) {
    if (!refs || !refs.length) return '';
    return refs.map(({ book, chapter, verse }) => {
      const text = verseTextFor(book, chapter, verse);
      return `<div class="ev-verse">${renderPassagePill(book, chapter, verse)}
        ${!state.comparisonPath ? '<span class="ev-muted">(escolha uma Bíblia instalada para ver o texto)</span>'
          : text === null ? '<span class="ev-muted">carregando…</span>'
            : text ? esc(text) : '<span class="ev-muted">(sem texto nesta versão)</span>'}</div>`;
    }).join('');
  }

  // Empacotamento em sub-linhas por trilha (co-regências e profetas
  // simultâneos descem uma linha em vez de se cobrirem).
  function packRows(trackId) {
    const rows = [];
    const placed = new Map();
    const inTrack = entries()
      .filter((e) => e.tracks.includes(trackId))
      .sort((a, b) => (a.start - b.start) || (b.end - a.end));
    for (const entry of inTrack) {
      let row = rows.findIndex((lastEnd) => entry.start >= lastEnd);
      if (row < 0) { rows.push(entry.end); row = rows.length - 1; }
      else rows[row] = entry.end;
      placed.set(entry.id, row);
    }
    return { placed, rowCount: Math.max(1, rows.length) };
  }

  function diagramWidthPx() {
    const w = container && container.clientWidth ? container.clientWidth : 760;
    return Math.max(260, w - 24 - 92 - 24);
  }

  function rulerHtml() {
    const span = state.view.end - state.view.start;
    const step = span <= 140 ? 10 : span <= 320 ? 25 : span <= 650 ? 50 : 100;
    const first = Math.ceil(state.view.start / step) * step;
    let ticks = '';
    for (let year = first; year <= state.view.end; year += step) {
      if (year === 0) continue;
      const left = ((year - state.view.start) / span) * 100;
      const align = left < 5 ? 'transform:translateX(2px);'
        : left > 95 ? 'transform:translateX(calc(-100% - 2px));' : '';
      ticks += `<div class="pc-tick" style="left:${left.toFixed(2)}%;"><span style="${align}">${esc(formatChronologyYear(year))}</span></div>`;
    }
    return `<div class="pc-track-label pc-ruler-label">${renderUiIcon('timeline', { size: 14 })} Anos</div>
      <div class="pc-stage pc-ruler" data-pc-stage="1">${ticks}</div>`;
  }

  function trackHtml(track, contemporaryIds, sel) {
    const { placed, rowCount } = packRows(track.id);
    const rowH = 26;
    const height = rowCount * rowH + 8;
    const span = state.view.end - state.view.start;
    const stageW = diagramWidthPx();
    const band = sel ? (() => {
      const left = ((sel.start - state.view.start) / span) * 100;
      const width = ((sel.end - sel.start) / span) * 100;
      return `<div class="pc-band" style="left:${left.toFixed(2)}%;width:${Math.max(width, 0.4).toFixed(2)}%;"></div>`;
    })() : '';
    const inView = entries()
      .filter((e) => e.tracks.includes(track.id))
      .filter((e) => e.end > state.view.start && e.start < state.view.end)
      .sort((a, b) => a.start - b.start);
    const bars = inView
      .map((entry) => {
        const left = ((entry.start - state.view.start) / span) * 100;
        const widthPct = ((entry.end - entry.start) / span) * 100;
        const widthPx = (widthPct / 100) * stageW;
        const labelInside = widthPx >= entry.name.length * 6.4 + 16;
        const isSel = sel && entry.id === sel.id;
        const isCont = contemporaryIds.has(entry.id);
        const dim = sel && !isSel && !isCont;
        const labelColor = labelInside && entry.kind !== 'evento' ? '#fff' : track.color;
        // Rótulo fora da barra só quando cabe até a próxima barra da
        // mesma sub-linha (senão vira sopa de nomes em reinado curto);
        // selecionado/contemporâneo sempre mostra. Sem rótulo, a barra
        // continua tocável e a lista abaixo identifica pelo nome.
        const pxPerYear = stageW / span;
        const labelYears = (entry.name.length * 6.4 + 22) / Math.max(0.2, pxPerYear);
        const nextInRow = inView.find((o) => o.id !== entry.id
          && placed.get(o.id) === placed.get(entry.id) && o.start >= entry.end);
        const gapYears = nextInRow ? nextInRow.start - entry.end : Infinity;
        // Marco contemporâneo apertado esconde o rótulo no diagrama
        // (a ficha nomeia nos chips); marco selecionado sempre mostra.
        const showLabel = labelInside || isSel
          || (isCont && entry.kind !== 'evento') || gapYears > labelYears;
        // Contemporâneo apertado: rótulo à esquerda da barra (com fundo
        // próprio) em vez de ficar sob a barra seguinte da mesma linha.
        const labelLeft = showLabel && !labelInside && gapYears <= labelYears;
        return `<button type="button" class="pc-bar${entry.kind === 'evento' ? ' is-evento' : ''}${labelInside ? '' : ' is-outside'}${labelLeft ? ' is-label-left' : ''}${isSel ? ' is-selected' : ''}${isCont && !isSel ? ' is-contemporary' : ''}${dim ? ' is-dim' : ''}"
          data-pc-entry="${esc(entry.id)}" aria-pressed="${isSel ? 'true' : 'false'}"
          title="${esc(entry.name)} · ${esc(formatChronologyRange(entry))}"
          style="left:${left.toFixed(2)}%;width:${Math.max(widthPct, 0.5).toFixed(2)}%;top:${4 + placed.get(entry.id) * rowH}px;background:${track.color};border-color:${track.color};color:${track.color};">
          ${showLabel ? `<span class="pc-bar-label" style="color:${labelColor};">${esc(entry.name)}</span>` : ''}
        </button>`;
      }).join('');
    const emptyNote = inView.length ? ''
      : `<span class="ev-muted" style="position:absolute;left:10px;top:50%;transform:translateY(-50%);">sem faixa nesta trilha no período mostrado</span>`;
    return `<div class="pc-track-label"><span class="pc-track-dot" style="background:${track.color};"></span>${esc(track.short)}</div>
      <div class="pc-stage" data-pc-stage="1" style="height:${height}px;">${band}${bars}${emptyNote}</div>`;
  }

  function diagramHtml() {
    const sel = selected();
    const byTrack = chronologyContemporaries(sel, entries());
    const contemporaryIds = new Set();
    for (const list of Object.values(byTrack)) {
      for (const e of list) contemporaryIds.add(e.id);
    }
    return `<div class="pc-diagram" role="group" aria-label="Diagrama de cronologia paralela">
      ${rulerHtml()}
      ${CHRONOLOGY_TRACKS.map((track) => trackHtml(track, contemporaryIds, sel)).join('')}
    </div>
    <p class="ev-muted" style="margin:6px 0 0;">Toque numa barra para destacar os contemporâneos
      nas outras trilhas. Arraste para mover os anos; pinça ou botões +/− para aproximar/afastar.
      Barra tracejada = marco (evento). Faixas são aproximadas, com margem na ficha.</p>`;
  }

  function contemporaryChips(list) {
    if (!list.length) return '<span class="ev-muted">nenhum nesta faixa</span>';
    return list.map((e) => `<button type="button" class="ev-chip" data-pc-entry="${esc(e.id)}"
      style="border-color:${trackMeta(e.tracks[0]).color};">${esc(e.name)} · ${esc(formatChronologyRange(e))}</button>`).join(' ');
  }

  function detailHtml() {
    const sel = selected();
    if (!sel) {
      return renderStatusBox({
        kind: 'empty', title: 'Nenhuma barra selecionada',
        message: 'Toque numa barra do diagrama (por exemplo, Isaías) para ver quem reinava e profetizava ao mesmo tempo.'
      });
    }
    const byTrack = chronologyContemporaries(sel, entries());
    const trackNames = sel.tracks.map((id) => trackMeta(id).label).join(' + ');
    const mainColor = trackMeta(sel.tracks[0]).color;
    const moduleBits = [];
    if (sel.modulePerson) {
      const p = sel.modulePerson;
      const life = p.lifespanLabel
        || [p.birthYear !== null && p.birthYear !== undefined ? formatChronologyYear(p.birthYear) : '',
          p.deathYear !== null && p.deathYear !== undefined ? formatChronologyYear(p.deathYear) : '']
          .filter(Boolean).join(' – ');
      moduleBits.push(`<p class="ev-muted" style="margin:0;">PessoasTheographic: ${esc(p.name)}${life ? ` · vida ${esc(life)}` : ''} · ${p.verseCount} versículos.</p>`);
    }
    if (sel.moduleEvent) {
      const ev = sel.moduleEvent;
      moduleBits.push(`<p class="ev-muted" style="margin:0;">EventosTheographic: “${esc(ev.title)}”${ev.yearLabel ? ` · ${esc(ev.yearLabel)}` : ''}.</p>`
        + passagesHtml(ev.ranges.map((r) => ({ book: r.book, chapter: r.startChapter, verse: r.startVerse }))));
    }
    if (sel.bookIntro && (sel.bookIntro.author || sel.bookIntro.year || sel.bookIntro.theme)) {
      const i = sel.bookIntro;
      moduleBits.push(`<p class="ev-muted" style="margin:0;">Introdução do livro: ${esc([i.author && `autoria ${i.author}`, i.year && `ano/período ${i.year}`, i.theme && `tema ${i.theme}`].filter(Boolean).join(' · '))}.</p>`);
    }
    const rows = CHRONOLOGY_TRACKS.map((track) => `
      <div>
        <div class="ev-cat" style="color:${track.color};">${esc(track.label)} ao mesmo tempo</div>
        <div class="ev-row" style="margin-top:5px;">${contemporaryChips(byTrack[track.id])}</div>
      </div>`).join('');
    return `<section class="ev-card" style="border-left-color:${mainColor};" data-pc-detail="1">
      <div class="ev-card-head">
        <span class="ev-title">${esc(sel.name)}</span>
        <span>${sel.sync ? `${renderEvidenceBadge('Fato')} ` : ''}${renderEvidenceBadge('Modelo')}</span>
      </div>
      <p class="ev-muted" style="margin:0;"><strong>${esc(trackNames)}</strong> ·
        período aproximado <strong>${esc(formatChronologyRange(sel))}</strong>
        (cronologia tipo Thiele/tradicional; a margem é a incerteza declarada, não precisão).</p>
      ${sel.sync ? `<p class="ev-muted" style="margin:0;">Sincronismo explícito: ${esc(sel.sync)}</p>` : ''}
      ${sel.note ? `<p class="ev-muted" style="margin:0;">${esc(sel.note)}</p>` : ''}
      ${sel.refsNote ? `<p class="ev-muted" style="margin:0;">${esc(sel.refsNote)}</p>` : ''}
      ${moduleBits.join('')}
      ${rows}
      ${sel.refs.length ? `<div><div class="ev-cat">Passagens (versão escolhida)</div>${passagesHtml(sel.refs)}</div>` : ''}
    </section>`;
  }

  function filteredEntries() {
    const q = state.query.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
    const all = entries();
    if (!q) return all;
    return all.filter((e) => e.name.normalize('NFD').replace(/[̀-ͯ]/g, '')
      .toLowerCase().includes(q));
  }

  function listHtml() {
    const all = filteredEntries();
    if (!all.length) {
      return renderStatusBox({
        kind: 'empty', title: 'Nada encontrado nesta busca',
        message: 'Nenhum rei, profeta, império ou marco com esse nome na tabela. Limpe a busca para ver todos — vazio de busca não é erro.'
      });
    }
    const shown = all.slice(0, state.listShown);
    const rows = shown.map((e) => `
      <button type="button" class="pc-list-row${e.id === state.selectedId ? ' is-active' : ''}" data-pc-entry="${esc(e.id)}">
        <span><span class="pc-track-dot" style="display:inline-block;background:${trackMeta(e.tracks[0]).color};margin-right:7px;"></span><strong>${esc(e.name)}</strong>
          <span class="ev-muted">· ${esc(e.tracks.map((id) => trackMeta(id).short).join(' + '))}${e.kind === 'evento' ? ' · marco' : ''}</span></span>
        <span class="ev-muted">${esc(formatChronologyRange(e))}</span>
      </button>`).join('');
    const tail = all.length > shown.length
      ? buildAutoLoadSentinelHtml({ id: 'pc-list-sentinel', text: `Carregando mais… (${shown.length} de ${all.length})` })
      : renderEndOfList(`Fim da lista · ${all.length} faixas`);
    return `<section class="ev-card">
      <div class="ev-card-head"><span class="ev-title">Todas as faixas</span>
        <span class="ev-muted">${all.length} no total</span></div>
      <label class="ev-field">Buscar pelo nome
        <input class="ev-input" type="search" data-pc-search="1" value="${esc(state.query)}"
          placeholder="Ex.: Isaías, Ezequias, Assíria" autocomplete="off">
      </label>
      <div>${rows}</div>
      ${tail}
    </section>`;
  }

  function modulesHtml() {
    const m = (state.data && state.data.modules) || {};
    const line = (label, info) => info && info.available
      ? `${label}: instalado (${info.count} registros; ${info.matched} casados nesta tela).`
      : `${label}: não instalado ou sem dados aproveitáveis — degradação declarada abaixo, a tabela segue valendo.`;
    return `<div data-accordion-group="cronologia-paralela" style="display:flex;flex-direction:column;gap:9px;">
      ${renderCollapsibleGroup({
        title: 'Como ler e qual é a incerteza',
        summary: 'Fato × Modelo',
        bodyHtml: `<p class="ev-muted" style="margin:0;">${renderEvidenceBadge('Fato')} é o sincronismo que o próprio texto
          declara (ex.: Is 1:1 nomeia Uzias, Jotão, Acaz e Ezequias; Am 1:1 cruza Uzias com Jeroboão II).
          ${renderEvidenceBadge('Modelo')} são as datas absolutas a.C./d.C.: faixas aproximadas de cronologia
          tipo Thiele/tradicional, cada uma com margem ± na ficha. Co-regências fazem reinados se sobreporem
          de propósito. A trilha dos Impérios mostra domínio/influência sobre Israel e Judá, não a existência
          inteira de cada civilização. Nenhuma data aqui é precisa ao ano.</p>`
      })}
      ${renderCollapsibleGroup({
        title: 'Fontes e módulos instalados',
        summary: 'enriquecimento opcional',
        bodyHtml: `<p class="ev-muted" style="margin:0;">${esc(line('EventosTheographic', m.eventos))}<br>
          ${esc(line('PessoasTheographic', m.pessoas))}<br>
          ${esc(line('IntroducoesLivros', m.introducoes))}</p>`
      })}
    </div>`;
  }

  function bodyHtml() {
    if (state.data === undefined) {
      return renderStatusBox({
        kind: 'loading', title: 'Carregando a cronologia…',
        message: 'Montando as 4 trilhas e conferindo Eventos, Pessoas e Introduções instalados.'
      });
    }
    if (!state.data) {
      return renderStatusBox({
        kind: 'error', title: 'Não foi possível carregar a cronologia',
        message: state.error, copyableDetail: state.error
      }) + '<button type="button" class="ev-btn" data-pc-retry="1">Tentar de novo</button>';
    }
    const degraded = state.data.degraded || [];
    return `
      <section class="ev-card">
        <div class="pc-legend">${CHRONOLOGY_TRACKS.map((t) => `
          <span><span class="pc-track-dot" style="background:${t.color};"></span>${esc(t.label)}</span>`).join('')}
        </div>
        <div style="margin-top:10px;">${diagramHtml()}</div>
      </section>
      ${degraded.length ? renderStatusBox({
        kind: 'empty', title: 'Enriquecimento parcial (declarado)',
        message: degraded.join(' ') + ' Para enriquecer, baixe o(s) arquivo(s) na conversa, mova para EstudoBiblico/Download e abra o aplicativo.'
      }) + '<button type="button" class="ev-btn ghost small" data-pc-retry="1">Tentar de novo</button>' : ''}
      ${detailHtml()}
      ${listHtml()}
      ${modulesHtml()}
      ${renderSourceLicenseFooter([
        { label: 'Tabela das 4 faixas', license: 'cronologia aproximada tipo Thiele/tradicional, margem declarada por faixa' },
        { label: 'EventosTheographic + PessoasTheographic (Theographic Bible Metadata)', license: 'CC BY-SA 4.0, quando instalados' },
        { label: 'IntroducoesLivros', license: 'módulo instalado, quando presente' },
        { label: 'Texto das passagens', license: 'versão de comparação escolhida por você' }
      ])}`;
  }

  function controlsHtml() {
    return `
      <div class="ev-row" role="group" aria-label="Período">
        ${CHRONOLOGY_PERIODS.map((p) => `
          <button type="button" class="ev-chip${state.periodId === p.id ? ' is-active' : ''}"
            data-pc-period="${esc(p.id)}">${esc(p.label)}</button>`).join('')}
      </div>
      <div class="ev-row" style="margin-top:10px;justify-content:space-between;">
        <div class="pc-zoom" role="group" aria-label="Zoom dos anos">
          <button type="button" data-pc-zoom-in="1" aria-label="Aproximar">${renderUiIcon('plus', { size: 16 })}</button>
          <button type="button" data-pc-zoom-out="1" aria-label="Afastar">−</button>
          <span class="ev-muted">${esc(formatChronologyYear(Math.max(state.view.start, CHRONOLOGY_MIN_YEAR)))} – ${esc(formatChronologyYear(Math.min(state.view.end, CHRONOLOGY_MAX_YEAR)))}</span>
        </div>
      </div>
      <div style="margin-top:10px;">
        ${renderComparisonBibleSelectHtml(SCOPE_KEY, { label: 'Versão das passagens' })}
      </div>`;
  }

  function clampView() {
    let span = state.view.end - state.view.start;
    span = Math.min(CHRONOLOGY_MAX_YEAR - CHRONOLOGY_MIN_YEAR, Math.max(40, span));
    const center = (state.view.start + state.view.end) / 2;
    state.view.start = center - span / 2;
    state.view.end = center + span / 2;
    if (state.view.start < CHRONOLOGY_MIN_YEAR) {
      state.view.end += CHRONOLOGY_MIN_YEAR - state.view.start;
      state.view.start = CHRONOLOGY_MIN_YEAR;
    }
    if (state.view.end > CHRONOLOGY_MAX_YEAR) {
      state.view.start -= state.view.end - CHRONOLOGY_MAX_YEAR;
      state.view.end = CHRONOLOGY_MAX_YEAR;
    }
    state.view.start = Math.max(CHRONOLOGY_MIN_YEAR, state.view.start);
  }

  function zoomBy(factor) {
    const span = state.view.end - state.view.start;
    const center = (state.view.start + state.view.end) / 2;
    const next = Math.min(CHRONOLOGY_MAX_YEAR - CHRONOLOGY_MIN_YEAR,
      Math.max(40, span / factor));
    state.view.start = center - next / 2;
    state.view.end = center + next / 2;
    state.periodId = '';
    clampView();
    render();
  }

  function selectEntry(id, { reveal = false } = {}) {
    if (!entries().some((e) => e.id === id)) return;
    state.selectedId = id;
    render();
    if (reveal) {
      const detail = container.querySelector('[data-pc-detail]');
      if (detail) detail.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }

  function bindControls(root) {
    root.querySelectorAll('[data-pc-period]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const period = CHRONOLOGY_PERIODS.find((p) => p.id === btn.getAttribute('data-pc-period'));
        if (!period) return;
        state.periodId = period.id;
        state.view = { start: period.start, end: period.end };
        clampView();
        render();
      });
    });
    const zoomIn = root.querySelector('[data-pc-zoom-in]');
    if (zoomIn) zoomIn.addEventListener('click', () => zoomBy(1.45));
    const zoomOut = root.querySelector('[data-pc-zoom-out]');
    if (zoomOut) zoomOut.addEventListener('click', () => zoomBy(1 / 1.45));
    bindComparisonBibleSelect(root, SCOPE_KEY, (path) => {
      state.comparisonPath = path;
      verseLoader.clear();
      render();
    });
  }

  function bindStagePan() {
    container.querySelectorAll('[data-pc-stage]').forEach((stage) => {
      const pointers = new Map();
      let moved = false;
      let pinchDist = 0;
      let panAccum = 0;
      stage.addEventListener('pointerdown', (ev) => {
        pointers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
        moved = false; panAccum = 0;
        if (pointers.size === 2) {
          const [a, b] = [...pointers.values()];
          pinchDist = Math.hypot(a.x - b.x, a.y - b.y);
        }
      });
      stage.addEventListener('pointermove', (ev) => {
        const prev = pointers.get(ev.pointerId);
        if (!prev) return;
        const dx = ev.clientX - prev.x;
        pointers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
        if (pointers.size === 2) {
          const [a, b] = [...pointers.values()];
          const dist = Math.hypot(a.x - b.x, a.y - b.y);
          if (pinchDist > 0 && dist > 0 && Math.abs(dist - pinchDist) > 6) {
            moved = true;
            const factor = dist / pinchDist;
            pinchDist = dist;
            zoomBy(factor);
          }
          return;
        }
        if (Math.abs(dx) > 0) {
          panAccum += dx;
          if (Math.abs(panAccum) > 6) moved = true;
          if (moved) {
            const yearsPerPx = (state.view.end - state.view.start) / Math.max(200, stage.clientWidth);
            const shift = -dx * yearsPerPx;
            state.view.start += shift;
            state.view.end += shift;
            state.periodId = '';
            clampView();
            render();
          }
        }
      });
      const endPointer = (ev) => { pointers.delete(ev.pointerId); pinchDist = 0; };
      stage.addEventListener('pointerup', endPointer);
      stage.addEventListener('pointercancel', endPointer);
      stage.addEventListener('click', (ev) => {
        if (moved) { ev.stopPropagation(); ev.preventDefault(); moved = false; }
      }, true);
    });
  }

  function bindBody(root) {
    bindPassagePills(root, (ref) => {
      if (typeof opts.onNavigateVerse === 'function') opts.onNavigateVerse(ref);
    });
    root.querySelectorAll('[data-pc-entry]').forEach((el) => {
      el.addEventListener('click', () => {
        selectEntry(el.getAttribute('data-pc-entry'),
          { reveal: el.classList.contains('pc-bar') });
      });
    });
    const search = root.querySelector('[data-pc-search]');
    if (search) {
      search.addEventListener('input', () => {
        state.query = search.value;
        state.listShown = PAGE_SIZE;
        const pos = search.selectionStart;
        render();
        const next = container.querySelector('[data-pc-search]');
        if (next) {
          next.focus();
          try { next.setSelectionRange(pos, pos); } catch (err) { /* sem seleção */ }
        }
      });
    }
    root.querySelectorAll('[data-pc-retry]').forEach((btn) => {
      btn.addEventListener('click', load);
    });
    if (sentinelCleanup) { sentinelCleanup(); sentinelCleanup = null; }
    sentinelCleanup = sentinels.track(bindAutoLoadSentinel(root, '#pc-list-sentinel', () => {
      state.listShown += PAGE_SIZE;
      render();
    }));
    bindStagePan();
  }

  function render() {
    sentinels.clearAll();
    if (destroyed) return;
    const prevScrollTop = captureEvScroll(container);
    container.innerHTML = `<div class="ev-wrap" style="padding:12px;overflow-y:auto;max-height:100%;box-sizing:border-box;">
              ${opts.docked ? '' : controlsHtml()}
        <p class="ev-intro">Reis de Israel × Judá × Profetas × Impérios na mesma régua de anos.</p>
        <details class="ev-about"><summary>Sobre esta tela ▾</summary><p class="ev-muted" style="margin-top:6px;">Reis de Israel × Judá × Profetas × Impérios
          na mesma régua de anos. Toque em Isaías: Uzias, Jotão, Acaz e Ezequias em Judá,
          a queda de Samaria no Norte e a Assíria nos Impérios acendem juntos.
          ${renderEvidenceBadge('Fato')} ${renderEvidenceBadge('Modelo')}</p></details>
      
      ${bodyHtml()}
    </div>`;
    restoreEvScroll(container, prevScrollTop);
    if (!opts.docked) bindControls(container);
    bindBody(container);
    if (typeof opts.syncTopControls === 'function') opts.syncTopControls();
  }

  if (opts.docked && typeof opts.registerTopControls === 'function') {
    opts.registerTopControls({
      getLabel: () => 'Cronologia Paralela',
      hasDot: () => false,
      buildHtml: () => `<section class="vs-card">${controlsHtml()}</section>`,
      bind: (slot) => bindControls(slot),
      onRefresh: () => load()
    });
  }
  render();
  if (!restoredData) load();
  return () => {
    savePreserved();
    destroyed = true;
    if (sentinelCleanup) sentinelCleanup(); verseLoader.dispose(); sentinels.clearAll(); };
}

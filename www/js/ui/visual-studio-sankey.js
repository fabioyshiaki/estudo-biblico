/**
 * Estúdio Visual → Sankey de Seções (perícopes), réplica em pt-BR do
 * funcionamento de https://www.openbible.info/labs/bible-section-sankeys/
 * (OpenBible.info, CC BY): para cada livro, a altura de cada barra é o
 * número de traduções (de 20 traduções inglesas) com título de seção
 * naquele versículo, e cada banda mostra onde a seção termina e em qual
 * versículo começa a seção seguinte. Dados no módulo SankeySecoes.ebapp
 * (leveza: nada embutido no aplicativo). Rótulos de livros/referências em
 * português no padrão ARC; as divisões são das traduções da fonte, não da
 * ARC, e a versificação é a da fonte (pode divergir, ex.: Salmos).
 * Toque numa barra ou banda destaca o fluxo ligado e detalha abaixo.
 */

import { mountEbAppGate } from '../formats/ebapp.js';
import { loadSankeySecoes, clearSankeySecoesCache } from '../formats/sankey-secoes-service.js';
import { CANON_BOOKS, getBookMeta, getChapterMaxVerse } from '../core/canon.js';
import { escapeHtml, formatIntBr } from './visual-studio-renderers.js';

// Uma cor só: a opacidade da banda codifica o consenso (quantas das 20
// traduções têm aquela seção); cor sem significado não entra.
const FLOW_COLOR = '#2563eb';
const NODE_COLOR = '#1d4ed8';
const SCALES = {
  compacto: { pxVerse: 1.15, unit: 7.5, label: 'Compacto' },
  normal: { pxVerse: 1.6, unit: 9.5, label: 'Normal' },
  amplo: { pxVerse: 2.3, unit: 12.5, label: 'Amplo' }
};

function ensureStyles() {
  if (typeof document === 'undefined' || document.getElementById('vs-sankey-styles')) return;
  const style = document.createElement('style');
  style.id = 'vs-sankey-styles';
  style.textContent = `
    .sk-muted { color: var(--text-muted, #626d7a); font-size: 12.5px; line-height: 1.55; }
    .sk-controls { display: flex; gap: 8px; flex-wrap: wrap; align-items: end; }
    .sk-field { display: flex; flex-direction: column; gap: 4px; }
    .sk-field span { font-size: 11.5px; font-weight: 700; color: var(--text-muted, #626d7a);
      text-transform: uppercase; letter-spacing: .04em; }
    .sk-scroll { overflow-x: auto; overflow-y: hidden; -webkit-overflow-scrolling: touch;
      border: 1px solid var(--border, rgba(0,0,0,.14)); border-radius: 10px;
      background: var(--bg-app, #f7f5f0); }
    .sk-scroll svg { display: block; }
    .sk-flow { cursor: pointer; }
    .sk-node { cursor: pointer; }
    .sk-axis { font-size: 10px; fill: var(--text-muted, #626d7a);
      font-family: var(--font-ui, system-ui, sans-serif); }
    .sk-label { font-size: 11px; font-weight: 600; fill: var(--text-main, #1f242b);
      paint-order: stroke; stroke: var(--bg-app, #f7f5f0); stroke-width: 3px;
      pointer-events: none; font-family: var(--font-ui, system-ui, sans-serif); }
    .sk-detail-row { display: flex; gap: 8px; flex-wrap: wrap; align-items: center;
      padding: 7px 2px; border-top: 1px solid var(--border, rgba(0,0,0,.09)); }
    .sk-credit { font-size: 11.5px; color: var(--text-muted, #626d7a); line-height: 1.55; }
  `;
  document.head.appendChild(style);
}

/**
 * Monta nós/fluxos de um livro a partir das linhas compactas do módulo:
 * [inícioCap, inícioVer, fimCap, fimVer, próximoCap, próximoVer, traduções].
 *
 * Desenho refeito em 18/12/2026 depois que o Fabio achou o anterior
 * confuso. O layout clássico de colunas por profundidade (o do
 * SankeyMATIC, código aberto ISC sobre o d3-sankey, também ISC) embaralha
 * a ordem dos versículos neste dado, porque a profundidade de um nó não é
 * a posição dele no livro. Aqui vale o comportamento, não o código:
 *  - x = posição do versículo no livro (ordem sempre crescente, rótulos
 *    em ordem de leitura, com régua de capítulos no topo);
 *  - cada banda é uma faixa horizontal cuja espessura é o número de
 *    traduções; as faixas são empilhadas sem sobreposição (intervalos
 *    que se cruzam no tempo ocupam alturas diferentes), preferindo a
 *    altura da faixa anterior da mesma cadeia para não pular;
 *  - relaxamento: se o empilhamento passar da altura alvo, a unidade
 *    encolhe e o empilhamento refaz, como o relaxamento do d3-sankey;
 *  - a barra do nó tem a altura do consenso naquele versículo.
 * Nenhum código do SankeyMATIC/d3 foi copiado; algoritmo próprio.
 */
export function buildSankeyLayout(bookData, { minCount = 1, pxVerse = 1.6, unit: baseUnit = 9.5 } = {}) {
  const bookId = bookData.id || 1;
  const chapters = getBookMeta(bookId)?.chapters || 0;
  const cum = [0];
  for (let c = 1; c <= chapters; c += 1) cum.push(cum[c - 1] + (getChapterMaxVerse(bookId, c) || 30));
  const totalVerses = cum[chapters] || 1;
  const verseIndex = (cap, ver) => (cum[Math.min(cap, chapters) - 1] || 0) + ver - 1;

  const rows = (bookData.fluxos || []).filter((r) => r[6] >= minCount);
  const nodes = new Map();
  const nodeFor = (cap, ver, isEnd) => {
    const key = isEnd ? 'fim' : `${cap}:${ver}`;
    if (!nodes.has(key)) {
      nodes.set(key, {
        key, cap, ver, isEnd: Boolean(isEnd), inSum: 0, outSum: 0,
        vi: isEnd ? totalVerses : verseIndex(cap, ver), x: 0, y: 0, h: 0
      });
    }
    return nodes.get(key);
  };
  const flows = rows.map((r, i) => {
    const from = nodeFor(r[0], r[1], false);
    const to = nodeFor(r[4], r[5], r[4] === r[2] && r[5] === r[3]);
    from.outSum += r[6];
    to.inSum += r[6];
    return {
      id: i, from, to, count: r[6],
      startCap: r[0], startVer: r[1], endCap: r[2], endVer: r[3],
      nextCap: r[4], nextVer: r[5], y: 0, h: 0
    };
  });
  const nodeList = [...nodes.values()].sort((a, b) => a.vi - b.vi);
  nodeList.forEach((n) => { n.value = n.isEnd ? n.inSum : n.outSum; });
  const nodeW = 10;
  const left = 44;
  const top = 46;
  nodeList.forEach((n) => { n.x = left + n.vi * pxVerse; });
  // Nós vizinhos nunca colam: separação mínima empurrando para a direita,
  // sem inverter a ordem.
  for (let i = 1; i < nodeList.length; i += 1) {
    if (nodeList[i].x < nodeList[i - 1].x + 30) nodeList[i].x = nodeList[i - 1].x + 30;
  }
  const width = Math.max(720, (nodeList.at(-1)?.x || left) + nodeW + 84);

  const predecessors = new Map();
  flows.forEach((f) => {
    if (!predecessors.has(f.to.key)) predecessors.set(f.to.key, []);
    predecessors.get(f.to.key).push(f);
  });
  const ordered = [...flows].sort((a, b) => a.from.x - b.from.x || b.count - a.count);
  let unit = baseUnit;
  let ymax = top;
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const gap = unit >= 9 ? 3 : 2;
    const placed = [];
    let fits = true;
    for (const f of ordered) {
      f.h = Math.max(2, f.count * unit);
      const x0 = f.from.x;
      const x1 = f.to.x;
      const overlap = placed.filter((p) => p.from.x < x1 - 2 && x0 < p.to.x - 2);
      const preds = predecessors.get(f.from.key) || [];
      const pref = preds.length
        ? preds.reduce((sum, p) => sum + p.y * p.count, 0)
          / preds.reduce((sum, p) => sum + p.count, 0)
        : top;
      const candidates = new Set([top, pref]);
      overlap.forEach((p) => {
        candidates.add(p.y + p.h + gap);
        candidates.add(p.y - gap - f.h);
      });
      let best = null;
      candidates.forEach((y) => {
        if (y < top) return;
        if (overlap.some((p) => y < p.y + p.h + gap && p.y < y + f.h + gap)) return;
        const cost = Math.abs(y - pref) * 2 + y * 0.15;
        if (!best || cost < best.cost) best = { cost, y };
      });
      if (!best) { fits = false; break; }
      f.y = best.y;
      placed.push(f);
    }
    ymax = flows.reduce((m, f) => Math.max(m, f.y + f.h), top);
    if (fits && ymax <= top + 430) break;
    unit *= 0.78;
  }
  nodeList.forEach((n) => {
    const out = flows.filter((f) => f.from === n);
    const incoming = flows.filter((f) => f.to === n);
    const anchor = out.length ? out : incoming;
    n.y = anchor.length ? Math.min(...anchor.map((f) => f.y)) : top;
    n.h = Math.max(4, n.value * unit);
  });
  // Régua de capítulos: x do primeiro versículo de cada capítulo,
  // acompanhando o empurrão dos nós para não desencontrar do diagrama.
  const chapterTicks = [];
  for (let c = 1; c <= chapters; c += 1) {
    const vi = cum[c - 1];
    const after = nodeList.find((n) => n.vi >= vi);
    const before = [...nodeList].reverse().find((n) => n.vi < vi);
    let x = left + vi * pxVerse;
    if (after && before && after.vi > before.vi) {
      x = before.x + ((vi - before.vi) / (after.vi - before.vi)) * (after.x - before.x);
    } else if (after) x = after.x;
    chapterTicks.push({ cap: c, x });
  }
  return {
    nodes: nodeList, flows, nodeW, width,
    height: Math.max(240, ymax + 34), unit, chapterTicks
  };
}

export function renderSankeyTab(container, opts = {}) {
  if (!container) return () => {};
  ensureStyles();
  const {
    initialBook = 0,
    docked = false,
    registerTopControls = null,
    syncTopControls = null,
    onNavigateVerse = null
  } = opts || {};
  const state = {
    bookId: initialBook >= 1 && initialBook <= 66 ? initialBook : 1,
    minCount: 1,
    scale: 'normal',
    selectedNode: '',
    selectedFlow: -1
  };
  let data = null;
  let destroyed = false;

  const bookMeta = () => getBookMeta(state.bookId);
  const refLabel = (cap, ver, withBook = false) => (withBook
    ? `${bookMeta().abbr} ${cap}:${ver}` : `${cap}:${ver}`);
  const nodeLabel = (n) => (n.isEnd ? 'fim' : refLabel(n.cap, n.ver, true));

  function controlsHtml() {
    const bookOptions = CANON_BOOKS.filter((b) => b.id <= 66)
      .map((b) => `<option value="${b.id}"${b.id === state.bookId ? ' selected' : ''}>${escapeHtml(b.name)}</option>`)
      .join('');
    const minOptions = [1, 2, 3, 5, 10]
      .map((n) => `<option value="${n}"${n === state.minCount ? ' selected' : ''}>${n === 1 ? 'Todas (1+)' : `${n} ou mais`}</option>`)
      .join('');
    const scaleOptions = Object.entries(SCALES)
      .map(([id, s]) => `<option value="${id}"${id === state.scale ? ' selected' : ''}>${s.label}</option>`)
      .join('');
    return `<div class="sk-controls">
      <label class="sk-field"><span>Livro</span>
        <select class="vs-select" data-sk-book="1">${bookOptions}</select></label>
      <label class="sk-field"><span>Mínimo de traduções por seção</span>
        <select class="vs-select" data-sk-min="1">${minOptions}</select></label>
      <label class="sk-field"><span>Tamanho</span>
        <select class="vs-select" data-sk-scale="1">${scaleOptions}</select></label>
    </div>`;
  }

  function bindControls(root) {
    root.querySelector('[data-sk-book]')?.addEventListener('change', (ev) => {
      state.bookId = Number(ev.target.value) || 1;
      state.selectedNode = '';
      state.selectedFlow = -1;
      render();
      notifyTop();
    });
    root.querySelector('[data-sk-min]')?.addEventListener('change', (ev) => {
      state.minCount = Number(ev.target.value) || 1;
      state.selectedNode = '';
      state.selectedFlow = -1;
      render();
      notifyTop();
    });
    root.querySelector('[data-sk-scale]')?.addEventListener('change', (ev) => {
      state.scale = SCALES[ev.target.value] ? ev.target.value : 'normal';
      render();
      notifyTop();
    });
  }

  function notifyTop() {
    if (docked && typeof syncTopControls === 'function') syncTopControls({ rebuildDropdown: true });
  }

  function detailHtml(layout) {
    const openBtn = (cap, ver, label) => (onNavigateVerse
      ? `<button type="button" class="vs-chip-btn" data-sk-open="${cap}:${ver}">${label}</button>` : '');
    if (state.selectedFlow >= 0) {
      const f = layout.flows.find((x) => x.id === state.selectedFlow);
      if (f) {
        const nextTxt = f.to.isEnd
          ? 'é a última seção do livro nessas traduções'
          : `a seção seguinte começa em ${refLabel(f.nextCap, f.nextVer, true)}`;
        return `<section class="vs-card"><div class="vs-card-head">
          <span class="vs-card-title">Seção ${refLabel(f.startCap, f.startVer, true)}–${refLabel(f.endCap, f.endVer)}</span></div>
          <p class="sk-muted"><strong>${f.count} de 20 traduções</strong> têm exatamente esta seção
          (título em ${refLabel(f.startCap, f.startVer, true)}, fim em ${refLabel(f.endCap, f.endVer)}); ${nextTxt}.</p>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            ${openBtn(f.startCap, f.startVer, `Abrir ${refLabel(f.startCap, f.startVer, true)} na Bíblia`)}
            ${openBtn(f.endCap, f.endVer, `Abrir ${refLabel(f.endCap, f.endVer, true)} na Bíblia`)}
          </div></section>`;
      }
    }
    if (state.selectedNode) {
      const n = layout.nodes.find((x) => x.key === state.selectedNode);
      if (n) {
        const out = layout.flows.filter((f) => f.from === n)
          .sort((a, b) => b.count - a.count);
        const incoming = layout.flows.filter((f) => f.to === n)
          .sort((a, b) => b.count - a.count);
        const title = n.isEnd
          ? `Fim de ${bookMeta().name}`
          : `${nodeLabel(n)} — título de seção em ${n.outSum} de 20 traduções`;
        const outRows = out.map((f) => `<div class="sk-detail-row">
            <span>Seção <strong>${refLabel(f.startCap, f.startVer, true)}–${refLabel(f.endCap, f.endVer)}</strong>
            · ${f.count} ${f.count === 1 ? 'tradução' : 'traduções'}${f.to.isEnd ? ' · última do livro' : ` · seguinte em ${refLabel(f.nextCap, f.nextVer, true)}`}</span>
            ${openBtn(f.startCap, f.startVer, 'Abrir início')}
          </div>`).join('');
        const inRows = incoming.map((f) => `<div class="sk-detail-row">
            <span>Vem da seção <strong>${refLabel(f.startCap, f.startVer, true)}–${refLabel(f.endCap, f.endVer)}</strong>
            · ${f.count} ${f.count === 1 ? 'tradução' : 'traduções'}</span>
          </div>`).join('');
        return `<section class="vs-card"><div class="vs-card-head">
          <span class="vs-card-title">${escapeHtml(title)}</span></div>
          ${n.isEnd ? '' : `<div style="margin:4px 0 8px;">${openBtn(n.cap, n.ver, `Abrir ${nodeLabel(n)} na Bíblia`)}</div>`}
          ${outRows}${inRows}</section>`;
      }
    }
    return `<section class="vs-card"><p class="sk-muted">Toque numa barra ou numa banda para destacar o fluxo e ver os detalhes da seção. Role o diagrama para o lado para percorrer o livro inteiro.</p></section>`;
  }

  function render() {
    if (!data || destroyed) return;
    const bookData = (data.livros || []).find((b) => b.id === state.bookId)
      || { id: state.bookId, fluxos: [] };
    const scale = SCALES[state.scale] || SCALES.normal;
    const layout = buildSankeyLayout(bookData, {
      minCount: state.minCount, pxVerse: scale.pxVerse, unit: scale.unit
    });
    const prevScroll = container.querySelector('[data-sk-scroll]')?.scrollLeft || 0;
    const hasSelection = Boolean(state.selectedNode) || state.selectedFlow >= 0;
    const flowActive = (f) => !hasSelection
      || f.id === state.selectedFlow
      || f.from.key === state.selectedNode
      || f.to.key === state.selectedNode;
    const nodeActive = (n) => !hasSelection
      || n.key === state.selectedNode
      || layout.flows.some((f) => f.id === state.selectedFlow && (f.from === n || f.to === n));

    const flowPaths = layout.flows.map((f) => {
      const x0 = f.from.x + layout.nodeW;
      const x1 = Math.max(x0 + 8, f.to.x);
      const d = `M ${x0} ${f.y} L ${x1} ${f.y} L ${x1} ${f.y + f.h} L ${x0} ${f.y + f.h} Z`;
      const opacity = flowActive(f)
        ? (hasSelection ? 0.9 : 0.16 + (f.count / 20) * 0.62)
        : 0.05;
      const title = `${refLabel(f.startCap, f.startVer, true)}–${refLabel(f.endCap, f.endVer)}`
        + ` → ${f.to.isEnd ? 'fim' : refLabel(f.nextCap, f.nextVer, true)}: ${f.count} de 20 traduções`;
      return `<path class="sk-flow" data-sk-flow="${f.id}" d="${d}" fill="${FLOW_COLOR}" opacity="${opacity.toFixed(2)}" stroke="var(--bg-app, #f7f5f0)" stroke-width="0.7"><title>${escapeHtml(title)}</title></path>`;
    }).join('');
    let lastLabelX = -999;
    let labelRow = 0;
    const nodeRects = layout.nodes.map((n) => {
      const showLabel = n.isEnd || n.value >= 3 || n.key === state.selectedNode
        || layout.nodes.length <= 40;
      let label = '';
      if (showLabel) {
        labelRow = n.x - lastLabelX < 46 ? labelRow + 1 : 0;
        lastLabelX = n.x;
        const ly = Math.max(30, n.y - 6 - (labelRow % 3) * 13);
        label = `<text class="sk-label" x="${n.x + layout.nodeW + 3}" y="${ly}">${escapeHtml(n.isEnd ? 'fim' : refLabel(n.cap, n.ver))}</text>`;
      }
      const title = n.isEnd
        ? `Fim de ${bookMeta().name}: ${n.inSum} de 20 traduções`
        : `${nodeLabel(n)}: título de seção em ${n.outSum} de 20 traduções`;
      return `<g class="sk-node" data-sk-node="${escapeHtml(n.key)}" opacity="${nodeActive(n) ? 1 : 0.25}">`
        + `<rect x="${n.x}" y="${n.y}" width="${layout.nodeW}" height="${n.h}" rx="2" fill="${NODE_COLOR}"><title>${escapeHtml(title)}</title></rect>`
        + `${label}</g>`;
    }).join('');
    const tickStep = layout.chapterTicks.length > 40 ? 5 : layout.chapterTicks.length > 20 ? 2 : 1;
    const chapterAxis = layout.chapterTicks
      .filter((t) => (t.cap - 1) % tickStep === 0)
      .map((t) => `<line x1="${t.x}" y1="34" x2="${t.x}" y2="${layout.height - 18}" stroke="var(--border, rgba(0,0,0,.14))" stroke-dasharray="2 5"/>`
        + `<text class="sk-axis" x="${t.x + 3}" y="24">cap. ${t.cap}</text>`)
      .join('');

    container.innerHTML = `
      <section class="vs-card">
        <div class="vs-card-head"><span class="vs-card-title">Sankey de Seções — ${escapeHtml(bookMeta().name)}</span></div>
        <p class="sk-muted">Como 20 traduções inglesas dividem ${escapeHtml(bookMeta().name)} em seções (perícopes):
        a <strong>altura de cada barra</strong> é quantas traduções têm título de seção naquele versículo, e cada
        <strong>banda</strong> mostra onde a seção termina e onde começa a seguinte. Barras altas = consenso;
        muitas bandas finas = divergência. ${formatIntBr(layout.flows.length)} seções distintas neste recorte
        (${formatIntBr((bookData.fluxos || []).length)} no livro inteiro), ${formatIntBr(layout.nodes.length)} versículos com título.</p>
        ${docked ? '' : controlsHtml()}
        <div class="sk-scroll" data-sk-scroll="1" style="margin-top:10px;">
          <svg width="${layout.width}" height="${layout.height}" viewBox="0 0 ${layout.width} ${layout.height}"
            role="img" aria-label="Diagrama de Sankey das seções de ${escapeHtml(bookMeta().name)}">
            ${chapterAxis}${flowPaths}${nodeRects}
          </svg>
        </div>
        <p class="sk-muted" style="margin-top:8px;">Rótulos em português no padrão ARC; as divisões são das
        traduções inglesas da fonte (não da ARC) e a versificação é a da fonte, que pode divergir da ARC
        (por exemplo nos títulos dos Salmos).</p>
      </section>
      <div data-sk-detail="1">${detailHtml(layout)}</div>
      <section class="vs-card"><div class="vs-card-title">Fonte e licença</div>
        <p class="sk-credit">Dados: OpenBible.info, “Bible Section (Pericopes) Sankey Diagrams”
        (openbible.info/labs/bible-section-sankeys), sob Creative Commons Attribution (CC BY);
        reorganização compacta e rótulos em português para o Go Bible. Desenho com algoritmo próprio, inspirado no comportamento do SankeyMATIC (código aberto, licença ISC), sem código copiado. Módulo SankeySecoes.ebapp.</p>
      </section>`;

    const scrollEl = container.querySelector('[data-sk-scroll]');
    if (scrollEl && prevScroll) scrollEl.scrollLeft = prevScroll;
    if (!docked) bindControls(container);
    container.querySelectorAll('[data-sk-node]').forEach((el) => {
      el.addEventListener('click', () => {
        const key = el.getAttribute('data-sk-node') || '';
        state.selectedNode = state.selectedNode === key ? '' : key;
        state.selectedFlow = -1;
        render();
      });
    });
    container.querySelectorAll('[data-sk-flow]').forEach((el) => {
      el.addEventListener('click', () => {
        const id = Number(el.getAttribute('data-sk-flow'));
        state.selectedFlow = state.selectedFlow === id ? -1 : id;
        state.selectedNode = '';
        render();
      });
    });
    container.querySelectorAll('[data-sk-open]').forEach((el) => {
      el.addEventListener('click', () => {
        const [cap, ver] = String(el.getAttribute('data-sk-open') || '').split(':').map(Number);
        if (cap && typeof onNavigateVerse === 'function') {
          onNavigateVerse({ book: state.bookId, chapter: cap, verse: ver || 1 });
        }
      });
    });
  }

  if (docked && typeof registerTopControls === 'function') {
    registerTopControls({
      getLabel: () => `${bookMeta().name} · ${state.minCount === 1 ? 'todas' : `${state.minCount}+`}`,
      hasDot: () => state.minCount !== 1 || state.scale !== 'normal',
      buildHtml: () => `<section class="vs-card">${controlsHtml()}</section>`,
      bind: (slotEl) => bindControls(slotEl),
      onRefresh: () => {
        clearSankeySecoesCache();
        data = null;
        loadSankeySecoes().then((loaded) => { data = loaded; render(); notifyTop(); })
          .catch(() => render());
      }
    });
  }

  const cleanupGate = mountEbAppGate(container, 'sankey-secoes',
    async () => { data = await loadSankeySecoes(); },
    () => { render(); notifyTop(); return () => {}; });
  return () => {
    destroyed = true;
    if (typeof cleanupGate === 'function') cleanupGate();
  };
}

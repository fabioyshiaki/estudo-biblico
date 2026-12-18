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
import { CANON_BOOKS, getBookMeta } from '../core/canon.js';
import { escapeHtml, formatIntBr } from './visual-studio-renderers.js';

// Paleta de bandas por capítulo de início (cores bem diferentes, sem
// família de tons); a cor só agrupa visualmente, não codifica dado novo.
const PALETTE = [
  '#4e79a7', '#f28e2c', '#e15759', '#59a14f', '#b07aa1', '#edc949',
  '#76b7b2', '#ff9da7', '#9c755f', '#bab0ac', '#1e9e3a', '#7b2cbf'
];
const SCALES = {
  compacto: { colW: 46, height: 440, label: 'Compacto' },
  normal: { colW: 64, height: 560, label: 'Normal' },
  amplo: { colW: 90, height: 720, label: 'Amplo' }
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
    .sk-label { font-size: 10.5px; fill: var(--text-main, #1f242b);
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
 * Nó = versículo onde uma seção começa (ou "fim" do livro); valor do nó =
 * traduções com título ali (soma das bandas que saem; no "fim", das que
 * chegam). Coluna = maior caminho desde o início, como no SankeyMATIC.
 */
export function buildSankeyLayout(bookData, { minCount = 1, colW = 64, height = 560 } = {}) {
  const rows = (bookData.fluxos || []).filter((r) => r[6] >= minCount);
  const nodes = new Map();
  const nodeFor = (cap, ver, isEnd) => {
    const key = isEnd ? 'fim' : `${cap}:${ver}`;
    if (!nodes.has(key)) {
      nodes.set(key, {
        key, cap, ver, isEnd: Boolean(isEnd), inSum: 0, outSum: 0,
        depth: 0, x: 0, y: 0, h: 0, inCursor: 0, outCursor: 0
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
      nextCap: r[4], nextVer: r[5], y0: 0, y1: 0, h: 0
    };
  });
  const nodeList = [...nodes.values()];
  nodeList.forEach((n) => { n.value = Math.max(n.inSum, n.outSum, 1); });
  const verseOrder = (n) => (n.isEnd ? Number.MAX_SAFE_INTEGER : n.cap * 1000 + n.ver);
  nodeList.sort((a, b) => verseOrder(a) - verseOrder(b));
  // Profundidade = maior caminho (fluxos sempre avançam no livro).
  for (const n of nodeList) {
    for (const f of flows) {
      if (f.from === n && f.to.depth < n.depth + 1) f.to.depth = n.depth + 1;
    }
  }
  const maxDepth = nodeList.reduce((m, n) => Math.max(m, n.depth), 0);
  const columns = Array.from({ length: maxDepth + 1 }, () => []);
  nodeList.forEach((n) => columns[n.depth].push(n));

  const gap = 14;
  const maxColTotal = columns.reduce((m, col) => Math.max(m,
    col.reduce((s, n) => s + n.value, 0) + gap * Math.max(0, col.length - 1)), 1);
  const unit = Math.max(2, (height - 48) / maxColTotal);
  const center = (n) => n.y + n.h / 2;
  const stack = (col) => {
    const total = col.reduce((s, n) => s + Math.max(3, n.value * unit), 0)
      + gap * Math.max(0, col.length - 1);
    let y = Math.max(24, (height - total) / 2);
    col.forEach((n) => {
      n.h = Math.max(3, n.value * unit);
      n.y = y;
      y += n.h + gap;
    });
  };
  columns.forEach(stack);
  // Relaxamento baricêntrico: ordena cada coluna pela média dos vizinhos
  // para reduzir cruzamentos, como fazem os layouts Sankey clássicos.
  const neighbors = new Map(nodeList.map((n) => [n, []]));
  flows.forEach((f) => {
    neighbors.get(f.from).push({ node: f.to, w: f.count });
    neighbors.get(f.to).push({ node: f.from, w: f.count });
  });
  for (let pass = 0; pass < 6; pass += 1) {
    const cols = pass % 2 ? [...columns].reverse() : columns;
    cols.forEach((col) => {
      col.sort((a, b) => {
        const bary = (n) => {
          const list = neighbors.get(n);
          if (!list.length) return center(n);
          const w = list.reduce((s, e) => s + e.w, 0);
          return list.reduce((s, e) => s + center(e.node) * e.w, 0) / w;
        };
        return bary(a) - bary(b) || verseOrder(a) - verseOrder(b);
      });
      stack(col);
    });
  }
  const nodeW = 12;
  nodeList.forEach((n) => { n.x = 56 + n.depth * colW; n.inCursor = n.y; n.outCursor = n.y; });
  // Bandas empilhadas nas bordas dos nós, ordenadas pelo destino/origem.
  [...flows].sort((a, b) => center(a.to) - center(b.to)).forEach((f) => {
    f.h = Math.max(1.5, f.count * unit);
    f.y0 = f.from.outCursor;
    f.from.outCursor += f.h;
  });
  [...flows].sort((a, b) => center(a.from) - center(b.from)).forEach((f) => {
    f.y1 = f.to.inCursor;
    f.to.inCursor += f.h;
  });
  return {
    nodes: nodeList, flows, nodeW,
    width: 56 + maxDepth * colW + nodeW + 92,
    height, unit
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
      minCount: state.minCount, colW: scale.colW, height: scale.height
    });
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
      const x1 = f.to.x;
      const mx = Math.max(18, (x1 - x0) / 2);
      const d = `M ${x0} ${f.y0} C ${x0 + mx} ${f.y0}, ${x1 - mx} ${f.y1}, ${x1} ${f.y1}`
        + ` L ${x1} ${f.y1 + f.h} C ${x1 - mx} ${f.y1 + f.h}, ${x0 + mx} ${f.y0 + f.h}, ${x0} ${f.y0 + f.h} Z`;
      const color = PALETTE[(f.startCap - 1) % PALETTE.length];
      const opacity = flowActive(f) ? (hasSelection ? 0.85 : 0.45) : 0.07;
      const title = `${refLabel(f.startCap, f.startVer, true)}–${refLabel(f.endCap, f.endVer)}`
        + ` → ${f.to.isEnd ? 'fim' : refLabel(f.nextCap, f.nextVer, true)}: ${f.count} de 20 traduções`;
      return `<path class="sk-flow" data-sk-flow="${f.id}" d="${d}" fill="${color}" opacity="${opacity}"><title>${escapeHtml(title)}</title></path>`;
    }).join('');
    const nodeRects = layout.nodes.map((n) => {
      const color = n.isEnd ? '#626d7a' : PALETTE[(n.cap - 1) % PALETTE.length];
      const showLabel = n.isEnd || n.value >= 3 || n.key === state.selectedNode
        || layout.nodes.length <= 40;
      const label = showLabel
        ? `<text class="sk-label" x="${n.x + layout.nodeW + 4}" y="${n.y + n.h / 2}" dy="0.35em">${escapeHtml(n.isEnd ? 'fim' : refLabel(n.cap, n.ver))}</text>`
        : '';
      const title = n.isEnd
        ? `Fim de ${bookMeta().name}: ${n.inSum} de 20 traduções`
        : `${nodeLabel(n)}: título de seção em ${n.outSum} de 20 traduções`;
      return `<g class="sk-node" data-sk-node="${escapeHtml(n.key)}" opacity="${nodeActive(n) ? 1 : 0.25}">`
        + `<rect x="${n.x}" y="${n.y}" width="${layout.nodeW}" height="${n.h}" rx="2" fill="${color}"><title>${escapeHtml(title)}</title></rect>`
        + `${label}</g>`;
    }).join('');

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
            ${flowPaths}${nodeRects}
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
        reorganização compacta e rótulos em português para o Go Bible. Módulo SankeySecoes.ebapp.</p>
      </section>`;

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

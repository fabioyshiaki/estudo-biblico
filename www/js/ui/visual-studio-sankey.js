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

// Paleta de cores bem diferentes (um verde, um azul forte): cada barra tem
// a sua cor e a banda sai na cor da barra de origem, translúcida — como na
// referência do OpenBible que o Fabio mandou (18/12/2026). A espessura da
// banda é o consenso; a cor só identifica a origem do fluxo.
const PALETTE = ['#4e79a7', '#e15759', '#59a14f', '#f28e2b', '#b07aa1',
  '#76b7b2', '#d37295', '#9c755f', '#edc948', '#86bcb6', '#ff9da7', '#a0cbe8'];
const SCALES = {
  compacto: { pxVerse: 1.6, unit: 9, label: 'Compacto' },
  normal: { pxVerse: 2.2, unit: 11, label: 'Normal' },
  amplo: { pxVerse: 3.4, unit: 14, label: 'Amplo' }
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
    .sk-label { font-size: 10.5px; font-weight: 600; fill: #1f242b;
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
export function buildSankeyLayout(bookData, { minCount = 1, pxVerse = 2.2, unit = 11 } = {}) {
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
  nodeList.forEach((n, i) => {
    n.value = Math.max(n.inSum, n.outSum);
    n.color = PALETTE[i % PALETTE.length];
    n.h = Math.max(3, n.value * unit);
  });
  const nodeW = 7;
  const left = 52;
  const top = 44;
  nodeList.forEach((n) => { n.x = left + n.vi * pxVerse; });
  // Nós vizinhos nunca colam: separação mínima empurrando para a direita,
  // sem inverter a ordem dos versículos.
  for (let i = 1; i < nodeList.length; i += 1) {
    if (nodeList[i].x < nodeList[i - 1].x + 26) nodeList[i].x = nodeList[i - 1].x + 26;
  }
  const width = Math.max(720, (nodeList.at(-1)?.x || left) + nodeW + 70);
  flows.forEach((f) => { f.h = Math.max(1.5, f.count * unit); });

  const outgoing = new Map(nodeList.map((n) => [n.key, []]));
  const incoming = new Map(nodeList.map((n) => [n.key, []]));
  flows.forEach((f) => {
    outgoing.get(f.from.key).push(f);
    incoming.get(f.to.key).push(f);
  });

  // Segmentos: dentro de cada barra, os fluxos que saem (e os que chegam)
  // empilham na ordem vertical do outro extremo — é isso que faz a banda
  // afunilar e se dividir sem cruzar, como no diagrama de referência.
  const computeSegments = () => {
    nodeList.forEach((n) => {
      let sy = 0;
      [...outgoing.get(n.key)]
        .sort((a, b) => (a.to.y + a.to.h / 2) - (b.to.y + b.to.h / 2))
        .forEach((f) => { f.sy = sy; sy += f.h; });
      let ty = 0;
      [...incoming.get(n.key)]
        .sort((a, b) => (a.from.y + a.from.h / 2) - (b.from.y + b.from.h / 2))
        .forEach((f) => { f.ty = ty; ty += f.h; });
    });
  };

  // Posição inicial alinhada aos segmentos: fluxo longo fica no topo da
  // barra e divisão curta desce por baixo (como na referência: 1:3, 1:6,
  // 1:9... em cadeia abaixo da banda principal de 1:1 para 2:4).
  nodeList.forEach((n) => { n.y = top; });
  const initialSegments = () => {
    nodeList.forEach((n) => {
      let sy = 0;
      [...outgoing.get(n.key)]
        .sort((a, b) => (b.to.x - b.from.x) - (a.to.x - a.from.x) || b.count - a.count)
        .forEach((f) => { f.sy = sy; sy += f.h; });
      let ty = 0;
      [...incoming.get(n.key)]
        .sort((a, b) => (a.to.x - a.from.x) - (b.to.x - b.from.x) || b.count - a.count)
        .forEach((f) => { f.ty = ty; ty += f.h; });
    });
  };
  initialSegments();
  nodeList.forEach((n) => {
    const inc = incoming.get(n.key);
    if (!inc.length) { n.y = top; return; }
    const total = inc.reduce((sum, f) => sum + f.count, 0) || 1;
    const desired = inc.reduce(
      (sum, f) => sum + f.count * (f.from.y + f.sy - f.ty), 0) / total;
    n.y = Math.max(top, desired);
  });

  // Relaxamento (comportamento do d3-sankey/SankeyMATIC, algoritmo
  // próprio): cada barra é puxada para alinhar os segmentos que chegam e
  // que saem; barras próximas no x não se sobrepõem no y.
  const resolveCollisions = () => {
    for (let i = 0; i < nodeList.length; i += 1) {
      const a = nodeList[i];
      for (let j = i + 1; j < nodeList.length; j += 1) {
        const b = nodeList[j];
        if (b.x - a.x >= 36) break;
        const overlap = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) + 2;
        if (overlap <= 0) continue;
        const upper = a.y <= b.y ? a : b;
        const lower = upper === a ? b : a;
        const upMove = Math.min(overlap / 2, Math.max(0, upper.y - top));
        upper.y -= upMove;
        lower.y += overlap - upMove;
      }
    }
  };
  for (let iter = 0; iter < 28; iter += 1) {
    computeSegments();
    const alpha = 0.32 * Math.pow(0.94, iter);
    nodeList.forEach((n) => {
      const desires = [];
      const inc = incoming.get(n.key);
      if (inc.length) {
        const total = inc.reduce((sum, f) => sum + f.count, 0) || 1;
        desires.push(inc.reduce(
          (sum, f) => sum + f.count * (f.from.y + f.sy + f.h / 2 - (f.ty + f.h / 2)), 0) / total);
      }
      const out = outgoing.get(n.key);
      if (out.length) {
        const total = out.reduce((sum, f) => sum + f.count, 0) || 1;
        desires.push(out.reduce(
          (sum, f) => sum + f.count * (f.to.y + f.ty + f.h / 2 - (f.sy + f.h / 2)), 0) / total);
      }
      if (!desires.length) return;
      const desired = desires.reduce((a, b) => a + b, 0) / desires.length;
      n.y = Math.max(top, n.y + (desired - n.y) * alpha);
    });
    resolveCollisions();
  }
  computeSegments();
  const ymax = nodeList.reduce((m, n) => Math.max(m, n.y + n.h), top);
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
      const x1 = Math.max(x0 + 10, f.to.x);
      const mx = (x0 + x1) / 2;
      const sy = f.from.y + (f.sy || 0);
      const ty = f.to.y + (f.ty || 0);
      const d = `M ${x0} ${sy} C ${mx} ${sy}, ${mx} ${ty}, ${x1} ${ty}`
        + ` L ${x1} ${ty + f.h} C ${mx} ${ty + f.h}, ${mx} ${sy + f.h}, ${x0} ${sy + f.h} Z`;
      const opacity = flowActive(f) ? (hasSelection ? 0.72 : 0.42) : 0.05;
      const title = `${refLabel(f.startCap, f.startVer, true)}–${refLabel(f.endCap, f.endVer)}`
        + ` → ${f.to.isEnd ? 'fim' : refLabel(f.nextCap, f.nextVer, true)}: ${f.count} de 20 traduções`;
      return `<path class="sk-flow" data-sk-flow="${f.id}" d="${d}" fill="${f.from.color}" opacity="${opacity}"><title>${escapeHtml(title)}</title></path>`;
    }).join('');
    const nodeRects = layout.nodes.map((n) => {
      const showLabel = n.isEnd || n.value >= 2 || n.key === state.selectedNode
        || layout.nodes.length <= 60;
      let label = '';
      if (showLabel) {
        const text = n.isEnd ? 'fim' : refLabel(n.cap, n.ver);
        const w = text.length * 6.4 + 8;
        const cx = n.x + layout.nodeW / 2;
        const cy = n.y + n.h / 2;
        label = `<g pointer-events="none"><rect x="${(cx - w / 2).toFixed(1)}" y="${(cy - 8).toFixed(1)}" width="${w.toFixed(1)}" height="16" rx="4" fill="#ffffff" opacity="0.82"/>`
          + `<text class="sk-label" x="${cx}" y="${(cy + 3.5).toFixed(1)}" text-anchor="middle">${escapeHtml(text)}</text></g>`;
      }
      const title = n.isEnd
        ? `Fim de ${bookMeta().name}: ${n.inSum} de 20 traduções`
        : `${nodeLabel(n)}: título de seção em ${n.outSum} de 20 traduções`;
      return `<g class="sk-node" data-sk-node="${escapeHtml(n.key)}" opacity="${nodeActive(n) ? 1 : 0.25}">`
        + `<rect x="${n.x}" y="${n.y}" width="${layout.nodeW}" height="${n.h}" rx="1.5" fill="${n.color}"><title>${escapeHtml(title)}</title></rect>`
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
